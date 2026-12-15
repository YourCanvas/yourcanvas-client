import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import type { Outcome } from "@yourcanvas/protocol/codes";
import type { Task } from "../../src/lib/types.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { measure } from "../support/contrast.ts";
import { shot } from "../support/shots.ts";
import { introDone, onCanvas, openCanvas, pairFromLink, settled } from "../support/intro.ts";
import { hold, rightClick } from "../support/widget-menu.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";
import type { Block } from "@yourcanvas/protocol/widget/blocks";
import { RECIPES } from "../../src/page/demo/recipes.ts";
import { galleryIndexOf } from "../../src/page/demo/widgets.ts";
import { BOUNDS } from "@yourcanvas/protocol/widget/grid";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function device(t: TestContext, door: StandInFrontDoor, o: BrowserContextOptions & { first?: Record<string, unknown> } = {}) {
  const { first, ...options } = o;
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", ...options });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  if (first) {
    await page.addInitScript((c) => {
      if (location.protocol === "about:" || localStorage.getItem("yourcanvas-first-canvas")) return;
      localStorage.setItem("yourcanvas-first-canvas", JSON.stringify(c));
    }, first);
  }
  await pairFromLink(page, door.pairingLink());
  return { page, problems };
}

async function door(t: TestContext) {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  return d;
}

const task = (name: string, accounts = ["acc-1"]): Task => ({ name, kind: "fixed run", what: { steps: [{ id: "inbox", account: accounts[0]!, operation: "inbox" }] }, accounts, when: "by hand", on: true });
const v = (as: "number" | "amount" | "time" | "text", value: string | number, currency?: string) => ({ as, value, ...(currency ? { currency } : {}) });
const mail = [{ account: "acc-1", source: "webmail", name: "anna@webmail.test" }];
const today = (h: number, m: number) => new Date(new Date().setHours(h, m, 0, 0)).getTime();
const tileAt = (page: Page, text: string) => page.locator(".cv-tiles .tile", { hasText: text });
const areaOf = (page: Page, text: string) => tileAt(page, text).evaluate((el) => (el as HTMLElement).style.gridArea);
const wideArea = (x: number, y: number, w: number, h: number) => `${y + 1} / ${x + 1} / span ${h} / span ${w}`;
const at = (x: number, y: number, w: number, h: number) => ({ x, y, w, h });

test("the first canvas goes to the engine once, with its own photo, what it is for and the city; the day and one large cell to add a widget when the gallery cannot be reached, without a word; a second device sees it", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  d.gallery.answer = { fetchedAt: null, problem: { code: "gallery unreachable" }, index: null };
  const { page, problems } = await device(t, d, { first: { name: "Weekend", city: "Utrecht", personal: true, business: false, wall: { own: "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ" }, empty: false } });
  await page.getByRole("heading", { level: 1, name: "Weekend" }).waitFor();
  await until(() => d.canvases.canvases().length === 1);
  const [canvas] = d.canvases.canvases();
  assert.deepEqual([canvas!.name, canvas!.wall, canvas!.purpose, canvas!.text], ["Weekend", { own: 1 }, "personal", "#ffffff"]);
  assert.equal(d.canvases.photo(1), "/9j/4AAQSkZJRgABAQ", "the photo as this device sent it");
  assert.equal(d.city(), "Utrecht");
  assert.deepEqual([d.canvases.placements().length, d.canvases.tiles().map((x) => [x.kind, x.task])], [1, [["text", null]]], "the canvas comes with its greeting, a text widget");
  await page.locator(".tile.is-text").getByText("Ask your assistant for a widget, or add one from Discover.").waitFor();
  const empty = page.getByRole("button", { name: "Your canvas is empty. Add a widget" });
  assert.equal(await empty.evaluate((el) => (el as HTMLElement).style.gridArea), wideArea(8, 0, 8, 3));
  await empty.click();
  assert.deepEqual(await page.getByRole("menu", { name: "Add widget" }).getByRole("menuitem").allTextContents(), ["Discover widgets", "From your library", "Build one with your assistant"]);
  await page.keyboard.press("Escape");
  const name = page.locator("#bar-canvases .tab");
  assert.deepEqual([await name.textContent(), await name.getAttribute("aria-current")], ["Weekend", "page"]);
  await page.reload();
  await onCanvas(page);
  await page.waitForTimeout(500);
  assert.equal(d.canvases.canvases().length, 1);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("yourcanvas-first-canvas")!)), { made: true }, "nothing else of it kept here");
  const other = await device(t, d);
  await other.page.getByRole("heading", { level: 1, name: "Weekend" }).waitFor();
  assert.equal(d.canvases.canvases().length, 1);
  assert.deepEqual([...problems, ...other.problems], []);
});


test("the first canvas gets its first widgets from the city and what it is for, no AI: the weather where they wake up and the news, added after the canvas shows, each run once", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const { page, problems } = await device(t, d, { first: { name: "Weekend", city: "Utrecht", personal: true, business: false, wall: { photo: "denali" }, empty: false } });
  await page.getByRole("heading", { level: 1, name: "Weekend" }).waitFor();
  await until(() => d.canvases.placements().length === 3, 30_000);
  assert.deepEqual(d.canvases.tiles().map((x) => x.task ?? x.kind), ["text", "Weather", "News from feeds.bbci.co.uk"], "the greeting, then the weather, then the news");
  await tileAt(page, "Utrecht").getByText("8.1").waitFor();
  await tileAt(page, "feeds.bbci.co.uk").getByText("Night trains to Vienna return from December").waitFor();
  await until(async () => (await page.locator(".cv-tiles .tile.has-problem").count()) === 0 && (await page.getByText("Not refreshed yet").count()) === 0);
  await page.waitForTimeout(1_000);
  assert.equal(d.canvases.placements().length, 3, "made once");
  assert.deepEqual(problems, []);
});

test("the first canvas waits for the home's time zone before adding its first widgets, even when zone.set answers late", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  await d.assistant.command("zone.set", { zone: "Asia/Tokyo" });
  d.answers.before = async (command) => {
    if (command === "zone.set") await new Promise((r) => setTimeout(r, 1_500));
  };
  const { page, problems } = await device(t, d, {
    timezoneId: "America/New_York",
    first: { name: "Weekend", city: "Utrecht", personal: true, business: false, wall: { photo: "denali" }, empty: false },
  });
  await page.getByRole("heading", { level: 1, name: "Weekend" }).waitFor();
  await until(() => d.canvases.placements().length === 3, 30_000);
  const reads = d.engine.tryouts.filter((x) => !x.lookup);
  assert.ok(reads.length > 0, "first widgets ran tryouts");
  assert.deepEqual(reads.map((x) => x.timeZone), reads.map(() => "Asia/Tokyo"));
  assert.deepEqual(problems, []);
});

test("a first widget that cannot be added is left out without a word: its first run fails, its tile is taken back, nothing waits in the Library", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  let runs = 0;
  d.answers.before = async (command) => {
    if (command === "task.run" && ++runs) throw new Error("the stand-in fails the first run");
  };
  const { page, problems } = await device(t, d, { first: { name: "Work", city: "", personal: false, business: true, wall: { photo: "denali" }, empty: false } });
  await page.getByRole("heading", { level: 1, name: "Work" }).waitFor();
  await until(() => runs === 1, 30_000);
  await until(() => d.canvases.tiles().length === 1, 30_000);
  assert.deepEqual([d.canvases.placements().length, d.canvases.tiles().map((x) => x.kind)], [1, ["text"]], "only the greeting stays");
  await until(async () => (await page.locator(".cv-tiles .tile").count()) === 1);
  assert.deepEqual(problems, []);
});

test("“Start with an empty canvas” makes the first canvas without its greeting: no widget at all, one large cell to add one", { timeout: 60_000 }, async (t) => {
  const d = await door(t);
  const { page, problems } = await device(t, d, { first: { name: "Work", city: "", personal: false, business: true, wall: { photo: "lake-mcdonald" }, empty: true } });
  await page.getByRole("heading", { level: 1, name: "Work" }).waitFor();
  await page.getByRole("button", { name: "Your canvas is empty. Add a widget" }).waitFor();
  assert.deepEqual([d.canvases.canvases().length, d.canvases.placements().length, d.canvases.tiles().length], [1, 0, 0], "no greeting, nothing left in the library");
  assert.equal(await page.locator(".cv-tiles .tile").count(), 0);
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem("yourcanvas-first-canvas")!)), { made: true });
  assert.deepEqual(problems, []);
});
test("the first canvas the engine refuses is asked for once: the canvas says why with Try again, which asks once more, and it is made once the engine takes it", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  let adds = 0;
  d.answers.before = async (command) => {
    if (command !== "canvas.add") return;
    adds++;
    throw new Error("the stand-in refuses");
  };
  const { page, problems } = await device(t, d, { first: { name: "Weekend", city: "", personal: true, business: false, wall: { photo: "denali" }, empty: false } });
  const again = page.locator("#cv-stage .cv-none").getByRole("button", { name: "Try again" });
  await again.waitFor();
  await page.waitForTimeout(3_000);
  assert.equal(adds, 1, "asked once, not again and again");
  await again.click();
  await until(() => adds === 2);
  await page.waitForTimeout(2_000);
  assert.equal(adds, 2);
  d.answers.before = undefined;
  await again.click();
  await page.getByRole("heading", { level: 1, name: "Weekend" }).waitFor();
  assert.equal(d.canvases.canvases().length, 1);
  assert.deepEqual(problems, []);
});

const figureView = (words: string, as: "number" | "amount" = "number", currency?: string): Block => ({ type: "col", gap: "xs", children: [
  { type: "text", role: "figure", key: "value", value: { $from: "r", path: "n", as, ...(currency ? { currency } : {}) } },
  { type: "text", role: "meta", key: "label", lines: 2, parts: [words] }] });
const listView = (more = "{n} more"): Block => ({ type: "repeat", items: { $from: "r", path: "items" }, divide: true, fill: true, more, empty: "Nothing yet", item:
  { type: "col", gap: "none", children: [{ type: "text", role: "title", lines: 2, value: { $item: "title" } }, { type: "text", role: "meta", lines: 1, value: { $item: "at", as: "time" } }] } });
const steps = (r: unknown) => ({ json: { steps: { r } } });
const ok = (more: Record<string, unknown> = {}) => ({ at: Date.now() - 12 * 60_000, run: 4, problem: null, running: false, source: mail, ...more });
function fig(d: StandInFrontDoor, task: string | null, words: string, n: number, more: Record<string, unknown> = {}, tile: Record<string, unknown> = {}) {
  return d.canvases.addTile({ task, view: figureView(words), ...tile }, { ...ok(), ...steps({ n }), ...more });
}

function everything(d: StandInFrontDoor) {
  for (const name of ["mail", "invoices", "news", "agenda", "shop", "boiler", "late"]) d.tasks.add(task(name));
  const c = d.canvases;
  const id = c.canvas({ name: "Morning", wall: { photo: "denali" } });
  c.place(id, fig(d, "mail", "emails worth your time", 1234.5));
  c.place(id, c.addTile({ task: "invoices", view: figureView("this month", "amount", "USD") }, { ...ok(), ...steps({ n: 18420 }) }));
  c.place(id, c.addTile({ task: "news", view: { type: "text", role: "head", lines: 3, value: { $from: "r", path: "title" } } }, { ...ok(), ...steps({ title: "<img src=x onerror=alert(1)> Night trains return" }) }), "wide");
  c.place(id, c.addTile({ task: "agenda", label: "Agenda", view: listView() }, { ...ok(), ...steps({ items: [{ title: "Stand-up", at: new Date(today(9, 30)).toISOString() }, { title: "Dentist", at: new Date(today(16, 30)).toISOString() }] }) }), "tall");
  c.place(id, c.addTile({ task: null, view: { type: "col", children: [{ type: "image", photo: "misty-forest", fit: "fill", grow: true }, { type: "text", role: "meta", parts: ["Amelisweerd on Sunday"] }] } }, { ...ok({ source: [] }) }), {}, "paper");
  const problem = (kind: string, outcome: Outcome | null, name: string) => c.place(id, fig(d, name, `${name} before`, 7, { problem: { kind, outcome } }), "square");
  problem("sign in again", { kind: "sign in again" }, "shop");
  problem("waits for your approval", null, "boiler");
  problem("the site changed", { kind: "read failed", operation: "inbox", account: "acc-1", reason: null }, "late");
  problem("did not finish", { kind: "at limit" }, "news");
  c.place(id, c.addTile({ task: "agenda", label: "Later", view: listView() }), "square");
  return id;
}

async function badly(page: Page): Promise<string[]> {
  return page.locator(".cv-grid > .tile.vw:not(.gone)").evaluateAll((tiles) => tiles.flatMap((tile) => {
    const out: string[] = [];
    const name = (tile.querySelector(".yc-lb")?.textContent ?? tile.textContent ?? "").slice(0, 24);
    const box = tile.getBoundingClientRect();
    const shown = (el: Element) => (el as HTMLElement).offsetParent !== null && !(el as HTMLElement).closest("[hidden]");
    for (const el of tile.querySelectorAll<HTMLElement>(".yc-w-bd *, .yc-w-hd > *")) {
      if (!shown(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.bottom > box.bottom + 1 || r.right > box.right + 1 || r.left < box.left - 1) out.push(`${name}: ${el.className || el.tagName} outside its widget`);
    }
    for (const t of tile.querySelectorAll<HTMLElement>(".yc-t, .yc-lb, .yc-fr, .yc-cnt")) {
      if (!shown(t)) continue;
      const cut = t.scrollWidth > t.clientWidth + 1 && getComputedStyle(t).textOverflow !== "ellipsis" && !t.matches(".yc-r-figure, .yc-r-display");
      const clamped = t.classList.contains("yc-clamp") && !t.matches(".yc-r-figure, .yc-r-display") && t.scrollHeight > t.clientHeight + 2 && !(t.textContent ?? "").endsWith("…");
      if (cut || clamped) out.push(`${name}: "${t.textContent?.slice(0, 30)}" cut`);
    }
    for (const list of tile.querySelectorAll<HTMLElement>(".yc-list")) {
      if (!shown(list)) continue;
      const lb = list.getBoundingClientRect();
      for (const it of list.querySelectorAll<HTMLElement>(":scope > .yc-items > .yc-it")) if (shown(it) && it.getBoundingClientRect().bottom > lb.bottom + 1) out.push(`${name}: half a row`);
    }
    const head = [...tile.querySelectorAll<HTMLElement>(".yc-w-hd > *")].filter(shown).map((e) => e.getBoundingClientRect());
    for (let i = 1; i < head.length; i++) if (head[i]!.left < head[i - 1]!.right - 1) out.push(`${name}: header parts overlap`);
    return out;
  }));
}

test("every widget drawn by the renderer and every kind of trouble, in English and in Dutch: values written in the language, site text as text, trouble as a layer over the widget with what to do", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  everything(d);
  const { page, problems } = await device(t, d);
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  await tileAt(page, "emails worth").locator(".yc-w .yc-r-figure").getByText("1,234.5").waitFor();
  await tileAt(page, "this month").getByText("US$18,420.00").or(tileAt(page, "this month").getByText("$18,420.00")).waitFor();
  await tileAt(page, "Night trains").getByText("<img src=x onerror=alert(1)> Night trains return").waitFor();
  assert.equal(await page.locator(".cv-tiles .yc-w-bd img:not(.yc-img)").count(), 0, "what a site wrote is never markup");
  await tileAt(page, "Stand-up").getByText("09:30").waitFor();
  await tileAt(page, "Dentist").getByText("16:30").waitFor();
  assert.match(await tileAt(page, "Amelisweerd").locator("img.yc-img").getAttribute("src") ?? "", /misty-forest/);
  const head = tileAt(page, "emails worth").locator(".yc-w-hd");
  await head.locator(".yc-lb").getByText("Webmail", { exact: true }).waitFor();
  await head.locator(".yc-fr").getByText("12 min ago").waitFor();
  assert.equal(await head.locator(".yc-sb").count(), 0);
  assert.equal(await tileAt(page, "emails worth").locator(".wv").getAttribute("title"), "Webmail · anna@webmail.test · 12 min ago");
  await page.locator(".tile.is-text").getByText("4 of your 10 widgets need you.").waitFor();

  const layer = (text: string) => tileAt(page, text).locator(".tile-trouble");
  const shop = tileAt(page, "shop before");
  await layer("shop before").getByText("Signed out of Webmail", { exact: true }).waitFor();
  assert.equal(await layer("shop before").getByRole("link", { name: "Sign in again" }).getAttribute("href"), "#/sources/acc-1");
  await layer("boiler before").getByText("Waiting for your approval", { exact: true }).waitFor();
  assert.equal(await layer("boiler before").getByRole("link", { name: "Look at it" }).getAttribute("href"), "#/approvals");
  await layer("late before").getByText("This widget stopped working", { exact: true }).waitFor();
  await layer("late before").getByRole("button", { name: "Try the new version" }).waitFor();
  await layer("late before").getByRole("button", { name: "Ask your assistant" }).waitFor();
  const news = tileAt(page, "news before");
  assert.equal(await news.locator(".tile-trouble").count(), 0, "a refresh that did not finish lays nothing over the widget");
  assert.equal(await news.locator(".yc-w-bd").evaluate((el) => getComputedStyle(el).opacity), "1", "what it read last stays in full view");
  const strip = news.locator(".tile-strip");
  await strip.getByRole("status").getByText("Couldn't refresh", { exact: true }).waitFor();
  const again = strip.getByRole("button", { name: "Try again" });
  assert.ok(((await again.boundingBox())?.height ?? 0) >= 32, "a target of at least 32px");
  const [stripBox, body] = [await strip.boundingBox(), await news.locator(".yc-w-bd").boundingBox()];
  assert.ok(stripBox && body && body.y + body.height <= stripBox.y + 0.5, "the strip covers none of the widget's body");
  await again.click();
  await until(() => d.tasks.ran.includes("news"));
  const never = page.locator(".cv-tiles .tile", { has: page.getByText("Not refreshed yet", { exact: true }) });
  await never.locator(".tile-trouble").getByRole("button", { name: "Refresh now" }).click();
  await until(() => d.tasks.ran.includes("agenda"));
  assert.equal(await shop.locator(".yc-w-bd").evaluate((el) => getComputedStyle(el).opacity), "0.16", "the last good values stay, dimmed");
  assert.equal(await shop.locator(".yc-w-hd").evaluate((el) => getComputedStyle(el).opacity), "1", "the header stays readable");
  assert.equal(await layer("shop before").evaluate((el) => getComputedStyle(el).pointerEvents), "none");
  d.engine.setSession("acc-1", "challenge", "read");
  await layer("shop before").getByText("Webmail wants a quick check", { exact: true }).waitFor();
  assert.equal(await layer("shop before").getByRole("link", { name: "Do the check" }).getAttribute("href"), "#/sources/acc-1");
  assert.deepEqual(await badly(page), []);

  await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  await tileAt(page, "emails worth").getByText("1.234,5").waitFor();
  await tileAt(page, "emails worth").locator(".yc-fr").getByText("12 min. geleden").waitFor();
  await layer("shop before").getByText("Webmail wil even controleren", { exact: true }).waitFor();
  d.engine.setSession("acc-1", "signed-out", "read");
  await layer("shop before").getByText("Uitgelogd bij Webmail", { exact: true }).waitFor();
  await tileAt(page, "news before").locator(".tile-strip").getByRole("status").getByText("Niet ververst", { exact: true }).waitFor();
  await tileAt(page, "news before").locator(".tile-strip").getByRole("button", { name: "Opnieuw" }).waitFor();
  await page.locator(".tile.is-text").getByText("4 van je 10 widgets hebben je nodig.").waitFor();
  assert.deepEqual(await badly(page), []);
  assert.deepEqual(problems, []);
});

test("a widget whose read runs pulses its dot a few times, then the canvas rests, also when the widget is drawn anew", { timeout: 60_000 }, async (t) => {
  const d = await door(t);
  d.tasks.add(task("mail"));
  const id = d.canvases.canvas({ name: "Morning" });
  d.canvases.place(id, fig(d, "mail", "emails worth your time", 3, { running: true }));
  const { page, problems } = await device(t, d);
  await tileAt(page, "emails worth").locator(".yc-fr.running").waitFor();
  const pulses = () => page.evaluate(() => document.getAnimations().filter((a) => (a as CSSAnimation).animationName === "tile-pulse").map((a) => a.effect!.getComputedTiming().iterations));
  assert.deepEqual(await pulses(), [3], "a few, never for as long as it runs");
  await until(async () => (await pulses()).length === 0, 8_000);
  const dot = await tileAt(page, "emails worth").locator(".yc-fr.running").elementHandle();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await until(() => dot!.evaluate((el) => !el.isConnected));
  await tileAt(page, "emails worth").locator(".yc-fr.running").waitFor();
  assert.deepEqual(await pulses(), [], "no pulses again for the same read");
  assert.deepEqual(problems, []);
});

test("the layer of trouble fits every size of the free grid, and its words hold AA contrast on a photo and on a light colour in every look", { timeout: 120_000 }, async (t) => {
  const d = await door(t);
  d.tasks.add(task("shop"));
  const c = d.canvases;
  const signedOut = { at: Date.now() - 3 * 60 * 60_000, run: 2, problem: { kind: "sign in again" as const, outcome: { kind: "signed out" as const, account: "acc-gmail" } } };
  const sized = (canvas: number, w: number, h: number, x: number, y: number, look = "standard") =>
    c.place(canvas, fig(d, "shop", "new mails from people you know", 14, signedOut), { wide: at(x, y, w, h) }, look);
  const photo = c.canvas({ name: "Morning", wall: { photo: "denali" } });
  const [large, medium, small] = [sized(photo, 8, 5, 8, 0), sized(photo, 4, 2, 0, 5), sized(photo, 2, 2, 4, 5)];
  const light = c.canvas({ name: "Work", wall: { colour: "#e9e4d8" }, text: "#1c1b18" });
  for (const [i, look] of ["standard", "clear", "paper"].entries()) for (const [j, [w, h]] of [[8, 5], [4, 3], [2, 2]].entries()) sized(light, w, h, j === 0 ? 8 : j === 1 ? 0 : 4, 3 + i * 5, look);
  const { page, problems } = await device(t, d);
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  const at_ = (placement: number) => page.locator(`.tile[data-placement="${placement}"] .tile-trouble`);
  await at_(large).getByText("Signed out of Webmail", { exact: true }).waitFor();
  assert.ok(await at_(large).locator("p").isVisible());
  assert.ok(await at_(large).getByRole("link", { name: "Sign in again" }).isVisible());
  assert.ok(!(await at_(medium).locator("p").isVisible()));
  const width = (l: import("playwright-core").Locator) => l.evaluate((el) => el.getBoundingClientRect().width);
  assert.ok(await at_(small).getByRole("link", { name: "Sign in", exact: true }).isVisible());
  assert.ok(await width(at_(small).getByRole("link", { name: "Sign in", exact: true })) > 50);
  const aa = async (what: string) => {
    await settled(page);
    await page.evaluate(() => document.querySelectorAll(".tile-trouble *").forEach((el) => el.toggleAttribute("data-unseen", el.getBoundingClientRect().width <= 1)));
    const m = await measure(page, ".cv-grid .tile-trouble", "[aria-hidden=true], .yc-sr-only, [data-unseen]");
    assert.deepEqual(m.failures, [], `${what}: ${m.text.ratio.toFixed(2)} ${m.text.what}; ${m.edge.ratio.toFixed(2)} ${m.edge.what}`);
  };
  await aa("on the photo");
  await shot(page, "b2a-trouble-photo");
  await page.evaluate((id) => localStorage.setItem("yourcanvas-canvas", String(id)), light);
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Work" }).waitFor();
  await page.locator(".tile-trouble").first().waitFor();
  for (let y = 0; y < 3; y++) {
    await page.locator("#cv-stage").evaluate((el, y) => el.scrollTo(0, y * el.clientHeight * 0.8), y);
    await aa(`on a light colour, scrolled ${y}`);
  }
  assert.deepEqual(problems, []);
});

const overHeader = (page: Page) => page.locator(".cv-grid > .tile.has-problem").evaluateAll((tiles) => tiles.flatMap((el) => {
  const hd = el.querySelector(".yc-w-hd")!.getBoundingClientRect();
  const beside = getComputedStyle(el.querySelector(".tile-trouble")!).justifyContent === "center";
  const tops = [...el.querySelectorAll(".tile-trouble :is(.ti, b, p, .tb)")].map((k) => k.getBoundingClientRect()).filter((r) => r.width > 2 && r.height > 2).map((r) => r.top);
  return !beside && Math.min(...tops) < hd.bottom ? [`${el.getAttribute("data-placement")}: ${Math.round(Math.min(...tops) - hd.bottom)}`] : [];
}));

test("a widget on a server you added: a tool that changed waits for a look at the server's page, and signed out sends there too, named by the server", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  d.engine.accounts.push({ id: "srv-1", source: "mcp:srv-1", name: "Notes", settings: { url: "https://notes.test/mcp" }, addedAt: new Date().toISOString() });
  d.tasks.add(task("notes", ["srv-1"]));
  d.tasks.add(task("notes out", ["srv-1"]));
  const notes = [{ account: "srv-1", source: "mcp:srv-1", name: "Notes" }];
  const c = d.canvases;
  const id = c.canvas({ name: "Morning", wall: { photo: "denali" }, greeting: false });
  c.place(id, fig(d, "notes", "notes changed", 3, { source: notes, problem: { kind: "a tool changed", outcome: { kind: "tool changed", account: "srv-1", operation: "search" } } }), "square");
  c.place(id, fig(d, "notes out", "notes out", 3, { source: notes, problem: { kind: "sign in again", outcome: { kind: "signed out", account: "Notes" } } }), "square");
  const { page, problems } = await device(t, d);
  const layer = (text: string) => tileAt(page, text).locator(".tile-trouble");
  await layer("notes changed").getByText("A tool of Notes changed", { exact: true }).waitFor();
  assert.equal(await layer("notes changed").getByRole("link", { name: "Look at it" }).getAttribute("href"), "#/assistant/mcp/srv-1");
  await layer("notes out").getByText("Signed out of Notes", { exact: true }).waitFor();
  assert.equal(await layer("notes out").getByRole("link", { name: "Sign in again" }).getAttribute("href"), "#/assistant/mcp/srv-1");
  assert.equal(await page.getByText("mcp:srv-1").count(), 0, "a server is named, never its id");
  await shot(page, "c-tr-mcp-1440-en");
  assert.deepEqual(problems, []);
});

test("a widget whose site changed: Try the new version lists the catalogue, which updates its source, then runs its task; where the layer has room Ask your assistant starts a conversation naming the widget and what went wrong; in Dutch, at 390", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  d.tasks.add(task("late"));
  d.assistants.setDefault("claude code");
  const c = d.canvases;
  const id = c.canvas({ name: "Morning", wall: { photo: "denali" }, greeting: false });
  const changed = { problem: { kind: "the site changed", outcome: { kind: "read failed", operation: "inbox", account: "acc-1", reason: null } } };
  const large = fig(d, "late", "late before", 7, changed);
  const on = { large: c.place(id, large, { wide: at(0, 0, 8, 5), narrow: at(0, 0, 8, 8) }), small: c.place(id, fig(d, "late", "late small", 7, changed), { wide: at(8, 0, 4, 2), narrow: at(0, 8, 4, 4) }) };
  const { page, problems } = await device(t, d);
  const layer = (p: number) => page.locator(`.tile[data-placement="${p}"] .tile-trouble`);
  const tryIt = layer(on.large).getByRole("button", { name: "Try the new version" });
  const ask = layer(on.large).getByRole("button", { name: "Ask your assistant" });
  await tryIt.waitFor();
  await ask.waitFor();
  const [a, b] = [await tryIt.boundingBox(), await ask.boundingBox()];
  assert.ok(a && b && Math.abs(a.y - b.y) < 1 && b.x > a.x + a.width, "side by side, the new version first");
  await layer(on.small).getByRole("button", { name: "New version", exact: true }).waitFor();
  assert.equal(await layer(on.small).getByRole("button", { name: "Ask your assistant" }).count(), 0);
  const m = await measure(page, ".cv-grid .tile-trouble", "[aria-hidden=true], .yc-sr-only");
  assert.deepEqual(m.failures, [], `${m.text.ratio.toFixed(2)} ${m.text.what}; ${m.edge.ratio.toFixed(2)} ${m.edge.what}`);
  await settled(page);
  await shot(page, "c-tr-1440-en");

  const before = d.engine.seen.length;
  await tryIt.click();
  await until(() => d.tasks.ran.includes("late"));
  assert.ok(d.engine.seen.slice(before).some((x) => x.method === "GET" && x.url.startsWith("/catalogue?language=en")), "the catalogue was listed first");

  await ask.click();
  await until(async () => /^#\/chat\/\d+$/.test(await page.evaluate(() => location.hash)));
  const said = JSON.stringify(d.conversations.handle("conversation.get", { id: Number((await page.evaluate(() => location.hash)).split("/")[2]) }));
  assert.match(said, new RegExp(`About my widget “[^”]+” \\(widget ${large} on “Morning”\\)\\\\nIt stopped working\\. The page on Webmail changed, so it could not be read\\.`));

  await page.evaluate(() => (localStorage.setItem("yourcanvas-language", "nl"), (location.hash = "")));
  await page.reload();
  await layer(on.large).getByRole("button", { name: "Nieuwe versie proberen" }).waitFor();
  await layer(on.large).getByRole("button", { name: "Vraag je assistent" }).waitFor();
  await settled(page);
  await shot(page, "c-tr-1440-nl");
  await page.setViewportSize({ width: 390, height: 844 });
  await layer(on.small).getByRole("button", { name: "Nieuwe versie", exact: true }).waitFor();
  await layer(on.large).getByRole("button", { name: "Vraag je assistent" }).waitFor();
  assert.deepEqual(await badly(page), []);
  assert.deepEqual(await overHeader(page), []);
  await settled(page);
  await shot(page, "c-tr-390-nl");
  const placed = c.placements().find((p) => p.id === on.large)!;
  placed.places.narrow = at(0, 0, 8, 6);
  await page.reload();
  await layer(on.large).getByRole("button", { name: "Nieuwe versie proberen" }).waitFor();
  await settled(page);
  assert.equal(await layer(on.large).getByRole("button", { name: "Vraag je assistent" }).count(), 1, "both fit under each other");
  assert.deepEqual(await overHeader(page), []);
  placed.places.narrow = at(0, 0, 8, 5);
  await page.reload();
  await layer(on.large).getByRole("button", { name: "Nieuwe versie proberen" }).waitFor();
  await settled(page);
  assert.equal(await layer(on.large).getByRole("button", { name: "Vraag je assistent" }).count(), 0, "lower, the one button");
  assert.deepEqual(await overHeader(page), []);
  await settled(page);
  await shot(page, "c-tr-390-nl-lower");
  placed.places.narrow = at(0, 0, 8, 8);
  await page.evaluate(() => localStorage.setItem("yourcanvas-language", "en"));
  await page.reload();
  await layer(on.large).getByRole("button", { name: "Ask your assistant" }).waitFor();
  await settled(page);
  await shot(page, "c-tr-390-en");
  placed.places.narrow = at(0, 0, 8, 6);
  for (const width of [415, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await page.reload();
    await layer(on.large).getByRole("button", { name: "Ask your assistant" }).waitFor();
    assert.deepEqual(await overHeader(page), [], `at ${width}`);
  }
  placed.places.wide = at(0, 0, 5, 3);
  await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
  await page.setViewportSize({ width: 1366, height: 680 });
  await page.reload();
  await layer(on.large).getByRole("button", { name: "Nieuwe versie proberen" }).waitFor();
  await settled(page);
  assert.deepEqual(await overHeader(page), []);
  assert.deepEqual(problems, []);
});

test("a small widget in trouble in a short window, by touch and with a mouse: its sign or button and the source's name never over each other; the name on one line", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  d.tasks.add(task("late"));
  const c = d.canvases;
  const id = c.canvas({ name: "Morning", wall: { photo: "denali" }, greeting: false });
  const changed = { problem: { kind: "the site changed", outcome: { kind: "read failed", operation: "inbox", account: "acc-1", reason: null } } };
  for (const [i, label] of [undefined, "Monthly energy costs", "Op pad met de auto of de bus"].entries()) c.place(id, fig(d, "late", "late", 7, changed, label ? { label } : {}), { wide: at(i * 4, 0, 2, 2), medium: at(i * 3, 0, 3, 6) });
  c.place(id, fig(d, null, "filler", 1, { source: [] }), { wide: at(12, 0, 2, 10) });
  for (const touch of [true, false]) {
    const { page, problems } = await device(t, d, { viewport: { width: 1280, height: 420 }, isMobile: touch, hasTouch: touch });
    for (const [width, height] of [[1280, 420], [1280, 560], [1280, 600], [1280, 620], [1280, 680], [1366, 768], [720, 760]] as const) {
      await page.setViewportSize({ width, height });
      await page.reload();
      await page.locator(".tile-trouble .tb:not(.tb-ask)").nth(1).waitFor();
      await settled(page);
      for (const tile of await page.locator(".cv-grid > .tile.has-problem").all()) {
        if (!touch) await tile.hover();
        const m = await tile.evaluate((el) => {
          const r = (s: string) => el.querySelector(s)!.getBoundingClientRect();
          const [lb, tb] = [r(".yc-lb"), r(".tile-trouble .tb")];
          return { lb: [lb.left, lb.right, lb.top, lb.bottom], tb: [tb.left, tb.right, tb.top, tb.bottom], round: Math.abs(tb.width - tb.height) < 1, low: el.getBoundingClientRect().height <= 130,
            beside: getComputedStyle(el.querySelector(".tile-trouble")!).justifyContent === "center" };
        });
        const what = `${touch ? "touch" : "mouse"} at ${width}×${height}: ${JSON.stringify(m)}`;
        if (m.low) assert.ok(m.round, `the button is round, ${what}`);
        assert.ok(m.lb[3]! - m.lb[2]! < 24, `the name on one line, ${what}`);
        if (m.beside) assert.ok(m.lb[0]! >= m.tb[1]! + 4, `the name starts after the button, ${what}`);
        else assert.ok(m.lb[3]! <= m.tb[2]! + 0.5, `the name above the button, ${what}`);
      }
      assert.deepEqual(await overHeader(page), [], `the layer under the source line, ${touch ? "touch" : "mouse"} at ${width}×${height}`);
      if (height === 420 || height === 620) await shot(page, `c-tr-short-${height}-${touch ? "touch" : "mouse"}`);
    }
    assert.deepEqual(problems, []);
  }
});

test("a widget's header: the source's name and how old, the account only when the canvas reads that source through two accounts; a label of its own with its context; the context drops first and the label is never cut; a count with no room below goes into the header", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  d.tasks.add(task("mail"));
  d.tasks.add(task("work mail", ["acc-2"]));
  d.tasks.add(task("bills"));
  const id = d.canvases.canvas({ name: "Morning" });
  d.canvases.place(id, fig(d, "mail", "emails worth", 3), { wide: at(8, 0, 6, 4) });
  const { page, problems } = await device(t, d);
  const head = tileAt(page, "emails worth").locator(".yc-w-hd");
  await head.locator(".yc-fr").getByText("12 min ago").waitFor();
  assert.equal(await head.locator(".yc-sb").count(), 0, "one account of Webmail here: its name only in the title");
  d.engine.accounts.push({ id: "acc-2", source: "webmail", name: "work@webmail.test", settings: {}, addedAt: new Date().toISOString() });
  d.canvases.handle("placement.add", { tile: fig(d, "work mail", "work emails", 9, { source: [{ account: "acc-2", source: "webmail", name: "work@webmail.test" }] }), canvases: [id] });
  await head.locator(".yc-sb").getByText("anna@webmail.test").waitFor();
  const bills = d.canvases.addTile({ task: "bills", label: "Monthly energy costs", sub: "Webmail", foot: "Late ones first", view: listView("{n} more bills") },
    { ...ok(), ...steps({ items: Array.from({ length: 9 }, (_, i) => ({ title: `Bill ${i + 1}`, at: new Date(today(9, i)).toISOString() })) }) });
  const placed = d.canvases.handle("placement.add", { tile: bills, canvases: [id], places: undefined }) as [number, { placements: { id: number }[] }];
  const bill = page.locator(`.tile[data-placement="${placed[1].placements[0]!.id}"]`);
  await bill.locator(".yc-lb").getByText("Monthly energy costs").waitFor();
  assert.equal(await bill.locator(".yc-sb").textContent(), "Webmail");
  assert.equal(await bill.locator(".yc-w-ft").textContent(), "Late ones first");
  const pid = placed[1].placements[0]!.id;
  for (const [w, h] of [[8, 4], [4, 4], [4, 2], [2, 4], [2, 2]] as const) {
    d.canvases.handle("placement.place", { id: pid, form: "wide", x: 0, y: 8, w, h });
    await until(async () => (await bill.evaluate((el) => (el as HTMLElement).style.gridArea)) === wideArea(0, 8, w, h));
    await page.waitForTimeout(300);
    const lb = await bill.locator(".yc-lb").evaluate((el) => [el.scrollWidth <= el.clientWidth + 1 || el.classList.contains("yc-lb-wrap"), el.textContent]);
    assert.ok(lb[0], `${w}×${h}: the label whole`);
    const said = await bill.evaluate((el) => ({ more: el.querySelector(".yc-more")?.textContent ?? null, count: (el.querySelector(".yc-cnt:not([hidden])") as HTMLElement | null)?.textContent ?? null,
      sub: !!el.querySelector(".yc-sb:not([hidden])") && getComputedStyle(el.querySelector(".yc-sb")!).display !== "none", shown: el.querySelectorAll(".yc-it:not([hidden])").length }));
    assert.ok(said.more !== null || said.count !== null, `${w}×${h}: what is not shown is counted ${JSON.stringify(said)}`);
    if (w <= 2) assert.equal(said.sub, false, `${w}×${h}: the context gives way first`);
    assert.deepEqual(await badly(page), [], `${w}×${h}`);
  }
  assert.deepEqual(problems, []);
});

test("a one-unit widget with a mouse: no ••• at rest or on hover, so the header has its whole width and nothing fades; the keyboard's button, while it has the focus, never covers words in full ink; a short label stays whole", { timeout: 60_000 }, async (t) => {
  const d = await door(t);
  d.tasks.add(task("mail"));
  d.tasks.add(task("list"));
  const id = d.canvases.canvas({ name: "Morning", greeting: false });
  const long = d.canvases.place(id, fig(d, "mail", "costs", 3, {}, { label: "Monthly energy costs" }), { wide: at(0, 0, 2, 2) });
  const short = d.canvases.place(id, fig(d, "list", "things", 4, {}, { label: "Groceries" }), { wide: at(4, 0, 2, 2) });
  const { page, problems } = await device(t, d);
  const header = (placement: number) => page.locator(`.tile[data-placement="${placement}"]`).evaluate((el) => {
    const hd = el.querySelector<HTMLElement>(".yc-w-hd")!, lb = el.querySelector<HTMLElement>(".yc-lb")!, button = el.querySelector<HTMLElement>(".tile-more")!;
    const b = button.getBoundingClientRect(), r = hd.getBoundingClientRect();
    const shown = [...hd.querySelectorAll<HTMLElement>(":scope > :is(.yc-cnt, .yc-fr)")].filter((e) => getComputedStyle(e).visibility !== "hidden" && e.getClientRects().length > 0).map((e) => e.className);
    return { masked: getComputedStyle(hd).maskImage !== "none", padding: getComputedStyle(hd).paddingRight, opacity: getComputedStyle(button).opacity, pointer: getComputedStyle(button).pointerEvents,
      whole: lb.scrollWidth <= lb.clientWidth + 1, inkEnds: r.right - 30, button: b.left, label: lb.getBoundingClientRect().right, shown };
  });
  for (const p of [long, short]) {
    const tile = page.locator(`.tile[data-placement="${p}"]`);
    await tile.locator(".yc-lb").waitFor();
    for (const hover of [false, true]) {
      if (hover) (await tile.hover(), await page.waitForTimeout(300));
      const h = await header(p);
      assert.deepEqual([h.masked, h.padding, h.opacity, h.pointer], [false, "0px", "0", "none"], `no ••• and the whole width${hover ? " on hover" : ""} ${JSON.stringify(h)}`);
      assert.ok(h.whole, "the label whole");
    }
    await page.keyboard.press("Shift");
    await tile.locator(".tile-more").focus();
    await until(async () => (await header(p)).opacity === "1");
    const focused = await header(p);
    assert.ok(focused.masked && focused.inkEnds <= focused.button + 0.5, `full ink ends before the keyboard's button ${JSON.stringify(focused)}`);
    assert.deepEqual(focused.shown, [], "the count and how fresh give way to it");
    if (p === long) assert.ok(focused.label > focused.button, `the long label reaches under it, faded ${JSON.stringify(focused)}`);
    else assert.ok(focused.whole, "Groceries is not cut short");
    await page.locator(`.tile[data-placement="${long}"]`).evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.mouse.move(1400, 880);
  }
  await page.keyboard.press("Shift");
  await page.locator(`.tile[data-placement="${long}"] .tile-more`).focus();
  await shot(page, "f1-label-under-more");
  assert.deepEqual(problems, []);
});

function prototype(d: StandInFrontDoor, name: string, wall: { photo: string } | { colour: string }, text?: string) {
  const c = d.canvases;
  const id = c.canvas({ name, wall, ...(text ? { text } : {}) });
  for (const [r, size] of [["people", "square"], ["forecast", "wide"], ["morning", "wide"], ["status", "tall"], ["feed", "tall"], ["timeline", "square"], ["media", "square"], ["figure", "small"], ["checklist", "small"]] as const) {
    const recipe = RECIPES[r];
    c.place(id, c.addTile({ task: null, view: recipe.view, ...(recipe.label ? { label: recipe.label } : {}), ...(recipe.sub ? { sub: recipe.sub } : {}) }, { ...ok({ source: [] }), json: { steps: recipe.sample } }), size);
  }
  return id;
}

test("the prototype's widgets on the canvas at 1440×900 and 390×844, in glass and paper, in English and Dutch: no overlap, no text cut mid-line, no half rows", { timeout: 180_000 }, async (t) => {
  const d = await door(t);
  prototype(d, "Morning", { photo: "lake-mcdonald" });
  for (const [lang, surface, viewport] of [["en", "glass", { width: 1440, height: 900 }], ["en", "paper", { width: 1440, height: 900 }], ["nl", "glass", { width: 1440, height: 900 }],
    ["nl", "paper", { width: 1440, height: 900 }], ["en", "glass", { width: 390, height: 844 }], ["nl", "paper", { width: 390, height: 844 }]] as const) {
    const phone = viewport.width < 600;
    const { page, problems } = await device(t, d, { viewport, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
    await page.evaluate(([lang, surface]) => {
      localStorage.setItem("yourcanvas-language", lang);
      localStorage.setItem("yourcanvas-look", JSON.stringify({ surface, tint: "wall" }));
    }, [lang, surface]);
    await page.reload();
    await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
    await page.locator(".cv-grid .yc-w .yc-list").first().waitFor();
    await settled(page);
    const bg = await tileAt(page, "Waiting on you").locator(".yc-w").evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(bg, surface === "paper" ? "rgb(255, 254, 250)" : "rgba(24, 30, 42, 0.46)", `${surface}`);
    const where = `${lang} ${surface} ${viewport.width}`;
    const sparks = await page.locator(".cv-grid .yc-spark").evaluateAll((all) => all.map((s) => {
      const [a, b] = [s.getBoundingClientRect(), s.parentElement!.getBoundingClientRect()];
      return [Math.round(b.width - a.width), Math.round(b.height - a.height)];
    }));
    assert.ok(sparks.length > 0, `${where}: the price widget's line is drawn`);
    assert.deepEqual(sparks, sparks.map(() => [0, 0]), `${where}: each line fills its box`);
    for (let y = 0; y < (phone ? 6 : 2); y++) {
      await page.locator("#cv-stage").evaluate((el, y) => el.scrollTo(0, y * el.clientHeight * 0.85), y);
      await shot(page, `b2a-prototype-${surface}-${lang}-${viewport.width}-${y}`);
    }
    assert.deepEqual(await badly(page), [], where);
    assert.deepEqual(problems, [], where);
  }
});

test("the canvas is read again at the events: a change of its own, a run of a task it shows; two devices see each other's change", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  d.tasks.add(task("mail"));
  const id = d.canvases.canvas({ name: "Morning" });
  const tile = fig(d, "mail", "emails worth", 3, { at: Date.now(), run: 1 });
  d.canvases.place(id, tile);
  const a = await device(t, d);
  const b = await device(t, d);
  for (const p of [a.page, b.page]) await tileAt(p, "emails worth").getByText("3", { exact: true }).waitFor();

  d.canvases.draw(tile, steps({ n: 5 }));
  for (const p of [a.page, b.page]) await tileAt(p, "emails worth").getByText("5", { exact: true }).waitFor();
  d.canvases.draw(tile, steps({ n: 8 }), { quiet: true });
  d.assistantEvent({ id: "r1", type: "run finished", at: Date.now(), data: { run: 2, task: "mail", outcome: { kind: "done" } } });
  for (const p of [a.page, b.page]) await tileAt(p, "emails worth").getByText("8", { exact: true }).waitFor();

  await a.page.getByRole("button", { name: "New canvas" }).click();
  const form = a.page.getByRole("dialog", { name: "A new canvas" });
  await form.getByRole("textbox", { name: "Canvas name" }).fill("Work");
  await form.getByRole("button", { name: "Make canvas" }).click();
  await until(() => d.canvases.canvases().length === 2);
  await b.page.locator("#bar-canvases .tab").click();
  await b.page.getByRole("menuitemradio", { name: "Work" }).waitFor();
  assert.equal(await b.page.getByRole("menuitemradio", { name: "Morning" }).getAttribute("aria-checked"), "true", "the other device stays on its own canvas");
  await b.page.keyboard.press("Escape");
  const placement = d.canvases.placements().find((p) => p.tile === tile)!;
  await openCanvas(a.page, "Morning");
  await a.page.getByRole("button", { name: "Arrange", exact: true }).click();
  await tileAt(a.page, "emails worth").focus();
  await a.page.keyboard.press("ArrowRight");
  await until(() => placement.places.wide.x === 9);
  await until(async () => (await areaOf(b.page, "emails worth")) === wideArea(9, 0, 4, 4));

  await openCanvas(b.page, "Work");
  await b.page.getByRole("heading", { level: 1, name: "Work" }).waitFor();
  await b.page.reload();
  await b.page.getByRole("heading", { level: 1, name: "Work" }).waitFor();
  await a.page.reload();
  await a.page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  assert.deepEqual([...a.problems, ...b.problems], []);
});

test("the new canvas form on a phone: Custom, its dot and its word stay inside their block and the card", { timeout: 60_000 }, async (t) => {
  const d = await door(t);
  d.canvases.canvas({ name: "Morning" });
  const { page, problems } = await device(t, d, { viewport: { width: 390, height: 844 } });
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  await page.getByRole("button", { name: "New canvas" }).first().click();
  const form = page.getByRole("dialog", { name: "A new canvas" });
  await form.locator(".own").waitFor();
  const inside = await form.evaluate((dialog) => {
    const box = (el: Element) => el.getBoundingClientRect();
    const own = dialog.querySelector(".own")!, word = own.querySelector("span")!, card = box(dialog);
    return { inCard: box(own).right <= card.right && box(own).left >= card.left, wordInside: box(word).right <= box(own).right && box(word).left >= box(own).left };
  });
  assert.deepEqual(inside, { inCard: true, wordInside: true });
  assert.deepEqual(problems, []);
});

test("canvases: + makes one as the introduction's form does; rename, restyle and move it; remove it, asked first with what it switches off", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  d.tasks.add(task("mail"));
  d.tasks.add(task("news"));
  const morning = d.canvases.canvas({ name: "Morning" });
  const mailTile = fig(d, "mail", "emails", 3);
  d.canvases.place(morning, mailTile);
  const { page, problems } = await device(t, d);
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();

  await page.getByRole("button", { name: "New canvas" }).click();
  const form = page.getByRole("dialog", { name: "A new canvas" });
  assert.equal(await page.evaluate(() => document.activeElement?.id), "cv-name", "the name takes the focus");
  assert.deepEqual([...new Set(await form.locator(".sw label").evaluateAll((els) => els.map((el) => getComputedStyle(el).borderRadius)))], ["14px"]);
  assert.deepEqual([...new Set(await form.locator(".lbl").evaluateAll((els) => els.map((el) => { const c = getComputedStyle(el); return `${c.fontWeight} ${c.fontSize} ${c.fontFamily.split(",")[0]}`; })))],
    ['600 14px "Instrument Sans Variable"']);
  assert.equal(await form.locator(".in").evaluate((el) => getComputedStyle(el).fontSize), "16px");
  await form.getByRole("radio", { name: "Night blue" }).check({ force: true });
  await form.getByRole("radio", { name: "Dark" }).check({ force: true });
  await form.getByRole("button", { name: "Make canvas" }).click();
  await form.getByText("Use a name of at most 60 characters.").waitFor();
  await form.getByRole("textbox", { name: "Canvas name" }).fill("Work");
  await form.getByRole("button", { name: "Make canvas" }).click();
  await page.getByRole("heading", { level: 1, name: "Work" }).waitFor();
  const work = d.canvases.canvases().find((c) => c.name === "Work")!;
  assert.deepEqual([work.wall, work.text, work.position], [{ colour: "#1f2c44" }, "#1c1b18", 1]);
  assert.deepEqual(d.canvases.tiles().filter((x) => x.canvases.includes(work.id)).map((x) => x.kind), ["text"], "empty but for its greeting");
  assert.equal(await page.locator(".cv-tiles").evaluate((el) => getComputedStyle(el).color), "rgb(28, 27, 24)", "its words dark");

  const more = page.getByRole("button", { name: "More for Work" });
  await more.click();
  assert.deepEqual(await page.getByRole("menu", { name: "More for Work" }).getByRole("menuitem").allTextContents(),
    ["Rename", "Background and text colour", "Save as a file", "Move left", "Remove this canvas"]);
  await page.getByRole("menuitem", { name: "Rename" }).click();
  const rename = page.getByRole("dialog", { name: "Rename “Work”" });
  await rename.getByRole("textbox", { name: "Canvas name" }).fill("Studio");
  await rename.getByRole("button", { name: "Save" }).click();
  await until(async () => (await page.locator("#bar-canvases .tab").textContent()) === "Studio");
  await page.getByRole("button", { name: "More for Studio" }).click();
  await page.getByRole("menuitem", { name: "Background and text colour" }).click();
  const restyle = page.getByRole("dialog", { name: "How “Studio” looks" });
  await restyle.getByRole("radio", { name: "Denali at sunrise" }).check({ force: true });
  await restyle.getByRole("radio", { name: "Light" }).check({ force: true });
  await restyle.getByRole("button", { name: "Save" }).click();
  await until(() => JSON.stringify(d.canvases.canvases().find((c) => c.id === work.id)!.wall) === JSON.stringify({ photo: "denali" }));
  await page.getByRole("button", { name: "More for Studio" }).click();
  await page.getByRole("menuitem", { name: "Move left" }).click();
  await until(() => JSON.stringify(d.canvases.canvases().map((c) => c.name)) === JSON.stringify(["Studio", "Morning"]));
  await page.locator("#bar-canvases .tab").click();
  await until(async () => JSON.stringify(await page.getByRole("menu", { name: "Canvases" }).locator("button").allTextContents()) === JSON.stringify(["Studio", "Morning"]));
  await page.getByRole("menuitemradio", { name: "Morning" }).click();
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();

  d.answers.before = async (name) => {
    if (name === "canvas.remove") throw new Error("the assistant engine did not answer");
  };
  await page.getByRole("button", { name: "More for Morning" }).click();
  await page.getByRole("menuitem", { name: "Remove this canvas" }).click();
  await page.getByText(/^That didn't work/).waitFor();
  assert.equal(await page.getByRole("dialog", { name: "Remove “Morning”?" }).count(), 0);
  d.answers.before = undefined;

  await page.getByRole("button", { name: "More for Morning" }).click();
  await page.getByRole("menuitem", { name: "Remove this canvas" }).click();
  const ask = page.getByRole("dialog", { name: "Remove “Morning”?" });
  await ask.getByText("2 widgets move to your library for later. “mail” pauses until its widget is on a canvas again.").waitFor();
  await ask.getByRole("button", { name: "Keep it" }).click();
  assert.equal(d.canvases.canvases().length, 2);
  await page.getByRole("button", { name: "More for Morning" }).click();
  await page.getByRole("menuitem", { name: "Remove this canvas" }).click();
  await ask.getByRole("button", { name: "Remove canvas" }).click();
  await page.getByRole("heading", { level: 1, name: "Studio" }).waitFor();
  assert.deepEqual(d.canvases.canvases().map((c) => c.name), ["Studio"]);
  assert.equal(d.tasks.tasks.get("mail")!.on, false, "its task switched off, and kept");
  assert.equal(d.canvases.tiles().find((x) => x.task === "mail")?.canvases.length, 0, "its widget kept, in the Library");
  assert.deepEqual(problems, []);
});

const middle = async (page: Page, selector: string | ReturnType<Page["locator"]>) => {
  const b = (await (typeof selector === "string" ? page.locator(selector) : selector).boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2, b };
};
const pitch = (page: Page) => page.locator(".cv-grid").evaluate((g) => {
  const cols = Number(getComputedStyle(g).getPropertyValue("--cols")), gap = parseFloat(getComputedStyle(g).columnGap);
  return { x: ((g as HTMLElement).clientWidth + gap) / cols, y: parseFloat(getComputedStyle(g).getPropertyValue("--ch")) + gap };
});

function twoOnMorning(d: StandInFrontDoor) {
  d.tasks.add(task("mail"));
  d.tasks.add(task("news"));
  const id = d.canvases.canvas({ name: "Morning" });
  const other = d.canvases.canvas({ name: "Work" });
  const mailTile = fig(d, "mail", "emails", 3);
  const newsTile = d.canvases.addTile({ task: "news", view: { type: "text", role: "head", value: { $from: "r", path: "title" } } }, { ...ok(), ...steps({ title: "Night trains" }) });
  const mailAt = d.canvases.place(id, mailTile, { wide: at(8, 0, 4, 4), medium: at(0, 3, 3, 3), narrow: at(0, 4, 4, 4) });
  const newsAt = d.canvases.place(id, newsTile, { wide: at(12, 0, 4, 4), medium: at(3, 3, 3, 3) });
  d.canvases.place(other, newsTile);
  const placement = (pid: number) => d.canvases.placements().find((p) => p.id === pid);
  return { id, mailTile, newsTile, mailAt, newsAt, placement };
}

test("arranging by mouse: the pencil, a dot on every corner, a widget picked up where it stood, a dashed cell where it lands and what is in the way pushed down while it is dragged, the engine's answer taken; the arc resizes; with a mouse also without arranging", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const { mailAt, newsAt, placement } = twoOnMorning(d);
  const { page, problems } = await device(t, d);
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  assert.deepEqual([await areaOf(page, "emails"), await areaOf(page, "Night trains")], [wideArea(8, 0, 4, 4), wideArea(12, 0, 4, 4)], "beside the day, at the engine's places");

  const pencil = page.locator("#bar-arrange");
  assert.deepEqual([await pencil.getAttribute("aria-label"), await pencil.getAttribute("title"), await pencil.textContent()], ["Arrange", "Arrange", ""], "an icon, its name its tooltip");
  await pencil.click();
  assert.equal(await pencil.getAttribute("aria-pressed"), "true");
  const bar = page.getByRole("toolbar", { name: "Arrange Morning" });
  assert.deepEqual(await bar.getByRole("button").allTextContents(), ["Add widget", "Tidy up", "Remove all", "DoneDone"]);
  assert.equal(await page.evaluate(() => document.activeElement?.id), "arr-done", "Done takes the focus");
  await until(async () => (await page.locator("#cv-dock").evaluate((el) => getComputedStyle(el).opacity)) === "0");
  assert.ok(await page.locator(".arr-dots path").evaluate((p) => (p.getAttribute("d") ?? "").split("M").length > 100), "a dot on every corner of a cell");
  assert.equal(await page.locator(".tile-more").count(), 0, "no ••• while arranging");
  assert.equal(await page.locator(".tile-x").count(), 3, "a cross on each widget, the greeting's too");
  assert.equal(await page.getByText("Drag a widget", { exact: false }).count(), 0, "no sentence of explanation");

  await settled(page);
  const step = await pitch(page);
  const m = await middle(page, tileAt(page, "emails"));
  await page.mouse.move(m.x, m.y);
  await page.mouse.down();
  await page.mouse.move(m.x + 3, m.y + 5, { steps: 2 });
  await page.mouse.move(m.x + 8, m.y, { steps: 2 });
  await page.locator(".tile.lifted").waitFor();
  const lifted = (await tileAt(page, "emails").boundingBox())!;
  assert.ok(Math.abs(lifted.x - m.b.x - 8) < 12 && Math.abs(lifted.y - m.b.y) < 12, `it comes loose where it stood: ${JSON.stringify([lifted, m.b])}`);
  await page.mouse.move(m.x + 4 * step.x, m.y, { steps: 10 });
  await page.locator(".arr-ph").waitFor();
  await until(async () => (await page.locator(".arr-ph").evaluate((el) => (el as HTMLElement).style.gridArea)) === wideArea(12, 0, 4, 4));
  await until(async () => (await areaOf(page, "Night trains")) === wideArea(12, 4, 4, 4));
  assert.ok(d.canvases.sent.every((x) => x.command !== "placement.place"), "nothing sent while it is dragged");
  await page.mouse.up();
  await until(() => placement(mailAt)!.places.wide.x === 12 && placement(newsAt)!.places.wide.y === 4);
  assert.deepEqual(d.canvases.sent.filter((x) => x.command === "placement.place").map((x) => x.input), [{ id: mailAt, form: "wide", x: 12, y: 0, w: 4, h: 4 }], "one write, in this form");
  await until(async () => (await areaOf(page, "emails")) === wideArea(12, 0, 4, 4));
  await until(async () => /^Webmail · anna@webmail\.test, column 13, row 1\.\u200b?$/.test(await page.locator("#yc-status").textContent() ?? ""));

  await settled(page);
  const grip = await middle(page, tileAt(page, "emails").locator(".tile-grip"));
  await page.mouse.move(grip.x, grip.y);
  await page.mouse.down();
  await page.mouse.move(grip.x - 0.3 * step.x, grip.y - 2 * step.y, { steps: 8 });
  await page.locator(".arr-frame").waitFor();
  await until(async () => (await areaOf(page, "emails")) === wideArea(12, 0, 4, 2));
  await page.mouse.move(grip.x - 2 * step.x, grip.y - 2 * step.y, { steps: 4 });
  await until(async () => (await areaOf(page, "emails")) === wideArea(12, 0, 2, 2));
  await page.mouse.up();
  await until(() => placement(mailAt)!.places.wide.w === 2 && placement(mailAt)!.places.wide.h === 2);
  assert.deepEqual(d.canvases.sent.filter((x) => x.command === "placement.place").at(-1)!.input, { id: mailAt, form: "wide", x: 12, y: 0, w: 2, h: 2 }, "one write, at the size");
  await until(async () => /is now small\./.test(await page.locator("#yc-status").textContent() ?? ""));
  assert.deepEqual(placement(mailAt)!.places.medium, { x: 0, y: 3, w: 3, h: 3 }, "the other forms keep their own layout");

  await page.waitForTimeout(400);
  await page.getByRole("button", { name: "Done" }).click();
  await until(async () => (await pencil.getAttribute("aria-pressed")) === "false");
  await until(() => page.evaluate(() => document.activeElement?.id === "bar-arrange"));
  await settled(page);
  const was = placement(newsAt)!.places.wide;
  const n = await middle(page, tileAt(page, "Night trains"));
  await page.mouse.move(n.x, n.y);
  await page.mouse.down();
  await page.mouse.move(n.x - 4 * step.x, n.y - 2 * step.y, { steps: 10 });
  assert.ok(await page.locator(".arr-dots").count() === 1, "the dots show while it is dragged");
  await page.mouse.up();
  await until(() => placement(newsAt)!.places.wide.x === was.x - 4 && placement(newsAt)!.places.wide.y === was.y - 2);
  assert.equal(await pencil.getAttribute("aria-pressed"), "false", "a mouse does not start arranging");
  assert.equal(await page.locator(".arr-dots").count(), 0);
  assert.deepEqual(problems, []);
});

test("arranging: a widget's source name stays whole beside the time where the row has room, the ••• gone (the sample, in Dutch)", { timeout: 60_000 }, async (t) => {
  const d = await door(t);
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "nl-NL" });
  t.after(() => context.close());
  const page = await context.newPage();
  await introDone(page);
  await page.addInitScript(() => localStorage.setItem("yourcanvas-language", "nl"));
  await page.goto(`${d.address}/client/demo.html#/`);
  await onCanvas(page);
  await page.getByRole("button", { name: "Indelen", exact: true }).click();
  await page.waitForTimeout(600);
  const cut = () => page.locator(".cv-grid > .tile .yc-lb").evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent));
  assert.deepEqual(await cut(), []);
});

test("arranging by touch: held, a widget's menu opens; moved on from there, the widget is picked up and the canvas arranges, also when a new result draws it anew while held; a finger that moves at once scrolls", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const { mailTile, mailAt, placement } = twoOnMorning(d);
  const { page, problems } = await device(t, d, { hasTouch: true, viewport: { width: 768, height: 1024 } });
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  await tileAt(page, "emails").waitFor();
  await settled(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x: number, y: number) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  const step = await pitch(page);
  const m = await middle(page, tileAt(page, "emails"));
  await touch("touchStart", m.x, m.y);
  await touch("touchMove", m.x, m.y + 40);
  await touch("touchEnd", m.x, m.y + 40);
  await page.waitForTimeout(700);
  assert.equal(await page.locator("#bar-arrange").getAttribute("aria-pressed"), "false");
  await touch("touchStart", m.x, m.y);
  await page.waitForTimeout(650);
  await page.getByRole("menu", { name: /^More for/ }).waitFor();
  for (let i = 1; i <= 3; i++) await touch("touchMove", m.x + i * 5, m.y);
  await page.locator(".tile.lifted").waitFor();
  assert.equal(await page.getByRole("menu").count(), 0, "the menu goes");
  assert.equal(await page.locator("#bar-arrange").getAttribute("aria-pressed"), "true");
  const held = await page.locator(".tile.lifted .yc-w").elementHandle();
  d.canvases.draw(mailTile, steps({ n: 4 }));
  await until(async () => !(await held!.evaluate((el) => el.isConnected)));
  for (let i = 1; i <= 8; i++) await touch("touchMove", m.x + 15 + (i / 8) * (4 * step.x - 15), m.y + (i / 8) * 3 * step.y);
  await page.locator(".arr-ph").waitFor();
  await touch("touchEnd", m.x + 4 * step.x, m.y + 3 * step.y);
  await until(() => placement(mailAt)!.places.medium.x === 4 && placement(mailAt)!.places.medium.y === 6);
  assert.deepEqual(d.canvases.sent.filter((x) => x.command === "placement.place").map((x) => x.input.form), ["medium"], "the form of this window");
  assert.deepEqual(problems, []);
});

test("Tidy up: in arranging, one write for this form, the widgets put together without gaps in reading order, at their sizes; said; a widget alone too, off with none", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const { id, mailAt, newsAt, placement } = twoOnMorning(d);
  d.canvases.handle("placement.place", { id: newsAt, form: "wide", x: 0, y: 12, w: 4, h: 4 });
  const { page, problems } = await device(t, d);
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  await page.locator("#bar-arrange").click();
  const tidy = page.getByRole("button", { name: "Tidy up" });
  assert.equal(await tidy.isEnabled(), true);
  await tidy.click();
  await until(() => placement(newsAt)!.places.wide.y === 0);
  assert.deepEqual([placement(mailAt)!.places.wide, placement(newsAt)!.places.wide], [at(8, 0, 4, 4), at(12, 0, 4, 4)], "the gap under the greeting closed, beside it");
  assert.deepEqual(d.canvases.sent.filter((x) => x.command === "canvas.tidy").map((x) => x.input), [{ id, form: "wide" }], "one write, in this form");
  await until(async () => (await areaOf(page, "Night trains")) === wideArea(12, 0, 4, 4));
  await until(async () => /Widgets put together, without gaps\./.test(await page.locator("#yc-status").textContent() ?? ""));
  assert.deepEqual(placement(newsAt)!.places.medium, at(3, 3, 3, 3), "the other forms keep theirs");
  await tileAt(page, "emails").getByRole("button", { name: /^Remove / }).click();
  await until(() => placement(mailAt) === undefined);
  d.canvases.handle("placement.place", { id: newsAt, form: "wide", x: 0, y: 12, w: 4, h: 4 });
  await until(async () => (await areaOf(page, "Night trains")) === wideArea(0, 12, 4, 4));
  await tidy.click();
  await until(() => placement(newsAt)!.places.wide.y === 0);
  await tileAt(page, "Night trains").getByRole("button", { name: /^Remove / }).click();
  await page.locator(".tile.is-text").getByRole("button", { name: /^Remove / }).click();
  await until(async () => !(await tidy.isEnabled()));
  assert.deepEqual(problems, []);
});

test("arranging by keyboard: the arrows move a cell, Shift and the arrows resize, each said; Delete takes it off with Undo; from a widget's last canvas too, without asking; its look in its menu", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const { id, newsTile, mailAt, newsAt, placement } = twoOnMorning(d);
  const { page, problems } = await device(t, d);
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();

  await tileAt(page, "emails").click({ button: "right" });
  const looks = page.getByRole("menuitemradio");
  assert.deepEqual(await looks.allTextContents(), ["Frosted", "Clear", "Card"], "words of their own, not the surfaces' Glass and Paper");
  assert.equal(await looks.first().getAttribute("aria-checked"), "true");
  await page.getByRole("menuitemradio", { name: "Card" }).click();
  await until(() => placement(mailAt)!.look === "paper");
  await until(async () => (await tileAt(page, "emails").getAttribute("class"))!.includes("look-paper"));

  await page.locator("#bar-arrange").click();
  const mail = tileAt(page, "emails");
  await mail.focus();
  assert.match(await mail.getAttribute("aria-label") ?? "", /column 9, row 1, square/);
  assert.equal(await mail.getAttribute("aria-roledescription"), "widget");
  await page.keyboard.press("ArrowDown");
  await until(() => placement(mailAt)!.places.wide.y === 1);
  await until(async () => /column 9, row 2\./.test(await page.locator("#yc-status").textContent() ?? ""));
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await until(() => placement(mailAt)!.places.wide.x === 12 && placement(newsAt)!.places.wide.y === 5);
  await page.keyboard.press("Shift+ArrowLeft");
  await until(() => placement(mailAt)!.places.wide.w === 3 && placement(mailAt)!.places.wide.h === 4);
  await until(async () => /is now 3 by 4 cells\./.test(await page.locator("#yc-status").textContent() ?? ""));
  await page.keyboard.press("Shift+ArrowLeft");
  await until(async () => /is now tall\./.test(await page.locator("#yc-status").textContent() ?? ""));
  await page.keyboard.press("Shift+ArrowLeft");
  await page.keyboard.press("Shift+ArrowUp");
  await page.keyboard.press("Shift+ArrowUp");
  await until(() => placement(mailAt)!.places.wide.h === 2);
  await until(async () => /is now small\./.test(await page.locator("#yc-status").textContent() ?? ""));
  assert.deepEqual(placement(mailAt)!.places.wide, { x: 12, y: 1, w: 2, h: 2 }, "no narrower than one unit");
  assert.ok(d.canvases.sent.filter((x) => x.command === "placement.place").every((x) => x.input.w >= 2 && x.input.h >= 2 && x.input.w <= 8 && x.input.h <= 8), "one unit to four");
  assert.ok(d.canvases.sent.filter((x) => x.command === "placement.place").length >= 8, "one write per change");

  const before = placement(newsAt)!.places;
  await tileAt(page, "Night trains").focus();
  await page.keyboard.press("Delete");
  await page.getByRole("status").filter({ hasText: "was taken off this canvas. It's still in your library." }).waitFor();
  await until(() => placement(newsAt) === undefined);
  await page.getByRole("button", { name: "Undo" }).click();
  await until(() => d.canvases.placements().some((p) => p.canvas === id && p.tile === newsTile));
  assert.deepEqual(d.canvases.placements().find((p) => p.canvas === id && p.tile === newsTile)!.places, before);
  await tileAt(page, "emails").getByRole("button", { name: /^Remove / }).click();
  await until(() => placement(mailAt) === undefined);
  assert.equal(await page.getByRole("dialog").count(), 0, "no question");
  assert.equal(d.tasks.tasks.get("mail")!.on, false);
  await page.getByRole("button", { name: "Undo" }).click();
  await until(() => d.canvases.placements().filter((p) => p.canvas === id).length === 3);
  await until(() => d.tasks.tasks.get("mail")!.on === true);
  assert.equal(d.canvases.sent.filter((x) => x.command === "tile.add").length, 0, "no tile is made again");

  await page.locator(".cv-grid > .tile:not(.is-text)").first().focus();
  await page.keyboard.press("Escape");
  await until(async () => (await page.locator("#bar-arrange").getAttribute("aria-pressed")) === "false");
  await until(() => page.evaluate(() => document.activeElement?.id === "bar-arrange"));
  assert.deepEqual(problems, []);
});

test("Remove all asks first, Cancel having the focus; then an empty canvas with one large cell, and Undo puts every widget back; Add widget offers Discover, your library and building one", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const { id } = twoOnMorning(d);
  const { page, problems } = await device(t, d);
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  const before = d.canvases.placements().filter((p) => p.canvas === id).map((p) => [p.places, p.look]);
  await page.locator("#bar-arrange").click();
  d.answers.before = async (name) => {
    if (name === "canvas.clear") throw new Error("the assistant engine did not answer");
  };
  await page.getByRole("button", { name: "Remove all" }).click();
  await page.getByText(/^That didn't work/).waitFor();
  assert.equal(await page.getByRole("dialog", { name: "Remove all widgets from Morning?" }).count(), 0);
  d.answers.before = undefined;
  await page.getByRole("button", { name: "Remove all" }).click();
  const ask = page.getByRole("dialog", { name: "Remove all widgets from Morning?" });
  await ask.getByText("Your canvas will be empty. You can put its widgets back from your library. “mail” pauses until its widget is on a canvas again.").waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Cancel");
  await page.keyboard.press("Enter");
  assert.equal(d.canvases.placements().filter((p) => p.canvas === id).length, 3, "Cancel keeps them, the greeting too");
  await page.getByRole("button", { name: "Remove all" }).click();
  await ask.getByRole("button", { name: "Remove all" }).click();
  await until(() => d.canvases.placements().filter((p) => p.canvas === id).length === 0);
  assert.deepEqual(d.canvases.sent.filter((x) => x.command === "canvas.clear").map((x) => x.input), [{ id, dryRun: true }, { id, dryRun: true }, { id }], "a dry run before each ask, then one write");
  await page.getByRole("status").filter({ hasText: "Your canvas is empty." }).waitFor();
  await page.getByRole("button", { name: "Your canvas is empty. Add a widget" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Remove all" }).isDisabled(), true);
  await page.getByRole("button", { name: "Undo" }).click();
  await until(() => d.canvases.placements().filter((p) => p.canvas === id).length === 3);
  assert.deepEqual(d.canvases.placements().filter((p) => p.canvas === id).map((p) => [p.places, p.look]), before, "each where it stood, in all three forms");
  await until(() => d.tasks.tasks.get("mail")!.on === true);
  await tileAt(page, "Night trains").waitFor();

  await page.getByRole("button", { name: "Add widget" }).click();
  assert.deepEqual(await page.getByRole("menu").getByRole("menuitem").allTextContents(), ["Discover widgets", "From your library", "Build one with your assistant"]);
  await page.getByRole("menuitem", { name: "Discover widgets" }).click();
  await page.getByRole("dialog", { name: "Discover" }).waitFor();
  await page.keyboard.press("Escape");
  await until(() => page.url().endsWith("#/"));
  assert.equal(await page.locator("#bar-arrange").getAttribute("aria-pressed"), "false", "leaving the canvas ends arranging");
  await page.locator("#bar-arrange").click();
  await page.getByRole("button", { name: "Add widget" }).click();
  await page.getByRole("menuitem", { name: "Build one with your assistant" }).click();
  await until(() => page.url().endsWith("#/chat"));
  assert.equal(await page.locator("#bar-arrange").getAttribute("aria-pressed"), "false");
  assert.deepEqual(problems, []);
});

test("each form has its own layout: a phone shows the narrow one, the greeting across the top, and arranges it alone", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const { mailAt, newsAt, placement } = twoOnMorning(d);
  const { page, problems } = await device(t, d);
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  assert.equal(await page.locator(".cv-grid").evaluate((g) => getComputedStyle(g).gridTemplateColumns.split(" ").length), 16);
  await page.setViewportSize({ width: 390, height: 844 });
  await until(async () => (await page.locator(".cv-grid").evaluate((g) => getComputedStyle(g).gridTemplateColumns.split(" ").length)) === 8);
  assert.equal(await page.locator(".tile.is-text").evaluate((el) => (el as HTMLElement).style.gridArea), "1 / 1 / span 4 / span 8");
  assert.deepEqual([await areaOf(page, "emails"), await areaOf(page, "Night trains")], ["5 / 1 / span 4 / span 4", "9 / 1 / span 8 / span 8"]);
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("menuitem", { name: "Arrange" }).click();
  for (const name of ["Add widget", "Tidy up"]) {
    const button = page.getByRole("toolbar").getByRole("button", { name });
    assert.ok(((await button.locator("svg").boundingBox())?.width ?? 0) >= 16, `${name}: its icon shows`);
    assert.ok(((await button.boundingBox())?.width ?? 0) <= 48, `${name}: only its icon`);
  }
  await tileAt(page, "emails").focus();
  await page.keyboard.press("ArrowRight");
  await until(() => placement(mailAt)!.places.narrow.x === 1);
  assert.deepEqual([placement(mailAt)!.places.wide, placement(newsAt)!.places.medium], [{ x: 8, y: 0, w: 4, h: 4 }, { x: 3, y: 3, w: 3, h: 3 }], "the other forms keep theirs");
  await page.locator("#arr-done").click();
  await page.setViewportSize({ width: 768, height: 1024 });
  await until(async () => (await page.locator(".cv-grid").evaluate((g) => getComputedStyle(g).gridTemplateColumns.split(" ").length)) === 12);
  assert.equal(await areaOf(page, "Night trains"), "4 / 4 / span 3 / span 3");
  for (const [width, height] of [[390, 844], [844, 390], [768, 1024], [1280, 800], [2560, 1080]] as const) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(150);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(".cv-grid > .tile")].every((el) => el.getBoundingClientRect().right <= innerWidth + 0.5)), `nothing sideways at ${width}×${height}`);
  }
  assert.deepEqual(problems, []);
});

const itemsOf = (menu: ReturnType<Page["locator"]>) => menu.getByRole("menuitem").evaluateAll((els) => els.map((el) => {
  const value = el.querySelector("small")?.textContent;
  return `${el.querySelector("span:not(.ico)")?.textContent ?? el.textContent}${value ? ` · ${value}` : ""}`;
}));

test("a widget's menu: refresh now, open its task, arrange from it, take it from this canvas; by keyboard", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  d.tasks.add(task("mail"));
  const id = d.canvases.canvas({ name: "Morning" });
  const tile = fig(d, "mail", "emails", 3, { at: Date.now(), run: 1 });
  d.canvases.place(id, tile);
  const { page, problems } = await device(t, d);
  const more = page.getByRole("button", { name: "More for Webmail · anna@webmail.test" });
  await more.focus();
  await until(() => more.evaluate((el) => getComputedStyle(el).opacity === "1"));
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu", { name: "More for Webmail · anna@webmail.test" });
  assert.deepEqual(await itemsOf(menu), ["Ask your assistant", "Refresh now", "Open its task", "Where does this come from?", "Customise", "Arrange", "Size · Square", "Take from this canvas"]);
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Ask your assistant");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await until(() => d.tasks.ran.includes("mail"));
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "More for Webmail · anna@webmail.test", "the focus back on its button");
  await tileAt(page, "emails").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Open its task" }).click();
  await until(() => page.url().endsWith("#/tasks/mail"));
  await page.getByRole("dialog", { name: "Settings" }).getByRole("heading", { name: "mail", exact: true, level: 1 }).waitFor();
  await page.keyboard.press("Escape");
  await until(() => page.url().endsWith("#/"));
  await page.waitForTimeout(400);
  assert.equal(await more.evaluate((el) => getComputedStyle(el).opacity), "0");
  await tileAt(page, "emails").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Arrange" }).click();
  await page.getByRole("button", { name: "Done", exact: true }).waitFor();
  await until(() => page.evaluate(() => document.activeElement?.classList.contains("tile") ?? false));
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await until(() => page.evaluate(() => document.activeElement?.id === "bar-arrange"));
  await more.focus();
  await page.keyboard.press("Enter");
  await menu.waitFor();
  await page.keyboard.press("Escape");
  await until(async () => (await menu.count()) === 0);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "More for Webmail · anna@webmail.test");
  assert.deepEqual(problems, []);
});

function inboxOn(d: StandInFrontDoor, id: number, places: Record<string, ReturnType<typeof at>>) {
  const inbox = d.canvases.addTile({ task: "mail", label: "Inbox", view: { type: "col", children: [
    { type: "repeat", items: { $from: "r", path: "items" }, divide: true, fill: true, item: { type: "row", tap: "open", children: [{ type: "text", role: "title", grow: true, value: { $item: "from" } }, { type: "button", text: "Reply" }] } }] },
    detail: { open: { read: { account: "acc-1", operation: "thread", input: { id: { $item: "id" } } }, view: { type: "text", value: { $open: "body" } } } } },
  { ...ok(), ...steps({ items: [{ id: "m1", from: "Jan de Vries" }, { id: "m2", from: "Studio Haven" }] }) });
  return { inbox, at: d.canvases.place(id, inbox, places) };
}
const restsAt = async (page: Page, menu: ReturnType<Page["locator"]>) => {
  await menu.waitFor();
  await settled(page);
  return (await menu.boundingBox())!;
};
const focusedText = (page: Page) => page.evaluate(() => document.activeElement?.textContent);

test("a widget's menu with a mouse: no ••• at rest or under the pointer; a right-click opens it with its corner at the pointer, never the browser's own, inside the window near its edges too; a press elsewhere on the widget or Escape closes it", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  twoOnMorning(d);
  const { page, problems } = await device(t, d);
  const mail = tileAt(page, "emails");
  await mail.waitFor();
  await settled(page);
  const button = mail.locator(".tile-more");
  const shows = () => button.evaluate((b) => [getComputedStyle(b).opacity, getComputedStyle(b).pointerEvents]);
  assert.deepEqual(await shows(), ["0", "none"], "at rest");
  await mail.hover();
  await page.waitForTimeout(300);
  assert.deepEqual(await shows(), ["0", "none"], "with the pointer over it");
  await page.evaluate(() => document.addEventListener("contextmenu", (e) => void ((window as unknown as { own: boolean }).own = !e.defaultPrevented)));
  const b = (await mail.boundingBox())!;
  const p = { x: Math.round(b.x + b.width * 0.6), y: Math.round(b.y + b.height * 0.4) };
  await page.mouse.click(p.x, p.y, { button: "right" });
  const menu = page.getByRole("menu", { name: "More for Webmail · anna@webmail.test" });
  const r = await restsAt(page, menu);
  assert.ok(Math.abs(r.x - p.x) <= 3 && Math.abs(r.y - p.y) <= 3, `its corner at the pointer: ${JSON.stringify([r, p])}`);
  assert.equal(await page.evaluate(() => (window as unknown as { own: boolean }).own), false, "not the browser's menu");
  await page.mouse.click(b.x + 24, b.y + b.height - 24);
  await until(async () => (await menu.count()) === 0);
  assert.equal(await page.evaluate(() => location.hash), "#/");
  await page.mouse.click(p.x, p.y, { button: "right" });
  await menu.waitFor();
  await page.keyboard.press("Escape");
  await until(async () => (await menu.count()) === 0);
  await page.waitForTimeout(300);
  assert.deepEqual(await shows(), ["0", "none"], "after Escape");
  assert.equal(await mail.evaluate((el) => el === document.activeElement), true, "the focus back on the widget");
  await page.setViewportSize({ width: 1440, height: 560 });
  await settled(page);
  const q = await tileAt(page, "Night trains").evaluate((tile) => {
    const r = tile.getBoundingClientRect();
    const x = Math.round(Math.min(r.right, innerWidth) - 6);
    for (let y = Math.round(Math.min(r.bottom, innerHeight) - 6); y > r.top; y -= 10) if (tile.contains(document.elementFromPoint(x, y))) return { x, y };
    return { x, y: 0 };
  });
  assert.ok(q.y > 280, `a point low on the widget: ${JSON.stringify(q)}`);
  await page.mouse.click(q.x, q.y, { button: "right" });
  const edge = await restsAt(page, page.getByRole("menu", { name: /^More for/ }));
  assert.ok(edge.x >= 0 && edge.y >= 0 && edge.x + edge.width <= 1440 && edge.y + edge.height <= 560, `inside the window: ${JSON.stringify(edge)}`);
  const above = q.y - edge.height >= 16;
  assert.ok(Math.abs(edge.x + edge.width - q.x) <= 3 && (above ? Math.abs(edge.y + edge.height - q.y) <= 3 : edge.y <= 16), `its other corner at the pointer: ${JSON.stringify([edge, q])}`);
  assert.deepEqual(problems, []);
});

test("a widget's menu: Size says its value at its end and opens the five sizes in the same place; the three looks one row named Look, one checked, the arrows between them, another chosen restyles the widget; items 34px high with a mouse", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const { mailAt, placement } = twoOnMorning(d);
  const { page, problems } = await device(t, d);
  const mail = tileAt(page, "emails");
  await mail.waitFor();
  await settled(page);
  await mail.click({ button: "right", position: { x: 40, y: 40 } });
  const menu = page.getByRole("menu", { name: /^More for/ });
  const where = await restsAt(page, menu);
  const heights = await menu.locator("[role=menuitem]").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  assert.ok(heights.length >= 5 && heights.every((h) => h === 34), `34px each: ${heights}`);
  const look = menu.getByRole("group", { name: "Look" });
  const looks = look.getByRole("menuitemradio");
  assert.deepEqual(await looks.allTextContents(), ["Frosted", "Clear", "Card"]);
  assert.deepEqual(await looks.evaluateAll((els) => els.map((e) => e.getAttribute("aria-checked"))), ["true", "false", "false"], "the one it has, checked");
  assert.equal(new Set(await looks.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)))).size, 1, "one row");
  await looks.first().focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await focusedText(page), "Clear");
  await page.keyboard.press("ArrowRight");
  assert.equal(await focusedText(page), "Card");
  await page.keyboard.press("ArrowLeft");
  assert.equal(await focusedText(page), "Clear");
  const size = menu.getByRole("menuitem", { name: /^Size/ });
  assert.deepEqual([await size.locator("span:not(.ico)").textContent(), await size.locator("small").textContent()], ["Size", "Square"]);
  await size.click();
  const sizes = page.getByRole("menu", { name: "Size" });
  const there = await restsAt(page, sizes);
  assert.ok(Math.abs(there.x - where.x) <= 2 && Math.abs(there.y - where.y) <= 2, `in the same place: ${JSON.stringify([where, there])}`);
  assert.deepEqual(await sizes.getByRole("menuitemradio").allTextContents(), ["Small", "Wide", "Tall", "Square", "Large"]);
  await page.mouse.click(where.x, (await mail.boundingBox())!.y + (await mail.boundingBox())!.height + 120);
  await until(async () => (await sizes.count()) === 0);
  await mail.click({ button: "right", position: { x: 40, y: 40 } });
  await menu.getByRole("menuitemradio", { name: "Card" }).click();
  await until(() => placement(mailAt)!.look === "paper");
  await until(async () => (await mail.getAttribute("class"))!.includes("look-paper"));
  await mail.click({ button: "right", position: { x: 40, y: 40 } });
  await menu.getByRole("menuitem", { name: /^Size/ }).click();
  await sizes.waitFor();
  assert.equal(await sizes.evaluate((m) => m.contains(document.activeElement)), true, `the focus in the sizes: ${await page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.tagName)}`);
  await page.keyboard.press("Escape");
  await until(async () => (await sizes.count()) === 0);
  assert.deepEqual(problems, []);
});

test("a laptop with a touch screen: a right-click right after a tap still opens the widget's menu at the pointer, and Escape leaves the keyboard's button hidden; a finger's own long press stays a hold", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  twoOnMorning(d);
  const { page, problems } = await device(t, d, { hasTouch: true });
  const mail = tileAt(page, "emails");
  await mail.waitFor();
  await settled(page);
  const b = (await mail.boundingBox())!;
  const p = { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
  const cdp = await page.context().newCDPSession(page);
  t.after(() => cdp.detach().catch(() => {}));
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(200);
  await page.mouse.click(p.x, p.y, { button: "right" });
  const menu = page.getByRole("menu");
  const r = await restsAt(page, menu);
  assert.ok(Math.abs(r.x - p.x) <= 3 && Math.abs(r.y - p.y) <= 3, `its corner at the pointer: ${JSON.stringify([r, p])}`);
  await page.keyboard.press("Escape");
  await until(async () => (await menu.count()) === 0);
  await page.waitForTimeout(300);
  assert.equal(await mail.locator(".tile-more").evaluate((el) => getComputedStyle(el).opacity), "0", "the keyboard's button stays hidden");
  assert.equal(await mail.evaluate((el) => el === document.activeElement), true, "the focus back on the widget");
  await hold(page, mail);
  assert.equal(await page.getByRole("menu").count(), 1);
  await page.keyboard.press("Escape");
  assert.deepEqual(problems, []);
});

test("a widget's menu by keyboard: Tab reaches its button More for <name>, which shows only then; Enter opens the menu under it, Escape gives the focus back; Shift+F10 inside a widget opens it too", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const { id } = twoOnMorning(d);
  inboxOn(d, id, { wide: at(0, 8, 6, 6) });
  const { page, problems } = await device(t, d);
  const mail = tileAt(page, "emails");
  await page.locator(".tile", { hasText: "Studio Haven" }).waitFor();
  await settled(page);
  const button = mail.getByRole("button", { name: "More for Webmail · anna@webmail.test" });
  assert.equal(await button.evaluate((b) => getComputedStyle(b).opacity), "0");
  for (let i = 0; i < 60 && (await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))) !== "More for Webmail · anna@webmail.test"; i++) await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "More for Webmail · anna@webmail.test", "Tab reaches it");
  assert.equal(await button.getAttribute("aria-haspopup"), "menu");
  await until(async () => (await button.evaluate((b) => getComputedStyle(b).opacity)) === "1");
  const bb = (await button.boundingBox())!;
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu", { name: "More for Webmail · anna@webmail.test" });
  const r = await restsAt(page, menu);
  assert.ok(r.y >= bb.y + bb.height && Math.abs(r.x + r.width - (bb.x + bb.width)) <= 2, `under its button: ${JSON.stringify([r, bb])}`);
  assert.equal(await focusedText(page), "Ask your assistant", "its first item has the focus");
  await page.keyboard.press("Escape");
  await until(async () => (await menu.count()) === 0);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "More for Webmail · anna@webmail.test", "the focus back on its button");
  await page.locator(".tile", { hasText: "Studio Haven" }).getByRole("button", { name: "Reply" }).first().focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menu", { name: "More for Inbox" }).waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => location.hash), "#/");
  assert.deepEqual(problems, []);
});

test("a widget's menu by touch: held half a second it opens and arranging does not start; letting go opens nothing in the widget; items 44px high; moved on more than 8px, the menu goes and the widget is picked up; a finger that moves first scrolls", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  d.tasks.add(task("mail"));
  const id = d.canvases.canvas({ name: "Morning", greeting: false });
  const { at: inboxAt } = inboxOn(d, id, { narrow: at(0, 0, 8, 6) });
  for (let i = 0; i < 3; i++) d.canvases.place(id, fig(d, null, `filler ${i}`, i, { source: [] }), { narrow: at(0, 6 + i * 8, 8, 8) });
  const { page, problems } = await device(t, d, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const inbox = page.locator(`.tile[data-placement="${inboxAt}"]`);
  await inbox.getByText("Studio Haven").waitFor();
  await settled(page);
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", x: number, y: number) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  const arranging = () => page.locator("#bar-arrange").getAttribute("aria-pressed");
  const menu = page.getByRole("menu", { name: "More for Inbox" });
  const m = await middle(page, inbox.getByText("Jan de Vries"));
  await touch("touchStart", m.x, m.y);
  await page.waitForTimeout(650);
  await menu.waitFor();
  assert.equal(await page.locator(".tile.lifted").count(), 0, "not picked up");
  await touch("touchEnd", m.x, m.y);
  await page.waitForTimeout(500);
  assert.equal(await page.evaluate(() => location.hash), "#/", "letting go opens nothing");
  assert.equal(await menu.count(), 1, "the menu stays");
  assert.notEqual(await arranging(), "true");
  const r = await restsAt(page, menu);
  assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.width <= 390 && r.y + r.height <= 844, `inside the window: ${JSON.stringify(r)}`);
  const heights = await menu.locator("[role=menuitem]").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
  assert.ok(heights.length >= 5 && heights.every((h) => h === 44), `44px each under a finger: ${heights}`);
  const away = await middle(page, "#cv-stage h1");
  await touch("touchStart", away.x, away.y);
  await touch("touchEnd", away.x, away.y);
  await until(async () => (await menu.count()) === 0);
  await touch("touchStart", m.x, m.y);
  await page.waitForTimeout(650);
  await menu.waitFor();
  await touch("touchMove", m.x + 5, m.y);
  await page.waitForTimeout(100);
  assert.equal(await menu.count(), 1, "5px keep it");
  for (let i = 1; i <= 3; i++) await touch("touchMove", m.x + 5 + i * 5, m.y);
  await page.locator(".tile.lifted").waitFor();
  await until(async () => (await menu.count()) === 0);
  assert.equal(await arranging(), "true");
  await touch("touchEnd", m.x + 20, m.y);
  await page.locator("#arr-done").click();
  await until(async () => (await arranging()) === "false");
  await settled(page);
  const stage = page.locator("#cv-stage");
  const before = await stage.evaluate((el) => el.scrollTop);
  const f = await middle(page, tileAt(page, "filler 0"));
  await touch("touchStart", f.x, f.y);
  for (let i = 1; i <= 8; i++) await touch("touchMove", f.x, f.y - i * 25);
  await touch("touchEnd", f.x, f.y - 200);
  await page.waitForTimeout(700);
  assert.equal(await page.getByRole("menu").count(), 0, "no menu");
  assert.equal(await arranging(), "false");
  assert.ok((await stage.evaluate((el) => el.scrollTop)) > before, "the canvas scrolled");
  await stage.evaluate((el) => (el.scrollTop = 0));
  await settled(page);
  const again = await middle(page, inbox.getByText("Jan de Vries"));
  await touch("touchStart", again.x, again.y);
  await page.waitForTimeout(650);
  await menu.waitFor();
  await touch("touchEnd", again.x, again.y);
  await page.waitForTimeout(300);
  assert.equal(await menu.evaluate((el) => el.contains(document.activeElement)), true, `the focus in the menu after letting go: ${await page.evaluate(() => document.activeElement?.tagName)}`);
  assert.deepEqual(problems, []);
});

test("while arranging: a click on a widget opens its menu at the pointer, without Arrange; a drag moves it and opens none; Enter on the focused widget opens it; the bar says so, in English and Dutch", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const { mailAt, placement } = twoOnMorning(d);
  const { page, problems } = await device(t, d);
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  await page.locator("#bar-arrange").click();
  const bar = page.getByRole("toolbar", { name: "Arrange Morning" });
  assert.equal(await bar.locator(".arr-hint").textContent(), "Click a widget for its menu, drag to move");
  assert.match(await page.locator("#arr-keys").textContent() ?? "", /Enter opens its menu\./);
  await settled(page);
  const mail = tileAt(page, "emails");
  const b = (await mail.boundingBox())!;
  const p = { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) };
  await page.mouse.click(p.x, p.y);
  const menu = page.getByRole("menu", { name: "More for Webmail · anna@webmail.test" });
  const r = await restsAt(page, menu);
  assert.ok(Math.abs(r.x - p.x) <= 3 && Math.abs(r.y - p.y) <= 3, `at the pointer: ${JSON.stringify([r, p])}`);
  assert.deepEqual(await itemsOf(menu), ["Ask your assistant", "Refresh now", "Open its task", "Where does this come from?", "Customise", "Size · Square", "Take from this canvas"], "no Arrange");
  await page.keyboard.press("Escape");
  await until(async () => (await menu.count()) === 0);
  const step = await pitch(page);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(p.x, p.y + 5 * step.y, { steps: 10 });
  await page.mouse.up();
  await until(() => placement(mailAt)!.places.wide.y === 5);
  await page.waitForTimeout(400);
  assert.equal(await page.getByRole("menu").count(), 0, "a drag opens no menu");
  await mail.focus();
  await page.keyboard.press("Enter");
  await menu.waitFor();
  await page.keyboard.press("Escape");
  await until(async () => (await menu.count()) === 0);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("data-placement")), String(mailAt), "the focus back on the widget");
  await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
  await page.reload();
  await onCanvas(page);
  if ((await page.locator("#bar-arrange").getAttribute("aria-pressed")) !== "true") await page.locator("#bar-arrange").click();
  assert.equal(await page.locator(".arr-bar .arr-hint").textContent(), "Klik op een widget voor het menu, sleep om te verplaatsen");
  assert.match(await page.locator("#arr-keys").textContent() ?? "", /Enter opent het menu\./);
  assert.deepEqual(problems, []);
});

test("while arranging on a touch screen: a tap on a widget opens its menu clear of the finger, the menu keeps the focus and Escape closes it; the bar's words above it take no tap", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const { mailAt } = twoOnMorning(d);
  const { page, problems } = await device(t, d, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await tileAt(page, "emails").waitFor();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await page.getByRole("menuitem", { name: "Arrange" }).click();
  await until(async () => (await page.locator(".yc-shell.arranging").count()) === 1);
  await settled(page);
  const hint = page.locator(".arr-bar .arr-hint");
  assert.equal(await hint.textContent(), "Tap a widget for its menu, drag to move");
  const under = await hint.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { events: getComputedStyle(el).pointerEvents, hint: at !== null && el.contains(at) };
  });
  assert.deepEqual(under, { events: "none", hint: false }, "the hint takes no tap");
  const mail = page.locator(`.tile[data-placement="${mailAt}"]`);
  const p = await middle(page, mail);
  await page.touchscreen.tap(p.x, p.y);
  const menu = page.getByRole("menu", { name: "More for Webmail · anna@webmail.test" });
  const r = await restsAt(page, menu);
  const clearX = r.x - p.x >= 13 || p.x - (r.x + r.width) >= 13;
  const clearY = r.y - p.y >= 13 || p.y - (r.y + r.height) >= 13;
  assert.ok(clearX || clearY, `14px clear of the finger: ${JSON.stringify([r, p])}`);
  assert.ok(Math.min(Math.abs(r.y - p.y), Math.abs(p.y - r.y - r.height), Math.abs(r.x - p.x), Math.abs(p.x - r.x - r.width)) <= 16, `and beside it: ${JSON.stringify([r, p])}`);
  await page.waitForTimeout(300);
  assert.equal(await focusedText(page), "Ask your assistant", "the menu keeps the focus after the finger lets go");
  await page.keyboard.press("Escape");
  await until(async () => (await menu.count()) === 0);
  assert.equal(await page.locator(".yc-shell.arranging").count(), 1, "still arranging");
  assert.deepEqual(problems, []);
});

test("at rest on a touch screen: a finger held on a widget's own button opens the widget's menu and presses nothing; a short tap still presses it", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  d.tasks.add(task("mailbox"));
  const id = d.canvases.canvas({ name: "Morning", greeting: false });
  const waits = { action: "act-1", run: 9, trigger: "schedule" as const };
  d.canvases.place(id, d.canvases.addTile({ task: "mailbox", label: "Mailbox", view: { type: "col", children: [{ type: "repeat", items: { $from: "r", path: "items" }, fill: true, item: { type: "text", role: "title", value: { $item: "title" } } }, { type: "ask", parts: ["Your reply waits"] }] } },
    { ...ok(), ...steps({ items: [{ title: "Keys for Thursday" }] }), approval: waits, problem: { kind: "waits for your approval", outcome: { kind: "waiting for you", actions: ["act-1"] } } }), { narrow: at(0, 0, 8, 8) });
  const { inbox } = inboxOn(d, id, { narrow: at(0, 8, 8, 6) });
  const { page, problems } = await device(t, d, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const approval = page.getByRole("dialog", { name: "Approve this?" });
  const review = tileAt(page, "Keys for Thursday").locator(".yc-ask").getByRole("button", { name: "Review" });
  await review.waitFor();
  await settled(page);
  const menu = await hold(page, review);
  assert.equal(await menu.getAttribute("aria-label"), "More for Mailbox");
  await page.waitForTimeout(300);
  assert.equal(await approval.count(), 0, "a held finger presses nothing");
  await page.keyboard.press("Escape");
  await until(async () => (await menu.count()) === 0);
  const reply = page.locator(`.tile[data-tile="${inbox}"]`).getByRole("button", { name: "Reply" }).first();
  const other = await hold(page, reply);
  assert.equal(await other.getAttribute("aria-label"), "More for Inbox");
  assert.equal(await page.evaluate(() => location.hash), "#/", "nothing opened");
  await page.keyboard.press("Escape");
  await until(async () => (await other.count()) === 0);
  const b = await middle(page, review);
  await page.touchscreen.tap(b.x, b.y);
  await approval.waitFor();
  assert.equal(await page.getByRole("menu").count(), 0, "a tap opens no menu");
  assert.deepEqual(problems, []);
});

test("a held finger whose touch is cancelled leaves nothing behind: the next tap on a menu item runs it", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  twoOnMorning(d);
  const { page, problems } = await device(t, d, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const mail = tileAt(page, "emails");
  await mail.waitFor();
  await settled(page);
  const p = await middle(page, mail);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p.x, y: p.y }] });
  const menu = page.getByRole("menu", { name: "More for Webmail · anna@webmail.test" });
  await menu.waitFor();
  await cdp.send("Input.dispatchTouchEvent", { type: "touchCancel", touchPoints: [] });
  await cdp.detach();
  await page.waitForTimeout(400);
  assert.equal(await menu.count(), 1, "the menu stays");
  const item = await middle(page, menu.getByRole("menuitem", { name: "Refresh now" }));
  await page.touchscreen.tap(item.x, item.y);
  await until(() => d.tasks.ran.includes("mail"));
  assert.deepEqual(problems, []);
});

test("a finger holds a widget's own button that is drawn anew meanwhile: its end is still heard, and the next tap on a menu item runs it", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  d.tasks.add(task("mailbox"));
  const id = d.canvases.canvas({ name: "Morning", greeting: false });
  const { inbox } = inboxOn(d, id, { narrow: at(0, 0, 8, 6) });
  const { page, problems } = await device(t, d, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const reply = page.locator(`.tile[data-tile="${inbox}"]`).getByRole("button", { name: "Reply" }).first();
  await reply.waitFor();
  await settled(page);
  const p = await middle(page, reply);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p.x, y: p.y }] });
  const menu = page.getByRole("menu", { name: "More for Inbox" });
  await menu.waitFor();
  await reply.evaluate((el) => el.remove());
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
  await page.waitForTimeout(400);
  assert.equal(await menu.count(), 1, "the menu stays");
  assert.equal(await page.evaluate(() => location.hash), "#/", "nothing opened");
  const item = await middle(page, menu.getByRole("menuitem", { name: "Arrange" }));
  await page.touchscreen.tap(item.x, item.y);
  await page.locator(".arr-bar").waitFor();
  assert.deepEqual(problems, []);
});

test("a widget's menu by keyboard: left and right go round inside Frosted, Clear and Card; down from them goes to Take from this canvas, up to Size; down from Size lands on the look it has", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const { mailAt } = twoOnMorning(d);
  d.canvases.handle("placement.style", { id: mailAt, look: "clear" });
  const { page, problems } = await device(t, d);
  const mail = tileAt(page, "emails");
  await until(async () => (await mail.getAttribute("class") ?? "").includes("look-clear"));
  await settled(page);
  const menu = await rightClick(page, mail);
  const looks = menu.getByRole("group", { name: "Look" }).getByRole("menuitemradio");
  assert.deepEqual(await looks.evaluateAll((els) => els.map((e) => e.getAttribute("aria-checked"))), ["false", "true", "false"]);
  await looks.nth(2).focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await focusedText(page), "Frosted", "right from the last goes round to the first");
  await page.keyboard.press("ArrowLeft");
  assert.equal(await focusedText(page), "Card", "left from the first goes round to the last");
  await page.keyboard.press("ArrowDown");
  assert.equal(await focusedText(page), "Take from this canvas");
  await page.keyboard.press("ArrowUp");
  assert.equal(await focusedText(page), "Clear", "up into the looks lands on the one it has");
  await looks.first().focus();
  await page.keyboard.press("ArrowUp");
  assert.match(await focusedText(page) ?? "", /^Size/);
  await page.keyboard.press("ArrowDown");
  assert.equal(await focusedText(page), "Clear", "down from Size lands on the look it has");
  await page.keyboard.press("ArrowDown");
  assert.equal(await focusedText(page), "Take from this canvas");
  assert.deepEqual(problems, []);
});

const moving = (page: Page) => page.evaluate(() => document.getAnimations().flatMap((a) => {
  if ("animationName" in a) return ["m-fade-in", "m-fade-out", "tile-pulse"].includes((a as CSSAnimation).animationName) ? [] : [(a as CSSAnimation).animationName];
  const p = (a as CSSTransition).transitionProperty;
  return ["opacity", "background-color", "color", "box-shadow", "border-color", "border-bottom-color", "outline-color"].includes(p) ? [] : [p];
}));

test("free sizes: its menu names its size and offers the five named ones, the one it has checked; one chosen is one write, kept inside the columns; any size between by the arc", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  d.tasks.add(task("mail"));
  const id = d.canvases.canvas({ name: "Morning" });
  const pid = d.canvases.place(id, fig(d, "mail", "emails", 3), { wide: at(12, 2, 4, 4) });
  const placement = () => d.canvases.placements().find((p) => p.id === pid)!;
  const { page, problems } = await device(t, d);
  await tileAt(page, "emails").click({ button: "right" });
  const size = page.getByRole("menuitem", { name: /^Size/ });
  assert.equal(await size.locator("small").textContent(), "Square", "its size at its end");
  await size.click();
  const sizes = page.getByRole("menu", { name: "Size" });
  assert.deepEqual(await sizes.getByRole("menuitemradio").allTextContents(), ["Small", "Wide", "Tall", "Square", "Large"]);
  assert.equal(await sizes.getByRole("menuitemradio", { name: "Square" }).getAttribute("aria-checked"), "true");
  await sizes.getByRole("menuitemradio", { name: "Large" }).click();
  await until(() => placement().places.wide.w === 6);
  assert.deepEqual(placement().places.wide, at(10, 2, 6, 6));
  assert.deepEqual(d.canvases.sent.filter((x) => x.command === "placement.place").map((x) => x.input), [{ id: pid, form: "wide", x: 10, y: 2, w: 6, h: 6 }], "one write");
  await until(async () => /is now large\./.test(await page.locator("#yc-status").textContent() ?? ""));
  d.canvases.handle("placement.place", { id: pid, form: "wide", x: 10, y: 2, w: 5, h: 3 });
  await until(async () => (await areaOf(page, "emails")) === wideArea(10, 2, 5, 3));
  await tileAt(page, "emails").click({ button: "right" });
  assert.equal(await size.locator("small").textContent(), "5 by 3 cells");
  await size.click();
  assert.equal(await page.getByRole("menu", { name: "Size" }).locator("[aria-checked=true]").count(), 0);
  const inWindow = (name: string | RegExp) => page.getByRole("menu", { name }).evaluate((m) => {
    const r = m.getBoundingClientRect();
    return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight ? "inside" : `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}×${Math.round(r.height)} in ${innerWidth}×${innerHeight}`;
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await until(async () => (await inWindow("Size")) === "inside");
  await page.getByRole("menu", { name: "Size" }).getByRole("menuitemradio").first().focus();
  await page.keyboard.press("Escape");
  await until(async () => (await page.getByRole("menu", { name: "Size" }).count()) === 0);
  await until(async () => (await page.locator(".cv-grid").evaluate((g) => getComputedStyle(g).gridTemplateColumns.split(" ").length)) === 8);
  await tileAt(page, "emails").evaluate((el) => el.scrollIntoView({ block: "start" }));
  await tileAt(page, "emails").click({ button: "right" });
  assert.equal(await inWindow(/^More for/), "inside");
  await shot(page, "b2a-size-menu-390");
  await size.press("Enter");
  await page.getByRole("menu", { name: "Size" }).getByRole("menuitemradio", { name: "Wide" }).press("Enter");
  await until(() => placement().places.narrow.w === 8 && placement().places.narrow.h === 4);
  assert.deepEqual(problems, []);
});

test("opening a widget: a tap or click on a widget with more opens #/open/<tile>, on an item that opens with a read #/open/<tile>/<item>; never a drag, a long press or a press on a button inside; its menu has Show all at the top", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  for (const n of ["mail", "news"]) d.tasks.add(task(n));
  const id = d.canvases.canvas({ name: "Morning", greeting: false });
  const inbox = d.canvases.addTile({ task: "mail", label: "Inbox", view: { type: "col", children: [
    { type: "repeat", items: { $from: "r", path: "items" }, divide: true, fill: true, item: { type: "row", tap: "open", children: [{ type: "text", role: "title", grow: true, value: { $item: "from" } }, { type: "button", text: "Reply" }] } }] },
    detail: { open: { read: { account: "acc-1", operation: "thread", input: { id: { $item: "id" } } }, view: { type: "text", value: { $open: "body" } } } } },
  { ...ok(), ...steps({ items: [{ id: "m1", from: "Jan de Vries" }, { id: "m2", from: "Studio Haven" }] }) });
  const mailAt = d.canvases.place(id, inbox, { wide: at(0, 0, 6, 6) });
  d.canvases.place(id, fig(d, "news", "stories", 4), { wide: at(8, 0, 4, 4) });
  const { page, problems } = await device(t, d);
  const tile = page.locator(`.tile[data-placement="${mailAt}"]`);
  await tile.getByText("Studio Haven").waitFor();
  assert.match(await tile.getAttribute("class") ?? "", /\bopens\b/);
  await tile.locator(".yc-lb").click();
  await until(async () => (await page.evaluate(() => location.hash)) === `#/open/${inbox}`);
  await page.evaluate(() => void (location.hash = "#/"));
  const key = await tile.locator(".yc-it[data-key]").nth(1).getAttribute("data-key");
  assert.ok(key && key.length > 4, "the item carries its key");
  await tile.getByText("Studio Haven").click();
  await until(async () => (await page.evaluate(() => location.hash)) === `#/open/${inbox}/${encodeURIComponent(key!)}`);
  await page.evaluate(() => void (location.hash = "#/"));
  await tile.getByRole("button", { name: "Reply" }).first().click();
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => location.hash), "#/");
  const box = (await tile.getByText("Jan de Vries").boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + 5);
  await page.mouse.down();
  await page.mouse.move(box.x + 160, box.y + 140, { steps: 8 });
  await page.mouse.up();
  await until(() => d.canvases.sent.some((x) => x.command === "placement.place"));
  await page.waitForTimeout(400);
  assert.equal(await page.evaluate(() => location.hash), "#/", "a drag opens nothing");
  const again = (await tile.getByText("Jan de Vries").boundingBox())!;
  await page.mouse.move(again.x + 10, again.y + 5);
  await page.mouse.down();
  await page.waitForTimeout(700);
  await page.mouse.up();
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => location.hash), "#/", "a long press opens nothing");
  await tileAt(page, "stories").locator(".yc-r-figure").click();
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => location.hash), "#/");
  await tile.getByText("Jan de Vries").click({ button: "right" });
  await page.getByRole("menu").waitFor();
  assert.equal(await page.evaluate(() => location.hash), "#/");
  assert.deepEqual((await page.getByRole("menu").getByRole("menuitem").allTextContents()).slice(0, 2), ["Ask your assistant", "Show all"]);
  await page.getByRole("menuitem", { name: "Show all" }).click();
  await until(async () => (await page.evaluate(() => location.hash)) === `#/open/${inbox}`);
  await page.evaluate(() => void (location.hash = "#/"));
  await page.locator("#bar-arrange").click();
  await tile.locator(".yc-lb").click();
  await page.waitForTimeout(300);
  assert.equal(await page.evaluate(() => location.hash), "#/");
  assert.deepEqual(problems, []);
});

test("what a widget lets you do: a check ticks on this device and stays ticked after a reload and the next run; a link names its host and opens https only; the strip's Review opens the approval card", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  d.tasks.add(task("list"));
  d.tasks.add(task("news"));
  const id = d.canvases.canvas({ name: "Morning", greeting: false });
  const list = d.canvases.addTile({ task: "list", label: "Groceries", view: { type: "repeat", items: { $from: "r", path: "items" }, gap: "sm", item: { type: "check", value: { $item: "what" }, done: { $item: "done" } } } },
    { ...ok(), ...steps({ items: [{ what: "Oat milk", done: true }, { what: "Coffee beans", done: false }] }) });
  const listAt = d.canvases.place(id, list, { wide: at(0, 0, 4, 4) });
  const news = d.canvases.addTile({ task: "news", label: "News", view: { type: "repeat", items: { $from: "r", path: "items" }, divide: true, item: { type: "text", role: "title", tap: { link: { $item: "url" } }, value: { $item: "title" } } } },
    { ...ok(), ...steps({ items: [{ title: "Night trains return", url: "https://news.example/artikel/1" }, { title: "Not a web page", url: "javascript:alert(1)" }, { title: "Plain http", url: "http://example.org/a" }] }) });
  d.canvases.place(id, news, { wide: at(4, 0, 6, 4) });
  const { page, problems } = await device(t, d);
  const groceries = page.locator(`.tile[data-placement="${listAt}"]`);
  const beans = groceries.getByRole("checkbox", { name: "Coffee beans" });
  await beans.waitFor();
  assert.equal(await beans.getAttribute("aria-checked"), "false");
  await beans.click();
  await until(async () => (await beans.getAttribute("aria-checked")) === "true");
  const oat = groceries.getByRole("checkbox", { name: "Oat milk" });
  await oat.focus();
  await page.keyboard.press(" ");
  await until(async () => (await oat.getAttribute("aria-checked")) === "false");
  assert.equal(await page.evaluate(() => location.hash), "#/", "a check opens nothing");
  await page.reload();
  await groceries.getByRole("checkbox", { name: "Coffee beans" }).waitFor();
  d.canvases.draw(list, steps({ items: [{ what: "Coffee beans", done: false }, { what: "Oat milk", done: true }, { what: "Tulips", done: false }] }));
  await groceries.getByRole("checkbox", { name: "Tulips" }).waitFor();
  assert.deepEqual(await groceries.getByRole("checkbox").evaluateAll((els) => els.map((e) => [e.textContent, e.getAttribute("aria-checked")])),
    [["Coffee beans", "true"], ["Oat milk", "false"], ["Tulips", "false"]]);
  assert.equal(d.canvases.sent.filter((x) => x.command !== "canvas.get" && x.command !== "canvas.list").length, 0, "nothing sent: a tick is this device's");
  await page.locator("#bar-arrange").click();
  assert.equal(await groceries.getByRole("checkbox", { name: "Tulips" }).getAttribute("tabindex"), "-1");
  await groceries.getByRole("checkbox", { name: "Tulips" }).dispatchEvent("click");
  await page.waitForTimeout(200);
  assert.equal(await groceries.getByRole("checkbox", { name: "Tulips" }).getAttribute("aria-checked"), "false");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await until(async () => (await groceries.getByRole("checkbox", { name: "Tulips" }).getAttribute("tabindex")) === "0");
  const links = page.locator("[data-tap=link]");
  assert.equal(await links.count(), 1, "javascript: and http: are no links");
  assert.equal(await links.first().getAttribute("title"), "Open news.example");
  await page.context().route("https://news.example/**", (r) => r.fulfill({ status: 200, contentType: "text/plain", body: "news" }));
  const popup = page.context().waitForEvent("page");
  await links.first().click();
  await page.getByRole("menuitem", { name: "Open news.example" }).click();
  const opened = await popup;
  await opened.waitForLoadState().catch(() => {});
  assert.equal(opened.url(), "https://news.example/artikel/1");
  await opened.close();
  await shot(page, "b2a-checks-links");
  assert.deepEqual(problems, []);
});

test("a link row: a row that is the link underlines none of its words and shows its hover, pressed and focus; a linked text alone is underlined", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  d.tasks.add(task("prs"));
  d.tasks.add(task("news"));
  const id = d.canvases.canvas({ name: "Morning", greeting: false });
  const prs = d.canvases.addTile({ task: "prs", label: "Reviews", view: { type: "repeat", items: { $from: "r", path: "items" }, divide: true, item: { type: "row", gap: "sm", tap: { link: { $item: "url" } }, children: [
    { type: "avatar", name: { $item: "who" }, size: "sm" },
    { type: "col", gap: "none", grow: true, children: [{ type: "text", role: "title", value: { $item: "title" }, lines: 1 }, { type: "text", role: "meta", value: { $item: "repo" }, lines: 1 }] }] } } },
    { ...ok(), ...steps({ items: [{ who: "Eva Lindqvist", title: "Fix the sign-in loop", repo: "yourcanvas/client", url: "https://code.example/pr/12" }, { who: "Jan Smit", title: "Faster lists", repo: "yourcanvas/protocol", url: "https://code.example/pr/13" }] }) });
  d.canvases.place(id, prs, { wide: at(0, 0, 6, 4) });
  const news = d.canvases.addTile({ task: "news", label: "News", view: { type: "repeat", items: { $from: "r", path: "items" }, divide: true, item: { type: "text", role: "title", tap: { link: { $item: "url" } }, value: { $item: "title" } } } },
    { ...ok(), ...steps({ items: [{ title: "Night trains return", url: "https://news.example/artikel/1" }] }) });
  d.canvases.place(id, news, { wide: at(6, 0, 6, 4) });
  for (const look of ["glass", "paper"] as const) {
    const { page, problems } = await device(t, d);
    await page.evaluate((surface) => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface, tint: "wall" })), look);
    await page.reload();
    const row = page.locator("[data-tap=link][data-b=row]").first();
    await row.waitFor();
    const underlined = () => page.locator("[data-tap=link][data-b=row] .yc-t").evaluateAll((els) => els.filter((e) => getComputedStyle(e).textDecorationLine !== "none" || getComputedStyle(e.closest("[data-tap=link]")!).textDecorationLine !== "none").map((e) => e.textContent));
    const text = page.locator("[data-tap=link][data-b=text]");
    await until(async () => (await text.evaluate((e) => getComputedStyle(e).textDecorationLine)) === "underline");
    assert.deepEqual(await underlined(), [], `${look}: no word of a link row is underlined`);
    const bg = () => row.evaluate((e) => getComputedStyle(e).backgroundColor);
    const rest = await bg();
    await row.hover();
    await until(async () => (await bg()) !== rest);
    const hovered = await bg();
    await page.mouse.down();
    await until(async () => (await bg()) !== hovered);
    await page.mouse.up();
    await page.keyboard.press("Escape");
    await row.focus();
    assert.equal(await row.evaluate((e) => getComputedStyle(e).outlineStyle), "solid", `${look}: its focus ring`);
    await row.hover();
    await shot(page, `c3-link-row-${look}`);
    assert.deepEqual(problems, []);
  }
});

test("with reduced motion the canvas fades only: arriving, another canvas, arranging, a widget moved here and on another device", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  d.tasks.add(task("mail"));
  const id = d.canvases.canvas({ name: "Morning" });
  d.canvases.canvas({ name: "Work" });
  const tile = fig(d, "mail", "emails", 3);
  const pid = d.canvases.place(id, tile);
  const { page, problems } = await device(t, d, { reducedMotion: "reduce" });
  await tileAt(page, "emails").waitFor();
  assert.deepEqual(await moving(page), []);
  await openCanvas(page, "Work");
  assert.deepEqual(await moving(page), []);
  await openCanvas(page, "Morning");
  await tileAt(page, "emails").waitFor();
  await page.getByRole("button", { name: "Arrange", exact: true }).click();
  assert.deepEqual(await moving(page), []);
  await tileAt(page, "emails").focus();
  await page.keyboard.press("ArrowDown");
  assert.deepEqual(await moving(page), []);
  await until(() => d.canvases.placements().find((p) => p.id === pid)!.places.wide.y === 1);
  assert.deepEqual(await page.evaluate(() => document.getAnimations().filter((a) => !("animationName" in a) && !("transitionProperty" in a)).length), 0, "no glide");
  d.canvases.handle("placement.place", { id: pid, form: "wide", x: 0, y: 6, w: 4, h: 4 });
  await page.waitForTimeout(100);
  assert.deepEqual(await moving(page), []);
  assert.deepEqual(problems, []);
});

function pictures(d: StandInFrontDoor, name: string, look: string, wall: { photo: string } | { colour: string }) {
  d.tasks.add(task("posts", ["acc-1"]));
  const photo = (file: string) => ({ type: "image/jpeg", bytes: readFileSync(new URL(`../../src/page/wall/${file}.jpg`, import.meta.url)) });
  const [tunnel, gone] = ["1", "3"].map((n) => n.repeat(64));
  d.engine.pictures.set(tunnel!, photo("city-blue-hour"));
  const c = d.canvases;
  const id = c.canvas({ name, wall: "photo" in wall ? { photo: wall.photo as never } : wall, ...("colour" in wall ? { text: "#1c1b18" } : {}), greeting: false });
  const tile = c.addTile({ task: "posts", label: "Reddit", sub: "r/Utrecht", view: { type: "repeat", items: { $from: "r", path: "items" }, divide: true, fill: true, item: { type: "row", gap: "sm", align: "start", children: [
    { type: "col", gap: "xs", grow: true, children: [{ type: "text", role: "title", lines: 2, value: { $item: "title" } }, { type: "text", role: "meta", parts: [{ $item: "score", as: "number" }, " points"] }] },
    { type: "image", picture: { $item: "thumb", as: "picture" }, fit: "square" }] } } }, { ...ok({ at: Date.now() - 6 * 60_000 }), ...steps({ items: [
    { thumb: tunnel, score: 212, title: "The bike tunnel under Centraal opens" },
    { thumb: null, score: 96, title: "Where to watch the fireworks tonight?" },
    { thumb: gone, score: 41, title: "Market on the Vredenburg moves" }] }) });
  c.place(id, tile, { wide: at(0, 0, 6, 6), narrow: at(0, 0, 8, 8) }, look);
  return { tunnel: tunnel!, gone: gone!, tile, photo };
}

test("a picture: drawn from its id through the engine, a quiet square where it has none or it is gone, never a site's address; in every look, on a photo and a colour, at 1440 and 390", { timeout: 120_000 }, async (t) => {
  for (const [look, wall, width] of [["standard", { photo: "denali" }, 1440], ["clear", { photo: "denali" }, 1440], ["paper", { colour: "#e9e4d8" }, 1440], ["standard", { colour: "#e9e4d8" }, 390]] as const) {
    const d = await door(t);
    const ids = pictures(d, "Pictures", look, wall);
    const { page, problems } = await device(t, d, width === 390 ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : {});
    const asked: string[] = [];
    page.on("request", (r) => asked.push(r.url()));
    await page.reload();
    await page.getByRole("heading", { level: 1, name: "Pictures" }).waitFor();
    const items = tileAt(page, "The bike tunnel").locator(".yc-it");
    await items.first().locator("img.yc-img").waitFor();
    assert.deepEqual(await items.evaluateAll((all) => all.filter((r) => !(r as HTMLElement).hidden).map((r) => {
      const pic = r.querySelector(".yc-img")!;
      const img = pic.tagName === "IMG" ? (pic as HTMLImageElement) : null;
      return [Math.round(pic.getBoundingClientRect().width), img ? img.complete && img.naturalWidth > 0 : null];
    })).then((r) => r.slice(0, 1)), [[52, true]], `${look} at ${width}`);
    const front = new URL(page.url()).origin;
    assert.deepEqual(asked.filter((u) => !u.startsWith(front) && !u.startsWith("blob:") && !u.startsWith("data:")), []);
    const engineSaw = d.engine.seen.map((x) => x.url);
    assert.ok(engineSaw.includes(`/pictures/${ids.tunnel}`) && engineSaw.includes(`/pictures/${ids.gone}`), "each by its id, at the engine");
    const beside = await items.first().evaluate((r) => r.querySelector(".yc-img")!.getBoundingClientRect().left >= r.querySelector(".yc-r-title")!.getBoundingClientRect().right);
    assert.ok(beside, `${look} at ${width}: the text beside the picture`);
    await settled(page);
    const m = await measure(page, ".cv-grid .tile .yc-w-bd", "[aria-hidden=true], .yc-sr-only");
    assert.deepEqual(m.failures, [], `${look} on ${"photo" in wall ? "a photo" : "a colour"}: ${m.text.ratio.toFixed(2)} ${m.text.what}`);
    await shot(page, `b2a-pictures-${look}-${"photo" in wall ? "photo" : "colour"}-${width}`);
    assert.deepEqual(await badly(page), []);
    assert.deepEqual(problems, []);
  }
});

test("a picture that failed is asked once more when the device is back online, and when its widget refreshed; until then a quiet square", { timeout: 60_000 }, async (t) => {
  const d = await door(t);
  const ids = pictures(d, "Pictures", "standard", { photo: "denali" });
  const kept = d.engine.pictures.get(ids.tunnel)!;
  d.engine.pictures.delete(ids.tunnel);
  const { page, problems } = await device(t, d);
  await page.getByRole("heading", { level: 1, name: "Pictures" }).waitFor();
  const first = tileAt(page, "The bike tunnel").locator(".yc-it").first();
  const drawn = () => first.evaluate((r) => {
    const img = r.querySelector<HTMLImageElement>("img.yc-img");
    return !!img && img.complete && img.naturalWidth > 0;
  });
  const asked = () => d.engine.seen.filter((x) => x.url === `/pictures/${ids.tunnel}`).length;
  await until(() => asked() === 1);
  await first.locator(".yc-img.yc-quiet").waitFor();
  d.engine.pictures.set(ids.tunnel, kept);
  await page.waitForTimeout(600);
  assert.equal(asked(), 1);
  assert.equal(await drawn(), false);
  await page.evaluate(() => dispatchEvent(new Event("online")));
  await until(drawn);
  assert.equal(asked(), 2);
  const items = (thumb: string) => steps({ items: [{ thumb, score: 212, title: "The bike tunnel under Centraal opens" }] });
  const askedGone = () => d.engine.seen.filter((x) => x.url === `/pictures/${ids.gone}`).length;
  const before = askedGone();
  d.canvases.draw(ids.tile, { run: 7, ...items(ids.gone) });
  await until(() => askedGone() === before + 1);
  await first.locator(".yc-img.yc-quiet").waitFor();
  await page.waitForTimeout(300);
  d.engine.pictures.set(ids.gone, ids.photo("misty-forest"));
  d.canvases.draw(ids.tile, { run: 8, ...items(ids.gone) });
  await until(drawn);
  assert.equal(askedGone(), before + 2);
  assert.deepEqual(problems, []);
});

test("a picture whose ask fails after the device came back online meanwhile is asked once more", { timeout: 60_000 }, async (t) => {
  const d = await door(t);
  const ids = pictures(d, "Pictures", "standard", { photo: "denali" });
  const kept = d.engine.pictures.get(ids.tunnel)!;
  d.engine.pictures.delete(ids.tunnel);
  const { page, problems } = await device(t, d);
  let held: (() => void) | undefined;
  const online = new Promise<void>((resolve) => (held = resolve));
  let first = true;
  await page.route(`**/pictures/${ids.tunnel}`, async (route) => {
    if (!first) return route.continue();
    first = false;
    await online;
    const answer = await route.fetch();
    d.engine.pictures.set(ids.tunnel, kept);
    await route.fulfill({ response: answer });
  });
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Pictures" }).waitFor();
  await until(() => !first);
  await page.evaluate(() => dispatchEvent(new Event("online")));
  held!();
  const firstItem = tileAt(page, "The bike tunnel").locator(".yc-it").first();
  await until(() => firstItem.evaluate((r) => {
    const img = r.querySelector<HTMLImageElement>("img.yc-img");
    return !!img && img.complete && img.naturalWidth > 0;
  }));
  assert.deepEqual(problems, []);
});

test("acting from your own widget: a button runs its task and opens the approval of that run's action, never of a scheduled one; the strip names what waits first and its Review opens it; AA in every look", { timeout: 120_000 }, async (t) => {
  const d = await door(t);
  for (const name of ["reply", "mailbox"]) d.tasks.add(task(name));
  const c = d.canvases;
  const id = c.canvas({ name: "Morning", wall: { photo: "denali" }, greeting: false });
  const words: Block = { type: "col", children: [{ type: "text", role: "head", lines: 2, value: { $from: "r", path: "subject" } }, { type: "text", role: "meta", value: { $from: "r", path: "from" } }, { type: "button", text: "Reply" }] };
  const tapper = c.addTile({ task: "reply", view: { type: "text", role: "head", key: "text", parts: ["Post the hours"], tap: "run" } as Block });
  c.place(id, tapper, "square");
  const button = c.addTile({ task: "reply", view: words }, { ...ok({ at: Date.now() - 3 * 60_000 }), ...steps({ subject: "Re: the keys, from Jan", from: "jan@verhuurutrecht.nl" }) });
  c.place(id, button, "square");
  const waits = { action: "act-1", run: 9, trigger: "schedule" as const };
  c.place(id, c.addTile({ task: "mailbox", view: { type: "col", children: [{ type: "repeat", items: { $from: "r", path: "items" }, fill: true, item: { type: "text", role: "title", value: { $item: "title" } } }, { type: "ask", parts: ["Your reply waits"] }] } },
    { ...ok(), ...steps({ items: [{ title: "Keys for Thursday" }] }), approval: waits, problem: { kind: "waits for your approval", outcome: { kind: "waiting for you", actions: ["act-1"] } } }), "square");
  c.place(id, c.addTile({ task: "reply", view: { type: "col", children: [{ type: "text", role: "head", parts: ["Send this week's hours"] }, { type: "button", text: "Send hours" }] } }), "wide");
  const { page, problems } = await device(t, d);
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  const approval = page.getByRole("dialog", { name: "Approve this?" });

  const strip = tileAt(page, "Keys for Thursday").locator(".yc-ask");
  await strip.locator(".yc-ask-t").getByText(/^Send an email · anna@webmail\.test\s+Your reply waits$/).waitFor();
  assert.equal(await tileAt(page, "Keys for Thursday").locator(".tile-trouble").count(), 0, "the strip, not the layer");
  await strip.getByRole("button", { name: "Review" }).click();
  await approval.waitFor();
  await page.keyboard.press("Escape");
  await approval.waitFor({ state: "detached" });
  await strip.locator(".yc-ask-t").click();
  await approval.waitFor();
  await page.keyboard.press("Escape");
  await approval.waitFor({ state: "detached" });
  await shot(page, "b2a-acting-photo");

  const act = tileAt(page, "Re: the keys").locator(".yc-btn");
  await act.getByText("Reply", { exact: true }).waitFor();
  c.draw(button, { approval: { ...waits, run: 7 }, running: true });
  await act.getByText("Review", { exact: true }).waitFor();
  await page.waitForTimeout(600);
  assert.equal(await approval.count(), 0, "a scheduled run's approval does not open by itself");
  c.draw(button, { approval: null, running: false });
  await act.getByText("Reply", { exact: true }).waitFor();

  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  d.answers.before = async (command) => { if (command === "task.run") await held; };
  await act.click();
  c.draw(button, { approval: { ...waits, run: 11 }, running: true });
  await page.waitForTimeout(600);
  assert.equal(await approval.count(), 0, "a scheduled run's, while the press waits");
  c.draw(button, { approval: { ...waits, run: 12, trigger: "person" }, running: true });
  await page.waitForTimeout(600);
  assert.equal(await approval.count(), 0, "another device's press, before task.run named this one's run");
  release();
  await until(() => d.tasks.ran.includes("reply"));
  d.answers.before = undefined;
  const [mine] = (d.tasks.handle("run.list", { task: "reply" })![1] as { runs: { id: number }[] }).runs;
  await page.waitForTimeout(600);
  assert.equal(await approval.count(), 0, "still not another device's run once this one is named");
  c.draw(button, { approval: { ...waits, run: mine!.id, trigger: "person" }, running: true });
  await approval.waitFor();
  await page.keyboard.press("Escape");
  await approval.waitFor({ state: "detached" });
  c.draw(button, { running: true, at: Date.now() });
  await page.waitForTimeout(600);
  assert.equal(await approval.count(), 0, "once");
  c.draw(button, { approval: null, running: false });

  const fresh = tileAt(page, "Send this week");
  assert.equal(await fresh.locator(".tile-trouble").count(), 0);
  await fresh.locator(".yc-btn").click();
  await until(() => d.tasks.ran.filter((n) => n === "reply").length === 2);
  const newest = () => (d.tasks.handle("run.list", { task: "reply" })![1] as { runs: { id: number }[] }).runs[0]!.id;
  const tap = tileAt(page, "Post the hours").locator("[data-tap=run]");
  for (const n of [3, 4]) {
    c.draw(tapper, { last: { run: newest(), at: Date.now(), outcome: { kind: "done" }, ok: true } });
    await page.waitForTimeout(600);
    await tap.click();
    await until(() => d.tasks.ran.filter((x) => x === "reply").length === n);
  }
  c.draw(tapper, { last: { run: newest(), at: Date.now(), outcome: { kind: "done" }, ok: true } });
  await page.waitForTimeout(600);
  await act.click();
  await until(() => d.tasks.ran.filter((x) => x === "reply").length === 5);
  const ended = { last: { run: newest(), at: Date.now(), outcome: { kind: "waiting for you" as const, actions: ["act-1"] }, ok: true }, approval: { ...waits, run: newest(), trigger: "person" as const } };
  c.draw(tapper, ended);
  c.draw(button, { ...ended, running: false });
  await approval.waitFor();
  await page.keyboard.press("Escape");
  await approval.waitFor({ state: "detached" });
  for (const tile of [tapper, button]) c.draw(tile, { approval: null });

  const aa = async (what: string) => {
    await page.waitForTimeout(400);
    const m = await measure(page, ".cv-grid .tile .yc-w", "[aria-hidden=true], .yc-sr-only");
    assert.deepEqual(m.failures, [], `${what}: ${m.text.ratio.toFixed(2)} ${m.text.what}`);
  };
  await aa("on the photo");
  for (const p of c.placements()) c.handle("placement.style", { id: p.id, look: "paper" });
  await page.waitForFunction(() => document.querySelectorAll(".cv-tiles .tile.look-paper").length === 4);
  await aa("on paper");
  for (const p of c.placements()) c.handle("placement.style", { id: p.id, look: "standard" });
  c.handle("canvas.style", { id, wall: { colour: "#e9e4d8" }, text: "#1c1b18" });
  await page.waitForFunction(() => document.querySelector(".cv-tiles.ink") !== null);
  await aa("on a light colour");
  await shot(page, "b2a-acting-light");
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(400);
  assert.deepEqual(await badly(page), []);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  assert.deepEqual(await badly(page), []);
  assert.deepEqual(problems, []);
});

test("the engines out of reach (UX-11): the canvas says so once, with Try again; no new canvas meanwhile; Try again brings the canvas back", { timeout: 60_000 }, async (t) => {
  const d = await door(t);
  d.canvases.canvas({ name: "Morning", wall: { photo: "denali" } });
  const { page, problems } = await device(t, d, { first: { name: "Morning", city: "", personal: true, business: false, wall: { photo: "denali" }, empty: false } });
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  await page.evaluate(() => (localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-widget-menu-told", "seen")));
  const approvals = page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: /^Approvals/ });
  await until(async () => (await approvals.locator(".menu-count").textContent().catch(() => null)) === "1");
  d.flags.unreachable = true;
  const down = JSON.stringify({ code: "engine unreachable", engine: "connection engine" });
  await page.route(/\/(actions|accounts|packages|operations)(\?|$)/, (r) => (d.flags.unreachable ? r.fulfill({ status: 503, contentType: "application/json", body: down }) : r.fallback()));
  await page.reload();
  const said = "Your connections can't be reached right now. Try again in a moment.";
  const none = page.locator(".cv-none");
  await none.getByText(said, { exact: true }).waitFor();
  await page.waitForTimeout(1500);
  assert.equal(await page.getByText(said, { exact: true }).count(), 1, "said once, not again on the home server's line");
  assert.equal(await page.getByRole("button", { name: "New canvas" }).count(), 0, "no new canvas while the canvases cannot be read");
  assert.equal(await approvals.locator(".menu-count").count(), 0, "no count of what was read before");
  d.flags.unreachable = false;
  await none.getByRole("button", { name: "Try again" }).click();
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  await page.getByRole("button", { name: "New canvas" }).first().waitFor();
  await until(async () => (await approvals.locator(".menu-count").textContent().catch(() => null)) === "1");
  assert.deepEqual(problems, []);
});

test("red words on glass keep AA on the brightest wall and the darkest, at 1440 and 390, and on paper", { timeout: 240_000 }, async (t) => {
  const d = await door(t);
  const c = d.canvases;
  const items = [{ title: "Label creation is slow", state: "open" }, { title: "Dashboard maintenance", state: "planned" }, { title: "API errors for some carriers", state: "solved" }];
  const tone = { bad: { field: "state", equals: "open" }, off: { field: "state", equals: "planned" }, good: { field: "state", equals: "solved" } };
  const open = { type: "text", role: "title", lines: 2, tone: "bad", parts: ["Open: ", { $from: "feed", path: "items", first: "title" }] };
  const status = { type: "col", gap: "sm", children: [open, { type: "repeat", items: { $from: "feed", path: "items" }, fill: true, divide: true, item: { type: "row", gap: "sm", align: "start", children: [
    { type: "dot", tone }, { type: "text", role: "body", lines: 2, grow: true, value: { $item: "title" } }, { type: "text", role: "meta", tone, value: { $item: "state" } }] } }] };
  const incidents = { type: "col", gap: "sm", children: [open, { type: "table", items: { $from: "feed", path: "items" }, divide: true, columns: [
    { header: "Incident", value: { $item: "title" } }, { header: "State", value: { $item: "state" }, tone }] }] };
  for (const photo of ["lake-mcdonald", "denali"]) {
    const id = c.canvas({ name: photo, wall: { photo }, greeting: false });
    for (const [label, view, size] of [["Status", status, "tall"], ["Incidents", incidents, "wide"]] as const) {
      c.place(id, c.addTile({ task: null, label, sub: "status.example.com", view: view as unknown as Block }, { ...ok({ source: [] }), json: { steps: { feed: { items } } } }), size);
    }
  }
  for (const [surface, width, height] of [["glass", 1440, 900], ["paper", 1440, 900], ["glass", 390, 844], ["paper", 390, 844]] as const) {
    const phone = width < 600;
    const { page, problems } = await device(t, d, { viewport: { width, height }, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
    await page.evaluate((surface) => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface, tint: "wall" })), surface);
    await page.reload();
    for (const photo of ["lake-mcdonald", "denali"]) {
      await openCanvas(page, photo);
      await page.getByRole("heading", { level: 1, name: photo }).waitFor();
      await page.locator(".cv-grid .yc-tn-bad").first().waitFor();
      await settled(page);
      const where = `${surface} on ${photo} at ${width}`;
      assert.ok(await page.locator(".cv-grid .yc-t.yc-tn-bad").count() >= 3, `${where}: the red words are drawn`);
      const m = await measure(page, ".cv-grid .tile .yc-tn-bad", "[aria-hidden=true], .yc-sr-only");
      assert.deepEqual(m.failures, [], `${where}: ${m.text.ratio.toFixed(2)} ${m.text.what}`);
      await shot(page, `p-red-${surface}-${photo}-${width}`);
    }
    assert.deepEqual(await badly(page), []);
    assert.deepEqual(problems, []);
  }
});

test("a widget taken out of the gallery says so on its tile, in the gallery's own words, and keeps running; Remove takes it off this canvas as the tile's own remove does", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const reason = "The feed reader it used is being rebuilt. It comes back soon.";
  d.gallery.answer = { ...d.gallery.answer, index: galleryIndexOf(undefined, undefined, [{ widget: "news", reason }]) };
  const id = d.canvases.canvas({ name: "Morning", greeting: false });
  d.tasks.add(task("mail"));
  d.tasks.add(task("headlines"));
  const ok = { at: Date.now() - 60_000, run: 3, problem: null, running: false, source: mail };
  const news = d.canvases.addTile({ task: "headlines", label: "News", view: { type: "text", role: "title", key: "text", parts: ["Night trains to Vienna"] } }, ok, { origin: { from: "gallery", widget: "news", version: 2 } });
  const inbox = d.canvases.addTile({ task: "mail", label: "Inbox", view: { type: "text", role: "title", key: "text", parts: ["3 unread"] } }, ok, { origin: { from: "gallery", widget: "inbox", version: 2 } });
  d.canvases.place(id, news, { wide: at(0, 0, 4, 4) });
  d.canvases.place(id, inbox, { wide: at(4, 0, 4, 4) });
  for (const [lang, width, height] of [["en", 1280, 800], ["en", 1440, 900], ["nl", 390, 844]] as const) {
    const phone = width < 600;
    const { page, problems } = await device(t, d, { viewport: { width, height }, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
    await page.evaluate((l) => (localStorage.setItem("yourcanvas-language", l), localStorage.setItem("yourcanvas-tour", "seen")), lang);
    await page.reload();
    await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
    const layer = page.locator(`.tile[data-tile="${news}"] .tile-trouble.t-withdrawn`);
    await layer.getByText(lang === "en" ? "Taken out of the gallery" : "Uit de galerij gehaald", { exact: true }).waitFor();
    assert.equal(await layer.locator("p").innerText(), reason, "the gallery's reason as it gave it");
    assert.equal(await layer.locator("p").getAttribute("lang"), lang === "en" ? null : "en", "marked as English where the app is not");
    assert.equal(await page.locator(`.tile[data-tile="${inbox}"] .tile-trouble`).count(), 0, "a widget still in the gallery says nothing");
    assert.equal(d.tasks.tasks.get("headlines")!.on, true, "it keeps running: a notice, not a switch");
    await settled(page);
    await shot(page, `wp-withdrawn-${lang}-${width}`);
    if (lang === "nl") {
      await layer.getByRole("button", { name: "Weghalen" }).click();
      await page.locator(`.tile[data-tile="${news}"]`).waitFor({ state: "detached" });
      await page.getByRole("status").filter({ hasText: "staat niet meer op dit canvas." }).waitFor();
      assert.deepEqual(d.canvases.placements().map((p) => p.tile), [inbox], "taken off this canvas; the tile stays in the library");
      assert.ok(d.canvases.tiles().some((x) => x.id === news));
    }
    assert.deepEqual(problems, []);
  }
});

test("taken out of the gallery at the smallest size: Remove whole and in reach, the title and the gallery's whole reason above it, scrolled when they must, at 1101 with the menu on the left, 1280, 1440 and 390", { timeout: 120_000 }, async (t) => {
  const d = await door(t);
  const reason = "The feed reader this widget used changed how it lets apps read headlines, and it no longer allows reading on behalf of a person without their own key. "
    + "We are rebuilding the widget on a source that allows it. Until then it keeps showing what it read last and keeps refreshing where it can. "
    + "You can remove it now and add the new one from Discover once it is back, or keep it on your canvas for as long as it is useful to you.";
  assert.ok(reason.length > 300 && reason.length <= 500);
  d.gallery.answer = { ...d.gallery.answer, index: galleryIndexOf(undefined, undefined, [{ widget: "news", reason }]) };
  const id = d.canvases.canvas({ name: "Morning", greeting: false });
  d.tasks.add(task("headlines"));
  const ok = { at: Date.now() - 60_000, run: 3, problem: null, running: false, source: mail };
  const news = d.canvases.addTile({ task: "headlines", label: "News", view: { type: "text", role: "title", key: "text", parts: ["Night trains to Vienna"] } }, ok, { origin: { from: "gallery", widget: "news", version: 2 } });
  const least = (f: "wide" | "medium" | "narrow") => at(0, 0, BOUNDS(f).least, BOUNDS(f).least);
  d.canvases.place(id, news, { wide: least("wide"), medium: least("medium"), narrow: least("narrow") });
  for (const [lang, width, height, menu] of [["en", 1101, 800, "left"], ["en", 1280, 800, "top"], ["en", 1440, 900, "top"], ["nl", 390, 844, "top"]] as const) {
    const phone = width < 600;
    const { page, problems } = await device(t, d, { viewport: { width, height }, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
    await page.evaluate(([l, m]) => (localStorage.setItem("yourcanvas-language", l), localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-menu", m)), [lang, menu] as const);
    await page.reload();
    await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
    const layer = page.locator(`.tile[data-tile="${news}"] .tile-trouble.t-withdrawn`);
    await layer.locator("p").waitFor();
    await settled(page);
    const seen = await layer.evaluate((el) => {
      const tile = el.closest(".tile")!.getBoundingClientRect();
      const b = el.querySelector("b")!, p = el.querySelector("p")!, tw = el.querySelector<HTMLElement>(".tw")!, tb = el.querySelector<HTMLElement>(".tb")!;
      const r = tb.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        tile: [Math.round(tile.width), Math.round(tile.height)],
        title: b.getBoundingClientRect().width > 20 && getComputedStyle(b).display !== "none" && b.scrollHeight <= b.clientHeight + 1,
        whole: getComputedStyle(p).display !== "none" && p.scrollHeight <= p.clientHeight + 1 && (tw.scrollHeight <= tw.clientHeight + 1 || getComputedStyle(tw).overflowY === "auto") && p.textContent!.length,
        label: tb.innerText.trim(), inReach: !!hit && tb.contains(hit), inside: r.bottom <= tile.bottom + 0.5 && r.top >= tile.top && r.left >= tile.left + 4 && r.right <= tile.right - 4 && r.height >= 36 && tb.scrollWidth <= tb.clientWidth + 1,
      };
    });
    assert.deepEqual({ ...seen, tile: undefined }, { tile: undefined, title: true, whole: reason.length, label: lang === "en" ? "Remove" : "Weghalen", inReach: true, inside: true }, `${lang} ${width} ${menu}: ${seen.tile.join("×")}`);
    await shot(page, `wp-withdrawn-small-${lang}-${width}`);
    assert.equal(await layer.locator("p").evaluate((p) => {
      const tw = p.closest<HTMLElement>(".tw")!;
      tw.scrollTo({ top: tw.scrollHeight });
      const range = document.createRange();
      range.selectNodeContents(p);
      const last = [...range.getClientRects()].at(-1)!, box = tw.getBoundingClientRect();
      return last.bottom <= box.bottom + 1 && last.top >= box.top - 1;
    }), true, "its last line reached by scrolling within it");
    if (lang === "nl") {
      await layer.getByRole("button", { name: "Weghalen" }).click();
      await page.locator(`.tile[data-tile="${news}"]`).waitFor({ state: "detached" });
    }
    assert.deepEqual(problems, []);
  }
});
