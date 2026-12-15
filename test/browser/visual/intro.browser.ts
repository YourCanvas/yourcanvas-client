import { PHOTO_IDS } from "../../../src/lib/canvases.ts";
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { builtClient } from "../../support/build.ts";
import { testDir, until } from "../../support/dir.ts";
import { measure } from "../../support/contrast.ts";
import { introDone, pairFromLink, settled } from "../../support/intro.ts";
import { shot } from "../../support/shots.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function setUp(t: TestContext, o: BrowserContextOptions = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", colorScheme: "dark", ...o });
  t.after(() => context.close());
  await context.route(/stand-in\.invalid/, (r) => r.fulfill({ body: "the provider's page" }));
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  return { door, page, problems };
}

async function atAi(page: Page, door: StandInFrontDoor) {
  await introDone(page);
  await pairFromLink(page, door.pairingLink());
  await page.goto(`${door.address}/#/welcome/ai`);
}

test("the welcome's drifting tiles carry no blur, which a moving tile redraws every frame; their words keep AA contrast on every photo, wherever the rows have drifted to", { timeout: 180_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { viewport: { width: 1280, height: 800 } });
  await page.goto(`${door.address}/client/demo.html#/welcome`);
  await page.getByRole("heading", { name: "Your own interface to the internet." }).waitFor();
  assert.deepEqual(await page.locator(".welcome .belt .tile").evaluateAll((els) => [...new Set(els.map((el) => getComputedStyle(el).backdropFilter))]), ["none"]);
  await until(() => page.evaluate(() => document.getAnimations().every((a) => a.playState !== "running" || (a as CSSAnimation).animationName?.startsWith("drift"))));
  await page.evaluate(() => Object.defineProperty(document, "hidden", { configurable: true, get: () => true }));
  const assets = readdirSync(path.join(await builtClient(), "assets"));
  for (const [id, [width, height]] of PHOTO_IDS.flatMap((id) => [[1280, 800], [390, 844]].map((size) => [id, size] as const))) {
    await page.setViewportSize({ width, height });
    const photo = assets.find((f) => f.startsWith(`${id}-`) && f.endsWith(".webp"))!;
    await page.evaluate((u) => document.querySelectorAll<HTMLElement>(".wall i").forEach((i) => (i.style.backgroundImage = `url("/client/assets/${u}")`)), photo);
    await page.evaluate((u) => new Promise((done) => Object.assign(new Image(), { onload: done, src: `/client/assets/${u}` })), photo);
    for (let at = 0; at < 110_000; at += 5_500) {
      await page.evaluate((at) => {
        document.getAnimations().forEach((a) => (a as CSSAnimation).animationName?.startsWith("drift") && (a.pause(), (a.currentTime = at)));
        return new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)));
      }, at);
      const { failures, text } = await measure(page, ".intro .welcome", ".mid, .tile.photo, .yc-sr-only");
      assert.ok(text.ratio < Infinity, "the tiles' words are measured");
      assert.deepEqual(failures, [], `${id} at ${width} wide, ${at / 1000} s in`);
    }
  }
  assert.deepEqual(problems, []);
});

test("Connect your AI: the list's lines keep AA contrast on every photo and a white photo of your own, the reason beside Start without AI and the note under the trust line on every photo, once the wall is at rest, each row hovered too", { timeout: 120_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await atAi(page, door);
  const rows = page.locator(".intro .ai-row");
  await page.getByRole("link", { name: /^ChatGPT/ }).waitFor();
  assert.deepEqual(await rows.locator("small").allTextContents(), ["A free account works", "Needs Claude Pro or higher", "Free to start, or use your own key"]);
  const assets = readdirSync(path.join(await builtClient(), "assets"));
  for (const [id, [width, height]] of [...PHOTO_IDS, "white"].flatMap((id) => [[1440, 900], [390, 844]].map((size) => [id, size] as const))) {
    await page.setViewportSize({ width, height });
    const photo = id === "white" ? "" : assets.find((f) => f.startsWith(`${id}-`) && f.endsWith(".webp"))!;
    await page.evaluate((u) => document.querySelectorAll<HTMLElement>(".wall i").forEach((i) => (i.style.background = u ? `url("/client/assets/${u}") 50% 52% / cover` : "#fff")), photo);
    if (photo) await page.evaluate((u) => new Promise((done) => Object.assign(new Image(), { onload: done, src: `/client/assets/${u}` })), photo);
    await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))));
    await rows.first().scrollIntoViewIfNeeded();
    await page.mouse.move(1, 1);
    await settled(page);
    for (const where of [".intro .ai-row small", ...(id === "white" ? [] : [".intro .ai-skip", ".intro .ai-note"])]) {
      const rest = await measure(page, where);
      assert.equal(rest.text.ratio < Infinity, true, `${where} is measured`);
      assert.deepEqual(rest.failures, [], `${id} at ${width} wide, ${where}: ${rest.text.ratio.toFixed(2)}`);
    }
    if (id === "misty-forest" || id === "white") await shot(page, `f26-list-${id}-${width}`);
    for (let i = 0; i < 3; i++) {
      await rows.nth(i).hover();
      await settled(page);
      const { failures, text } = await measure(page, ".intro .ai-row:hover small");
      assert.ok(text.ratio < Infinity, `row ${i} hovered is measured`);
      assert.deepEqual(failures, [], `${id} at ${width} wide, row ${i} hovered: ${text.ratio.toFixed(2)}`);
    }
  }
  assert.deepEqual(problems, []);
});
