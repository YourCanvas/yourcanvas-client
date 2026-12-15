import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Locator, type Page } from "playwright-core";
import type { Task } from "../../src/lib/types.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { shot } from "../support/shots.ts";
import { pairFromLink } from "../support/intro.ts";
import { hold, rightClick } from "../support/widget-menu.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";
import { inboxResult, inboxTile } from "../../src/page/demo/opened.ts";
import { slotsIn } from "../../src/page/canvas/slots.ts";
import { withIdeas } from "../support/ideas.ts";
import { Refusal } from "../stand-ins/connection-engine.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function device(t: TestContext, d: StandInFrontDoor, o: BrowserContextOptions & { lang?: "en" | "nl"; surface?: "glass" | "paper" } = {}) {
  const { lang = "en", surface = "glass", ...options } = o;
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", ...options });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, d.pairingLink());
  await page.evaluate(([lang, surface]) => {
    localStorage.setItem("yourcanvas-language", lang);
    localStorage.setItem("yourcanvas-look", JSON.stringify({ surface, tint: "wall" }));
    (localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-widget-menu-told", "seen"));
  }, [lang, surface]);
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  return { page, problems };
}

const mail = [{ account: "acc-1", source: "webmail", name: "anna@webmail.test" }];
const task: Task = { name: "mail", kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox" }] }, accounts: ["acc-1"], when: { rrule: "FREQ=MINUTELY;INTERVAL=15", timeZone: "Europe/Amsterdam" }, on: true };

function morning(d: StandInFrontDoor, at: Record<string, { x: number; y: number; w: number; h: number }> = { wide: { x: 0, y: 0, w: 4, h: 6 } }) {
  d.tasks.add(task);
  const id = d.canvases.canvas({ name: "Morning", greeting: false });
  const tile = d.canvases.addTile(inboxTile("mail", "acc-1"), { at: Date.now() - 6 * 60_000, run: 4, problem: null, running: false, source: mail, json: inboxResult() });
  const placement = d.canvases.place(id, tile, at);
  return { tile, placement };
}

async function still(...parts: Locator[]): Promise<void> {
  let last = "", same = 0;
  await until(async () => {
    const now = JSON.stringify(await Promise.all(parts.map((p) => p.boundingBox())));
    same = now === last ? same + 1 : 0;
    last = now;
    return same >= 2;
  });
}

const customise = async (page: Page, tile: number, word = "Customise") => {
  await (await rightClick(page, page.locator(`.tile[data-tile="${tile}"]`))).getByRole("menuitem", { name: word }).click();
  return page.getByRole("dialog", { name: word });
};

test("Customise: each change drawn at once and nothing sent; Cancel and Escape restore; Save keeps size, look, parts, header and reads; the assistant asked in a conversation naming the widget", { timeout: 120_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  const { tile, placement } = morning(d);
  d.assistants.setDefault("claude code");
  const { page, problems } = await device(t, d);
  const w = page.locator(`.tile[data-tile="${tile}"]`);
  await w.locator(".yc-av").first().waitFor();
  const area = () => w.evaluate((el) => (el as HTMLElement).style.gridArea);
  const before = await area();
  const sent = () => d.canvases.sent.filter((x) => /^(placement\.|tile\.edit)/.test(x.command)).length;
  const sentBefore = sent();

  let panel = await customise(page, tile);
  assert.deepEqual(await panel.getByRole("switch").evaluateAll((s) => s.map((x) => document.getElementById(x.getAttribute("aria-labelledby")!)?.textContent)), slotsIn(inboxTile("mail", "acc-1").view, inboxTile("mail", "acc-1").detail?.view));
  await panel.getByRole("switch", { name: "Faces" }).click();
  await until(async () => (await w.locator(".yc-av").count()) === 0);
  await panel.getByRole("button", { name: "Wide", exact: true }).click();
  await until(async () => (await area()) !== before);
  await panel.getByRole("button", { name: "Card" }).click();
  await until(async () => /\blook-paper\b/.test((await w.getAttribute("class")) ?? ""));
  await panel.getByRole("textbox", { name: "Header" }).fill("Mail");
  await w.locator(".yc-lb").getByText("Mail", { exact: true }).waitFor();
  assert.equal(sent(), sentBefore, "nothing is sent before Save");
  await shot(page, "b2b-customise-en-1440");
  await panel.getByRole("button", { name: "Cancel" }).click();
  await until(async () => (await w.locator(".yc-av").count()) > 0);
  assert.equal(await area(), before);
  await w.locator(".yc-lb").getByText("Inbox", { exact: true }).waitFor();
  assert.doesNotMatch((await w.getAttribute("class")) ?? "", /\blook-paper\b/);
  await until(async () => page.evaluate(() => document.activeElement?.classList.contains("tile-more") ?? false));
  assert.equal(await page.evaluate(() => document.activeElement!.matches(":focus-visible")), false, "no ••• shown after a mouse's Cancel");
  await w.locator(".tile-more").focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menu").getByRole("menuitem", { name: "Customise" }).waitFor();
  await page.keyboard.press("Escape");
  await until(async () => page.evaluate(() => document.activeElement?.matches(".tile-more:focus-visible") ?? false));
  panel = await customise(page, tile);
  await panel.getByRole("button", { name: "Tall", exact: true }).click();
  await page.keyboard.press("Escape");
  await until(async () => (await panel.count()) === 0);
  assert.equal(await area(), before);
  assert.equal(sent(), sentBefore);

  panel = await customise(page, tile);
  await panel.getByRole("switch", { name: "Faces" }).click();
  await panel.getByRole("button", { name: "Large", exact: true }).click();
  await panel.getByRole("button", { name: "Card" }).click();
  await panel.getByRole("textbox", { name: "Header" }).fill("Mail");
  await panel.getByRole("button", { name: "Every hour" }).click();
  await panel.getByRole("button", { name: "Save" }).click();
  await until(async () => (await panel.count()) === 0);
  await page.getByRole("status").getByText("Mail is saved.").waitFor();
  const place = d.canvases.sent.findLast((x) => x.command === "placement.place")!;
  assert.deepEqual([place.input.id, place.input.form, place.input.w, place.input.h], [placement, "wide", 6, 6]);
  assert.deepEqual(d.canvases.sent.findLast((x) => x.command === "placement.style")!.input, { id: placement, look: "paper" });
  const edited = d.canvases.sent.findLast((x) => x.command === "tile.edit")!.input;
  assert.equal(edited.tile.label, "Mail");
  assert.deepEqual(edited.tile.hidden, ["Faces"]);
  assert.deepEqual(edited.tile.view, inboxTile("mail", "acc-1").view, "the tree keeps Faces");
  assert.deepEqual(edited.tile.detail, inboxTile("mail", "acc-1").detail, "the detail too, and what opens an item");
  assert.deepEqual(d.tasks.tasks.get("mail")!.when, { rrule: "FREQ=HOURLY;INTERVAL=1", timeZone: "Europe/Amsterdam" });
  await w.locator(".yc-lb").getByText("Mail", { exact: true }).waitFor();
  assert.equal(await w.locator(".yc-av").count(), 0);
  panel = await customise(page, tile);
  const faces = panel.getByRole("switch", { name: "Faces" });
  await until(async () => (await faces.getAttribute("aria-checked")) === "false");
  await panel.getByRole("button", { name: "Every hour" }).and(page.locator("[aria-pressed=true]")).waitFor();
  await faces.click();
  await until(async () => (await w.locator(".yc-av").count()) > 0);
  await panel.getByRole("button", { name: "Save" }).click();
  await until(async () => (await panel.count()) === 0);
  assert.equal(Object.hasOwn(d.canvases.sent.findLast((x) => x.command === "tile.edit")!.input.tile, "hidden"), false);
  await until(async () => (await w.locator(".yc-av").count()) > 0);
  panel = await customise(page, tile);
  await until(async () => (await panel.getByRole("switch", { name: "Faces" }).getAttribute("aria-checked")) === "true");

  await panel.getByRole("textbox", { name: "Ask your assistant for anything else" }).fill("only clients from Nordhaven");
  await panel.getByRole("button", { name: "Ask" }).click();
  await until(async () => /^#\/chat\/\d+$/.test(await page.evaluate(() => location.hash)));
  const said = JSON.stringify(d.conversations.handle("conversation.get", { id: Number((await page.evaluate(() => location.hash)).split("/")[2]) }));
  assert.match(said, new RegExp(`About my widget “Mail” \\(widget ${tile} on “Morning”\\)\\\\nOnly clients from Nordhaven`));
  assert.deepEqual(problems, []);
});

test("Customise on a phone: a sheet from below, the widget in sight above it; in Dutch on paper", { timeout: 90_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  const { tile } = morning(d);
  d.tasks.tasks.get("mail")!.when = { rrule: "FREQ=DAILY;BYHOUR=10;BYMINUTE=0", timeZone: "Europe/Amsterdam" };
  const { page, problems } = await device(t, d, { lang: "nl", surface: "paper", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await (await hold(page, page.locator(`.tile[data-tile="${tile}"]`))).getByRole("menuitem", { name: "Aanpassen" }).click();
  const panel = page.getByRole("dialog", { name: "Aanpassen" });
  await panel.waitFor();
  await still(panel, page.locator(`.tile[data-tile="${tile}"]`));
  const [box, widget] = [await panel.boundingBox(), await page.locator(`.tile[data-tile="${tile}"]`).boundingBox()];
  assert.equal(Math.round(box!.y + box!.height), 844, "a sheet from below");
  assert.ok(widget!.y >= 0 && widget!.y + 80 < box!.y, "the widget in sight above it");
  await panel.getByRole("button", { name: "Elke dag om 10:00", exact: true }).and(page.locator("[aria-pressed=true]")).waitFor();
  await panel.getByRole("switch", { name: "Start of the text" }).click();
  await shot(page, "b2b-customise-nl-390");
  const outside = await panel.evaluate((p) => [...p.querySelectorAll<HTMLElement>("*")].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 1 || r.left < -1); }).length);
  assert.equal(outside, 0);
  assert.deepEqual(problems, []);
});

test("Customise on a phone, a widget low on the canvas: scrolled into sight above the sheet", { timeout: 90_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  const { tile } = morning(d, { wide: { x: 0, y: 0, w: 4, h: 4 }, narrow: { x: 0, y: 16, w: 8, h: 4 } });
  const { page, problems } = await device(t, d, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const w = page.locator(`.tile[data-tile="${tile}"]`);
  await (await hold(page, w)).getByRole("menuitem", { name: "Customise" }).click();
  const panel = page.getByRole("dialog", { name: "Customise" });
  await panel.waitFor();
  await still(panel, w);
  const [box, widget] = [await panel.boundingBox(), await w.boundingBox()];
  assert.ok(widget!.y >= 0 && widget!.y + 80 < box!.y, `the widget in sight above the sheet: the widget at ${Math.round(widget!.y)}, the sheet at ${Math.round(box!.y)}`);
  await shot(page, "p44-customise-low-390");
  assert.deepEqual(problems, []);
});

test("a Save still under way when arranging begins leaves a panel opened again on the widget as it is", { timeout: 90_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  const { tile } = morning(d);
  const { page, problems } = await device(t, d);
  const w = page.locator(`.tile[data-tile="${tile}"]`);
  await w.locator(".yc-av").first().waitFor();
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  d.answers.before = async (command) => { if (command === "placement.place") await held; };
  let panel = await customise(page, tile);
  await panel.getByRole("switch", { name: "Faces" }).click();
  await panel.getByRole("button", { name: "Wide", exact: true }).click();
  await panel.getByRole("button", { name: "Save" }).click();
  await page.locator("#bar-arrange").click();
  await until(async () => (await panel.count()) === 0);
  await page.locator("#bar-arrange").click();
  await until(async () => (await page.locator("#bar-arrange").getAttribute("aria-pressed")) === "false");
  panel = await customise(page, tile);
  await panel.getByRole("textbox", { name: "Header" }).fill("Work mail");
  assert.equal(await panel.getByRole("switch", { name: "Faces" }).isDisabled(), true);
  release();
  d.answers.before = undefined;
  await until(async () => (await panel.getByRole("switch", { name: "Faces" }).getAttribute("aria-checked")) === "false");
  await until(() => { const i = d.canvases.sent.findIndex((x) => x.command === "tile.edit"); return i >= 0 && d.canvases.sent.slice(i + 1).some((x) => x.command === "canvas.get"); });
  assert.equal(await panel.count(), 1, "the panel opened since stays");
  assert.equal(await panel.getByRole("textbox", { name: "Header" }).inputValue(), "Work mail", "with what was typed in it");
  await panel.getByRole("button", { name: "Save" }).click();
  await until(async () => (await panel.count()) === 0);
  const last = d.canvases.sent.findLast((x) => x.command === "tile.edit")!.input.tile;
  assert.deepEqual([last.label, last.hidden], ["Work mail", ["Faces"]]);
  assert.deepEqual(problems, []);
});

test("Customise draws the widget as Save will: a list whose rows are only the part turned off goes; one whose other blocks a condition leaves out keeps its rows", { timeout: 90_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  d.tasks.add(task);
  const id = d.canvases.canvas({ name: "Morning", greeting: false });
  const faces = { type: "avatar", name: { $item: "from" }, picture: { $item: "picture", as: "picture" }, size: "sm", slot: "Faces" };
  const week = (more: object[]) => ({ task: "mail", label: "Week", view: { type: "col", gap: "sm", children: [
    { type: "text", role: "kicker", value: "This week", slot: "Title" },
    { type: "timeline", items: { $from: "inbox", path: "items" }, time: { $item: "receivedAt", as: "time" }, item: { type: "row", gap: "sm", children: [faces, ...more] } }] } });
  const drawn = { at: Date.now() - 60_000, run: 4, problem: null, running: false, source: mail, json: inboxResult() };
  const only = d.canvases.addTile(week([]) as any, drawn);
  const never = d.canvases.addTile(week([{ type: "text", role: "title", value: { $item: "subject" }, when: { on: { $item: "from" }, is: { equals: "nobody" } } }]) as any, drawn);
  d.canvases.place(id, only, { wide: { x: 0, y: 0, w: 4, h: 6 } });
  d.canvases.place(id, never, { wide: { x: 4, y: 0, w: 4, h: 6 } });
  const { page, problems } = await device(t, d);
  for (const [tile, kept] of [[only, false], [never, true]] as const) {
    const w = page.locator(`.tile[data-tile="${tile}"]`);
    await w.locator(".yc-av").first().waitFor();
    const panel = await customise(page, tile);
    const sw = panel.getByRole("switch", { name: "Faces" });
    await until(async () => !(await sw.isDisabled()));
    await sw.click();
    await until(async () => (await w.locator(".yc-av").count()) === 0);
    assert.equal(await w.locator(".yc-list").count(), kept ? 1 : 0, kept ? "its rows stay, their times drawn" : "the timeline goes, as Save draws it");
    assert.equal(await panel.getByRole("switch", { name: "Title" }).isDisabled(), !kept);
    await panel.getByRole("button", { name: "Cancel" }).click();
    await until(async () => (await panel.count()) === 0);
  }
  assert.deepEqual(problems, []);
});

const HOURLY = { rrule: "FREQ=HOURLY", timeZone: "Europe/Amsterdam" };
const posts = (step: string) => ({ type: "repeat", items: { $from: step, path: "items" }, fill: true, divide: true, item: { type: "text", role: "title", lines: 1, value: { $item: "title" } } });

for (const [lang, width, height] of [["en", 1440, 900], ["nl", 390, 844]] as const) {
  test(`a newer version: Customise of a widget from an older one says so and links to its card, whose button takes it in the widget's place with its settings and account; one at the newest version says nothing (${lang}, ${width})`, { timeout: 120_000 }, async (t) => {
    const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
    t.after(() => d.close());
    const canvas = withIdeas(d);
    d.tasks.add({ name: "A subreddit", kind: "fixed run", accounts: ["acc-reddit"], when: HOURLY, on: true,
      settings: { subreddit: { kind: "text", label: "Subreddit", value: "Amsterdam" } },
      what: { steps: [{ id: "posts", account: "acc-reddit", operation: "feed.list", input: { subreddit: { $setting: "subreddit" }, sort: "new", limit: 10 } }] } } as unknown as Task);
    d.tasks.handle("task.run", { name: "A subreddit" });
    d.tasks.add({ name: "Your inbox", kind: "fixed run", accounts: ["acc-gmail"], when: HOURLY, on: true, what: { steps: [{ id: "inbox", account: "acc-gmail", operation: "inbox.list", input: {} }] } } as unknown as Task);
    const old = d.canvases.addTile({ task: "A subreddit", label: "Reddit", sub: "r/{subreddit}", view: posts("posts") } as never, {}, { origin: { from: "gallery", widget: "subreddit", version: 1 } });
    const now = d.canvases.addTile({ task: "Your inbox", label: "Inbox", view: posts("inbox") } as never, {}, { origin: { from: "gallery", widget: "inbox", version: 2 } });
    const placed = d.canvases.place(canvas, old, { wide: { x: 0, y: 0, w: 4, h: 4 } }, "paper");
    d.canvases.place(canvas, now, { wide: { x: 4, y: 0, w: 4, h: 4 } });
    const phone = width < 600;
    const { page, problems } = await device(t, d, { lang, viewport: { width, height }, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
    const word = lang === "en" ? "Customise" : "Aanpassen";
    const open = async (tile: number) => {
      const there = page.locator(`.tile[data-tile="${tile}"]`);
      await (await (phone ? hold(page, there) : rightClick(page, there))).getByRole("menuitem", { name: word }).click();
      return page.getByRole("dialog", { name: word });
    };

    let panel = await open(now);
    await panel.getByRole("heading", { name: lang === "en" ? "Size" : "Maat" }).waitFor();
    await page.waitForTimeout(400);
    assert.equal(await panel.locator(".cust-newer").count(), 0, "at the newest version: nothing");
    await panel.getByRole("button", { name: lang === "en" ? "Cancel" : "Annuleren" }).click();
    await panel.waitFor({ state: "detached" });

    panel = await open(old);
    const row = panel.locator(".cust-newer");
    await row.getByText(lang === "en" ? "A newer version is in Discover." : "Er staat een nieuwere versie in Ontdekken.").waitFor();
    await shot(page, `wp-newer-customise-${lang}-${width}`);
    d.answers.before = async (command) => {
      if (command === "task.get") throw new Refusal(503, "The engine is busy.");
    };
    await row.getByRole("link", { name: lang === "en" ? "See it" : "Bekijken" }).click();
    await until(() => new URL(page.url()).hash === `#/ideas/subreddit/replaces/${old}`);
    await panel.waitFor({ state: "detached" });
    const card = page.locator(".ideas");
    const use = card.getByRole("button", { name: lang === "en" ? "Use the newer version" : "Nieuwere versie gebruiken" });
    const unread = card.getByRole("alert").filter({ hasText: lang === "en" ? "Your widget's settings couldn't be read just now." : "De instellingen van je widget konden nu niet worden gelezen." });
    await unread.waitFor();
    assert.equal(await use.isDisabled(), true, "still the newer version, never an ordinary Add beside the old one");
    d.answers.before = undefined;
    await unread.getByRole("button", { name: lang === "en" ? "Try again" : "Opnieuw proberen" }).click();
    await unread.waitFor({ state: "detached" });
    await until(async () => (await card.getByRole("textbox", { name: "Subreddit", exact: true }).inputValue()) === "Amsterdam");
    await card.locator(".stage .tile").getByText("r/Amsterdam").waitFor();
    await page.waitForTimeout(500);
    await shot(page, `wp-newer-card-${lang}-${width}`);
    d.tasks.failing.set("A subreddit", { kind: "at limit" } as never);
    await use.click();
    const stop = card.locator(".adding .stop");
    await stop.waitFor();
    await page.evaluate(() => void (location.hash = "#/ideas/subreddit"));
    await card.getByRole("button", { name: lang === "en" ? "Add to Morning" : "Zet op Morning" }).waitFor();
    assert.equal(await card.locator(".adding").count(), 0, "the ordinary card keeps nothing of the replacement");
    await page.evaluate((tile) => void (location.hash = `#/ideas/subreddit/replaces/${tile}`), old);
    d.tasks.failing.delete("A subreddit");
    await stop.getByRole("button", { name: lang === "en" ? "Try again" : "Opnieuw proberen" }).click();
    await page.getByRole("status").filter({ hasText: lang === "en" ? "A subreddit is up to date." : "Een subreddit is bijgewerkt." }).waitFor();
    await until(() => new URL(page.url()).hash === "#/");
    const kept = d.canvases.tiles().find((x) => x.id === old)!;
    assert.deepEqual(kept.origin, { from: "gallery", widget: "subreddit", version: 3 }, "the same tile, now of the newer version");
    assert.equal(kept.task, "A subreddit", "its task keeps its name");
    const placement = d.canvases.placements().find((p) => p.id === placed)!;
    assert.deepEqual([placement.tile, placement.look, placement.places.wide], [old, "paper", { x: 0, y: 0, w: 4, h: 4 }], "its place and look stay");
    const task = d.tasks.tasks.get("A subreddit") as unknown as { accounts: string[]; settings: Record<string, { value: unknown }>; what: { steps: { input: Record<string, unknown> }[] } };
    assert.deepEqual([task.accounts, task.settings.subreddit!.value, task.what.steps[0]!.input.sort], [["acc-reddit"], "Amsterdam", "hot"], "its account and setting carried, the newer steps");
    assert.ok(d.tasks.ran.filter((n) => n === "A subreddit").length >= 2, "refreshed once after");
    d.answers.before = async (command) => {
      if (command === "task.get") throw new Refusal(503, "The engine is busy.");
    };
    await page.evaluate((tile) => void (location.hash = `#/ideas/subreddit/replaces/${tile}`), old);
    await card.getByText(lang === "en" ? "This widget is up to date." : "Deze widget is al bijgewerkt.").waitFor({ timeout: 5_000 });
    assert.equal(await use.count(), 0, "nothing to take again once it is at this version");
    d.answers.before = undefined;
    await page.evaluate(() => void (location.hash = "#/"));
    await card.waitFor({ state: "detached" });
    panel = await open(old);
    await panel.getByRole("heading", { name: lang === "en" ? "Size" : "Maat" }).waitFor();
    await page.waitForTimeout(400);
    assert.equal(await panel.locator(".cust-newer").count(), 0, "up to date: nothing more to say");
    assert.deepEqual(problems, []);
  });
}

for (const [lang, width, height] of [["en", 1440, 900], ["nl", 1440, 900], ["en", 390, 844], ["nl", 390, 844]] as const) {
  test(`a newer version the home did not take by itself: the opened widget says so with Update, into the card's replace; a customised one is offered nothing, there or in Customise; one the home updated says so quietly (${lang}, ${width})`, { timeout: 120_000 }, async (t) => {
    const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
    t.after(() => d.close());
    const canvas = withIdeas(d);
    for (const name of ["A subreddit", "Mine", "Fresh"]) {
      d.tasks.add({ name, kind: "fixed run", accounts: ["acc-reddit"], when: HOURLY, on: true,
        settings: { subreddit: { kind: "text", label: "Subreddit", value: "Amsterdam" } },
        what: { steps: [{ id: "posts", account: "acc-reddit", operation: "feed.list", input: { subreddit: { $setting: "subreddit" }, sort: "new", limit: 10 } }] } } as unknown as Task);
      d.tasks.handle("task.run", { name });
    }
    const old = d.canvases.addTile({ task: "A subreddit", label: "Reddit", sub: "r/{subreddit}", view: posts("posts") } as never, {}, { origin: { from: "gallery", widget: "subreddit", version: 1 } });
    const mine = d.canvases.addTile({ task: "Mine", label: "My Reddit", view: posts("posts") } as never, {}, { origin: { from: "gallery", widget: "subreddit", version: 1 }, customised: true });
    const fresh = d.canvases.addTile({ task: "Fresh", label: "Reddit", view: posts("posts") } as never, {}, { origin: { from: "gallery", widget: "subreddit", version: 3, updated: Date.now() - 60 * 60_000 } });
    d.canvases.place(canvas, old, { wide: { x: 0, y: 0, w: 4, h: 4 } });
    d.canvases.place(canvas, mine, { wide: { x: 4, y: 0, w: 4, h: 4 } });
    d.canvases.place(canvas, fresh, { wide: { x: 8, y: 0, w: 4, h: 4 } });
    const phone = width < 600;
    const { page, problems } = await device(t, d, { lang, viewport: { width, height }, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
    const sheet = page.locator(".big-sheet.opened");
    const opened = async (tile: number) => {
      await page.evaluate((id) => void (location.hash = `#/open/${id}`), tile);
      await sheet.locator(".op-view").first().waitFor();
      await page.waitForTimeout(400);
    };

    await opened(old);
    const strip = sheet.locator(".op-newer");
    await strip.getByText(lang === "en" ? "A newer version is ready." : "Er is een nieuwere versie klaar.").waitFor();
    assert.equal(await strip.getAttribute("role"), "status");
    await shot(page, `strip-${lang}-${width}x${height}`);
    await strip.getByRole("link", { name: lang === "en" ? "Update" : "Bijwerken" }).click();
    await until(() => new URL(page.url()).hash === `#/ideas/subreddit/replaces/${old}`);
    await page.locator(".ideas").getByRole("button", { name: lang === "en" ? "Use the newer version" : "Nieuwere versie gebruiken" }).waitFor();

    await page.evaluate((tile) => void (location.hash = `#/ideas/subreddit/replaces/${tile}`), mine);
    await page.locator(".ideas").getByRole("button", { name: lang === "en" ? "Add to Morning" : "Zet op Morning" }).waitFor();
    assert.equal(await page.locator(".ideas").getByRole("button", { name: lang === "en" ? "Use the newer version" : "Nieuwere versie gebruiken" }).count(), 0, "a customised widget is never replaced, also by its address");

    await opened(mine);
    assert.equal(await sheet.locator(".op-newer").count(), 0, "a customised widget stays on its version");
    await page.evaluate(() => void (location.hash = "#/"));
    await sheet.waitFor({ state: "detached" });
    const word = lang === "en" ? "Customise" : "Aanpassen";
    const there = page.locator(`.tile[data-tile="${mine}"]`);
    await (await (phone ? hold(page, there) : rightClick(page, there))).getByRole("menuitem", { name: word }).click();
    const panel = page.getByRole("dialog", { name: word });
    await panel.getByRole("heading", { name: lang === "en" ? "Size" : "Maat" }).waitFor();
    await page.waitForTimeout(400);
    assert.equal(await panel.locator(".cust-newer").count(), 0, "nor in Customise");
    await panel.getByRole("button", { name: lang === "en" ? "Cancel" : "Annuleren" }).click();
    await panel.waitFor({ state: "detached" });

    await opened(old);
    await strip.waitFor();
    d.canvases.replaceTile(old, { task: "A subreddit", label: "Reddit", view: posts("posts") } as never, { from: "gallery", widget: "subreddit", version: 3, updated: Date.now() });
    await sheet.locator(".op-updated").waitFor();
    assert.equal(await strip.count(), 0, "the open widget follows the home taking the newer version");

    await opened(fresh);
    assert.equal(await sheet.locator(".op-newer").count(), 0);
    await sheet.locator(".op-updated").getByText(lang === "en" ? "Updated to the newest version by itself." : "Vanzelf bijgewerkt naar de nieuwste versie.").waitFor();
    await shot(page, `updated-${lang}-${width}x${height}`);
    assert.deepEqual(problems, []);
  });
}
