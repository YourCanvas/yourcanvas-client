import assert from "node:assert/strict";
import { test } from "node:test";
import { sessionOf } from "../src/page/session.ts";
import { needsYou } from "../src/page/shell/words.ts";
import { left, message, problemWords, refusedWords, remaining, schedule, shownFields, signedTitle, waitingWords, when } from "../src/page/words.ts";
import { FrontDoorError } from "../src/lib/errors.ts";
import { PairingLinkError, parsePairingLink } from "../src/lib/pairing.ts";
import type { Account, Operation, Session, SignIn } from "@yourcanvas/protocol/contracts/connection-engine";
import type { DefaultAssistant } from "../src/lib/types.ts";

const here = Intl.DateTimeFormat().resolvedOptions().timeZone;

test("a schedule is put in words only when every part of its rule is said; any other is shown whole", () => {
  assert.equal(schedule("by hand"), "By hand only");
  assert.equal(schedule({ rrule: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=7;BYMINUTE=30", timeZone: here }), "Every weekday at 07:30");
  assert.equal(schedule({ rrule: "FREQ=DAILY;BYHOUR=18;BYMINUTE=0", timeZone: here }), "Every day at 18:00");
  assert.equal(schedule({ rrule: "FREQ=HOURLY;INTERVAL=2", timeZone: here }), "Every 2 hours");
  assert.equal(schedule({ rrule: "FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;BYHOUR=9", timeZone: here }), "On a schedule, FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;BYHOUR=9");
  assert.equal(schedule({ rrule: "FREQ=MONTHLY;BYMONTHDAY=1", timeZone: here }), "On a schedule, FREQ=MONTHLY;BYMONTHDAY=1");
  assert.equal(schedule({ rrule: "FREQ=MINUTELY;INTERVAL=5;BYMINUTE=30", timeZone: here }), "On a schedule, FREQ=MINUTELY;INTERVAL=5;BYMINUTE=30");
  const elsewhere = here === "Pacific/Auckland" ? "Europe/Lisbon" : "Pacific/Auckland";
  assert.equal(schedule({ rrule: "FREQ=DAILY;BYHOUR=6", timeZone: elsewhere }), `Every day at 06:00 (${elsewhere})`);
});

test("an approval names the operation by its plain title, which it takes only from the operation with the signed digest", () => {
  const fields = { account: { id: "a", source: "gmail", name: "anna" }, digest: "d1", engine: "e", expiresAt: "", inputSha256: "", nonce: "n", operation: "send-reply" };
  const op = (digest: string) => ({ source: "gmail", id: "send-reply", title: "Send a reply", digest } as Operation);
  assert.equal(signedTitle([op("d1")], fields), "Send a reply");
  assert.equal(signedTitle([op("d2")], fields), "Send reply", "another version's title is not what is signed: the signed id, in words");
  assert.equal(signedTitle([], { ...fields, operation: "mail.send" }), "Mail send");
});

test("an approval shows short fields first and long text last, in the order the operation lists them, every field once", () => {
  const input = { body: "Hi Bert,\n\nSee you at ten.", cc: "carla@webmail.test", subject: "Tomorrow", to: "bert@webmail.test" };
  const schema = { type: "object", properties: { to: {}, cc: {}, subject: {}, body: {} } };
  assert.deepEqual(shownFields(input, schema).map(([k]) => k), ["to", "cc", "subject", "body"]);
  assert.deepEqual(shownFields(input).map(([k]) => k), ["cc", "subject", "to", "body"]);
  const long = { ...input, subject: "x".repeat(81), tags: ["a"] };
  assert.deepEqual(shownFields(long, schema).map(([k]) => k), ["to", "cc", "subject", "body", "tags"]);
  assert.deepEqual(shownFields(long, schema).map(([, v]) => v), [long.to, long.cc, long.subject, long.body, long.tags], "the values, untouched");
});

test("an account's sign-in in words, from the engine's kept session state with its time, never from the log; what signs it in: Sign in, or Sign in again once a sign-in ended", () => {
  const at = new Date(Date.now() - 3 * 3_600_000).toISOString();
  const account = (session?: Session): Account => ({ id: "acc", source: "webmail", name: "anna@webmail.test", settings: {}, addedAt: at, ...(session ? { session } : {}) });
  const kept = (state: Session["state"], kind?: "sign-in" | "read" | "try-out") => account({ state, since: at, ...(kind ? { evidence: { kind, at } } : {}) });
  const said = (a: Account, signIn?: SignIn) => sessionOf(a, signIn);

  assert.deepEqual(said(kept("signed-in", "sign-in")), { text: "Signed in 3 hours ago.", wrong: false, signIn: false });
  assert.deepEqual(said(kept("signed-in", "read")), { text: "Signed in. The last read worked 3 hours ago.", wrong: false, signIn: false });
  assert.deepEqual(said(kept("signed-in", "try-out")), { text: "Signed in. The last read worked 3 hours ago.", wrong: false, signIn: false });
  assert.deepEqual(said(kept("signed-out", "read")), { text: "Signed out 3 hours ago. Sign in again.", wrong: true, signIn: "Sign in again" });
  assert.deepEqual(said(kept("other-account", "read")), { text: "The site showed another account 3 hours ago. Sign in again as this one.", wrong: true, signIn: "Sign in again" });
  assert.deepEqual(said(kept("challenge", "try-out")), { text: "The site asked for a robot check 3 hours ago. Sign in and finish it there.", wrong: true, signIn: "Sign in again" });
  assert.deepEqual(said(kept("never-signed-in")), { text: "Not signed in.", wrong: false, signIn: "Sign in" });
  assert.deepEqual(said(kept("not-known" as Session["state"])), { text: "Not signed in.", wrong: false, signIn: "Sign in" }, "a state of another version");
  assert.deepEqual(said(account()), { text: "No sign-in needed.", wrong: false, signIn: false });

  const startedAt = new Date(Date.now() - 60_000).toISOString();
  const open: SignIn = { id: "s", source: "webmail", account: "acc", state: "open", startedAt };
  assert.equal(said(kept("signed-out", "read"), open).text, "Signing in now.");
  assert.equal(said(kept("signed-out", "read"), { ...open, state: "checking" }).text, "Checking that you are signed in…");
  const endedAt = new Date(Date.now() - 30_000).toISOString();
  assert.deepEqual(said(kept("signed-in", "read"), { ...open, state: "cancelled", endedAt }), { text: "The sign-in was cancelled.", wrong: false, signIn: false });
  assert.deepEqual(said(kept("never-signed-in"), { ...open, state: "cancelled", endedAt }), { text: "The sign-in was cancelled.", wrong: false, signIn: "Sign in" });
  assert.deepEqual(said(kept("signed-in", "read"), { ...open, state: "failed", reason: { code: "not signed in" }, endedAt }),
    { text: "The site doesn't show you as signed in. Try again.", wrong: true, signIn: false });
  assert.deepEqual(said(kept("signed-out", "read"), { ...open, state: "failed", reason: { code: "not signed in" }, endedAt }),
    { text: "The site doesn't show you as signed in. Try again.", wrong: true, signIn: "Sign in again" });
  const later = new Date().toISOString();
  assert.equal(said(account({ state: "signed-in", since: later, evidence: { kind: "sign-in", at: later } }), open).text, "Signed in just now.");
});

test("a harness's refused sign-in in words, which is what needs the person", () => {
  const now = Date.parse("2026-11-22T12:00:00Z");
  const base = { harness: "codex" as const, kind: null, provider: "openai" as const, goodUntil: null, renewedAt: null, refusedAt: null };
  assert.equal(refusedWords({ ...base, state: "refused", kind: "subscription", refusedAt: now - 3_600_000 }, now),
    `OpenAI didn't renew your sign-in (${when(now - 3_600_000, now)}). Tasks that use Codex wait until you sign in again.`);
  assert.equal(refusedWords({ ...base, harness: "opencode", provider: "openrouter", state: "refused", kind: "key", refusedAt: now - 3_600_000 }, now),
    `OpenRouter refused your key (${when(now - 3_600_000, now)}). Tasks that use OpenCode wait until you replace it.`);
});

test("what waits for the person is counted in plain words, each kind with its own verb", () => {
  assert.equal(waitingWords({ actions: 0, tasks: 0 }), "");
  assert.equal(waitingWords({ actions: 1, tasks: 0 }), "An action is waiting for your approval");
  assert.equal(waitingWords({ actions: 0, tasks: 1 }), "A task is waiting to be accepted");
  assert.equal(waitingWords({ actions: 1, tasks: 1 }), "An action is waiting for your approval, and a task is waiting to be accepted");
  assert.equal(waitingWords({ actions: 2, tasks: 3 }), "2 actions are waiting for your approval, and 3 tasks are waiting to be accepted");
});

test("the time an approval has: with \"left\" in a sentence, without it beside the name \"Time left\"", () => {
  const now = Date.parse("2026-11-24T12:00:00Z");
  assert.equal(left(now + 11 * 60_000 + 38_000, now), "11 min 38 s left");
  assert.equal(remaining(now + 11 * 60_000 + 38_000, now), "11 min 38 s");
  assert.equal(remaining(now + 80 * 60_000, now), "1 h 20 min");
  assert.equal(left(now - 1, now), "Expired");
  assert.equal(remaining(now - 1, now), "Expired");
});

test("what needs the person while everything runs, one rule for the home server's line and its lead: no default first, calm; a default that cannot run, wrong; a refused sign-in, wrong; under Switch, calm", () => {
  const d = (more: Partial<DefaultAssistant> = {}): DefaultAssistant => ({
    harness: "claude code", cannotRun: "wait", switchTo: null, changedAt: 1, following: { tasks: 0, conversations: {} }, canRun: true, why: null, until: null, held: 0,
    other: null, harnesses: {}, ...more,
  });
  assert.equal(needsYou("en", d(), []), undefined);
  assert.equal(needsYou("en", undefined, []), undefined, "not read yet");
  assert.deepEqual(needsYou("en", d({ harness: null, canRun: null }), ["codex"]), { text: "Choose your assistant in Settings", wrong: false, place: "#/assistant" });
  assert.deepEqual(needsYou("en", d(), ["codex"]), { text: "Codex is signed out", wrong: true, place: "#/settings/home" });
  assert.deepEqual(needsYou("nl", d(), ["claude code", "codex"]), { text: "Claude Code en Codex zijn uitgelogd", wrong: true, place: "#/settings/home" });
  const codex = { harness: "codex" as const, model: "gpt-6.2-codex", effort: "medium", typed: false };
  const down = d({ canRun: false, why: "harness sign-in refused" as const, held: 2, other: codex });
  assert.deepEqual(needsYou("en", down, ["claude code"]), { text: "Claude Code is signed out. 2 tasks are waiting.", wrong: true, place: "#/assistant" });
  assert.deepEqual(needsYou("en", { ...down, other: null }, ["claude code"]), { text: "Claude Code is signed out. 2 tasks are waiting.", wrong: true, place: "#/assistant" });
  const switched = { ...down, held: 0, cannotRun: "switch" as const, switchTo: "codex" as const };
  assert.deepEqual(needsYou("en", switched, ["claude code"]), { text: "Claude Code is signed out. Codex answers.", wrong: false, place: "#/assistant" });
  assert.deepEqual(needsYou("en", switched, ["codex"]), { text: "Codex is signed out", wrong: true, place: "#/settings/home" }, "a refusal of another harness needs the person more");
});

test("a time in Dutch: the day and the month in Dutch, the time as in English", () => {
  const now = Date.parse("2026-11-26T12:00:00");
  assert.equal(when(Date.parse("2026-11-26T09:12:00"), now, "nl"), "09:12");
  assert.equal(when(Date.parse("2026-11-24T09:12:00"), now, "nl"), "di 09:12");
  assert.equal(when(Date.parse("2026-11-12T09:12:00"), now, "nl"), "12 nov, 09:12");
  assert.equal(when(Date.parse("2026-11-24T09:12:00"), now), "Tue 09:12");
});

test("a link that is not one to pair with is said in the person's language by its fault; the library keeps its English for a program", () => {
  const fp = "a".repeat(64);
  const fault = (link: string) => {
    try {
      parsePairingLink(link);
    } catch (error) {
      return error;
    }
    assert.fail(`${link} is read as a pairing link`);
  };
  const cases = [
    ["pi4.local", "Dat is geen koppellink. Kopieer de koppellink van Your Canvas thuis opnieuw."],
    ["https://pi4.local:7443/#code=A&certificate=abcd", "Het certificaat in deze koppellink is niet compleet. Kopieer de link opnieuw."],
    [`https://pi4.local:7443/#code=A&certificate=${fp}&connectKey=x`, "Het Connect-deel van deze koppellink is niet compleet. Kopieer de link opnieuw."],
    ["https://192.168.1.20:7443/#code=A&trust=ca", "Your Canvas thuis wordt herkend aan zijn naam, maar deze link noemt een adres. Vraag een link met de naam."],
  ] as const;
  for (const [link, nl] of cases) {
    const error = fault(link);
    assert.ok(error instanceof PairingLinkError, link);
    assert.equal(message(error, "nl"), nl);
    assert.doesNotMatch(message(error, "en"), /koppellink/);
  }
  assert.match((fault("pi4.local") as Error).message, /^That is not a pairing link\./, "a program logs the English");
  assert.equal(message(fault("pi4.local"), "en"), "That is not a pairing link. Copy the pairing link from your home again.");
});

test("a home server out of reach is said in the chosen language, on its line, in Settings and on Devices; a refusal as its code says it", () => {
  const away = new FrontDoorError("The front door at pi4.local:7443 cannot be reached.", 0);
  assert.equal(problemWords(away, "nl"), "Je kunt thuis niet bereiken. Staat alles aan? Controleer je thuisnetwerk of je VPN.");
  assert.equal(problemWords(away, "en"), "Can't reach your home. Is it on? Check your home network or VPN.");
  const locked = new FrontDoorError("home locked", 423, undefined, { code: "home locked" });
  assert.equal(problemWords(locked, "nl"), message(locked, "nl"));
  assert.notEqual(problemWords(locked, "nl"), problemWords(locked, "en"));
});

test("an idea's reason in Approvals ends in one full stop, its own or one added; never two", async () => {
  const { APPROVALS_WORDS } = await import("../src/page/screens/approvals-words.ts");
  for (const [why, said] of [["When each wrote, the oldest on top.", "When each wrote, the oldest on top."], ["When each wrote", "When each wrote."], ["Rain soon!", "Rain soon!"], ["Why not?", "Why not?"], ["He said “soon.”", "He said “soon.”"]]) {
    assert.equal(APPROVALS_WORDS.en.idea(why!), `${said} It changes a widget on your canvas when you accept it.`);
    assert.equal(APPROVALS_WORDS.nl.idea(why!), `${said} Dit verandert een widget op je canvas als je het accepteert.`);
  }
});

test("a home that does not answer is worded by where it is: on this Mac without a network question, on another device by its address's host", async () => {
  const { setHomePlace, homePlace } = await import("../src/lib/home-place.ts");
  const { engineWords, homeKind, unreachableWords } = await import("../src/page/words.ts");
  const away = new FrontDoorError("The front door at 10.0.1.50:7443 did not answer within 10 seconds.", 0);
  const mac = /Mac/.test(globalThis.navigator?.userAgent ?? "") ? "Mac" : "computer";
  try {
    setHomePlace("https://10.0.1.50:7443", { here: true });
    assert.equal(problemWords(away, "en"), `Your Canvas on this ${mac} isn't answering.`);
    assert.equal(problemWords(away, "nl"), `Your Canvas op deze ${mac} antwoordt niet.`);
    assert.doesNotMatch(problemWords(away, "en"), /network/);
    setHomePlace("https://127.0.0.1:7443");
    assert.equal(homePlace().here, true, "a loopback address is this computer");
    setHomePlace("https://127.0.0.1:7443", { phone: true });
    assert.deepEqual([homePlace().here, (homePlace() as { host?: string }).host], [false, "127.0.0.1"], "never on a phone");
    setHomePlace("https://pi4.local:7443");
    assert.equal(unreachableWords("en"), "Can't reach your home at pi4.local. Is it on? Check your home network or VPN.");
    const { SHELL_WORDS } = await import("../src/page/shell/words.ts");
    assert.ok(unreachableWords("en").startsWith(SHELL_WORDS.en.away.titleAt("pi4.local")));
    assert.ok(unreachableWords("nl").startsWith(SHELL_WORDS.nl.away.titleAt("pi4.local")));
    assert.equal(unreachableWords("nl"), "Your Canvas thuis op pi4.local is niet te bereiken. Staat alles aan? Controleer je thuisnetwerk of je VPN.");
  } finally {
    setHomePlace(undefined);
  }
  const engine = { state: "running" as const, since: "2026-12-06T08:00:00.000Z", restarts: 0, lastExit: null };
  assert.equal(engineWords({ ...engine, health: null }, "en"), "Not answering");
  assert.equal(engineWords({ ...engine, health: null }, "nl"), "Antwoordt niet");
  assert.equal(engineWords({ ...engine, health: { version: "1" } }, "en"), "Running");
  const state = { connectionEngine: { ...engine, health: { version: "1" } }, assistantEngine: { ...engine, health: null } } as unknown as Parameters<typeof homeKind>[0];
  assert.equal(homeKind(state, undefined), "assistant");
});

test("a proposed change is named by its task only, never by the task's field names; Approvals and the conversation say it alike", async () => {
  const { APPROVALS_WORDS } = await import("../src/page/screens/approvals-words.ts");
  const { CHAT_WORDS } = await import("../src/page/chat-words.ts");
  const p = { change: "change", name: "School holidays", changedFields: ["what", "when"] } as Parameters<typeof APPROVALS_WORDS.en.proposal>[0];
  assert.equal(APPROVALS_WORDS.en.proposal(p), "A change to “School holidays”");
  assert.equal(APPROVALS_WORDS.nl.proposal(p), "Een wijziging aan “School holidays”");
  for (const lang of ["en", "nl"] as const) assert.equal(CHAT_WORDS[lang].proposal(p), APPROVALS_WORDS[lang].proposal(p));
});

test("an approval says “sends” only for an action that sends something to someone; a draft says what it does and that nothing is sent; a connected service's tool says “sends”", async () => {
  const { approvalSays, settledWords, APPROVALS_WORDS } = await import("../src/page/screens/approvals-words.ts");
  const { fromGallery, reviewedFor, sendsOut } = await import("../src/page/words.ts");
  const packages = [{ id: "gmail" }, { id: "imported.shop", imported: true as const }];
  const draft = {};
  const send = { sendsOut: true as const };
  assert.equal(sendsOut(draft, fromGallery(packages, "gmail")), false, "mail.reply.draft: no sendsOut, the gallery reviewed it");
  assert.equal(sendsOut(send, fromGallery(packages, "gmail")), true);
  assert.equal(sendsOut(draft, fromGallery(packages, "imported.shop")), true, "an imported source's action that does not say: it may reach others (owner, 9 December 2026)");
  assert.equal(sendsOut(draft, fromGallery(packages, "gone")), true, "a source not listed: the strict words");
  assert.equal(sendsOut(undefined, fromGallery(packages, "gmail")), true, "an operation not listed: the strict words");
  assert.equal(sendsOut({}, fromGallery([{ id: "mcp:linear" }], "mcp:linear")), true, "a connected service's tool listed without sendsOut: still the strict words");
  assert.equal(sendsOut({}, reviewedFor(packages, "mcp:srv-1", { source: "trello" })), false, "a gallery entry's typed action says itself whether it reaches others");
  assert.equal(sendsOut({ sendsOut: true }, reviewedFor(packages, "mcp:srv-1", { source: "trello" })), true);
  assert.equal(sendsOut({}, reviewedFor(packages, "mcp:srv-1", { source: "mcp:srv-1" })), true, "a raw tool: the strict words");
  for (const lang of ["en", "nl"] as const) {
    const kept = approvalSays(lang, false);
    for (const said of Object.values(kept)) assert.doesNotMatch(said, /\bsends it\b|being sent|will be sent|verstuurt het|wordt verstuurd|wordt nu één keer verstuurd/i, said);
    const w = APPROVALS_WORDS[lang];
    for (const status of ["running", "done", "uncertain", "expired"]) assert.doesNotMatch(settledWords(w, { status }, false), /^(Sent|Verstuurd)$|sending now|wordt nu verstuurd/);
  }
  assert.equal(approvalSays("en", false).approved, "Approved. Doing it now, once. Nothing is sent.");
  assert.equal(approvalSays("en", true).approved, "Approved. It is being sent now, once.");
  assert.equal(approvalSays("en", true).exactly, "Exactly what will be sent");
  assert.equal(approvalSays("en", false).exactly, "Exactly what it will do");
  assert.equal(approvalSays("nl", false).declined, "Afgekeurd. Er gebeurt niets.");
  const en = APPROVALS_WORDS.en;
  assert.equal(settledWords(en, { status: "done" }, false), "Done. Nothing was sent");
  assert.equal(settledWords(en, { status: "done" }, true), "Sent");
  assert.equal(settledWords(en, { status: "running" }, false), "Approved, doing it now");
  assert.equal(settledWords(en, { status: "running" }, true), "Approved, sending now");
  assert.equal(settledWords(en, { status: "failed" }, false), "Approved, but it failed");
  assert.equal(settledWords(en, { status: "denied" }, false), "Denied");
  assert.equal(settledWords(en, { status: "done", standing: "x" }, false), "Done without asking", "without asking reads the same either way");
  assert.equal(settledWords(en, { status: "uncertain", askedAgain: "act-2" }, false), "Not sure it happened. You asked for it again");
  assert.equal(settledWords(APPROVALS_WORDS.nl, { status: "done" }, false), "Gedaan. Er is niets verstuurd");
});

test("an approval of a gallery entry's typed action on an MCP server's account finds its operation under the entry, by its digest", async () => {
  const { operationFor, signedTitle } = await import("../src/page/words.ts");
  const typed = { source: "trello", id: "card.create", title: "Add a card", digest: "d-typed", on: ["srv-1"] } as any;
  const raw = { source: "mcp:srv-1", id: "trelloWriteCard", title: "trelloWriteCard", digest: "d-raw" } as any;
  const fields = { account: { source: "mcp:srv-1" }, operation: "card.create", digest: "d-typed" };
  assert.equal(signedTitle([raw, typed], fields), "Add a card");
  assert.equal(operationFor([raw, typed], "mcp:srv-1", "trelloWriteCard", "d-raw"), raw, "a raw tool as before");
  assert.equal(operationFor([raw, typed], "mcp:srv-1", "card.create"), typed, "without a digest, the entry's operation on this account");
  assert.equal(operationFor([raw, { ...typed, on: [] }], "mcp:srv-2", "card.create"), undefined, "not another server's");
});

test("an action's title stays its typed operation's after the tool is switched off, by the action's digest", async () => {
  const { titleFor: titleOf } = await import("../src/page/words.ts");
  const off = { source: "trello", id: "card.create", title: "Add a card", digest: "d-typed", on: [] } as any;
  assert.equal(titleOf([off], "mcp:srv-1", "card.create", "d-typed"), "Add a card");
  assert.equal(titleOf([{ source: "gmail", id: "mail.send", title: "Send a mail", digest: "d-new" } as any], "gmail", "mail.send", "d-old"), "Send a mail", "a package's action keeps its title past a new digest");
});
