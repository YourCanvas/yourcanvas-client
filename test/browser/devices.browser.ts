import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { measure } from "../support/contrast.ts";
import { testDir, until } from "../support/dir.ts";
import { withIdeas } from "../support/ideas.ts";
import { onCanvas, pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";
import { testAuthority } from "../support/test-authority.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const SOLID = /^rgb\(/;

async function device(t: TestContext, link: string, lang: "en" | "nl" = "en") {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", reducedMotion: "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, link);
  if (lang === "nl") {
    await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
    await page.reload();
    await onCanvas(page);
  }
  return { page, problems };
}

async function setUp(t: TestContext, lang: "en" | "nl" = "en", own = false) {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir, { client: await builtClient(), own: own ? testAuthority(dir).issue("localhost") : null });
  t.after(() => door.close());
  door.flags.assistantRunning = true;
  withIdeas(door);
  const first = await device(t, door.pairingLink(), lang);
  await first.page.evaluate(() => void (location.hash = "#/devices"));
  await first.page.getByRole("dialog", { name: lang === "nl" ? "Instellingen" : "Settings" }).waitFor();
  return { door, ...first };
}

const card = (page: Page, name: string) => page.getByRole("region", { name });

test("Add a device: a one-time link on a trusted surface, with its code, until when and the fingerprint; a second browser pairs with it and the card says so", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const list = () => door.devices.filter((d) => d.revokedAt === null).length;
  assert.equal(list(), 1);
  const asked = door.engine.seen.length;
  await page.getByRole("button", { name: "Add a device" }).click();
  const added = card(page, "Add a device");
  await added.waitFor();
  assert.ok(door.engine.seen.slice(asked).some((s) => s.method === "POST" && s.url === "/supervisor/devices/code" && s.device), "asked by a signed request");
  assert.match(await added.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID, "a trusted surface: solid");
  assert.equal(await added.evaluate((el) => el.classList.contains("yc-trusted")), true);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Add a device", "the focus is on the card");

  const link = (await added.locator(".add-device-link").textContent())!;
  const url = new URL(link);
  assert.equal(url.origin, door.address);
  const fragment = new URLSearchParams(url.hash.slice(1));
  assert.equal(fragment.get("certificate"), door.fingerprint);
  const code = fragment.get("code")!;
  assert.match(code, /^[0-9A-F]{5}(-[0-9A-F]{5}){3}$/);
  await added.getByText(code, { exact: true }).waitFor();
  await added.getByText("Pairing in a browser?").click();
  await added.getByText(door.fingerprint.match(/.{4}/g)!.join(" "), { exact: true }).waitFor();
  const until10 = new Date(Date.now() + 10 * 60_000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  await added.getByText("Scan this with the Your Canvas app on your phone. On a computer, open the link instead.").waitFor();
  await added.getByText(/^Works once, until (\p{L}+ )?\d\d:\d\d\. Keep it to yourself\. It lets a device in\.$/u).waitFor();
  assert.match((await added.textContent())!, new RegExp(`until (\\p{L}+ )?(${until10}|\\d\\d:\\d\\d)\\.`, "u"), "a day before the time when it ends after midnight");

  const second = await device(t, link);
  assert.equal(list(), 2);
  await added.getByText(/^“.+” is paired and now in the list above\.$/).waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: "Done" }).click();
  await page.getByRole("button", { name: "Add a device" }).waitFor();
  assert.deepEqual([...problems, ...second.problems], []);
});

test("Add a device on a home with a certificate of its own: the link says trust=ca, there is no fingerprint to compare, and a second browser pairs with it", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, "en", true);
  await page.getByRole("button", { name: "Add a device" }).click();
  const added = card(page, "Add a device");
  const link = (await added.locator(".add-device-link").textContent())!;
  assert.equal(new URL(link).origin, door.address);
  assert.match(new URL(link).hash, /^#code=[0-9A-F]{5}(-[0-9A-F]{5}){3}&trust=ca$/);
  assert.equal(await added.getByText("Certificate", { exact: true }).count(), 0, "no fingerprint to compare");
  const second = await device(t, link);
  assert.equal(door.devices.filter((d) => d.revokedAt === null).length, 2);
  await added.getByText(/^“.+” is paired and now in the list above\.$/).waitFor({ timeout: 10_000 });
  assert.deepEqual([...problems, ...second.problems], []);
});

test("a link that expired says so, pairs nothing, and makes a new one", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.pairing.lastsMs = 1_500;
  await page.getByRole("button", { name: "Add a device" }).click();
  const added = card(page, "Add a device");
  const first = (await added.locator(".add-device-link").textContent())!;
  await added.getByText("This link has expired. It can no longer pair a device.").waitFor({ timeout: 5_000 });
  assert.equal(await added.locator(".add-device-link").count(), 0, "no link once it expired");
  door.pairing.lastsMs = 10 * 60_000;
  await added.getByRole("button", { name: "Make a new link" }).click();
  await until(async () => (await added.locator(".add-device-link").count()) === 1);
  assert.notEqual(await added.locator(".add-device-link").textContent(), first);
  assert.deepEqual(problems, []);
});

test("in Dutch: Apparaat toevoegen, the card's words and buttons, with its language for a screen reader", { timeout: 60_000 }, async (t) => {
  const { page, problems } = await setUp(t, "nl");
  assert.equal(await page.locator(".add-device-start").getAttribute("lang"), "nl");
  await page.getByRole("button", { name: "Apparaat toevoegen" }).click();
  const added = card(page, "Apparaat toevoegen");
  await added.getByText("Scan dit met de Your Canvas-app op je telefoon. Open op een computer de link.").waitFor();
  await added.getByText(/^Werkt één keer, tot (\p{L}+ )?\d\d:\d\d\. Houd hem voor jezelf\. Hij laat een apparaat binnen\.$/u).waitFor();
  await added.getByText("Koppelen in een browser?").click();
  await added.getByText("De browser op het nieuwe apparaat waarschuwt één keer voor dit adres. Ga alleen verder als hij deze vingerafdruk toont.").waitFor();
  for (const name of ["Link kopiëren", "Klaar"]) await added.getByRole("button", { name }).waitFor();
  for (const term of ["Link", "Code", "Certificaat"]) await added.getByText(term, { exact: true }).waitFor();
  assert.equal(await added.getAttribute("lang"), "nl");
  assert.deepEqual(problems, []);
});

test("in every look the card is solid and every word and edge on it meets AA", { timeout: 120_000 }, async (t) => {
  const { page, problems } = await setUp(t);
  for (const look of ["dark", "paper", "glass", "tinted"]) {
    await page.evaluate((l) => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: l, tint: "wall" })), look);
    await page.reload();
    await page.getByRole("button", { name: "Add a device" }).click();
    const added = card(page, "Add a device");
    await added.locator(".add-device-link").waitFor();
    assert.equal(await page.locator(".yc-shell").getAttribute("data-look"), look);
    assert.match(await added.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID, `${look}: solid`);
    await page.waitForTimeout(300);
    const m = await measure(page, ".add-device");
    assert.deepEqual(m.failures, [], `${look}: ${m.text.ratio.toFixed(2)} ${m.text.what}; ${m.edge.ratio.toFixed(2)} ${m.edge.what}`);
    await page.getByRole("button", { name: "Done" }).click();
  }
  assert.deepEqual(problems, []);
});

test("the part: this device first, then your other devices, the revoked ones and the log; this device's code and where its key is kept on its own page; the engines and the revoked ones each on their own page; in Dutch too", { timeout: 90_000 }, async (t) => {
  for (const lang of ["en", "nl"] as const) {
    const { door, page, problems } = await setUp(t, lang);
    const nl = lang === "nl";
    const at = new Date(Date.now() - 3 * 86_400_000).toISOString();
    door.devices.push(
      { id: "dev-phone", name: "Anna's iPhone", publicKey: "x", fingerprint: "PHONE001", pairedAt: at, addedBy: "host", revokedAt: null, revokedBy: null },
      { id: "dev-old", name: "Old laptop", publicKey: "y", fingerprint: "OLD00001", pairedAt: at, addedBy: "host", revokedAt: at, revokedBy: "dev-phone" },
    );
    await page.reload();
    const sheet = page.getByRole("dialog", { name: nl ? "Instellingen" : "Settings" });
    const box = sheet.getByRole("region", { name: nl ? "Apparaten" : "Devices" });
    const rows = box.locator(".s-rows > .s-row");
    const me = door.devices[0]!;
    await rows.nth(3).waitFor();
    assert.deepEqual(await rows.evaluateAll((rs) => rs.map((r) => r.querySelector(".s-name > span")?.textContent)),
      [me.name, "Anna's iPhone", nl ? "Ingetrokken apparaten" : "Revoked devices", nl ? "Logboek van je apparaten" : "Device log"], "this device, the phone, then the revoked ones and the log");
    const mine = rows.first().getByRole("link");
    assert.equal(await mine.locator(".s-chip").first().textContent(), nl ? "Dit apparaat" : "This device");
    await rows.first().getByText(nl ? /^Gekoppeld / : /^Paired /).waitFor();
    assert.match((await rows.nth(1).textContent())!, nl ? /^Anna's iPhoneGekoppeld 3 dagen geleden$/ : /^Anna's iPhonePaired 3 days ago$/, "a row says what it is and opens its page, no button of its own");
    assert.equal(await box.locator(".s-ico").count(), 0, "no icon tiles");
    assert.equal(await box.getByText("Old laptop").count(), 0, "a revoked one is not among them");
    await box.getByText(nl ? "Ze kunnen Your Canvas openen en acties goedkeuren." : "They can open Your Canvas and approve actions.").waitFor();
    assert.equal(await sheet.locator(".trusted-card").count(), 0, "no device waits to be let in");

    await mine.click();
    const own = sheet.locator(".device-part");
    await own.getByRole("heading", { name: me.name, level: 1 }).waitFor();
    await own.getByText(nl ? "De code" : "Its code", { exact: true }).waitFor();
    await own.getByText(me.fingerprint, { exact: true }).waitFor();
    await own.getByText(nl ? "De sleutel" : "Its key", { exact: true }).waitFor();
    await own.getByText(nl ? "In deze browser. Wis je de gegevens van deze site, dan is dit apparaat ontkoppeld." : "In this browser. Clearing this site's data disconnects this device.").waitFor();
    await own.getByRole("button", { name: nl ? "Apparaat vergeten" : "Forget device" }).waitFor();
    const back = sheet.getByRole("link", { name: nl ? "Thuis en apparaten" : "Home & devices", exact: true });
    await back.click();

    await sheet.getByRole("region", { name: nl ? "Problemen oplossen" : "Troubleshooting" }).getByRole("link", { name: /^Engines/ }).click();
    await sheet.locator(".engines-part").getByText(nl ? "Verbindingen" : "Connections", { exact: true }).waitFor();
    assert.equal(await sheet.locator(".engines-part .s-row").count(), 2, "the two engines, no devices of their own");
    await back.click();
    await box.getByRole("link", { name: nl ? /^Ingetrokken apparaten/ : /^Revoked devices/ }).click();
    await sheet.locator(".devices-revoked").getByText("Old laptop", { exact: true }).waitFor();
    assert.equal(await sheet.locator(".devices-revoked").getByText("Anna's iPhone").count(), 0, "only the revoked ones");
    await shot(page, `devices-part-${lang}`);
    assert.deepEqual(problems, []);
  }
});

function withLog(door: StandInFrontDoor) {
  const log = door.engine.log;
  let id = 1;
  const at = (s: number) => new Date(Date.now() - (600 - s) * 1000).toISOString();
  const line = (s: number, who: string, event: string, detail: Record<string, unknown> | null = null) => log.push({ id: id++, at: at(s), who, event, detail });
  for (let i = 0; i < 40; i++) line(i, "token:t-9", "read", { account: "acc-1", operation: "inbox", ...(i % 2 ? { outcome: "verified" } : { outcome: "failed", reason: "signed-out" }) });
  line(100, "token:t-1", "read", { account: "acc-1", operation: "inbox", outcome: "verified" });
  const hosts = ["cdn.webmail.test", "ads.tracker.test", "fonts.cdn.test", "pixel.tracker.test", "img.cdn.test", "api.metrics.test", "s1.ads.test", "s2.ads.test", "beacon.test", "tags.test", "widgets.test", "chat.help.test"];
  for (let i = 0; i < 14; i++) {
    const host = hosts[Math.min(i, 11)]!;
    line(101, "token:t-1", "refused", { account: "acc-1", operation: "inbox", by: "filter", method: i === 13 ? "CONNECT" : "GET", address: i === 13 ? `${host}:443` : `https://${host}/assets/${i}.js` });
  }
  line(110, "token:t-1", "action asked", { action: "act-7", account: "acc-1", operation: "send" });
  for (let i = 0; i < 3; i++) line(120 + i, "token:t-1", "read", { account: "acc-1", operation: "inbox", outcome: "verified" });
  line(130, "engine", "refused", { account: "acc-1", by: "gate", method: "GET", address: "https://late.tracker.test/p" });
  return hosts;
}

async function devicesWithLog(t: TestContext, lang: "en" | "nl" = "en") {
  const set = await setUp(t, lang);
  const hosts = withLog(set.door);
  set.door.engine.emit("session state", { account: "acc-1", state: "never-signed-in", since: new Date().toISOString() });
  await set.page.getByRole("link", { name: lang === "nl" ? "Logboek van je apparaten" : "Device log", exact: true }).click();
  await set.page.getByRole("heading", { name: lang === "nl" ? "Logboek van je apparaten" : "Device log", level: 1 }).waitFor();
  const list = set.page.getByRole("region", { name: lang === "nl" ? "Logboek, nieuwste eerst" : "Log, newest first" });
  await list.waitFor();
  await until(async () => (await list.locator(".yc-sheet-row").count()) > 3);
  return { ...set, hosts, list };
}

test("the log: a burst of refused requests is one row with the hosts refused, equal lines one row with a count, newest on top, in a list that scrolls by keyboard", { timeout: 60_000 }, async (t) => {
  const { door, page, problems, hosts, list } = await devicesWithLog(t);
  assert.ok(door.engine.seen.some((s) => s.url === "/log?limit=1000"), "the engine's largest answer, once");
  const rows = list.locator(".yc-sheet-row");
  assert.match((await rows.nth(0).textContent())!, /^The connections blocked a request on anna@webmail\.testlate\.tracker\.test/);
  assert.match((await rows.nth(1).textContent())!, /^Your assistant: read .+ on anna@webmail\.test, verified× 3/);
  assert.match((await rows.nth(2).locator(".log-line").textContent())!, /^Your assistant: asked for an action “Send an email” on anna@webmail\.test$/);
  const burst = rows.nth(3);
  await burst.getByText("The connections blocked 14 requests on anna@webmail.test", { exact: true }).waitFor();
  const more = burst.getByRole("button", { name: "and 9 more" });
  assert.equal(await more.getAttribute("aria-expanded"), "false");
  assert.match((await burst.locator(".log-hosts").textContent())!, /^cdn\.webmail\.test, ads\.tracker\.test, fonts\.cdn\.test and 9 more$/);
  await shot(page, "devices-log-en");
  await more.click();
  const shown = await burst.locator(".log-hosts").textContent();
  for (const h of hosts) assert.ok(shown!.includes(h), `${h} shown once opened`);
  assert.equal(await burst.getByRole("button", { name: "Show fewer" }).getAttribute("aria-expanded"), "true");
  assert.ok(!(await list.textContent())!.includes("/assets/"), "never a path");
  await shot(page, "devices-log-en-open");

  const box = await list.evaluate((el) => ({ scroll: el.scrollHeight, client: el.clientHeight, tab: el.tabIndex }));
  assert.ok(box.scroll > box.client + 200 && box.client <= 480, `it scrolls: ${JSON.stringify(box)}`);
  assert.equal(box.tab, 0);
  await list.focus();
  await page.keyboard.press("End");
  await until(async () => (await list.evaluate((el) => el.scrollTop)) > 0);
  await rows.last().getByText(/^Your assistant: read .+ failed\. The site showed you as signed out\.$/).waitFor();
  assert.deepEqual(problems, []);
});

test("the log in Dutch: Logboek, the burst's words and its hosts, every row's event, outcome and reason in Dutch", { timeout: 60_000 }, async (t) => {
  const { page, problems, list } = await devicesWithLog(t, "nl");
  assert.equal(await page.locator(".dev-log").getAttribute("lang"), "nl");
  const rows = list.locator(".yc-sheet-row");
  assert.match((await rows.nth(0).textContent())!, /^De verbindingen hielden een verzoek tegen bij anna@webmail\.test/);
  assert.match((await rows.nth(1).textContent())!, /^Je assistent: lezen .+ bij anna@webmail\.test, gelukt× 3/);
  assert.match((await rows.nth(2).locator(".log-line").textContent())!, /^Je assistent: actie gevraagd “Send an email” bij anna@webmail\.test$/);
  const all = (await rows.allTextContents()).join("\n");
  for (const english of ["read", "verified", "failed", "action asked", "signed out", "refused"]) assert.ok(!new RegExp(`\\b${english}\\b`).test(all), `no “${english}”: ${all.slice(0, 400)}`);
  await rows.last().getByText(/^Je assistent: lezen .+ mislukt\. De site liet zien dat je bent uitgelogd\.$/).waitFor();
  const burst = rows.nth(3);
  await burst.getByText("De verbindingen hielden 14 verzoeken tegen bij anna@webmail.test", { exact: true }).waitFor();
  await burst.getByRole("button", { name: "en nog 9" }).click();
  await burst.getByRole("button", { name: "Minder tonen" }).waitFor();
  await shot(page, "devices-log-nl");
  assert.deepEqual(problems, []);
});

test("in every look every word of the log meets AA, and its list shows where the focus is", { timeout: 120_000 }, async (t) => {
  const { page, problems } = await devicesWithLog(t);
  for (const look of ["dark", "paper", "glass", "tinted"]) {
    await page.evaluate((l) => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: l, tint: "wall" })), look);
    await page.reload();
    await page.getByRole("heading", { name: "Device log", level: 1 }).waitFor();
    const list = page.getByRole("region", { name: "Log, newest first" });
    await until(async () => (await list.locator(".yc-sheet-row").count()) > 3);
    assert.equal(await page.locator(".yc-shell").getAttribute("data-look"), look);
    await list.scrollIntoViewIfNeeded();
    await list.focus();
    assert.notEqual(await list.evaluate((el) => getComputedStyle(el).outlineStyle), "none", `${look}: a visible focus`);
    await page.waitForTimeout(300);
    const m = await measure(page, ".dev-log");
    assert.deepEqual(m.failures, [], `${look}: ${m.text.ratio.toFixed(2)} ${m.text.what}; ${m.edge.ratio.toFixed(2)} ${m.edge.what}`);
    await shot(page, `devices-log-${look}`);
  }
  assert.deepEqual(problems, []);
});
