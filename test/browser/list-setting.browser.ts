import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import type { Task } from "../../src/lib/types.ts";
import { galleryIndexOf, WIDGET_FILES } from "../../src/page/demo/widgets.ts";
import { switchOnOwn } from "../../src/page/demo/reads.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { withIdeas } from "../support/ideas.ts";
import { openFromMenu, pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { hold, rightClick } from "../support/widget-menu.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const WHATSAPP_CHATS = {
  format: 6,
  id: "whatsapp-chats",
  version: 1,
  group: "day",
  wall: "valley-cloud",
  name: "Your chats on WhatsApp",
  line: "The WhatsApp chats you choose, with their latest message. Every 30 minutes.",
  taskName: "Chosen WhatsApp chats of {account.whatsapp}",
  when: { rrule: "FREQ=MINUTELY;INTERVAL=30" },
  settings: {
    chats: {
      kind: "list",
      label: "Chat names, as in WhatsApp",
      pick: "Which chats should it follow?",
      max: 10,
      sample: ["Priya Shah", "Climbing crew", "Tom Becker"],
    },
  },
  steps: [
    { id: "chats", source: "whatsapp", operation: "chats.list", input: { limit: 60 } },
    { id: "picked", list: { from: [{ $from: "chats", items: "items" }], where: [{ field: "name", in: { $setting: "chats" } }], limit: 10 } },
  ],
  tile: {
    label: "Chats",
    sub: "{account.whatsapp}",
    view: {
      type: "repeat",
      items: { $from: "picked", path: "items" },
      fill: true,
      divide: true,
      more: "{n} more",
      empty: "No recent messages from them",
      item: { type: "text", role: "title", value: { $item: "name" }, lines: 1 },
    },
  },
  sample: {
    chats: { items: [{ name: "Priya Shah" }, { name: "Climbing crew" }, { name: "Tom Becker" }] },
    picked: { items: [{ name: "Priya Shah" }, { name: "Climbing crew" }, { name: "Tom Becker" }] },
  },
  i18n: {
    nl: {
      name: "Je chats op WhatsApp",
      line: "De WhatsApp-chats die je kiest, met het laatste bericht. Elk halfuur.",
      taskName: "Gekozen WhatsApp-chats van {account.whatsapp}",
      settings: { chats: { label: "Chatnamen, zoals in WhatsApp", pick: "Welke chats wil je volgen?" } },
      tile: { label: "Chats", texts: { "view.more": "nog {n}", "view.empty": "Geen recente berichten van ze" } },
    },
  },
};

function addWhatsApp(d: StandInFrontDoor) {
  const e = d.engine;
  const pkg = { id: "whatsapp", name: "WhatsApp", kind: "signed-in" as const, category: "social" as const, settings: { type: "object", properties: {} }, operations: ["chats.list"] };
  const op = {
    source: "whatsapp", id: "chats.list", title: "List chats", description: "Recent chats on WhatsApp.",
    effect: "read" as const, digest: "a".repeat(64), input: { type: "object" }, output: { type: "object" }, on: [] as string[], test: {},
  };
  e.packages.push(pkg);
  e.operations.push(op);
  e.catalogue.sources.push({ pkg, reads: [op] });
  const at = new Date(Date.now() - 3_600_000).toISOString();
  const acc = { id: "acc-whatsapp", source: "whatsapp", name: "Anna", settings: {}, addedAt: "2026-11-20T09:00:00.000Z", session: { state: "signed-in", since: at, evidence: { kind: "sign-in", at } } };
  e.accounts.push(acc as never);
  switchOnOwn(e.operations as never, { id: acc.id, source: "whatsapp" });
  d.gallery.answer = { ...d.gallery.answer, index: galleryIndexOf([...WIDGET_FILES, WHATSAPP_CHATS]) };
}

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
    localStorage.setItem("yourcanvas-tour", "seen");
    localStorage.setItem("yourcanvas-widget-menu-told", "seen");
  }, [lang, surface]);
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  return { page, problems };
}

const HOURLY = { rrule: "FREQ=HOURLY", timeZone: "Europe/Amsterdam" };
const parcelsTask = (max = 3) => ({
  name: "Parcels", kind: "fixed run", accounts: ["acc-gmail"], when: HOURLY, on: true,
  settings: {
    senders: { kind: "list", label: "Senders", max, value: ["Jan de Vries", "NS"] },
    leave: { kind: "list", label: "Leave out", value: [] },
  },
  what: {
    steps: [
      { id: "inbox", account: "acc-gmail", operation: "inbox.list", input: {} },
      { id: "kept", list: { from: [{ $from: "inbox", items: "items" }], where: [{ field: "from", contains: { $setting: "senders" } }, { not: { field: "subject", contains: { $setting: "leave" } } }], limit: 8 } },
    ],
  },
}) as unknown as Task;

const listTile = {
  task: "Parcels", label: "Parcels",
  view: { type: "repeat", items: { $from: "kept", path: "items" }, fill: true, divide: true, more: "{n} more", empty: "Nothing here", item: { type: "text", role: "title", lines: 1, value: { $item: "subject" } } },
};

const customise = async (page: Page, tile: number, word = "Customise", phone = false) => {
  const there = page.locator(`.tile[data-tile="${tile}"]`);
  await (await (phone ? hold(page, there) : rightClick(page, there))).getByRole("menuitem", { name: word }).click();
  return page.getByRole("dialog", { name: word });
};

test("Discover list setting without options: live draft enables Add, + button adds a chip, Enter, blur, dedupe, trim, and one-click Add with draft", { timeout: 120_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  withIdeas(d);
  addWhatsApp(d);

  const { page, problems } = await device(t, d);
  await openFromMenu(page, "Discover");
  const ideas = page.getByRole("dialog", { name: "Discover" });
  await ideas.waitFor();
  await ideas.getByRole("link", { name: "Your chats on WhatsApp" }).click();
  await ideas.getByRole("heading", { name: "Your chats on WhatsApp" }).waitFor();

  const group = ideas.getByRole("group", { name: "Chat names, as in WhatsApp" });
  const input = group.getByRole("textbox", { name: "Chat names, as in WhatsApp" });
  const plus = group.getByRole("button", { name: "Add to Chat names, as in WhatsApp" });
  const add = ideas.getByRole("button", { name: "Add to Morning" });

  assert.equal(await add.isDisabled(), true, "Add starts disabled while list is empty");
  assert.equal(await plus.isDisabled(), true, "+ starts disabled while box is empty");
  const plusBox = await plus.boundingBox();
  assert.ok(plusBox && plusBox.width >= 32 && plusBox.height >= 32, `+ target is >= 32px: ${JSON.stringify(plusBox)}`);

  await input.fill("Sam de Vries");
  assert.equal(await add.isDisabled(), false, "typed draft immediately enables Add");
  assert.equal(await plus.isDisabled(), false, "typed draft enables + button");
  assert.deepEqual(await group.locator(".wi-chip").allInnerTexts(), [], "draft is not rendered as a chip while typing");

  await input.fill("   ");
  assert.equal(await add.isDisabled(), true, "whitespace-only disables Add");
  assert.equal(await plus.isDisabled(), true, "whitespace-only disables +");

  await input.fill("Sam de Vries");
  await plus.click();
  assert.deepEqual(await group.locator(".wi-chip").allInnerTexts(), ["Sam de Vries"]);
  assert.equal(await input.inputValue(), "");
  assert.equal(await plus.isDisabled(), true);
  assert.equal(await add.isDisabled(), false, "committed chip keeps Add enabled");

  await input.fill("  Priya Shah  ");
  await input.press("Enter");
  assert.deepEqual(await group.locator(".wi-chip").allInnerTexts(), ["Sam de Vries", "Priya Shah"]);
  assert.equal(await input.inputValue(), "");

  await input.fill("Climbing crew");
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Add to Chat names, as in WhatsApp");
  const outlineStyle = await plus.evaluate((el) => getComputedStyle(el).outlineStyle);
  assert.notEqual(outlineStyle, "none", "+ has a visible focus outline on keyboard focus");
  await page.keyboard.press("Enter");
  assert.deepEqual(await group.locator(".wi-chip").allInnerTexts(), ["Sam de Vries", "Priya Shah", "Climbing crew"]);
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains("wi-add")), true, "focus returns to input after keyboard +");

  await input.fill("Sam Ortiz");
  await input.blur();
  assert.deepEqual(await group.locator(".wi-chip").allInnerTexts(), ["Sam de Vries", "Priya Shah", "Climbing crew", "Sam Ortiz"]);
  assert.equal(await input.inputValue(), "");

  await input.fill("Sam Ortiz");
  assert.deepEqual(await group.locator(".wi-chip").allInnerTexts(), ["Sam de Vries", "Priya Shah", "Climbing crew", "Sam Ortiz"]);
  await input.fill("");
  assert.deepEqual(await group.locator(".wi-chip").allInnerTexts(), ["Sam de Vries", "Priya Shah", "Climbing crew", "Sam Ortiz"], "clearing a duplicate draft keeps committed chip");
  await input.fill("Sam de Vries");
  await plus.click();
  assert.deepEqual(await group.locator(".wi-chip").allInnerTexts(), ["Sam de Vries", "Priya Shah", "Climbing crew", "Sam Ortiz"], "promoting duplicate does not duplicate chip");
  assert.equal(await input.inputValue(), "");

  await input.click();
  await input.fill("Tom Becker");
  await shot(page, "list-discover-whatsapp-en-1440");
  await add.click();
  await page.getByRole("status").filter({ hasText: "Your chats on WhatsApp is on Morning." }).waitFor();
  const saved = d.tasks.tasks.get("Chosen WhatsApp chats of Anna") as unknown as { settings: { chats: { value: string[] } } };
  assert.deepEqual(saved.settings.chats.value, ["Sam de Vries", "Priya Shah", "Climbing crew", "Sam Ortiz", "Tom Becker"]);
  assert.deepEqual(problems, []);
});

test("Customise list setting: live draft enables Save with debounced trial, full computed from committed count, blur & + & Dutch phone", { timeout: 120_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  const canvas = withIdeas(d, { added: ["gmail"] });
  d.tasks.add(structuredClone(parcelsTask(3)));
  d.tasks.handle("task.run", { name: "Parcels" });
  const tile = d.canvases.addTile(listTile as never);
  d.canvases.place(canvas, tile, { wide: { x: 0, y: 0, w: 4, h: 6 } });

  const { page, problems } = await device(t, d);
  const panel = await customise(page, tile);
  await panel.getByRole("heading", { name: "Settings" }).waitFor();

  const senders = panel.getByRole("listitem").filter({ hasText: "Senders" });
  const leave = panel.getByRole("listitem").filter({ hasText: "Leave out" });
  const save = panel.getByRole("button", { name: "Save" });
  assert.equal(await save.isDisabled(), true, "Save starts disabled");

  const sendersInput = senders.getByPlaceholder("Add one");
  const sendersPlus = senders.getByRole("button", { name: "Add to Senders" });
  await sendersInput.click();
  await sendersInput.pressSequentially("Studio Haven", { delay: 15 });
  assert.equal(await save.isDisabled(), false, "typing in list enables Save immediately");
  assert.equal(await sendersInput.isVisible(), true, "typing the last allowed item does not unmount the input");
  assert.equal(await sendersPlus.isVisible(), true, "+ stays visible while typing the last allowed item");
  assert.equal(await senders.getByText("3 is the most. Remove one to add another.").count(), 0, "fullNote waits until committed");
  assert.equal(await senders.locator(".wi-count").count(), 0, "full count badge waits until committed");
  assert.deepEqual(await senders.locator(".wi-chip").allInnerTexts(), ["Jan de Vries", "NS"]);

  await until(() => d.triedSettings.length === 1);
  await page.waitForTimeout(450);
  assert.equal(d.triedSettings.length, 1, "one debounced trial read for rapid typing");
  assert.deepEqual(d.triedSettings[0], { name: "Parcels", values: { senders: ["Jan de Vries", "NS", "Studio Haven"] } });

  await shot(page, "list-customise-en-1440");

  await sendersPlus.click();
  assert.deepEqual(await senders.locator(".wi-chip").allInnerTexts(), ["Jan de Vries", "NS", "Studio Haven"]);
  assert.equal(await sendersInput.count(), 0, "input unmounts once committed list is full");
  assert.equal(await sendersPlus.count(), 0, "+ unmounts once committed list is full");
  await senders.getByText("3 is the most. Remove one to add another.").waitFor();
  assert.equal(await senders.locator(".wi-count").innerText(), "3 of 3");
  await page.waitForTimeout(450);
  assert.equal(d.triedSettings.length, 1, "committing already-tried draft does not re-fire task.try");

  await senders.getByRole("button", { name: "Remove NS" }).click();
  await sendersInput.waitFor();
  assert.equal(await sendersPlus.isDisabled(), true);

  await leave.getByPlaceholder("Add one").fill("  Spam  ");
  await save.click();
  await panel.waitFor({ state: "detached" });
  assert.deepEqual(d.tasks.settingsSaved, [{ name: "Parcels", values: { senders: ["Jan de Vries", "Studio Haven"], leave: ["Spam"] } }]);
  assert.deepEqual(problems, []);
});

test("Dutch phone (390x844): Discover WhatsApp chats and Customise list + button targets and layout", { timeout: 120_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  const canvas = withIdeas(d, { added: ["gmail"] });
  addWhatsApp(d);
  d.tasks.add(structuredClone(parcelsTask(5)));
  d.tasks.handle("task.run", { name: "Parcels" });
  const tile = d.canvases.addTile(listTile as never);
  d.canvases.place(canvas, tile, { wide: { x: 0, y: 0, w: 4, h: 6 } });

  const { page, problems } = await device(t, d, { lang: "nl", surface: "paper", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  await page.evaluate(() => void (location.hash = "#/ideas"));
  const ideas = page.getByRole("dialog", { name: "Ontdekken" });
  await ideas.waitFor();
  await ideas.getByRole("link", { name: "Je chats op WhatsApp" }).click();
  await ideas.getByRole("heading", { name: "Je chats op WhatsApp" }).waitFor();
  const group = ideas.getByRole("group", { name: "Chatnamen, zoals in WhatsApp" });
  const input = group.getByRole("textbox", { name: "Chatnamen, zoals in WhatsApp" });
  const plus = group.getByRole("button", { name: "Toevoegen aan Chatnamen, zoals in WhatsApp" });
  const add = ideas.getByRole("button", { name: "Zet op Morning" });

  await input.fill("Sam de Vries");
  assert.equal(await add.isDisabled(), false);
  const plusBox = await plus.boundingBox();
  assert.ok(plusBox && plusBox.width >= 44 && plusBox.height >= 44, `phone Discover + target >= 44px: ${JSON.stringify(plusBox)}`);
  assert.ok(plusBox.x + plusBox.width <= 390, "Discover + stays inside viewport");
  await plus.click();
  await input.click();
  await input.fill("Priya Shah");
  await shot(page, "list-discover-whatsapp-nl-390");
  await page.keyboard.press("Escape");
  await ideas.waitFor({ state: "detached" });

  const panel = await customise(page, tile, "Aanpassen", true);
  const senders = panel.getByRole("listitem").filter({ hasText: "Senders" });
  const custPlus = senders.getByRole("button", { name: "Toevoegen aan Senders" });
  await senders.getByPlaceholder("Voeg er een toe").fill("Studio Haven");
  const [cBox, pBox] = [await custPlus.boundingBox(), await panel.boundingBox()];
  assert.ok(cBox && cBox.width >= 44 && cBox.height >= 44, `phone Customise + target >= 44px: ${JSON.stringify(cBox)}`);
  assert.ok(cBox && pBox && cBox.x + cBox.width <= pBox.x + pBox.width, "Customise + stays inside panel");
  await shot(page, "list-customise-nl-390");
  assert.deepEqual(problems, []);
});
