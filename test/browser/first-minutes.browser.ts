import assert from "node:assert/strict";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { measure } from "../support/contrast.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";
import { introDone } from "../support/intro.ts";
import { serveClient } from "../../src/program/serve.ts";
import type { NotHere, SetupState, ThisComputer } from "../../src/program/this-computer.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } satisfies BrowserContextOptions;

async function pageIn(t: TestContext, o: BrowserContextOptions = {}) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, colorScheme: "dark", locale: "en-US", ...o });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  return { page, problems };
}

async function notSetUp(t: TestContext, state: Extract<SetupState, { kind: "none" }>, o: BrowserContextOptions = {}) {
  const home = path.join(testDir(t), "home");
  const thisMac = { state: async () => state, pendingUpdate: async () => undefined, canRestart: () => false } as unknown as ThisComputer;
  const served = await serveClient({ home, port: 0, files: await builtClient(), thisMac });
  t.after(() => served.close());
  const { page, problems } = await pageIn(t, o);
  await page.goto(served.opening);
  return { page, problems };
}

const INSTEAD = "Your home can also run on another computer, such as a Mac with Apple silicon, a Windows 11 PC or a Raspberry Pi. Then paste its pairing link here.";
const REASONS: [NotHere, string, number?, true?][] = [
  ["processor", "This Mac has an Intel processor. Your home needs Apple silicon."],
  ["macos", "Your home needs macOS 26 or newer. Update macOS, then open Your Canvas again."],
  ["disk", "Your home needs 4.7 GB free on this Mac. Make room, then open Your Canvas again.", 4_650_000_000],
  ["disk", "Your home needs 4.7 GB free on this computer. Make room, then open Your Canvas again.", 4_650_000_000, true],
  ["windows10", "Your home needs Windows 11, version 22H2 or newer.", undefined, true],
  ["kvm", "This computer can't run the small virtual machines your home works in. Turn on virtualisation in its firmware settings, then open Your Canvas again."],
];

for (const [why, said, need, linux] of REASONS) {
  test(`the desktop app where the home cannot be set up (${why}${linux ? ", on Linux" : ""}): the pairing step says why, then the way on, with the field for a pairing link`, { timeout: 60_000 }, async (t) => {
    const { page, problems } = await notSetUp(t, { kind: "none", why, removable: false, ...(need ? { need } : {}), ...(linux ? { linux } : {}) });
    await page.getByRole("link", { name: "Connect to your home" }).click();
    const card = page.locator(".pairing");
    await card.getByRole("heading", { name: "Connect this device" }).waitFor();
    assert.deepEqual(await card.locator(".pair-lead").allTextContents(), [said, INSTEAD]);
    await card.getByRole("textbox", { name: "Pairing link" }).waitFor();
    assert.equal(await card.getByText("Run pairing-link").count(), 0);
    if (why === "windows10") {
      assert.deepEqual((await measure(page, ".intro .pairing")).failures, []);
      await shot(page, "v5-not-here-windows-1440-glass");
    }
    assert.deepEqual(problems, []);
  });
}

test("the desktop app where the home cannot be set up, in Dutch at 390 and in paper: the reason and the way on in Dutch, whole on the card", { timeout: 60_000 }, async (t) => {
  for (const [scheme, width] of [["light", 390], ["light", 1440], ["dark", 390]] as const) {
    const { page, problems } = await notSetUp(t, { kind: "none", why: "disk", need: 4_650_000_000, removable: false },
      { locale: "nl-NL", colorScheme: scheme, ...(width === 390 ? PHONE : {}) });
    await page.getByRole("link", { name: "Verbinden met Your Canvas thuis" }).click();
    const card = page.locator(".pairing");
    await card.getByRole("heading", { name: "Verbind dit apparaat" }).waitFor();
    assert.deepEqual(await card.locator(".pair-lead").allTextContents(), [
      "Your Canvas thuis heeft 4,7 GB vrije ruimte nodig op deze Mac. Maak ruimte vrij en open Your Canvas daarna opnieuw.",
      "Your Canvas thuis kan ook op een andere computer draaien, zoals een Mac met Apple silicon, een pc met Windows 11 of een Raspberry Pi. Plak dan hier de koppellink.",
    ]);
    assert.ok(await card.evaluate((el) => el.scrollWidth <= el.clientWidth), "nothing goes sideways");
    assert.deepEqual((await measure(page, ".intro .pairing")).failures, []);
    await shot(page, `v5-not-here-disk-nl-${width}-${scheme === "light" ? "paper" : "glass"}`);
    assert.deepEqual(problems, []);
  }
});

test("the desktop app on a Mac that is set up otherwise (no runtime, a home here already): the plain lead, where a connected device makes a link", { timeout: 60_000 }, async (t) => {
  const { page, problems } = await notSetUp(t, { kind: "none", why: "runtime", removable: false });
  await page.getByRole("link", { name: "Connect to your home" }).click();
  const card = page.locator(".pairing");
  await card.getByRole("heading", { name: "Connect this device" }).waitFor();
  assert.deepEqual(await card.locator(".pair-lead").allTextContents(), ["Paste the pairing link from your home. A device that's connected makes one in Settings › Home & devices › Add a device."]);
  assert.deepEqual(problems, []);
});

test("a browser on a phone opened from a pairing link: the warning in plain words and the fingerprint to compare, in groups of four; nothing is paired until Connect, then it goes on", { timeout: 60_000 }, async (t) => {
  for (const [lang, scheme, o] of [["en", "dark", PHONE], ["nl", "light", PHONE], ["en", "light", { hasTouch: true }]] as const) {
    const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
    t.after(() => door.close());
    const { page, problems } = await pageIn(t, { ...o, colorScheme: scheme, locale: lang === "nl" ? "nl-NL" : "en-US" });
    await page.goto(door.pairingLink());
    const card = page.locator(".pairing");
    await card.getByRole("heading", { name: lang === "nl" ? "Is dit je thuis?" : "Is this your home?" }).waitFor();
    assert.equal(new URL(page.url()).hash, "#/welcome/pair");
    if (lang === "en") {
      await card.getByText("Your browser warned you about this address. That's normal the first time, because your home makes its own certificate.").waitFor();
      await card.getByText("To be sure, open the certificate from the warning or the address bar. Its SHA-256 fingerprint should be this one.").waitFor();
      await card.getByText("Your computer shows it too, in Add a device. Not the same? Then don't connect.").waitFor();
    }
    assert.deepEqual(await card.locator(".pair-print span").allTextContents(), door.fingerprint.match(/.{4}/g));
    assert.ok(await card.evaluate((el) => el.scrollWidth <= el.clientWidth), "nothing goes sideways");
    assert.deepEqual((await measure(page, ".intro .pairing")).failures, []);
    await shot(page, `v5-phone-check-${lang}-${o.viewport?.width ?? 1440}-${scheme === "light" ? "paper" : "glass"}`);
    await page.waitForTimeout(1_000);
    assert.equal(door.devices.length, 0, "nothing paired before Connect");
    await card.getByRole("button", { name: lang === "nl" ? "Verbinden" : "Connect" }).click();
    await page.locator(".intro[data-paired]").waitFor();
    await until(() => door.devices.length === 1);
    await until(() => new URL(page.url()).hash === "#/welcome/name");
    assert.deepEqual(problems, []);
  }
});

test("a browser on a computer opened from a pairing link still pairs at once, without the check", { timeout: 60_000 }, async (t) => {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const { page, problems } = await pageIn(t);
  await page.goto(door.pairingLink());
  await page.locator(".intro[data-paired]").waitFor();
  assert.equal(await page.locator(".pair-check").count(), 0);
  assert.deepEqual(problems, []);
});

test("a screen that throws while it draws: the page's error boundary, a solid card with Reload in the chosen language, never an empty page", { timeout: 60_000 }, async (t) => {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  for (const [lang, scheme, o] of [["en", "dark", {}], ["en", "light", {}], ["nl", "dark", PHONE], ["en", "light", PHONE]] as const) {
    const { page } = await pageIn(t, { ...o, colorScheme: scheme, locale: lang === "nl" ? "nl-NL" : "en-US" });
    await page.addInitScript(() => localStorage.setItem("yourcanvas-first-canvas", JSON.stringify({ name: "Morning", wall: 5 })));
    await page.goto(`${door.address}/`);
    const card = page.getByRole("alert");
    await card.getByRole("heading", { name: lang === "nl" ? "Er ging iets mis." : "Something went wrong." }).waitFor();
    await card.getByRole("button", { name: lang === "nl" ? "Opnieuw laden" : "Reload" }).waitFor();
    await page.locator("#yc-boot").waitFor({ state: "detached" });
    assert.deepEqual((await measure(page, ".intro .pairing")).failures, []);
    await shot(page, `v5-fault-${lang}-${o.viewport?.width ?? 1440}-${scheme === "light" ? "paper" : "glass"}`);
    await page.evaluate(() => localStorage.removeItem("yourcanvas-first-canvas"));
    await page.addInitScript(() => localStorage.removeItem("yourcanvas-first-canvas"));
    await card.getByRole("button", { name: lang === "nl" ? "Opnieuw laden" : "Reload" }).click();
    await page.getByRole("link", { name: lang === "nl" ? "Maak een canvas" : "Create canvas" }).waitFor();
  }
});

test("a home out of reach (as one set up anew at its address): Pair with another home asks first, in a trusted dialog, then this device forgets it and the pairing step asks for a link; on the sample data", { timeout: 60_000 }, async (t) => {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  for (const [scheme, o] of [["dark", {}], ["light", PHONE]] as const) {
    const { page, problems } = await pageIn(t, { ...o, colorScheme: scheme });
    await introDone(page);
    await page.goto(`${door.address}/client/demo.html?away=open&home=pi.local#/`);
    const card = page.getByRole("region", { name: "Can't reach your home at pi.local." });
    await card.waitFor();
    await shot(page, `v5-other-home-card-${o.viewport?.width ?? 1440}-${scheme === "light" ? "paper" : "glass"}`);
    await card.getByRole("button", { name: "Pair with another home" }).click();
    const ask = page.getByRole("dialog", { name: "Pair with another home?" });
    await ask.getByText("This device forgets your home at pi.local. Then you paste a pairing link for the other one.").waitFor();
    assert.equal(await ask.evaluate((el) => el.closest(".yc-trusted") !== null || el.classList.contains("yc-trusted")), true, "a trusted surface");
    assert.deepEqual((await measure(page, "dialog[open]")).failures, []);
    await shot(page, `v5-other-home-ask-${o.viewport?.width ?? 1440}-${scheme === "light" ? "paper" : "glass"}`);
    await ask.getByRole("button", { name: "Keep this home" }).click();
    await ask.waitFor({ state: "hidden" });
    await card.waitFor();
    await card.getByRole("button", { name: "Pair with another home" }).click();
    await ask.getByRole("button", { name: "Forget it" }).click();
    const pairing = page.locator(".pairing");
    await pairing.getByRole("heading", { name: "Connect this device" }).waitFor();
    await pairing.getByRole("textbox", { name: "Pairing link" }).waitFor();
    assert.equal(new URL(page.url()).hash, "#/welcome/pair");
    assert.deepEqual(problems, []);
  }
});

test("a computer slow to say whether it can set up (Windows): Next on the first canvas, clicked before it answered, waits for it, then sets up", { timeout: 60_000 }, async (t) => {
  const home = path.join(testDir(t), "home");
  let answer = (_: SetupState) => {};
  const said = new Promise<SetupState>((resolve) => (answer = resolve));
  let started = 0;
  let ran = false;
  const possible: SetupState = { kind: "possible", download: 1_000_000, removable: false, linux: true, windows: true };
  const running: SetupState = { kind: "running", stage: "copy", progress: 0, fetched: 0, download: 1_000_000, removable: false, linux: true, windows: true };
  const thisMac = {
    state: async () => (ran ? running : started ? possible : said),
    start: async () => (started++, await new Promise((resolve) => setTimeout(resolve, 2_500)), (ran = true), running),
    pendingUpdate: async () => undefined, canRestart: () => false,
  } as unknown as ThisComputer;
  const served = await serveClient({ home, port: 0, files: await builtClient(), thisMac });
  t.after(() => served.close());
  const { page, problems } = await pageIn(t);
  await page.goto(served.opening);
  await page.getByRole("link", { name: "Create canvas" }).click();
  await page.getByRole("link", { name: "Skip for now" }).click();
  await page.getByRole("heading", { name: "Your first canvas" }).waitFor();
  const next = page.getByRole("link", { name: "Next" });
  await next.click();
  await until(async () => (await next.getAttribute("aria-busy")) === "true", 2_000);
  await new Promise((resolve) => setTimeout(resolve, 300));
  assert.equal(await page.getByRole("heading", { name: "Your first canvas" }).count(), 1, "neither setting up nor pairing chosen yet");
  answer(possible);
  await page.getByRole("heading", { name: "Setting up this computer" }).waitFor();
  await new Promise((resolve) => setTimeout(resolve, 3_500));
  assert.equal(await page.getByRole("heading", { name: "Setting up this computer" }).count(), 1, "still setting up after its slow start");
  assert.equal(started, 1, "started once");
  assert.equal(await page.getByRole("heading", { name: "Connect this device" }).count(), 0, "no pairing step");
  assert.deepEqual(problems, []);
});

test("onboarding setup polling recovers when start and its fallback state read fail, and keeps polling after a failed state read", { timeout: 60_000 }, async (t) => {
  const home = path.join(testDir(t), "home");
  const possible: SetupState = { kind: "possible", download: 1_000_000, removable: false, linux: true, windows: true };
  const running: SetupState = { kind: "running", stage: "fetch", progress: 25, fetched: 250_000, download: 1_000_000, removable: false, linux: true, windows: true };
  const failed: SetupState = { kind: "failed", stage: "fetch", progress: 25, fetched: 250_000, download: 1_000_000, removable: false, linux: true, windows: true };
  let started = 0;
  let afterStart = 0;
  const thisMac = {
    state: async () => {
      if (!started) return possible;
      afterStart++;
      if (afterStart === 1) throw new Error("transient fallback failure");
      if (afterStart === 2) return running;
      if (afterStart === 3) throw new Error("transient poll failure");
      return failed;
    },
    start: async () => {
      started++;
      throw new Error("transient start failure");
    },
    pendingUpdate: async () => undefined, canRestart: () => false,
  } as unknown as ThisComputer;
  const served = await serveClient({ home, port: 0, files: await builtClient(), thisMac });
  t.after(() => served.close());
  const { page, problems } = await pageIn(t);
  await page.goto(served.opening);
  await page.getByRole("link", { name: "Create canvas" }).click();
  await page.getByRole("link", { name: "Skip for now" }).click();
  await page.getByRole("heading", { name: "Your first canvas" }).waitFor();
  await page.getByRole("link", { name: "Next" }).click();
  await page.getByRole("heading", { name: "Setting up this computer" }).waitFor();
  await page.getByRole("button", { name: "Try again" }).waitFor({ timeout: 5_000 });
  assert.ok(afterStart >= 4, `kept polling past transient failures (${afterStart})`);
  assert.deepEqual(problems, []);
});
