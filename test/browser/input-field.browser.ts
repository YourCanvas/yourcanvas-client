import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { canonical } from "@yourcanvas/protocol/canonical";
import type { Task } from "../../src/lib/types.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { shot } from "../support/shots.ts";
import { pairFromLink } from "../support/intro.ts";
import { rightClick } from "../support/widget-menu.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function device(t: TestContext, d: StandInFrontDoor, o: BrowserContextOptions & { lang?: "en" | "nl"; surface?: "glass" | "paper" } = {}) {
  const { lang = "en", surface = "glass", ...options } = o;
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", reducedMotion: "reduce", ...options });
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
  return { page, problems };
}

const task = (name: string): Task => ({ name, kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox.list" }] }, accounts: ["acc-1"], when: "by hand", on: true });
const ok = { at: Date.now() - 12 * 60_000, run: 4, problem: null, running: false, source: [{ account: "acc-1", source: "webmail", name: "anna@webmail.test" }] };
const DRAFT = "Hoi Sanne,\nja, zaterdag kan. Ik haal de taart om tien uur op.";
const result = (draft = DRAFT) => ({
  steps: {
    kept: { items: [{ id: "m1", from: "Sanne de Vries", subject: "Taart voor zaterdag", ai: { label: "waiting", text: draft } }] },
    hidden: { items: [{ id: "m2", from: "PostNL", subject: "Je pakket is onderweg", ai: { label: "skip", text: "A delivery notice, no question in it." } }] },
  },
});
const TILE = {
  task: "waiting", label: "Waiting on you",
  view: { type: "col", children: [
    { type: "repeat", items: { $from: "kept", path: "items" }, item: { type: "col", gap: "xs", tap: "open", children: [{ type: "text", role: "title", value: { $item: "subject" } }, { type: "text", role: "meta", value: { $item: "from" } }] } },
    { type: "text", role: "meta", parts: ["Hidden (", { count: { $from: "hidden", path: "items" } }, ")"], when: { on: { count: { $from: "hidden", path: "items" } }, is: { above: 0 } } },
  ] },
  detail: {
    view: { type: "col", children: [
      { type: "repeat", items: { $from: "kept", path: "items" }, item: { type: "text", role: "title", value: { $item: "subject" }, tap: "open" } },
      { type: "text", role: "kicker", value: "Hidden" },
      { type: "repeat", items: { $from: "hidden", path: "items" }, item: { type: "col", gap: "xs", children: [{ type: "text", role: "body", parts: [{ $item: "from" }, " · ", { $item: "subject" }] }, { type: "text", role: "meta", value: { $item: "ai.text" } }] } },
    ] },
    open: { read: { account: "acc-1", operation: "mail.open", input: { id: { $item: "id" } } }, view: { type: "col", gap: "md", children: [
      { type: "text", role: "body", value: { $open: "text" } },
      { type: "input", name: "reply", label: "Your reply", for: "action", value: { $item: "ai.text" }, lines: 5, most: 600 },
      { type: "input", name: "ask", label: "Ask for another draft", for: "ai" },
    ] } },
  },
  aside: { verb: "Save draft", act: { account: "acc-1", operation: "mail.reply.draft", input: { id: { $item: "id" }, body: { $input: "reply" } } }, back: ["subject"] },
};

async function morning(t: TestContext) {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  d.tasks.add(task("waiting"));
  d.engine.operations.push(
    { source: "webmail", id: "mail.open", title: "Open a mail", description: "One mail's whole text.", effect: "read", digest: "o".repeat(64), input: {}, output: {}, on: ["acc-1"], test: {} },
    { source: "webmail", id: "mail.reply.draft", title: "Save a reply as a draft", description: "A reply kept as a draft in its conversation.", effect: "action", digest: "r".repeat(64),
      input: { type: "object", properties: { id: { type: "string", title: "Conversation" }, body: { type: "string", title: "Your reply" } } }, output: {}, on: ["acc-1"], test: {} },
  );
  const c = d.canvases;
  const id = c.canvas({ name: "Morning", wall: { photo: "lake-mcdonald" } });
  const tile = c.addTile(TILE as never, { ...ok, json: result() });
  c.place(id, tile, "tall");
  c.reader = async (read) => ({ output: { text: read.input.id === "m1" ? "Hoi, kan ik zaterdag om tien uur de taart ophalen? Groet, Sanne" : "" } });
  c.asider = async (_tile, _item, input) => {
    const text = canonical(input);
    const action = d.engine.actions[0]!;
    const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
    const fields = canonical({ account: { id: "acc-1", source: "webmail", name: "anna@webmail.test" }, digest: "r".repeat(64), engine: "stand-in", expiresAt,
      inputSha256: createHash("sha256").update(text).digest("hex"), nonce: "n-draft", operation: "mail.reply.draft" });
    d.engine.actions.push({ ...action, id: "act-draft", status: "pending", operation: "mail.reply.draft", digest: "r".repeat(64), input: text, fields, expiresAt });
    d.engine.emit("action pending", { id: "act-draft", account: "acc-1", operation: "mail.reply.draft" });
    return { action: "act-draft", status: "pending" };
  };
  return { d, tile };
}

const openItem = async (page: Page, tile: number) => {
  await page.locator(`.tile[data-tile="${tile}"] .yc-it[data-key]`).first().click();
  const sheet = page.getByRole("dialog", { name: "Waiting on you" });
  const reply = sheet.getByRole("textbox", { name: "Your reply" });
  await reply.waitFor();
  return { sheet, reply };
};

test("a draft edited in the widget is saved only through the app's own approval, which shows exactly the typed text; the stand-in gets that text", { timeout: 120_000 }, async (t) => {
  const { d, tile } = await morning(t);
  const { page, problems } = await device(t, d);
  const row = page.locator(`.tile[data-tile="${tile}"] .yc-it[data-key]`).first();
  await row.waitFor();
  await page.waitForTimeout(600);
  const menu = await rightClick(page, row);
  assert.ok(!(await menu.getByRole("menuitem").allTextContents()).some((x) => x.includes("Save draft")), "never set aside from a menu: its text is typed in the item");
  await page.keyboard.press("Escape");

  const { sheet, reply } = await openItem(page, tile);
  assert.equal(await reply.inputValue(), DRAFT, "it starts with the AI's draft");
  assert.equal(await sheet.locator(".op-item-head").getByRole("button", { name: "Save draft" }).count(), 0, "one button, under the field");
  const save = sheet.locator("[data-input=reply]").getByRole("button", { name: "Save draft" });
  await reply.fill("");
  assert.equal(await save.isDisabled(), true, "nothing to save while the field is empty");
  const typed = "Hoi Sanne,\nja hoor, zaterdag om tien uur.\nGroet, Roy";
  await reply.pressSequentially(typed.replaceAll("\n", "\r"), { delay: 5 });
  await shot(page, "next-round-field-en-1440");
  await save.click();

  const card = page.getByRole("dialog", { name: "Approve this?" });
  await card.waitFor();
  const sent = card.getByRole("region", { name: "Exactly what it will do" });
  await sent.getByText("Groet, Roy", { exact: false }).waitFor();
  assert.equal((await sent.locator("dd").last().innerText()).trim(), typed, "exactly what was typed, line breaks and all");
  await shot(page, "next-round-approval-en-1440");
  assert.deepEqual(d.canvases.sent.filter((s) => s.command === "tile.aside").map((s) => s.input.typed), [{ reply: typed }]);
  await card.getByRole("button", { name: "Approve" }).click();
  await until(() => d.engine.actions.find((a) => a.id === "act-draft")?.approvedBy !== null);
  assert.equal(d.engine.actions.find((a) => a.id === "act-draft")!.input, canonical({ body: typed, id: "m1" }));
  assert.deepEqual(problems, []);
});

test("asking again in the item's own words re-asks the AI step: the field waits, then shows the new draft; typed text survives a redraw until then", { timeout: 120_000 }, async (t) => {
  const { d, tile } = await morning(t);
  let asked: string | undefined;
  d.canvases.againer = async (_t, _i, text) => {
    asked = text;
    await new Promise((r) => setTimeout(r, 600));
    return result("Ja, zaterdag om tien uur kan.");
  };
  const { page, problems } = await device(t, d, { lang: "nl", surface: "paper" });
  const { sheet, reply } = await openItem(page, tile);
  await reply.fill("Mijn eigen versie");
  const ask = sheet.getByRole("textbox", { name: "Ask for another draft" });
  await ask.fill("korter, en noem de tijd");
  await ask.press("Enter");
  const busy = sheet.locator("[data-input=ask]").getByRole("button", { name: "Bezig met vragen…" });
  await busy.waitFor();
  assert.equal(await busy.isDisabled(), true);
  assert.equal(await ask.isDisabled(), true, "the field waits too");
  assert.equal(await reply.inputValue(), "Mijn eigen versie", "drawn again while it waits, the typed text stays");
  await until(async () => (await reply.inputValue()) === "Ja, zaterdag om tien uur kan.");
  assert.equal(asked, "korter, en noem de tijd");
  assert.equal(await ask.inputValue(), "", "the ask is used once");
  await page.waitForTimeout(400);
  assert.equal(await sheet.locator(".op-fresh").count(), 0, "the list follows by itself, no banner");
  await shot(page, "next-round-again-nl-1440-paper");
  assert.deepEqual(problems, []);
});

test("the left-out items each show why; on a phone the field is full width, its text 16 px, and the keyboard reaches it", { timeout: 120_000 }, async (t) => {
  const { d, tile } = await morning(t);
  const { page, problems } = await device(t, d, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const hidden = page.locator(`.tile[data-tile="${tile}"]`).getByText("Hidden (1)");
  await hidden.waitFor();
  await page.locator(`.tile[data-tile="${tile}"] .yc-w-hd`).tap();
  const sheet = page.getByRole("dialog", { name: "Waiting on you" });
  await sheet.getByText("A delivery notice, no question in it.").waitFor();
  await sheet.locator(".op-list [data-key]").first().tap();
  const reply = sheet.getByRole("textbox", { name: "Your reply" });
  await reply.waitFor();
  const [box, pane] = [(await reply.boundingBox())!, (await sheet.locator(".op-open").boundingBox())!];
  assert.ok(box.width >= pane.width - 48, `full width: ${box.width} of ${pane.width}`);
  assert.equal(await reply.evaluate((el) => getComputedStyle(el).fontSize), "16px", "no zoom on focus");
  const go = sheet.locator("[data-input=reply]").getByRole("button", { name: "Save draft" });
  assert.ok((await go.boundingBox())!.height >= 32);
  await reply.focus();
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.textContent?.trim()), "Save draft");
  await shot(page, "next-round-field-en-390");
  assert.deepEqual(problems, []);
});
