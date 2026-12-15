import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { testDir } from "../support/dir.ts";
import { withIdeas } from "../support/ideas.ts";
import { onCanvas, pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function setUp(t: TestContext, lang: "en" | "nl" = "en") {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  door.flags.assistantRunning = true;
  withIdeas(door);
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", reducedMotion: "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, door.pairingLink());
  if (lang === "nl") await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
  return { door, page, problems };
}

function add(door: StandInFrontDoor, id: string, name: string, s: number, more: Record<string, unknown> = {}) {
  const at = new Date(Date.parse(door.devices[0]!.pairedAt) + s * 1000).toISOString();
  door.devices.push({ id, name, publicKey: id, fingerprint: "ABCD-ABCD-ABCD-ABCD", pairedAt: at, addedBy: "host", revokedAt: null, revokedBy: null, ...more });
  return at;
}
const later = (door: StandInFrontDoor, s: number) => new Date(Date.parse(door.devices[0]!.pairedAt) + s * 1000).toISOString();

const note = (page: Page) => page.locator(".yc-unlocked-note");

test("as the app opens: a new device, one added by a device and forgotten, a known one revoked on the host, changed keys; one at a time, oldest first, each until answered", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  assert.equal(await note(page).count(), 0, "nothing on the list after this device paired: nothing to tell");
  add(door, "dev-old", "Old Mac", -60);
  add(door, "dev-phone", "Anna's iPhone", 10);
  add(door, "dev-work", "Work laptop", 20, { addedBy: "dev-old" });
  Object.assign(door.devices.find((d) => d.id === "dev-old")!, { revokedAt: later(door, 30), revokedBy: "host" });
  door.keys.changed = { at: later(door, 40), reason: "count" };
  await page.reload();
  await onCanvas(page);

  const n = note(page);
  await n.getByText("New device “Anna's iPhone” paired at your home").waitFor();
  assert.equal(await n.evaluate((el) => el.classList.contains("yc-trusted")), true);
  assert.match(await n.evaluate((el) => getComputedStyle(el).backgroundColor), /^rgb\(/, "solid");
  await n.getByText(/^\d{1,2} \w+ 20\d\d, \d\d:\d\d$/).waitFor();
  await shot(page, "device-note-new-en");
  await n.getByRole("button", { name: "OK" }).click();

  await n.getByText("New device “Work laptop” paired by “Old Mac”").waitFor();
  await n.getByRole("button", { name: "Forget device" }).click();
  const confirm = page.getByRole("dialog", { name: "Forget “Work laptop”?" });
  await confirm.getByRole("button", { name: "Forget device" }).click();

  await n.getByText("“Old Mac” was revoked at your home").waitFor();
  assert.ok(door.engine.seen.some((s) => s.method === "DELETE" && s.url === "/supervisor/devices/dev-work" && s.device), "revoked by a signed request");
  assert.equal(door.devices.find((d) => d.id === "dev-work")!.revokedAt !== null, true);
  assert.equal(await n.getByRole("button", { name: "Forget device" }).count(), 0, "OK only");
  assert.equal(await n.getByRole("link", { name: "See your devices" }).getAttribute("href"), "#/devices");
  await shot(page, "device-note-gone-en");
  await n.getByRole("button", { name: "OK" }).click();

  await n.getByText(/^Your device keys were changed outside Your Canvas on \d{1,2} \w+ 20\d\d, \d\d:\d\d$/).waitFor();
  await shot(page, "device-note-keys-en");
  await n.getByRole("link", { name: "See your devices" }).click();
  await page.getByRole("dialog", { name: "Settings" }).waitFor();
  assert.equal(await n.count(), 1, "the link does not answer it");
  await n.getByRole("button", { name: "OK" }).click();
  await n.waitFor({ state: "detached" });

  await page.reload();
  await onCanvas(page);
  await page.waitForTimeout(1_000);
  assert.equal(await n.count(), 0, "answered stays answered");

  add(door, "dev-tab", "Kitchen tablet", 50);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await n.getByText("New device “Kitchen tablet” paired at your home").waitFor();
  await n.getByRole("button", { name: "OK" }).click();
  await page.evaluate(() => void (location.hash = "#/"));
  add(door, "dev-tv", "Living room", 60);
  await page.evaluate(() => void (location.hash = "#/settings"));
  await n.getByText("New device “Living room” paired at your home").waitFor();
  const inNote = () => n.evaluate((el) => el.contains(document.activeElement));
  for (let i = 0; i < 80 && !(await inNote()); i++) await page.keyboard.press("Tab");
  assert.equal(await inNote(), true, "the note is reached by Tab with Settings open");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => !!document.activeElement?.closest(".big-sheet")), true, "past the note Tab comes back to Settings");
  assert.deepEqual(problems, []);
});

test("in Dutch: the note's words, its date and buttons", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, "nl");
  add(door, "dev-old", "Oude Mac", -60);
  add(door, "dev-phone", "iPhone van Anna", 10, { addedBy: "dev-old" });
  Object.assign(door.devices.find((d) => d.id === "dev-old")!, { revokedAt: later(door, 30), revokedBy: "host" });
  door.keys.changed = { at: later(door, 40), reason: "count" };
  await page.reload();
  await onCanvas(page);
  const n = note(page);
  await n.getByText("Nieuw apparaat “iPhone van Anna” gekoppeld door “Oude Mac”").waitFor();
  assert.equal(await n.getAttribute("lang"), "nl");
  await n.getByText(/^\d{1,2} \w+ 20\d\d, \d\d:\d\d$/).waitFor();
  await n.getByRole("button", { name: "Apparaat vergeten" }).waitFor();
  await shot(page, "device-note-new-nl");
  await n.getByRole("button", { name: "Oké" }).click();
  await n.getByText("“Oude Mac” is thuis ingetrokken").waitFor();
  await n.getByRole("link", { name: "Bekijk je apparaten" }).waitFor();
  await shot(page, "device-note-gone-nl");
  await n.getByRole("button", { name: "Oké" }).click();
  await n.getByText(/^De sleutels van je apparaten zijn op \d{1,2} \w+ 20\d\d, \d\d:\d\d buiten Your Canvas om gewijzigd$/).waitFor();
  await shot(page, "device-note-keys-nl");
  assert.deepEqual(problems, []);
});
