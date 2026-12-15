import { sha256hex } from "@yourcanvas/protocol/signing";
import { canonical } from "@yourcanvas/protocol/canonical";
import type { Account, Action, LogLine, Operation, Package } from "@yourcanvas/protocol/contracts/connection-engine";
import type { Action as RunAction } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { Outcome } from "@yourcanvas/protocol/codes";
import { Client } from "../../lib/client.ts";
import type { Place } from "../../lib/connect.ts";
import { setHomePlace } from "../../lib/home-place.ts";
import { FrontDoorError } from "../../lib/errors.ts";
import type { PairedDevice } from "../../lib/device-key.ts";
import type { Sender } from "../../lib/sender.ts";
import type { ConversationRead, Device, HarnessSignInStatus, Message, Part, Proposal, Run, SupervisorState, Task, TaskSummary } from "../../lib/types.ts";
import { memoryAccount } from "./account.ts";
import { memoryConnect } from "./connect.ts";
import { type AssistantEventStored, type StandInAssistantEngine, standInAssistantEngine } from "./assistant-engine.ts";
import type { MemoryCanvases } from "./canvases.ts";
import { RECIPES } from "./recipes.ts";
import { inboxResult, inboxTile as openingInbox, sampleItemRead, subredditResult, subredditTile, telegramResult, telegramTile, whatsappResult, whatsappTile } from "./opened.ts";
import type { DrawnTile, Size } from "../../lib/canvases.ts";
import type { SignInLooks } from "./harness-sign-ins.ts";
import { memoryLikes } from "./likes.ts";
import { galleryServersIn, memoryMcp, sampleGalleryServers, sampleMcp, sampleRemotes } from "./mcp.ts";
import { accountsIn, actionsIn, CATALOGUE, catalogueIn, IDEA_READS, keepTest, OPEN_PACKAGES, operationsIn, packagesIn, sampleOutput, grantFields, grantMatches, setPacing, standardPacing, switchOnOwn, switchOperation, switchVersion, withHeld } from "./reads.ts";
import { GMAIL_VERSIONS, twoVersions } from "./versions.ts";
import { engineStream, loginsRoute, sampleLogins, sampleSiteSignIns } from "./sign-ins.ts";
import { galleryIndexOf, iconRoute, WIDGET_FILES } from "./widgets.ts";

const GALLERY_SERVERS = sampleGalleryServers();

const DONE: Outcome = { kind: "done" };

const NOW = Date.now();
const iso = (ms: number) => new Date(NOW + ms).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const TZ = "Europe/Amsterdam";

const read = (operation: string, account = "acc-gmail"): Part => ({ kind: "tool call", tool: "run_read", engine: "connection engine", operation, account });
const text = (t: string): Part => ({ kind: "text", text: t });
const INBOX_TILE = "I proposed a tile with a task, “new mail in my inbox”: every 15 minutes it reads your inbox on Gmail and shows the newest mail, without AI. Try it below.";
const INBOX_TILE_NL = "Ik heb een tegel met een taak voorgesteld, “new mail in my inbox”: elk kwartier leest hij je inbox op Gmail en laat hij de nieuwste mail zien, zonder AI. Probeer hem hieronder.";
const X_TILE = "I proposed a tile with a task: every hour it reads your X timeline and shows the newest posts, without AI. Try it below.";
const X_TILE_NL = "Ik heb een tegel met een taak voorgesteld: elk uur leest hij je X-tijdlijn en laat hij de nieuwste posts zien, zonder AI. Probeer hem hieronder.";
const SAMPLE_ANSWER = "This is sample data, so nothing was read and nothing goes anywhere.\n\nWith your home connected, your assistant answers here as it writes:\n\n- what it does, one line per step\n- what it asks you to approve, where it asks";

const device: PairedDevice = { id: "dev-anna-mac", name: "Anna's MacBook", fingerprint: "7f3a-91c2-4d0e-b815" };

function nextAt(hour: number, minute: number, weekdays = false): number {
  const d = new Date(NOW);
  d.setHours(hour, minute, 0, 0);
  while (d.getTime() <= NOW || (weekdays && (d.getDay() === 0 || d.getDay() === 6))) d.setDate(d.getDate() + 1);
  return d.getTime();
}

async function world() {
  const packages: Package[] = [
    { id: "gmail", name: "Gmail", kind: "signed-in", category: "mail", settings: { type: "object", properties: {} }, operations: ["inbox", "thread", "send-reply", "inbox.list", "mail.open"] },
    { id: "reddit", name: "Reddit", kind: "signed-in", category: "social", settings: { type: "object", properties: {} }, operations: ["subreddit-top", "post-comments", "search", "comment", "feed.list", "post.comments"] },
    { id: "x", name: "X", kind: "signed-in", category: "social", settings: { type: "object", properties: {} }, operations: ["timeline", "post", "home.list"] },
    ...OPEN_PACKAGES,
  ];
  const accounts: Account[] = [
    { id: "acc-gmail", source: "gmail", name: "anna.devries@gmail.com", settings: {}, addedAt: iso(-12 * DAY), session: { state: "signed-in", since: iso(-12 * DAY), evidence: { kind: "read", at: iso(-6 * HOUR) } } },
    { id: "acc-reddit", source: "reddit", name: "u/annadv", settings: {}, addedAt: iso(-9 * DAY), session: { state: "signed-in", since: iso(-2 * DAY), evidence: { kind: "read", at: iso(-20 * HOUR) } } },
    { id: "acc-x", source: "x", name: "@annadevries", settings: {}, addedAt: iso(-9 * DAY), session: { state: "signed-out", since: iso(-3 * DAY), evidence: { kind: "read", at: iso(-3 * DAY) } } },
    { id: "acc-gmail-work", source: "gmail", name: "anna@studiohaven.nl", settings: {}, addedAt: iso(-4 * DAY), session: { state: "signed-in", since: iso(-4 * DAY), evidence: { kind: "sign-in", at: iso(-4 * DAY) } } },
    { id: "acc-weather", source: "weather", name: "Weather", settings: {}, addedAt: iso(-6 * DAY) },
  ];
  for (const a of accounts) if (a.session) a.pacing = standardPacing(a.id === "acc-gmail-work" ? { minIntervalMs: 3000, own: true } : {});
  if (new URLSearchParams(location.search).get("check") === "1") accounts[2]!.session = { state: "challenge", since: iso(-3 * DAY), evidence: { kind: "read", at: iso(-3 * DAY) } };
  const op = (source: string, id: string, title: string, description: string, effect: "read" | "action", on?: string[], extra: Partial<Operation> = {}): Operation =>
    ({ source, id, title, description, effect, digest: `${source}-${id}`.padEnd(64, "0"), input: { type: "object" }, output: { type: "object" }, ...(effect === "read" ? { on: on ?? [], test: {} } : {}), ...extra });
  const verified = (ago: number) => ({ at: iso(-ago), outcome: "verified" as const });
  const operations: Operation[] = [
    op("gmail", "inbox", "Read the inbox", "The newest messages: sender, subject and the first lines.", "read", ["acc-gmail", "acc-gmail-work"], { test: { "acc-gmail": verified(6 * HOUR) } }),
    op("gmail", "thread", "Read a conversation", "One conversation, every message in it.", "read", ["acc-gmail-work"]),
    op("gmail", "mail.open", "Open a mail", "One mail's whole text, as you open it in Gmail.", "read", ["acc-gmail"]),
    op("reddit", "post.comments", "Open a post", "A post with its comments, as you open it.", "read", ["acc-reddit"]),
    op("gmail", "send-reply", "Send a reply", "Replies in a conversation, from your address.", "action", undefined, { input: { type: "object", properties: { to: { type: "string" }, subject: { type: "string" }, body: { type: "string" } } } }),
    op("reddit", "subreddit-top", "Top posts of a subreddit", "Today's top posts, with their scores.", "read", ["acc-reddit"], {
      test: { "acc-reddit": verified(12 * MIN) },
      input: { type: "object", properties: { subreddit: { type: "string", pattern: "^[A-Za-z0-9_]{2,21}$" }, sort: { enum: ["hot", "new", "top", "rising"] }, limit: { type: "integer", minimum: 1, maximum: 100 } }, required: ["limit"], additionalProperties: false },
    }),
    op("reddit", "post-comments", "Read a post's comments", "A post's comments, the best first.", "read", ["acc-reddit"], { test: { "acc-reddit": { at: iso(-50 * MIN), outcome: "failed", reason: "incomplete" } } }),
    op("reddit", "search", "Search posts", "Searches all of Reddit, or one subreddit, for the words you give, and reads the title, subreddit, author, score and time of at most 25 posts, newest first.", "read", [], { test: { "acc-reddit": verified(3 * DAY) }, input: { type: "object", properties: { query: { type: "string", title: "Search words" } } } }),
    op("reddit", "comment", "Post a comment", "Comments under a post, as you.", "action"),
    op("x", "timeline", "Read your timeline", "The newest posts of the people you follow.", "read", ["acc-x"], {
      input: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 100 } }, required: ["limit"], additionalProperties: false },
    }),
    op("x", "post", "Post", "Posts on X, as you.", "action"),
    ...IDEA_READS.map((o) => ({ ...o, on: o.source === "gmail" ? ["acc-gmail", "acc-gmail-work"] : o.source === "reddit" ? ["acc-reddit"] : o.source === "x" ? ["acc-x"] : o.source === "weather" ? ["acc-weather"] : [], test: {} })),
  ];

  const reply = canonical({
    to: "jan@verhuurutrecht.nl",
    subject: "Re: Boiler service on Thursday",
    body: "Hi Jan,\n\nThursday between 9 and 12 works for me. I'll be home all morning; the boiler is in the cupboard next to the bathroom.\n\nBest,\nAnna",
  });
  const fieldsFor = async (id: string, account: Account, operation: string, input: string, expiresAt: string) =>
    canonical({ account: { id: account.id, source: account.source, name: account.name }, digest: `${account.source}-${operation}`.padEnd(64, "0"), engine: "home-server", expiresAt, inputSha256: await sha256hex(input), nonce: `n-${id}`, operation });
  const action = async (id: string, account: Account, operation: string, input: string, status: Action["status"], askedAgo: number, more: Partial<Action> = {}): Promise<Action> => {
    const expiresAt = iso(-askedAgo + 15 * MIN);
    return {
      id, status, account: account.id, source: account.source, operation, digest: `${account.source}-${operation}`.padEnd(64, "0"), askedBy: "token:t-41",
      askedAt: iso(-askedAgo), expiresAt, fields: await fieldsFor(id, account, operation, input, expiresAt), input,
      approvedBy: null, deniedBy: null, reason: null, reasonInput: null, detail: null, receipt: null, after: null, settledBy: null, askedAgain: null, ...more,
    };
  };
  const [gmail, reddit, x] = accounts as [Account, Account, Account];
  const asked = new URLSearchParams(location.search);
  if (asked.get("versions") === "1") twoVersions(packages, accounts, operations, CATALOGUE);
  if (asked.get("withdrawn") === "1") packages.find((p) => p.id === "x")!.withdrawn = "X changed its terms for automated reading; this source is paused until it follows them again.";
  const actions: Action[] = [
    await action("act-7", gmail, "send-reply", reply, "pending", 3 * MIN + 20_000),
    await action("act-8", gmail, "send-reply", canonical({ to: "facturen@studiohaven.nl", subject: "Re: Invoice November", body: "Thank you, Marloes. I have paid it today.\n\nAnna" }), "pending", 7 * MIN, { askedBy: "token:t-43" }),
    await action("act-6", x, "post", canonical({ text: "Three days of rain in Utrecht and the canals are the fullest I've seen them. Worth a walk tonight." }), "done", 5 * HOUR, { approvedBy: device.id }),
    await action("act-5", reddit, "comment", canonical({ post: "t3_1h8k2", text: "We had the same problem; a new thermostat battery fixed it." }), "denied", 26 * HOUR, { deniedBy: device.id }),
    await action("act-4", gmail, "send-reply", canonical({ to: "marloes@studiohaven.nl", subject: "Re: Invoice November", body: "Thanks, paid today." }), "expired", 2 * DAY),
    await action("act-9", gmail, "send-reply", canonical({ to: "info@glazenwasserijlombok.nl", subject: "Re: Invoice window cleaning October", body: "Thank you, Henk. Paid today.\n\nAnna" }), "failed", 5 * HOUR + 40_000, { approvedBy: device.id }),
    await action("act-10", reddit, "comment", canonical({ post: "t3_1h9q0", text: "Thanks, the bleed valve did it." }), "uncertain", 5 * HOUR + 20_000, { approvedBy: device.id }),
  ];
  if (asked.get("busy") === "1") actions.push(await action("act-11", gmail, "send-reply", canonical({ to: "jan@verhuurutrecht.nl", subject: "Re: Keys", body: "Under the mat." }), "running", MIN, { approvedBy: device.id }));

  const engine = (state: SupervisorState["connectionEngine"]["state"], version: string, restarts = 0, lastExit: string | null = null) =>
    ({ state, since: iso(-restarts * 40 * MIN - 2 * HOUR), restarts, lastExit, health: { version } });
  const state: SupervisorState = {
    supervisor: { version: "0.1.0", startedAt: iso(-2 * DAY) },
    frontDoor: { address: "https://127.0.0.1:7443", certificate: "3f9a0c4e7b21d8a6e5c1f0b9d2a47e83c6b15f02e9d8a7c4b3e1f60d5a92c7b8", connect: null },
    engineMachine: { kind: "krun" },
    connectionEngine: engine("running", "0.1.0"),
    assistantEngine: engine("running", "0.2.0", 1, "It exited with code 1."),
    lock: "off",
    remembered: [],
  };

  const tasks: TaskSummary[] = [
    { name: "morning mail", kind: "one question", when: { rrule: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=7;BYMINUTE=30", timeZone: TZ }, on: true, pin: null, next: nextAt(7, 30, true), last: { run: 44, at: NOW - 6 * HOUR + 48_000, outcome: DONE, ok: true }, running: null, waiting: null, paused: null },
    { name: "what r/Utrecht talks about", kind: "one question", when: { rrule: "FREQ=DAILY;BYHOUR=18;BYMINUTE=0", timeZone: TZ }, on: true, pin: { harness: "codex", model: "gpt-6.2-codex", effort: "high", typed: false }, next: nextAt(18, 0), last: { run: 43, at: NOW - 20 * HOUR + 48_000, outcome: DONE, ok: true }, running: null, waiting: null, paused: null },
    { name: "reply to landlord", kind: "agent run", when: "by hand", on: true, pin: null, next: null, last: null, running: 45, waiting: null, paused: null },
    { name: "new mail", kind: "fixed run", when: { rrule: "FREQ=HOURLY;INTERVAL=1", timeZone: TZ }, on: true, pin: null, next: NOW + 35 * MIN, last: { run: 50, at: NOW - 25 * MIN + 48_000, outcome: DONE, ok: true }, running: null, waiting: null, paused: null },
    { name: "invoice thanks", kind: "fixed run", when: { rrule: "FREQ=DAILY;BYHOUR=9;BYMINUTE=0", timeZone: TZ }, on: true, pin: null, next: nextAt(9, 0), last: { run: 47, at: NOW - 6 * DAY + 48_000, outcome: DONE, ok: true }, running: 51, waiting: { for: "approval", run: 51, action: "act-8" }, paused: null },
    { name: "x timeline", kind: "fixed run", when: { rrule: "FREQ=HOURLY;INTERVAL=2", timeZone: TZ }, on: false, pin: null, next: null, last: { run: 39, at: NOW - 3 * DAY + 48_000, outcome: { kind: "sign in again" }, ok: false }, running: null, waiting: null, paused: "by hand" },
    { name: "bills due", kind: "one question", when: { rrule: "FREQ=DAILY;BYHOUR=8;BYMINUTE=0", timeZone: TZ }, on: false, pin: null, next: null, last: null, running: null, waiting: null, paused: "on no canvas" },
    { name: "parcels on the way", kind: "fixed run", when: { rrule: "FREQ=HOURLY;INTERVAL=1", timeZone: TZ }, on: false, pin: null, next: null, last: null, running: null, waiting: null, paused: "on no canvas" },
    { name: "r/Utrecht this weekend", kind: "fixed run", when: { rrule: "FREQ=DAILY;BYHOUR=9;BYMINUTE=0", timeZone: TZ }, on: false, pin: null, next: null, last: { run: 36, at: NOW - 5 * DAY, outcome: DONE, ok: true }, running: null, waiting: null, paused: "on no canvas" },
  ];
  const fullTask = (name: string) => {
    const s = tasks.find((t) => t.name === name)!;
    const what: Record<string, Record<string, unknown>> = {
      "morning mail": { steps: [{ id: "inbox", account: "acc-gmail", operation: "inbox", input: { limit: 30 } }], prompt: "Tell me which of these mails need me today, in three lines at most." },
      "what r/Utrecht talks about": { steps: [
        { id: "posts", account: "acc-reddit", operation: "subreddit-top", input: { subreddit: "Utrecht", sort: "hot", limit: 25 } },
        { id: "comments", account: "acc-reddit", operation: "post-comments", input: { post: { $item: "id" }, limit: 20 }, each: { $from: "posts", items: "items", limit: 3, orderBy: { field: "comments", dir: "desc" } } },
      ], prompt: "What does r/Utrecht talk about today? Three short lines, and say which thread is the liveliest." },
      "reply to landlord": { prompt: "Answer Jan's mail about the boiler service: Thursday morning works." },
      "new mail": { steps: [{ id: "inbox", account: "acc-gmail", operation: "inbox", input: { limit: 20 } }] },
      "invoice thanks": { steps: [
        { id: "inbox", account: "acc-gmail", operation: "inbox", input: { limit: 20 } },
        { id: "thanks", account: "acc-gmail", operation: "send-reply", input: { to: { $item: "fromAddress" }, subject: { $item: "subject" }, body: "Thank you. I have paid it today.\n\nAnna" },
          each: { $from: "inbox", items: "items", limit: 3, where: { field: "subject", contains: "Invoice" } } },
      ] },
      "x timeline": { steps: [{ id: "timeline", account: "acc-x", operation: "timeline", input: {} }] },
      "bills due": { steps: [{ id: "inbox", account: "acc-gmail", operation: "inbox", input: { limit: 30 } }], prompt: "Which bills are due in the next two weeks, and what do they cost?" },
      "parcels on the way": { steps: [{ id: "inbox", account: "acc-gmail", operation: "inbox", input: { limit: 20 } }] },
      "r/Utrecht this weekend": { steps: [{ id: "posts", account: "acc-reddit", operation: "subreddit-top", input: { subreddit: "Utrecht", sort: "top", limit: 10 } }] },
    };
    return { task: { name, kind: s.kind, what: what[name]!, accounts: name.startsWith("x") ? ["acc-x"] : name.includes("r/") ? ["acc-reddit"] : ["acc-gmail"], when: s.when, on: s.on }, pin: s.pin, flows: [], next: s.next, last: s.last, running: s.running, waiting: s.waiting, paused: s.paused };
  };
  const run = (id: number, task: string, startedAgo: number, outcome: Outcome | null, trigger: Run["trigger"] = "schedule", approvals: RunAction[] = [], more: Partial<Run> = {}): Run => ({
    id, task, trigger, kind: tasks.find((t) => t.name === task)!.kind, startedAt: NOW - startedAgo, endedAt: outcome === null ? null : NOW - startedAgo + 48_000, outcome,
    operations: [], approvals, lessShielded: [], turns: 4, queuedAt: null, harnessAt: null, notesChanged: false, resultSet: outcome?.kind === "done",
    harness: tasks.find((t) => t.name === task)!.kind === "fixed run" ? null : "claude code", switchedFrom: null, model: null, effort: null, effortSent: null, ...more,
  });
  const runs: Run[] = [
    run(45, "reply to landlord", 4 * MIN, null, "person"),
    run(51, "invoice thanks", 7 * MIN + 10_000, null, "schedule", [{ id: "act-8", run: 51, account: "acc-gmail", operation: "send-reply", expiresAt: NOW - 7 * MIN + 15 * MIN, status: "pending", askedAt: NOW - 7 * MIN, statusAt: NOW - 7 * MIN }]),
    run(47, "invoice thanks", 6 * DAY, DONE),
    run(44, "morning mail", 6 * HOUR, DONE, "schedule", [],
      { harness: "codex", switchedFrom: { harness: "claude code", reason: "waits for limit" } }),
    run(43, "what r/Utrecht talks about", 20 * HOUR, DONE, "schedule", [], { harness: "codex", model: "gpt-6.2-codex", effort: "high", effortSent: "high" }),
    run(42, "morning mail", 30 * HOUR, DONE, "schedule", [], { model: "opus", effort: "xhigh", effortSent: "high" }),
    run(50, "new mail", 25 * MIN, DONE), run(49, "new mail", 85 * MIN, DONE),
    run(41, "what r/Utrecht talks about", 44 * HOUR, DONE), run(40, "morning mail", 54 * HOUR, { kind: "at limit" }), run(39, "x timeline", 3 * DAY, { kind: "sign in again" }),
    run(37, "x timeline", 3 * DAY + 2 * HOUR, DONE),
  ];
  const mail = (from: string, fromAddress: string, subject: string, snippet: string, ago: number, unread: boolean) =>
    ({ id: `19a4${(ago / MIN).toString(16).padStart(12, "0")}`, from, fromAddress, subject, snippet, receivedAt: iso(-ago), unread });
  const inbox = [
    mail("Jan de Vries", "jan@verhuurutrecht.nl", "Boiler service on Thursday", "Hi Anna, the installer can come on Thursday or Friday morning between 9 and 12. Which suits you better? Jan", 40 * MIN, true),
    mail("Studio Haven", "facturen@studiohaven.nl", "Invoice November", "Dear Anna, attached is the invoice for November, € 240, due on Friday 21 November. Kind regards, Marloes", 2 * HOUR, true),
    mail("NS", "noreply@ns.nl", "Your journey on Saturday has changed", "Because of work on the line, fewer trains run between Utrecht Centraal and Amersfoort Centraal this weekend.", 3 * HOUR, false),
    mail("Sanne Bakker", "sanne.bakker@gmail.com", "Dinner on Sunday?", "We're thinking of the Indonesian place at the Oudegracht around seven. Are you two in?", 5 * HOUR, true),
    mail("Bol", "bestelling@bol.com", "Your order is on its way", "Your order 4021 7781 (a kettle) arrives tomorrow between 10:00 and 13:00.", 7 * HOUR, false),
    mail("Gemeente Utrecht", "noreply@utrecht.nl", "Your parking permit has been renewed", "Your parking permit for zone Lombok runs until 30 November 2027. You do not need to do anything.", 9 * HOUR, false),
    mail("Huisartsenpraktijk Lombok", "assistente@huisartslombok.nl", "Appointment reminder", "A reminder of your appointment on Tuesday 25 November at 10:20 with dr. Visser.", 20 * HOUR, false),
    mail("Pieter van Dam", "pieter@vandam-architecten.nl", "Drawings for the kitchen", "Hi Anna, here are the drawings with the window moved 40 cm to the left, as we discussed on site.", 26 * HOUR, false),
    mail("ING", "noreply@ing.nl", "Your statement for October is ready", "Your statement for October is ready to view in the app.", 30 * HOUR, false),
    mail("Tante Mieke", "mieke.devries@hetnet.nl", "Photos from the weekend", "Lovely to have you all here. I've put the photos of the walk along the Vecht in the album.", 2 * DAY, false),
    mail("Coolblue", "service@coolblue.nl", "How was your new washing machine?", "Tell us what you think of the Bosch Serie 6 and help others choose.", 2 * DAY + 4 * HOUR, false),
    mail("De Correspondent", "nieuwsbrief@decorrespondent.nl", "This week: why the trains run late", "Signals, staff and a network at its limits: what goes wrong on the Dutch railways, and what is being done.", 3 * DAY, false),
  ];
  const lastWeek = [
    mail("Glazenwasserij Lombok", "info@glazenwasserijlombok.nl", "Invoice window cleaning October", "Dear Anna, the invoice for the window cleaning of 14 October: € 35. Kind regards, Henk", 6 * DAY + 2 * HOUR, false),
    mail("Fietsenmaker De Spaak", "post@despaak.nl", "Invoice for your bike repair", "Hi Anna, the repair of the gears and a new chain came to € 62,50. Thanks!", 6 * DAY + 5 * HOUR, false),
    mail("Sanne Bakker", "sanne.bakker@gmail.com", "Photos from Ameland", "Here they are! The one with the seal is my favourite.", 6 * DAY + 9 * HOUR, false),
  ];
  const results: Record<string, { markdown: string; run: number; at: number; json?: unknown }> = {
    "new mail": { run: 50, at: NOW - 25 * MIN, markdown: "A fixed run of 1 step:\n- Read the inbox on anna.devries@gmail.com", json: { steps: { inbox: { items: inbox } } } },
    "invoice thanks": { run: 47, at: NOW - 6 * DAY + 40_000, markdown: "A fixed run of 2 steps:\n- Read the inbox on anna.devries@gmail.com\n- Send a reply on anna.devries@gmail.com, 1 time, 1 skipped", json: {
      steps: { inbox: { items: lastWeek }, thanks: [{ item: lastWeek[0]!.id, output: null }] },
      skipped: { thanks: [{ item: lastWeek[1]!.id, reason: { kind: "action not done", action: "act-3", status: "denied" } }] },
    } },
    "morning mail": { run: 44, at: NOW - 6 * HOUR + 48_000, markdown: "Two mails need you today:\n\n- **Jan (landlord)** asks when the boiler service can come: Thursday or Friday morning.\n- **Studio Haven** sent the November invoice, due on Friday.\n\nThe other 14 are newsletters and receipts." },
    "what r/Utrecht talks about": { run: 43, at: NOW - 20 * HOUR + 48_000, markdown: "- **The trains**: fewer run to Amersfoort this weekend; the liveliest thread, 212 comments, mostly about the buses that replace them.\n- **Bikes**: where to park now the Stationsplein shed is full by eight.\n- **The rain**: the canals are the fullest in years, with photos from the Oudegracht." },
  };
  const proposals: Proposal[] = [];
  const devices: Device[] = [
    { id: device.id, name: device.name, fingerprint: device.fingerprint, pairedAt: iso(-12 * DAY), addedBy: "host", revokedAt: null, revokedBy: null },
    { id: "dev-kitchen", name: "Kitchen iPad", fingerprint: "c41e-0b77-a3f2-6d19", pairedAt: iso(-5 * DAY), addedBy: device.id, revokedAt: null, revokedBy: null },
    { id: "dev-old", name: "Old phone", fingerprint: "11f0-c3d9-6e82-a4b1", pairedAt: iso(-20 * DAY), addedBy: device.id, revokedAt: iso(-8 * DAY), revokedBy: device.id },
  ];
  let n = 100;
  const line = (ago: number, who: string, event: string, detail: Record<string, unknown> | null = null): LogLine => ({ id: n++, at: iso(-ago), who, event, detail });
  const log: LogLine[] = [
    line(3 * DAY, "assistant-engine", "read", { account: "acc-x", operation: "timeline", outcome: "failed", reason: "signed-out" }),
    line(2 * DAY, "dev-anna-mac", "sign-in ended", { account: "acc-reddit", outcome: "signed in" }),
    line(30 * HOUR, "token:t-40", "read", { account: "acc-gmail", operation: "inbox", outcome: "verified" }),
    line(26 * HOUR, "dev-anna-mac", "action denied", { action: "act-5" }),
    line(20 * HOUR, "token:t-41", "read", { account: "acc-reddit", operation: "subreddit-top", outcome: "verified" }),
    line(5 * HOUR, "dev-anna-mac", "action approved", { action: "act-6" }),
    line(5 * HOUR - 30_000, "engine", "action finished", { action: "act-6", outcome: DONE }),
    line(6 * HOUR, "token:t-41", "read", { account: "acc-gmail", operation: "inbox", outcome: "verified" }),
    ...["www.redditstatic.com", "events.reddit.com", "www.redditstatic.com", "w3-reporting.reddit.com", "alb.reddit.com", "www.google-analytics.com", "events.reddit.com", "accounts.google.com", "www.redditstatic.com", "s.youtube.com", "id.rlcdn.com"]
      .map((host, i) => line(4 * HOUR - i * 400, "token:t-41", "refused", { account: "acc-reddit", operation: "subreddit-top", by: "filter", method: "GET", address: `https://${host}/${i}.js` })),
    line(3 * MIN + 20_000, "token:t-42", "action asked", { action: "act-7", account: "acc-gmail", operation: "send-reply" }),
  ].sort((a, b) => a.at.localeCompare(b.at));

  const settings = { approvalExpiryMs: 15 * MIN };
  return { packages, accounts, operations, actions, state, tasks, fullTask, runs, results, proposals, devices, log, settings };
}

const SAMPLE_PICTURES = { "city-blue-hour": "c1".repeat(32), "misty-forest": "f0".repeat(32) } as const;

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
const refuse = (error: string, status: number, kind?: string) => json({ error, ...(kind ? { kind } : {}) }, status);
type Listen = (send: (e: { id: string; type: string; at: number; data: Record<string, unknown> }) => void) => () => void;
const quietStream = (signal?: AbortSignal, listen?: Listen) => new Response(new ReadableStream({
  start(c) {
    const write = (text: string) => c.enqueue(new TextEncoder().encode(text));
    write(": open\n\n");
    const ping = setInterval(() => write(": ping\n\n"), 30_000);
    const stop = listen?.((e) => write(`id: ${e.id}\nevent: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`));
    signal?.addEventListener("abort", () => (clearInterval(ping), stop?.(), c.close()));
  },
}), { headers: { "content-type": "text/event-stream" } });

function inboxTile(id: number, from: Proposal["from"], at: number): Proposal {
  const name = id === 6 ? "new mail in my inbox" : `new mail in my inbox ${id}`;
  return { id, change: "new", name, from, at, changedFields: null, flows: [],
    task: { name, kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-gmail", operation: "inbox.list", input: {} }] }, accounts: ["acc-gmail"], when: { rrule: "FREQ=MINUTELY;INTERVAL=15", timeZone: TZ } },
    tile: { task: name, label: "Inbox", sub: "Gmail", view: { type: "repeat", items: { $from: "inbox", path: "items" }, limit: 4, divide: true, fill: true, empty: "No new mail", item:
      { type: "row", gap: "sm", align: "start", children: [{ type: "text", role: "meta", value: { $item: "receivedAt", as: "time" } },
        { type: "col", gap: "none", grow: true, children: [{ type: "text", role: "title", lines: 1, value: { $item: "from" } }, { type: "text", role: "meta", lines: 1, value: { $item: "subject" } }] }] } } } };
}

function inboxOptions(id: number, from: Proposal["from"], at: number): Proposal {
  const name = `waiting on you ${id}`;
  const { people, figure, byTime } = inboxViews("inbox");
  const tile = (view: unknown, size: string, label: string) => ({ task: name, label, sub: "Gmail", size, view }) as never;
  return { id, change: "new", name, from, at, changedFields: null, flows: [], tile: null,
    task: { name, kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-gmail", operation: "inbox.list", input: {} }] }, accounts: ["acc-gmail"], when: { rrule: "FREQ=MINUTELY;INTERVAL=15", timeZone: TZ } },
    options: [
      { tile: tile(people, "square", "Waiting on you"), why: "Who wrote, about what, and how long ago." },
      { tile: tile(figure, "wide", "Unread"), why: "How many wait, and who wrote last, at a glance." },
      { tile: tile(byTime, "wide", "By time"), why: "When each came in first, so the long waits stand out." },
    ] };
}

function inboxViews(step: string) {
  const items = { $from: step, path: "items" };
  const people = { type: "repeat", items, divide: true, fill: true, more: "{n} more waiting", empty: "Nobody waits on you", item: { type: "row", gap: "sm", children: [
    { type: "avatar", name: { $item: "from" }, size: "md", priority: "low" },
    { type: "col", gap: "none", grow: true, children: [{ type: "text", role: "title", lines: 1, value: { $item: "from" } }, { type: "text", role: "meta", lines: 1, value: { $item: "subject" } }] },
    { type: "text", role: "meta", value: { $item: "receivedAt", as: "relative" } }] } };
  const figure = { type: "row", gap: "md", align: "end", children: [
    { type: "col", gap: "xs", children: [{ type: "text", role: "figure", parts: [{ count: { ...items, where: { field: "unread" } } }] }, { type: "text", role: "meta", lines: 1, value: "unread" }] },
    { type: "col", gap: "xs", grow: true, children: [{ type: "text", role: "kicker", value: "Newest" }, { type: "text", role: "title", lines: 1, value: { ...items, first: "from" } }, { type: "text", role: "meta", lines: 1, value: { ...items, first: "subject" } }] }] };
  const byTime = { type: "repeat", items, gap: "sm", fill: true, more: "{n} more", item: { type: "row", gap: "sm", align: "base", children: [
    { type: "badge", value: { $item: "receivedAt", as: "relative" } }, { type: "text", role: "body", lines: 1, grow: true, parts: [{ $item: "from" }, " · ", { $item: "subject" }] }] } };
  return { people, figure, byTime } as Record<"people" | "figure" | "byTime", never>;
}

function inboxIdeas(first: number, from: Proposal["from"], at: number, widget = 2): Proposal[] {
  const views = inboxViews("waiting");
  const ideas = [
    ["Show who waits longest first", "Each mail by when it came in, the oldest standing out", views.byTime],
    ["Count them, and show the newest", "One number for how many wait, and who wrote last", views.figure],
    ["Show the people, with their faces", "Their initials beside each name, and how long ago they wrote", views.people],
  ] as const;
  return ideas.map(([title, why, view], i) => ({ id: first + i, change: "change", name: "morning mail", from, at, changedFields: ["what"], flows: [], widget,
    suggestion: { title, why },
    task: { name: "morning mail", kind: "fixed run", what: { steps: [{ id: "waiting", account: "acc-gmail", operation: "inbox.list", input: {} }] }, accounts: ["acc-gmail"], when: { rrule: "FREQ=MINUTELY;INTERVAL=15", timeZone: TZ } },
    tile: { task: "morning mail", label: "Waiting on you", sub: "Clients", view } }));
}

function timelineTile(id: number, from: Proposal["from"], at: number): Proposal {
  const name = `my x timeline ${id}`;
  return { id, change: "new", name, from, at, changedFields: null, flows: [],
    task: { name, kind: "fixed run", what: { steps: [{ id: "timeline", account: "acc-x", operation: "home.list", input: {} }] }, accounts: ["acc-x"], when: { rrule: "FREQ=HOURLY", timeZone: TZ } },
    tile: { task: name, label: "X", sub: "Timeline", view: { type: "repeat", items: { $from: "timeline", path: "items" }, limit: 4, divide: true, fill: true, item:
      { type: "col", gap: "xs", children: [{ type: "text", role: "title", lines: 2, value: { $item: "text" } }, { type: "text", role: "meta", lines: 1, value: { $item: "name" } }] } } } };
}

function sampleTalks(proposals: Proposal[]) {
  const p = (part: Part, ago: number) => ({ at: NOW - ago, part });
  const times = (sentAgo: number, parts: { at: number }[], ended = true) =>
    ({ queuedAt: NOW - sentAgo + 200, harnessAt: NOW - sentAgo + 1_800, endedAt: ended ? (parts.at(-1)?.at ?? NOW - sentAgo + 2_000) + 1_400 : null });
  const msg = (m: Omit<Message, "queuedAt" | "harnessAt" | "endedAt">, sentAgo: number): Message => ({ suggests: null, continues: null, ...m, ...times(sentAgo, m.parts, m.outcome !== null) });
  const QUESTION: Part = { kind: "question", question: "What should I keep an eye on?", choices: ["Mail from people, not newsletters", "Invoices and payment reminders", "Everything new"], recommended: true };
  const JAN_WHEN: Part = { kind: "question", question: "Which morning shall I offer him?", choices: ["Thursday, 9 to 12", "Friday, 13 to 16"], recommended: true };
  const MAIL_WIDGET = "Yes: I proposed a widget. Every 15 minutes it reads your inbox and shows the newest mail, without AI.";
  const FIND: Part = { kind: "tool call", tool: "find_source", engine: "assistant engine" };
  const PROPOSE: Part = { kind: "tool call", tool: "propose_source", engine: "assistant engine" };
  const WEATHER = "To know the weather I need a source for it. I proposed one below; once you add it, ask me again.";
  const KAMER = "That needs the Tweede Kamer's open data. I proposed it below.";
  const PRICES = "For the prices I need Energy prices. I proposed it below: once it is added, I can show you the cheapest hours.";
  const THREE_WAYS = "Three ways to keep an eye on them. Each uses your real mail:";
  const ADDED = "Added “Waiting on you” to Morning. It reads your inbox every 15 minutes, without AI.";
  const JAN = "Jan wrote yesterday at 16:40. He wants to know when the boiler service can come by:\n\n- **Thursday** between 9 and 12, or\n- **Friday** between 13 and 16.\n\nHe asks you to reply by Wednesday, so he can book the engineer.";
  const list: { read: Omit<ConversationRead, "conversation"> & { conversation: Omit<ConversationRead["conversation"], "lastAt"> } }[] = [
    { read: { conversation: { id: 10, harness: "claude code", title: "Keep an eye on my inbox", startedAt: NOW - MIN, messages: 1, running: null }, messages: [
      msg({ id: 27, run: 58, text: "Can you keep an eye on my inbox for me?", sentAt: NOW - MIN, outcome: DONE, answer: "You get about twenty mails a day; most are newsletters and receipts.",
        parts: [p(read("inbox"), MIN - 4_000), p(read("thread"), MIN - 9_000), p(text("You get about twenty mails a day; most are newsletters and receipts."), MIN - 21_000), p(QUESTION, MIN - 22_000)] }, MIN),
    ] } },
    { read: { conversation: { id: 12, harness: "claude code", title: "Clients waiting on an answer", startedAt: NOW - 30_000, messages: 1, running: null }, messages: [
      msg({ id: 28, run: 59, text: "Show which clients are waiting on an answer from me, and for how many days.", sentAt: NOW - 30_000, outcome: DONE, answer: THREE_WAYS,
        parts: [p(read("inbox.list"), 30_000 - 4_000), p({ kind: "tool call", tool: "preview_widget", engine: "assistant engine" }, 30_000 - 9_000),
          p({ kind: "tool call", tool: "propose_task", engine: "assistant engine" }, 30_000 - 14_000), p(text(THREE_WAYS), 30_000 - 15_000), p({ kind: "proposal", proposal: 8 }, 30_000 - 16_000)] }, 30_000),
    ] } },
    { read: { conversation: { id: 13, harness: "claude code", title: "Who waits on an answer", startedAt: NOW - 50 * MIN, messages: 2, running: null }, messages: [
      msg({ id: 29, run: 60, text: "Show which clients are waiting on an answer from me, and for how many days.", sentAt: NOW - 50 * MIN, outcome: DONE, answer: "I proposed a widget for it.",
        parts: [p(read("inbox.list"), 50 * MIN - 4_000), p(text("I proposed a widget for it."), 50 * MIN - 9_000)] }, 50 * MIN),
      msg({ id: 30, run: 61, text: "The person said yes: the widget you proposed stands on their canvas now.", suggests: 2, sentAt: NOW - 48 * MIN, outcome: DONE, answer: ADDED,
        parts: [p({ kind: "tool call", tool: "suggest_changes", engine: "assistant engine" }, 48 * MIN - 3_000), p(text(ADDED), 48 * MIN - 6_000),
          p({ kind: "proposal", proposal: 9 }, 48 * MIN - 7_000), p({ kind: "proposal", proposal: 10 }, 48 * MIN - 7_000), p({ kind: "proposal", proposal: 11 }, 48 * MIN - 7_000)] }, 48 * MIN),
    ] } },
    { read: { conversation: { id: 8, harness: "claude code", title: "New mail in my inbox", startedAt: NOW - 2 * MIN, messages: 1, running: null }, messages: [
      msg({ id: 23, run: 54, text: "New mail in my inbox", sentAt: NOW - 2 * MIN, outcome: DONE, answer: INBOX_TILE,
        parts: [p({ kind: "tool call", tool: "list_operations", engine: "connection engine" }, 2 * MIN - 5_000), p(read("inbox.list"), 2 * MIN - 9_000),
          p({ kind: "tool call", tool: "propose_task", engine: "assistant engine" }, 2 * MIN - 20_000), p({ kind: "proposal", proposal: 6 }, 2 * MIN - 21_000), p(text(INBOX_TILE), 2 * MIN - 24_000)] }, 2 * MIN),
    ] } },
    { read: { conversation: { id: 7, harness: "claude code", title: "What does Jan want about the boiler?", startedAt: NOW - 9 * MIN, messages: 2, running: null }, messages: [
      msg({ id: 21, run: 52, text: "What does Jan want about the boiler?", sentAt: NOW - 9 * MIN, outcome: DONE,
        answer: JAN,
        parts: [p(read("inbox"), 9 * MIN - 8_000), p(read("thread"), 9 * MIN - 14_000), p(text(JAN), 9 * MIN - 30_000), p(JAN_WHEN, 9 * MIN - 31_000)] }, 9 * MIN),
      msg({ id: 22, run: 53, text: "Tell him Thursday morning works. I'll be home, the boiler is in the cupboard next to the bathroom.", sentAt: NOW - 4 * MIN, outcome: { kind: "waiting for you", actions: ["act-7"] },
        answer: "I wrote the reply to Jan. It is sent once you approve it.",
        parts: [p(read("thread"), 4 * MIN - 6_000), p({ kind: "tool call", tool: "ask_action", engine: "connection engine", operation: "send-reply", account: "acc-gmail" }, 3 * MIN + 24_000),
          p({ kind: "action", action: "act-7" }, 3 * MIN + 20_000), p(text("I wrote the reply to Jan. It is sent once you approve it."), 3 * MIN)] }, 4 * MIN),
    ] } },
    { read: { conversation: { id: 11, harness: "claude code", title: "My new mail on the canvas", startedAt: NOW - 15 * MIN, messages: 1, running: null }, messages: [
      msg({ id: 25, run: 56, text: "Can I see my new mail on the canvas, without asking each time?", sentAt: NOW - 15 * MIN, outcome: DONE, answer: MAIL_WIDGET,
        parts: [p(read("inbox.list"), 15 * MIN - 5_000), p({ kind: "tool call", tool: "propose_task", engine: "assistant engine" }, 15 * MIN - 16_000),
          p({ kind: "proposal", proposal: 7 }, 15 * MIN - 17_000), p(text(MAIL_WIDGET), 15 * MIN - 19_000)] }, 15 * MIN),
    ] } },
    { read: { conversation: { id: 9, harness: "claude code", title: "Send the replies I promised", startedAt: NOW - 5 * HOUR - MIN, messages: 1, running: null }, messages: [
      msg({ id: 24, run: 55, text: "Send the replies I promised yesterday: the window cleaner, the thermostat thread, and a post about the canals.", sentAt: NOW - 5 * HOUR - MIN, outcome: DONE,
        answer: "I asked for four; this is what became of each.",
        parts: [p(read("inbox"), 5 * HOUR + 50_000), p(text("I asked for four; this is what became of each."), 5 * HOUR + 45_000),
          p({ kind: "action", action: "act-6" }, 5 * HOUR + 44_000), p({ kind: "action", action: "act-9" }, 5 * HOUR + 40_000),
          p({ kind: "action", action: "act-10" }, 5 * HOUR + 20_000), p({ kind: "action", action: "act-5" }, 5 * HOUR + 10_000)] }, 5 * HOUR + MIN),
    ] } },
    { read: { conversation: { id: 6, harness: "codex", title: "Train news every evening?", startedAt: NOW - 26 * HOUR, messages: 1, running: null }, messages: [
      msg({ id: 19, run: 48, text: "Can you look on Reddit every evening for news about the trains around Utrecht?", sentAt: NOW - 26 * HOUR, outcome: DONE,
        answer: "Yes. I proposed a task, “train news”: every day at 18:00 it reads the top posts of r/Netherlands and tells you only when something is about trains around Utrecht. It starts once you accept it.",
        parts: [p({ kind: "tool call", tool: "list_tasks", engine: "assistant engine" }, 26 * HOUR - 5_000), p(read("subreddit-top", "acc-reddit"), 26 * HOUR - 12_000),
          p({ kind: "tool call", tool: "propose_task", engine: "assistant engine" }, 26 * HOUR - 30_000), p({ kind: "proposal", proposal: 4 }, 26 * HOUR - 31_000),
          p(text("Yes. I proposed a task, “train news”: every day at 18:00 it reads the top posts of r/Netherlands and tells you only when something is about trains around Utrecht. It starts once you accept it."), 26 * HOUR - 34_000)] }, 26 * HOUR),
    ] } },
    { read: { conversation: { id: 4, harness: "claude code", title: "Will it rain on Saturday?", startedAt: NOW - 2 * HOUR, messages: 3, running: null }, messages: [
      msg({ id: 14, run: 33, text: "Will it rain on Saturday?", sentAt: NOW - 2 * HOUR, outcome: DONE, answer: WEATHER,
        parts: [p(FIND, 2 * HOUR - 5_000), p(PROPOSE, 2 * HOUR - 9_000), p({ kind: "source proposal", proposal: 1, source: "weather", why: "Weather gives the forecast for where you are, hour by hour, so I can tell you about Saturday." }, 2 * HOUR - 10_000),
          p(text(WEATHER), 2 * HOUR - 12_000)] }, 2 * HOUR),
      msg({ id: 15, run: 34, text: "Is anything about energy on the agenda of the Tweede Kamer this week?", sentAt: NOW - 2 * HOUR + 4 * MIN, outcome: DONE, answer: KAMER,
        parts: [p(FIND, 2 * HOUR - 4 * MIN - 5_000), p(PROPOSE, 2 * HOUR - 4 * MIN - 8_000), p({ kind: "source proposal", proposal: 2, source: "parliament", why: "Tweede Kamer lists what is on the agenda this week, so I can look for energy." }, 2 * HOUR - 4 * MIN - 9_000),
          p(text(KAMER), 2 * HOUR - 4 * MIN - 11_000)] }, 2 * HOUR - 4 * MIN),
      msg({ id: 16, run: 35, text: "Then show me tomorrow's electricity prices, so I know when to run the washing machine.", sentAt: NOW - 2 * HOUR + 9 * MIN, outcome: DONE, answer: PRICES,
        parts: [p(FIND, 2 * HOUR - 9 * MIN - 4_000), p(PROPOSE, 2 * HOUR - 9 * MIN - 7_000), p({ kind: "source proposal", proposal: 3, source: "energy-prices", why: "Energy prices gives the electricity price for every hour of today and tomorrow, so we can find the cheapest." }, 2 * HOUR - 9 * MIN - 8_000),
          p(text(PRICES), 2 * HOUR - 9 * MIN - 10_000)] }, 2 * HOUR - 9 * MIN),
    ] } },
    { read: { conversation: { id: 5, harness: "claude code", title: "Summarise my saved posts", startedAt: NOW - 3 * DAY, messages: 1, running: null }, messages: [
      msg({ id: 17, run: 38, text: "Summarise my saved posts in five lines.", sentAt: NOW - 3 * DAY, outcome: { kind: "cut off by a restart", of: "engine" }, answer: null,
        parts: [p(read("saved", "acc-reddit"), 3 * DAY - 9_000)] }, 3 * DAY),
    ] } },
  ];
  proposals.push(inboxTile(6, { task: "conversation 8", run: 54 }, NOW - 2 * MIN + 20_000));
  proposals.push(inboxOptions(8, { task: "conversation 12", run: 59 }, NOW - 14_000));
  proposals.push(...inboxIdeas(9, { task: "conversation 13", run: 61 }, NOW - 48 * MIN + 7_000));
  proposals.push(inboxTile(7, { task: "conversation 11", run: 56 }, NOW - 15 * MIN + 17_000));
  proposals.push({ id: 4, change: "new", name: "train news", from: { task: "conversation 6", run: 48 }, at: NOW - 26 * HOUR + 30_000,
    task: { name: "train news", kind: "one question", what: { steps: [{ id: "posts", account: "acc-reddit", operation: "subreddit-top", input: { subreddit: "Netherlands" } }], prompt: "Anything about trains around Utrecht? Say nothing if not." }, accounts: ["acc-reddit"], when: { rrule: "FREQ=DAILY;BYHOUR=18;BYMINUTE=0", timeZone: TZ } }, changedFields: null, tile: null, flows: [] });
  proposals.push({ id: 5, change: "new", name: "reviews of what I order", from: { task: "conversation 6", run: 48 }, at: NOW - 25 * HOUR,
    task: { name: "reviews of what I order", kind: "one question", what: { steps: [
      { id: "orders", account: "acc-gmail", operation: "inbox", input: { limit: 20 } },
      { id: "reviews", account: "acc-reddit", operation: "search", input: { query: { $item: "subject" } }, each: { $from: "orders", items: "items", limit: 3, where: { field: "subject", contains: "order" } } },
    ], prompt: "For each thing I ordered, what do people on Reddit say about it? One line each." }, accounts: ["acc-gmail", "acc-reddit"], when: "by hand" },
    changedFields: null, tile: null, flows: [{ from: { account: "acc-gmail", operation: "inbox", path: "items[].subject" }, to: { account: "acc-reddit", operation: "search", input: "query" } }] });
  const approvals: Record<number, RunAction[]> = {
    53: [{ id: "act-7", run: 53, account: "acc-gmail", operation: "send-reply", expiresAt: NOW - 3 * MIN - 20_000 + 15 * MIN, status: "pending", askedAt: NOW - 3 * MIN - 20_000, statusAt: NOW - 3 * MIN - 20_000 }],
  };
  return {
    conversations: list.map(({ read: { conversation: c, messages } }) => ({ id: c.id, harness: c.harness, title: c.title, startedAt: c.startedAt, list: messages })),
    approvals,
  };
}

function answerWaited(talks: StandInAssistantEngine["conversations"], conversation: number) {
  const m = talks.answering(conversation);
  if (m) answer(talks, conversation, { message: m.id, run: m.run }, m.text);
}

function answer(talks: StandInAssistantEngine["conversations"], conversation: number, sent: { message: number; run: number }, said: string) {
  const x = /\bX\b|timeline|tijdlijn/i.test(said);
  const build = x || /\bmail\b|inbox/i.test(said);
  const nl = /\b(mijn|nieuwe|het)\b/i.test(said);
  const words = x
    ? nl ? X_TILE_NL : X_TILE
    : nl ? INBOX_TILE_NL : INBOX_TILE;
  const going = () => talks.answering(conversation)?.id === sent.message;
  const part = (x: Part) => void (going() && talks.part(conversation, x));
  const bits = SAMPLE_ANSWER.split(/(?<=[.:\n])/);
  const steps: [number, () => void][] = build ? [
    [700, () => part({ kind: "tool call", tool: "list_operations", engine: "connection engine" })],
    [1800, () => part(x ? read("home.list", "acc-x") : read("inbox.list"))],
    [3200, () => part({ kind: "tool call", tool: "propose_task", engine: "assistant engine" })],
    [3600, () => {
      if (!going()) return;
      const all = (talks.handle("proposal.list", {}) as [number, { proposals: Proposal[] }])[1].proposals;
      const id = Math.max(0, ...all.map((p) => p.id)) + 1;
      talks.proposal((x ? timelineTile : inboxTile)(id, { task: `conversation ${conversation}`, run: sent.run }, Date.now()));
      part({ kind: "proposal", proposal: id });
    }],
    [4000, () => part(text(words))],
    [4300, () => void (going() && (talks.finish(conversation), answerWaited(talks, conversation)))],
  ] : [
    [900, () => part(read("inbox"))],
    ...bits.map((bit, i): [number, () => void] => [2200 + 250 * i, () => void (going() && talks.grow(conversation, bit))]),
    [2200 + 250 * bits.length + 300, () => void (going() && (talks.finish(conversation), answerWaited(talks, conversation)))],
  ];
  for (const [ms, step] of steps) setTimeout(step, ms);
}

const SIGN_IN_LOOKS: SignInLooks = {
  startMs: 900, answerMs: 1500, takes: (code) => code !== "wrong#code",
  claudeLink: "https://claude.com/cai/oauth/authorize?code=true&client_id=sample&response_type=code&redirect_uri=https%3A%2F%2Fplatform.claude.com%2Foauth%2Fcode%2Fcallback&scope=user%3Ainference+user%3Aprofile&state=Hq3vNw8sYpL2",
  codex: { link: "https://auth.openai.com/codex/device", code: "K7QD-W3PXN", doneAfterMs: 8000 },
  opencode: { link: "https://opencode.ai/console/device", code: "QX4M-8TLC", doneAfterMs: 8000 },
};

function sampleSignIns(): HarnessSignInStatus[] {
  const status: HarnessSignInStatus[] = [
    { harness: "claude code", state: "present", kind: "subscription", provider: "anthropic", goodUntil: NOW + 6 * HOUR, renewedAt: NOW - 2 * HOUR, refusedAt: null },
    { harness: "codex", state: "refused", kind: "subscription", provider: "openai", goodUntil: null, renewedAt: NOW - 9 * DAY, refusedAt: NOW - 3 * HOUR },
    { harness: "opencode", state: "none", kind: null, provider: null, goodUntil: null, renewedAt: null, refusedAt: null },
  ];
  const opencode = new URLSearchParams(location.search).get("opencode");
  if (opencode === "openrouter" || opencode === "go") Object.assign(status[2]!, { state: "present", kind: "key", provider: opencode });
  if (opencode === "refused") Object.assign(status[2]!, { state: "refused", kind: "key", provider: "openrouter", refusedAt: NOW - HOUR });
  if (new URLSearchParams(location.search).get("codex") === "1") Object.assign(status[1]!, { state: "present", goodUntil: null, renewedAt: NOW - HOUR, refusedAt: null });
  const claude = new URLSearchParams(location.search).get("claude");
  if (claude === "out") Object.assign(status[0]!, { state: "refused", goodUntil: null, refusedAt: NOW - HOUR });
  if (claude === "none") Object.assign(status[0]!, { state: "none", kind: null, provider: null, goodUntil: null, renewedAt: null, refusedAt: null });
  if (new URLSearchParams(location.search).get("ai") === "0") status.splice(0, 3, ...status.map((x) => ({ ...x, state: "none" as const, kind: null, provider: null, goodUntil: null, renewedAt: null, refusedAt: null })));
  return status;
}

function sampleSender(w: Awaited<ReturnType<typeof world>>): Sender {
  const slow = <T,>(v: T, ms = 120) => new Promise<T>((r) => setTimeout(() => r(v), ms));
  const g = new URLSearchParams(location.search).get("gallery");
  const galleryIndex = () => (g === "none" ? null : g === "held"
    ? galleryIndexOf([...WIDGET_FILES, { ...WIDGET_FILES[1]!, id: "reply", name: "Reply for you", steps: [{ id: "inbox", source: "gmail", operation: "send-reply" }] }], 1,
      [{ widget: "inbox", reason: "Gmail changed how it lets apps read mail. This widget comes back once it is rebuilt." }])
    : galleryIndexOf());
  const signIns = sampleSignIns();
  const logins = sampleLogins();
  const account = memoryAccount({ approveAfterMs: 6_000 });
  if (new URLSearchParams(location.search).get("account") === "in") account.approve();
  const likes = memoryLikes(() => account.now().state === "signed in");
  if (new URLSearchParams(location.search).get("likes") === "down") likes.unreachable = { code: "gallery unreachable" };
  const connect = memoryConnect({ setUpMs: 8_000 });
  const preset = new URLSearchParams(location.search).get("connect");
  if (preset && preset !== "off" && preset !== "none" && preset !== "failed" && preset !== "setup") connect.ready();
  if (preset === "setup") connect.set({ state: "setting up", address: "https://k7m2x9pq4wtz.connect.yourcanvas.ai:9443" });
  if (preset === "renew") connect.set({ reason: { code: "connect certificate not renewed" }, certificateEnds: iso(12 * DAY) });
  if (preset === "ended") connect.set({ reason: { code: "connect certificate not renewed" }, certificateEnds: iso(-2 * DAY) });
  if (preset === "relay") connect.set({ reason: { code: "connect relay unreachable" } });
  if (preset === "paused") connect.set({ reason: { code: "connect off" } });
  if (preset === "none") connect.refuseOn = { status: 403, coded: { code: "connect off" } };
  if (preset === "failed") connect.refuseOn = { status: 503, coded: { code: "connect busy" } };
  const away = new URLSearchParams(location.search).get("away") === "1";
  const mcpListeners = new Set<(type: string, data: unknown) => void>();
  const mcp = memoryMcp({ accounts: w.accounts, operations: w.operations, remotes: sampleRemotes(), emit: (type, data) => mcpListeners.forEach((l) => l(type, data)) });
  sampleMcp(mcp, new URLSearchParams(location.search).get("mcp"));
  if (new URLSearchParams(location.search).get("versions") === "1") {
    mcp.keep("acc-gmail", { url: GMAIL_VERSIONS.mcp.url, signedIn: "https://accounts.google.com", email: "anna.devries@gmail.com" });
  }
  const siteSignIns = sampleSiteSignIns(w.accounts, logins, ({ source, name, settings }) => {
    if (w.accounts.some((a) => a.source === source && a.name === name && JSON.stringify(a.settings) === JSON.stringify(settings))) return "there";
    const a: Account = { id: `acc-${source}-${w.accounts.length + 1}`, source, name, settings, addedAt: new Date().toISOString() };
    w.accounts.push(a);
    switchOnOwn(w.operations, a);
    return a;
  });
  const listeners = new Set<Parameters<Listen>[0]>();
  const emit = (e: AssistantEventStored) => {
    for (const l of listeners) l(e);
  };
  const listen: Listen = (send) => (listeners.add(send), () => listeners.delete(send));
  const engine = standInAssistantEngine({
    gallery: () => ({ index: galleryIndex() }),
    connection: {
      accounts: () => w.accounts, operations: () => w.operations, packages: () => w.packages, catalogue: () => CATALOGUE,
      actionStatus: (id) => w.actions.find((a) => a.id === id)?.status as RunAction["status"] | undefined,
    },
    emit, signIns, signInLooks: SIGN_IN_LOOKS, linesOf: (run) => [
      `run ${run.id}, started on its schedule`, "  read gmail/inbox on anna.devries@gmail.com: verified", "  claude code: 4 turns", "  result set", "  done in 48 s"],
    sourceProposals: [
      { id: 1, source: "weather", why: "Weather gives the forecast for where you are, hour by hour, so I can tell you about Saturday.", state: "added", from: { task: "conversation 4", run: 33 }, at: NOW - 2 * HOUR + 10_000, settledAt: NOW - 2 * HOUR + 60_000 },
      { id: 2, source: "parliament", why: "Tweede Kamer lists what is on the agenda this week, so I can look for energy.", state: "declined", from: { task: "conversation 4", run: 34 }, at: NOW - 2 * HOUR + 4 * MIN + 9_000, settledAt: NOW - 2 * HOUR + 5 * MIN },
      { id: 3, source: "energy-prices", why: "Energy prices gives the electricity price for every hour of today and tomorrow, so we can find the cheapest.", state: "waiting", from: { task: "conversation 4", run: 35 }, at: NOW - 2 * HOUR + 9 * MIN + 8_000, settledAt: null },
    ],
  });
  for (const t of w.tasks) {
    const { task } = w.fullTask(t.name);
    engine.tasks.add(task as Task, { runs: w.runs.filter((r) => r.task === t.name), result: w.results[t.name], next: t.next,
      ...(t.name === "morning mail" ? { notes: "Anna reads mail at 8; newsletters from Studio Haven are not urgent." } : {}) });
  }
  engine.conversations.seed({ ...sampleTalks(w.proposals), proposals: w.proposals });
  engine.memory.seed({
    instructions: "I live in Utrecht and work from home on Fridays.\nAnswer in English, even when I write in Dutch.\nDraft replies to clients, never send them.\nPrices in euros, times in 24 hours.",
    facts: [
      { text: "Noor's school is De Regenboog on the Biltstraat. It ends at 14:15.", scope: "everywhere", at: NOW - 9 * DAY, pinned: true },
      { text: "Prefers short answers, three lines at most.", scope: "everywhere", at: NOW - 2 * DAY, from: "remembered" },
      { text: "Invoices from Studio Haven go to the label Receipts.", scope: { account: "acc-gmail" }, at: NOW - 3 * DAY, from: "accepted" },
      { text: "Joris picks Noor up on Tuesday and Thursday.", scope: "everywhere", at: NOW - 5 * DAY },
      { text: "Pays invoices in the bank app, never by card.", scope: "everywhere", at: NOW - 6 * DAY },
    ],
  });
  sampleCanvases(engine.canvases);
  const { assistants } = engine;
  const search = new URLSearchParams(location.search);
  assistants.choose("claude code", { model: "opus", effort: "high" });
  assistants.choose("codex", { model: "gpt-6.2-codex", effort: "medium" });
  if (search.get("ai") !== "0") {
    Object.assign(assistants.state, { harness: "claude code", changedAt: NOW - 2 * DAY });
    if (search.get("fbk") === "switch") Object.assign(assistants.state, { cannotRun: "switch", switchTo: "codex" });
    if (search.get("fbk") === "opencode") Object.assign(assistants.state, { cannotRun: "switch", switchTo: "opencode" });
  }
  const limit = search.get("limit");
  if (limit) assistants.limits.set("claude code", limit === "unknown" ? null : nextAt(...(limit.split(":").map(Number) as [number, number])));
  if (search.get("ocmodel")) assistants.choose("opencode", { model: search.get("ocmodel"), effort: "medium", typed: true });
  for (const t of w.tasks) if (t.pin) assistants.pins.set(t.name, t.pin);
  if (search.get("switched") === "1") {
    setTimeout(() => emit({ id: "run switched:44", type: "run switched", at: Date.now(), data: { run: 44, task: "morning mail", from: "claude code", to: "codex", reason: "waits for limit" } }), 1500);
  }
  if (search.get("canvases") === "0") engine.canvases.reset();
  const takes = (command: string, input: Record<string, any>) =>
    command === "proposal.run" ? (w.proposals.find((p) => p.id === input.id)?.tile ? 1600 : 1200) : command === "task.run" ? 1400 : command === "proposal.yes" ? 700
      : command === "widget.make" ? 500 : command === "task.add" || command.startsWith("source") ? 400 : command.startsWith("default") || command.startsWith("task.pin") || command.startsWith("models") ? 150
      : command === "widget.check" ? 120 : command.startsWith("canvas") || command.startsWith("tile") || command.startsWith("placement") || command.startsWith("library") ? 60 : 0;
  return {
    async approval(fields) {
      return { fields };
    },
    address(path) {
      const url = new URL(path, "https://sample");
      if (path === "/" && away) return "https://k7m2x9pq4wtz.connect.yourcanvas.ai:9443/";
      if (!url.pathname.startsWith("/supervisor/gallery/icon/")) return path;
      const answer = iconRoute(galleryIndex(), url);
      return answer.status === 200 ? `data:image/png;base64,${answer.png}` : "data:,";
    },
    async send(method, path, body, init = {}) {
      const away = new URLSearchParams(location.search).get("away");
      const now = performance.now();
      if (away === "open" || (away === "later" && now > 5_000) || (away === "first" && now < 4_000)) throw new TypeError("Failed to fetch");
      if (away === "hang") return new Promise((_, reject) => init.signal?.addEventListener("abort", () => reject(new DOMException("The request was aborted.", "AbortError"))));
      const input = body ? JSON.parse(typeof body === "string" ? body : new TextDecoder().decode(body)) : {};
      const url = new URL(path, "https://sample");
      const route = `${method} ${url.pathname}`;
      let m: RegExpExecArray | null;
      if (route === "GET /events") return engineStream(init.signal, (send) => {
        const stop = siteSignIns.listen(send);
        mcpListeners.add(send);
        return () => (stop(), mcpListeners.delete(send));
      });
      if ((m = /^GET \/pictures\/([0-9a-f]{64})$/.exec(route))) {
        const photo = Object.entries(SAMPLE_PICTURES).find(([, id]) => id === m![1])?.[0];
        if (!photo) return json({ error: "There is no such picture." }, 404);
        const { photoUrl } = await import("../intro/wall.tsx");
        return new Response(await (await fetch(photoUrl(photo))).arrayBuffer(), { headers: { "content-type": "image/jpeg" } });
      }
      if (route === "GET /assistant/events") return quietStream(init.signal, listen);
      if (route === "GET /supervisor/state") return json({ ...w.state, frontDoor: { ...w.state.frontDoor, connect: connect.frontDoor() } });
      if (route === "GET /supervisor/devices") return json({ devices: w.devices, resetAt: null, keysChanged: null });
      if (route === "POST /supervisor/devices/code") return json({ code: "KX7PM-R4TQW-9HNVB-2CJ8D", expiresAt: new Date(Date.now() + 10 * 60_000).toISOString() });
      if ((m = /^DELETE \/supervisor\/devices\/([^/]+)$/.exec(route))) return json(Object.assign(w.devices.find((d) => d.id === decodeURIComponent(m![1]!))!, { revokedAt: new Date().toISOString(), revokedBy: device.id }));
      if (route === "GET /supervisor/gallery/index") {
        const g = new URLSearchParams(location.search).get("gallery");
        const problem = g === "down" || g === "none" ? { code: "gallery unreachable" } : null;
        return slow(json({ fetchedAt: g === "none" ? null : iso(g === "down" ? -26 * HOUR : -3 * MIN), problem, index: galleryIndex() }), 300);
      }
      const liked = likes.route(route, input);
      if (liked) return liked[0] < 300 ? slow(json(liked[1]), route.startsWith("POST") ? 400 : 0) : json(liked[1], liked[0]);
      const connected = connect.route(route);
      if (connected) return connected[0] < 300 ? slow(json(connected[1]), route.startsWith("POST") ? 700 : 0) : slow(json(connected[1], connected[0]), 500);
      const ours = account.route(route);
      if (ours) return ours[0] < 300 ? slow(json(ours[1]), route.startsWith("POST") ? 500 : 0) : json(ours[1], ours[0]);
      const mcpAnswer = mcp.hostRoute(route, input) ?? mcp.engineRoute(route, input);
      if (mcpAnswer) return slow(json(mcpAnswer[1], mcpAnswer[0]), route.startsWith("GET") ? 0 : mcpAnswer[0] < 300 ? 600 : 400);
      const login = loginsRoute(logins, w.accounts, route, input);
      if (login) return login[0] < 300 ? slow(json(login[1]), route.startsWith("POST") ? 500 : 0) : json(login[1], login[0]);
      if (route === "GET /accounts") return json(accountsIn(w.accounts, w.packages, url.searchParams.get("language")));
      if (route === "GET /packages") return json(packagesIn([...w.packages.filter((p) => !p.withdrawn), ...w.packages.filter((p) => p.withdrawn)], url.searchParams.get("language")));
      if (route === "GET /catalogue") {
        const down = new URLSearchParams(location.search).get("catalogue") === "down";
        return json({ from: "gallery", serial: 41, refreshedAt: iso(-2 * HOUR), ...(down ? { problem: { code: "catalogue unreachable", first: false } } : {}),
          sources: catalogueIn(CATALOGUE, w.packages.map((p) => p.id), url.searchParams.get("language"), w.packages.filter((p) => p.withdrawn).map((p) => p.id)),
          mcpServers: galleryServersIn(GALLERY_SERVERS, mcp.servers, url.searchParams.get("language")) });
      }
      if (route === "POST /packages") {
        const entry = CATALOGUE.find((c) => c.pkg.id === input.source);
        if (!entry) return refuse("There is no such source in the catalogue.", 404);
        if (w.packages.some((p) => p.id === entry.pkg.id)) return refuse("This source is added already.", 409);
        w.packages.push({ ...entry.pkg });
        w.operations.push(...entry.reads.map((r) => ({ ...r, ...(r.effect === "read" ? { on: [], test: {} } : {}) })));
        return slow(json(packagesIn([entry.pkg], url.searchParams.get("language"))[0], 201), 600);
      }
      if ((m = /^DELETE \/packages\/([^/]+)$/.exec(route))) {
        const id = decodeURIComponent(m[1]!);
        const mine = w.accounts.filter((a) => a.source === id).map((a) => a.id);
        if (w.actions.some((a) => mine.includes(a.account) && a.status === "running")) return slow(refuse("An action is running on this account. Remove it once the action has finished.", 409), 400);
        w.packages.splice(w.packages.findIndex((p) => p.id === id), 1);
        w.accounts.splice(0, w.accounts.length, ...w.accounts.filter((a) => a.source !== id));
        w.operations.splice(0, w.operations.length, ...w.operations.filter((o) => o.source !== id));
        return slow(json({ source: id, accounts: mine }), 600);
      }
      if (route === "GET /operations") return json(withHeld(operationsIn(w.operations, url.searchParams.get("language")), w.accounts));
      if ((m = /^PUT \/accounts\/([^/]+)\/version$/.exec(route))) {
        const answer = switchVersion(w.accounts, w.packages, w.operations, w.actions, decodeURIComponent(m[1]!), input);
        return answer.status < 300 ? slow(json(answer.body), 500)
          : (answer.body as { code?: string }).code ? slow(json(answer.body, answer.status), 300) : refuse((answer.body as { error: string }).error, answer.status);
      }
      if (route === "GET /actions") return json(actionsIn(w.actions, url.searchParams));
      if (route === "GET /log") return json(w.log.slice(-Number(url.searchParams.get("limit") ?? 500)));
      if (route === "GET /settings") return json(w.settings);
      if (route === "PUT /settings") return json(Object.assign(w.settings, { approvalExpiryMs: input.approvalExpiryMs }));
      if ((m = /^GET \/actions\/([^/]+)$/.exec(route))) return json(w.actions.find((a) => a.id === m![1]));
      if ((m = /^POST \/actions\/([^/]+)\/(approve|deny)$/.exec(route))) {
        const a = w.actions.find((x) => x.id === m![1])!;
        Object.assign(a, m[2] === "approve" ? { status: "done", approvedBy: device.id } : { status: "denied", deniedBy: device.id });
        return slow(json(a), 400);
      }
      if ((m = /^POST \/actions\/([^/]+)\/(done|again)$/.exec(route))) {
        const a = w.actions.find((x) => x.id === m![1]);
        if (!a || a.status !== "uncertain" || a.settledBy) return refuse("This action is not uncertain, or it is settled already.", 409);
        if (m[2] === "done") return slow(json(Object.assign(a, { status: "done", settledBy: device.id })), 400);
        const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
        const id = `${a.id}-again`;
        const again: Action = { ...a, id, status: "pending", askedBy: device.id, askedAt: new Date().toISOString(), expiresAt, approvedBy: null, reason: null, reasonInput: null, detail: null, after: null,
          fields: canonical({ ...JSON.parse(a.fields), expiresAt, nonce: `n-${id}` }) };
        w.actions.push(again);
        Object.assign(a, { settledBy: device.id, askedAgain: id });
        return slow(json(again, 201), 400);
      }
      if (route === "POST /tryouts") {
        const account = w.accounts.find((a) => a.id === input.account);
        const read = w.operations.find((o) => o.source === account?.source && o.id === input.operation && o.effect === "read");
        if (!account || !read) return refuse("This account's source has no operation with this id.", 404);
        if ((account.source === "feeds" && String(account.settings.feed).includes("broken")) || read.id === "post-comments") {
          const result = { outcome: "failed" as const, reason: account.source === "feeds" ? "not-data" : "incomplete" };
          return slow(json({ result, test: keepTest(read, account.id, result) }), 900);
        }
        const like = IDEA_READS.find((o) => o.source === account.source)?.id ?? "";
        const output = sampleOutput(account.source, input.operation, input.input, account.settings) ?? sampleOutput(account.source, like, {}, account.settings);
        const result = { outcome: "verified" as const, output: output ?? { posts: [{ title: "Cheap bike repair near Neude?", score: 41 }, { title: "Utrecht Centraal at 6am", score: 233 }] } };
        return slow(json({ result, test: keepTest(read, account.id, result) }), 900);
      }
      if ((m = /^PUT \/accounts\/([^/]+)\/pacing$/.exec(route))) {
        const answer = setPacing(w.accounts, w.packages, decodeURIComponent(m[1]!), input);
        return answer.status < 300 ? slow(json(answer.body), 300) : refuse((answer.body as { error?: string }).error ?? "There is no such account.", answer.status);
      }
      if ((m = /^GET \/accounts\/([^/]+)\/operations\/([^/]+)\/grant$/.exec(route))) {
        const account = w.accounts.find((a) => a.id === decodeURIComponent(m![1]!));
        const o = w.operations.find((x) => x.source === account?.source && x.id === decodeURIComponent(m![2]!) && x.effect === "action");
        return account && o ? json({ fields: grantFields(account, o, "home-server") }) : refuse("Only an action of an account has Without asking.", 400);
      }
      if ((m = /^PUT \/accounts\/([^/]+)\/operations\/([^/]+)$/.exec(route))) {
        const account = w.accounts.find((a) => a.id === decodeURIComponent(m![1]!));
        const operation = decodeURIComponent(m[2]!);
        const o = w.operations.find((x) => x.source === account?.source && x.id === operation);
        const answer = switchOperation(w.operations, account, operation, input, (fields) => account !== undefined && o !== undefined && grantMatches(fields, account, o, "home-server"));
        return answer.status < 300 ? slow(json(answer.body), 300)
          : (answer.body as { code?: string }).code ? slow(json(answer.body, answer.status), 300) : refuse((answer.body as { error: string }).error, answer.status);
      }
      if (route === "POST /actions") {
        const account = w.accounts.find((a) => a.id === input.account);
        const o = w.operations.find((x) => x.source === account?.source && x.id === input.operation && x.effect === "action");
        if (!account || !o) return refuse("This account's source has no action with this id.", 404);
        const id = `act-test-${w.actions.length + 1}`;
        const text = canonical(input.input ?? {});
        const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
        const digest = o.digest;
        const fields = canonical({ account: { id: account.id, source: account.source, name: account.name }, digest, engine: "home-server", expiresAt, inputSha256: await sha256hex(text), nonce: `n-${id}`, operation: o.id });
        const made: Action = {
          id, status: "pending", account: account.id, source: account.source, operation: o.id, digest, askedBy: device.id, askedAt: new Date().toISOString(), expiresAt,
          fields, input: text, approvedBy: null, deniedBy: null, reason: null, reasonInput: null, detail: null, receipt: null, after: null, settledBy: null, askedAgain: null,
        };
        w.actions.push(made);
        return slow(json(made, 201), 400);
      }
      if (route === "POST /accounts") {
        const pkg = w.packages.find((p) => p.id === input.source);
        if (!pkg) return refuse("There is no source with this id.", 400);
        if (input.version === "mcp" && pkg.versions) {
          const n = w.accounts.filter((a) => a.source === pkg.id).length + 1;
          const a: Account = { id: `acc-${pkg.id}-${w.accounts.length + 1}`, source: pkg.id, name: `${pkg.name} ${n}`, settings: {}, addedAt: new Date().toISOString(), version: "mcp" };
          w.accounts.push(a);
          switchOnOwn(w.operations, a);
          return slow(json(a, 201), 500);
        }
        if (pkg.kind !== "open") return refuse(`An account of ${pkg.name} is added by signing in to it: POST /sign-ins.`, 400);
        const a: Account = { id: `acc-${pkg.id}-${w.accounts.length + 1}`, source: pkg.id, name: input.name ?? pkg.name, settings: input.settings ?? {}, addedAt: new Date().toISOString() };
        w.accounts.push(a);
        switchOnOwn(w.operations, a);
        return slow(json(a, 201), 500);
      }
      const signedIn = await siteSignIns.route(route, input);
      if (signedIn) return signedIn[0] < 300 ? json(signedIn[1], signedIn[0]) : json(signedIn[1], signedIn[0]);
      if (url.pathname.startsWith("/assistant/")) {
        const command = url.pathname.slice("/assistant/".length);
        const [status, data] = await engine.command(command, input);
        if (command === "conversation.send" && status === 200 && !(data as { waiting?: true }).waiting) answer(engine.conversations, input.id, data as { message: number; run: number }, String(input.text));
        if (command === "conversation.cancel" && status === 200) answerWaited(engine.conversations, input.id);
        return slow(status < 300 ? json(data, status) : json(data, status), takes(command, input));
      }
      return refuse(`There is no ${method} ${url.pathname} in the sample data.`, 404);
    },
  };
}

export function samplePlace({ pairing = false, phone = false } = {}): Place {
  const client = world().then((w) => new Client(sampleSender(w), { view: () => import("./view.js").then((m) => m.openView) }));
  let paired = !pairing;
  const home = new URLSearchParams(location.search).get("home");
  if (home === "here") setHomePlace(undefined, { here: true, restart: () => new Promise((resolve) => setTimeout(resolve, 2_000)), logs: async () => {} });
  else if (home === "anew" || home === "anew-refused") {
    setHomePlace("https://10.0.1.50:7443", {
      anew: () => new Promise((resolve, reject) => setTimeout(() => (home === "anew" ? resolve() : reject(new FrontDoorError("first device only", 409, undefined, { code: "first device only" }))), 2_000)),
      logs: async () => {},
    });
  } else if (home) setHomePlace(`https://${home}:7443`, { phone });
  return {
    where: "browser",
    load: async () => (paired ? { device, client: await client } : undefined),
    pair: async () => {
      paired = true;
      return { device, client: await client };
    },
    forget: async () => {},
    ...(phone && { phone: true as const }),
  };
}

function sampleCanvases(c: MemoryCanvases) {
  const gmail = [{ account: "acc-gmail", source: "gmail", name: "anna.devries@gmail.com" }];
  const reddit = [{ account: "acc-reddit", source: "reddit", name: "u/annadv" }];
  const x = [{ account: "acc-x", source: "x", name: "@annadevries" }];
  const weather = [{ account: "acc-weather", source: "weather", name: "Weather" }];
  const ok = (ago: number) => ({ at: NOW - ago, run: 50, problem: null, running: false, last: null, waiting: null, paused: null });
  const recipe = (name: keyof typeof RECIPES, task: string | null = null) => {
    const r = RECIPES[name];
    const sample = structuredClone(r.sample) as Record<string, { items?: Record<string, unknown>[] }>;
    const pics = [SAMPLE_PICTURES["city-blue-hour"], SAMPLE_PICTURES["misty-forest"], null, SAMPLE_PICTURES["city-blue-hour"]];
    if (name === "media") sample.posts?.items?.forEach((it, i) => (it.thumbnail = pics[i % pics.length]));
    return { tile: { task, view: r.view, ...(r.label ? { label: r.label } : {}), ...(r.sub ? { sub: r.sub } : {}) }, json: { steps: sample }, size: r.size };
  };
  const add = (canvas: number, name: keyof typeof RECIPES, more: { task?: string | null; source?: DrawnTile["source"]; ago?: number; size?: Size; look?: string; approval?: DrawnTile["approval"]; running?: boolean } = {}) => {
    const r = recipe(name, more.task ?? null);
    return c.place(canvas, c.addTile(r.tile, { ...ok(more.ago ?? 12 * MIN), json: r.json, source: more.source ?? [], running: more.running ?? false, ...(more.approval ? { approval: more.approval } : {}) }), more.size ?? r.size, more.look);
  };

  const morning = c.canvas({ name: "Morning", wall: { photo: "lake-mcdonald" } });
  add(morning, "people", { task: "morning mail", source: gmail, ago: 6 * MIN, size: "square", approval: { action: "act-7", run: 50, trigger: "schedule" } });
  add(morning, "forecast", { source: weather, ago: 10 * MIN });
  add(morning, "morning", { ago: 1 * MIN });
  add(morning, "status", { ago: 2 * MIN });
  add(morning, "feed", { ago: 12 * MIN, running: true });
  add(morning, "timeline", { ago: 30 * MIN, size: "square" });
  add(morning, "media", { task: "what r/Utrecht talks about", source: reddit, ago: 40 * MIN });
  add(morning, "figure", { ago: 1 * HOUR });
  add(morning, "checklist", {});

  const fix = c.canvas({ name: "Needs you", wall: { photo: "valley-cloud" } });
  const trouble = (name: keyof typeof RECIPES, task: string | null, d: Partial<DrawnTile>) => {
    const r = recipe(name, task);
    c.place(fix, c.addTile(r.tile, { ...ok(0), json: r.json, source: [], ...d }), r.size);
  };
  trouble("feed", "x timeline", { at: NOW - 3 * DAY - 2 * HOUR, run: 37, problem: { kind: "sign in again", outcome: { kind: "sign in again" } }, source: x });
  trouble("note", "invoice thanks", { at: NOW - 6 * DAY, run: 47, source: gmail, problem: new URLSearchParams(location.search).get("versions") === "1"
    ? { kind: "the site changed", outcome: { kind: "read failed", operation: "send-reply", account: "acc-gmail", reason: "only via browser" } }
    : { kind: "waits for your approval", outcome: null } });
  trouble("media", "what r/Utrecht talks about", { at: NOW - 20 * HOUR, run: 43, problem: { kind: "the site changed", outcome: { kind: "read failed", operation: "subreddit-top", account: "acc-reddit", reason: "incomplete" } }, source: reddit });
  trouble("figure", "morning mail", { at: NOW - 30 * HOUR, run: 42, problem: { kind: "did not finish", outcome: { kind: "at limit" } }, source: gmail });
  c.place(fix, c.addTile({ task: "new mail", label: "Mail", view: RECIPES.people.view }), "wide");

  c.reader = sampleItemRead(1400, NOW, [SAMPLE_PICTURES["city-blue-hour"], SAMPLE_PICTURES["misty-forest"], null]);
  c.place(morning, c.addTile(openingInbox("inbox", "acc-gmail"), { ...ok(12 * MIN), json: inboxResult(NOW), source: gmail }, { origin: { from: "gallery", widget: "inbox", version: 2 } }), "tall");
  c.place(morning, c.addTile(subredditTile("r/Utrecht", "acc-reddit"), { ...ok(40 * MIN), json: subredditResult(NOW, [SAMPLE_PICTURES["city-blue-hour"], SAMPLE_PICTURES["misty-forest"], null]), source: reddit }, { origin: { from: "gallery", widget: "subreddit", version: 1 } }), "square");

  const work = c.canvas({ name: "Work", wall: { colour: "#e9e4d8" }, text: "#1c1b18" });
  add(work, "figure", { look: "paper" });
  add(work, "compare", { look: "clear" });
  add(work, "people", { task: "morning mail", source: gmail, ago: 25 * MIN, size: "wide" });
  c.place(work, c.addTile({ task: null, label: "Status", sub: "cloud", view: { type: "table", items: { $from: "incidents", path: "items" }, divide: true, columns: [
    { header: "Service", value: { $item: "service" } },
    { header: "State", value: { $item: "state" }, tone: { bad: { field: "open", equals: true } } },
    { header: "Since", value: { $item: "since", as: "relative" }, priority: "low" }] } }, { ...ok(5 * MIN), source: [], json: { steps: { incidents: { items: [
    { service: "GitHub Actions", state: "slow queues", since: iso(-48 * MIN), open: true },
    { service: "Cloudflare Workers", state: "maintenance", since: iso(-2 * HOUR), open: false },
    { service: "Stripe API", state: "up", since: iso(-2 * DAY), open: false },
    { service: "AWS eu-west-1", state: "up", since: iso(-4 * DAY), open: false }] } } } }), "square");
  add(work, "timeline", { size: "tall" });
  add(work, "media", { task: "what r/Utrecht talks about", source: reddit, ago: 40 * MIN });

  const friends = c.canvas({ name: "Friends", wall: { photo: "city-blue-hour" } });
  const whatsapp = [{ account: "acc-whatsapp", source: "whatsapp", name: "Anna de Vries" }];
  const telegram = [{ account: "acc-telegram", source: "telegram", name: "@annadv" }];
  c.place(friends, c.addTile(whatsappTile("whatsapp chats", "acc-whatsapp"), { ...ok(8 * MIN), json: whatsappResult(NOW), source: whatsapp }, { origin: { from: "gallery", widget: "whatsapp-chats", version: 2 } }), "tall");
  c.place(friends, c.addTile(telegramTile("telegram unread", "acc-telegram"), { ...ok(14 * MIN), json: telegramResult(NOW), source: telegram }, { origin: { from: "gallery", widget: "telegram-unread", version: 2 } }), "tall");

  const weekend = c.canvas({ name: "Weekend", wall: { photo: "sea-of-cloud" } });
  add(weekend, "forecast", { source: weather, size: "wide" });
  add(weekend, "timeline", { size: "tall" });
  c.place(weekend, c.addTile({ task: null, view: { type: "col", gap: "sm", children: [{ type: "image", photo: "misty-forest", fit: "fill", grow: true }, { type: "text", role: "meta", lines: 2, parts: ["Amelisweerd, Sunday morning"] }] } }, ok(0)), "square");

  const r1 = recipe("checklist", "bills due");
  c.addTile({ ...r1.tile, label: "Bills due" }, { ...ok(2 * DAY), run: 35, json: r1.json, source: gmail }, { origin: { from: "assistant" }, madeAt: NOW - 2 * DAY });
  const r2 = recipe("feed", "parcels on the way");
  c.addTile({ ...r2.tile, label: "Parcels" }, { ...ok(6 * DAY), run: 34, json: r2.json, source: gmail }, { origin: { from: "assistant" }, madeAt: NOW - 6 * DAY });
  const r3 = recipe("media", "r/Utrecht this weekend");
  c.addTile(r3.tile, { ...ok(3 * DAY), run: 36, json: r3.json, source: reddit }, { origin: { from: "assistant" }, madeAt: NOW - 14 * DAY, leftAt: NOW - 3 * DAY });
  c.addTile({ task: null, view: { type: "image", photo: "denali", fit: "fill", grow: true } }, ok(0), { madeAt: NOW - 20 * DAY, leftAt: NOW - 1 * DAY });
}
