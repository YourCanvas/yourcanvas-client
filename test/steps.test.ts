import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { flowWords, questionLine, runSummary, sameFlows, stepLines, stepResults, stepsOf, waitingApproval } from "../src/page/steps.ts";
import type { Account, Action, Operation, Package } from "@yourcanvas/protocol/contracts/connection-engine";
import type { Action as RunAction, Result } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { Flow, Step, Task } from "../src/lib/types.ts";

type Fixture = { source: string; id: string; sample: Record<string, any> };
const fixtures: Fixture[] = JSON.parse(readFileSync(new URL("fixtures/read-outputs.json", import.meta.url), "utf8"));
const sample = (source: string, id: string) => structuredClone(fixtures.find((f) => f.source === source && f.id === id)!.sample);
const how = { locale: "en-GB", timeZone: "Europe/Amsterdam", now: Date.parse("2026-11-22T12:00:00Z") };

const accounts = [
  { id: "acc-g", source: "gmail", name: "anna@gmail.test" },
  { id: "acc-r", source: "reddit", name: "u/annadv" },
] as Account[];
const op = (source: string, id: string, title: string, effect: "read" | "action", input: Record<string, unknown> = {}) =>
  ({ source, id, title, effect, input: { type: "object", properties: input } }) as unknown as Operation;
const operations = [
  op("gmail", "inbox.list", "List inbox", "read"),
  op("gmail", "send-reply", "Send a reply", "action", { to: { type: "string" }, body: { type: "string", title: "The text" } }),
  op("reddit", "feed.list", "List a feed", "read"),
  op("reddit", "post.comments", "List a post's comments", "read", { post: { type: "string", title: "Post" } }),
  op("reddit", "search.list", "Search posts", "read", { query: { type: "string" } }),
];
const packages = [{ id: "gmail", name: "Gmail" }, { id: "reddit", name: "Reddit" }] as Package[];

const digest: Task = {
  name: "what r/Utrecht talks about", kind: "one question", accounts: ["acc-r"], when: "by hand",
  what: {
    steps: [
      { id: "posts", account: "acc-r", operation: "feed.list", input: { subreddit: "Utrecht", sort: "hot", limit: 25 } },
      { id: "comments", account: "acc-r", operation: "post.comments", input: { post: { $item: "id" }, limit: 20 },
        each: { $from: "posts", items: "items", limit: 3, orderBy: { field: "comments", dir: "desc" } } },
    ],
    prompt: "What does r/Utrecht talk about today? Three lines.",
  },
};

test("each step is one plain line: what it reads or does on which account, from what, with which input; no JSON, no $from", () => {
  const lines = stepLines(digest, accounts, operations);
  assert.deepEqual(lines, [
    { id: "posts", n: 1, what: "List a feed on u/annadv", how: "With subreddit “Utrecht”, sort “hot”, and limit 25.", action: false },
    { id: "comments", n: 2, what: "List a post's comments on u/annadv", how: "For each of the 3 items of step 1 with the most comments. With its id as post, and limit 20.", action: false },
  ]);
  assert.doesNotMatch(lines.map((l) => `${l.what} ${l.how}`).join("\n"), /\$from|\$item|\{/);
  assert.deepEqual(stepLines(digest, accounts, operations, "nl").map((l) => [l.what, l.how]), [
    ["List a feed op u/annadv", "Met subreddit “Utrecht”, sort “hot”, en limit 25."],
    ["List a post's comments op u/annadv", "Voor elk van de 3 items van stap 1 met de meeste comments. Met de id ervan als post, en limit 20."],
  ]);
});

test("one question's last line names the assistant that answers it: the task's pin or the default, given; the task itself names none", () => {
  assert.equal(questionLine(digest, "en", "codex"), "Then Codex answers over what the steps read: “What does r/Utrecht talk about today? Three lines.”");
  assert.equal(questionLine(digest, "nl", "claude code"), "Daarna beantwoordt Claude Code met wat de stappen lazen: “What does r/Utrecht talk about today? Three lines.”");
  assert.equal(questionLine(digest), "Then your assistant answers over what the steps read: “What does r/Utrecht talk about today? Three lines.”");
  assert.equal(questionLine({ ...digest, what: { ...digest.what, harness: "codex" } } as Task, "en", null), questionLine(digest), "a harness in the task is not read");
  assert.equal(questionLine({ ...digest, kind: "fixed run" }, "en", "codex"), undefined);
});

test("an action step says it asks for your approval each time; where, the first and a value from an earlier step in words", () => {
  const task: Task = {
    name: "invoice thanks", kind: "fixed run", accounts: ["acc-g"], when: "by hand",
    what: { steps: [
      { id: "inbox", account: "acc-g", operation: "inbox.list", input: {} },
      { id: "reply", account: "acc-g", operation: "send-reply", input: { to: { $item: "fromAddress" }, body: "Thank you, I have paid it today, and I will pay the next one on time as well. Anna" },
        each: { $from: "inbox", items: "items", limit: 2, where: { field: "subject", contains: "Invoice" } } },
      { id: "again", account: "acc-gone", operation: "mail.open", input: { id: { $from: "inbox", path: "items" }, unread: true, tags: ["a", "b"] },
        each: { $from: "inbox", items: "data.messages", limit: 1, where: { field: "unread", equals: true }, orderBy: { field: "receivedAt", dir: "asc" } } },
    ] },
  };
  const [first, reply, again] = stepLines(task, accounts, operations);
  assert.deepEqual(first, { id: "inbox", n: 1, what: "List inbox on anna@gmail.test", how: "", action: false });
  assert.deepEqual(reply, { id: "reply", n: 2, what: "Send a reply on anna@gmail.test", action: true,
    how: "For each of the first 2 items of step 1 whose subject has “Invoice”. With its from address as to, and the text “Thank you, I have paid it today, and I will pay the next one…”." });
  assert.deepEqual(again, { id: "again", n: 3, what: "Mail open on one of your accounts", action: false,
    how: "For the message of step 1 whose unread is yes, the oldest by received at. With the items from step 1 as id, unread yes, and tags (2 values)." });
  assert.deepEqual(stepLines(task, accounts, operations, "nl").map((l) => [l.what, l.how]), [
    ["List inbox op anna@gmail.test", ""],
    ["Send a reply op anna@gmail.test", "Voor elk van de eerste 2 items van stap 1 waarvan subject “Invoice” bevat. Met de from address ervan als to, en the text “Thank you, I have paid it today, and I will pay the next one…”."],
    ["Mail open op een van je accounts", "Voor 1 van de messages van stap 1 waarvan unread ja is, de oudste op received at. Met de items uit stap 1 als id, unread ja, en tags (2 waarden)."],
  ]);
  const [read, , open] = stepsOf(task) as Step[];
  const one = { ...open, each: { $from: "inbox", items: "items", limit: 1, where: { field: "score", above: 10 }, orderBy: { field: "score", dir: "desc" } } };
  assert.equal(stepLines({ ...task, what: { steps: [read, one] } } as Task, accounts, operations, "nl")[1]!.how.split(".")[0],
    "Voor 1 van de items van stap 1 waarvan score boven 10 is, met de hoogste score");
  assert.equal(stepLines({ ...task, what: { steps: [read, { ...one, input: {}, each: { $from: "inbox", items: "items", limit: 1 } }] } } as Task, accounts, operations, "nl")[1]!.how,
    "Voor de eerste van de items van stap 1.");
});

test("a flow is one sentence: what is read on which account goes to which site, as which input", () => {
  const flow: Flow = { from: { account: "acc-g", operation: "inbox.list", path: "items[].subject" }, to: { account: "acc-r", operation: "search.list", input: "query" } };
  assert.equal(flowWords(flow, accounts, operations, packages),
    "What your assistant reads on anna@gmail.test (the subject of each item in “List inbox”) is sent to Reddit (u/annadv) as the query for “Search posts”.");
  assert.equal(flowWords({ from: { account: "acc-x", operation: "profile.get", path: "data.handle" }, to: { account: "acc-y", operation: "dm.send", input: "to" } }, accounts, operations, packages),
    "What your assistant reads on one of your accounts (the data handle from “Profile get”) is sent to another site as the to for “Dm send”.");
  assert.equal(flowWords(flow, accounts, operations, packages, "nl"),
    "Wat je assistent leest op anna@gmail.test (de subject van ieder item in “List inbox”) gaat naar Reddit (u/annadv) als de query voor “Search posts”.");
  assert.equal(flowWords({ from: { account: "acc-x", operation: "profile.get", path: "data.handle" }, to: { account: "acc-y", operation: "dm.send", input: "to" } }, accounts, operations, packages, "nl"),
    "Wat je assistent leest op een van je accounts (de data handle uit “Profile get”) gaat naar een andere site als de to voor “Dm send”.");
  assert.equal(sameFlows([flow], [structuredClone(flow)]), true);
  assert.equal(sameFlows([flow], [{ ...flow, to: { ...flow.to, input: "subreddit" } }]), false);
  assert.equal(sameFlows([], []), true);
});

test("a fixed run's summary in the chosen language: its steps, and the items of the check that woke it", () => {
  const result = (json: unknown): Result => ({ task: "t", run: 1, at: 0, markdown: "A fixed run of 2 steps:\n- List inbox on anna@gmail.test", json });
  assert.equal(runSummary(result({ steps: { a: {}, b: [] } })), "A fixed run of 2 steps.");
  assert.equal(runSummary(result({ steps: { a: {}, b: [] } }), "nl"), "Een vaste reeks van 2 stappen.");
  assert.equal(runSummary(result({ steps: { a: {} }, woken: [{ id: "m1" }] })), "A fixed run of 1 step, woken by 1 item of the check.");
  assert.equal(runSummary(result({ steps: { a: {} }, woken: [{ id: "m1" }, { id: "m2" }] }), "nl"), "Een vaste reeks van 1 stap, gestart doordat de controle 2 items vond.");
  assert.equal(runSummary(result({ reads: [] })), undefined, "a result kept before steps has none");
});

test("a result of chained steps: each step's output under its line, an each step per item by the item's own words, skipped items said plainly, an action what became of it", () => {
  const feed = sample("reddit", "feed.list");
  const comments = sample("reddit", "post.comments");
  const result: Result = { task: digest.name, run: 7, at: 0, markdown: "A fixed run of 2 steps:\n- List a feed on u/annadv\n- List a post's comments on u/annadv, 1 time, 1 skipped",
    json: { steps: { posts: feed, comments: [{ item: feed.items[0].id, output: comments }] }, skipped: { comments: [{ item: 1, reason: { kind: "step stopped", step: "comments", detail: "the value at post is missing" } }] } } };
  const shown = stepResults(result, { ...digest, kind: "fixed run" }, accounts, operations, how)!;
  assert.equal(shown.length, 2);
  assert.equal(shown[0]!.line.what, "List a feed on u/annadv");
  assert.equal(shown[0]!.output?.kind, "rows");
  assert.equal(shown[1]!.groups?.length, 1);
  assert.equal(shown[1]!.groups![0]!.label, "Fewer trains between Utrecht and Amersfoort this weekend", "the item by its own lead, not its id");
  assert.equal(shown[1]!.groups![0]!.output?.kind, "rows");
  assert.deepEqual(shown[1]!.skipped, { words: "1 of 2 skipped. One of its steps couldn't go on.", items: [] });

  const thanks: Task = { name: "t", kind: "fixed run", accounts: ["acc-g"], when: "by hand", what: { steps: [
    { id: "inbox", account: "acc-g", operation: "inbox.list" },
    { id: "reply", account: "acc-g", operation: "send-reply", input: { to: { $item: "fromAddress" } }, each: { $from: "inbox", items: "items", limit: 3 } },
    { id: "last", account: "acc-g", operation: "send-reply", input: { to: "jan@example.test" } },
  ] } };
  const inbox = sample("gmail", "inbox.list");
  const acted = stepResults({ task: "t", run: 8, at: 0, markdown: "", json: {
    steps: { inbox, reply: [{ item: inbox.items[0].id, output: { messageId: "m-1", url: "https://mail.test/m-1" } }], last: null },
    skipped: { reply: [{ item: inbox.items[1].id, reason: { kind: "action not done", action: "act-3", status: "denied" } }, { item: 5, reason: { kind: "action not done", action: "act-5", status: "failed" } }] },
  } }, thanks, accounts, operations, how)!;
  assert.equal(acted[1]!.line.action, true);
  assert.deepEqual(acted[1]!.groups, [{ label: inbox.items[0].subject, output: null, done: "Approved and done." }]);
  assert.deepEqual(acted[1]!.skipped, { words: "2 of 3 skipped:", items: [
    { label: inbox.items[1].subject, reason: "You declined its action, so nothing was sent." }, { label: "Item 6", reason: "Its action didn't work, and nothing was sent." }] });
  assert.deepEqual(acted[2], { line: acted[2]!.line, output: null, done: "Approved and done." });

  const nl = stepResults({ task: "t", run: 8, at: 0, markdown: "", json: {
    steps: { inbox, reply: [{ item: inbox.items[0].id, output: null }], last: null },
    skipped: { reply: [{ item: inbox.items[1].id, reason: { kind: "action not done", action: "act-3", status: "denied" } }, { item: 5, reason: null }] },
  } }, thanks, accounts, operations, { ...how, lang: "nl" })!;
  assert.equal(nl[1]!.line.what, "Send a reply op anna@gmail.test");
  assert.equal(nl[1]!.groups![0]!.done, "Goedgekeurd en gedaan.");
  assert.deepEqual(nl[1]!.skipped, { words: "2 van 3 overgeslagen:", items: [
    { label: inbox.items[1].subject, reason: "Je hebt de actie afgewezen, dus er is niets verstuurd." }, { label: "Item 6", reason: "Er ging iets mis. Probeer het zo opnieuw." }] });
  assert.equal(nl[2]!.done, "Goedgekeurd en gedaan.");
});

test("a result without steps, or of another kind, has no steps to show; a step the task no longer has is named by its id", () => {
  const result = (json?: unknown): Result => ({ task: "t", run: 1, at: 0, markdown: "x", ...(json === undefined ? {} : { json }) });
  const fixed = { ...digest, kind: "fixed run" } as Task;
  assert.equal(stepResults(result(), fixed, accounts, operations), undefined);
  assert.equal(stepResults(result({ reads: [] }), fixed, accounts, operations), undefined, "a result kept before steps: its reads");
  assert.equal(stepResults(result({ steps: {} }), digest, accounts, operations), undefined, "one question's result is its answer");
  const gone = stepResults(result({ steps: { posts: { items: [] }, older: { note: "kept" } } }), fixed, accounts, operations)!;
  assert.deepEqual(gone.map((s) => s.line.what), ["List a feed on u/annadv", "Older"]);
});

test("a run waits for your approval while it goes on and an action it asked for is pending; the connection engine's own status wins", () => {
  const asked = (status: RunAction["status"], expiresAt = Date.now() + 60_000): RunAction =>
    ({ id: "act-8", run: 51, account: "acc-g", operation: "send-reply", expiresAt, status, askedAt: 1, statusAt: 1 });
  assert.equal(waitingApproval({ outcome: null, approvals: [asked("pending")] })?.id, "act-8");
  assert.equal(waitingApproval({ outcome: null, approvals: [asked("asking")] })?.id, "act-8", "asking from AE");
  assert.equal(waitingApproval({ outcome: null, approvals: [asked("running")] }, [{ id: "act-8", status: "asking" } as Action])?.id, "act-8", "asking from CE");
  assert.equal(waitingApproval({ outcome: { kind: "done" }, approvals: [asked("pending")] }), undefined);
  assert.equal(waitingApproval({ outcome: null, approvals: [asked("done")] }), undefined);
  assert.equal(waitingApproval({ outcome: null, approvals: [asked("pending", Date.now() - 1)] }), undefined, "expired");
  assert.equal(waitingApproval({ outcome: null, approvals: [asked("pending")] }, [{ id: "act-8", status: "running" } as Action]), undefined);
  assert.equal(waitingApproval({ outcome: null, approvals: [] }), undefined);
});

test("a step once per text of a list setting: its line names the setting, its result each text under its own words (gallery-1)", () => {
  const people: Task = { name: "People", kind: "fixed run", accounts: ["acc-r"], when: "by hand",
    settings: { subs: { kind: "list", label: "Subreddits", value: ["Utrecht", "Amsterdam"] } },
    what: { steps: [{ id: "posts", account: "acc-r", operation: "feed.list", input: { subreddit: { $item: "value" } }, each: { $setting: "subs", limit: 5 } }] } } as Task;
  assert.equal(stepLines(people, accounts, operations)[0]!.how, "Once for each in “Subreddits”. With its value as subreddit.");
  assert.match(stepLines(people, accounts, operations, "nl")[0]!.how, /^Eén keer voor elk in “Subreddits”\./);
  const feed = sample("reddit", "feed.list");
  const shown = stepResults({ task: "People", run: 1, at: 0, markdown: "", json: { steps: { posts: [{ item: "Utrecht", output: feed }, { item: "Amsterdam", output: feed }] } } }, people, accounts, operations, how)!;
  assert.deepEqual(shown[0]!.groups!.map((g) => g.label), ["Utrecht", "Amsterdam"]);
});
