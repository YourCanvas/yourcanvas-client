import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Locator, type Page } from "playwright-core";
import type { Task } from "../../src/lib/types.ts";
import { galleryIndexOf, WIDGET_FILES } from "../../src/page/demo/widgets.ts";
import { switchOnOwn } from "../../src/page/demo/reads.ts";
import whatsappChats from "../fixtures/widgets/whatsapp-chats.json" with { type: "json" };
import googleTasksList from "../fixtures/widgets/google-tasks-list.json" with { type: "json" };
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { withIdeas } from "../support/ideas.ts";
import { pairFromLink } from "../support/intro.ts";
import { hold, rightClick } from "../support/widget-menu.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const SHOTS = "/tmp/yc-shots/setting-from";
const object = { type: "object" };

function addSources(d: StandInFrontDoor, { whatsapp = true } = {}) {
  const e = d.engine;
  const at = new Date(Date.now() - 3_600_000).toISOString();
  for (const [id, name, reads] of [["whatsapp", "WhatsApp", ["chats.list"]], ["google-tasks", "Google Tasks", ["lists.list", "tasks.list"]]] as const) {
    const pkg = { id, name, kind: "signed-in" as const, category: "work" as const, settings: { type: "object", properties: {} }, operations: [...reads] };
    const ops = reads.map((op) => ({ source: id, id: op, title: op === "chats.list" ? "Your chats" : op === "lists.list" ? "Your task lists" : "Tasks on a list", description: "", effect: "read" as const,
      digest: `${id}-${op}`.padEnd(64, "0"), input: object, output: object, on: [] as string[], test: {} }));
    e.packages.push(pkg);
    e.operations.push(...ops);
    e.catalogue.sources.push({ pkg, reads: ops });
    if (id === "whatsapp" && !whatsapp) continue;
    const acc = { id: `acc-${id}`, source: id, name: id === "whatsapp" ? "Anna de Vries" : "anna.devries@gmail.com", settings: {}, addedAt: "2026-11-20T09:00:00.000Z", session: { state: "signed-in", since: at, evidence: { kind: "sign-in", at } } };
    e.accounts.push(acc as never);
    switchOnOwn(e.operations as never, { id: acc.id, source: id });
  }
  d.gallery.answer = { ...d.gallery.answer, index: galleryIndexOf([...WIDGET_FILES, whatsappChats, googleTasksList]) };
}

type Look = "paper" | "dark" | "glass";
async function device(t: TestContext, d: StandInFrontDoor, o: BrowserContextOptions & { lang?: "en" | "nl"; surface?: Look } = {}) {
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

const card = async (page: Page, name: string) => {
  await page.evaluate(() => void (location.hash = "#/ideas"));
  const ideas = page.getByRole("dialog", { name: "Discover" });
  await ideas.getByRole("link", { name }).click();
  await ideas.getByRole("heading", { name }).waitFor();
  return ideas;
};
const customise = async (page: Page, tile: number, phone = false) => {
  const there = page.locator(`.tile[data-tile="${tile}"]`);
  await (await (phone ? hold(page, there) : rightClick(page, there))).getByRole("menuitem", { name: "Customise" }).click();
  return page.getByRole("dialog", { name: "Customise" });
};
const options = (page: Page) => page.getByRole("listbox").getByRole("option");
const names = (page: Page) => options(page).locator(".achoice-name").allInnerTexts();

const HOURLY = { rrule: "FREQ=HOURLY", timeZone: "Europe/Amsterdam" };
const chatsTask = {
  name: "Chosen WhatsApp chats of Anna de Vries", kind: "fixed run", accounts: ["acc-whatsapp"], when: HOURLY, on: true,
  settings: { chats: { kind: "list", label: "Chats", from: { account: "acc-whatsapp", operation: "chats.list", input: { limit: 60 }, items: "items", value: "name", label: "name" }, max: 10, value: ["Priya Shah", "Book club"] } },
  what: { steps: [
    { id: "chats", account: "acc-whatsapp", operation: "chats.list", input: { limit: 60 } },
    { id: "picked", list: { from: [{ $from: "chats", items: "items" }], where: [{ field: "name", in: { $setting: "chats" } }], limit: 10 } },
  ] },
} as unknown as Task;
const listTask = {
  name: "Google Tasks list", kind: "fixed run", accounts: ["acc-google-tasks"], when: HOURLY, on: true,
  settings: { list: { kind: "choice", label: "List", options: [{ value: "~default", label: "My Tasks", hint: "Your default list" }], from: { account: "acc-google-tasks", operation: "lists.list", items: "items", value: "id", label: "title" }, value: "~default" } },
  what: { steps: [{ id: "tasks", account: "acc-google-tasks", operation: "tasks.list", input: { taskListId: { $setting: "list" }, pageSize: 100 } }] },
} as unknown as Task;
const tileOf = (task: string, from: string, field: string, label: string) => ({ task, label,
  view: { type: "repeat", items: { $from: from, path: "items" }, fill: true, divide: true, more: "{n} more", empty: "Nothing here", item: { type: "text", role: "title", lines: 1, value: { $item: field } } } });

function withTiles(d: StandInFrontDoor) {
  const canvas = withIdeas(d, { added: ["gmail"] });
  addSources(d);
  const placed: number[] = [];
  for (const [task, from, field, label, x] of [[chatsTask, "picked", "name", "Chats", 0], [listTask, "tasks", "title", "Tasks", 4]] as const) {
    d.tasks.add(structuredClone(task));
    d.tasks.handle("task.run", { name: task.name });
    const tile = d.canvases.addTile(tileOf(task.name, from, field, label) as never);
    d.canvases.place(canvas, tile, { wide: { x, y: 0, w: 4, h: 6 } });
    placed.push(tile);
  }
  return placed as [number, number];
}

test("Discover: WhatsApp chats are picked from your own chat list, found by the search box, and kept by name", { timeout: 120_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  withIdeas(d);
  addSources(d);
  const { page, problems } = await device(t, d);
  const ideas = await card(page, "Your chats on WhatsApp");
  const group = ideas.getByRole("group", { name: "Chats" });
  const add = ideas.getByRole("button", { name: "Add to Morning" });
  const pick = group.getByRole("button", { name: "Add to Chats: Add one" });
  await pick.waitFor();
  assert.equal(await add.isDisabled(), true, "no chat picked yet");
  assert.deepEqual(d.engine.tryouts.at(-1), { account: "acc-whatsapp", operation: "chats.list", input: { limit: 60 }, lookup: true }, "a lookup on the person's own account, kept nowhere");

  await pick.click();
  const search = page.getByRole("searchbox", { name: "Search Chats" });
  assert.equal(await search.evaluate((e) => e === document.activeElement), true, "the search box has the focus");
  assert.equal((await names(page)).length, 12);
  await search.fill("cl");
  assert.deepEqual(await names(page), ["Climbing crew", "Book club", "Noor's class"], "the words found anywhere in a name");
  await search.fill("climb");
  assert.deepEqual(await names(page), ["Climbing crew"]);
  await search.press("Enter");
  assert.deepEqual(await group.locator(".wi-chip").allInnerTexts(), ["Climbing crew"]);
  assert.equal(await add.isDisabled(), false);

  await pick.click();
  await page.getByRole("searchbox", { name: "Search Chats" }).fill("zzz");
  await page.getByRole("status").filter({ hasText: "Nothing found." }).waitFor();
  await page.getByRole("searchbox", { name: "Search Chats" }).fill("pri");
  await options(page).filter({ hasText: "Priya Shah" }).click();
  assert.deepEqual(await group.locator(".wi-chip").allInnerTexts(), ["Climbing crew", "Priya Shah"]);
  await pick.click();
  assert.equal(await options(page).filter({ hasText: "Climbing crew" }).count(), 0, "a picked chat is not offered twice");
  await page.keyboard.press("Escape");

  await add.click();
  await page.getByRole("status").filter({ hasText: "Your chats on WhatsApp is on Morning." }).waitFor();
  const saved = d.tasks.tasks.get("Chosen WhatsApp chats of Anna de Vries") as unknown as { settings: { chats: { value: string[]; from: { account: string } } } };
  assert.deepEqual(saved.settings.chats.value, ["Climbing crew", "Priya Shah"]);
  assert.equal(saved.settings.chats.from.account, "acc-whatsapp", "widget.make reads the options on the account it reads the chats with");
  assert.deepEqual(problems, []);
});

test("Discover: a Google Tasks list is picked by name, My Tasks first; without an account the chats are typed, with a note", { timeout: 120_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  withIdeas(d);
  addSources(d, { whatsapp: false });
  const { page, problems } = await device(t, d);
  const ideas = await card(page, "A list in Google Tasks");
  const group = ideas.getByRole("group", { name: "List" });
  const choice = group.getByRole("button", { name: "List: My Tasks" });
  await choice.click();
  assert.deepEqual(await names(page), ["My Tasks", "My Tasks", "Groceries", "Studio Haven", "Kitchen renovation"], "its own option first, then every list the read gives");
  assert.equal(await page.locator(".achoice-search").count(), 0, "a short list has no search box");
  await options(page).filter({ hasText: "Groceries" }).click();
  await group.getByRole("button", { name: "List: Groceries" }).waitFor();
  await ideas.getByRole("button", { name: "Add to Morning" }).click();
  await page.getByRole("status").filter({ hasText: "A list in Google Tasks is on Morning." }).waitFor();
  const saved = d.tasks.tasks.get("Google Tasks list") as unknown as { settings: { list: { value: string } } };
  assert.equal(saved.settings.list.value, "Z3JvY2VyaWVzLTIw", "it keeps the list's id");

  const chats = await card(page, "Your chats on WhatsApp");
  const typed = chats.getByRole("group", { name: "Chats" });
  await typed.getByText("Type it for now. Once you're signed in, you pick it from your list.").waitFor();
  await typed.getByRole("textbox", { name: "Chats" }).fill("Book club");
  await typed.getByRole("textbox", { name: "Chats" }).press("Enter");
  assert.deepEqual(await typed.locator(".wi-chip").allInnerTexts(), ["Book club"]);
  assert.equal(await chats.getByRole("button", { name: "Add to Morning" }).isDisabled(), false, "adding still works before the sign-in");
  assert.deepEqual(problems, []);
});

test("Customise: chats and a task list are picked by name and saved; a read that fails falls back to typing", { timeout: 120_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  const [chats, list] = withTiles(d);
  const { page, problems } = await device(t, d);
  let panel = await customise(page, chats);
  const row = panel.getByRole("listitem").filter({ hasText: "Chats" });
  const pick = row.getByRole("button", { name: "Add to Chats: Add one" });
  await pick.click();
  await page.getByRole("searchbox", { name: "Search Chats" }).fill("mum");
  await page.getByRole("searchbox", { name: "Search Chats" }).press("Enter");
  assert.deepEqual(await row.locator(".wi-chip").allInnerTexts(), ["Priya Shah", "Book club", "Mum"]);
  await row.getByRole("button", { name: "Remove Book club" }).click();
  await panel.getByRole("button", { name: "Save" }).click();
  await until(() => JSON.stringify((d.tasks.tasks.get(chatsTask.name) as any).settings.chats.value) === JSON.stringify(["Priya Shah", "Mum"]));
  await panel.waitFor({ state: "detached" });

  panel = await customise(page, list);
  const listRow = panel.getByRole("listitem").filter({ hasText: "List" });
  await listRow.getByRole("button", { name: "List: My Tasks" }).click();
  await options(page).filter({ hasText: "Kitchen renovation" }).click();
  await panel.getByRole("button", { name: "Save" }).click();
  await until(() => (d.tasks.tasks.get(listTask.name) as any).settings.list.value === "aG9tZS1yZW5vdmF0");
  await panel.waitFor({ state: "detached" });

  d.engine.failing.set("chats.list", { reason: "signed-out" });
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  panel = await customise(page, chats);
  const failed = panel.getByRole("listitem").filter({ hasText: "Chats" });
  await failed.getByText("Your list didn't load. You can type it instead.").waitFor();
  await failed.getByPlaceholder("Add one").fill("Sam Ortiz");
  await failed.getByPlaceholder("Add one").press("Enter");
  assert.deepEqual(await failed.locator(".wi-chip").allInnerTexts(), ["Priya Shah", "Mum", "Sam Ortiz"]);
  assert.deepEqual(problems, []);
});

test("the newer version of a widget keeps the list id typed in the older one, now picked by name", { timeout: 120_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  const canvas = withIdeas(d);
  addSources(d, { whatsapp: false });
  d.tasks.add({ ...structuredClone(listTask), settings: { list: { kind: "text", label: "List ID, or ~default for My Tasks", value: "d29yay1zdHVkaW8t" } } } as unknown as Task);
  d.tasks.handle("task.run", { name: listTask.name });
  const old = d.canvases.addTile(tileOf(listTask.name, "tasks", "title", "Tasks") as never, {}, { origin: { from: "gallery", widget: "google-tasks-list", version: 1 } });
  d.canvases.place(canvas, old, { wide: { x: 0, y: 0, w: 4, h: 6 } });
  const { page, problems } = await device(t, d);
  await page.evaluate((tile) => void (location.hash = `#/ideas/google-tasks-list/replaces/${tile}`), old);
  const card = page.locator(".ideas");
  await card.getByRole("group", { name: "List" }).getByRole("button", { name: "List: Studio Haven" }).waitFor();
  await card.getByRole("button", { name: "Use the newer version" }).click();
  await until(() => new URL(page.url()).hash === "#/");
  const task = d.tasks.tasks.get(listTask.name) as unknown as { settings: { list: { kind: string; value: string; from: { account: string } } } };
  assert.deepEqual([task.settings.list.kind, task.settings.list.value, task.settings.list.from.account], ["choice", "d29yay1zdHVkaW8t", "acc-google-tasks"]);
  assert.deepEqual(problems, []);
});

test("screenshots of the picker in Discover and Customise, WhatsApp chats and a Google Tasks list", { timeout: 600_000 }, async (t) => {
  mkdirSync(SHOTS, { recursive: true });
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  const [chats, list] = withTiles(d);
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    const phone = width < 600;
    for (const surface of ["paper", "dark", "glass"] as const) {
      const { page, problems } = await device(t, d, { surface, viewport: { width, height }, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
      const at = (name: string) => `${SHOTS}/${name}-${width}-${surface}.png`;
      const open = async (button: Locator, search?: string) => {
        await button.scrollIntoViewIfNeeded();
        await button.click();
        if (search) await page.getByRole("searchbox", { name: "Search Chats" }).fill(search);
        await page.getByRole("listbox").waitFor();
        await page.waitForTimeout(300);
      };
      let ideas = await card(page, "Your chats on WhatsApp");
      await open(ideas.getByRole("group", { name: "Chats" }).getByRole("button", { name: "Add to Chats: Add one" }));
      await options(page).filter({ hasText: "Climbing crew" }).click();
      await open(ideas.getByRole("group", { name: "Chats" }).getByRole("button", { name: "Add to Chats: Add one" }), "s");
      await page.screenshot({ path: at("discover-whatsapp") });
      await page.keyboard.press("Escape");
      ideas = await card(page, "A list in Google Tasks");
      await open(ideas.getByRole("group", { name: "List" }).getByRole("button", { name: "List: My Tasks" }));
      await page.screenshot({ path: at("discover-google-tasks") });
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
      await page.getByRole("dialog", { name: "Discover" }).waitFor({ state: "detached" });

      let panel = await customise(page, chats, phone);
      await open(panel.getByRole("button", { name: "Add to Chats: Add one" }));
      await page.screenshot({ path: at("customise-whatsapp") });
      await page.keyboard.press("Escape");
      await panel.getByRole("button", { name: "Cancel" }).click();
      await panel.waitFor({ state: "detached" });
      panel = await customise(page, list, phone);
      await open(panel.getByRole("button", { name: /^List: / }));
      await page.screenshot({ path: at("customise-google-tasks") });
      await page.keyboard.press("Escape");
      await panel.getByRole("button", { name: "Cancel" }).click();
      assert.deepEqual(problems, []);
    }
  }
});
