import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import type { Task } from "../../src/lib/types.ts";
import { figureView, headView, itemsView, steps } from "../support/tiles.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { withIdeas } from "../support/ideas.ts";
import { pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const DAY = 864e5;
const v = (as: "number" | "text", value: string | number) => ({ as, value });
const task = (name: string, more: Partial<Task> = {}): Task => ({ name, kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-gmail", operation: "inbox" }] }, accounts: ["acc-gmail"], when: "by hand", on: true, ...more });

function library(d: StandInFrontDoor) {
  const morning = withIdeas(d);
  const work = d.canvases.canvas({ name: "Work", wall: { colour: "#335577" }, greeting: false });
  d.tasks.add(task("mail"));
  d.tasks.add(task("news"));
  d.tasks.add(task("digest", { kind: "one question", what: { steps: [{ id: "inbox", account: "acc-gmail", operation: "inbox" }], prompt: "What matters today?" }, when: { rrule: "FREQ=DAILY", timeZone: "Europe/Amsterdam" }, on: false }));
  d.tasks.add(task("rain", { on: false }));
  const ok = { at: Date.now() - 60_000, run: 3, problem: null, running: false, source: [] };
  const c = d.canvases;
  const mail = c.addTile({ task: "mail", view: figureView("mails worth it") }, { ...ok, ...steps({ n: 3 }) }, { origin: { from: "gallery", widget: "inbox", version: 1 } });
  const news = c.addTile({ task: "news", view: headView() }, { ...ok, ...steps({ title: "Night trains return" }) });
  c.place(morning, mail);
  c.place(morning, news);
  const digest = c.addTile({ task: "digest", view: headView() }, { ...ok, ...steps({ title: "Two things matter today" }) }, { origin: { from: "assistant" }, madeAt: Date.now() - 2 * DAY });
  const rain = c.addTile({ task: "rain", view: figureView("mm of rain") }, { ...ok, ...steps({ n: 4 }) }, { madeAt: Date.now() - 9 * DAY, leftAt: Date.now() - 3 * DAY });
  return { morning, work, mail, news, digest, rain };
}

async function setUp(t: TestContext, { signedIn = false } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const ids = library(door);
  if (signedIn) door.account.approve();
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, door.pairingLink());
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  return { door, page, problems, ...ids };
}

const sheet = (page: Page) => page.getByRole("dialog", { name: /^(Library|Discover)$/ });
const rail = (page: Page) => sheet(page).locator(".srail");
const counts = async (page: Page) => (await rail(page).locator("nav:not(.sseg) a").allInnerTexts()).map((s) => s.replace(/\s+/g, " ").trim());

test("the sheet's two sides; the overview with each list and its count, the canvas you came from marked; a list's page; a search over your own widgets; Add on a card puts it on the canvas you came from", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, morning, digest } = await setUp(t);
  await page.locator("#bar-ideas").click();
  await sheet(page).getByRole("link", { name: "Library" }).click();
  await until(() => new URL(page.url()).hash === "#/library");
  await sheet(page).getByRole("heading", { level: 2, name: "Library" }).waitFor();
  assert.equal(await sheet(page).getByRole("navigation", { name: "Discover or your library" }).getByRole("link", { name: "Library" }).getAttribute("aria-current"), "page");
  await until(async () => JSON.stringify(await counts(page)) === JSON.stringify(["Library", "On your canvases 2", "Saved 1", "Made by your assistant 1", "Recently used 1"]));
  const onCanvases = sheet(page).getByRole("region", { name: "On your canvases" });
  await onCanvases.locator(".lib-cv", { hasText: "Morning" }).getByText("This canvas").waitFor();
  assert.deepEqual(await onCanvases.locator(".wchip > span:last-child").allInnerTexts(), ["mail", "news"], "each widget of Morning, never its greeting (D28)");
  await sheet(page).getByRole("region", { name: "Recently used" }).getByText("Taken off 3 days ago").waitFor();
  await sheet(page).getByRole("region", { name: "Saved" }).getByText("Saved 2 days ago").first().waitFor();

  await rail(page).getByRole("link", { name: /^Made by your assistant/ }).click();
  await sheet(page).getByRole("heading", { level: 2, name: "Made by your assistant" }).waitFor();
  const made = sheet(page).locator(".lib-card");
  assert.equal(await made.count(), 1);
  await made.getByTitle("Uses AI").waitFor();

  await sheet(page).getByRole("searchbox", { name: "Search your library" }).fill("ra");
  await sheet(page).getByRole("status").filter({ hasText: "1 in your library" }).waitFor();
  await sheet(page).getByRole("searchbox", { name: "Search your library" }).fill("trains");
  await sheet(page).getByText("No matches in your library").waitFor();
  await sheet(page).getByRole("button", { name: "Search Discover" }).click();
  await until(() => new URL(page.url()).hash === "#/ideas");
  assert.equal(await sheet(page).getByRole("searchbox", { name: "Search widgets" }).inputValue(), "trains", "Discover searched with the same words");

  await page.evaluate(() => void (location.hash = "#/library/saved"));
  await sheet(page).getByRole("button", { name: "Add digest to Morning" }).click();
  await page.getByRole("status").filter({ hasText: "digest is on Morning." }).waitFor();
  await until(() => door.canvases.placements().some((p) => p.canvas === morning && p.tile === digest));
  assert.equal(door.tasks.tasks.get("digest")!.on, true, "on a canvas again, it refreshes");
  await sheet(page).getByText("Nothing saved yet").waitFor();
  await until(() => page.evaluate(() => document.activeElement?.closest(".big-sheet") !== null));
  assert.equal(door.canvases.sent.filter((x) => x.command === "tile.add").length, 0, "the same tile, made again nowhere");
  await page.getByRole("status").filter({ hasText: "digest is on Morning." }).getByRole("button", { name: "Show" }).click();
  await until(() => new URL(page.url()).hash === "#/");
  await until(() => page.evaluate(() => document.activeElement?.classList.contains("tile-more") === true));
  assert.deepEqual(problems, []);
});

test("a widget's page: what it reads, how often, AI; Put on a canvas says a task that may spend AI waits for its turn; Throw away asks first in place, saying where it goes from and that its task goes too; refused while that task runs", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, work, digest, mail } = await setUp(t);
  await page.evaluate((id) => void (location.hash = `#/library/widget/${id}`), digest);
  const page$ = sheet(page);
  await page$.getByRole("heading", { level: 2, name: "digest" }).waitFor();
  await page$.getByText("Every day, with AI").waitFor();
  await page$.getByText("Yes. Each refresh may use your AI.").waitFor();
  await page$.getByText("Paused while it's not on a canvas", { exact: false }).waitFor();
  await page$.getByText("Its task may use AI, so nothing runs now. It waits for its next turn.").waitFor();
  await page$.getByRole("button", { name: "Put on Work" }).click();
  await page$.getByRole("status").filter({ hasText: "On Work. It refreshes at its next turn, not now." }).waitFor();
  assert.equal(door.tasks.ran.length, 0, "nothing runs");
  await until(() => door.canvases.placements().some((p) => p.canvas === work && p.tile === digest));
  await page$.getByRole("button", { name: "Put on Morning" }).click();
  await page$.getByText("It's on all your canvases already.").waitFor();

  await page$.getByRole("button", { name: "Throw away" }).click();
  const ask = page$.getByRole("group", { name: "Throw away digest?" });
  await ask.getByText("This removes it from Morning and Work. Its task “digest” is deleted too, with its latest result and notes. Past runs stay in the log.").waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("role")), "group", "the question takes the focus");
  await ask.getByRole("button", { name: "Keep it" }).click();
  assert.equal(door.canvases.sent.filter((x) => x.command === "tile.remove").length, 0);
  await page$.getByRole("button", { name: "Throw away" }).click();
  await ask.getByRole("button", { name: "Throw away" }).click();
  await page.getByRole("status").filter({ hasText: "digest was thrown away." }).waitFor();
  await until(() => !door.tasks.tasks.has("digest"));
  assert.equal(door.canvases.tiles().some((x) => x.id === digest), false);
  await until(() => new URL(page.url()).hash === "#/library");

  door.tasks.add(task("mail"), { runs: [{ id: 91 }] });
  await page.evaluate((id) => void (location.hash = `#/library/widget/${id}`), mail);
  await page$.getByRole("heading", { level: 2, name: "mail" }).waitFor();
  await page$.getByRole("button", { name: "Throw away" }).click();
  await page$.getByRole("group", { name: "Throw away mail?" }).getByRole("button", { name: "Throw away" }).click();
  await page$.getByRole("alert").filter({ hasText: "is running" }).waitFor();
  assert.equal(door.canvases.tiles().some((x) => x.id === mail), true);
  assert.deepEqual(problems, []);
});

test("Liked is Discover's cards of the widgets the account gave a heart, only while signed in; the Library is read again when another device changes it; From your library in Add widget; a task off because its widget is on no canvas leads to the Library", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, rain, work } = await setUp(t, { signedIn: true });
  await page.evaluate(() => void (location.hash = "#/library/liked"));
  await sheet(page).getByRole("heading", { level: 2, name: "Liked" }).waitFor();
  await sheet(page).locator(".card a.open[href='#/ideas/weather']").waitFor();
  await sheet(page).locator(".card .like[aria-pressed=true]").waitFor();

  await page.evaluate(() => void (location.hash = "#/library/recent"));
  await sheet(page).locator(".lib-card", { hasText: "rain" }).waitFor();
  door.canvases.handle("placement.add", { tile: rain, canvases: [work] });
  await sheet(page).getByText("Nothing here yet").waitFor();

  await page.keyboard.press("Escape");
  await page.locator("#bar-arrange").click();
  await page.getByRole("button", { name: "Add widget" }).click();
  await page.getByRole("menuitem", { name: "From your library" }).click();
  await sheet(page).getByRole("heading", { level: 2, name: "Library" }).waitFor();

  door.canvases.handle("placement.remove", { id: door.canvases.placements().find((p) => p.tile === rain)!.id });
  await page.evaluate(() => void (location.hash = "#/tasks/rain"));
  const row = page.locator(".in-library");
  await row.getByText("Off, because its widget isn't on a canvas.", { exact: false }).waitFor();
  assert.equal(await page.getByRole("switch", { name: "On its schedule" }).count(), 0);
  await row.getByRole("link", { name: "Open in your library" }).click();
  await sheet(page).getByRole("heading", { level: 2, name: "rain" }).waitFor();
  assert.deepEqual(problems, []);
});

test("a card's widget is drawn at a small widget's size, as in Discover, and stays inside its card", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await setUp(t);
  await page.locator("#bar-ideas").click();
  await sheet(page).getByRole("link", { name: "Library" }).click();
  await sheet(page).locator(".lib-card .mini .tile").first().waitFor();
  await page.waitForTimeout(400);
  const cards = await sheet(page).locator(".lib-card").evaluateAll((all) => all.map((card) => {
    const pv = card.querySelector(".pv")!.getBoundingClientRect(), tile = card.querySelector(".mini .tile")!.getBoundingClientRect();
    return { w: Math.round(tile.width), h: Math.round(tile.height), inside: tile.left >= pv.left && tile.right <= pv.right && tile.top >= pv.top && tile.bottom <= pv.bottom };
  }));
  assert.ok(cards.length >= 1, JSON.stringify(cards));
  for (const c of cards) assert.deepEqual(c, { w: 240, h: 198, inside: true });
  await shot(page, "d30-library-card");
  assert.deepEqual(problems, []);
});
