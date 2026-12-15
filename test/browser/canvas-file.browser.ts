import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { onCanvas, pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { figureView, steps } from "../support/tiles.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const hash = (page: Page) => new URL(page.url()).hash;

async function device(t: TestContext, d: StandInFrontDoor, o: BrowserContextOptions = {}) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", colorScheme: "dark", acceptDownloads: true, ...o });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  return { page, problems };
}

const photo = async (page: Page, w: number, h: number) => Buffer.from((await page.evaluate(([w, h]) => {
  const c = document.createElement("canvas");
  c.width = w!;
  c.height = h!;
  const g = c.getContext("2d")!;
  const sky = g.createLinearGradient(0, 0, 0, h!);
  sky.addColorStop(0, "#7fb2e5");
  sky.addColorStop(0.6, "#f2c38b");
  sky.addColorStop(1, "#3c6b3a");
  g.fillStyle = sky;
  g.fillRect(0, 0, w!, h!);
  return c.toDataURL("image/png");
}, [w, h])).split(",")[1]!, "base64");

const wallNow = (page: Page) => page.locator(".yc-shell > .wall .wall-sharp i").last().evaluate((el) => getComputedStyle(el).backgroundImage);

test("the first canvas's answers reach the home: the city, what it is for, an own photo as its wall; a phone paired after shows that wall", { timeout: 120_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  const { page, problems } = await device(t, d);
  await page.goto(`${d.address}/`);
  await page.getByRole("link", { name: "Create canvas" }).click();
  await page.getByRole("textbox", { name: "Your name" }).fill("Robin");
  await page.getByRole("link", { name: "Next" }).click();
  await page.getByRole("heading", { name: "Your first canvas" }).waitFor();

  const city = page.getByRole("textbox", { name: "Where do you wake up?" });
  assert.deepEqual([await city.inputValue(), await city.getAttribute("placeholder")], ["", "New York"]);
  await city.fill("Utrecht");
  await page.getByRole("button", { name: /^Business/ }).click();
  await page.locator(".intro input[type=file]").setInputFiles({ name: "trip.png", mimeType: "image/png", buffer: await photo(page, 2400, 1600) });
  await page.getByRole("button", { name: "Change", exact: true }).waitFor();
  await shot(page, "01-intro-canvas-step");
  await page.getByRole("link", { name: "Next" }).click();

  const card = page.locator(".pairing");
  await card.getByRole("textbox", { name: "Pairing link" }).fill(d.pairingLink());
  await card.getByRole("button", { name: "Connect" }).click();
  await page.getByRole("heading", { name: "Unlock more possibilities" }).waitFor();
  await page.evaluate(() => (localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-widget-menu-told", "seen")));
  await page.locator(".ai-skip a").click();
  await onCanvas(page);

  await until(() => d.canvases.canvases().length === 1);
  const made = d.canvases.canvases()[0]!;
  assert.deepEqual([made.name, made.purpose], ["My day", "both"]);
  assert.ok("own" in made.wall, JSON.stringify(made.wall));
  const kept = d.canvases.photo((made.wall as { own: number }).own)!;
  assert.ok(kept.startsWith("/9j/"), "a JPEG, as this device sent it");
  assert.equal(d.city(), "Utrecht");
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("yourcanvas-first-canvas") ?? "null")), { made: true }, "no city or photo kept on the device");
  await until(async () => /^url\("blob:/.test(await wallNow(page)));
  await shot(page, "02-canvas-own-wall-1440");

  const phone = await device(t, d, PHONE);
  await pairFromLink(phone.page, d.pairingLink());
  await until(async () => /^url\("blob:/.test(await wallNow(phone.page)));
  const sent = await phone.page.evaluate(async () => {
    const i = [...document.querySelectorAll<HTMLElement>(".yc-shell > .wall .wall-sharp i")].at(-1)!;
    const url = /url\("([^"]+)"\)/.exec(getComputedStyle(i).backgroundImage)![1]!;
    const img = new Image();
    img.src = url;
    await img.decode();
    return img.naturalWidth > 0;
  });
  assert.equal(sent, true, "the photo decodes");
  await shot(phone.page, "03-canvas-own-wall-phone");

  assert.deepEqual([...problems, ...phone.problems], []);
});

test("a canvas saved as a file comes in as a new canvas; a widget whose source has no account here says what it needs", { timeout: 120_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  const canvas = d.canvases.canvas({ name: "Morning", wall: { colour: "#2b423c" }, purpose: "personal", greeting: false });
  d.tasks.add({ name: "mail", kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-mail", operation: "inbox" }] }, accounts: ["acc-mail"], when: "by hand", on: true });
  d.engine.accounts.push({ id: "acc-mail", source: "webmail", name: "robin@webmail.test", settings: {}, addedAt: new Date().toISOString() });
  const tile = d.canvases.addTile({ task: "mail", label: "Mail", view: figureView("new mails today") }, { at: Date.now() - 60_000, run: 4, problem: null, running: false, paused: null, ...steps({ n: 3 }) });
  d.canvases.place(canvas, tile, "large");
  const { page, problems } = await device(t, d);
  await pairFromLink(page, d.pairingLink());
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();

  await page.getByRole("button", { name: "More for Morning" }).first().click();
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Save as a file" }).click()]);
  assert.equal(download.suggestedFilename(), "Morning.yourcanvas.json");
  const file = JSON.parse(readFileSync((await download.path())!, "utf8"));
  assert.deepEqual([file.yourcanvas, file.version, file.canvas.name, file.accounts], ["canvas", 1, "Morning", { a1: { source: "webmail" } }]);
  assert.ok(!JSON.stringify(file).includes("acc-mail") && !JSON.stringify(file).includes("robin@"), "no account, no name");
  await page.getByText("“Morning” is saved as a file.").waitFor();
  await shot(page, "04-saved-as-file");

  d.engine.accounts.splice(d.engine.accounts.findIndex((a) => a.id === "acc-mail"), 1);
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  await page.getByRole("button", { name: "New canvas" }).first().click();
  await page.getByRole("button", { name: "Or import a canvas from a file" }).waitFor();
  await shot(page, "05-new-canvas-import-link");
  await page.locator("input[type=file][accept='.json,application/json']").setInputFiles({ name: "Morning.yourcanvas.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(file)) });
  await page.getByText("“Morning” is on your canvases. 1 widget needs a source. It says which.").waitFor();
  assert.equal(d.imported.length, 1);
  await until(() => d.canvases.canvases().length === 2);
  assert.equal(hash(page), "#/");
  const needs = page.locator(".tile-trouble.t-needs-source");
  await needs.waitFor();
  await shot(page, "06-imported-needs-source");
  assert.deepEqual([await needs.locator("b").textContent(), await needs.locator("p").textContent()], ["Needs Webmail", "Add Webmail in Sources. Then it reads."]);

  await page.getByRole("button", { name: "New canvas" }).first().click();
  await page.locator("input[type=file][accept='.json,application/json']").setInputFiles({ name: "notes.json", mimeType: "application/json", buffer: Buffer.from("not json") });
  await page.getByText("This file isn't a canvas Your Canvas can read.").waitFor();
  assert.equal(d.canvases.canvases().length, 2);
  assert.deepEqual(problems, []);
});
