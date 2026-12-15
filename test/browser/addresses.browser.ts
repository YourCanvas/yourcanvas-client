import assert from "node:assert/strict";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { chromium } from "playwright-core";
import { parsePairingLink } from "../../src/lib/pairing.ts";
import { pairProgram } from "../../src/program/paired.ts";
import { serveClient } from "../../src/program/serve.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { withIdeas } from "../support/ideas.ts";
import { introDone, onCanvas, pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";

async function setup(t: TestContext, desktop: boolean, connectOnly = false) {
  const dir = testDir(t);
  const files = await builtClient();
  const door = await standInFrontDoor(dir, { client: files });
  t.after(() => door.close());
  door.flags.assistantRunning = true;
  withIdeas(door);
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: desktop ? { width: 1440, height: 900 } : { width: 390, height: 844 },
    locale: "en-US", ignoreHTTPSErrors: true, reducedMotion: "reduce" });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const port = Number(new URL(door.address).port);
  const origin = (host: string) => `https://${host}:${port}`;
  const extra = ["home.example.test"];
  const suggestion = "100.72.33.12";
  const addresses = () => [door.address, ...extra.map(origin)];
  const changed: string[] = [];
  const tested: string[] = [];
  let unavailable: string[] = [];
  if (!desktop) door.flags.directAddresses = addresses();
  await page.route("**/supervisor/addresses", async (r) => {
    if (r.request().method() === "POST") {
      const { action, host } = r.request().postDataJSON();
      assert.ok(desktop);
      if (host === "other.example.test") return r.fulfill({ status: 400, json: { code: "home address", reason: "unavailable" } });
      changed.push(action + " " + host);
      if (action === "add") extra.push(host);
      else extra.splice(extra.indexOf(host), 1);
    }
    await r.fulfill({ json: { network: true, canEdit: desktop, port, addresses: addresses(), extra, unavailable, suggestions: [suggestion] } });
  });
  if (desktop) {
    const home = path.join(dir, "client");
    await pairProgram(home, door.pairingLink(), "Laptop");
    const client = await serveClient({ home, port: 0, files });
    t.after(() => client.close());
    await page.route("**/supervisor/state", async (r) => {
      const response = await r.fetch();
      const state = await response.json();
      state.frontDoor.addresses = connectOnly ? [] : addresses();
      if (connectOnly) state.frontDoor.connect = { address: "https://bcdfghjkmnpq.connect.localhost:9443", keys: ["a".repeat(64)] };
      await r.fulfill({ response, json: state });
    });
    await page.route("**/program/routes", (r) => r.fulfill({ json: { current: origin("home.example.test"), saved: addresses() } }));
    await page.route("**/program/routes/test", (r) => {
      const { address } = r.request().postDataJSON();
      tested.push(address);
      return r.fulfill({ json: { reached: address === origin("home.example.test") } });
    });
    await introDone(page);
    await page.goto(client.opening);
    await onCanvas(page);
  } else {
    await pairFromLink(page, door.pairingLink());
    await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
    await page.reload();
    await onCanvas(page);
  }
  await page.evaluate(() => void (location.hash = "#/settings/home"));
  await page.getByRole("link", { name: desktop ? "Home addresses" : "Thuisadressen" }).click();
  return { page, errors, changed, tested, addresses, suggestion, port,
    offline: () => { unavailable = ["home.example.test"]; },
    withdraw: () => { door.flags.directAddresses = [door.address]; },
  };
}

test("the home computer previews an exact address, saves it once, tests direct routes and confirms removal", { timeout: 90_000 }, async (t) => {
  const { page, errors, changed, tested, addresses, suggestion, port, offline } = await setup(t, true);
  const add = page.getByRole("button", { name: "Add address" });
  await add.click();
  const dialog = page.getByRole("dialog", { name: "Add address" });
  assert.equal(await dialog.evaluate((d) => d.classList.contains("yc-trusted")), true);
  const save = dialog.getByRole("button", { name: "Check and save" });
  assert.equal(await save.isDisabled(), true);
  const input = dialog.getByRole("textbox");
  await input.fill("https://other.example.test");
  assert.equal(await save.isDisabled(), true);
  await input.fill("other.example.test");
  await save.click();
  await dialog.getByText(/couldn’t verify this address/).waitFor();
  await dialog.getByRole("button", { name: suggestion }).click();
  await dialog.getByText(`https://${suggestion}:${port}`, { exact: true }).waitFor();
  await dialog.getByText("All paired devices will receive this address.").waitFor();
  await shot(page, "home-addresses-add");
  assert.deepEqual(changed, []);
  await save.click();
  await page.locator("bdi").filter({ hasText: suggestion }).waitFor();
  await until(async () => await page.getByText("Saved on this device").count() === 3);
  assert.deepEqual(changed, ["add " + suggestion]);
  await page.getByRole("button", { name: "Test from this device" }).click();
  await page.getByText(/Reached from this device/).waitFor();
  assert.deepEqual(tested.sort(), addresses().sort());
  assert.equal(await page.getByText(/Not reached/).count(), 2);
  await page.getByText(/Check the connection and access rules/).waitFor();
  await shot(page, "home-addresses-tested");
  offline();
  await page.reload();
  await page.getByText(/Unavailable on your home/).waitFor();
  await page.getByRole("button", { name: /Remove home.example.test/ }).click();
  const confirm = page.getByRole("dialog", { name: "Remove this address?" });
  await confirm.getByText(/could disconnect you/).waitFor();
  await confirm.getByRole("button", { name: "Cancel" }).click();
  assert.equal(changed.length, 1);
  await page.getByRole("button", { name: /Remove home.example.test/ }).click();
  await confirm.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("button", { name: /Remove home.example.test/ }).waitFor({ state: "detached" });
  assert.deepEqual(changed, ["add " + suggestion, "remove home.example.test"]);
  assert.deepEqual(errors, []);
});

test("a paired browser stays on one origin and can pick another approved address for a new device in Dutch", { timeout: 60_000 }, async (t) => {
  const { page, errors, addresses, withdraw } = await setup(t, false);
  await page.getByText(/Deze browser blijft/).waitFor();
  await page.getByText("In gebruik", { exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: /Adres toevoegen|Verwijderen/ }).count(), 0);
  await page.getByRole("button", { name: "Testen vanaf dit apparaat" }).click();
  await page.getByText("Bereikbaar vanaf dit apparaat").waitFor();
  await shot(page, "home-addresses-browser-390");
  await page.getByRole("link", { name: "Thuis en apparaten", exact: true }).click();
  await page.getByRole("button", { name: "Apparaat toevoegen" }).click();
  const card = page.getByRole("region", { name: "Apparaat toevoegen" });
  const address = card.getByRole("combobox", { name: "Koppelen via" });
  const link = async () => parsePairingLink((await card.locator(".add-device-link").textContent())!);
  const before = await link();
  assert.equal(before.home.address, addresses()[0]);
  const image = card.locator(".add-device-qr path");
  const path = await image.getAttribute("d");
  await address.selectOption(addresses()[1]!);
  const after = await link();
  assert.equal(after.home.address, addresses()[1]);
  assert.ok(after.code === before.code && after.home.certificate === before.home.certificate);
  assert.ok(path !== await image.getAttribute("d"));
  assert.ok(await card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  withdraw();
  await card.getByText("Dat adres is niet meer beschikbaar. Maak een nieuwe link.").waitFor({ timeout: 10_000 });
  assert.equal(await card.locator(".add-device-link, .add-device-qr").count(), 0);
  await card.getByRole("button", { name: "Nieuwe link maken" }).click();
  await card.locator(".add-device-link").waitFor();
  assert.equal((await link()).home.address, addresses()[0]);
  assert.equal(await address.count(), 0);
  assert.deepEqual(errors, []);
});

test("an unavailable saved address retires the displayed code until another link is made", { timeout: 45_000 }, async (t) => {
  const { page, addresses, offline } = await setup(t, false);
  await page.getByRole("link", { name: "Thuis en apparaten", exact: true }).click();
  await page.getByRole("button", { name: "Apparaat toevoegen" }).click();
  const card = page.getByRole("region", { name: "Apparaat toevoegen" });
  await card.getByRole("combobox").selectOption(addresses()[1]!);
  offline();
  await card.getByRole("button", { name: "Nieuwe link maken" }).waitFor({ timeout: 10_000 });
  assert.equal(await card.locator(".add-device-link, .add-device-qr").count(), 0);
});

test("Connect can still pair a device with no direct address available", { timeout: 45_000 }, async (t) => {
  const { page } = await setup(t, true, true);
  await page.getByRole("link", { name: "Home & devices", exact: true }).click();
  await page.getByRole("button", { name: "Add a device" }).click();
  const link = parsePairingLink((await page.locator(".add-device-link").textContent())!);
  assert.equal(link.address, "https://bcdfghjkmnpq.connect.localhost:9443");
  assert.equal(await page.locator(".add-device-qr").count(), 1);
});
