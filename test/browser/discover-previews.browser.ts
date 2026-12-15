import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import { galleryIndexOf, WIDGET_FILES } from "../../src/page/demo/widgets.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { withIdeas } from "../support/ideas.ts";
import { pairFromLink } from "../support/intro.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function setUp(t: TestContext) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  withIdeas(door);
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, door.pairingLink());
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor({ state: "attached" });
  return { door, page, problems };
}

const firstFrameOfDiscover = (page: Page) => page.evaluate(() => new Promise<{ inView: number; drawn: number; kept: number }>((resolve, reject) => {
  const t0 = performance.now();
  const frame = () => {
    const cards = [...document.querySelectorAll<HTMLElement>(".ideas .card")].filter((c) => {
      const r = c.getBoundingClientRect();
      return r.width > 0 && r.bottom > 0 && r.top < innerHeight;
    });
    if (cards.length) {
      const drawn = cards.map((c) => c.querySelector<HTMLElement>(".mini .wv > .yc-w")).filter((w) => w && getComputedStyle(w).visibility !== "hidden");
      return resolve({ inView: cards.length, drawn: drawn.length, kept: drawn.filter((w) => (w as unknown as { seen?: true }).seen).length });
    }
    if (performance.now() - t0 > 10_000) return reject(new Error("Discover did not open"));
    requestAnimationFrame(frame);
  };
  location.hash = "#/ideas";
  requestAnimationFrame(frame);
}));

async function markAndClose(page: Page) {
  await page.locator(".ideas .card .mini .yc-w").first().waitFor();
  await page.waitForTimeout(600);
  const marked = await page.evaluate(() => [...document.querySelectorAll(".ideas .card .mini .yc-w")].map((w) => ((w as unknown as { seen?: true }).seen = true)).length);
  await page.evaluate(() => void (location.hash = "#/"));
  await page.locator(".ideas").waitFor({ state: "detached" });
  return marked;
}

const stored = (page: Page) => page.evaluate(async () => JSON.stringify({
  local: Object.entries(localStorage).sort(),
  session: Object.entries(sessionStorage).sort(),
  databases: (await indexedDB.databases()).map((d) => d.name).sort(),
  caches: "caches" in globalThis ? (await caches.keys()).sort() : [],
}));

test("Discover opened again shows the widgets drawn before in its first frame, kept in memory only", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await setUp(t);
  const before = await stored(page);
  const first = await firstFrameOfDiscover(page);
  assert.equal(first.kept, 0, "nothing drawn before the first open");
  assert.ok(await markAndClose(page) >= first.inView);
  for (let again = 0; again < 2; again++) {
    const shown = await firstFrameOfDiscover(page);
    assert.ok(shown.inView >= 3, `cards in view: ${shown.inView}`);
    assert.deepEqual(shown, { inView: shown.inView, drawn: shown.inView, kept: shown.inView }, "every widget in view, as drawn before, in the first frame");
    await markAndClose(page);
  }
  assert.equal(await stored(page), before, "nothing written to storage, IndexedDB or the Cache API: closing the client leaves nothing");
  assert.deepEqual(problems, []);
});

test("a newer list, another language or another look draws the widgets anew", { timeout: 120_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await firstFrameOfDiscover(page);
  await markAndClose(page);

  const asked = door.gallery.asked;
  door.gallery.answer = { ...door.gallery.answer, index: galleryIndexOf(WIDGET_FILES, 2) };
  door.gallery.checked();
  await until(() => door.gallery.asked > asked);
  await page.waitForTimeout(300);
  const newer = await firstFrameOfDiscover(page);
  assert.equal(newer.kept, 0, "the home's check brought a newer list: nothing of the one before");
  assert.equal(newer.drawn, newer.inView);
  await markAndClose(page);
  assert.equal((await firstFrameOfDiscover(page)).kept, newer.inView, "kept again for the newer list");
  await markAndClose(page);

  await page.evaluate(() => void (location.hash = "#/settings/general"));
  await page.getByRole("combobox", { name: "Language" }).selectOption("nl");
  await page.getByRole("combobox", { name: "Taal" }).waitFor();
  await page.evaluate(() => void (location.hash = "#/"));
  await page.locator(".big-sheet").waitFor({ state: "detached" });
  const dutch = await firstFrameOfDiscover(page);
  assert.equal(dutch.kept, 0, "another language: drawn anew");
  assert.equal(await page.locator(".ideas .card .mini .yc-w").first().getAttribute("lang"), "nl-NL");
  await markAndClose(page);

  await page.evaluate(() => void (location.hash = "#/settings/look"));
  await page.getByRole("radiogroup").getByRole("radio", { name: "Donker" }).check();
  await page.evaluate(() => void (location.hash = "#/"));
  await page.locator(".big-sheet").waitFor({ state: "detached" });
  assert.equal((await firstFrameOfDiscover(page)).kept, 0, "another look: drawn anew");
  assert.deepEqual(problems, []);
});

async function letters(page: Page) {
  await page.locator(".ideas .card .mini .yc-w").first().waitFor();
  await page.waitForTimeout(1000);
  return page.locator(".ideas .card .mini .yc-mark-letter").count();
}

for (const when of ["while Discover is open", "after Discover closed"] as const) {
  test(`a preview whose source icon failed ${when} is drawn anew on the next open, so the icon is tried again`, { timeout: 90_000 }, async (t) => {
    const { page, problems } = await setUp(t);
    let failing = true;
    await page.route("**/supervisor/gallery/icon/**", async (route) => {
      if (!failing) return route.continue();
      if (when === "after Discover closed") await new Promise((r) => setTimeout(r, 1500));
      return route.abort().catch(() => {});
    });
    await firstFrameOfDiscover(page);
    if (when === "while Discover is open") await markAndClose(page);
    else {
      await page.evaluate(() => void (location.hash = "#/"));
      await page.locator(".ideas").waitFor({ state: "detached" });
      await page.waitForTimeout(2500);
    }
    failing = false;
    await firstFrameOfDiscover(page);
    const again = await letters(page);
    await page.evaluate(() => void (location.hash = "#/"));
    await page.reload();
    await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor({ state: "attached" });
    await firstFrameOfDiscover(page);
    assert.equal(again, await letters(page), "as many letters as a fresh start shows: every icon tried again");
    assert.deepEqual(problems, []);
  });
}
