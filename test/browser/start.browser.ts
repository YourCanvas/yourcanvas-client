import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { introDone, pairFromLink } from "../support/intro.ts";
import { testDir, until } from "../support/dir.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function pageIn(t: TestContext) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, colorScheme: "dark" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  const seen: string[] = [];
  await page.exposeFunction("ycSeen", (text: string) => void seen.push(text));
  await page.addInitScript(() => {
    const look = () => (window as unknown as { ycSeen(t: string): void }).ycSeen(document.body?.innerText ?? "");
    new MutationObserver(look).observe(document, { subtree: true, childList: true, characterData: true });
  });
  return { page, problems, seen };
}

const boot = (page: Page) => page.evaluate(() => {
  const el = document.getElementById("yc-boot");
  if (!el) return undefined;
  const photo = el.querySelector("i");
  return { photo: photo ? getComputedStyle(photo).backgroundImage : "", words: el.innerText.trim(), behind: getComputedStyle(el).zIndex };
});

test("the first paint is the start screen without words; the welcome's wall comes over it and it goes", { timeout: 60_000 }, async (t) => {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir, { client: await builtClient() });
  t.after(() => door.close());
  const { page, problems, seen } = await pageIn(t);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/assets\/.*\.js$/, async (route) => (await held, route.continue()));
  await page.goto(`${door.address}/`, { waitUntil: "commit" });
  await page.waitForFunction(() => document.getElementById("yc-boot"));
  await page.evaluate(() => new Promise((drawn) => requestAnimationFrame(drawn)));
  const first = await boot(page);
  assert.ok(first, "the start screen is there before the script");
  assert.match(first.photo, /lake-mcdonald.*\.webp/, "the wall's default photo");
  assert.equal(first.words, "");
  assert.equal(await page.evaluate(() => document.body.innerText.trim()), "", "no words for the first moment");
  release();
  await page.getByRole("heading", { name: /Your own interface/ }).waitFor();
  await until(async () => (await boot(page)) === undefined, 4_000);
  assert.ok(!seen.some((s) => /One moment/.test(s)), "never One moment…");
  assert.deepEqual(problems, []);
});

async function dockComesInOnce(page: Page) {
  const dock = await page.evaluate(() => new Promise<number[]>((resolve) => {
    const seen: number[] = [];
    const look = () => {
      const d = document.querySelector(".yc-shell > .wall") && document.querySelector(".cv-dock");
      if (d) seen.push(Number(getComputedStyle(d).opacity));
      if (seen.length > 60) resolve(seen);
      else setTimeout(look, 40);
    };
    look();
  }));
  assert.ok(dock.every((o, i) => i === 0 || o >= dock[i - 1]! - 0.02), `the dock never fades out again: ${dock.join(" ")}`);
}

test("a fast start onto the canvas: the start screen, then the shell's own entrance, once", { timeout: 60_000 }, async (t) => {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir, { client: await builtClient() });
  t.after(() => door.close());
  const { page, problems, seen } = await pageIn(t);
  await pairFromLink(page, door.pairingLink());
  await introDone(page);
  seen.length = 0;
  await page.reload({ waitUntil: "commit" });
  await dockComesInOnce(page);
  await until(async () => (await boot(page)) === undefined, 4_000);
  assert.ok(!seen.some((s) => /One moment/.test(s)), "never One moment…");
  assert.deepEqual(problems, []);
});

for (const slow of ["canvas.list", "canvas.get"]) {
  test(`a start that takes long (${slow}) says so in one line; the canvas then comes in one entrance and the line goes`, { timeout: 60_000 }, async (t) => {
    const dir = testDir(t);
    const door = await standInFrontDoor(dir, { client: await builtClient() });
    t.after(() => door.close());
    const { page, problems, seen } = await pageIn(t);
    await pairFromLink(page, door.pairingLink());
    await introDone(page);
    await page.route("**/*", async (route) => {
      if (route.request().url().endsWith(`/assistant/${slow}`)) await new Promise((r) => setTimeout(r, 4_500));
      await route.continue();
    });
    seen.length = 0;
    await page.reload();
    await page.waitForTimeout(1_500);
    assert.ok((await boot(page)) !== undefined, "still the start screen");
    const late = page.locator(".boot-late");
    assert.equal(await late.evaluate((el) => getComputedStyle(el).opacity), "0", "no line in the first seconds");
    await until(async () => (await late.evaluate((el) => getComputedStyle(el).opacity, undefined, { timeout: 500 }).catch(() => "0")) === "1", 4_000);
    assert.equal(await late.textContent(), "Connecting to your home…");
    assert.ok((await boot(page)) !== undefined, "the start screen waits for the canvas itself");
    await dockComesInOnce(page);
    await page.locator("#cv-stage h1").waitFor({ timeout: 10_000 });
    await until(async () => (await boot(page)) === undefined && (await late.count()) === 0, 4_000);
    assert.ok(!seen.some((s) => /One moment/.test(s)), "never One moment…");
    assert.deepEqual(problems, []);
  });
}
