import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import type { Task } from "../../src/lib/types.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { shot } from "../support/shots.ts";
import { pairFromLink } from "../support/intro.ts";
import { hold, rightClick } from "../support/widget-menu.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";
import { inboxResult, inboxTile, type ListPager, sampleItemRead } from "../../src/page/demo/opened.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function device(t: TestContext, d: StandInFrontDoor, options: BrowserContextOptions = {}) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", ...options });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, d.pairingLink());
  await page.evaluate(() => {
    localStorage.setItem("yourcanvas-language", "en");
    (localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-widget-menu-told", "seen"));
  });
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  return { page, problems };
}

const task = (name: string): Task => ({ name, kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox" }] }, accounts: ["acc-1"], when: "by hand", on: true });
const ok = { at: Date.now() - 12 * 60_000, run: 4, problem: null, running: false, source: [{ account: "acc-1", source: "webmail", name: "anna@webmail.test" }] };
const ARCHIVE = { verb: "Archive", act: { account: "acc-1", operation: "mail.archive", input: { id: { $item: "id" } } }, back: ["receivedAt"] };

async function morning(t: TestContext, opens = true, json: unknown = inboxResult()) {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  d.tasks.add(task("mail"));
  d.engine.operations.push({ source: "webmail", id: "mail.open", title: "Open a mail", description: "One mail's whole text.", effect: "read", digest: "o".repeat(64), input: {}, output: {}, on: ["acc-1"], test: {} });
  const c = d.canvases;
  const id = c.canvas({ name: "Morning", wall: { photo: "lake-mcdonald" } });
  const { detail, ...plain } = inboxTile("mail", "acc-1");
  const inbox = c.addTile({ ...(opens ? { ...plain, detail } : plain), aside: ARCHIVE } as never, { ...ok, json });
  c.place(id, inbox, "tall");
  d.canvases.reader = sampleItemRead(0);
  return { d, inbox };
}

const rows = (page: Page, inbox: number) => page.locator(`.tile[data-tile="${inbox}"] .yc-it[data-key]`);

test("the verb comes first in a widget's menu on an item; the item dims while its action runs and is gone once it is done", { timeout: 120_000 }, async (t) => {
  const { d, inbox } = await morning(t);
  const { page, problems } = await device(t, d);
  const items = rows(page, inbox);
  await until(async () => (await items.count()) > 2);
  const before = await items.count();
  const first = await items.first().getAttribute("data-key");

  const head = await rightClick(page, page.locator(`.tile[data-tile="${inbox}"]`), { x: 60, y: 20 });
  assert.notEqual(await head.getByRole("menuitem").first().textContent(), "Archive");
  await page.keyboard.press("Escape");

  const menu = await rightClick(page, items.first());
  assert.equal((await menu.getByRole("menuitem").first().textContent())?.trim(), "Archive");
  await shot(page, "k4d-menu-en-1440");
  await menu.getByRole("menuitem", { name: "Archive" }).click();
  const asked = d.canvases.sent.filter((s) => s.command === "tile.aside");
  assert.deepEqual(asked.map((s) => s.input), [{ tile: inbox, item: first }]);
  await until(async () => (await page.locator(`.tile[data-tile="${inbox}"] [data-aside="waiting"]`).count()) === 1);
  assert.equal(await page.locator(`.tile[data-tile="${inbox}"] [data-aside="waiting"]`).evaluate((el) => getComputedStyle(el).opacity), "0.5");
  await until(async () => (await items.count()) === before - 1 && (await items.first().getAttribute("data-key")) !== first);
  assert.deepEqual(problems, []);
});

test("a mail opened has the verb at its top; set aside, the sheet goes back to the list without it; on a phone the verb sits beside Back", { timeout: 120_000 }, async (t) => {
  const { d, inbox } = await morning(t);
  const { page, problems } = await device(t, d);
  await page.locator(`.tile[data-tile="${inbox}"] .yc-w-hd`).click();
  const s = page.getByRole("dialog", { name: "Inbox" });
  const list = s.locator(".op-list [data-key]");
  await until(async () => (await list.count()) > 2);
  const before = await list.count();
  const key = await list.first().getAttribute("data-key");
  await list.first().click();
  const archive = s.locator(".op-item").getByRole("button", { name: "Archive" });
  await archive.waitFor();
  await shot(page, "k4d-opened-en-1440");
  await archive.click();
  await until(async () => (await page.evaluate(() => location.hash)) === `#/open/${inbox}`);
  await until(async () => (await list.count()) === before - 1);
  assert.equal(await s.locator(`.op-list [data-key="${key}"]`).count(), 0);
  assert.deepEqual(problems, []);

  const phone = await device(t, d, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await phone.page.locator(`.tile[data-tile="${inbox}"] .yc-w-hd`).tap();
  const ps = phone.page.getByRole("dialog", { name: "Inbox" });
  await ps.locator(".op-list [data-key]").first().tap();
  const back = ps.locator(".op-back");
  const verb = ps.locator(".op-item").getByRole("button", { name: "Archive" });
  await verb.waitFor();
  const [b, v] = [(await back.boundingBox())!, (await verb.boundingBox())!];
  assert.ok(v.x + v.width <= 390 && v.x >= 0, "on the screen");
  assert.ok(Math.abs(b.y + b.height / 2 - (v.y + v.height / 2)) < 4, "on the row of Back");
  assert.ok(v.height >= 32, "a target of at least 32 px");
  const words = await back.locator("span:not(.ico)").boundingBox();
  assert.ok(words && words.x + words.width <= v.x + 1, "Back's words end before it");
  await shot(phone.page, "k4d-opened-en-390");
  assert.deepEqual(phone.problems, []);
});

test("a widget whose items do not open keeps its plain list; a row's menu and a held finger give the verb", { timeout: 120_000 }, async (t) => {
  const { d, inbox } = await morning(t, false);
  const { page, problems } = await device(t, d);
  await page.locator(`.tile[data-tile="${inbox}"] .yc-w-hd`).click();
  const s = page.getByRole("dialog", { name: "Inbox" });
  const list = s.locator(".op-list [data-key]");
  await until(async () => (await list.count()) > 2);
  assert.equal(await s.locator(".op-item").count(), 0, "one column: nothing opens");
  assert.equal(await list.first().getAttribute("role"), null, "a row is no button");
  await list.first().click();
  assert.equal(await page.evaluate(() => location.hash), `#/open/${inbox}`, "a tap opens nothing");
  await list.first().click({ button: "right" });
  const menu = page.getByRole("menu");
  await menu.waitFor();
  assert.deepEqual((await menu.getByRole("menuitem").allTextContents()).map((x) => x.trim()), ["Archive"]);
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");

  const phone = await device(t, d, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await until(async () => (await rows(phone.page, inbox).count()) > 2);
  await phone.page.waitForTimeout(600);
  const held = await hold(phone.page, rows(phone.page, inbox).first());
  assert.equal((await held.getByRole("menuitem").first().textContent())?.trim(), "Archive");
  assert.deepEqual([...problems, ...phone.problems], []);
});

test("Customise keeps the set-aside: a widget saved with another header still sets items aside", { timeout: 120_000 }, async (t) => {
  const { d, inbox } = await morning(t);
  const { page, problems } = await device(t, d);
  await rows(page, inbox).first().waitFor();
  const menu = await rightClick(page, page.locator(`.tile[data-tile="${inbox}"]`), { x: 60, y: 20 });
  await menu.getByRole("menuitem", { name: "Customise" }).click();
  const panel = page.getByRole("dialog", { name: "Customise" });
  await panel.waitFor();
  await panel.getByRole("textbox", { name: "Header" }).fill("Mail");
  await panel.getByRole("button", { name: "Save" }).click();
  await until(async () => (await panel.count()) === 0);
  const edited = d.canvases.sent.findLast((x) => x.command === "tile.edit")!.input;
  assert.equal(edited.tile.label, "Mail");
  assert.deepEqual(edited.tile.aside, ARCHIVE);
  assert.deepEqual(problems, []);
});

test("a mail of a page read further, set aside: the rows read further stay while it runs, and the mail goes once done", { timeout: 120_000 }, async (t) => {
  const all = inboxResult().steps.inbox.items as Array<Record<string, unknown>>;
  const { d, inbox } = await morning(t, true, { steps: { inbox: { items: all.slice(0, 3) } } });
  (d.canvases as unknown as { pager?: ListPager }).pager = {
    pages: (tile) => (tile === inbox ? { most: all.length, step: 3, asked: 3 } : undefined),
    read: async (_tile, limit) => ({ output: { items: all.slice(0, limit) }, end: limit >= all.length }),
  };
  (d.canvases as unknown as { asideMs: number }).asideMs = 2500;
  const { page, problems } = await device(t, d);
  await page.evaluate((id) => (location.hash = `#/open/${id}`), inbox);
  const s = page.getByRole("dialog", { name: "Inbox" });
  const list = s.locator(".op-list [data-key]");
  await until(async () => (await list.count()) === all.length);
  assert.deepEqual(d.canvases.sent.filter((s) => s.command === "tile.open" && s.input.limit).map((s) => s.input.limit), [6, all.length]);
  const shown = await list.count();
  const later = list.nth(shown - 1);
  const key = await later.getAttribute("data-key");
  await later.click();
  await s.locator(".op-item").getByRole("button", { name: "Archive" }).click();
  await until(async () => (await s.locator(`.op-list [data-key="${key}"][data-aside="waiting"]`).count()) === 1);
  assert.equal(await list.count(), shown, "the rows read further stay while it runs");
  assert.equal(await page.evaluate(() => location.hash), `#/open/${inbox}/${key}`, "the mail stays open while it runs");
  await until(async () => (await page.evaluate(() => location.hash)) === `#/open/${inbox}`, 5000);
  await until(async () => (await list.count()) === shown - 1);
  assert.deepEqual(problems, []);
});

test("an older read of the opened list that comes back late never brings back an item set aside since", { timeout: 120_000 }, async (t) => {
  const all = inboxResult().steps.inbox.items as Array<Record<string, unknown>>;
  const { d, inbox } = await morning(t, false, { steps: { inbox: { items: all.slice(0, 3) } } });
  const calls: Array<() => void> = [];
  let n = 0;
  (d.canvases as unknown as { pager?: ListPager }).pager = {
    pages: (tile) => (tile === inbox ? { most: all.length, step: all.length - 3, asked: 3 } : undefined),
    read: async (_tile, limit) => {
      const mine = ++n;
      if (mine === 2) await new Promise<void>((go) => calls.push(go));
      return { output: { items: all.slice(0, limit) }, end: limit >= all.length };
    },
  };
  (d.canvases as unknown as { asideMs: number }).asideMs = 600;
  const { page, problems } = await device(t, d);
  await page.evaluate((id) => (location.hash = `#/open/${id}`), inbox);
  const s = page.getByRole("dialog", { name: "Inbox" });
  const list = s.locator(".op-list [data-key]");
  await until(async () => (await list.count()) === all.length);
  const shown = await list.count();
  const key = await list.nth(shown - 1).getAttribute("data-key");
  await list.nth(shown - 1).click({ button: "right" });
  await page.getByRole("menu").getByRole("menuitem", { name: "Archive" }).click();
  await until(() => calls.length === 1);
  await until(async () => (await list.count()) === shown - 1, 5000);
  calls.forEach((go) => go());
  await page.waitForTimeout(800);
  assert.equal(await list.count(), shown - 1, "the late answer is dropped");
  assert.equal(await s.locator(`.op-list [data-key="${key}"]`).count(), 0);
  assert.deepEqual(problems, []);
});
