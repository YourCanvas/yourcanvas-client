import assert from "node:assert/strict";
import { test } from "node:test";
import { endWords, goOnAfter, idle, shownMessages, stepWords, titleFrom, waitedOn, workingWords, workOf, type Names } from "../src/page/conversation.ts";
import type { Account, SignIn } from "@yourcanvas/protocol/contracts/connection-engine";
import { when } from "../src/page/words.ts";
import type { Outcome } from "@yourcanvas/protocol/codes";
import { outcomeSentence } from "../src/page/code-words.ts";
import { CHAT_WORDS } from "../src/page/chat-words.ts";
import type { Action as RunAction } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { ConversationRead, Message, Proposal } from "../src/lib/types.ts";

const names: Names = {
  accounts: [{ id: "acc-gmail", source: "gmail", name: "anna@gmail.test", settings: {}, addedAt: "" }],
  packages: [{ id: "gmail", name: "Gmail", kind: "signed-in", category: "mail", settings: {}, operations: [] }],
  operations: [
    { source: "gmail", id: "inbox", title: "Read the inbox", description: "", effect: "read", digest: "", input: {}, output: {} },
    { source: "gmail", id: "send-reply", title: "Send a reply", description: "", effect: "action", digest: "", input: {}, output: {} },
    { source: "gmail", id: "saved", title: "Your saved posts", description: "", effect: "read", digest: "", input: {}, output: {} },
  ],
};
const tool = (t: string, more: Record<string, string> = {}) => ({ kind: "tool call" as const, tool: t, ...more });

test("a step is one line in plain words: what it reads or asks on which site, never a tool's name", () => {
  const ce = { engine: "connection engine" };
  assert.equal(stepWords(tool("run_read", { ...ce, operation: "inbox", account: "acc-gmail" }), names), "Reading the inbox on Gmail");
  assert.equal(stepWords(tool("run_read", { ...ce, operation: "saved", account: "acc-gmail" }), names), "Reading your saved posts on Gmail");
  assert.equal(stepWords(tool("run_read", ce), names), "Reading one of your sites");
  assert.equal(stepWords(tool("ask_action", { ...ce, operation: "send-reply", account: "acc-gmail" }), names), "Asking to send a reply on Gmail");
  assert.equal(stepWords(tool("ask_action", ce), names), "Asking for an action");
  assert.equal(stepWords(tool("run_read", { ...ce, operation: "top-posts", account: "acc-gone" }), names), "Reading top posts");
  assert.equal(stepWords(tool("list_operations", ce), names), "Looking at what it may read and do");
  assert.equal(stepWords(tool("propose_task", { engine: "assistant engine" }), names), "Proposing a task");
  assert.equal(stepWords(tool("Bash"), names), "Running a command in its own workspace");
  assert.equal(stepWords(tool("shell command"), names), "Running a command in its own workspace");
  assert.equal(stepWords(tool("Edit"), names), "Writing in its own workspace");
  assert.equal(stepWords(tool("a tool it does not offer"), names), "Trying a tool it does not have");
  assert.equal(stepWords(tool("Something_new"), names), "Using a tool");
  for (const t of ["Bash", "run_read", "ask_action", "list_tasks", "Something_new"]) assert.doesNotMatch(stepWords(tool(t), names), /_|Bash|\{/);
});

test("every end a message can have is said in plain words; done says nothing", () => {
  const end = (o: Outcome | null) => endWords(o, "claude code");
  assert.equal(end(null), undefined, "still going");
  assert.equal(end({ kind: "done" }), undefined);
  assert.deepEqual(end({ kind: "cancelled" }), { text: "You stopped this answer.", wrong: false });
  assert.deepEqual(end({ kind: "cut off by a restart", of: "engine" }), { text: "Your home restarted before the answer was done. Send your message again to go on.", wrong: true });
  assert.equal(end({ kind: "cut off by a restart", of: "connection engine" })!.text, "Your home restarted before the answer was done. Send your message again to go on.");
  assert.deepEqual(end({ kind: "at limit" }), { text: "The answer stopped at its limit of turns or time. Ask for less at once, or ask it to go on.", wrong: true });
  assert.equal(end({ kind: "day limit", runs: 100 })!.text, "This conversation has had its 100 messages for today. Send again tomorrow.");
  assert.equal(end({ kind: "waiting for limit", until: Date.parse("2026-11-22T15:00:00Z") })!.text, `Claude Code has used up its limit for now. It's back at ${when(Date.parse("2026-11-22T15:00:00Z"))}. Send your message again then.`);
  assert.deepEqual(end({ kind: "sign in again" }), { text: "Claude Code is signed out, so it could not answer.", wrong: true, place: { href: "#/assistant", words: "Sign in again" } });
  assert.deepEqual(end({ kind: "harness not signed in", harness: "claude code" }),
    { text: "Claude Code is not signed in, so it could not answer.", wrong: true, place: { href: "#/assistant", words: "Sign in" } });
  assert.equal(end({ kind: "waiting for you", actions: ["act-7"] }), undefined, "its approval's row tells it");
  assert.equal(end({ kind: "harness no answer" })!.text, outcomeSentence({ kind: "harness no answer" }, "en"));
  assert.equal(end({ kind: "vm failed" })!.text, outcomeSentence({ kind: "vm failed" }, "en"));
  assert.equal(end({ kind: "failed", detail: "something new it says" })!.text, outcomeSentence({ kind: "failed", detail: "something new it says" }, "en"), "any other end, in the client's own words");
  for (const o of [{ kind: "harness error" }, { kind: "internal" }, { kind: "connection engine refused", detail: "This token has expired." }] as Outcome[]) {
    assert.doesNotMatch(end(o)!.text, /harness|engine|token|VM/i, o.kind);
  }
});

test("a conversation's title is its first message's first line, cut at a word", () => {
  assert.equal(titleFrom("  Which mails need me today?\nAnd tomorrow?"), "Which mails need me today?");
  assert.equal(titleFrom("Could you read the newest mails from my landlord and tell me what he wants about the boiler"), "Could you read the newest mails from my landlord and tell…");
  assert.equal(titleFrom("x".repeat(300)).length, 61);
});

const message = (id: number, run: number, text: string, parts: Message["parts"], outcome: "done" | Outcome | null, answer: string | null = null): Message =>
  ({ id, run, text, sentAt: 1000 * id, answer, outcome: outcome === "done" ? { kind: "done" } : outcome, queuedAt: 1000 * id, harnessAt: 1000 * id + 500, endedAt: outcome === null ? null : 1000 * id + 9000, parts: parts });
const at = (part: Message["parts"][number]["part"], t = 1) => ({ at: t, part });

test("a message shows its parts in order, one line per run of the same step, its approvals, proposals and end", () => {
  const read: ConversationRead = {
    conversation: { id: 3, harness: "claude code", title: "Boiler", startedAt: 0, lastAt: 1, messages: 2, running: 12 },
    messages: [
      message(1, 11, "What does Jan want?", [
        at(tool("run_read", { engine: "connection engine", operation: "inbox", account: "acc-gmail" })),
        at(tool("Read")), at(tool("Read")), at(tool("Grep")),
        at({ kind: "text", text: "Jan asks:\n\n- Thursday\n- Friday" }),
        at(tool("ask_action", { engine: "connection engine", operation: "send-reply", account: "acc-gmail" })),
        at({ kind: "text", text: "I drafted a reply." }),
      ], { kind: "waiting for you", actions: ["act-7"] }, "I drafted a reply."),
      message(2, 12, "And the invoice?", [], null),
    ],
  };
  const approval: RunAction = { id: "act-7", run: 11, account: "acc-gmail", operation: "send-reply", expiresAt: 5000, status: "pending", askedAt: 1, statusAt: 1 };
  const proposal: Proposal = { id: 4, change: "new", name: "invoice reminder", from: { task: "conversation 3", run: 11 }, at: 1, changedFields: null, tile: null, flows: [] };
  const other: Proposal = { ...proposal, id: 5, from: { task: "morning mail", run: 11 } };
  const shown = shownMessages(read, { approvals: { 11: [approval] }, proposals: [proposal, other], queue: { running: [], waiting: [] } }, names);
  assert.deepEqual(shown[0]!.lines, [
    { kind: "step", text: "Reading the inbox on Gmail" },
    { kind: "step", text: "Reading a file in its own workspace" },
    { kind: "step", text: "Searching its own workspace" },
    { kind: "text", text: "Jan asks:\n\n- Thursday\n- Friday" },
    { kind: "step", text: "Asking to send a reply on Gmail" },
    { kind: "text", text: "I drafted a reply." },
  ]);
  assert.deepEqual(shown[0]!.approvals, [approval]);
  assert.deepEqual(shown[0]!.proposals, [proposal], "only the proposals of this conversation's run");
  assert.equal(shown[0]!.end, undefined, "the approval's row tells what waits");
  assert.equal(shown[0]!.working, undefined);
  assert.equal(shown[1]!.working, "Getting ready", "the message being answered, before its first part");
  assert.equal(shown[1]!.end, undefined);
});

test("while a message is answered: waiting its turn behind another run, getting ready, then working", () => {
  const conversation = { id: 3, harness: "codex" as const, title: null, startedAt: 0, lastAt: 1, messages: 1, running: 12 };
  const waiting = { running: [], waiting: [{ run: 9, task: "morning", kind: "agent run" as const, harness: "codex" as const, startedAt: 0, queuedAt: 0 }, { run: 12, task: "conversation 3", kind: "agent run" as const, harness: "codex" as const, startedAt: 0, queuedAt: 0 }] };
  assert.equal(workingWords(conversation, message(1, 12, "hi", [], null), waiting), "Waiting its turn at Codex");
  assert.equal(workingWords(conversation, message(1, 12, "hi", [], null), { running: [], waiting: [] }), "Getting ready");
  assert.equal(workingWords(conversation, message(1, 12, "hi", [at(tool("Read"))], null), { running: [], waiting: [] }), "Working");
  assert.equal(workingWords({ ...conversation, running: null }, message(1, 12, "hi", [], "done"), { running: [], waiting: [] }), undefined);
  assert.equal(workingWords({ ...conversation, harness: "claude code" }, message(1, 12, "hi", [], null), waiting, "nl"), "Wacht op zijn beurt bij Claude Code");
});

test("the seconds a message is answered, for a screen reader: one second, more seconds", () => {
  assert.deepEqual([1, 2, 0].map(CHAT_WORDS.en.seconds), ["1 second", "2 seconds", "0 seconds"]);
  assert.deepEqual([1, 2, 0].map(CHAT_WORDS.nl.seconds), ["1 seconde", "2 seconden", "0 seconden"]);
});

test("in Dutch, for the builder: a step and how a message ended", () => {
  const ce = { engine: "connection engine" as const };
  assert.equal(stepWords({ kind: "tool call", tool: "run_read", ...ce, operation: "inbox", account: "acc-gmail" }, names, "nl"), "Read the inbox op Gmail");
  assert.equal(stepWords({ kind: "tool call", tool: "propose_task", engine: "assistant engine" }, names, "nl"), "Stelt een taak voor");
  assert.equal(stepWords({ kind: "tool call", tool: "Something_new" }, names, "nl"), "Gebruikt een hulpmiddel");
  assert.equal(endWords({ kind: "cancelled" }, "codex", "nl")?.text, "Je hebt dit antwoord gestopt.");
  assert.deepEqual(endWords({ kind: "sign in again" }, "codex", "nl"), { text: "Codex is uitgelogd, dus hij kon niet antwoorden.", wrong: true, place: { href: "#/assistant", words: "Opnieuw inloggen" } });
  assert.equal(endWords({ kind: "done" }, "codex", "nl"), undefined);
});

const NO_AROUND = { approvals: {}, proposals: [], queue: { running: [], waiting: [] } };

test("a question shows where it was asked; the next message answers it, in its card, by the choice's number when it is one", () => {
  const conversation = { id: 3, harness: "claude code" as const, title: "Gym", startedAt: 0, lastAt: 1, messages: 3, running: null };
  const question = { kind: "question" as const, question: "Which one?", choices: ["Pulse Fitness", "Waterfront Pool"] as [string, string], recommended: true };
  const shown = shownMessages({ conversation, messages: [
    message(1, 11, "Cancel my gym", [at({ kind: "text", text: "I found two." }), at(question)], "done"),
    message(2, 12, " Pulse Fitness ", [at({ kind: "text", text: "On it." }), at({ ...question, question: "Now or at the end of the month?" })], "done"),
    message(3, 13, "At the end of the month, please", [at({ ...question, question: "And the pool?" })], "done"),
  ].map((m) => ({ ...m, sentAt: 10_000 * m.id, endedAt: 10_000 * m.id + 9000 })) }, NO_AROUND, names);
  assert.deepEqual(shown[0]!.lines[1], { ...question, answer: { text: "Pulse Fitness", choice: 1 } });
  assert.equal(shown[0]!.answers, undefined);
  assert.equal(shown[1]!.answers, true, "its bubble is the card's answer");
  assert.deepEqual((shown[1]!.lines[1] as { answer?: unknown }).answer, { text: "At the end of the month, please" }, "words of your own: no number");
  assert.equal((shown[2]!.lines[0] as { answer?: unknown }).answer, undefined, "the last question waits for its answer");
});

test("a message sent once the question appeared answers it, also while its turn still runs; one typed before it appeared stays its own", () => {
  const conversation = { id: 3, harness: "claude code" as const, title: "Gym", startedAt: 0, lastAt: 1, messages: 2, running: 11 };
  const question = { kind: "question" as const, question: "Which one?", choices: ["Pulse Fitness", "Waterfront Pool"] as [string, string], recommended: true };
  const asked = { ...message(1, 11, "Cancel my gym", [at({ kind: "text", text: "I found two." }, 1500), at(question, 4000)], null) };
  const after = (sentAt: number) => shownMessages({ conversation, messages: [asked, { ...message(2, 12, "Pulse Fitness", [], null), sentAt }] }, NO_AROUND, names);
  const same = after(4000);
  assert.equal(same[1]!.answers, true, "sent in the same ms the question appeared: its answer, though the turn has not ended");
  assert.deepEqual((same[0]!.lines[1] as { answer?: unknown }).answer, { text: "Pulse Fitness", choice: 1 });
  const before = after(3999);
  assert.equal(before[1]!.answers, undefined, "typed a ms before the question appeared: its bubble stays");
  assert.equal((before[0]!.lines[1] as { answer?: unknown }).answer, undefined, "the question waits for its answer");
});

test("a turn the engine starts after an approved action settled (`continues`) never answers a question as the person's words", () => {
  const conversation = { id: 3, harness: "claude code" as const, title: "Linear", startedAt: 0, lastAt: 1, messages: 2, running: null };
  const question = { kind: "question" as const, question: "Which team?", choices: ["Studio", "Ops"] as [string, string], recommended: true };
  const shown = shownMessages({ conversation, messages: [
    message(1, 11, "Make an issue", [at(question)], "done"),
    { ...message(2, 12, "Studio", [at({ kind: "text", text: "Made it." })], "done"), continues: "act-1" },
  ] }, NO_AROUND, names);
  assert.equal(shown[1]!.answers, undefined, "the engine's words answer nothing");
  assert.equal((shown[0]!.lines[0] as { answer?: unknown }).answer, undefined);
});

test("a message about widgets: looking at them names each, a text widget in the app's words; it is a new ask, never only a question's answer", () => {
  const conversation = { id: 3, harness: "claude code" as const, title: "Morning", startedAt: 0, lastAt: 1, messages: 2, running: null };
  const asked = (tile: number, name: string) => ({ tile, placement: tile, name, canvas: "Morning", sources: [], shows: "", picture: true, removed: false });
  const question = { kind: "question" as const, question: "Which one?", choices: ["Weather", "Inbox"] as [string, string], recommended: false };
  const look = at(tool("look_at_widgets", { engine: "assistant engine" }));
  const read = { conversation, messages: [
    message(1, 11, "Make one calmer", [at(question)], "done"),
    { ...message(2, 12, "Weather", [look], "done"), widgets: [asked(4, "Weather"), asked(5, "")] },
  ] };
  const [first, second] = shownMessages(read, NO_AROUND, names);
  assert.equal(second!.answers, undefined, "its pills and words stay");
  assert.equal((first!.lines[0] as { answer?: unknown }).answer, undefined);
  assert.deepEqual(second!.lines, [{ kind: "step", text: "Looking at “Weather” and “Your text”" }]);
  assert.deepEqual(shownMessages(read, NO_AROUND, names, "nl")[1]!.lines, [{ kind: "step", text: "Bekijkt “Weather” en “Je tekst”" }]);
  assert.equal(stepWords(tool("look_at_widgets"), names, "en", ["A", "B", "C"]), "Looking at “A”, “B” and “C”");
  assert.equal(stepWords(tool("look_at_widgets"), names), "Looking at your widget");
});

test("a step on a person's own MCP server names the server, never mcp:<id>", () => {
  const mcp = { ...names, accounts: [...names.accounts, { id: "srv-1", source: "mcp:srv-1", name: "Linear", settings: {}, addedAt: "", kind: "mcp" as const }],
    operations: [...names.operations, { source: "mcp:srv-1", id: "create_issue", title: "Create an issue", description: "", effect: "action" as const, digest: "", input: {}, output: {} }] };
  assert.equal(stepWords(tool("ask_action", { engine: "connection engine", operation: "create_issue", account: "srv-1" }), mcp), "Asking to create an issue on Linear");
  assert.equal(stepWords(tool("run_read", { engine: "connection engine", operation: "list_issues", account: "srv-1" }), mcp, "nl"), "List issues op Linear");
});

test("an action and a task proposal stand where they were made, with what they are now", () => {
  const conversation = { id: 3, harness: "codex" as const, title: null, startedAt: 0, lastAt: 1, messages: 1, running: null };
  const now = { status: "done" as const, outcome: { state: "done" as const } };
  const tile = { waiting: true as const, change: "new" as const, name: "new mail", tile: null, canvases: [1] };
  const shown = shownMessages({ conversation, messages: [message(1, 11, "Reply to Jan", [
    at({ kind: "text", text: "Here it is." }), { at: 2, part: { kind: "action", action: "act-7" }, now }, { at: 3, part: { kind: "proposal", proposal: 4 }, now: tile },
  ], "done")] }, NO_AROUND, names);
  assert.deepEqual(shown[0]!.lines, [{ kind: "text", text: "Here it is." }, { kind: "action", action: "act-7", now }, { kind: "proposal", proposal: 4, now: tile }]);
});

test("how long it worked: from when it was sent, each step from its time to the next part's, the same step once", () => {
  const read = (id: string) => tool("run_read", { engine: "connection engine", operation: id, account: "acc-gmail" });
  const done = message(1, 11, "What's new?", [at(read("inbox"), 2000), at(read("inbox"), 4000), at(tool("Grep"), 7000), at({ kind: "text", text: "Two mails." }, 8000)], "done");
  assert.deepEqual(workOf(done, names), { from: 1000, until: 10_000, steps: [
    { text: "Reading the inbox on Gmail", at: 2000, until: 7000 },
    { text: "Searching its own workspace", at: 7000, until: 8000 },
  ] });
  const going = message(2, 12, "And now?", [at(read("inbox"), 3000)], null);
  assert.deepEqual(workOf(going, names).steps, [{ text: "Reading the inbox on Gmail", at: 3000, until: null }], "the step going on now");
  assert.equal(workOf(going, names).until, null);
  const never = { ...message(3, 13, "Hi", [], { kind: "no assistant" }), harnessAt: null };
  assert.equal(shownMessages({ conversation: { id: 3, harness: "codex", title: null, startedAt: 0, lastAt: 1, messages: 1, running: null }, messages: [never] }, NO_AROUND, names)[0]!.work, undefined);
});

test("a source it proposes is a line where its part stands, with what it is now; its sentence is kept as it wrote it", () => {
  const conversation = { id: 4, harness: "claude code" as const, title: null, startedAt: 0, lastAt: 1, messages: 1, running: null };
  const why = "<button>Add</button> Gmail reads your inbox.";
  const now = { state: "waiting" as const, source: null };
  const shown = shownMessages({ conversation, messages: [message(1, 11, "Read my mail", [
    at(tool("find_source", { engine: "assistant engine" })), at(tool("propose_source", { engine: "assistant engine" })),
    { at: 2, part: { kind: "source proposal", proposal: 3, source: "gmail", why }, now },
    { at: 3, part: { kind: "source proposal", proposal: 4, source: "x", why: "X." } },
    at({ kind: "text", text: "I proposed Gmail." }, 4),
  ], "done", "I proposed Gmail.")] }, { approvals: {}, proposals: [], queue: { running: [], waiting: [] } }, names);
  assert.deepEqual(shown[0]!.lines, [
    { kind: "step", text: "Looking through the list of sources" },
    { kind: "step", text: "Proposing a source" },
    { kind: "source", proposal: 3, source: "gmail", why, now },
    { kind: "source", proposal: 4, source: "x", why: "X." },
    { kind: "text", text: "I proposed Gmail." },
  ]);
  assert.equal(stepWords(tool("find_source"), names, "nl"), "Zoekt in de lijst met bronnen");
});

test("after a sign-in its last turn waited for, an idle conversation goes on once, with one fixed message in the app's language", () => {
  const iso = (ms: number) => new Date(ms).toISOString();
  const conversation = { id: 3, harness: "claude code" as const, title: null, startedAt: 0, lastAt: 1, messages: 1, running: null };
  const reading = at(tool("run_read", { engine: "connection engine", operation: "inbox", account: "acc-gmail" }), 3000);
  const readTurn: ConversationRead = { conversation, messages: [message(1, 11, "Hi", [], "done"), message(2, 12, "New mail?", [reading], "done")] };
  const out = (at: number, state = "signed-out"): Account[] => [{ ...names.accounts[0]!, session: { state, since: iso(at), evidence: { kind: "read", at: iso(at) } } } as Account];
  const signedIn = (at: number, more: Partial<SignIn> = {}): SignIn => ({ id: "s-1", source: "gmail", account: "acc-gmail", state: "signed in", startedAt: iso(at - 100), endedAt: iso(at), ...more });

  const waited = waitedOn(readTurn, out(5000))!;
  assert.deepEqual([...waited.accounts.keys()], ["acc-gmail"]);
  const done = new Set<string>();
  assert.equal(goOnAfter(waited, [signedIn(20000)], names.accounts, names.packages, "en", done), "I signed in to Gmail (anna@gmail.test). Go on.");
  assert.equal(goOnAfter(waited, [signedIn(20000)], names.accounts, names.packages, "en", done), undefined, "once per sign-in");
  assert.equal(goOnAfter(waited, [signedIn(30000, { id: "s-2" })], names.accounts, names.packages, "nl", new Set()), "Ik ben ingelogd bij Gmail (anna@gmail.test). Ga verder.");
  const signedInNow: Account[] = [{ ...names.accounts[0]!, session: { state: "signed-in", since: iso(20000), evidence: { kind: "sign-in", at: iso(20000) } } }];
  assert.deepEqual([...waitedOn(readTurn, signedInNow, waited)!.accounts.keys()], ["acc-gmail"]);
  assert.deepEqual([...waitedOn(readTurn, signedInNow)!.accounts.keys()], [], "read afresh, it shows no wait");

  assert.deepEqual([...waitedOn(readTurn, out(1500))!.accounts.keys()], []);
  assert.deepEqual([...waitedOn(readTurn, out(2500))!.accounts.keys()], ["acc-gmail"], "before its part, which a harness may write after the read answered");
  assert.deepEqual([...waitedOn(readTurn, out(12000))!.accounts.keys()], []);
  assert.deepEqual([...waitedOn(readTurn, out(5000, "challenge"))!.accounts.keys()], ["acc-gmail"]);
  for (const s of [signedIn(20000, { state: "cancelled" }), signedIn(1500), signedIn(20000, { account: "acc-other" })]) {
    assert.equal(goOnAfter(waited, [s], names.accounts, names.packages, "en", new Set()), undefined, JSON.stringify(s));
  }
  const answering: ConversationRead = { conversation: { ...conversation, running: 12 }, messages: [message(1, 11, "Hi", [], "done"), message(2, 12, "New mail?", [reading], null)] };
  assert.deepEqual([...waitedOn(answering, out(5000))!.accounts.keys()], ["acc-gmail"]);
  assert.equal(idle(answering), false);
  assert.equal(idle(readTurn), true);
  const proposing: ConversationRead = { conversation, messages: [message(2, 12, "New mail?", [at({ kind: "source proposal", proposal: 1, source: "gmail", why: "Your inbox" })], "done")] };
  const proposed = waitedOn(proposing, [])!;
  assert.deepEqual([...proposed.sources], ["gmail"]);
  assert.equal(goOnAfter(proposed, [signedIn(20000)], names.accounts, names.packages, "en", new Set()), "I signed in to Gmail (anna@gmail.test). Go on.");
  assert.equal(goOnAfter(proposed, [signedIn(20000)], [], names.packages, "en", new Set()), undefined, "not before the account is listed");
  const running: ConversationRead = { conversation: { ...conversation, running: 12 }, messages: [message(1, 11, "Hi", [], "done"), message(2, 12, "New mail?", [reading], null)] };
  const early = waitedOn(running, out(12000))!;
  assert.deepEqual([...early.accounts.keys()], ["acc-gmail"]);
  assert.deepEqual([...waitedOn(readTurn, out(12000), early)!.accounts.keys()], []);
  assert.deepEqual([...waitedOn({ conversation, messages: [...readTurn.messages, message(3, 13, "Thanks", [], "done")] }, out(5000), waited)!.accounts.keys()], []);
});

test("an answer written as it comes: the stand-in grows the last text part in place, its seq kept and its time moved; the chat shows one text line that grows", async () => {
  const { standInConversations } = await import("../src/page/demo/conversations.ts");
  const events: { id: string; at: number; data: Record<string, unknown> }[] = [];
  const talks = standInConversations((e) => events.push(e as never));
  talks.handle("conversation.start", { harness: "claude code" });
  talks.handle("conversation.send", { id: 1, text: "What came in?" });
  talks.part(1, tool("Read"));
  talks.grow(1, "Two mails");
  talks.grow(1, " from Jan.");
  const parts = events.filter((e) => e.id.startsWith("message part:"));
  assert.deepEqual(parts.map((e) => e.id), ["message part:1:0", "message part:1:1", "message part:1:1"], "the same seq for each growth");
  assert.ok(parts[2]!.at > parts[1]!.at, "its time moves to the latest growth");
  const read = (talks.handle("conversation.get", { id: 1 }) as [number, ConversationRead])[1];
  assert.equal(read.messages[0]!.parts.length, 2);
  const shown = shownMessages(read, NO_AROUND, names);
  assert.deepEqual(shown[0]!.lines, [{ kind: "step", text: "Reading a file in its own workspace" }, { kind: "text", text: "Two mails from Jan." }]);
  talks.part(1, tool("Grep"));
  talks.grow(1, "And one more.");
  assert.equal((talks.handle("conversation.get", { id: 1 }) as [number, ConversationRead])[1].messages[0]!.parts.length, 4, "after a step, a new text part");
});
