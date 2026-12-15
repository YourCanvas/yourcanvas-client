import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import path from "node:path";
import type { AppUpdateState } from "../../src/program/app-update.ts";
import { pairProgram } from "../../src/program/paired.ts";
import { serveClient } from "../../src/program/serve.ts";
import type { SetupState } from "../../src/program/this-computer.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { introDone, onCanvas, pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { UPDATE_CHECK_SCRIPT } from "../../src/desktop/app-menu.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";
import { galleryIndexOf, WIDGET_FILES } from "../../src/page/demo/widgets.ts";
import { FORMAT } from "@yourcanvas/protocol/widget/format";

const MB = 1_000_000;
let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const button = (page: Page) => page.locator(".upd-e .upd-b");
const card = (page: Page) => page.locator(".upd-card");
const cover = (page: Page) => page.locator("dialog.update-cover");
const words = async (page: Page) => (await button(page).textContent())?.trim();
const cardButtons = (page: Page) => card(page).locator(".upd-bt button").allTextContents();
const tone = (page: Page) => page.locator(".upd-e").getAttribute("data-tone");

async function setUp(t: TestContext, { locale = "en-US", width = 1440, reducedMotion = "no-preference" as "reduce" | "no-preference" } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const phone = width < 600;
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height: phone ? 844 : 900 }, hasTouch: phone, colorScheme: "dark", locale, reducedMotion });
  t.after(() => context.close());
  const page = await context.newPage();
  await page.addInitScript(() => {
    if (location.protocol === "about:" || localStorage.getItem("yourcanvas-first-canvas")) return;
    localStorage.setItem("yourcanvas-first-canvas", JSON.stringify({ name: "Weekend", city: "Utrecht", personal: true, business: true, wall: { colour: "#2d4a5e" }, empty: false }));
  });
  await pairFromLink(page, door.pairingLink());
  await onCanvas(page);
  return { door, page };
}

test("a Linux home: the button and its card, once by itself, with Update and Later; Update asks the home, which says how far it is; Later keeps the button quiet and the card shut, also after a reload, until a newer release", { timeout: 90_000 }, async (t) => {
  const { door, page } = await setUp(t);
  assert.equal(await button(page).count(), 0, "nothing while this release is the newest");
  door.flags.newer = "0.0.12";
  await page.reload();
  await onCanvas(page);
  await until(async () => (await card(page).count()) === 1, 15_000);
  assert.equal(await words(page), "Update ready");
  assert.equal(await tone(page), "hot");
  assert.equal(await button(page).getAttribute("aria-expanded"), "true");
  assert.equal(await card(page).getAttribute("role"), "region");
  assert.equal(await card(page).locator("h2").textContent(), "A new Your Canvas is ready");
  assert.deepEqual(await cardButtons(page), ["Update", "Later"]);
  assert.equal(await card(page).locator(".upd-hd p").textContent(), "It downloads while you keep using your canvas.");
  await card(page).getByRole("button", { name: "Later" }).click();
  await until(async () => (await card(page).count()) === 0, 5_000);
  assert.equal(await tone(page), "quiet", "the button stays, quiet, as the way back");
  await page.reload();
  await onCanvas(page);
  await button(page).waitFor();
  await page.waitForTimeout(1_000);
  assert.deepEqual([await card(page).count(), await tone(page)], [0, "quiet"], "still answered after a reload");
  await button(page).click();
  await card(page).waitFor();
  assert.deepEqual(await cardButtons(page), ["Update", "Later"], "a click opens it again");
  await card(page).getByRole("button", { name: "Update" }).click();
  await until(() => door.flags.posted.includes("/supervisor/update {}"), 5_000);
  await until(async () => (await words(page)) === "Updating", 5_000);
  await button(page).click();
  await card(page).waitFor();
  assert.equal(await card(page).locator(".upd-bar.unknown").count(), 1, "indeterminate until the home says a size");
  assert.equal(await card(page).locator("[role=progressbar]").getAttribute("aria-valuenow"), null);
  assert.equal(await card(page).locator(".upd-num").count(), 0);
  door.flags.supervisor = { update: { version: "0.0.12", stage: "fetch", download: 900 * MB, fetched: 450 * MB } };
  await until(async () => (await words(page)) === "Updating · 50%", 10_000);
  assert.equal(await card(page).locator(".upd-num").textContent(), "450 of 900 MB");
  assert.equal(await card(page).locator("[role=progressbar]").getAttribute("aria-valuenow"), "50");
  assert.deepEqual(await card(page).locator(".upd-steps li").evaluateAll((li) => li.map((l) => `${l.className}: ${l.textContent}`)),
    ["now: Downloading what your home needs900 MB"]);
  door.flags.supervisor = { update: { version: "0.0.12", stage: "fetch", download: 1_300 * MB, fetched: 450 * MB } };
  await until(async () => (await card(page).locator(".upd-num").textContent()) === "450 of 1,300 MB", 10_000);
  assert.equal(await words(page), "Updating · 50%", "button and ring stay monotonic on retry");
  assert.equal(await card(page).locator("[role=progressbar]").getAttribute("aria-valuenow"), "50", "bar stays monotonic on retry");
  door.flags.supervisor = { update: { version: "0.0.12", stage: "switch", download: 1_300 * MB, fetched: 1_300 * MB } };
  await until(async () => (await cover(page).count()) === 1, 20_000);
  assert.equal(await cover(page).locator("h2").textContent(), "Your home is updating");
  door.flags.supervisor = { update: { version: "0.0.12", stage: "switch", failed: "It did not start." } };
  await until(async () => (await cover(page).count()) === 0, 20_000);
  await until(async () => (await words(page)) === "Update stopped", 5_000);
  door.flags.supervisor = {};

  door.flags.newer = "0.0.13";
  await page.reload();
  await onCanvas(page);
  await until(async () => (await card(page).count()) === 1, 15_000);
  assert.equal(await tone(page), "hot", "again for a newer release");
});

test("after a home's update: the turning ring and Checking the update while it checks itself, a click opens one sentence, then Updated to that version", { timeout: 60_000 }, async (t) => {
  const { door, page } = await setUp(t);
  door.flags.supervisor = { version: "0.0.12", checking: true };
  await page.reload();
  await onCanvas(page);
  await until(async () => (await words(page)) === "Checking the update", 15_000);
  assert.deepEqual([await tone(page), await button(page).locator(".upd-ring.turning").count(), await card(page).count()], ["plain", 1, 0], "the dark pill, no card by itself");
  assert.equal(await page.locator(".upd-e [role=status]").textContent(), "Checking the update", "a screen reader hears it");
  await button(page).click();
  await card(page).waitFor();
  assert.equal(await card(page).locator("h2").textContent(), "Checking the update");
  assert.equal(await card(page).locator(".upd-hd p").textContent(), "Your home makes sure 0.0.12 starts well and keeps running. It takes a few seconds.");
  assert.deepEqual(await cardButtons(page), [], "nothing to do");
  await page.keyboard.press("Escape");
  await until(async () => (await card(page).count()) === 0, 5_000);
  const asked = door.engine.seen.filter((s) => s.url === "/supervisor/state").length;
  await page.waitForTimeout(2_000);
  assert.ok(door.engine.seen.filter((s) => s.url === "/supervisor/state").length - asked >= 3, "read every half second while it checks");
  door.flags.supervisor = { version: "0.0.12", checking: false };
  await until(async () => (await words(page)) === "Updated to 0.0.12", 5_000);
  assert.equal(await page.locator(".upd-e p.upd-b[role=status]").count(), 1);
  await until(async () => (await button(page).count()) === 0, 10_000);
});

test("a home that goes back while it checks: the ring stops and the went-back card opens, no Updated to", { timeout: 60_000 }, async (t) => {
  const { door, page } = await setUp(t);
  door.flags.supervisor = { version: "0.0.12", checking: true };
  await page.reload();
  await onCanvas(page);
  await until(async () => (await words(page)) === "Checking the update", 15_000);
  door.flags.supervisor = { version: "0.0.11", checking: false, update: { version: "0.0.12", stage: "switch", failed: "It went back by itself.", wentBack: true } };
  await until(async () => (await words(page)) === "Update stopped", 5_000);
  await card(page).waitFor();
  assert.equal(await card(page).locator(".upd-hd p").textContent(), "The new version didn't run well, so your home went back to the version you had. Changes since the update are undone.");
  assert.equal(await page.getByText("Updated to").count(), 0);
});

test("on a phone the check is the round button, a tap opens its card; with less motion its arc fades in and out instead of turning; in Dutch too", { timeout: 60_000 }, async (t) => {
  const { door, page } = await setUp(t, { width: 390, reducedMotion: "reduce", locale: "nl-NL" });
  door.flags.supervisor = { version: "0.0.12", checking: true };
  await page.reload();
  await onCanvas(page);
  await until(async () => (await words(page)) === "Update controleren", 15_000);
  const b = (await button(page).boundingBox())!;
  assert.deepEqual([Math.round(b.width), Math.round(b.height)], [60, 60]);
  const ring = button(page).locator(".upd-ring");
  assert.equal(await ring.evaluate((e) => getComputedStyle(e).animationName), "none", "it does not turn");
  assert.equal(await ring.locator("circle + circle").evaluate((e) => getComputedStyle(e).animationName), "upd-fade");
  await button(page).tap();
  await card(page).waitFor();
  assert.equal(await card(page).locator(".upd-hd p").textContent(), "Your Canvas thuis kijkt of 0.0.12 goed start en blijft draaien. Dat duurt een paar seconden.");
  door.flags.supervisor = { version: "0.0.12", checking: false };
  await until(async () => (await words(page)) === "Bijgewerkt naar 0.0.12", 5_000);
});

test("an urgent release has no Later, but the one a going back set aside has", { timeout: 60_000 }, async (t) => {
  const { door, page } = await setUp(t);
  door.flags.newer = "0.0.12";
  door.flags.supervisor = { urgent: true };
  await page.reload();
  await onCanvas(page);
  await until(async () => (await card(page).count()) === 1, 15_000);
  assert.equal(await card(page).locator("h2").textContent(), "An important update is ready");
  assert.equal(await card(page).locator(".upd-hd p").textContent(), "It fixes something that can't wait.");
  assert.deepEqual(await cardButtons(page), ["Update"]);
  door.flags.supervisor = { urgent: true, restoredFrom: "0.0.12" };
  await page.reload();
  await onCanvas(page);
  await until(async () => (await card(page).count()) === 1, 15_000);
  assert.deepEqual(await cardButtons(page), ["Update", "Later"]);
});

const homeRow = (page: Page) => page.locator(".home-row .s-row").first();
const lookButton = (page: Page) => homeRow(page).locator(".upd-look");
const looked = (page: Page) => homeRow(page).locator(".upd-looked");

test("Check for updates on the row with the home's version, from a browser: the home only; Checking while it looks, then latest, or couldn't check, also for a home without the route; a newer one found is the update row instead", { timeout: 120_000 }, async (t) => {
  for (const width of [1440, 390]) {
    const { door, page } = await setUp(t, { width, reducedMotion: "reduce" });
    await page.evaluate(() => void (location.hash = "#/settings/home"));
    await lookButton(page).waitFor({ timeout: 15_000 });
    assert.equal(await lookButton(page).textContent(), "Check for updates");
    assert.equal(await looked(page).textContent(), "", "nothing said before a look");
    await shot(page, `update-check-button-${width}`);
    door.flags.check = { outcome: "ok", finds: undefined, checkMs: 1_500 };
    await lookButton(page).click();
    await until(async () => (await lookButton(page).textContent()) === "Checking…", 2_000);
    assert.equal(await lookButton(page).getAttribute("aria-disabled"), "true");
    await shot(page, `update-check-checking-${width}`);
    await until(async () => (await looked(page).textContent()) === "You have the latest version.", 10_000);
    assert.deepEqual([await lookButton(page).textContent(), await looked(page).getAttribute("role")], ["Check for updates", "status"]);
    await shot(page, `update-check-latest-${width}`);
    assert.deepEqual(door.flags.posted.filter((p) => p.includes("check")), ["/supervisor/update/check {}"], "the home only, once");
    for (const outcome of ["failed", "older", "unavailable"] as const) {
      door.flags.check = { outcome, finds: undefined, checkMs: 0 };
      await lookButton(page).click();
      await until(async () => (await looked(page).textContent()) === "Couldn't check. Try again later.", 10_000);
      if (outcome === "failed") await shot(page, `update-check-failed-${width}`);
    }
    door.flags.check = { outcome: "ok", finds: "0.0.12", checkMs: 0 };
    await lookButton(page).click();
    await page.locator(".upd-row").waitFor({ timeout: 10_000 });
    assert.equal(await page.locator(".upd-row .s-name").textContent(), "Your Canvas 0.0.12 is ready");
    assert.deepEqual([await lookButton(page).count(), await looked(page).textContent()], [0, ""], "no button and no line while an update waits");
  }
});

test("Check for updates in the app asks the app and the home; the native menu opens Home & devices and checks there, an offer it finds clears an earlier Later; in Dutch too", { timeout: 120_000 }, async (t) => {
  for (const lang of ["en", "nl"] as const) {
    const en = lang === "en";
    const app: Stand = { version: "0.0.17", state: { kind: "none" }, look: () => "failed" };
    const { page, posted, door } = await throughTheApp(t, { app, lang, kept: { "yourcanvas-update-later": "offer 0.0.18" } });
    await page.evaluate(() => void (location.hash = "#/settings/home"));
    await lookButton(page).waitFor({ timeout: 15_000 });
    assert.equal(await lookButton(page).textContent(), en ? "Check for updates" : "Zoeken naar updates");
    await lookButton(page).click();
    await until(async () => (await looked(page).textContent()) === (en ? "Couldn't check. Try again later." : "Zoeken lukte niet. Probeer het later opnieuw."), 10_000);
    assert.deepEqual([posted.filter((p) => p === "look").length, door.flags.posted.filter((p) => p.includes("check")).length], [1, 1], "the app's look and the home's");
    app.look = () => "ok";
    await lookButton(page).click();
    await until(async () => (await looked(page).textContent()) === (en ? "You have the latest version." : "Je hebt de nieuwste versie."), 10_000);
    await page.evaluate(() => void (location.hash = ""));
    await page.locator(".settings").waitFor({ state: "detached", timeout: 10_000 });
    app.look = () => ((app.newest = "0.0.18"), "ok");
    await page.evaluate(UPDATE_CHECK_SCRIPT);
    await page.locator(".upd-row").waitFor({ timeout: 10_000 });
    assert.equal(await page.evaluate(() => location.hash), "#/settings/home");
    assert.equal(await page.locator(".upd-row .s-name").textContent(), en ? "Your Canvas 0.0.18 is ready" : "Your Canvas 0.0.18 staat klaar");
    await page.evaluate(() => void (location.hash = ""));
    await until(async () => (await card(page).count()) === 1, 10_000);
    assert.equal(await tone(page), "hot", "the Later for 0.0.18 was cleared");
  }
});

test("going back from Settings: a row while the home keeps the release before, asked once more, then the cover until the home answers as it; a home that could not says so", { timeout: 90_000 }, async (t) => {
  const { door, page } = await setUp(t);
  door.flags.supervisor = { previous: { version: "0.0.10", madeAt: "2026-12-08T10:00:00.000Z", until: "2026-12-15T10:00:00.000Z" } };
  await page.reload();
  await onCanvas(page);
  await page.evaluate(() => void (location.hash = "#/settings/home"));
  const row = page.locator(".go-back", { hasText: "Go back to 0.0.10" });
  await row.waitFor({ timeout: 15_000 });
  assert.match((await row.textContent()) ?? "", /The version you had before\. Kept until December 15\./);
  await shot(page, "go-back-row");
  await row.getByRole("button", { name: "Go back" }).click();
  await shot(page, "go-back-ask");
  assert.match((await row.textContent()) ?? "", /Your home goes back to 0\.0\.10\. Changes since December 8 are undone\./);
  assert.deepEqual(await row.locator("button").allTextContents(), ["Cancel", "Go back"]);
  await row.getByRole("button", { name: "Go back" }).click();
  await until(() => door.flags.posted.includes('/supervisor/restore {"version":"0.0.10"}'), 5_000);
  await cover(page).waitFor({ timeout: 10_000 });
  assert.equal(await cover(page).locator("h2").textContent(), "Going back to 0.0.10");
  await shot(page, "go-back-cover");
  door.flags.supervisorStartedAt = "2026-12-08T11:00:00.000Z";
  await until(async () => (await cover(page).textContent())?.includes("Your home couldn't go back. Everything is as before.") === true, 20_000);
  await cover(page).getByRole("button", { name: "Back to your canvas" }).click();
  await until(async () => (await cover(page).count()) === 0, 5_000);
});

test("hidden while the chat panel is open, while arranging, under a sheet and during the tour; back after each", { timeout: 60_000 }, async (t) => {
  const { door, page } = await setUp(t);
  door.flags.newer = "0.0.12";
  await page.evaluate(() => localStorage.removeItem("yourcanvas-tour"));
  await page.reload();
  await onCanvas(page);
  const tip = page.getByRole("dialog", { name: "Where do you want your menu?" });
  await tip.waitFor();
  await page.waitForTimeout(1500);
  assert.equal(await button(page).count(), 0, "not during the tour");
  await page.keyboard.press("Escape");
  await until(async () => (await tip.count()) === 0, 5_000);
  await until(async () => (await button(page).count()) === 1, 15_000);
  for (const [away, back] of [["#/chat", "#/"], ["#/settings", "#/"]] as const) {
    await page.evaluate((h) => void (location.hash = h), away);
    await until(async () => (await button(page).count()) === 0, 5_000);
    await page.evaluate((h) => void (location.hash = h), back);
    await until(async () => (await button(page).count()) === 1, 5_000);
  }
  await page.locator("#bar-arrange").click();
  await until(async () => (await button(page).count()) === 0, 5_000);
  await page.locator("#bar-arrange").click();
  await until(async () => (await button(page).count()) === 1, 5_000);
});

type Stand = { version: string; newest?: string; download?: string; byHand?: boolean; state: AppUpdateState; look?: () => "ok" | "failed" | "unavailable" };

async function throughTheApp(t: TestContext, { newer, app, takeover, lang = "en", width = 1440, look = "glass", started, elsewhere = false, older = false, kept = {}, clock = false, home: homeVersion }: { newer?: string; app: Stand; takeover?: { version: string; state: SetupState }; lang?: "en" | "nl"; width?: number; look?: "glass" | "paper"; started?: SetupState; elsewhere?: boolean; older?: boolean; kept?: Record<string, string>; clock?: boolean; home?: string }) {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir, { client: await builtClient() });
  t.after(() => door.close());
  door.flags.newer = newer;
  if (homeVersion) door.flags.supervisor = { version: homeVersion };
  const home = path.join(dir, "home");
  await pairProgram(home, door.pairingLink(), "Anna's Mac");
  if (!elsewhere) door.thisMachine.add(door.devices[0]!.id);
  const posted: string[] = [];
  const appUpdate = {
    get version() { return app.version; }, get byHand() { return app.byHand; }, newest: () => app.newest, download: () => app.download, urgent: () => false, look: async () => (posted.push("look"), app.look?.() ?? "ok"), finishing: () => undefined, state: () => app.state,
    start: async (v: string) => (posted.push(`app ${v}`), app.state),
    finish: async () => {
      posted.push("finish");
      if (app.state.kind !== "ready") throw new Error("No update waits to be finished.");
      app.state = { kind: "running", version: app.state.version, step: "home", stage: "unpack", app: app.state.app, home: app.state.home, have: app.state.app + app.state.home };
      return app.state;
    },
  };
  const thisMac = {
    state: async () => takeover!.state, start: async () => { throw new Error("no"); }, remove: async () => {}, homeFirst: async () => false, homeBytes: () => 0, canRestart: () => false, restart: async () => {},
    pendingUpdate: async () => (takeover?.state.kind === "done" ? undefined : takeover?.version),
    update: async () => (posted.push(`thisMac ${takeover!.version}`), started && (takeover!.state = started), takeover!.state),
    homeGone: async () => false, notSetUp: async () => false, aroundAgain: async () => {},
  };
  const served = await serveClient({ home, port: 0, files: await builtClient(), appUpdate, thisMac });
  t.after(() => served.close());
  const height = width < 600 ? 844 : 900;
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: "dark", locale: "en-US", reducedMotion: "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  door.flags.older = older;
  if (!older) await introDone(page);
  await page.addInitScript(({ lang, look, kept }) => {
    if (location.protocol === "about:" || sessionStorage.getItem("kept")) return;
    sessionStorage.setItem("kept", "1");
    localStorage.setItem("yourcanvas-language", lang);
    localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: look, tint: "wall" }));
    for (const [k, v] of Object.entries(kept)) localStorage.setItem(k, v);
  }, { lang, look, kept });
  if (clock) await page.clock.install();
  await page.goto(served.opening);
  if (!older) await onCanvas(page);
  return { page, posted, door, app, served };
}

const running = (o: Partial<Extract<AppUpdateState, { kind: "running" }>> = {}): AppUpdateState => ({ kind: "running", version: "0.0.18", step: "fetch", app: 203 * MB, home: 677 * MB, have: 0, ...o });
const ready: AppUpdateState = { kind: "ready", version: "0.0.18", app: 203 * MB, home: 677 * MB };

const apart = (a: { x: number; y: number; width: number; height: number }, b: typeof a) => a.y + a.height <= b.y || b.y + b.height <= a.y || a.x + a.width <= b.x || b.x + b.width <= a.x;

test("through the Mac app: offered, the ring filling while it downloads, its card on a click, folded by hand, ready, Later, the row in Settings, finished under the cover, done after the restart", { timeout: 120_000 }, async (t) => {
  const app: Stand = { version: "0.0.17", state: { kind: "none" } };
  const { page, posted, door } = await throughTheApp(t, { newer: "0.0.18", app });
  await card(page).waitFor();
  assert.deepEqual([await words(page), await tone(page)], ["Update ready", "hot"]);
  assert.equal(await card(page).locator("h2").textContent(), "A new Your Canvas is ready");
  assert.equal(await card(page).locator(".upd-fine").textContent(), "Finishing takes a few seconds.");
  assert.deepEqual(await cardButtons(page), ["Update", "Later"]);
  assert.ok(apart((await button(page).boundingBox())!, (await page.locator(".dock-open").boundingBox())!));

  app.state = running({ have: 61 * MB });
  await card(page).getByRole("button", { name: "Update" }).click();
  await until(async () => posted.includes("app 0.0.18") && (await words(page)) === "Updating · 30%", 10_000);
  assert.equal(await card(page).count(), 0, "while it downloads only the button");
  assert.equal(await button(page).getAttribute("aria-expanded"), "false");
  await button(page).click();
  await card(page).waitFor();
  assert.equal(await card(page).locator(".upd-num").textContent(), "61 of 203 MB");
  assert.equal(await card(page).locator("[role=progressbar]").getAttribute("aria-valuenow"), "30");
  assert.deepEqual(await card(page).locator(".upd-steps li").evaluateAll((li) => li.map((l) => `${l.className}: ${l.textContent}`)),
    ["now: Downloading the app203 MB", "later: Checking it's safe", "later: Downloading what your home needs677 MB"]);
  assert.equal(await card(page).locator(".upd-ft").textContent(), "Then a few seconds to finish. We'll ask first.");
  assert.doesNotMatch((await card(page).textContent()) ?? "", /min left|goes on from/, "no time left, no resume promised");
  app.state = running({ step: "home", stage: "fetch", home: 0, have: 0 });
  await until(async () => (await card(page).locator(".upd-bar.unknown").count()) === 1, 5_000);
  assert.equal(await words(page), "Updating");
  assert.equal(await card(page).locator("[role=progressbar]").getAttribute("aria-valuenow"), null);
  assert.equal(await card(page).locator(".upd-num").count(), 0);
  app.state = running({ step: "home", stage: "fetch", home: 677 * MB, have: 339 * MB });
  await until(async () => (await words(page)) === "Updating · 50%", 5_000);
  assert.equal(await card(page).locator(".upd-num").textContent(), "339 of 677 MB");
  assert.equal(await card(page).locator("[role=progressbar]").getAttribute("aria-valuenow"), "50");
  assert.deepEqual(await card(page).locator(".upd-steps li").evaluateAll((li) => li.map((l) => `${l.className}: ${l.textContent}`)),
    ["done: Downloading the app203 MB", "done: Checking it's safe", "now: Downloading what your home needs677 MB"]);
  await page.keyboard.press("Escape");
  await until(async () => (await card(page).count()) === 0, 2_000);
  await button(page).click();
  await card(page).waitFor();
  await card(page).getByRole("button", { name: "Fold" }).click();
  await until(async () => (await card(page).count()) === 0, 2_000);

  app.state = ready;
  await until(async () => (await card(page).count()) === 1, 10_000);
  assert.deepEqual([await words(page), await tone(page)], ["Finish update", "hot"]);
  assert.equal(await card(page).locator("h2").textContent(), "Ready to finish");
  assert.deepEqual(await cardButtons(page), ["Finish now", "Later"]);
  await card(page).getByRole("button", { name: "Later" }).click();
  await until(async () => (await card(page).count()) === 0, 2_000);
  assert.deepEqual([await words(page), await tone(page)], ["Finish update", "quiet"], "the quiet way back");

  await page.evaluate(() => void (location.hash = "#/settings/home"));
  const row = page.locator(".upd-row");
  await row.waitFor();
  await page.getByRole("dialog", { name: "Settings" }).getByRole("heading", { name: "Home & devices", exact: true, level: 1 }).waitFor();
  assert.equal(await page.locator(".home-part .yc-pg-main > :first-child").evaluate((el) => el.classList.contains("upd-row")), true, "the first thing in the part");
  assert.equal(await page.locator(".settings .srail a[aria-current=page] small").textContent(), "Update");
  assert.equal(await row.locator(".s-name").textContent(), "Your Canvas 0.0.18 is ready");
  assert.equal(await row.locator(".s-sub").textContent(), "Finishing takes a few seconds. Your canvas pauses meanwhile.");
  await row.getByRole("button", { name: "Finish update" }).click();
  await cover(page).waitFor({ timeout: 10_000 });
  assert.ok(posted.includes("finish"));
  assert.equal(await cover(page).evaluate((d) => d.matches(":modal")), true, "nothing under it can be reached");
  const logoLeft = (tb: string) => page.evaluate((v) => { document.documentElement.style.setProperty("--tb-l", v); return document.querySelector("dialog.update-cover .uc-logo")!.getBoundingClientRect().left; }, tb);
  assert.equal(await logoLeft("0px"), 40);
  assert.equal(await logoLeft("88px"), 88, "right of the window buttons");
  await page.evaluate(() => document.documentElement.style.removeProperty("--tb-l"));
  assert.equal(await cover(page).locator("h2").textContent(), "Finishing the update");
  assert.deepEqual(await cover(page).locator(".uc-steps li").evaluateAll((li) => li.map((l) => l.className)), ["done", "done", "done", "now", "later"]);
  assert.equal(await cover(page).locator(".uc-steps li.now p").textContent(), "It takes a moment. You don't need to do anything.");
  await page.keyboard.press("Escape");
  await page.waitForTimeout(300);
  assert.equal(await cover(page).isVisible(), true, "Escape does not take it away");
  app.state = { kind: "done", version: "0.0.18" };
  await until(async () => (await cover(page).locator(".uc-steps li.now b").textContent()) === "Restarting Your Canvas", 10_000);
  assert.equal(await page.evaluate(() => localStorage.getItem("yourcanvas-updated-to")), "0.0.18", "kept for the new app");

  app.version = "0.0.18";
  door.flags.newer = undefined;
  app.state = { kind: "none" };
  await page.evaluate(() => void (location.hash = "#/"));
  await page.reload();
  await until(async () => (await button(page).count()) === 1 && (await words(page)) === "Updated to 0.0.18", 10_000);
  assert.equal(await page.locator(".upd-e [role=status]").count(), 1);
  await until(async () => (await button(page).count()) === 0, 10_000);
  assert.equal(await page.evaluate(() => localStorage.getItem("yourcanvas-updated-to")), "");
});

test("a card opened by hand while it downloads stays open until folded", { timeout: 60_000 }, async (t) => {
  const app: Stand = { version: "0.0.17", state: running({ have: 61 * MB }) };
  const { page } = await throughTheApp(t, { newer: "0.0.18", app, clock: true });
  await until(async () => (await words(page)) === "Updating · 30%", 10_000);
  await button(page).click();
  await card(page).waitFor();
  await page.clock.fastForward(60_000);
  await page.waitForTimeout(300);
  assert.equal(await card(page).count(), 1, "still open a minute later");
  assert.equal(await button(page).getAttribute("aria-expanded"), "true");
});

test("a card the app opens by itself folds after a few seconds once it shows, to the button; one the person points at stays", { timeout: 60_000 }, async (t) => {
  const app: Stand = { version: "0.0.17", state: { kind: "none" } };
  const { page } = await throughTheApp(t, { newer: "0.0.18", app, clock: true });
  await card(page).waitFor();
  await page.evaluate(() => void (location.hash = "#/chat"));
  await until(async () => (await button(page).count()) === 0, 5_000);
  await page.clock.fastForward(7_000);
  await page.evaluate(() => void (location.hash = "#/"));
  await until(async () => (await button(page).count()) === 1, 5_000);
  assert.equal(await card(page).count(), 1, "not folded while hidden");
  await page.clock.fastForward(7_000);
  await until(async () => (await card(page).count()) === 0, 2_000);
  assert.deepEqual([await words(page), await tone(page), await button(page).getAttribute("aria-expanded")], ["Update ready", "hot", "false"]);
  await page.reload();
  await card(page).waitFor();
  await card(page).hover();
  await page.clock.fastForward(60_000);
  await page.waitForTimeout(300);
  assert.equal(await card(page).count(), 1, "still open a minute later");
});

test("a failure colours the button and opens its card by itself; Later keeps the coloured button; Try again starts it again; in Dutch too", { timeout: 60_000 }, async (t) => {
  const app: Stand = { version: "0.0.17", state: { kind: "failed", version: "0.0.18", code: "fetch", why: "an English sentence for the log" } };
  for (const lang of ["en", "nl"] as const) {
    const { page, posted } = await throughTheApp(t, { newer: "0.0.18", app, lang });
    await card(page).waitFor();
    assert.deepEqual([await words(page), await tone(page)], [lang === "en" ? "Update stopped" : "Update gestopt", "bad"]);
    assert.equal(await card(page).locator("h2").textContent(), lang === "en" ? "The download stopped" : "Het downloaden stopte");
    assert.equal(await page.getByText("an English sentence for the log").count(), 0, "the log's sentence is not shown");
    assert.deepEqual(await cardButtons(page), lang === "en" ? ["Try again", "Later"] : ["Opnieuw", "Later"]);
    if (lang === "nl") continue;
    await card(page).getByRole("button", { name: "Later" }).click();
    await until(async () => (await card(page).count()) === 0, 2_000);
    assert.equal(await tone(page), "bad", "Later keeps the coloured button");
    await button(page).click();
    await card(page).getByRole("button", { name: "Try again" }).click();
    await until(async () => posted.includes("app 0.0.18"), 5_000);
    await until(async () => (await card(page).count()) === 1 && (await tone(page)) === "bad", 10_000);
  }
});

test("a failure the app cannot get past itself (a folder it cannot write to, an AppImage run unpacked): Download instead of Try again, to the newest release's file; in Dutch too", { timeout: 60_000 }, async (t) => {
  const download = "https://yourcanvas.ai/releases/v0.0.18/yourcanvas-0.0.18-linux-x64.AppImage";
  for (const [code, lang] of [["other", "en"], ["place", "nl"]] as const) {
    const app: Stand = { version: "0.0.17", newest: "0.0.18", download, state: { kind: "failed", version: "0.0.18", code, why: "log", ...(code === "place" ? { folder: "/home/anna/Apps" } : {}) } };
    const { page } = await throughTheApp(t, { app, lang });
    await card(page).waitFor();
    assert.equal(await card(page).locator(".upd-hd p").textContent(), code === "other" ? "You can download the new version from yourcanvas.ai." : "De nieuwe versie kon niet in /home/anna/Apps worden gezet. Download hem op yourcanvas.ai.");
    assert.deepEqual(await cardButtons(page), ["Later"]);
    const link = card(page).getByRole("link", { name: lang === "en" ? "Download" : "Downloaden" });
    assert.deepEqual([await link.getAttribute("href"), await link.getAttribute("target")], [download, "_blank"]);
  }
});

test("an app installed from the .deb offers the new .deb to download, never a failure: the card and the row in Settings; in Dutch too", { timeout: 60_000 }, async (t) => {
  const download = "https://yourcanvas.ai/releases/v0.0.18/yourcanvas-0.0.18-linux-x64.deb";
  for (const lang of ["en", "nl"] as const) {
    const app: Stand = { version: "0.0.17", newest: "0.0.18", download, byHand: true, state: { kind: "none" } };
    const { page, posted } = await throughTheApp(t, { app, lang });
    await card(page).waitFor();
    const en = lang === "en";
    assert.equal(await card(page).locator("h2").textContent(), en ? "Version 0.0.18 is ready" : "Versie 0.0.18 staat klaar");
    assert.equal(await card(page).locator(".upd-hd p").textContent(), en ? "Download it and open it to install. Your canvases stay as they are." : "Download hem en open hem om te installeren. Je canvassen blijven zoals ze zijn.");
    assert.deepEqual(await cardButtons(page), [en ? "Later" : "Later"]);
    const link = card(page).getByRole("link", { name: en ? "Download" : "Downloaden" });
    assert.deepEqual([await link.getAttribute("href"), await link.getAttribute("target")], [download, "_blank"]);
    assert.notEqual(await tone(page), "bad");
    await page.evaluate(() => void (location.hash = "#/settings/home"));
    const row = page.locator(".upd-row");
    await row.waitFor();
    assert.equal(await row.locator(".s-name").textContent(), en ? "Version 0.0.18 is ready" : "Versie 0.0.18 staat klaar");
    assert.equal(await row.getByRole("link", { name: en ? "Download" : "Downloaden" }).getAttribute("href"), download);
    assert.equal(await row.getByRole("button").count(), 0, "nothing that starts an update the app cannot do");
    assert.deepEqual(posted, [], "no update asked of the app");
  }
});

test("before pairing, an app older than the home says so on the pairing step, with the link to the newest app (paired, its own update is offered)", { timeout: 60_000 }, async (t) => {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir, { client: await builtClient() });
  t.after(() => door.close());
  door.flags.newerHome = true;
  const download = "https://yourcanvas.ai/releases/v0.0.18/yourcanvas-0.0.18-windows-x64.exe";
  const appUpdate = { version: "0.0.17", newest: () => "0.0.18", download: () => download, urgent: () => false, look: async () => "ok" as const, finishing: () => undefined, state: () => ({ kind: "none" as const }), start: async () => ({ kind: "none" as const }), finish: async () => ({ kind: "none" as const }) };
  const served = await serveClient({ home: path.join(dir, "home"), port: 0, files: await builtClient(), appUpdate });
  t.after(() => served.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "dark", locale: "en-US", reducedMotion: "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  await page.goto(served.opening);
  await page.evaluate(() => void (location.hash = "#/welcome/pair"));
  await page.locator("input[name=link]").fill(door.pairingLink());
  await page.getByRole("button", { name: "Connect" }).click();
  await page.getByRole("alert").filter({ hasText: "older" }).waitFor({ timeout: 15_000 });
  assert.equal(await page.locator(".pair-step .oops").textContent(), "This app is older than your home. Update the app to carry on.");
  const link = page.getByRole("link", { name: "Download the new app" });
  await link.waitFor();
  assert.deepEqual([await link.getAttribute("href"), await link.getAttribute("target")], [download, "_blank"]);
});

test("a cover that ended well is over: a later failure of another update shows its card, not a switch that went back (the program read again within its minute)", { timeout: 120_000 }, async (t) => {
  const takeover: { version: string; state: SetupState } = { version: "0.0.18", state: { kind: "running", stage: "unpack", progress: 0.9, fetched: MB, download: MB, removable: false } };
  const app: Stand = { version: "0.0.18", state: { kind: "none" } };
  const { page } = await throughTheApp(t, { app, takeover });
  await cover(page).waitFor({ timeout: 10_000 });
  takeover.state = { kind: "done", stage: "pair", progress: 1, fetched: MB, download: MB, removable: false };
  await until(async () => (await cover(page).count()) === 0, 10_000);
  app.newest = "0.0.19";
  app.state = { kind: "failed", version: "0.0.19", code: "fetch", why: "log" };
  await until(async () => (await card(page).count()) === 1, 70_000);
  assert.equal(await card(page).locator("h2").textContent(), "The download stopped");
  assert.equal(await cover(page).count(), 0);
});

test("a switch that fails under the cover says so there: the home went back; Back to your canvas leaves the coloured button, Try again starts again", { timeout: 60_000 }, async (t) => {
  const app: Stand = { version: "0.0.17", state: running({ step: "home", stage: "unpack", have: 880 * MB }) };
  const { page, posted } = await throughTheApp(t, { newer: "0.0.18", app });
  await cover(page).waitFor({ timeout: 10_000 });
  await page.route("**/program/update", (r) => r.abort());
  await page.waitForTimeout(4_500);
  assert.equal(await cover(page).locator("h2").textContent(), "Finishing the update");
  await page.unroute("**/program/update");
  app.state = { kind: "failed", version: "0.0.18", code: "home", why: "an English sentence for the log" };
  await until(async () => (await cover(page).locator("h2").textContent()) === "The update didn't work", 10_000);
  assert.equal(await cover(page).locator(".uc-lead").textContent(), "Your home went back to the version you had. Everything is as before.");
  assert.equal(await cover(page).locator(".uc-steps li.stop p").textContent(), "Your home couldn't switch over.");
  assert.equal(await card(page).count(), 0, "no card behind it");
  await cover(page).getByRole("button", { name: "Back to your canvas" }).click();
  await until(async () => (await cover(page).count()) === 0, 5_000);
  assert.deepEqual([await words(page), await tone(page), await card(page).count()], ["Update stopped", "bad", 0]);
  assert.equal(await page.evaluate(() => localStorage.getItem("yourcanvas-updated-to")), "", "no done for a switch that failed");
  await button(page).click();
  await card(page).getByRole("button", { name: "Try again" }).click();
  await until(async () => posted.includes("app 0.0.18"), 5_000);
});

test("an app whose home runs elsewhere updates itself once its own look found a newer release; once it is that release, it asks the home's own update", { timeout: 90_000 }, async (t) => {
  {
    const { page, posted } = await throughTheApp(t, { elsewhere: true, app: { version: "0.0.17", newest: "0.0.18", state: { kind: "none" } } });
    await card(page).waitFor();
    assert.deepEqual(await cardButtons(page), ["Update", "Later"]);
    await card(page).getByRole("button", { name: "Update" }).click();
    await until(async () => posted.length === 1, 5_000);
  }
  const { page } = await throughTheApp(t, { elsewhere: true, newer: "0.0.18", app: { version: "0.0.18", state: { kind: "none" } } });
  await card(page).waitFor();
  assert.deepEqual(await cardButtons(page), ["Update", "Later"], "the home's own, once the app is that release");
});

test("on a phone: a round button left of the assistant's bar, which is 68 px narrower with its words whole; the card spans the width above both", { timeout: 60_000 }, async (t) => {
  const app: Stand = { version: "0.0.17", state: { kind: "none" } };
  const { page } = await throughTheApp(t, { newer: "0.0.18", app, width: 390 });
  await card(page).waitFor();
  const b = (await button(page).boundingBox())!;
  const dock = (await page.locator(".dock-open").boundingBox())!;
  const c = (await card(page).boundingBox())!;
  assert.deepEqual([Math.round(b.width), Math.round(b.height), Math.round(b.x)], [60, 60, 12]);
  assert.equal(Math.round(dock.x), 80, "the bar 68 px narrower");
  assert.ok(apart(b, dock));
  assert.equal(await page.locator(".dock-open b").evaluate((e) => e.scrollWidth <= e.clientWidth), true, "its words whole");
  assert.deepEqual([Math.round(c.x), Math.round(c.width)], [12, 366]);
  assert.ok(c.y + c.height <= Math.min(b.y, dock.y), "above both");
  assert.equal(await button(page).getAttribute("aria-label"), null);
  assert.equal(await words(page), "Update ready", "the words are its name, hidden only from sight");
  assert.equal(await button(page).locator(".upd-w").evaluate((e) => e.getBoundingClientRect().width <= 1), true);
});

test("an app updated by one from before the home went first: while it takes its home over, the button says so, not that the home is older nor out of reach; the cover from its switch; once done the canvas is read again", { timeout: 90_000 }, async (t) => {
  for (const [lang, width] of [["en", 1440], ["nl", 390]] as const) {
    const takeover: { version: string; state: SetupState } = { version: "0.0.18", state: { kind: "running", stage: "fetch", progress: 0.3, fetched: 360 * MB, download: 1_200 * MB, removable: false } };
    const { page, door } = await throughTheApp(t, { app: { version: "0.0.18", state: { kind: "none" } }, takeover, lang, width, older: true });
    await until(async () => (await button(page).count()) === 1, 15_000);
    assert.equal(await words(page), lang === "en" ? "Updating · 30%" : "Bijwerken · 30%");
    const body = (await page.locator("body").textContent()) ?? "";
    assert.doesNotMatch(body, /older than this app|ouder dan deze app|can't reach|niet bereikbaar/i);
    assert.equal(await page.locator(".home-line, .cv-away").count(), 0);
    takeover.state = { ...takeover.state, stage: "unpack" } as SetupState;
    await cover(page).waitFor({ timeout: 10_000 });
    assert.equal(await cover(page).locator("h2").textContent(), lang === "en" ? "Your home is updating" : "Your Canvas thuis wordt bijgewerkt");
    door.flags.older = false;
    takeover.state = { kind: "done", stage: "pair", progress: 1, fetched: 1_200 * MB, download: 1_200 * MB, removable: false };
    await until(async () => (await cover(page).count()) === 0, 10_000);
    await onCanvas(page);
    assert.equal(await button(page).count(), 0);
  }
});

test("a home that restarts locked during the switch: its unlock surface waits until the cover is gone", { timeout: 60_000 }, async (t) => {
  const app: Stand = { version: "0.0.16", state: running({ step: "home", stage: "unpack", have: 880 * MB }) };
  const { page, door } = await throughTheApp(t, { newer: "0.0.18", app });
  await cover(page).waitFor({ timeout: 10_000 });
  door.encryption.turnOn("a long password for the test");
  door.restart();
  const unlock = page.getByRole("dialog", { name: "Your home is locked" });
  await page.waitForTimeout(3_000);
  assert.equal(await unlock.count(), 0, "not over the cover");
  app.state = { kind: "failed", version: "0.0.18", code: "home", why: "an English sentence for the log" };
  await until(async () => (await cover(page).locator("h2").textContent()) === "The update didn't work", 10_000);
  await cover(page).getByRole("button", { name: "Back to your canvas" }).click();
  await unlock.waitFor({ timeout: 10_000 });
});

test("a window reloaded while the home restarts locked during the switch shows the cover, not the unlock; the unlock once the cover is gone", { timeout: 60_000 }, async (t) => {
  const app: Stand = { version: "0.0.16", state: running({ step: "home", stage: "unpack", have: 880 * MB }) };
  const { page, door } = await throughTheApp(t, { newer: "0.0.18", app });
  await cover(page).waitFor({ timeout: 10_000 });
  door.encryption.turnOn("a long password for the test");
  door.restart();
  await page.reload();
  await cover(page).waitFor({ timeout: 10_000 });
  const unlock = page.getByRole("dialog", { name: "Your home is locked" });
  await page.waitForTimeout(3_000);
  assert.equal(await unlock.count(), 0, "not over the cover");
  assert.equal(await cover(page).locator("h2").textContent(), "Finishing the update");
  app.state = { kind: "failed", version: "0.0.18", code: "home", why: "an English sentence for the log" };
  await until(async () => (await cover(page).locator("h2").textContent()) === "The update didn't work", 10_000);
  await cover(page).getByRole("button", { name: "Back to your canvas" }).click();
  await unlock.waitFor({ timeout: 10_000 });
});

test("the home server's line, when it shows too, stands above the button; on the left menu the button keeps clear of it", { timeout: 60_000 }, async (t) => {
  const { page } = await throughTheApp(t, { newer: "0.0.18", app: { version: "0.0.17", state: running({ have: 61 * MB }) }, kept: { "yourcanvas-menu": "left" } });
  await button(page).waitFor();
  const b = (await button(page).boundingBox())!;
  const rail = await page.locator(".cv-rail").boundingBox();
  if (rail) assert.ok(b.x >= rail.x + rail.width, "clear of the left menu");
  await page.evaluate(() => {
    const line = document.createElement("a");
    line.className = "home-line yc-base wrong";
    line.textContent = "The assistant engine isn't running.";
    document.querySelector(".yc-shell")!.append(line);
  });
  const line = (await page.locator(".home-line").last().boundingBox())!;
  assert.ok(line.y + line.height <= b.y, "above the button");
  await button(page).click();
  const c = (await card(page).boundingBox())!;
  assert.ok(c.y + c.height <= line.y, "the card above the line, not over it");
});

test("screens of every state", { timeout: 600_000, skip: !process.env.YC_SHOTS }, async (t) => {
  const states: [string, AppUpdateState, { open?: boolean; hash?: string; kept?: Record<string, string>; version?: string }?][] = [
    ["offer", { kind: "none" }],
    ["down", running({ have: 61 * MB })],
    ["down-open", running({ step: "home", stage: "fetch", have: 339 * MB }), { open: true }],
    ["ready", ready],
    ["later", ready, { kept: { "yourcanvas-update-later": "ready 0.0.18" } }],
    ["settings-row", ready, { kept: { "yourcanvas-update-later": "ready 0.0.18" }, hash: "#/settings/home" }],
    ["cover", running({ step: "home", stage: "unpack", have: 880 * MB })],
    ["failed", { kind: "failed", version: "0.0.18", code: "fetch", why: "log" }],
    ["done", { kind: "none" }, { kept: { "yourcanvas-updated-to": "0.0.18" }, version: "0.0.18" }],
  ];
  for (const width of [1440, 390]) {
    for (const lang of ["en", "nl"] as const) {
      for (const look of ["glass", "paper"] as const) {
        for (const [name, state, o = {}] of states) {
          const app: Stand = { version: o.version ?? "0.0.17", state };
          const { page } = await throughTheApp(t, { newer: o.version ? undefined : "0.0.18", app, lang, width, look, kept: o.kept ?? {} });
          if (o.hash) await page.evaluate((h) => void (location.hash = h), o.hash);
          if (name === "cover") await cover(page).waitFor();
          else if (o.hash) await page.locator(".upd-row").waitFor();
          else await button(page).waitFor();
          if (o.open) await button(page).click();
          await page.waitForTimeout(500);
          await shot(page, `${name}-${lang}-${look}-${width}`);
          await page.context().close();
        }
      }
    }
  }
});

test("Restart your home first lets running tasks end: the row says how many it waits for, with Restart now", { timeout: 90_000 }, async (t) => {
  const { door, page } = await setUp(t);
  await page.evaluate(() => void (location.hash = "#/settings/home"));
  const row = page.locator(".s-row", { hasText: "Restart your home" });
  await row.getByRole("button", { name: "Restart" }).click();
  await row.getByRole("button", { name: "Restart" }).click();
  await until(() => door.flags.posted.includes("/supervisor/restart {}"), 5_000);
  door.flags.supervisor = { waiting: { for: "restart", tasks: 2 } };
  await row.getByText("Waiting for 2 tasks to finish").waitFor({ timeout: 10_000 });
  await shot(page, "restart-waiting-en");
  door.flags.supervisor = { waiting: { for: "restart", tasks: 1 } };
  await row.getByText("Waiting for 1 task to finish").waitFor({ timeout: 10_000 });
  await row.getByRole("button", { name: "Restart now" }).click();
  await until(() => door.flags.posted.includes('/supervisor/restart {"now":true}'), 5_000);
  door.flags.supervisor = { waiting: { for: "update", tasks: 1 } };
  await row.getByText("Your home is restarting.").waitFor({ timeout: 10_000 });
  assert.equal(await row.getByRole("button").count(), 0, "an update's wait is not the restart's");
});

test("a 0.0.63 app on a 0.0.64 home: the update says the home is ahead, without Later, also in Settings; Discover says so with Update, which starts the app's update", { timeout: 120_000 }, async (t) => {
  const newer = { ...WIDGET_FILES[0], id: "newer", format: FORMAT + 1 };
  const said = {
    en: { title: "Your home runs a newer version", lead: "This app is older than your home. Update it to see everything your home can do.", discover: "This app is older than your home. Update it to see 1 more widget.", update: "Update" },
    nl: { title: "Your Canvas thuis draait een nieuwere versie", lead: "Deze app is ouder dan Your Canvas thuis. Werk hem bij om alles te zien wat Your Canvas thuis kan.", discover: "Deze app is ouder dan Your Canvas thuis. Werk hem bij om nog 1 widget te zien.", update: "Bijwerken" },
  } as const;
  for (const lang of ["en", "nl"] as const) {
    const w = said[lang];
    const app: Stand = { version: "0.0.63", newest: "0.0.64", state: { kind: "none" } };
    const { page, posted, door } = await throughTheApp(t, { app, home: "0.0.64", lang, kept: { "yourcanvas-update-later": "offer 0.0.64" } });
    door.gallery.answer = { fetchedAt: new Date().toISOString(), problem: null, index: galleryIndexOf([...WIDGET_FILES, newer]) };
    door.gallery.checked();
    await card(page).waitFor();
    assert.equal(await tone(page), "hot", "not kept quiet by a Later before");
    assert.equal(await card(page).locator("h2").textContent(), w.title);
    assert.equal(await card(page).locator(".upd-hd p").textContent(), w.lead);
    assert.deepEqual(await cardButtons(page), [w.update], "no Later");
    await shot(page, `behind-card-${lang}`);

    await page.evaluate(() => void (location.hash = "#/settings/home"));
    const row = page.locator(".upd-row");
    await row.waitFor();
    assert.equal(await row.locator(".s-name").textContent(), lang === "en" ? "Your Canvas 0.0.64 is ready" : "Your Canvas 0.0.64 staat klaar");
    assert.equal(await row.locator(".s-sub").textContent(), w.lead);
    await shot(page, `behind-settings-${lang}`);

    await page.evaluate(() => void (location.hash = "#/ideas"));
    const line = page.locator(".ideas .not-shown", { hasText: w.discover });
    await line.waitFor({ timeout: 15_000 });
    assert.equal(await line.textContent(), `${w.discover} ${w.update}`);
    await line.scrollIntoViewIfNeeded();
    await shot(page, `behind-discover-${lang}`);
    await line.getByRole("button", { name: w.update }).click();
    await until(async () => posted.includes("app 0.0.64"), 5_000);
    await page.context().close();
  }
});

test("an app as new as its home keeps the words about a newer Your Canvas in Discover, and its update keeps Later", { timeout: 90_000 }, async (t) => {
  const app: Stand = { version: "0.0.64", newest: "0.0.65", state: { kind: "none" } };
  const { page, door } = await throughTheApp(t, { app, home: "0.0.64" });
  door.gallery.answer = { fetchedAt: new Date().toISOString(), problem: null, index: galleryIndexOf([...WIDGET_FILES, { ...WIDGET_FILES[0], id: "newer", format: FORMAT + 1 }]) };
  door.gallery.checked();
  await card(page).waitFor();
  assert.equal(await card(page).locator("h2").textContent(), "A new Your Canvas is ready");
  assert.deepEqual(await cardButtons(page), ["Update", "Later"]);
  await page.evaluate(() => void (location.hash = "#/ideas"));
  await page.locator(".ideas .not-shown", { hasText: "1 widget needs a newer Your Canvas. Update the app to see it." }).waitFor({ timeout: 15_000 });
  assert.equal(await page.locator(".ideas .not-shown button").count(), 0);
});
