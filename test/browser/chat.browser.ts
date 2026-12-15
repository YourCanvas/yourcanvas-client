import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { figureView, headView, itemsView, steps, textView } from "../support/tiles.ts";
import { builtClient } from "../support/build.ts";
import { pairFromLink } from "../support/intro.ts";
import { testDir, until } from "../support/dir.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";
import { withIdeas } from "../support/ideas.ts";
import type { Task } from "../../src/lib/types.ts";
import { shot } from "../support/shots.ts";

const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
const SOLID = "rgb(22, 26, 36)";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function chatting(t: TestContext, o: BrowserContextOptions = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const canvas = withIdeas(door);
  Object.assign(door.signIns.find((s) => s.harness === "claude code")!, { state: "present", kind: "subscription" });
  door.assistants.setDefault("claude code");
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, colorScheme: "dark", ...o });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, door.pairingLink());
  await page.getByRole("button", { name: /^Ask your assistant/ }).click();
  await page.getByRole("dialog", { name: "Assistant" }).getByRole("textbox", { name: "Your message" }).waitFor();
  return { door, page, problems, canvas };
}

async function start(page: Page, door: StandInFrontDoor, text: string) {
  await page.getByRole("textbox", { name: "Your message" }).fill(text);
  await page.keyboard.press("Enter");
  await until(() => door.conversations.sent.length > 0);
  await until(() => /^#\/chat\/\d+$/.test(new URL(page.url()).hash));
}

test("a conversation: on the default assistant, Enter sends, the answer as it is written, its approval's row, stop and delete", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await chatting(t);
  const talks = door.conversations;
  assert.equal(new URL(page.url()).hash, "#/chat", "the dock opens the chat at its address");

  await page.locator(".dp-who", { hasText: "Your assistant" }).waitFor();
  assert.equal(await page.locator(".dp-who small").count(), 0);
  assert.equal(await page.locator(".dp-who").getAttribute("title"), null);
  assert.equal(await page.getByRole("radio").count(), 0);

  const field = page.getByRole("textbox", { name: "Your message" });
  await field.click();
  await page.keyboard.type("What does Bert want?");
  await page.keyboard.press("Shift+Enter");
  await page.keyboard.type("Be short.");
  assert.equal(await field.inputValue(), "What does Bert want?\nBe short.");
  await page.keyboard.press("Enter");
  await until(() => talks.sent.length === 1);
  assert.deepEqual(talks.sent, [{ conversation: 1, text: "What does Bert want?\nBe short.", canvas: 1, look: "glass", timeZone: ZONE }], "with the canvas you see");
  await until(() => new URL(page.url()).hash === "#/chat/1");
  await page.getByRole("heading", { name: "What does Bert want?", level: 2 }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "What does Bert want?", level: 2 }).getAttribute("title"), "What does Bert want?");
  assert.equal(await page.locator(".dp-who small").count(), 0);
  await page.locator(".work-line", { hasText: "Getting ready" }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Stop the answer" }).isVisible(), true);

  talks.part(1, { kind: "tool call", tool: "run_read", engine: "connection engine", operation: "inbox", account: "acc-1" });
  await page.getByText("Reading the inbox on Webmail").waitFor();
  talks.part(1, { kind: "tool call", tool: "Bash" });
  await page.getByText("Running a command in its own workspace").waitFor();
  talks.part(1, { kind: "text", text: "Bert asks for <b>two</b> things:\n\n- the time\n- the [place](https://maps.test/a)" });
  const answer = page.locator(".answer").first();
  await answer.getByText("the place (https://maps.test/a)").waitFor();
  assert.equal(await answer.locator("li").count(), 2);
  assert.equal(await answer.locator("b, a").count(), 0, "no markup from an answer, no link to click");
  await answer.getByText("Bert asks for <b>two</b> things:").waitFor();
  assert.equal(await page.getByText("Bash").count(), 0, "never a tool's name");

  const approvals = page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: /^Approvals/ });
  const count = () => approvals.locator(".menu-count").count();
  talks.part(1, { kind: "tool call", tool: "ask_action", engine: "connection engine", operation: "send", account: "acc-1" });
  talks.approval({ id: "act-1", run: talks.answering(1).run, account: "acc-1", operation: "send", expiresAt: Date.now() + 15 * 60_000, status: "pending", askedAt: Date.now(), statusAt: Date.now() });
  talks.part(1, { kind: "action", action: "act-1" });
  const card = page.getByRole("group", { name: "Approve this?" });
  await card.getByText("See you at ten.").waitFor();
  assert.equal(await card.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID);
  await until(async () => (await approvals.getAttribute("aria-label")) === "Approvals: An action is waiting for your approval");
  await card.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByText("Approved. Sending it now.", { exact: true }).waitFor();
  assert.equal(await card.count(), 0, "once approved the card gives way to what becomes of it");
  await until(async () => (await count()) === 0);

  const reminder: Task = { name: "bert reminder", kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox", input: {} }] },
    accounts: ["acc-1"], when: { rrule: "FREQ=HOURLY;INTERVAL=1", timeZone: ZONE } };
  talks.proposal({ id: 9, change: "new", name: "bert reminder", from: { task: "conversation 1", run: talks.answering(1).run }, at: Date.now(), changedFields: null, tile: null, flows: [], task: reminder });
  talks.part(1, { kind: "proposal", proposal: 9 });
  const offer = page.getByRole("region", { name: "A new task, “bert reminder”" });
  await offer.getByText("Refreshes every hour, without AI.").waitFor();
  assert.ok(await offer.evaluate((el) => el.classList.contains("yc-trusted")), "the app's own trusted card, as for a widget");
  assert.equal(await offer.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID);
  assert.equal(await page.getByRole("link", { name: "Look at it" }).count(), 0, "accepted here, not only in Approvals");
  await until(async () => (await approvals.getAttribute("aria-label")) === "Approvals: A task is waiting to be accepted");
  await page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: "Sources" }).click();
  await page.getByRole("dialog", { name: "Sources" }).getByRole("heading", { name: "Your sources", exact: true }).waitFor();
  await until(async () => (await offer.count()) === 0);
  await page.keyboard.press("Escape");
  await offer.waitFor();
  assert.equal(new URL(page.url()).hash, "#/chat/1", "the dock opens again on the conversation open last");
  await offer.getByRole("button", { name: "Accept", exact: true }).click();
  await page.getByText("This proposal has been handled.").waitFor();
  assert.deepEqual(talks.decided.at(-1), { id: 9, how: "yes" }, "the engine's own yes for this proposal, no chat message");
  assert.equal(talks.sent.length, 1, "nothing said in the chat");
  await until(async () => (await count()) === 0);
  talks.proposal({ id: 10, change: "off", name: "morning mail", from: { task: "conversation 1", run: talks.answering(1).run }, at: Date.now(), changedFields: null, tile: null, flows: [] });
  talks.part(1, { kind: "proposal", proposal: 10 });
  const off = page.getByRole("region", { name: "Switch “morning mail” off" });
  await off.getByRole("button", { name: "Decline", exact: true }).click();
  await until(async () => (await off.count()) === 0);
  assert.deepEqual(talks.decided.at(-1), { id: 10, how: "no" });
  assert.equal(await page.getByText("This proposal has been handled.").count(), 2);

  talks.part(1, { kind: "text", text: "Done: I asked to send Bert the time." });
  talks.finish(1);
  await page.getByRole("button", { name: "Send", exact: true }).waitFor();
  assert.equal(await page.locator(".end", { hasNotText: "This proposal has been handled." }).count(), 0, "a done answer needs no end line");

  await field.fill("And the place?");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Stop the answer" }).click();
  await page.getByText("You stopped this answer.").waitFor();
  assert.equal(talks.cancelled.length, 1);

  await field.fill("Once more");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Stop the answer" }).waitFor();
  talks.finish(1, { kind: "sign in again" });
  await page.getByText("Claude Code is signed out, so it could not answer.").waitFor();
  assert.equal(await page.getByRole("link", { name: "Sign in again" }).getAttribute("href"), "#/assistant");

  await page.getByRole("link", { name: "Your conversations" }).click();
  await until(() => new URL(page.url()).hash === "#/chat/all");
  const listed = page.locator(".talks .talk-row", { hasText: "What does Bert want?" });
  await listed.locator(".talk-at").getByText(/^\d{1,2}:\d{2}/).waitFor();
  await listed.click();

  const remove = async () => {
    await page.getByRole("dialog", { name: "Assistant" }).getByRole("button", { name: "Delete", exact: true }).click();
  };
  await remove();
  const confirm = page.getByRole("dialog", { name: "Delete this conversation?" });
  await confirm.getByRole("button", { name: "Keep it" }).click();
  assert.equal(new URL(page.url()).hash, "#/chat/1");
  await remove();
  await confirm.getByRole("button", { name: "Delete" }).click();
  await until(() => new URL(page.url()).hash === "#/chat");
  await page.getByText("Ask something, or get something done.").waitFor();
  await until(async () => (await page.locator(".talks").count()) === 0);
  assert.deepEqual(problems, []);
});

test("a read that came back signed out, then the person signs in again: the idle conversation goes on by itself, once, with the app's fixed message", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await chatting(t);
  const talks = door.conversations;
  await start(page, door, "What is new in my mail?");
  const id = talks.sent[0]!.conversation;
  talks.part(id, { kind: "tool call", tool: "run_read", engine: "connection engine", operation: "inbox", account: "acc-gmail" });
  door.engine.setSession("acc-gmail", "signed-out", "read");
  talks.part(id, { kind: "text", text: "Gmail is signed out. Sign in again, then I'll go on." });
  talks.finish(id);
  await page.getByText("Gmail is signed out. Sign in again, then I'll go on.").waitFor();
  await page.waitForTimeout(300);
  assert.equal(talks.sent.length, 1, "nothing goes on before the sign-in");
  const at = new Date().toISOString();
  door.engine.setSession("acc-gmail", "signed-in", "sign-in");
  door.engine.emit("sign-in state", { id: "sign-7", source: "gmail", account: "acc-gmail", state: "signed in", startedAt: at, endedAt: at });
  await until(() => talks.sent.length === 2);
  assert.deepEqual(talks.sent[1], { conversation: id, text: "I signed in to Gmail (anna@gmail.com). Go on.", canvas: 1, look: "glass", timeZone: ZONE });
  await page.locator(".said", { hasText: "I signed in to Gmail (anna@gmail.com). Go on." }).waitFor();
  talks.part(id, { kind: "text", text: "You have two new mails." });
  talks.finish(id);
  await page.getByText("You have two new mails.").waitFor();
  await page.waitForTimeout(500);
  assert.equal(talks.sent.length, 2, "once per sign-in");
  assert.deepEqual(problems, []);
});

test("after a lost connection the conversation catches up from the stream and its stored messages, each part once", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await chatting(t);
  const talks = door.conversations;
  await page.getByRole("textbox", { name: "Your message" }).fill("Tell me three things.");
  await page.keyboard.press("Enter");
  await until(() => talks.sent.length === 1);
  talks.part(1, { kind: "text", text: "First thing." });
  await page.getByText("First thing.").waitFor();

  door.flags.unreachable = true;
  door.endAssistantStreams();
  await page.waitForTimeout(400);
  talks.part(1, { kind: "text", text: "Second thing." });
  talks.part(1, { kind: "tool call", tool: "Read" });
  talks.part(1, { kind: "text", text: "Third thing." });
  talks.finish(1);
  door.flags.unreachable = false;

  await page.getByText("Third thing.", { exact: true }).waitFor({ timeout: 15_000 });
  await page.getByRole("button", { name: "Send", exact: true }).waitFor();
  await page.locator(".work-line").click();
  for (const text of ["First thing.", "Second thing.", "Third thing.", "Reading a file in its own workspace"]) {
    assert.equal(await page.getByText(text, { exact: true }).count(), 1, text);
  }
  const reopened = door.engine.seen.filter((s) => s.url.startsWith("/assistant/events?after="));
  assert.ok(reopened.length >= 1, "the stream reopened from its after point");
  assert.deepEqual(problems, []);
});

test("the sample conversation: a step line, a waiting approval and a finished answer with a short list", { timeout: 60_000 }, async (t) => {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await page.goto(`${door.address}/client/demo.html#/chat/7`);
  await page.locator(".work-line").first().click();
  await page.getByText("Reading the inbox on Gmail").waitFor();
  assert.equal(await page.locator(".answer").first().locator(".yc-chat-text li").count(), 2);
  await page.getByRole("group", { name: "Approve this?" }).getByText("jan@verhuurutrecht.nl").waitFor();
  await page.goto(`${door.address}/client/demo.html#/chat/6`);
  await page.getByText("A new task, “train news”").waitFor();
  await page.getByRole("textbox", { name: "Your message" }).fill("And on Sunday?");
  await page.keyboard.press("Enter");
  await page.getByText("what it does, one line per step").waitFor();
  assert.deepEqual(problems, []);
  assert.equal(door.devices.length, 0, "the sample data pairs nothing");
});

test("a conversation opens with your last question in view (UX-22): at the foot where that keeps it, else with the question at the top", { timeout: 60_000 }, async (t) => {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport, locale: "en-US" });
    t.after(() => context.close());
    const page = await context.newPage();
    await page.goto(`${door.address}/client/demo.html#/chat/11`);
    const said = page.locator(".turn > .said").last();
    await said.waitFor();
    await page.waitForTimeout(800);
    const [question, box] = await Promise.all([said.boundingBox(), page.locator(".turns-box").boundingBox()]);
    assert.ok(question!.y >= box!.y - 0.5 && question!.y >= 0, `${viewport.width}: the question whole in view: ${JSON.stringify([question, box])}`);
  }
});

test("in Dutch the dock speaks Dutch in both its views: the list, a conversation, its field and its dates; the engine's own words stay its own", { timeout: 60_000 }, async (t) => {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await page.addInitScript(() => localStorage.setItem("yourcanvas-language", "nl"));
  const english = /\b(Conversations|Recent conversations|All conversations|Your conversations|New conversation|Delete|Write to your assistant|answering now|Ask something|You:)/;
  const dock = page.getByRole("dialog", { name: "Assistent" });
  await page.goto(`${door.address}/client/demo.html#/chat`);
  await dock.getByRole("heading", { name: "Laatste gesprekken" }).waitFor();
  await dock.getByText("Vraag iets, of laat iets doen.").waitFor();
  await dock.getByRole("link", { name: /^Alle gesprekken \(\d+\)$/ }).waitFor();
  await until(async () => (await dock.getByRole("textbox", { name: "Je bericht" }).getAttribute("placeholder")) === "Schrijf je assistent");
  await dock.getByRole("link", { name: /^Alle gesprekken/ }).click();
  await dock.getByRole("heading", { name: "Je gesprekken" }).waitFor();
  const ends = await dock.locator(".talks .talk-at").allTextContents();
  assert.ok(ends.length > 2 && ends.every((e) => !/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun|Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b/.test(e)), JSON.stringify(ends));
  assert.doesNotMatch(await dock.innerText(), english);
  await page.goto(`${door.address}/client/demo.html#/chat/7`);
  await dock.getByRole("link", { name: "Je gesprekken" }).waitFor();
  await dock.getByRole("link", { name: "Nieuw gesprek" }).waitFor();
  await dock.getByRole("button", { name: "Verwijderen" }).waitFor();
  await dock.locator(".work-line").first().click();
  await dock.getByText("op Gmail", { exact: false }).first().waitFor();
  await dock.getByRole("group", { name: "Dit goedkeuren?" }).getByRole("button", { name: "Goedkeuren" }).waitFor();
  assert.doesNotMatch(await dock.innerText(), english);
  await dock.getByRole("button", { name: "Verwijderen" }).click();
  await page.getByRole("dialog", { name: "Dit gesprek verwijderen?" }).getByRole("button", { name: "Laten staan" }).click();
  assert.deepEqual(problems, []);
});

test("a question as a card: numbered, the recommended one first and marked; a number key sends that choice; words of your own; answered, the question and your answer", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await chatting(t);
  const talks = door.conversations;
  await start(page, door, "Cancel my gym membership");
  talks.part(1, { kind: "text", text: "I found two in your mail." });
  talks.part(1, { kind: "question", question: "Which one do you want to cancel?", choices: ["Pulse Fitness", "Waterfront Pool"], recommended: true });
  const card = page.locator(".qa");
  await card.getByText("Which one do you want to cancel?").waitFor();
  await until(async () => (await page.locator("#yc-status").textContent())?.startsWith("A question from your assistant. Which one do you want to cancel?") === true);
  assert.deepEqual(await card.locator(".qo li:not(.oth) button > span").allTextContents(), ["Pulse Fitness", "Waterfront Pool"], "the recommended one first");
  assert.deepEqual(await card.locator(".qo kbd").allTextContents(), ["1", "2", "3"], "numbered, words of your own last");
  assert.equal(await card.locator(".qo button").first().locator("em").textContent(), "Recommended");
  await card.locator(".qo button").first().dispatchEvent("click");
  assert.equal(talks.sent.length, 1, "not while it answers");
  talks.finish(1);
  await until(() => page.evaluate(() => document.activeElement?.closest(".qa") !== null && document.activeElement?.tagName === "BUTTON"));
  await page.keyboard.press("2");
  await until(() => talks.sent.length === 2);
  assert.deepEqual(talks.sent[1], { conversation: 1, text: "Waterfront Pool", canvas: 1, look: "glass", timeZone: ZONE });
  await card.locator(".qa-ans").getByText("Waterfront Pool").waitFor();
  assert.equal(await card.locator(".qa-ans kbd").textContent(), "2");
  assert.equal(await card.locator(".qo").count(), 0);
  assert.equal(await page.locator(".said", { hasText: "Waterfront Pool" }).count(), 0);
  talks.part(1, { kind: "question", question: "From when?", choices: ["Now", "At the end of the month"], recommended: false });
  talks.finish(1);
  const second = page.locator(".qa").last();
  await second.getByText("From when?").waitFor();
  assert.equal(await second.locator("em").count(), 0, "none recommended, none marked");
  await until(() => second.locator(".qo button").first().evaluate((el) => el === document.activeElement));
  await page.keyboard.press("3");
  assert.equal(await second.getByRole("textbox", { name: "Your own answer" }).evaluate((el) => el === document.activeElement), true);
  await second.getByRole("textbox", { name: "Your own answer" }).fill("After the summer");
  await page.keyboard.press("Enter");
  await until(() => talks.sent.length === 3);
  assert.equal(talks.sent[2]!.text, "After the summer");
  await second.locator(".qa-ans").getByText("After the summer").waitFor();
  assert.equal(await page.locator("#yc-status").textContent().then((x) => (x ?? "").includes("Which one")), false, "the first is not said again");
  assert.deepEqual(problems, []);
});

test("busy: what it does now with its seconds, live and after a reload, and each step with its own", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await chatting(t);
  const talks = door.conversations;
  await start(page, door, "What changed since this morning?");
  const line = page.locator(".work-line");
  await line.getByText("Getting ready").waitFor();
  talks.part(1, { kind: "tool call", tool: "run_read", engine: "connection engine", operation: "inbox", account: "acc-gmail" });
  await line.locator(".lbl", { hasText: "Reading the inbox on anna@gmail.com" }).or(line.locator(".lbl", { hasText: "Reading" })).first().waitFor();
  const first = Number((await line.locator(".sec").textContent())!.replace(/\D/g, ""));
  await page.waitForTimeout(3100);
  const later = Number((await line.locator(".sec").textContent())!.replace(/\D/g, ""));
  assert.ok(later >= first + 2, `the seconds go on: ${first}, ${later}`);
  assert.match((await line.getAttribute("aria-label"))!, /, \d+ seconds$/);
  talks.part(1, { kind: "tool call", tool: "Grep" });
  talks.part(1, { kind: "text", text: "Two new mails." });
  talks.finish(1);
  await line.getByText(/^Worked for \d+ s$/).waitFor();
  assert.equal(await line.locator(".sec").count(), 0);
  const steps = async () => {
    await page.locator(".work-line").click();
    const list = page.locator(".work-steps");
    await list.getByText(/^Started at /).waitFor();
    assert.equal(await list.locator("li").count(), 3);
    assert.match(await list.locator("li").nth(1).innerText(), /^Reading .*\s+\d+ s$/);
    assert.match(await list.locator("li").nth(2).innerText(), /^Searching its own workspace\s+\d+ s$/);
    assert.equal(await page.locator(".work-line").getAttribute("aria-expanded"), "true");
  };
  await steps();
  await page.reload();
  await page.locator(".work-line").getByText(/^Worked for \d+ s$/).waitFor();
  await steps();
  assert.deepEqual(problems, []);
});

test("waiting its turn on a phone, in English and in Dutch: the line whole beside its seconds, in Dutch words", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await chatting(t, { viewport: { width: 390, height: 844 } });
  const talks = door.conversations;
  await start(page, door, "Who waits on me?");
  talks.queued(talks.answering(1).run);
  for (const [lang, words, seconds] of [["en", "Waiting its turn at Claude Code", "seconds?"], ["nl", "Wacht op zijn beurt bij Claude Code", "seconden?"]]) {
    await page.evaluate((l) => localStorage.setItem("yourcanvas-language", l), lang);
    await page.reload();
    const line = page.locator(".work-line .lbl", { hasText: words });
    await line.waitFor();
    assert.equal(await line.evaluate((el) => el.scrollWidth <= el.clientWidth), true, `not cut: ${words}`);
    assert.match((await page.locator(".work-line").getAttribute("aria-label"))!, new RegExp(`^${words}, \\d+ ${seconds}$`));
  }
  assert.deepEqual(problems, []);
});

test("approving where it was asked: the card of Approvals, Approve and Decline; Approvals keeps the count; afterwards the state with the engine's sentence, untranslated in Dutch", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await chatting(t);
  const talks = door.conversations;
  await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
  await page.reload();
  await page.getByRole("dialog", { name: "Assistent" }).waitFor();
  await page.getByRole("textbox", { name: "Je bericht" }).fill("Stuur Bert de tijd");
  await page.keyboard.press("Enter");
  await until(() => talks.sent.length === 1);
  talks.approval({ id: "act-1", run: talks.answering(1).run, account: "acc-1", operation: "send", expiresAt: Date.now() + 15 * 60_000, status: "pending", askedAt: Date.now(), statusAt: Date.now() });
  talks.part(1, { kind: "text", text: "Ik heb het antwoord geschreven." });
  talks.part(1, { kind: "action", action: "act-1" });
  talks.finish(1, { kind: "waiting for you", actions: ["act-1"] });
  const card = page.getByRole("group", { name: "Dit goedkeuren?" });
  await card.getByText("See you at ten.").waitFor();
  for (const words of ["Wat", "Waar", "Tijd over", "Precies wat er verstuurd wordt"]) await card.getByText(words, { exact: true }).first().waitFor();
  assert.equal(await page.locator(".answer > *").last().getAttribute("class"), "asked-card yc-trusted");
  const approvals = page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: /^Goedkeuringen/ });
  await until(async () => (await approvals.locator(".menu-count").textContent()) === "1");
  await card.getByRole("button", { name: "Afkeuren" }).click();
  const after = page.getByRole("group", { name: "Gestopt of afgekeurd" });
  await after.getByText("Je hebt het afgewezen, dus er is niets verstuurd.").waitFor();
  assert.equal(await after.locator(".outcome-sentence").getAttribute("lang"), null);
  assert.equal(await card.count(), 0);
  await until(async () => (await approvals.locator(".menu-count").count()) === 0);
  assert.equal(door.engine.actions.find((a) => a.id === "act-1")!.status, "denied");
  assert.deepEqual(problems, []);
});

test("a draft asks in its own words: what it will do and that nothing is sent, each field by its title; afterwards and in Approvals never “Sent”", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await chatting(t);
  const op = door.engine.operations.find((o) => o.id === "send")!;
  delete op.sendsOut;
  op.title = "Reply as a draft";
  (op.input as { properties: Record<string, Record<string, unknown>> }).properties.to!.title = "Reply to";
  await page.reload();
  await page.getByRole("dialog", { name: "Assistant" }).getByRole("textbox", { name: "Your message" }).waitFor();
  const talks = door.conversations;
  await start(page, door, "Draft a reply to Bert");
  talks.approval({ id: "act-1", run: talks.answering(1).run, account: "acc-1", operation: "send", expiresAt: Date.now() + 15 * 60_000, status: "pending", askedAt: Date.now(), statusAt: Date.now() });
  talks.part(1, { kind: "action", action: "act-1" });
  const card = page.getByRole("group", { name: "Approve this?" });
  await card.getByText("See you at ten.").waitFor();
  await card.getByText("Exactly what it will do", { exact: true }).waitFor();
  await card.getByText("Approving does this once, exactly as shown. It sends nothing to anyone. Nothing happens if you decline it or let the time run out.").waitFor();
  assert.deepEqual(await card.locator(".sent-fields dt").allTextContents(), ["Reply to", "Subject", "Body"], "titles, else the key in words");
  assert.equal(await card.getByText(/will be sent|sends it/).count(), 0);
  await card.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByText("Approved. Doing it now.", { exact: true }).waitFor();
  door.engine.actions.push({ ...door.engine.actions[0]!, id: "act-done", status: "done", askedAt: new Date().toISOString() });
  door.engine.emit("action pending", { id: "act-1", account: "acc-1", operation: "send" });
  await page.evaluate(() => void (location.hash = "#/approvals/earlier"));
  const earlier = page.getByRole("dialog", { name: "Approvals" });
  await earlier.getByRole("heading", { name: "Earlier", level: 1 }).waitFor();
  await until(async () => (await earlier.locator(".yc-sheet-sub").allTextContents()).includes("Done. Nothing was sent"));
  assert.ok(!(await earlier.locator(".yc-sheet-sub").allTextContents()).includes("Sent"));
  assert.deepEqual(problems, []);
});

test("an action of a source no one reviewed that does not say whether it reaches others asks as one that does: never “Nothing is sent”", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await chatting(t);
  const op = door.engine.operations.find((o) => o.id === "send")!;
  delete op.sendsOut;
  door.engine.packages.find((p) => p.id === op.source)!.imported = true;
  await page.reload();
  await page.getByRole("dialog", { name: "Assistant" }).getByRole("textbox", { name: "Your message" }).waitFor();
  const talks = door.conversations;
  await start(page, door, "Tidy my inbox");
  talks.approval({ id: "act-1", run: talks.answering(1).run, account: "acc-1", operation: "send", expiresAt: Date.now() + 15 * 60_000, status: "pending", askedAt: Date.now(), statusAt: Date.now() });
  talks.part(1, { kind: "action", action: "act-1" });
  const card = page.getByRole("group", { name: "Approve this?" });
  await card.getByText("See you at ten.").waitFor();
  await card.getByText("Exactly what will be sent", { exact: true }).waitFor();
  await card.getByText("Approving sends it once, exactly as shown. Nothing is sent if you decline it or let the time run out.").waitFor();
  assert.equal(await card.getByText(/sends nothing to anyone/).count(), 0);
  assert.deepEqual(problems, []);
});

test("the four states afterwards, each with its sign and its sentence by the action's status, on sample data in both languages", { timeout: 60_000 }, async (t) => {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  for (const lang of ["en", "nl"] as const) {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
    t.after(() => context.close());
    const page = await context.newPage();
    await page.addInitScript((l) => localStorage.setItem("yourcanvas-language", l), lang);
    await page.goto(`${door.address}/client/demo.html#/chat/9`);
    const states = lang === "en" ? ["Done", "Didn't work", "Not sure", "Stopped or declined"] : ["Gedaan", "Niet gelukt", "Niet zeker", "Gestopt of afgekeurd"];
    const sentences = lang === "en"
      ? ["It went through. The site showed it.", "It didn't work, and nothing was sent.", "It may not have gone through. Look on the site before you ask again.", "You declined it, so nothing was sent."]
      : ["Het is gelukt. De site liet het zien.", "Het lukte niet, en er is niets verstuurd.", "Het is misschien niet doorgekomen. Kijk op de site voor je het opnieuw vraagt.", "Je hebt het afgewezen, dus er is niets verstuurd."];
    await page.locator(".outcome").nth(3).waitFor();
    for (const [i, state] of states.entries()) {
      const o = page.locator(".outcome").nth(i);
      assert.equal(await o.getAttribute("aria-label"), state);
      assert.equal(await o.locator(".outcome-sentence").textContent(), sentences[i]);
      assert.equal(await o.locator(".ico svg").count(), 1, "its sign");
    }
  }
});

test("an answer that grows as it is written stays the same bubble; it follows the foot only when you were already there", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await chatting(t);
  const talks = door.conversations;
  await start(page, door, "Tell me what came in this week");
  talks.part(1, { kind: "tool call", tool: "run_read", engine: "connection engine", operation: "inbox", account: "acc-1" });
  talks.grow(1, "Here is the week.");
  const bubble = page.locator(".answer .yc-chat-text").first();
  await bubble.getByText("Here is the week.").waitFor();
  await bubble.evaluate((el) => ((el as HTMLElement & { mark?: boolean }).mark = true));
  const box = page.locator(".turns-box");
  const foot = () => box.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop);
  for (let i = 1; i <= 30; i++) {
    talks.grow(1, `\n\nDay ${i}. A mail from the school about the trip, and one from the landlord.`);
    await bubble.getByText(`Day ${i}.`).waitFor();
  }
  assert.equal(await bubble.evaluate((el) => (el as HTMLElement & { mark?: boolean }).mark), true, "the same bubble, never drawn anew");
  assert.equal(await page.locator(".answer .yc-chat-text").count(), 1, "one text, grown in place");
  await until(async () => (await foot()) <= 1);

  await box.evaluate((el) => (el.scrollTop = 0, el.dispatchEvent(new Event("scroll"))));
  const top = await box.evaluate((el) => el.scrollTop);
  for (let i = 31; i <= 34; i++) {
    talks.grow(1, `\n\nDay ${i}. Nothing new.`);
    await bubble.getByText(`Day ${i}.`).waitFor();
  }
  assert.equal(await box.evaluate((el) => el.scrollTop), top, "scrolled up to read: it stays where you are");
  await box.evaluate((el) => (el.scrollTop = el.scrollHeight, el.dispatchEvent(new Event("scroll"))));
  talks.grow(1, "\n\nThat is all.");
  await bubble.getByText("That is all.").waitFor();
  await until(async () => (await foot()) <= 1);
  assert.deepEqual(problems, []);
});

const inbox: Task = {
  name: "new mail", kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-gmail", operation: "inbox.list", input: {} }] },
  accounts: ["acc-gmail"], when: { rrule: "FREQ=MINUTELY;INTERVAL=15", timeZone: "Europe/Amsterdam" },
};

test("a widget in the conversation: Try it first, as the builder; then its example with real values on a piece of the wall, the canvas shown chosen, or others; Show it opens where it went", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await chatting(t);
  const weekend = door.canvases.canvas({ name: "Weekend", wall: { colour: "#335577" } });
  await page.reload();
  await page.getByRole("dialog", { name: "Assistant" }).getByRole("textbox", { name: "Your message" }).waitFor();
  const talks = door.conversations;
  await start(page, door, "Show my new mail on the canvas");
  const run = talks.answering(1).run;
  talks.proposal({ id: 3, change: "new", name: "new mail", from: { task: "conversation 1", run }, at: Date.now(), changedFields: null, flows: [], task: inbox,
    tile: { task: "new mail", view: itemsView({ step: "inbox", text: "from", limit: 3 }) } });
  talks.part(1, { kind: "proposal", proposal: 3 });
  talks.part(1, { kind: "text", text: "I proposed a widget." });
  talks.finish(1);
  const card = page.locator(".widget-card");
  const example = card.getByRole("figure", { name: "An example of “new mail” on your wall" });
  await example.waitFor();
  assert.match((await card.locator(".dp-preview").getAttribute("style"))!, /denali/, "a piece of the canvas shown's wall");
  await card.getByText("It reads Gmail every 15 minutes, without AI.", { exact: false }).waitFor();
  assert.equal(await example.getByText("Jan de Vries").count(), 0, "empty before a try");
  await card.getByText("Try it to fill it with what it reads.", { exact: true }).waitFor();
  assert.equal(await card.getByRole("button", { name: /^Add to/ }).count(), 0);
  assert.equal(await card.getByRole("group", { name: "Add to" }).count(), 0);
  door.tasks.failing.set("new mail", { kind: "sign in again" });
  await card.getByRole("button", { name: "Try it" }).click();
  await card.getByRole("alert").filter({ hasText: "The try didn't work. An account under Sources is signed out." }).waitFor();
  assert.equal(talks.decided.at(-1)?.how, "run");
  assert.equal(await card.getByRole("button", { name: /^Add to/ }).count(), 0);
  door.tasks.failing.delete("new mail");
  await card.getByRole("button", { name: "Try again" }).click();
  await example.getByText("Jan de Vries").waitFor();
  assert.equal(await card.getByText("Try it to fill it with what it reads.").count(), 0);
  assert.equal(await card.getByRole("alert").count(), 0);
  assert.equal(await card.getByRole("button", { name: /^Try/ }).count(), 0);
  const on = card.getByRole("group", { name: "Add to" });
  assert.equal(await on.getByRole("button", { name: "Morning" }).getAttribute("aria-pressed"), "true", "the canvas shown");
  assert.equal(await on.getByRole("button", { name: "Weekend" }).getAttribute("aria-pressed"), "false");
  await card.getByRole("button", { name: "Add to Morning" }).waitFor();
  await on.getByRole("button", { name: "Weekend" }).click();
  await card.getByRole("button", { name: "Add to 2 canvases" }).waitFor();
  await on.getByRole("button", { name: "Morning" }).click();
  await card.getByRole("button", { name: "Add to Weekend" }).click();
  await until(() => new URL(page.url()).hash === "#/");
  await page.getByRole("heading", { level: 1, name: "Weekend" }).waitFor({ state: "attached" });
  await page.getByRole("status").filter({ hasText: "New widget on Weekend." }).getByRole("button", { name: "Undo" }).waitFor();
  assert.deepEqual(talks.decided.filter((d) => d.how === "yes"), [{ id: 3, how: "yes", canvases: [weekend] }]);
  assert.deepEqual(door.tasks.ran, []);
  await page.evaluate(() => void (location.hash = "#/chat/1"));
  await page.getByText("It's on Weekend. From now on it refreshes on its own.").waitFor();
  await page.getByRole("button", { name: "Show it" }).click();
  await until(() => new URL(page.url()).hash === "#/");
  await page.getByRole("heading", { level: 1, name: "Weekend" }).waitFor({ state: "attached" });
  assert.deepEqual(problems, []);
});

test("a widget it proposes is drawn at the size it comes at: wide, tall, and square where it names none", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await chatting(t);
  const talks = door.conversations;
  await start(page, door, "Show my new mail on the canvas");
  const run = talks.answering(1).run;
  for (const [id, size] of [[3, "wide"], [4, "tall"], [5, undefined]] as const) {
    talks.proposal({ id, change: "new", name: `new mail ${id}`, from: { task: "conversation 1", run }, at: Date.now(), changedFields: null, flows: [], task: { ...inbox, name: `new mail ${id}` },
      tile: { task: `new mail ${id}`, view: itemsView({ step: "inbox", text: "from", limit: 3 }), ...(size ? { size } : {}) } });
    talks.part(1, { kind: "proposal", proposal: id });
  }
  talks.finish(1);
  const tiles = page.locator(".widget-card .dp-preview .tile");
  const ratios = () => tiles.evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return Math.round((r.width / r.height) * 100) / 100; }));
  await until(async () => {
    const [wide, tall, square] = await ratios();
    return wide! > 2 && tall! < 0.5 && square === 1;
  }).catch(async (e) => assert.fail(`${e}: ${JSON.stringify(await ratios())}`));
  assert.deepEqual(problems, []);
});

test("a widget's example before a try is drawn whole, as on the canvas: every part at full opacity, in its place, on a phone and wide, glass and Paper, with motion and without (hq issue 3)", { timeout: 120_000 }, async (t) => {
  for (const [width, height, surface, reducedMotion] of [[390, 844, "glass", "no-preference"], [390, 844, "paper", "reduce"], [1440, 900, "glass", "reduce"], [1440, 900, "paper", "no-preference"]] as const) {
    const { door, page, problems } = await chatting(t, { viewport: { width, height }, reducedMotion });
    await page.evaluate((s) => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: s, tint: "wall" })), surface);
    await page.reload();
    await page.getByRole("dialog", { name: "Assistant" }).getByRole("textbox", { name: "Your message" }).waitFor();
    const talks = door.conversations;
    await start(page, door, "Who waits on my answer?");
    talks.proposal({ id: 3, change: "new", name: "new mail", from: { task: "conversation 1", run: talks.answering(1).run }, at: Date.now(), changedFields: null, flows: [], task: inbox,
      tile: { task: "new mail", view: { type: "col", gap: "sm", children: [textView(["Nobody waits on you"]), itemsView({ step: "inbox", text: "from", limit: 3 })] } } });
    talks.part(1, { kind: "proposal", proposal: 3 });
    talks.finish(1);
    const preview = page.locator(".widget-card .dp-preview");
    await preview.locator(".tile .yc-w-bd").waitFor();
    await page.evaluate(() => Promise.allSettled(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished)));
    const drawn = await preview.evaluate((figure) => {
      const seen = (el: Element) => {
        let o = 1;
        for (let e: Element | null = el; e && e !== figure; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
        return o;
      };
      const tile = figure.querySelector(".tile")!;
      const [f, r] = [figure.getBoundingClientRect(), tile.getBoundingClientRect()];
      return {
        faded: [tile, ...tile.querySelectorAll("*")].filter((e) => seen(e) < 1).map((e) => `${e.className} ${seen(e)}`),
        off: Math.max(Math.abs(f.left + f.width / 2 - (r.left + r.width / 2)), Math.abs(f.top + f.height / 2 - (r.top + r.height / 2))),
      };
    });
    await shot(page, `issue3-${width}-${surface}-${reducedMotion}`);
    const as = `${width} ${surface} ${reducedMotion}`;
    assert.deepEqual(drawn.faded, [], `nothing faded: ${as}`);
    assert.ok(drawn.off < 1, `centred in the piece of wall: ${as}, ${drawn.off}px off`);
    assert.deepEqual(problems, []);
  }
});

test("Save to library: beside adding, before or after a try; it runs nothing, and the card then says it is in your library with a link to it", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await chatting(t);
  const talks = door.conversations;
  await start(page, door, "Show my new mail on the canvas");
  const run = talks.answering(1).run;
  talks.proposal({ id: 3, change: "new", name: "new mail", from: { task: "conversation 1", run }, at: Date.now(), changedFields: null, flows: [], task: inbox,
    tile: { task: "new mail", view: itemsView({ step: "inbox", text: "from", limit: 3 }) } });
  talks.part(1, { kind: "proposal", proposal: 3 });
  talks.finish(1);
  const card = page.locator(".widget-card");
  await card.getByRole("button", { name: "Try it" }).waitFor();
  await card.getByRole("button", { name: "Save to library" }).click();
  await page.getByText("Saved to your library. Nothing runs until you put it on a canvas.").waitFor();
  assert.deepEqual(talks.decided.filter((d) => d.how !== "run"), [{ id: 3, how: "yes", canvases: [] }]);
  assert.deepEqual(talks.decided.filter((d) => d.how === "run"), [], "no try");
  assert.deepEqual(door.tasks.ran, [], "nothing runs");
  assert.equal(door.tasks.tasks.get("new mail")!.on, false, "its task saved off");
  const tile = door.canvases.tiles().find((x) => x.task === "new mail")!;
  assert.deepEqual(tile.canvases, []);
  await page.getByRole("link", { name: "See it in your library" }).click();
  await page.getByRole("dialog", { name: "Library" }).getByRole("heading", { level: 2, name: "new mail" }).waitFor();
  assert.equal(new URL(page.url()).hash, `#/library/widget/${tile.id}`);
  assert.deepEqual(problems, []);
});

test("a widget in a Dutch conversation: Try it and what it read, in the builder's Dutch words", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await chatting(t);
  const talks = door.conversations;
  await start(page, door, "Mijn nieuwe mail op het canvas");
  await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
  await page.reload();
  await page.getByRole("dialog", { name: "Assistent" }).getByRole("textbox", { name: "Je bericht" }).waitFor();
  talks.proposal({ id: 3, change: "new", name: "new mail", from: { task: "conversation 1", run: talks.answering(1).run }, at: Date.now(), changedFields: null, flows: [], task: inbox,
    tile: { task: "new mail", view: itemsView({ step: "inbox", text: "from", limit: 3 }) } });
  talks.part(1, { kind: "proposal", proposal: 3 });
  talks.finish(1);
  const card = page.locator(".widget-card");
  door.tasks.failing.set("new mail", { kind: "sign in again" });
  await card.getByRole("button", { name: "Probeer het" }).click();
  await card.getByRole("alert").filter({ hasText: "Proberen lukte niet. Een account onder Bronnen is uitgelogd." }).waitFor();
  door.tasks.failing.delete("new mail");
  await card.getByRole("button", { name: "Opnieuw proberen" }).click();
  await card.getByRole("button", { name: "Zet op Morning" }).waitFor();
  assert.deepEqual(problems, []);
});

test("larger beside the canvas: the head's button, your conversations on the left, the canvas in its narrow form; back; on a narrow window there is none", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await chatting(t);
  await start(page, door, "Hello");
  const expand = page.getByRole("button", { name: "Larger, beside your canvas" });
  assert.deepEqual(await page.locator(".dp-head").evaluate((h) => [...h.querySelectorAll("[role=tab], .dp-who, button.dp-x")].map((e) => e.getAttribute("aria-label") ?? e.getAttribute("title") ?? e.textContent)),
    ["Your assistant", "Larger, beside your canvas", "Close"]);
  await expand.click();
  await until(() => page.evaluate(() => document.querySelector(".yc-shell")!.classList.contains("chat-wide") && document.querySelector("#dock-panel")!.getAnimations().length === 0));
  const box = (await page.locator("#dock-panel").boundingBox())!;
  assert.ok(Math.abs(box.width - (1440 - 36 - 36) * 2 / 3) < 2, `two thirds: ${box.width}`);
  await page.locator(".chat.wide .talks").getByText("Hello").waitFor();
  assert.equal(await page.locator(".talk-back").count(), 0);
  assert.equal(await page.locator(".cv-grid").getAttribute("class").then((c) => c!.includes("form-narrow")), true);
  assert.ok((await page.locator("#cv-stage").boundingBox())!.x >= box.x + box.width, "the canvas beside it");
  await page.getByRole("button", { name: "Back to the small panel" }).click();
  await until(() => page.evaluate(() => !document.querySelector(".yc-shell")!.classList.contains("chat-wide") && document.querySelector("#dock-panel")!.getAnimations().length === 0));
  assert.ok((await page.locator("#dock-panel").boundingBox())!.width <= 460);
  await expand.click();
  const wideNow = () => page.evaluate(() => document.querySelector(".yc-shell")!.classList.contains("chat-wide") && document.querySelector("#dock-panel")!.getAnimations().length === 0);
  await until(wideNow);
  await page.keyboard.press("Escape");
  await until(() => new URL(page.url()).hash === "#/");
  await until(async () => (await page.locator(".yc-shell.chat-wide").count()) === 0);
  await page.getByRole("button", { name: /^Ask your assistant/ }).click();
  await until(() => new URL(page.url()).hash === "#/chat/1");
  await until(wideNow);
  await page.reload();
  await page.locator(".chat.wide .talks").getByText("Hello").waitFor();
  assert.equal(await page.locator(".yc-shell.chat-wide").count(), 1);
  await page.setViewportSize({ width: 720, height: 900 });
  await until(async () => (await page.locator(".yc-shell.chat-wide").count()) === 0);
  assert.equal(await expand.isVisible(), false);
  assert.equal(await page.locator(".talk-back").count(), 1, "the small panel's way back to your conversations");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await expand.isVisible(), false);
  await page.setViewportSize({ width: 1440, height: 900 });
  await until(async () => (await page.locator(".yc-shell.chat-wide").count()) === 1);
  await page.getByRole("button", { name: "Back to the small panel" }).click();
  await until(() => page.evaluate(() => !document.querySelector(".yc-shell")!.classList.contains("chat-wide") && document.querySelector("#dock-panel")!.getAnimations().length === 0));
  await page.reload();
  await page.getByRole("textbox", { name: "Your message" }).waitFor();
  assert.equal(await page.locator(".yc-shell.chat-wide").count(), 0);
  assert.deepEqual(problems, []);
});

test("larger: your conversations on the left; one line per conversation, each a 40 px target", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await chatting(t);
  seed(door, 5);
  await page.reload();
  await page.locator(".chat .talks .talk-row").first().waitFor();
  const nameSmall = await page.locator(".talks .talk-name").first().evaluate((e) => getComputedStyle(e).fontSize);
  await page.locator(".talks .talk-row", { hasText: "Talk 4" }).click();
  await page.getByRole("button", { name: "Larger, beside your canvas" }).click();
  await until(() => page.evaluate(() => document.querySelector(".yc-shell")!.classList.contains("chat-wide") && document.querySelector("#dock-panel")!.getAnimations().length === 0));
  await page.locator(".chat.wide").getByRole("heading", { name: "Conversations" }).waitFor();
  const rows = await page.locator(".chat.wide .talks .talk-row").evaluateAll((els) => els.map((e) => [e.textContent, e.getBoundingClientRect().height] as const));
  assert.equal(rows.length, 6);
  assert.equal(rows[0]![0], "New conversation");
  for (const [, h] of rows) assert.ok(h >= 40 && h < 46, `one line: ${h}`);
  assert.equal(await page.locator(".chat.wide .talk-name").first().evaluate((e) => getComputedStyle(e).fontSize), nameSmall);
  assert.equal(await page.locator(".chat.wide .talks [aria-current=page]").textContent().then((t) => t?.startsWith("Talk 4")), true);
  assert.equal(await page.locator(".chat.wide .talk-back").count(), 0);
  assert.deepEqual(problems, []);
});

function seed(door: StandInFrontDoor, n: number) {
  const now = Date.now();
  door.conversations.seed({ conversations: Array.from({ length: n }, (_, i) => ({
    id: i + 1, harness: "claude code" as const, title: `Talk ${i + 1}`, startedAt: now - (n - i) * 3_600_000, list: [],
  })) });
}

test("the start screen with none: no list, no frame, no row for a new one; the invitation and the suggestions above the field", { timeout: 60_000 }, async (t) => {
  const { page, problems } = await chatting(t);
  const dock = page.getByRole("dialog", { name: "Assistant" });
  await dock.getByText("Ask something, or get something done.").waitFor();
  await dock.getByText("Anything your assistant sends, posts or buys waits for your approval.").waitFor();
  assert.equal(await dock.locator(".talks, .yc-sheet").count(), 0, "no list and no frame");
  assert.equal(await dock.getByRole("link", { name: /New conversation/ }).count(), 0);
  const [invite, chips, field] = await Promise.all([dock.locator(".invite").boundingBox(), dock.locator(".talk-chips").boundingBox(), dock.locator(".talk-foot").boundingBox()]);
  assert.ok(chips!.y - (invite!.y + invite!.height) < 40, `invite ends ${invite!.y + invite!.height}, suggestions at ${chips!.y}`);
  assert.ok(field!.y - (chips!.y + chips!.height) < 40, `suggestions end ${chips!.y + chips!.height}, field at ${field!.y}`);
  assert.deepEqual(problems, []);
});

test("the start screen with seven: no frame, the three latest on one line each, the rest behind All conversations (7), which shows all seven the same way", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await chatting(t);
  seed(door, 7);
  await page.reload();
  const dock = page.getByRole("dialog", { name: "Assistant" });
  const recent = dock.getByRole("region", { name: "Recent conversations" });
  await recent.locator(".talk-row").first().waitFor();
  assert.deepEqual(await recent.locator(".talk-rows .talk-name").allTextContents(), ["Talk 7", "Talk 6", "Talk 5"], "the latest first, three");
  for (const h of await recent.locator(".talk-row").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) assert.ok(h >= 40 && h < 46, `one line: ${h}`);
  assert.deepEqual(await recent.evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(e).boxShadow, getComputedStyle(e).borderTopWidth]), ["rgba(0, 0, 0, 0)", "none", "0px"]);
  await dock.getByText("Ask something, or get something done.").waitFor();
  const [list, field] = await Promise.all([recent.boundingBox(), dock.locator(".talk-foot").boundingBox()]);
  assert.ok(list!.y + list!.height <= field!.y, "the list above the field");
  const all = dock.getByRole("link", { name: "All conversations (7)" });
  await all.focus();
  await page.keyboard.press("Enter");
  await until(() => new URL(page.url()).hash === "#/chat/all");
  await dock.getByRole("heading", { name: "Your conversations" }).waitFor();
  assert.deepEqual(await dock.locator(".talks.all .talk-name").allTextContents(), ["Talk 7", "Talk 6", "Talk 5", "Talk 4", "Talk 3", "Talk 2", "Talk 1"]);
  await dock.getByRole("textbox", { name: "Your message" }).waitFor();
  await dock.locator(".talks.all .talk-row", { hasText: "Talk 1" }).click();
  await until(() => new URL(page.url()).hash === "#/chat/1");
  await page.goBack();
  await dock.getByRole("link", { name: "Back" }).click();
  await until(() => new URL(page.url()).hash === "#/chat");
  await start(page, door, "Something new");
  assert.equal(new URL(page.url()).hash, "#/chat/8");
  assert.deepEqual(problems, []);
});

test("on a phone, low or with many: the start screen scrolls instead of running under the head; with 25, all of them scroll above the field", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await chatting(t, { viewport: { width: 390, height: 480 }, isMobile: true, hasTouch: true, reducedMotion: "reduce" });
  seed(door, 25);
  await page.reload();
  const dock = page.locator("#dock-panel");
  await dock.locator(".talks.recent .talk-row").first().waitFor();
  const head = (await dock.locator(".dp-head").boundingBox())!;
  const start = dock.locator(".talk.start .start-top");
  assert.ok(await start.evaluate((e) => e.scrollHeight > e.clientHeight), "too low for all of it: it scrolls");
  const foot = (await dock.locator(".talk-foot").boundingBox())!;
  assert.ok(foot.y + foot.height <= 480, `the field stays in view: ${JSON.stringify(foot)} ${JSON.stringify(await dock.boundingBox())}`);
  await start.evaluate((e) => e.scrollTo({ top: 0 }));
  const invite = (await dock.locator(".invite").boundingBox())!;
  assert.ok(invite.y >= head.y + head.height, `invitation ${invite.y} under the head ${head.y + head.height}`);
  await page.setViewportSize({ width: 390, height: 844 });
  await dock.locator(".talk-all").click();
  const last = dock.locator(".talks.all .talk-row").last();
  await last.scrollIntoViewIfNeeded();
  const [row, field] = await Promise.all([last.boundingBox(), dock.locator(".talk-foot").boundingBox()]);
  assert.ok(row!.y + row!.height <= field!.y, `last row ends ${row!.y + row!.height}, field at ${field!.y}`);
  assert.ok(field!.height >= 44, `the field keeps its height: ${field!.height}`);
  assert.deepEqual(problems, []);
});

test("in a conversation, your conversations, the title, a new one and Delete share one row; Delete asks first, by keyboard too", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await chatting(t);
  seed(door, 2);
  await page.goto(`${new URL(page.url()).origin}/#/chat/2`);
  const dock = page.getByRole("dialog", { name: "Assistant" });
  const title = dock.getByRole("heading", { name: "Talk 2" });
  await title.waitFor();
  const list = dock.getByRole("link", { name: "Your conversations" });
  const fresh = dock.getByRole("link", { name: "New conversation" });
  const remove = dock.getByRole("button", { name: "Delete", exact: true });
  const [back, head, plus, bin] = await Promise.all([list.boundingBox(), title.boundingBox(), fresh.boundingBox(), remove.boundingBox()]);
  const middle = (b: { y: number; height: number }) => b.y + b.height / 2;
  for (const b of [back, plus, bin]) assert.ok(Math.abs(middle(b!) - middle(head!)) < 4, "one row");
  assert.ok(back!.x < head!.x && head!.x < plus!.x && plus!.x < bin!.x, "‹, title, +, bin");
  for (const b of [back, plus, bin]) assert.ok(b!.width >= 32, "targets of at least 32 px");
  assert.equal(await page.getByRole("menu").count(), 0);
  assert.equal(await dock.getByRole("button", { name: "More" }).count(), 0, "no ⋯ menu");
  assert.equal(await list.getAttribute("href"), "#/chat/all");
  assert.equal(await fresh.getAttribute("href"), "#/chat");
  await remove.focus();
  await page.keyboard.press("Enter");
  const confirm = page.getByRole("dialog", { name: "Delete this conversation?" });
  await confirm.waitFor();
  await page.keyboard.press("Escape");
  await until(async () => (await confirm.count()) === 0);
  assert.equal(new URL(page.url()).hash, "#/chat/2", "Escape closes the dialog, not the panel");
  await until(() => remove.evaluate((e) => e === document.activeElement));
  await remove.click();
  await confirm.getByRole("button", { name: "Delete" }).click();
  await until(() => new URL(page.url()).hash === "#/chat");
  await until(async () => (await dock.locator(".talk-row").count()) === 1);
  assert.equal(await dock.locator(".talk-rows").getByRole("button").count(), 0);
  assert.deepEqual(problems, []);
});

test("on a phone and a computer, in both languages, with none, one and seven: the start screen, all of them and one open; each fits its panel", { timeout: 240_000 }, async (t) => {
  for (const lang of ["en", "nl"] as const) {
    for (const [width, height] of [[390, 844], [1440, 900]] as const) {
      for (const n of [0, 1, 7]) {
        const { door, page, problems } = await chatting(t, { viewport: { width, height }, reducedMotion: "reduce", ...(width < 500 ? { isMobile: true, hasTouch: true } : {}) });
        await page.evaluate((l) => localStorage.setItem("yourcanvas-language", l), lang);
        seed(door, n);
        await page.reload();
        const dock = page.locator("#dock-panel");
        await dock.locator(".invite").waitFor();
        if (n) await dock.locator(".talk-row").first().waitFor();
        const name = `${lang}-${width}-${n}`;
        const fits = async (what: string) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} ${what}: nothing sideways`);
        await fits("start");
        assert.equal(await dock.locator(".talks .talk-rows > li").count(), Math.min(n, 3), `${name}: at most three`);
        await shot(page, `${name}-start`);
        if (n === 7) {
          await dock.locator(".talk-all").click();
          await dock.locator(".talks.all .talk-row").nth(6).waitFor();
          await fits("all");
          await shot(page, `${name}-all`);
        }
        if (n) {
          await page.evaluate((id) => void (location.hash = `#/chat/${id}`), n);
          await dock.locator(".talk-head .talk-title").waitFor();
          await dock.locator(".field-text").fill(lang === "nl" ? "Wat wil Bert van me?" : "What does Bert want?");
          await page.keyboard.press("Enter");
          await until(() => door.conversations.sent.length === 1);
          door.conversations.part(n, { kind: "text", text: lang === "nl" ? "Bert vraagt hoe laat de afspraak van donderdag is, en waar." : "Bert asks what time Thursday's appointment is, and where." });
          door.conversations.finish(n);
          await dock.locator(".turn .answer p").first().waitFor();
          await fits("open");
          await shot(page, `${name}-open`);
          if (width > 820) {
            await page.getByRole("button", { name: lang === "nl" ? "Groter, naast je canvas" : "Larger, beside your canvas" }).click();
            await page.waitForTimeout(400);
            await fits("larger");
            await shot(page, `${name}-larger`);
          }
        }
        assert.deepEqual(problems, []);
      }
    }
  }
});

test("with reduced motion it is large at once, nothing moves", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await chatting(t, { reducedMotion: "reduce" });
  await start(page, door, "Hello");
  await page.getByRole("button", { name: "Larger, beside your canvas" }).click();
  assert.equal(await page.evaluate(() => [document.querySelector(".yc-shell")!.classList.contains("chat-wide"), document.querySelector("#dock-panel")!.getAnimations().length]).then(String), "true,0");
  assert.deepEqual(problems, []);
});

test("an approved action whose MCP server asks something keeps its trusted card in the chat, with the server's question", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await chatting(t);
  const talks = door.conversations;
  await start(page, door, "Draft a reply to Bert");
  talks.approval({ id: "act-1", run: talks.answering(1).run, account: "acc-1", operation: "send", expiresAt: Date.now() + 15 * 60_000, status: "pending", askedAt: Date.now(), statusAt: Date.now() });
  talks.part(1, { kind: "action", action: "act-1" });
  const card = page.getByRole("group", { name: "Approve this?" });
  await card.getByRole("button", { name: "Approve", exact: true }).click();
  await until(() => door.engine.actions[0]!.status === "running");
  Object.assign(door.engine.actions[0]!, { status: "asking", elicitation: { id: "q-1", server: "Webmail", message: "Keep a copy in Sent?", requestedSchema: { type: "object", properties: { copy: { type: "boolean", title: "Keep a copy" } } } } });
  door.engine.emit("action asking", { id: "act-1", account: "acc-1", operation: "send" });
  const asks = page.getByRole("group", { name: "Webmail asks you" });
  await asks.getByText("Keep a copy in Sent?").waitFor();
  assert.equal(await asks.getAttribute("class"), "asked-card yc-trusted");
  await asks.getByRole("checkbox", { name: "Keep a copy" }).check();
  await asks.getByRole("button", { name: "Send answer" }).click();
  await until(() => door.engine.elicited.length === 1);
  assert.deepEqual(door.engine.elicited[0], { id: "act-1", question: "q-1", action: "accept", content: { copy: true } });
  assert.deepEqual(problems, []);
});
