import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import type { Task } from "../../src/lib/types.ts";
import type { ListPager } from "../../src/page/demo/opened.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { shot } from "../support/shots.ts";
import { pairFromLink } from "../support/intro.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => void (browser = await chromium.launch({ headless: true })));
test.after(() => browser?.close());

const NOW = Date.now();
const photo = (file: string) => ({ type: "image/jpeg", bytes: readFileSync(new URL(`../../src/page/wall/${file}.jpg`, import.meta.url)) });
const PHOTOS = ["city-blue-hour", "misty-forest", "denali", "lake-mcdonald"];
const id = (n: number) => n.toString(16).padStart(2, "0").repeat(32);
const PEOPLE = [["Maya Patel", "mayapatel"], ["City Cycling", "citycycling"], ["Rail News", "railnews"], ["Tom Hughes", "tomhughes"], ["The Roundhouse", "roundhouse_live"]];
const WORDS = ["First snow on campus this morning.", "The ring road is closed tonight from 22:00 for repairs.", "Fewer trains between the two stations this weekend.", "Anyone know a good bike repair shop in the east of town?", "Sold out tonight. A few tickets left for Sunday."];

function post(i: number, fresh = false) {
  const [name, handle] = PEOPLE[i % PEOPLE.length]!;
  const n = i % 6 === 1 ? 2 : i % 6 === 3 ? 4 : i % 6 === 5 ? 1 : 0;
  return {
    id: `${fresh ? 9 : 1}${String(i).padStart(6, "0")}`, handle, name, text: `${WORDS[i % WORDS.length]}${fresh ? " (just now)" : ""}`,
    link: `https://x.com/${handle}/status/${fresh ? 9 : 1}${i}`, created: new Date(NOW - (fresh ? 1 : 10 + i * 7) * 60_000).toISOString(),
    avatar: id(10 + (i % PEOPLE.length)), image: n ? id(1 + (i % 4)) : null, images: Array.from({ length: n }, (_, k) => ({ picture: id(1 + ((i + k) % 4)) })),
    quoteName: i % 7 === 2 ? "Rail News" : null, quoteHandle: i % 7 === 2 ? "railnews" : null,
    quoteText: i % 7 === 2 ? "Engineering works this weekend. Replacement buses run every 15 minutes." : null, quoteLink: i % 7 === 2 ? "https://x.com/railnews/status/1" : null,
  };
}
const ALL = Array.from({ length: 120 }, (_, i) => post(i));

const TILE = {
  task: "timeline", label: "X", sub: "For you",
  view: { type: "repeat", items: { $from: "timeline", path: "items" }, fill: true, divide: true, item: { type: "row", gap: "sm", align: "start", children: [
    { type: "avatar", name: { $item: "name" }, picture: { $item: "avatar", as: "picture" }, size: "sm" },
    { type: "col", gap: "xs", grow: true, children: [{ type: "text", role: "title", value: { $item: "name" }, lines: 1 }, { type: "text", role: "body", value: { $item: "text" }, lines: 2 }] }] } },
  detail: { view: { type: "repeat", items: { $from: "timeline", path: "items" }, divide: true, item: { type: "row", gap: "sm", align: "start", tap: { link: { $item: "link" } }, children: [
    { type: "avatar", name: { $item: "name" }, picture: { $item: "avatar", as: "picture" }, size: "sm" },
    { type: "col", gap: "xs", grow: true, children: [
      { type: "text", role: "title", value: { $item: "name" }, lines: 2 },
      { type: "text", role: "meta", parts: ["@", { $item: "handle" }, " · ", { $item: "created", as: "relative" }], lines: 1 },
      { type: "text", role: "body", value: { $item: "text" }, lines: 8 },
      { type: "pictures", items: { $item: "images" }, picture: { $item: "picture", as: "picture" } },
      { type: "quote", when: { on: { $item: "quoteLink" }, is: { not: { equals: null } } }, children: [
        { type: "text", role: "meta", parts: [{ $item: "quoteName" }, " · @", { $item: "quoteHandle" }], lines: 1 },
        { type: "text", role: "body", value: { $item: "quoteText" }, lines: 4 }] }] }] } } },
};

function setup(d: StandInFrontDoor) {
  d.tasks.add({ name: "timeline", kind: "fixed run", what: { steps: [{ id: "timeline", account: "acc-1", operation: "inbox" }] }, accounts: ["acc-1"], when: "by hand", on: true } as Task);
  PHOTOS.forEach((p, i) => d.engine.pictures.set(id(1 + i), photo(p)));
  for (let k = 0; k < PEOPLE.length; k++) d.engine.pictures.set(id(10 + k), photo(PHOTOS[k % PHOTOS.length]!));
  const c = d.canvases;
  const canvas = c.canvas({ name: "Morning", wall: { photo: "denali" } });
  const tile = c.addTile(TILE as never, { at: NOW - 60_000, run: 1, source: [], json: { steps: { timeline: { items: ALL.slice(0, 25) } } } } as never);
  c.place(canvas, tile, "tall");
  const reads: number[] = [];
  (c as unknown as { pager?: ListPager }).pager = {
    pages: (t) => (t === tile ? { most: 500, step: 25, asked: 25, key: "id" } : undefined),
    read: async (_t, limit) => (reads.push(limit), await new Promise((r) => setTimeout(r, 400)), { output: { items: ALL.slice(0, limit) }, end: limit >= ALL.length }),
  };
  return { tile, reads };
}

async function device(t: TestContext, d: StandInFrontDoor, o: BrowserContextOptions & { lang: "en" | "nl" }) {
  const { lang, ...options } = o;
  const context = await browser.newContext({ ignoreHTTPSErrors: true, locale: "en-US", ...options });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, d.pairingLink());
  await page.evaluate((lang) => {
    localStorage.setItem("yourcanvas-language", lang);
    localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: "glass", tint: "wall" }));
    (localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-widget-menu-told", "seen"));
  }, lang);
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  return { page, problems };
}

const rows = (page: Page) => page.locator(".opened .op-list [data-key]").count();
const list = (page: Page) => page.locator(".opened .op-list");

test("an opened timeline scrolls like one: the next page loads near the bottom, the rows shown stay where they are with their pictures, and a refresh says how many are new at the top", { timeout: 240_000 }, async (t) => {
  for (const [lang, width, height] of [["en", 1440, 900], ["nl", 390, 844], ["nl", 1440, 900], ["en", 390, 844]] as const) {
    const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
    t.after(() => d.close());
    const { tile, reads } = setup(d);
    const phone = width < 800;
    const { page, problems } = await device(t, d, { lang, viewport: { width, height }, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
    const name = `timeline-${lang}-${width}`;
    await page.evaluate((id) => (location.hash = `#/open/${id}`), tile);
    await until(async () => (await rows(page)) === 25, 10_000);
    await page.waitForTimeout(400);
    await until(() => page.evaluate(() => [...document.querySelectorAll<HTMLImageElement>(".opened .op-list img")].every((i) => i.complete) && document.querySelectorAll(".opened .op-list .yc-av-img").length >= 25), 10_000);
    assert.equal(await page.locator(".opened .op-list .yc-av.yc-quiet, .opened .op-list .yc-av:not(:has(img))").count(), 0, "every face its picture, no initials");
    const refresh = await page.locator(".opened .op-refresh").boundingBox();
    const close = await page.locator(".opened .op-head .sx").boundingBox();
    if (!phone) assert.ok(Math.abs(refresh!.y + refresh!.height / 2 - (close!.y + close!.height / 2)) <= 1, `Refresh and × on one line: ${JSON.stringify([refresh, close])}`);
    await shot(page, `${name}-top`);

    await page.evaluate(() => {
      const first = document.querySelector(".opened .op-list [data-key]") as HTMLElement & { mark?: true };
      first.mark = true;
    });
    const before = await list(page).evaluate((box) => (box.scrollTop = box.scrollHeight - box.clientHeight - 200, box.scrollTop));
    await until(async () => (await rows(page)) === 50, 10_000);
    assert.deepEqual(reads, [50]);
    const after = await list(page).evaluate((box) => box.scrollTop);
    assert.ok(Math.abs(after - before) < 4, `the list stays where it was: ${before} then ${after}`);
    assert.equal(await page.evaluate(() => (document.querySelector(".opened .op-list [data-key]") as HTMLElement & { mark?: true }).mark), true, "the first row is the same element, not drawn again");
    await shot(page, `${name}-scrolled`);

    const quoted = page.locator(".opened .op-list [data-key]:has(.yc-quote):has(.yc-pics)").first();
    const withQuote = (await quoted.count()) ? quoted : page.locator(".opened .op-list [data-key]:has(.yc-quote)").first();
    await withQuote.scrollIntoViewIfNeeded();
    await page.locator(".opened .op-list [data-key]:has(.yc-pics[data-n='4'])").first().waitFor();
    await shot(page, `${name}-pictures-quote`);
    const four = page.locator(".opened .op-list .yc-pics[data-n='4']").first();
    await four.scrollIntoViewIfNeeded();
    await shot(page, `${name}-four-pictures`);

    await list(page).evaluate((box) => (box.scrollTop = 600));
    d.canvases.draw(tile, { at: Date.now(), run: 2, json: { steps: { timeline: { items: [post(0, true), post(1, true), post(2, true), ...ALL.slice(0, 22)] } } } } as never);
    const fresh = page.locator(".opened .op-fresh button");
    await fresh.waitFor();
    const top = await list(page).evaluate((box) => box.scrollTop);
    await fresh.evaluate((b: HTMLElement) => b.click());
    const pill = page.locator(".opened .op-new button");
    await pill.waitFor();
    assert.equal((await pill.innerText()).trim(), lang === "en" ? "3 new at the top" : "3 nieuw bovenaan");
    assert.equal(await rows(page), 53, "the new posts on top, every row read before below them");
    await shot(page, `${name}-new`);
    const now = await list(page).evaluate((box) => box.scrollTop);
    assert.ok(now >= top - 60, `the rows read stay in view: ${top} then ${now}`);
    await pill.click();
    await until(async () => (await list(page).evaluate((box) => box.scrollTop)) < 4 && (await pill.count()) === 0, 5_000);
    assert.deepEqual(problems, []);
  }
});
