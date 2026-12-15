import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import type { Proposal, Task } from "../../src/lib/types.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { withIdeas } from "../support/ideas.ts";
import { onCanvas, pairFromLink, settled } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { itemsView } from "../support/tiles.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";
import { CELLS, type Size } from "@yourcanvas/protocol/widget/grid";

const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function setUp(t: TestContext, { lang = "en", look = "glass", ...o }: BrowserContextOptions & { lang?: "en" | "nl"; look?: "glass" | "paper" } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const canvas = withIdeas(door);
  Object.assign(door.signIns.find((s) => s.harness === "claude code")!, { state: "present", kind: "subscription" });
  door.assistants.setDefault("claude code");
  door.assistants.choose("claude code", { model: "opus", effort: "high" });
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, colorScheme: "dark", locale: "en-US", ...o });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, door.pairingLink());
  await page.evaluate(([lang, look]) => {
    localStorage.setItem("yourcanvas-language", lang!);
    localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: look, tint: "wall" }));
  }, [lang, look]);
  await page.reload();
  await onCanvas(page);
  return { door, page, problems, canvas };
}

const landedAt = (door: StandInFrontDoor, tile: number) =>
  Object.fromEntries(Object.entries(door.canvases.placements().find((x) => x.tile === tile)!.places).map(([f, p]) => [f, { w: p.w, h: p.h }]));
const cellsOf = (size: Size) => Object.fromEntries(Object.entries(CELLS[size]).map(([f, c]) => [f, { w: c.w, h: c.h }]));

const hash = (page: Page) => new URL(page.url()).hash;
const panel = (page: Page) => page.locator("#dock-panel");

const inbox: Task = {
  name: "who waits", kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-gmail", operation: "inbox.list", input: {} }] },
  accounts: ["acc-gmail"], when: { rrule: "FREQ=MINUTELY;INTERVAL=15", timeZone: "Europe/Amsterdam" },
};
const people = itemsView({ step: "inbox", text: "from", small: "subject", limit: 3 });
const figure = { type: "col", gap: "xs", children: [{ type: "text", role: "figure", parts: [{ count: { $from: "inbox", path: "items" } }] }, { type: "text", role: "meta", value: "mails" }] };
const byTime = itemsView({ step: "inbox", text: "subject", small: "from", limit: 2 });
const OPTIONS: NonNullable<Proposal["options"]> = [
  { tile: { task: "who waits", label: "Waiting on you", view: people, size: "square" } as never, why: "Who wrote, and about what." },
  { tile: { task: "who waits", label: "Unread", view: figure, size: "wide" } as never, why: "How many wait, at a glance." },
  { tile: { task: "who waits", label: "By subject", view: byTime, size: "wide" } as never, why: "What each mail is about first." },
];

async function offered(page: Page, door: StandInFrontDoor, more: Partial<Proposal> = {}) {
  const talks = door.conversations;
  await page.getByRole("button", { name: /^Ask your assistant|^Vraag je assistent/ }).click();
  await until(() => /^#\/chat/.test(hash(page)));
  await page.getByRole("textbox", { name: /Your message|Je bericht/ }).fill("Show which clients are waiting on an answer from me.");
  await page.keyboard.press("Enter");
  await until(() => talks.sent.length === 1);
  await until(() => /^#\/chat\/\d+$/.test(hash(page)));
  const run = talks.answering(1).run;
  const p: Proposal = { id: 1, change: "new", name: "who waits", from: { task: "conversation 1", run }, at: Date.now(), changedFields: null, flows: [], task: inbox, tile: null, options: OPTIONS, ...more };
  talks.proposal(p);
  talks.part(1, { kind: "tool call", tool: "preview_widget", engine: "assistant engine" });
  talks.part(1, { kind: "tool call", tool: "propose_task", engine: "assistant engine" });
  talks.part(1, { kind: "text", text: "Three ways to keep an eye on them:" });
  talks.part(1, { kind: "proposal", proposal: p.id });
  talks.finish(1);
  return p;
}

for (const [lang, look, size] of [["en", "glass", "1440"], ["nl", "paper", "1440"], ["en", "paper", "390"], ["nl", "glass", "390"]] as const) {
  test(`three options, each drawn with what it reads at its size; the second added stands on the canvas; Not quite asks for three others (${lang}, ${look}, ${size})`, { timeout: 90_000 }, async (t) => {
    const phone = size === "390";
    const { door, page, problems, canvas } = await setUp(t, { lang, look, ...(phone ? PHONE : {}) });
    const nl = lang === "nl";
    const p = await offered(page, door);
    const talks = door.conversations;
    assert.equal(talks.sent[0]!.look, look, "the look you see goes with the message");
    if (!phone) await page.locator(".dp-wide").click();
    const card = panel(page).getByRole("region", { name: nl ? "Manieren om “who waits” te laten zien" : "Ways to show “who waits”" });
    await card.waitFor();
    await until(() => talks.decided.some((d) => d.id === p.id && d.how === "run"));
    const options = card.locator(".opt");
    await until(async () => (await options.count()) === 3);
    await card.getByText("Jan de Vries").first().waitFor();
    assert.deepEqual(await card.locator(".opt-why").allTextContents(), OPTIONS.map((o) => o.why));
    assert.deepEqual(await card.locator(".opt-name span").allTextContents(), nl ? ["Vierkant", "Breed", "Breed"] : ["Square", "Wide", "Wide"]);
    const sizes = await card.locator(".opt-tile .tile").evaluateAll((els) => els.map((el) => [Math.round(el.getBoundingClientRect().width), Math.round(el.getBoundingClientRect().height)]));
    assert.equal(sizes[0]![0], sizes[0]![1], JSON.stringify(sizes));
    assert.ok(sizes[1]![0] > sizes[1]![1] * 1.8, JSON.stringify(sizes));
    const lefts = await options.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().left)));
    if (phone) assert.equal(await card.locator(".opts[data-swipe]").count(), 1);
    else assert.ok(lefts[0]! < lefts[1]!, JSON.stringify(lefts));
    const clipped = await card.locator(".opt-why").evaluateAll((els) => els.filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1).length);
    assert.equal(clipped, 0);
    await shot(page, `f7-${lang}-${look}-${size}`);

    const add = options.nth(1).getByRole("button", { name: nl ? "Zet idee 2 op Morning" : "Add idea 2 to Morning" });
    if (phone) await add.scrollIntoViewIfNeeded();
    await add.click();
    await until(() => talks.decided.some((d) => d.how === "yes"));
    assert.deepEqual(talks.decided.find((d) => d.how === "yes"), { id: p.id, how: "yes", canvases: [canvas], option: 1 });
    await until(() => hash(page) === "#/");
    const made = door.canvases.tiles().find((x) => x.task === "who waits");
    assert.equal(made?.label, "Unread", "the option chosen");
    assert.deepEqual(landedAt(door, made!.id), cellsOf("wide"), "at the size the option names");
    await page.locator(".cv-tiles:not(.alone) .tile", { hasText: "Unread" }).waitFor();
    assert.deepEqual(problems, []);
  });
}

test("Not quite asks for three others in an ordinary message, while the assistant answers nothing", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await offered(page, door);
  const card = panel(page).getByRole("region", { name: "Ways to show “who waits”" });
  await card.getByText("Jan de Vries").first().waitFor();
  await card.getByRole("button", { name: "Not quite, show three more" }).click();
  await until(() => door.conversations.sent.length === 2);
  assert.equal(door.conversations.sent[1]!.text, "Not quite. Show me three other ideas for this widget.");
  await until(async () => await card.getByRole("button", { name: "Not quite, show three more" }).isDisabled());
  assert.deepEqual(problems, []);
});

test("a proposal with options that reads with your AI waits for Try them; before it, each option keeps its place without an empty state", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const p = await offered(page, door, { task: { ...inbox, kind: "one question", what: { ...inbox.what, prompt: "Who waits longest?" } } as Task });
  const card = panel(page).getByRole("region", { name: "Ways to show “who waits”" });
  await card.locator(".opt-wait").first().waitFor();
  assert.equal(await card.locator(".opt-wait").count(), 3);
  assert.equal(await card.getByText("No new mail").count(), 0, "no empty state it does not have");
  assert.equal(door.conversations.decided.length, 0, "nothing read by itself");
  await card.getByRole("button", { name: "Try them" }).click();
  await until(() => door.conversations.decided.some((d) => d.id === p.id && d.how === "run"));
  await until(async () => (await card.locator(".opt-wait").count()) === 0);
  await page.reload();
  await card.locator(".opt").first().waitFor();
  await until(async () => (await card.getByRole("button", { name: /^Add idea \d to Morning$/ }).count()) === 3);
  assert.equal(await card.locator(".opt-wait").count(), 0);
  assert.equal(door.conversations.decided.filter((d) => d.how === "run").length, 1);
  assert.deepEqual(problems, []);
});

function ideas(door: StandInFrontDoor, widget: number) {
  const talks = door.conversations;
  const m = talks.suggest(1, widget);
  const base: Omit<Proposal, "id" | "suggestion"> = { change: "change", name: "who waits", from: { task: "conversation 1", run: m.run }, at: Date.now(), changedFields: ["what"], flows: [], widget,
    task: inbox, tile: { task: "who waits", label: "Waiting on you", view: byTime } };
  const made = [
    { id: 11, suggestion: { title: "Show who waits longest first", why: "Each mail by when it came in" } },
    { id: 12, suggestion: { title: "Count them", why: "One number for how many wait" } },
  ].map((x) => ({ ...base, ...x }) as Proposal);
  talks.part(1, { kind: "tool call", tool: "suggest_changes", engine: "assistant engine" });
  talks.part(1, { kind: "text", text: "Added “Waiting on you” to Morning." });
  for (const p of made) {
    talks.proposal(p);
    talks.part(1, { kind: "proposal", proposal: p.id });
  }
  talks.finish(1);
  return made;
}

for (const [lang, look, size] of [["en", "glass", "1440"], ["nl", "paper", "390"]] as const) {
  test(`the turn after adding is the assistant's: its ideas, one tried as a preview and used, never applied by itself (${lang}, ${look}, ${size})`, { timeout: 90_000 }, async (t) => {
    const phone = size === "390";
    const nl = lang === "nl";
    const { door, page, problems, canvas } = await setUp(t, { lang, look, ...(phone ? PHONE : {}) });
    const widget = door.canvases.addTile({ task: "who waits", label: "Waiting on you", view: people });
    door.canvases.place(canvas, widget, { wide: { x: 0, y: 10, w: 4, h: 4 }, medium: { x: 0, y: 10, w: 6, h: 6 }, narrow: { x: 0, y: 10, w: 8, h: 4 } });
    door.assistantEvent({ id: "placed", type: "canvas changed", at: Date.now(), data: { canvas, removed: false } });
    await offered(page, door);
    const made = ideas(door, widget);
    const dock = panel(page);
    await dock.getByText("Added “Waiting on you” to Morning.").waitFor();
    assert.equal(await dock.getByText("The person said yes", { exact: false }).count(), 0);
    assert.equal(await dock.locator(".said").count(), 1, "only the person's own message");
    assert.equal(await dock.getByText("suggest_changes", { exact: false }).count(), 0);
    await dock.getByText(nl ? "Ideeën voor deze widget" : "Ideas for this widget").waitFor();
    const idea = dock.getByRole("region", { name: made[0]!.suggestion!.title });
    await idea.getByText(made[0]!.suggestion!.why).waitFor();
    assert.equal(await dock.locator(".idea").count(), 2);
    await shot(page, `f8-${lang}-${look}-${size}`);
    assert.equal(door.conversations.decided.length > 0 && door.conversations.decided.some((d) => d.id === made[0]!.id), false, "never applied by itself");

    await idea.getByRole("button", { name: nl ? "Probeer het" : "Try it" }).click();
    await until(() => door.conversations.decided.some((d) => d.id === made[0]!.id && d.how === "run"));
    const preview = idea.locator(".opt-tile .tile");
    await preview.waitFor();
    await settled(page);
    const box = () => preview.evaluate((el) => [Math.round(el.getBoundingClientRect().width), Math.round(el.getBoundingClientRect().height)]);
    await until(async () => { const [w, h] = await box(); return phone ? w! > 2 * h! : w === h; }).catch(async (e) => assert.fail(`${e}: ${await box()}`));
    await until(async () => (await page.evaluate(() => document.activeElement?.textContent)) === (nl ? "Gebruik dit" : "Use this"));
    await idea.getByText("Boiler service on Thursday").waitFor();
    await shot(page, `f8-${lang}-${look}-${size}-tried`);
    await idea.getByRole("button", { name: nl ? "Gebruik dit" : "Use this" }).click();
    await until(() => door.conversations.decided.some((d) => d.id === made[0]!.id && d.how === "yes"));
    assert.deepEqual(door.conversations.decided.find((d) => d.id === made[0]!.id && d.how === "yes"), { id: made[0]!.id, how: "yes" });
    await dock.getByText(nl ? "Klaar. Je widget heeft het nu." : "Done. Your widget has it now.").waitFor();
    assert.equal(await dock.locator(".idea").count(), 1, "the other idea stays");
    assert.deepEqual(problems, []);
  });
}

const APPROVALS = {
  en: {
    idea: "Each mail by when it came in. It changes a widget on your canvas when you accept it.", change: "A change to “who waits”",
    options: "Comes with 3 widgets to choose from. You pick one when you accept it.", row: (name: string) => `A new task, “${name}”`,
    accept: "Accept", which: "Which one do you want on your canvas?", add: "Add idea 3 to your canvas", tryIt: "Try it",
    parts: ["Waiting for you", "Tasks", "Earlier"], actions: "Actions to approve", look: "Look at it", settled: "Sent",
  },
  nl: {
    idea: "Each mail by when it came in. Dit verandert een widget op je canvas als je het accepteert.", change: "Een wijziging aan “who waits”",
    options: "Komt met 3 widgets om uit te kiezen. Je kiest er een als je accepteert.", row: (name: string) => `Een nieuwe taak, “${name}”`,
    accept: "Accepteren", which: "Welke wil je op je canvas?", add: "Zet idee 3 op je canvas", tryIt: "Probeer het",
    parts: ["Wacht op jou", "Taken", "Eerder"], actions: "Acties om goed te keuren", look: "Bekijken", settled: "Verstuurd",
  },
};

for (const [lang, look, size] of [["en", "glass", "1440"], ["nl", "glass", "1440"], ["nl", "paper", "1440"], ["nl", "glass", "390"], ["nl", "paper", "390"]] as const) {
  test(`Approvals: an idea is its title and why; a proposal with options whose conversation is gone asks which one, and adds the one chosen; in the chosen language (${lang}, ${look}, ${size})`, { timeout: 60_000 }, async (t) => {
    const phone = size === "390";
    const w = APPROVALS[lang];
    const { door, page, problems, canvas } = await setUp(t, { lang, look, ...(phone ? PHONE : {}) });
    const widget = door.canvases.addTile({ task: "who waits", label: "Waiting on you", view: people });
    door.canvases.place(canvas, widget, "square");
    for (const p of [
      { id: 21, change: "new", name: "who waits", from: { task: "conversation 9", run: 3 }, at: Date.now(), changedFields: null, flows: [], task: inbox, tile: null, options: OPTIONS },
      { id: 22, change: "change", name: "who waits", from: { task: "conversation 9", run: 4 }, at: Date.now(), changedFields: ["what"], flows: [], widget, task: inbox,
        tile: { task: "who waits", view: byTime }, suggestion: { title: "Show who waits longest first", why: "Each mail by when it came in" } },
    ] as Proposal[]) door.conversations.proposal(p);
    door.engine.actions.push({ ...door.engine.actions[0]!, id: "act-2", status: "done", askedAt: new Date(Date.now() - 3 * 3_600_000).toISOString() });
    await page.evaluate(() => (location.hash = "#/approvals"));
    await page.reload();
    const sheet = page.locator(".sheet-approvals");
    await sheet.getByText(w.actions).waitFor();
    await sheet.getByRole("button", { name: w.look }).waitFor();
    assert.deepEqual(await sheet.locator(".srail nav a > span:first-child").allTextContents(), w.parts);
    assert.equal(await sheet.locator(".en-mark, .view[lang], .step-what[lang]").count(), 0, "no part marked English");
    if (phone) {
      const nav = sheet.locator(".srail nav");
      const fade = () => nav.evaluate((n) => ({ more: n.scrollWidth - n.clientWidth - n.scrollLeft > 1, mask: getComputedStyle(n).maskImage !== "none" }));
      await until(async () => !(await fade()).mask);
      await page.setViewportSize({ width: 320, height: 844 });
      await until(async () => (await fade()).mask);
      assert.deepEqual(await fade(), { more: true, mask: true });
      await nav.evaluate((n) => void (n.scrollLeft = n.scrollWidth));
      await until(async () => !(await fade()).mask);
      assert.deepEqual(await fade(), { more: false, mask: false }, "scrolled to its end: nothing more, no fade");
      await nav.evaluate((n) => void (n.scrollLeft = 0));
      const over = await nav.evaluate((n) => n.scrollWidth - n.clientWidth);
      await page.setViewportSize({ width: 320 + over - 16, height: 844 });
      await until(async () => !(await fade()).mask);
      await page.setViewportSize({ width: 320, height: 844 });
      await until(async () => (await fade()).mask);
      await page.setViewportSize({ width: 390, height: 844 });
    }
    const step = await sheet.locator(".step-what").first().textContent();
    assert.ok(step?.endsWith(lang === "nl" ? " op anna@gmail.com" : " on anna@gmail.com"), `a step in the language: ${step}`);
    await shot(page, `f1-approvals-${lang}-${look}-${size}`);
    await page.evaluate(() => (location.hash = "#/approvals/earlier"));
    await sheet.getByText(w.settled, { exact: true }).waitFor();
    await shot(page, `f1-approvals-earlier-${lang}-${look}-${size}`);
    await page.evaluate(() => (location.hash = "#/approvals/tasks"));
    const tasks = page.locator("#approvals-tasks");
    await tasks.getByText("Show who waits longest first").waitFor();
    await tasks.getByText(w.idea).waitFor();
    assert.equal(await tasks.getByText(w.change).count(), 0, "the idea's title, not the change's");
    await tasks.getByText(w.options).waitFor();
    await shot(page, `f1-approvals-tasks-${lang}-${look}-${size}`);
    const row = tasks.locator(".yc-sheet-row", { hasText: w.row("who waits") });
    await row.getByRole("button", { name: w.accept, exact: true }).click();
    const dialog = page.getByRole("dialog", { name: w.which });
    await dialog.waitFor();
    assert.deepEqual(await dialog.locator(".opt-why").allTextContents(), OPTIONS.map((o) => o.why));
    await shot(page, `f1-approvals-which-one-${lang}-${look}-${size}`);
    await dialog.getByRole("button", { name: w.add }).click();
    await until(() => door.conversations.decided.some((d) => d.id === 21 && d.how === "yes"));
    assert.deepEqual(door.conversations.decided.find((d) => d.id === 21), { id: 21, how: "yes", canvases: [canvas], option: 2 });
    await dialog.waitFor({ state: "detached" });
    const chosen = door.canvases.tiles().find((x) => x.task === "who waits" && x.id !== widget);
    assert.equal(chosen?.label, "By subject");
    assert.deepEqual(landedAt(door, chosen!.id), cellsOf("wide"), "at the size the option names");

    door.conversations.proposal({ id: 23, change: "new", name: "who waits 2", from: { task: "conversation 9", run: 5 }, at: Date.now(), changedFields: null, flows: [], task: { ...inbox, name: "who waits 2" }, tile: null, options: OPTIONS });
    await page.evaluate(() => (location.hash = "#/approvals"));
    await page.evaluate(() => (location.hash = "#/approvals/tasks"));
    const second = tasks.locator(".yc-sheet-row", { hasText: w.row("who waits 2") });
    await second.getByRole("button", { name: w.tryIt }).click();
    await dialog.waitFor();
    await dialog.getByText("Jan de Vries").first().waitFor();
    assert.equal(await dialog.locator(".result, pre").count(), 0, "no raw read data");
    await shot(page, `f1-approvals-tried-options-${lang}-${look}-${size}`);
    assert.deepEqual(problems, []);
  });
}
