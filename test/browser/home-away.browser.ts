import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { testDir } from "../support/dir.ts";
import { introDone } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";
import { standInSupervisorSocket } from "../stand-ins/supervisor-socket.ts";
import { pairProgram } from "../../src/program/paired.ts";
import { serveClient } from "../../src/program/serve.ts";
import type { ThisComputer } from "../../src/program/this-computer.ts";
import path from "node:path";
import { readFileSync } from "node:fs";
import { until } from "../support/dir.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function open(t: TestContext, query: string, { width = 1440, height = 900, lang = "en", surface }: { width?: number; height?: number; lang?: "en" | "nl"; surface?: "paper" } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height }, colorScheme: "dark", locale: "en-US", hasTouch: width < 600 });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await introDone(page);
  await page.addInitScript(([lang, surface]) => {
    if (location.protocol === "about:") return;
    localStorage.setItem("yourcanvas-language", lang!);
    if (surface) localStorage.setItem("yourcanvas-look", JSON.stringify({ surface, tint: "wall" }));
  }, [lang, surface] as const);
  await page.goto(`${door.address}/client/demo.html?${query}#/`);
  return { page, problems };
}

test("the home on this Mac not answering: its own card with Try again, Restart and Show logs, and no network question; Restart says it is busy until it is done", { timeout: 60_000 }, async (t) => {
  const { page, problems } = await open(t, "away=open&home=here");
  const card = page.getByRole("region", { name: "Your Canvas on this Mac isn't answering." });
  await card.waitFor();
  await card.getByText("It may still be starting. If it stays like this, restart it.").waitFor();
  assert.equal(await card.getByText(/network|Wi-Fi/).count(), 0, "no question about a network");
  assert.deepEqual(await card.getByRole("button").allTextContents(), ["Try again", "Restart", "Show logs"]);
  assert.equal(await page.locator(".home-line").count(), 0, "the card says it, not the line too");
  await shot(page, "hboot-here-1440-en-glass");
  await card.getByRole("button", { name: "Restart" }).click();
  await card.getByRole("button", { name: "Restarting…" }).waitFor();
  assert.equal(await card.getByRole("button", { name: "Restarting…" }).isDisabled(), true);
  await page.waitForTimeout(3_000);
  assert.equal(await card.getByRole("button", { name: "Restarting…" }).count(), 1);
  assert.deepEqual(problems, []);
});

test("in Dutch on a phone's width and in paper: the same card, its words whole and its buttons tappable", { timeout: 60_000 }, async (t) => {
  const { page, problems } = await open(t, "away=open&home=here", { width: 390, height: 844, lang: "nl", surface: "paper" });
  const card = page.getByRole("region", { name: "Your Canvas op deze Mac antwoordt niet." });
  await card.waitFor();
  assert.deepEqual(await card.getByRole("button").allTextContents(), ["Opnieuw proberen", "Opnieuw starten", "Logboeken tonen"]);
  for (const button of await card.getByRole("button").all()) {
    const box = (await button.boundingBox())!;
    assert.ok(box.height >= 44 && box.x >= 0 && box.x + box.width <= 390, `a button within the screen and tappable: ${JSON.stringify(box)}`);
  }
  const clipped = await card.evaluate((el) => [...el.querySelectorAll("h1, p, button")].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
  assert.deepEqual(clipped, [], "no words cut off");
  await shot(page, "hboot-here-390-nl-paper");
  assert.deepEqual(problems, []);
});

test("a home on another device out of reach: named by its address's host, with the network hint", { timeout: 60_000 }, async (t) => {
  const { page, problems } = await open(t, "away=open&home=192.168.178.20");
  const card = page.getByRole("region", { name: "Can't reach your home at 192.168.178.20." });
  await card.waitFor();
  await card.getByText("Check your home network or VPN. If you’re away, make sure your VPN lets this device reach your home.").waitFor();
  assert.deepEqual(await card.getByRole("button").allTextContents(), ["Try again", "Pair with another home"]);
  await shot(page, "hboot-other-1440-en-glass");
  assert.deepEqual(problems, []);
});

test("a home on another device that goes away while the canvas shows: the line names it too, and stays within a phone's width", { timeout: 60_000 }, async (t) => {
  const { page, problems } = await open(t, "away=later&home=192.168.178.20", { width: 390, height: 844 });
  const line = page.locator(".home-line.away");
  await line.getByText("Can't reach your home at 192.168.178.20").waitFor({ timeout: 40_000 });
  const box = (await line.boundingBox())!;
  assert.ok(box.x >= 0 && box.x + box.width <= 390, `the line within the screen: ${JSON.stringify(box)}`);
  await shot(page, "hboot-other-line-390-en");
  assert.deepEqual(problems, []);
});

test("a home that takes every request and answers none: the start ends in the card within half a minute, not on the start screen", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await open(t, "away=hang&home=here");
  const began = Date.now();
  await page.getByRole("region", { name: "Your Canvas on this Mac isn't answering." }).waitFor({ timeout: 35_000 });
  assert.ok(Date.now() - began < 35_000);
  assert.equal(await page.locator("#yc-boot").count(), 0, "the start screen is gone");
  assert.deepEqual(problems, []);
});

test("the desktop app's page with its home on this Mac, which takes every request and answers none: the start ends in the card, and Restart and Show logs reach the program at once, not queued behind the reads that hang; the job's start returns before the home answers, 30 s later: \"Restarting…\" until then, the canvas within 3 s of it", { timeout: 150_000 }, async (t) => {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir);
  t.after(() => door.close());
  const home = path.join(dir, "home");
  const supervisor = path.join(dir, "supervisor");
  const link = door.pairingLink();
  await pairProgram(home, link, "Anna's MacBook Pro");
  const certificate = JSON.parse(readFileSync(path.join(home, "front-door.json"), "utf8")).certificate;
  const socket = await standInSupervisorSocket(supervisor, () => "silent", undefined, () => ({ ok: true, answer: { frontDoor: { address: link.split("/#")[0], certificate, connect: null } } }));
  t.after(() => socket.close());
  let restarts = 0;
  let logs = 0;
  const thisMac = {
    state: async () => ({ kind: "none", why: "supervisor", removable: false }), pendingUpdate: async () => undefined,
    canRestart: () => true, restart: () => new Promise<void>((resolve) => setTimeout(() => (restarts++, resolve()), 1_500)),
  } as unknown as ThisComputer;
  const served = await serveClient({ home, port: 0, files: await builtClient(), supervisorHome: supervisor, thisMac, showLogs: () => void logs++ });
  t.after(() => served.close());
  door.flags.hangs = true;
  door.flags.assistantRunning = true;
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: "dark", locale: "en-US" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await introDone(page);
  await page.goto(served.opening);
  const card = page.getByRole("region", { name: "Your Canvas on this Mac isn't answering." });
  await card.waitFor({ timeout: 35_000 });
  await page.locator("#yc-boot").waitFor({ state: "detached", timeout: 10_000 });
  assert.equal(await page.locator(".boot-late").count(), 0, "the start line is gone with the start screen");
  await card.getByRole("button", { name: "Restart" }).click();
  const clicked = Date.now();
  const answers = setTimeout(() => void (door.flags.hangs = false), 30_000);
  t.after(() => clearTimeout(answers));
  await card.getByRole("button", { name: "Show logs" }).click();
  await until(() => logs === 1, 5_000);
  await until(() => restarts === 1, 5_000);
  await page.waitForTimeout(20_000 - (Date.now() - clicked));
  assert.equal(await card.getByRole("button", { name: "Restarting…" }).count(), 1, "still restarting while the home does not answer");
  await shot(page, "hboot-program-hangs-1440");
  await page.locator("#cv-stage .tile").first().waitFor({ timeout: 40_000 });
  const late = Date.now() - clicked - 30_000;
  assert.ok(late <= 3_000, `the canvas came ${late} ms after the home answered`);
  assert.equal(await page.locator(".cv-away").count(), 0);
  assert.deepEqual(problems, []);
});

test("Your Canvas on this Mac set up anew (an erased home): one button pairs with it; refused, as when it has a device already, the card says why and offers the logs", { timeout: 60_000 }, async (t) => {
  const { page, problems } = await open(t, "away=open&home=anew-refused");
  const card = page.getByRole("region", { name: "Your Canvas on this Mac was set up anew." });
  await card.waitFor();
  await card.getByText("This app is still paired with the old one. Pair it with the new one to go on.").waitFor();
  assert.deepEqual(await card.getByRole("button").allTextContents(), ["Pair with this Mac"]);
  assert.equal(await card.getByText(/network|Wi-Fi/).count(), 0);
  await shot(page, "hboot2-anew-1440-en");
  await card.getByRole("button", { name: "Pair with this Mac" }).click();
  await card.getByRole("button", { name: "Pairing…" }).waitFor();
  await card.getByText("Your Canvas on this Mac is already paired with another device. Add this Mac from there, with Add a device.").waitFor();
  assert.deepEqual(await card.getByRole("button").allTextContents(), ["Show logs"]);
  await shot(page, "hboot2-anew-taken-1440-en");
  assert.deepEqual(problems, []);
});

test("set up anew, in Dutch at a phone's width: the card's words whole and its button tappable", { timeout: 60_000 }, async (t) => {
  const { page, problems } = await open(t, "away=open&home=anew", { width: 390, height: 844, lang: "nl" });
  const card = page.getByRole("region", { name: "Your Canvas op deze Mac is opnieuw ingesteld." });
  await card.waitFor();
  const button = card.getByRole("button", { name: "Koppelen met deze Mac" });
  const box = (await button.boundingBox())!;
  assert.ok(box.height >= 44 && box.x >= 0 && box.x + box.width <= 390, JSON.stringify(box));
  const clipped = await card.evaluate((el) => [...el.querySelectorAll("h1, p, button")].filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
  assert.deepEqual(clipped, []);
  await shot(page, "hboot2-anew-390-nl");
  assert.deepEqual(problems, []);
});
