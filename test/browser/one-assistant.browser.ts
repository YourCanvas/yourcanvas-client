import { itemsView } from "../support/tiles.ts";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import type { Conversation } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { Proposal, Task } from "../../src/lib/types.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { withIdeas } from "../support/ideas.ts";
import { onCanvas, openFromMenu, pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

const SOLID = "rgb(22, 26, 36)";
const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function setUp(t: TestContext, { lang = "en", signedIn = true, ...o }: BrowserContextOptions & { lang?: "en" | "nl"; signedIn?: boolean } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const canvas = withIdeas(door);
  if (signedIn) Object.assign(door.signIns.find((s) => s.harness === "claude code")!, { state: "present", kind: "subscription" });
  if (signedIn) door.assistants.setDefault("claude code");
  if (signedIn) door.assistants.choose("claude code", { model: "opus", effort: "high" });
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, colorScheme: "dark", locale: "en-US", ...o });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, door.pairingLink());
  if (lang === "nl") {
    await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
    await page.reload();
    await onCanvas(page);
  }
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor({ state: "attached" });
  return { door, page, problems, canvas };
}

const hash = (page: Page) => new URL(page.url()).hash;
const focused = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent?.trim());
const panel = (page: Page) => page.locator("#dock-panel");

const inbox: Task = {
  name: "new mail", kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-gmail", operation: "inbox.list", input: {} }] },
  accounts: ["acc-gmail"], when: { rrule: "FREQ=MINUTELY;INTERVAL=15", timeZone: "Europe/Amsterdam" },
};
const rows = itemsView({ step: "inbox", text: "from", small: "subject", limit: 3 });
function proposeTile(door: StandInFrontDoor, conversation: number, more: Partial<Proposal> = {}): Proposal {
  const run = door.conversations.answering(conversation).run;
  const p: Proposal = { id: 1, change: "new", name: "new mail", from: { task: `conversation ${conversation}`, run }, at: Date.now(), changedFields: null, flows: [],
    task: inbox, tile: { task: "new mail", view: rows }, ...more };
  door.conversations.proposal(p);
  door.conversations.part(conversation, { kind: "tool call", tool: "propose_task", engine: "assistant engine" });
  door.conversations.part(conversation, { kind: "proposal", proposal: p.id });
  return p;
}

const conversationsOf = (door: StandInFrontDoor) => ((door.conversations.handle("conversation.list", {}) as [number, { conversations: Conversation[] }])[1]).conversations;

async function openDock(page: Page, ask = "Ask your assistant") {
  await page.getByRole("button", { name: new RegExp(`^${ask}`) }).click();
  await until(() => /^#\/chat/.test(hash(page)));
}

async function ask(page: Page, door: StandInFrontDoor, text: string, message = "Your message") {
  await page.getByRole("textbox", { name: message }).fill(text);
  await page.keyboard.press("Enter");
  await until(() => door.conversations.sent.length > 0);
  await until(() => /^#\/chat\/\d+$/.test(hash(page)));
}

test("the whole flow in the one conversation: no switch, your assistant by model and effort, a suggestion, its steps ticked off, the proposal, Try it, on the canvas", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, canvas } = await setUp(t);
  const talks = door.conversations;
  await openDock(page);
  assert.equal(hash(page), "#/chat");
  const dock = page.getByRole("dialog", { name: "Your assistant", exact: true });
  assert.equal(await dock.getByRole("tab").count(), 0, "no Assistant | Build switch");
  const who = dock.locator(".dp-who");
  await until(async () => (await who.innerText()).replace(/\s+/g, " ") === "Your assistant Opus · high");
  assert.equal(await who.getAttribute("title"), "Your assistant: Opus · high");
  await dock.getByText("Ask something,").waitFor();
  const chips = dock.getByRole("region", { name: "Or put a widget on your canvas" });
  assert.deepEqual(await chips.getByRole("button").allTextContents(), ["New mail in my inbox", "The top posts of a subreddit", "The latest on my X timeline"]);

  await chips.getByRole("button", { name: "New mail in my inbox" }).click();
  await until(() => talks.sent.length === 1);
  assert.equal(talks.sent[0]!.text, "Make me a widget. New mail in my inbox.", "said as a widget, so the answer proposes one");
  assert.equal("for" in conversationsOf(door)[0]!, false);
  await until(() => hash(page) === "#/chat/1");
  await dock.getByRole("heading", { name: "Make me a widget. New mail in my inbox." }).waitFor();

  talks.part(1, { kind: "tool call", tool: "list_operations", engine: "connection engine" });
  talks.part(1, { kind: "tool call", tool: "run_read", engine: "connection engine", operation: "inbox.list", account: "acc-gmail" });
  await dock.locator(".work.going").waitFor();
  const p = proposeTile(door, 1);
  const steps = dock.locator(".answer > .dp-steps");
  await steps.waitFor();
  assert.equal(await dock.locator(".answer > .dp-steps li.busy").count(), 1, "the step under way turns");
  talks.part(1, { kind: "text", text: "I proposed a widget for your inbox. Try it below." });
  talks.finish(1);
  await dock.getByText("I proposed a widget for your inbox. Try it below.").waitFor();
  await until(async () => (await steps.locator("li.busy").count()) === 0);
  assert.deepEqual(await steps.locator("li").allTextContents(), ["Looking at what it may read and do", "Reading list inbox on Gmail", "Proposing a task"]);
  assert.equal(await dock.locator(".work").count(), 0, "no working line beside the steps");

  const card = dock.getByRole("region", { name: "Your assistant proposes “new mail”" });
  await card.getByRole("heading", { name: "Your assistant proposes “new mail”" }).waitFor();
  assert.equal(await card.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID);
  await card.getByText("It reads Gmail every 15 minutes, without AI. Building it used your AI.").waitFor();
  await page.waitForTimeout(400);
  await shot(page, "f1-widget-en-1440");
  await card.getByRole("button", { name: "Try it" }).click();
  await card.getByText("Jan de Vries").waitFor();
  assert.equal(talks.decided.at(-1)?.how, "run");
  await until(async () => (await focused(page)) === "Add to Morning");
  await card.getByRole("button", { name: "Add to Morning" }).click();
  await until(() => talks.decided.at(-1)?.how === "yes");
  assert.deepEqual(talks.decided.at(-1), { id: p.id, how: "yes", canvases: [canvas] });

  await until(() => hash(page) === "#/");
  await until(async () => (await focused(page))?.startsWith("Ask your assistant") ?? false);
  const tile = page.locator(".cv-tiles:not(.alone) .tile", { hasText: "Jan de Vries" });
  await tile.waitFor();
  assert.match(await tile.getAttribute("class") ?? "", /\blit\b/);
  await page.getByRole("status").filter({ hasText: "New widget on Morning." }).getByRole("button", { name: "Undo" }).waitFor();
  assert.deepEqual(door.tasks.ran, [], "the tile shows the try; nothing is read again");
  await openDock(page);
  await until(() => hash(page) === "#/chat/1");
  await dock.getByText("It's on Morning. From now on it refreshes on its own.").waitFor();
  assert.deepEqual(problems, []);
});

test("Undo takes the new widget and its task back; the conversation no longer says it is on the canvas", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await openDock(page);
  await ask(page, door, "My newest mail");
  proposeTile(door, 1);
  door.conversations.part(1, { kind: "text", text: "Here it is." });
  door.conversations.finish(1);
  const dock = panel(page);
  await dock.getByRole("button", { name: "Try it" }).click();
  await dock.getByRole("button", { name: "Add to Morning" }).click();
  const note = page.getByRole("status").filter({ hasText: "New widget on Morning." });
  await note.getByRole("button", { name: "Undo" }).click();
  await until(() => door.tasks.removed.includes("new mail"));
  await page.getByRole("status").filter({ hasText: "The widget and its task were removed." }).waitFor();
  assert.equal(door.canvases.tiles().some((x) => x.task === "new mail"), false);
  await openDock(page);
  await dock.getByText("Here it is.").waitFor();
  assert.equal(await dock.getByText("It's on Morning", { exact: false }).count(), 0);
  assert.deepEqual(problems, []);
});

test("a list widget just added is drawn on the canvas as it is after a reload: its ring of light changes nothing inside it", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await openDock(page);
  await ask(page, door, "My newest mail");
  proposeTile(door, 1);
  door.conversations.finish(1);
  await panel(page).getByRole("button", { name: "Try it" }).click();
  await panel(page).getByRole("button", { name: "Add to Morning" }).click();
  await until(() => hash(page) === "#/");
  const tile = page.locator(".cv-tiles:not(.alone) .tile", { hasText: "Jan de Vries" });
  await tile.waitFor();
  const drawn = () => tile.evaluate((el) => {
    const box = el.getBoundingClientRect(), at = (sel: string) => {
      const r = el.querySelector(sel)!.getBoundingClientRect();
      return [Math.round(r.left - box.left), Math.round(r.top - box.top), Math.round(r.width)];
    };
    const inside = [...el.querySelectorAll(".yc-it")].every((r) => { const b = r.getBoundingClientRect(); return b.left >= box.left && b.right <= box.right; });
    return { src: at(".yc-w-hd"), rows: at(".yc-w-bd .yc-list"), inside };
  });
  await page.waitForTimeout(1500);
  const landed = await drawn();
  assert.equal(landed.inside, true, JSON.stringify(landed));
  await page.reload();
  await tile.waitFor();
  await page.waitForTimeout(1500);
  assert.deepEqual(landed, await drawn());
  assert.deepEqual(problems, []);
});

test("a try still running when the panel closes shows its tile once it ends, opened again", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await openDock(page);
  await ask(page, door, "My newest mail");
  proposeTile(door, 1);
  door.conversations.finish(1);
  let release!: () => void;
  door.conversations.holding = new Promise<void>((r) => (release = r));
  const dock = panel(page);
  await dock.getByRole("button", { name: "Try it" }).click();
  await dock.getByText("Trying it once…").waitFor();
  await page.keyboard.press("Escape");
  await until(() => hash(page) === "#/");
  await openDock(page);
  await until(() => hash(page) === "#/chat/1");
  await dock.getByText("Trying it once…").waitFor();
  assert.equal(await dock.getByRole("button", { name: "Try it" }).isDisabled(), true, "not tried twice");
  release();
  await dock.getByText("Jan de Vries").waitFor();
  assert.equal(door.conversations.decided.filter((d) => d.how === "run").length, 1);
  assert.deepEqual(problems, []);
});

test("a proposal with flows: tried and added only through the trusted consent, with the flows exactly as shown", { timeout: 60_000 }, async (t) => {
  const { door, page, problems, canvas } = await setUp(t);
  const across: Task = { ...inbox, name: "reviews", what: { steps: [
    { id: "inbox", account: "acc-gmail", operation: "inbox.list", input: {} },
    { id: "posts", account: "acc-reddit", operation: "feed.list", input: { subreddit: { $item: "subject" } }, each: { $from: "inbox", items: "items", limit: 2 } },
  ] }, accounts: ["acc-gmail", "acc-reddit"] };
  const flows = [{ from: { account: "acc-gmail", operation: "inbox.list", path: "items[].subject" }, to: { account: "acc-reddit", operation: "feed.list", input: "subreddit" } }];
  await openDock(page);
  await ask(page, door, "Reviews of what I order");
  proposeTile(door, 1, { name: "reviews", task: across, flows, tile: { task: "reviews", view: rows } });
  door.conversations.finish(1);
  const dock = panel(page);
  await dock.getByRole("button", { name: "Try it" }).click();
  const consent = page.getByRole("dialog", { name: "What goes from one site to another" });
  await consent.waitFor();
  assert.equal(await consent.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID);
  assert.equal(door.conversations.decided.length, 0, "nothing is sent before the consent");
  await consent.getByRole("button", { name: "Accept and try it" }).click();
  await dock.getByText("Jan de Vries").waitFor();
  assert.deepEqual(door.conversations.decided.at(-1), { id: 1, how: "run", flows });
  await dock.getByRole("button", { name: "Add to Morning" }).click();
  await consent.waitFor();
  await consent.getByRole("button", { name: "Accept", exact: true }).click();
  await until(() => door.conversations.decided.at(-1)?.how === "yes");
  assert.deepEqual(door.conversations.decided.at(-1), { id: 1, how: "yes", flows, canvases: [canvas] });
  await until(() => hash(page) === "#/");
  assert.deepEqual(problems, []);
});

test("no default assistant (nothing signed in): no suggestions, the field shut, one line leads to Settings › Assistant; the head says only your assistant", { timeout: 60_000 }, async (t) => {
  const { page, problems } = await setUp(t, { signedIn: false });
  await openDock(page);
  const dock = page.getByRole("dialog", { name: "Your assistant", exact: true });
  await dock.getByText("Choose your assistant in Settings first.").waitFor();
  assert.equal(await dock.getByRole("region", { name: "Or put a widget on your canvas" }).count(), 0);
  assert.equal(await dock.getByRole("textbox", { name: "Your message" }).isDisabled(), true);
  assert.equal((await dock.locator(".dp-who").innerText()).trim(), "Your assistant");
  await dock.getByRole("link", { name: "Settings › Assistant" }).click();
  await until(() => hash(page) === "#/assistant");
  assert.deepEqual(problems, []);
});

test("every conversation is in the list, those started in Build too; an old #/build address opens the chat", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.conversations.handle("conversation.start", { harness: "claude code", title: "A widget with my unread mails" });
  door.conversations.handle("conversation.start", { harness: "claude code", title: "What does Jan want about the boiler?" });
  await page.evaluate(() => void (location.hash = "#/build/1"));
  await until(() => hash(page) === "#/chat/1");
  const dock = page.getByRole("dialog", { name: "Your assistant", exact: true });
  await dock.getByRole("heading", { name: "A widget with my unread mails" }).waitFor();
  await page.goBack();
  await until(() => hash(page) === "#/");
  await page.evaluate(() => void (location.hash = "#/build"));
  await until(() => hash(page) === "#/chat");
  await dock.getByRole("region", { name: "Recent conversations" }).waitFor();
  assert.deepEqual((await dock.locator(".talk-name").allTextContents()).sort(), ["A widget with my unread mails", "What does Jan want about the boiler?"]);
  door.conversations.handle("conversation.send", { id: 1, text: "My unread mail" });
  proposeTile(door, 1);
  door.conversations.finish(1);
  await page.keyboard.press("Escape");
  await openFromMenu(page, /^Approvals/);
  const row = page.locator(".yc-sheet", { hasText: "Tasks to accept" });
  await row.getByText("Comes with a widget. Add it in its conversation.").waitFor();
  await row.getByRole("link", { name: "Open the conversation" }).click();
  await until(() => hash(page) === "#/chat/1");
  await dock.getByRole("button", { name: "Try it" }).waitFor();
  await dock.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("dialog", { name: "Delete this conversation?" }).getByRole("button", { name: "Delete" }).click();
  await until(() => hash(page) === "#/chat");
  await dock.getByRole("button", { name: "Close", exact: true }).click();
  await until(() => hash(page).startsWith("#/approvals"));
  await row.getByText("Comes with a widget, which goes on your canvas when you accept it.").waitFor();
  assert.equal(await row.getByRole("link", { name: "Open the conversation" }).count(), 0);
  await row.getByRole("button", { name: "Try it" }).waitFor();
  await row.getByRole("button", { name: "Accept" }).waitFor();
  assert.deepEqual(problems, []);
});

test("a task with a tile proposed by a task's run is accepted on Approvals onto the canvas looked at last, in its first free room", { timeout: 60_000 }, async (t) => {
  const { door, page, problems, canvas } = await setUp(t);
  door.conversations.proposal({ id: 9, change: "new", name: "new mail", from: { task: "morning", run: 4 }, at: Date.now(), changedFields: null, flows: [],
    task: inbox, tile: { task: "new mail", view: rows } });
  await openFromMenu(page, /^Approvals/);
  const row = page.locator(".yc-sheet", { hasText: "Tasks to accept" });
  await row.getByText("Comes with a widget, which goes on your canvas when you accept it.").waitFor();
  assert.equal(await row.getByRole("link", { name: "Open the conversation" }).count(), 0);
  await row.getByRole("button", { name: "Accept" }).click();
  await until(() => door.conversations.decided.at(-1)?.how === "yes");
  assert.deepEqual(door.conversations.decided.at(-1), { id: 9, how: "yes", canvases: [canvas] });
  assert.deepEqual(problems, []);
});

test("in Dutch, by keyboard: Je assistent, a suggestion by Enter, the steps and the proposal in Dutch, Escape closes with the focus back on the dock", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { lang: "nl" });
  assert.match(await page.locator("#dock-open").innerText(), /of bouw een widget/);
  await page.locator("#dock-open").focus();
  await page.keyboard.press("Enter");
  await until(() => hash(page) === "#/chat");
  const dock = page.getByRole("dialog", { name: "Je assistent", exact: true });
  await until(async () => (await dock.locator(".dp-who").innerText()).replace(/\s+/g, " ") === "Je assistent Opus · high");
  const chips = dock.getByRole("region", { name: "Of zet een widget op je canvas" });
  await chips.getByRole("button", { name: "Nieuwe mail in mijn inbox" }).focus();
  await page.keyboard.press("Enter");
  await until(() => door.conversations.sent.length === 1);
  assert.equal(door.conversations.sent[0]!.text, "Maak een widget voor me. Nieuwe mail in mijn inbox.");
  door.conversations.part(1, { kind: "tool call", tool: "run_read", engine: "connection engine", operation: "inbox.list", account: "acc-gmail" });
  proposeTile(door, 1);
  door.conversations.finish(1);
  await dock.locator(".answer > .dp-steps li", { hasText: "Je inbox bekijken op Gmail" }).waitFor();
  const card = dock.getByRole("region", { name: "Je assistent stelt “new mail” voor" });
  await card.getByText("Hij leest Gmail elk kwartier, zonder AI. Voor het bouwen is je AI gebruikt.").waitFor();
  await card.getByRole("button", { name: "Probeer het" }).focus();
  await page.keyboard.press("Enter");
  await card.getByRole("button", { name: "Zet op Morning" }).waitFor();
  await page.keyboard.press("Escape");
  await until(() => hash(page) === "#/");
  await until(async () => (await focused(page))?.startsWith("Vraag je assistent") ?? false);
  assert.deepEqual(problems, []);
});

test("Escape the moment a try's result shows: the panel closes with the focus on the dock, and the result's Add does not reach for it", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await openDock(page);
  await ask(page, door, "Mail");
  proposeTile(door, 1);
  door.conversations.finish(1);
  const card = page.getByRole("region", { name: "Your assistant proposes “new mail”" });
  await card.getByRole("button", { name: "Try it" }).waitFor();
  await page.evaluate(() => {
    const w = window as unknown as { focusedTo: string[] };
    w.focusedTo = [];
    const focus = HTMLElement.prototype.focus;
    HTMLElement.prototype.focus = function (this: HTMLElement, o?: FocusOptions) {
      w.focusedTo.push(this.getAttribute("aria-label") || this.textContent!.trim());
      return focus.call(this, o);
    };
    const seen = new MutationObserver(() => {
      if (![...document.querySelectorAll<HTMLButtonElement>("#dock-panel button")].some((b) => b.textContent === "Add to Morning" && !b.disabled)) return;
      seen.disconnect();
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    seen.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  await card.getByRole("button", { name: "Try it" }).click();
  await until(() => hash(page) === "#/");
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  assert.match((await focused(page)) ?? "", /^Ask your assistant/);
  const to = await page.evaluate(() => (window as unknown as { focusedTo: string[] }).focusedTo);
  assert.deepEqual(to.slice(to.findIndex((x) => x.startsWith("Ask your assistant"))).filter((x) => !x.startsWith("Ask your assistant")), []);
  assert.deepEqual(problems, []);
});

test("with reduced motion nothing moves: the steps and the example", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { reducedMotion: "reduce" });
  await openDock(page);
  await ask(page, door, "Mail");
  door.conversations.part(1, { kind: "tool call", tool: "list_operations", engine: "connection engine" });
  proposeTile(door, 1);
  const busy = panel(page).locator(".dp-steps li.busy");
  await busy.waitFor();
  assert.equal(await busy.evaluate((el) => getComputedStyle(el, "::before").animationName), "none", "the spinner stands still");
  door.conversations.finish(1);
  await panel(page).getByRole("button", { name: "Try it" }).click();
  await panel(page).getByText("Jan de Vries").waitFor();
  assert.equal(await panel(page).locator(".dp-tile").evaluate((el) => getComputedStyle(el).animationName), "none");
  assert.deepEqual(problems, []);
});

const tooSmall = (page: Page) => page.evaluate(() => [...document.querySelectorAll("#dock-panel *")]
  .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()))
  .filter((el) => (el as HTMLElement).offsetHeight > 0)
  .filter((el) => parseFloat(getComputedStyle(el).fontSize) * (el.getBoundingClientRect().height / (el as HTMLElement).offsetHeight) < 11.9)
  .map((el) => el.textContent));

for (const [width, height] of [[1280, 800], [1440, 900]] as const) {
  test(`at ${width}×${height}: a widget tried in the conversation fits the window, the field in sight, with no word under 12px`, { timeout: 60_000 }, async (t) => {
    const { door, page, problems } = await setUp(t, { viewport: { width, height } });
    await openDock(page);
    assert.deepEqual(await tooSmall(page), [], "the start screen");
    await ask(page, door, "Mail");
    proposeTile(door, 1);
    door.conversations.part(1, { kind: "text", text: "Here it is." });
    door.conversations.finish(1);
    await panel(page).getByRole("button", { name: "Try it" }).click();
    await panel(page).getByRole("button", { name: "Add to Morning" }).waitFor();
    await page.waitForTimeout(700);
    const r = await panel(page).boundingBox();
    assert.ok(r && r.x >= 0 && r.y >= 0 && r.x + r.width <= width && r.y + r.height <= height, "inside the window");
    assert.deepEqual(await tooSmall(page), []);
    const f = await panel(page).locator(".talk-foot").boundingBox();
    assert.ok(f && r && f.y + f.height <= r.y + r.height, "the field inside the panel");
    assert.deepEqual(problems, []);
  });
}

for (const [lang, size] of [["en", 1440], ["nl", 1440], ["en", 390], ["nl", 390]] as const) {
  test(`the screens in ${lang} at ${size}: the head, the start screen, all conversations, a widget proposed`, { timeout: 90_000 }, async (t) => {
    const { door, page, problems } = await setUp(t, { lang, ...(size === 390 ? PHONE : {}) });
    const nl = lang === "nl";
    for (const title of ["Keep an eye on my inbox", "What does Jan want about the boiler?", "Train times to Utrecht on my canvas", "Will it rain on Saturday?", "Send the replies I promised"]) {
      door.conversations.handle("conversation.start", { harness: "claude code", title });
    }
    await openDock(page, nl ? "Vraag je assistent" : "Ask your assistant");
    const dock = page.getByRole("dialog", { name: nl ? "Je assistent" : "Your assistant", exact: true });
    await until(async () => (await dock.locator(".dp-who").innerText()).includes("Opus · high"));
    await dock.getByRole("region", { name: nl ? "Of zet een widget op je canvas" : "Or put a widget on your canvas" }).waitFor();
    const head = (await dock.locator(".dp-head").boundingBox())!;
    const whoBox = (await dock.locator(".dp-who").boundingBox())!;
    assert.ok(whoBox.y >= head.y && whoBox.y + whoBox.height <= head.y + head.height + 1, "your assistant inside the head");
    assert.ok(head.height <= 56, `the head is one row (${head.height})`);
    if (size === 390) {
      const back = (await dock.locator(".dp-back").boundingBox())!;
      assert.ok(back.x < whoBox.x && Math.abs(back.y + back.height / 2 - (whoBox.y + whoBox.height / 2)) < 4, "back on the left, your assistant on the right, on one line");
    }
    assert.equal(await dock.locator(".dp-who b").evaluate((el) => el.scrollWidth <= el.clientWidth), true, "your assistant, in full");
    await page.waitForTimeout(400);
    await shot(page, `f2-start-${lang}-${size}`);
    await dock.getByRole("link", { name: nl ? "Alle gesprekken (5)" : "All conversations (5)" }).click();
    await until(() => hash(page) === "#/chat/all");
    await page.waitForTimeout(300);
    await shot(page, `f3-all-${lang}-${size}`);
    await dock.getByRole("link", { name: nl ? "Terug" : "Back" }).first().click();
    await until(() => hash(page) === "#/chat");
    await ask(page, door, nl ? "Kun je een widget maken met mijn ongelezen mails?" : "Can you make me a widget with my unread mails?", nl ? "Je bericht" : "Your message");
    const id = Number(hash(page).split("/").at(-1));
    door.conversations.part(id, { kind: "tool call", tool: "list_operations", engine: "connection engine" });
    door.conversations.part(id, { kind: "tool call", tool: "run_read", engine: "connection engine", operation: "inbox.list", account: "acc-gmail" });
    proposeTile(door, id, { name: nl ? "Ongelezen mail" : "Unread mail" });
    door.conversations.finish(id);
    await dock.getByRole("button", { name: nl ? "Probeer het" : "Try it" }).waitFor();
    await page.waitForTimeout(500);
    await shot(page, `f1-widget-${lang}-${size}`);
    await dock.getByRole("button", { name: nl ? "Probeer het" : "Try it" }).click();
    await dock.getByText("Jan de Vries").waitFor();
    await page.waitForTimeout(500);
    await shot(page, `f1-tried-${lang}-${size}`);
    assert.deepEqual(problems, []);
  });
}
