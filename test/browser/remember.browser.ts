import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import { homePaths } from "../../src/program/home.ts";
import { pairProgram } from "../../src/program/paired.ts";
import { standInStore } from "../../src/program/remembered.ts";
import { serveClient } from "../../src/program/serve.ts";
import { builtClient } from "../support/build.ts";
import { measure } from "../support/contrast.ts";
import { testDir, until } from "../support/dir.ts";
import { withIdeas } from "../support/ideas.ts";
import { introDone, onCanvas, pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const SOLID = /^rgb\(/;
const PASSWORD = "four calm words here";
const TABLET = "dev-tablet";

async function setUp(t: TestContext, { lang = "en", on = false, here = false }: { lang?: "en" | "nl"; on?: boolean; here?: boolean } = {}) {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir, { client: await builtClient() });
  t.after(() => door.close());
  door.flags.assistantRunning = true;
  door.encryption.state.stepMs = 150;
  door.encryption.state.startingMs = 300;
  withIdeas(door);
  if (on) door.encryption.turnOn(PASSWORD);
  const home = path.join(dir, "home");
  await pairProgram(home, door.pairingLink(), "Anna's Mac");
  const device = door.devices[0]!.id;
  if (here) door.thisMachine.add(device);
  const served = await serveClient({ home, port: 0, files: await builtClient(), store: standInStore() });
  t.after(() => served.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US", reducedMotion: "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  const console: string[] = [];
  const answers: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => console.push(m.text()));
  page.on("response", (r) => {
    if (!/\/(program|supervisor)\//.test(r.url())) return;
    void r.text().then((x) => answers.push(x), () => {});
  });
  await introDone(page);
  if (lang === "nl") await page.addInitScript(() => localStorage.setItem("yourcanvas-language", "nl"));
  await page.goto(served.opening);
  await onCanvas(page);
  const session = new URL(served.opening).hash.slice("#session=".length);
  const remember = async () => {
    const res = await fetch(`http://127.0.0.1:${served.port}/program/remember`, { method: "POST", headers: { "yc-session": session }, body: JSON.stringify({ password: PASSWORD }) });
    assert.equal(res.status, 200);
  };
  return { door, page, home, device, problems, console, answers, remember };
}

function aTablet(door: StandInFrontDoor) {
  const at = new Date(Date.now() - 86_400_000).toISOString();
  door.devices.push({ id: TABLET, name: "Sanne's iPad", publicKey: "x", fingerprint: "TABLET01", pairedAt: at, addedBy: "host", revokedAt: null, revokedBy: null });
  door.encryption.state.rememberers.set(TABLET, "a-stand-in-secret");
}

const dialog = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
const row = (page: Page, name: string) => page.locator(".s-row").filter({ has: page.locator(".s-name", { hasText: name }) });
async function openDevice(page: Page, name: string) {
  await page.getByRole("region", { name: /^(Devices|Apparaten)$/ }).getByRole("link", { name: new RegExp(`^${name}`) }).click();
  await page.locator(".device-part").getByRole("heading", { level: 1, name, exact: true }).waitFor();
}
const pageButtons = (page: Page) => page.locator(".device-part .yc-pg-main").getByRole("button").allTextContents();

async function nowhere(page: Page, console: string[], answers: string[], door: StandInFrontDoor) {
  const kept = await page.evaluate(() => [location.href, document.cookie, JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage })].join("\n"));
  const secrets = [...door.encryption.state.rememberers.values()];
  for (const secret of [...secrets, PASSWORD]) {
    assert.ok(!kept.includes(secret), "not in the address or the page's storage");
    assert.ok(!console.some((l) => l.includes(secret)), "not in the console");
  }
  for (const secret of secrets) assert.ok(!answers.some((a) => a.includes(secret)), "never in an answer the page got");
}

test("turning it on in the app: Remember on this device ticked by default, with the honest line for a home server elsewhere; once on, the program holds the secret and Devices says so", { timeout: 120_000 }, async (t) => {
  const { door, page, home, device, problems, console, answers } = await setUp(t);
  await page.evaluate(() => void (location.hash = "#/settings/security"));
  await page.getByRole("heading", { level: 1, name: "Security" }).waitFor();
  await page.getByRole("button", { name: "Turn on" }).click();
  const choose = dialog(page, "Choose a password");
  const tick = choose.getByRole("checkbox", { name: "Remember on this device" });
  assert.equal(await tick.isChecked(), true, "ticked by default");
  await choose.getByText("This Mac stores it in its keychain and unlocks your home automatically.").waitFor();
  await choose.getByText("Your home can't keep this password itself. After a restart, it stays locked and tasks wait until this device connects or you type it.").waitFor();
  await shot(page, "w88-01-turn-on-tick-en");
  await tick.uncheck();
  await choose.getByText("Your home can't keep this password itself. After a restart, it stays locked and tasks wait until you type it.").waitFor();
  await tick.check();

  await choose.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await choose.getByLabel("Repeat password", { exact: true }).fill(PASSWORD);
  await choose.getByRole("button", { name: "Continue" }).click();
  await dialog(page, "Your recovery phrase").waitFor();
  const { phrase, ask } = door.encryption.state.pending!;
  await page.getByRole("button", { name: "I wrote them down" }).click();
  const check = page.locator("dialog[open].enc");
  await check.locator(".enc-word").nth(0).fill(phrase[ask[0] - 1]!);
  await check.locator(".enc-word").nth(1).fill(phrase[ask[1] - 1]!);
  await check.getByRole("button", { name: "Encrypt now" }).click();
  await dialog(page, "Encryption is on.").getByRole("button", { name: "Done" }).click({ timeout: 10_000 });
  assert.ok(door.encryption.state.rememberers.has(device), "the program asked for this device's secret");
  const sealed = readFileSync(homePaths(home).remembered, "utf8");
  assert.ok(!sealed.includes(door.encryption.state.rememberers.get(device)!), "kept sealed");

  await page.evaluate(() => void (location.hash = "#/devices"));
  await page.getByRole("heading", { level: 1, name: "Devices" }).waitFor();
  const mine = row(page, "Anna's Mac");
  await mine.getByText("Remembers the password").waitFor();
  assert.equal(await mine.getByRole("button").count(), 0, "the row opens the device's page");
  await openDevice(page, "Anna's Mac");
  await row(page, "Remembers the password").waitFor();
  assert.deepEqual(await pageButtons(page), ["Forget device"], "one button");
  await shot(page, "w88-02-devices-en");
  await nowhere(page, console, answers, door);
  assert.deepEqual(problems, []);
});

test("on the home server itself the tick has no line that the home server cannot keep it", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await setUp(t, { here: true });
  await page.evaluate(() => void (location.hash = "#/settings/security"));
  await page.getByRole("button", { name: "Turn on" }).click();
  const choose = dialog(page, "Choose a password");
  await choose.getByRole("checkbox", { name: "Remember on this device" }).waitFor();
  assert.equal(await choose.getByText("can't keep this password itself", { exact: false }).count(), 0);
  await shot(page, "w88-03-turn-on-here-en");
  assert.deepEqual(problems, []);
});

test("a restart: the program unlocks with the remembered secret and a notice says this Mac did; a secret forgotten elsewhere asks the password, with why and the tick, and remembers again", { timeout: 120_000 }, async (t) => {
  const { door, page, home, device, problems, console, answers, remember } = await setUp(t, { on: true });
  await remember();
  await page.evaluate(() => void (location.hash = "#/sources"));
  door.restart();
  const note = page.locator(".yc-unlocked-note");
  await note.getByText("This Mac unlocked your home.").waitFor({ timeout: 15_000 });
  await note.getByText(/^\d\d:\d\d, after it restarted\.$/).waitFor();
  assert.equal(await note.getAttribute("role"), "status");
  assert.equal(door.encryption.lock(), "unlocked");
  assert.equal(await page.locator(".yc-locked").count(), 0);
  assert.equal(new URL(page.url()).hash, "#/sources", "the app where it was");
  await shot(page, "w88-04-unlocked-by-itself-en");
  await note.getByRole("button", { name: "Close" }).click();
  assert.equal(await note.count(), 0);

  door.encryption.state.rememberers.clear();
  door.restart();
  const locked = dialog(page, "Your home is locked");
  await locked.getByText("This device no longer remembers your home's password. Type your password.").waitFor({ timeout: 15_000 });
  await until(() => !existsSync(homePaths(home).remembered));
  const tick = locked.getByRole("checkbox", { name: "Remember on this device" });
  assert.equal(await tick.isChecked(), true);
  await shot(page, "w88-05-not-remembered-en");
  await locked.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await locked.getByRole("button", { name: "Unlock" }).click();
  await locked.waitFor({ state: "detached", timeout: 15_000 });
  await until(() => door.encryption.state.rememberers.has(device));
  assert.ok(existsSync(homePaths(home).remembered), "remembered again");
  assert.equal(await note.count(), 0, "typed: nothing to tell");

  door.encryption.state.rememberers.clear();
  door.restart();
  await locked.getByLabel("Password", { exact: true }).waitFor({ timeout: 15_000 });
  await locked.getByRole("checkbox", { name: "Remember on this device" }).uncheck();
  await locked.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await locked.getByRole("button", { name: "Unlock" }).click();
  await locked.waitFor({ state: "detached", timeout: 15_000 });
  await page.waitForTimeout(500);
  assert.equal(door.encryption.state.rememberers.size, 0);
  await nowhere(page, console, answers, door);
  assert.deepEqual(problems, []);
});

test("the notice comes also when the page reads the home server's state while its engines still start after this Mac unlocked it", { timeout: 60_000 }, async (t) => {
  const { door, page, problems, remember } = await setUp(t, { on: true });
  await remember();
  door.encryption.state.startingMs = 4_000;
  door.restart();
  await dialog(page, "Your home is locked").waitFor({ timeout: 10_000 });
  await until(() => door.encryption.lock() === "unlocked", 10_000);
  for (const [lang, title] of [["nl", "Thuis is op slot"], ["en", "Your home is locked"]]) {
    await page.evaluate((l) => (localStorage.setItem("yourcanvas-language", l), window.dispatchEvent(new Event("yourcanvas-language"))), lang);
    await dialog(page, title).waitFor();
  }
  const note = page.locator(".yc-unlocked-note");
  await note.getByText("This Mac unlocked your home.").waitFor({ timeout: 15_000 });
  assert.equal(await page.locator(".yc-locked").count(), 0);
  assert.deepEqual(problems, []);
});

test("Settings › Devices: one Forget device on each device's page, a trusted confirmation that says what happens; it unpairs a device and its remembering with it; this device's own, and its program forgets what it kept", { timeout: 120_000 }, async (t) => {
  const { door, page, home, device, problems, console, answers, remember } = await setUp(t, { on: true });
  await remember();
  aTablet(door);
  await page.evaluate(() => void (location.hash = "#/devices"));
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Devices" }).waitFor();
  await row(page, "Sanne's iPad").getByText("Remembers the password").waitFor();
  await openDevice(page, "Sanne's iPad");
  assert.deepEqual(await pageButtons(page), ["Forget device"], "one button, no password");
  const tablet = page.locator(".device-part");
  await tablet.getByRole("button", { name: "Forget device" }).click();
  const forget = dialog(page, "Forget “Sanne's iPad”?");
  await forget.waitFor();
  assert.match(await forget.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID, "a trusted surface: solid");
  assert.equal(await forget.evaluate((el) => el.classList.contains("yc-trusted")), true);
  await forget.getByText("It is unpaired and can no longer reach or unlock your home. You can pair it again later.").waitFor();
  assert.equal(await forget.getByRole("textbox").count() + await forget.locator("input").count(), 0, "no password asked");
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Keep it", "the focus on the safe way");
  await shot(page, "w92-01-forget-device-en");
  await forget.getByRole("button", { name: "Keep it" }).click();
  assert.equal(door.devices.find((d) => d.id === TABLET)!.revokedAt, null, "kept");

  await tablet.getByRole("button", { name: "Forget device" }).click();
  await forget.getByRole("button", { name: "Forget device" }).click();
  await until(() => door.devices.find((d) => d.id === TABLET)!.revokedAt !== null);
  assert.equal(door.encryption.state.rememberers.has(TABLET), false, "it no longer unlocks either");
  assert.ok(door.engine.seen.some((s) => s.method === "DELETE" && s.url === `/supervisor/devices/${TABLET}` && s.device === device), "revoked by this device's signed request");
  await page.getByRole("heading", { level: 1, name: "Home & devices", exact: true }).waitFor();
  await page.getByRole("link", { name: /^Revoked devices/ }).click();
  await row(page, "Sanne's iPad").getByText(/^Revoked/).waitFor();
  await shot(page, "w92-02-forgotten-en");

  await page.getByRole("link", { name: "Home & devices", exact: true }).click();
  await openDevice(page, "Anna's Mac");
  await page.locator(".device-part").getByRole("button", { name: "Forget device" }).click();
  const own = dialog(page, "Forget “Anna's Mac”?");
  await own.getByText("This is the device you are using. It is unpaired at once and can no longer reach or unlock your home. To use it again, you need a new pairing link.").waitFor();
  await shot(page, "w92-03-forget-this-device-en");
  await own.getByRole("button", { name: "Forget device" }).click();
  await page.locator(".pairing").getByText(/^This device was removed .+\. Pair it again to use it\.$/).waitFor({ timeout: 15_000 });
  assert.equal(await page.locator(".pairing").getByText(/no longer connected|new pairing link/).count(), 0, "said once");
  await until(() => !existsSync(homePaths(home).device) && !existsSync(homePaths(home).remembered) && !existsSync(homePaths(home).frontDoor));
  assert.equal(door.encryption.state.rememberers.has(device), false);
  await shot(page, "w92-04-this-device-unpaired-en");
  await nowhere(page, console, answers, door);
  assert.deepEqual(problems, []);
});

test("Settings › Security: the switch Remember on this device; on asks the password once in a trusted pop-up (a wrong one said), off forgets at once without it", { timeout: 120_000 }, async (t) => {
  const { door, page, home, device, problems, console, answers } = await setUp(t, { on: true });
  await page.evaluate(() => void (location.hash = "#/settings/security"));
  await page.getByRole("heading", { level: 1, name: "Security" }).waitFor();
  const toggle = page.getByRole("switch", { name: "Remember on this device" });
  assert.equal(await toggle.getAttribute("aria-checked"), "false");
  assert.equal(await row(page, "Remember on this device").locator(".s-sub").count(), 0);
  assert.equal(await toggle.getAttribute("aria-describedby"), null);
  await shot(page, "w92-05-switch-off-en");

  await toggle.click();
  const ask = dialog(page, "Remember on this device");
  await ask.getByText("Type your password once. After that, this Mac unlocks your home automatically.").waitFor();
  assert.match(await ask.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID, "a trusted surface: solid");
  assert.equal(await ask.evaluate((el) => el.classList.contains("yc-trusted")), true);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("type")), "password", "the focus in the field");
  await ask.getByLabel("Password", { exact: true }).fill("not my password");
  await ask.getByRole("button", { name: "Remember" }).click();
  await ask.getByText("That password is not right.").waitFor();
  assert.equal(door.encryption.state.rememberers.has(device), false);
  await shot(page, "w92-06-switch-ask-wrong-en");
  await ask.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await ask.getByRole("button", { name: "Remember" }).click();
  await ask.waitFor({ state: "detached" });
  await until(async () => (await toggle.getAttribute("aria-checked")) === "true");
  assert.ok(door.encryption.state.rememberers.has(device));
  assert.ok(existsSync(homePaths(home).remembered), "the program keeps it");
  await row(page, "Remember on this device").getByText("In this Mac's keychain. Your home unlocks by itself.", { exact: true }).waitFor();
  assert.equal(await toggle.getAttribute("aria-describedby"), "sec-remember-sub");
  await shot(page, "w92-07-switch-on-en");

  const asked = door.engine.seen.length;
  await toggle.click();
  await until(async () => (await toggle.getAttribute("aria-checked")) === "false");
  assert.equal(await page.locator("dialog[open]").count(), 0, "no pop-up, no password");
  await until(async () => (await row(page, "Remember on this device").locator(".s-sub").count()) === 0);
  await until(() => !door.encryption.state.rememberers.has(device));
  assert.equal(existsSync(homePaths(home).remembered), false);
  assert.ok(door.engine.seen.slice(asked).some((s) => s.url === "/supervisor/encryption/forget" && s.device === device));

  door.encryption.state.password = undefined;
  await page.reload();
  await page.getByRole("button", { name: "Turn on" }).waitFor();
  assert.equal(await page.getByRole("switch", { name: "Remember on this device" }).count(), 0);
  await nowhere(page, console, answers, door);
  assert.deepEqual(problems, []);
});

test("in a browser, which has no protected store of the system, no tick and no switch: not when turning it on, not on Settings › Security, not on the locked surface", { timeout: 90_000 }, async (t) => {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  door.flags.assistantRunning = true;
  door.encryption.state.startingMs = 300;
  withIdeas(door);
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", reducedMotion: "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  await pairFromLink(page, door.pairingLink());
  await page.evaluate(() => void (location.hash = "#/settings/security"));
  await page.getByRole("button", { name: "Turn on" }).click();
  await dialog(page, "Choose a password").getByLabel("Repeat password", { exact: true }).waitFor();
  assert.equal(await page.getByRole("checkbox").count(), 0);
  await dialog(page, "Choose a password").getByRole("button", { name: "Cancel" }).click();
  door.encryption.turnOn(PASSWORD);
  await page.reload();
  await page.getByRole("button", { name: "Turn off" }).waitFor();
  assert.equal(await page.getByRole("switch").count(), 0, "no switch on Settings › Security");
  door.restart();
  await dialog(page, "Your home is locked").getByLabel("Password", { exact: true }).waitFor({ timeout: 15_000 });
  assert.equal(await page.getByRole("checkbox").count(), 0);
  assert.equal(door.requests.filter((r) => r.startsWith("POST /supervisor/unlock")).length, 0, "nothing tried by itself");
});

test("in Dutch: the tick, the notice, the row, Apparaat vergeten and the switch", { timeout: 120_000 }, async (t) => {
  const { door, page, problems, remember } = await setUp(t, { lang: "nl", on: true });
  await remember();
  aTablet(door);
  door.restart();
  const note = page.locator(".yc-unlocked-note");
  await note.getByText("Deze Mac heeft Your Canvas thuis ontgrendeld.").waitFor({ timeout: 15_000 });
  await note.getByText(/^\d\d:\d\d, na een herstart\.$/).waitFor();
  await shot(page, "w88-04-unlocked-by-itself-nl");
  await note.getByRole("button", { name: "Sluiten" }).click();

  door.encryption.state.rememberers.delete(door.devices[0]!.id);
  door.restart();
  const locked = dialog(page, "Thuis is op slot");
  await locked.getByText("Dit apparaat kent het wachtwoord van Your Canvas thuis niet meer. Typ je wachtwoord.").waitFor({ timeout: 15_000 });
  await locked.getByRole("checkbox", { name: "Onthouden op dit apparaat" }).waitFor();
  await locked.getByText("Deze Mac bewaart het in de sleutelhanger en ontgrendelt Your Canvas thuis vanzelf.").waitFor();
  await shot(page, "w88-05-not-remembered-nl");
  await locked.getByLabel("Wachtwoord", { exact: true }).fill(PASSWORD);
  await locked.getByRole("button", { name: "Ontgrendelen" }).click();
  await locked.waitFor({ state: "detached", timeout: 15_000 });

  await page.evaluate(() => void (location.hash = "#/devices"));
  await row(page, "Sanne's iPad").getByText("Onthoudt het wachtwoord").waitFor();
  await openDevice(page, "Sanne's iPad");
  await page.locator(".device-part").getByRole("button", { name: "Apparaat vergeten" }).click();
  const forget = dialog(page, "“Sanne's iPad” vergeten?");
  await forget.getByText("Het wordt ontkoppeld en kan Your Canvas thuis niet meer bereiken of ontgrendelen. Je kunt het later opnieuw koppelen.").waitFor();
  await forget.getByRole("button", { name: "Houden" }).waitFor();
  await shot(page, "w92-01-forget-device-nl");
  await forget.getByRole("button", { name: "Apparaat vergeten" }).click();
  await until(() => door.devices.find((d) => d.id === TABLET)!.revokedAt !== null);
  await page.getByRole("heading", { level: 1, name: "Thuis en apparaten", exact: true }).waitFor();
  await openDevice(page, "Anna's Mac");
  await page.locator(".device-part").getByRole("button", { name: "Apparaat vergeten" }).click();
  await dialog(page, "“Anna's Mac” vergeten?").getByText("Dit is het apparaat dat je nu gebruikt. Het wordt meteen ontkoppeld en kan Your Canvas thuis niet meer bereiken of ontgrendelen. Om het weer te gebruiken, heb je een nieuwe koppellink nodig.").waitFor();
  await shot(page, "w92-03-forget-this-device-nl");
  await dialog(page, "“Anna's Mac” vergeten?").getByRole("button", { name: "Houden" }).click();

  await page.evaluate(() => void (location.hash = "#/settings/security"));
  const toggle = page.getByRole("switch", { name: "Onthouden op dit apparaat" });
  await until(async () => (await toggle.getAttribute("aria-checked")) === "true");
  await row(page, "Onthouden op dit apparaat").getByText("In de sleutelhanger van deze Mac. Your Canvas thuis gaat vanzelf van het slot.", { exact: true }).waitFor();
  await toggle.click();
  await until(async () => (await toggle.getAttribute("aria-checked")) === "false" && (await row(page, "Onthouden op dit apparaat").locator(".s-sub").count()) === 0);
  await shot(page, "w92-05-switch-off-nl");
  await toggle.click();
  const ask = dialog(page, "Onthouden op dit apparaat");
  await ask.getByText("Typ je wachtwoord één keer. Daarna ontgrendelt deze Mac Your Canvas thuis vanzelf.").waitFor();
  await ask.getByLabel("Wachtwoord", { exact: true }).fill("fout");
  await ask.getByRole("button", { name: "Onthouden" }).click();
  await ask.getByText("Dat wachtwoord klopt niet.").waitFor();
  await shot(page, "w92-06-switch-ask-wrong-nl");
  await ask.getByLabel("Wachtwoord", { exact: true }).fill(PASSWORD);
  await ask.getByRole("button", { name: "Onthouden" }).click();
  await until(async () => (await toggle.getAttribute("aria-checked")) === "true");

  await page.evaluate(() => void (location.hash = "#/settings/security"));
  await page.getByRole("button", { name: "Uitzetten" }).waitFor();
  door.encryption.state.password = undefined;
  door.encryption.state.rememberers.clear();
  await page.reload();
  await page.getByRole("button", { name: "Aanzetten" }).click();
  const choose = dialog(page, "Kies een wachtwoord");
  await choose.getByRole("checkbox", { name: "Onthouden op dit apparaat" }).waitFor();
  await choose.getByText("Your Canvas thuis kan dit wachtwoord niet zelf bewaren. Na een herstart blijft het op slot en wachten je taken tot dit apparaat verbindt of je het typt.").waitFor();
  await shot(page, "w88-01-turn-on-tick-nl");
  assert.deepEqual(problems, []);
});

test("in every look the tick, the notice, the confirmation of Forget device, the switch and its pop-up are solid, with every word and edge at AA", { timeout: 240_000 }, async (t) => {
  const { door, page, problems, remember } = await setUp(t, { on: true });
  aTablet(door);
  for (const look of ["dark", "paper", "glass", "tinted"]) {
    await remember();
    await page.evaluate((l) => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: l, tint: "wall" })), look);
    await page.evaluate(() => void (location.hash = "#/devices"));
    await page.reload();
    await page.getByRole("heading", { level: 1, name: "Devices" }).waitFor();
    assert.equal(await page.locator(".yc-shell").getAttribute("data-look"), look);

    door.restart();
    const note = page.locator(".yc-unlocked-note");
    await note.getByText("This Mac unlocked your home.").waitFor({ timeout: 15_000 });
    assert.match(await note.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID, `${look}: the notice solid`);
    await page.waitForTimeout(300);
    let m = await measure(page, ".yc-unlocked-note");
    assert.deepEqual(m.failures, [], `${look}, the notice: ${m.text.ratio.toFixed(2)} ${m.text.what}; ${m.edge.ratio.toFixed(2)} ${m.edge.what}`);
    await shot(page, `w88-note-${look}`);
    await note.getByRole("button", { name: "Close" }).click();

    await row(page, "Sanne's iPad").getByText("Remembers the password").waitFor();
    m = await measure(page, ".settings .view");
    assert.deepEqual(m.failures, [], `${look}, the rows: ${m.text.ratio.toFixed(2)} ${m.text.what}; ${m.edge.ratio.toFixed(2)} ${m.edge.what}`);
    await openDevice(page, "Sanne's iPad");
    await page.locator(".device-part").getByRole("button", { name: "Forget device" }).click();
    const forget = dialog(page, "Forget “Sanne's iPad”?");
    assert.match(await forget.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID, `${look}: the confirmation solid`);
    await page.waitForTimeout(300);
    m = await measure(page, "dialog[open].enc");
    assert.deepEqual(m.failures, [], `${look}, the confirmation: ${m.text.ratio.toFixed(2)} ${m.text.what}; ${m.edge.ratio.toFixed(2)} ${m.edge.what}`);
    await shot(page, `w92-forget-device-${look}`);
    await forget.getByRole("button", { name: "Keep it" }).click();

    await page.evaluate(() => void (location.hash = "#/settings/security"));
    const toggle = page.getByRole("switch", { name: "Remember on this device" });
    await until(async () => (await toggle.getAttribute("aria-checked")) === "true");
    await toggle.click();
    await until(async () => (await toggle.getAttribute("aria-checked")) === "false");
    await page.waitForTimeout(300);
    m = await measure(page, ".settings .view");
    assert.deepEqual(m.failures, [], `${look}, the switch: ${m.text.ratio.toFixed(2)} ${m.text.what}; ${m.edge.ratio.toFixed(2)} ${m.edge.what}`);
    await shot(page, `w92-switch-${look}`);
    await toggle.click();
    const ask = dialog(page, "Remember on this device");
    assert.match(await ask.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID, `${look}: the pop-up solid`);
    await ask.getByLabel("Password", { exact: true }).fill("wrong");
    await ask.getByRole("button", { name: "Remember" }).click();
    await ask.getByText("That password is not right.").waitFor();
    door.encryption.state.wrong = 0;
    await page.waitForTimeout(300);
    m = await measure(page, "dialog[open].enc");
    assert.deepEqual(m.failures, [], `${look}, the pop-up: ${m.text.ratio.toFixed(2)} ${m.text.what}; ${m.edge.ratio.toFixed(2)} ${m.edge.what}`);
    await shot(page, `w92-switch-ask-${look}`);
    await ask.getByRole("button", { name: "Cancel" }).click();

    door.encryption.state.rememberers.delete(door.devices[0]!.id);
    door.restart();
    const locked = dialog(page, "Your home is locked");
    await locked.getByRole("checkbox", { name: "Remember on this device" }).waitFor({ timeout: 15_000 });
    await page.waitForTimeout(300);
    m = await measure(page, ".yc-locked");
    assert.deepEqual(m.failures, [], `${look}, the locked surface: ${m.text.ratio.toFixed(2)} ${m.text.what}; ${m.edge.ratio.toFixed(2)} ${m.edge.what}`);
    await shot(page, `w88-locked-tick-${look}`);
    await locked.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await locked.getByRole("checkbox", { name: "Remember on this device" }).uncheck();
    await locked.getByRole("button", { name: "Unlock" }).click();
    await locked.waitFor({ state: "detached", timeout: 15_000 });

    await page.evaluate(() => void (location.hash = "#/settings/security"));
    await page.getByRole("button", { name: "Turn off" }).waitFor();
    door.encryption.state.password = undefined;
    await page.reload();
    await page.getByRole("button", { name: "Turn on" }).click();
    const choose = dialog(page, "Choose a password");
    await choose.getByRole("checkbox", { name: "Remember on this device" }).waitFor();
    await page.waitForTimeout(300);
    m = await measure(page, "dialog[open].enc");
    assert.deepEqual(m.failures, [], `${look}, the tick: ${m.text.ratio.toFixed(2)} ${m.text.what}; ${m.edge.ratio.toFixed(2)} ${m.edge.what}`);
    await shot(page, `w88-turn-on-${look}`);
    await choose.getByRole("button", { name: "Cancel" }).click();
    door.encryption.turnOn(PASSWORD);
    door.encryption.state.rememberers.set(TABLET, "a-stand-in-secret");
  }
  assert.deepEqual(problems, []);
});
