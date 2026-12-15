import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { builtClient } from "../../support/build.ts";
import { testDir } from "../../support/dir.ts";
import { introDone, onCanvas, settled } from "../../support/intro.ts";
import { standInFrontDoor } from "../../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function setUp(t: TestContext, o: BrowserContextOptions = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, colorScheme: "dark", locale: "en-US", ...o });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  return { door, page, problems, context };
}

const firstCanvas = (page: Page, canvas: Record<string, unknown>, { tour = false } = {}) => page.addInitScript(([c, tour]) => {
  if (location.protocol === "about:" || localStorage.getItem("yourcanvas-first-canvas")) return;
  localStorage.setItem("yourcanvas-first-canvas", JSON.stringify(c));
  if (!tour) (localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-widget-menu-told", "seen"));
}, [canvas, tour] as const);

const tooSmall = (page: Page) => page.evaluate(() => [...document.querySelectorAll(".yc-shell .cv *, .home-line, .home-line *, .dock-open *")]
  .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()))
  .filter((el) => (el as HTMLElement).offsetHeight > 0 && !el.closest("[aria-hidden=true]"))
  .filter((el) => parseFloat(getComputedStyle(el).fontSize) * (el.getBoundingClientRect().height / (el as HTMLElement).offsetHeight) < 11.9)
  .map((el) => el.textContent));

const SIZES = [[390, 844], [844, 390], [768, 1024], [1280, 800], [1440, 900], [1680, 1050], [2560, 1080]] as const;
test(`at ${SIZES.map(([w, h]) => `${w}×${h}`).join(", ")}: the canvas fits, nothing sideways, and the home server's line and the dock never overlap`, { timeout: 120_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await introDone(page);
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    for (const menu of ["top", "left"]) {
      await page.goto(`${door.address}/client/demo.html?m=${menu}#/`);
      await page.evaluate((m) => localStorage.setItem("yourcanvas-menu", m), menu);
      await page.reload();
      await onCanvas(page);
      await page.locator(".cv-grid > .tile").first().waitFor();
      await settled(page);
      assert.deepEqual(await tooSmall(page), [], `${width}×${height} ${menu}: no word on the canvas under 12px`);
      const out = await page.evaluate(() => [...document.querySelectorAll(`#${document.querySelector(".yc-shell")!.getAttribute("data-menu") === "left" ? "cv-rail" : "cv-bar"} :is(a, button), .cv-grid > .tile, #dock-open, .home-line`)]
        .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.left < -0.5 || r.right > innerWidth + 0.5); }).map((el) => el.id || el.className));
      assert.deepEqual(out, [], `${width}×${height} ${menu}: nothing off the window sideways`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}×${height} ${menu}: no sideways scroll`);
      const approvals = page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: /^Approvals/ });
      assert.equal(await approvals.locator(".menu-count").textContent(), "10", `${width}×${height} ${menu}: Approvals with its count`);
      assert.ok(await approvals.locator(".menu-count").isVisible(), `${width}×${height} ${menu}: its count shows`);
      const box = (sel: string) => page.locator(sel).first().evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      });
      const [line, dock] = await Promise.all([box(".home-line"), box("#dock-open")]);
      const apart = (a: typeof line, b: typeof line) => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
      assert.ok(apart(line, dock), `${width}×${height} ${menu}: nothing overlaps`);
      for (const b of [line, dock]) assert.ok(b.left >= 0 && b.top >= 0 && b.right <= width && b.bottom <= height, `${width}×${height} ${menu}: inside the window`);
      assert.deepEqual(await tooSmall(page), [], `${width}×${height} ${menu}: nothing under 12px`);
    }
  }
  assert.deepEqual(problems, []);
});

const TOUR_SIZES = [[390, 844], [844, 390], [768, 1024], [1440, 900], [2560, 1080]] as const;
test(`at ${TOUR_SIZES.map(([w, h]) => `${w}×${h}`).join(", ")}: every step of the tour stands inside the window`, { timeout: 120_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await firstCanvas(page, { name: "Morning", city: "", personal: true, business: false, wall: { photo: "lake-mcdonald" }, empty: false }, { tour: true });
  for (const [width, height] of TOUR_SIZES) {
    await page.setViewportSize({ width, height });
    await page.goto(`${door.address}/client/demo.html#/`);
    await page.evaluate(() => localStorage.removeItem("yourcanvas-tour"));
    await page.reload();
    await onCanvas(page);
    const tip = page.locator(".tip");
    await tip.waitFor();
    for (let step = 1; step <= 6; step++) {
      await tip.getByText(`Step ${step} of 6`).waitFor();
      await settled(page);
      const b = (await tip.boundingBox())!;
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= width && b.y + b.height <= height, `${width}×${height}, step ${step} inside the window: ${JSON.stringify(b)}`);
      await tip.getByRole("button", { name: step === 6 ? "Done" : "Next" }).click();
    }
  }
  assert.deepEqual(problems, []);
});
