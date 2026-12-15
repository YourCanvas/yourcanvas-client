import assert from "node:assert/strict";
import { test } from "node:test";
import type { DefaultAssistant, HarnessSignInStatus } from "../src/lib/types.ts";
import { answering, asksFirst, assistantLine, choiceLine, choiceOf, clock, needsModel, runNotes, standing, vendorOf, whoWords, withModel } from "../src/page/assistant/assistant.ts";
import { endWords } from "../src/page/conversation.ts";
import { ASSISTANT_WORDS } from "../src/page/assistant/words.ts";
import { freeModel } from "../src/page/assistant/providers.ts";
import { outcomeWords } from "../src/page/words.ts";

const claude = { harness: "claude code" as const, model: "opus", effort: "high", typed: false };
const codex = { harness: "codex" as const, model: "gpt-6.2-codex", effort: "medium", typed: false };
const fine = { canRun: true, why: null, until: null, held: 0 };
const theDefault = (more: Partial<DefaultAssistant> = {}): DefaultAssistant => ({
  harness: "claude code", cannotRun: "wait", switchTo: null, changedAt: 1, following: { tasks: 0, conversations: { "claude code": 0, codex: 0 } },
  canRun: true, why: null, until: null, held: 0, other: null,
  harnesses: { "claude code": { model: "opus", effort: "high", typed: false, ...fine }, codex: { model: "gpt-6.2-codex", effort: "medium", typed: false, ...fine } }, ...more,
});
const status = (harness: HarnessSignInStatus["harness"], more: Partial<HarnessSignInStatus> = {}): HarnessSignInStatus =>
  ({ harness, state: "none", kind: null, provider: null, goodUntil: null, renewedAt: null, refusedAt: null, ...more });

test("an assistant in a few words: the harness, and its model and effort where set, by their own names; with its account; a harness's own choice without its name", () => {
  assert.equal(assistantLine(claude), "Claude Code · opus · high");
  assert.equal(assistantLine({ harness: "codex", model: null, effort: null }), "Codex");
  assert.equal(assistantLine({ harness: "codex", model: "gpt-6.2-codex", effort: null }), "Codex · gpt-6.2-codex");
  const signIns = [status("claude code", { state: "present", kind: "subscription", provider: "anthropic" }), status("codex"),
    status("opencode", { state: "present", kind: "key", provider: "go" })];
  assert.equal(whoWords("claude code", signIns, "en"), "Claude Code · your Claude plan");
  assert.equal(whoWords("claude code", signIns, "nl"), "Claude Code · je Claude-abonnement");
  assert.equal(whoWords("codex", signIns, "en"), "Codex", "no account while it is not signed in");
  assert.equal(whoWords("opencode", signIns, "en"), "OpenCode · your OpenCode Go key");
  assert.equal(whoWords("opencode", signIns, "nl"), "OpenCode · je sleutel van OpenCode Go");
  assert.equal(choiceLine({ harness: "opencode", model: null, effort: null }, "en"), "no model yet");
  assert.equal(choiceLine({ harness: "opencode", model: "kimi-k2", effort: "high" }, "nl"), "kimi-k2 · high");
  assert.equal(needsModel(theDefault({ harnesses: { opencode: { model: null, effort: "low", typed: true, ...fine } } }), "opencode"), true);
  assert.equal(needsModel(theDefault({ harnesses: { opencode: { model: "kimi-k2", effort: null, typed: true, ...fine } } }), "opencode"), false);
  assert.equal(needsModel(theDefault(), "codex"), false);
  assert.deepEqual(["claude code", "codex", "opencode"].map((h) => vendorOf(h as HarnessSignInStatus["harness"], signIns)), ["Anthropic", "OpenAI", "OpenCode Go"]);
  assert.equal(vendorOf("opencode", [status("opencode")]), "OpenCode");
  assert.equal(vendorOf("codex", signIns, "http://192.168.1.20:11434/v1"), "192.168.1.20:11434");
  assert.equal(vendorOf("claude code", signIns, null), "Anthropic");
  assert.deepEqual([freeModel(null, "big-pickle"), freeModel("openrouter", "meta-llama/llama-3.3-70b-instruct:free"), freeModel("openrouter", "openai/gpt-5.5"), freeModel("go", "kimi-k2:free")], [true, true, false, false]);
  assert.equal(choiceLine(claude, "en"), "opus · high");
  assert.equal(choiceLine({ harness: "codex", model: null, effort: null }, "en"), "Codex's own choice");
  assert.equal(choiceLine({ harness: "codex", model: null, effort: "low" }, "nl"), "Eigen keuze van Codex · low");
  assert.deepEqual(choiceOf(theDefault(), "codex"), codex);
});

test("what answers now: the default with its own choice, also while it waits; the other while the default cannot run under Switch", () => {
  assert.deepEqual(answering(theDefault()), claude);
  assert.equal(answering(theDefault({ harness: null, canRun: null })), null);
  const down = theDefault({ canRun: false, why: "waits for limit", until: 1, held: 3, other: codex });
  assert.deepEqual(answering(down), claude, "wait: nothing else answers");
  assert.deepEqual(answering({ ...down, cannotRun: "switch", switchTo: "codex" }), codex);
  assert.deepEqual(answering({ ...down, other: null, cannotRun: "switch", switchTo: "codex" }), claude, "nothing can take over: it waits");
  const opencode = { harness: "opencode" as const, model: "kimi-k2", effort: null, typed: true };
  assert.deepEqual(answering({ ...down, other: opencode, cannotRun: "switch", switchTo: "codex" }), claude, "runs go to the one to switch to only: another that could still waits");
});

test("another harness asks first when anything follows the default; the same harness never does", () => {
  assert.equal(asksFirst(theDefault(), "codex"), false, "nothing follows it");
  assert.equal(asksFirst(theDefault({ following: { tasks: 7, conversations: {} } }), "codex"), true);
  assert.equal(asksFirst(theDefault({ following: { tasks: 0, conversations: { "claude code": 2 } } }), "codex"), true);
  assert.equal(asksFirst(theDefault({ following: { tasks: 7, conversations: {} } }), "claude code"), false);
  assert.equal(asksFirst(theDefault({ harness: null, following: { tasks: 3, conversations: {} } }), "codex"), true, "the first choice too, when tasks wait for it");
});

test("how the default stands: each reason in words of the client's own, with and without a time, how many tasks wait; under Switch calmly; OpenCode without a model; in Dutch too", () => {
  const now = Date.parse("2026-11-24T12:00:00");
  const six = Date.parse("2026-11-24T18:00:00");
  assert.equal(clock(six, "en", now), "18:00");
  assert.equal(clock(Date.parse("2026-11-25T09:00:00"), "en", now), "Wed 09:00");
  assert.equal(clock(Date.parse("2026-11-25T09:00:00"), "nl", now), "wo 09:00");
  assert.equal(standing(theDefault(), "en", false), undefined, "it can run: nothing to say");
  assert.equal(standing(theDefault({ harness: null, canRun: null }), "en", false), undefined);
  const down = theDefault({ canRun: false, why: "waits for limit", until: six, held: 3, other: codex });
  const at = (d: DefaultAssistant) => ({ ...d, until: d.until === null ? null : Date.now() + (d.until - now) });
  assert.deepEqual(standing(at(down), "en", false), { text: `It reached its limit. It's back ${((c) => (c.includes(" ") ? `on ${c.replace(" ", " at ")}` : `at ${c}`))(clock(at(down).until!, "en"))}. 3 tasks are waiting.`, wrong: true });
  assert.deepEqual(standing({ ...down, until: null }, "en", true), { text: "Claude Code reached its limit. 3 tasks are waiting.", wrong: true });
  assert.equal(standing({ ...down, held: 1, why: "harness not signed in", until: null }, "en", true)!.text, "Claude Code is not signed in. 1 task is waiting.");
  assert.equal(standing({ ...down, held: 0, why: "harness sign-in refused", until: null }, "en", false)!.text, "It is signed out.");
  assert.equal(standing({ ...down, why: "no model", until: null }, "en", true)!.text, "Claude Code cannot run. 3 tasks are waiting.", "a reason without words of its own");
  assert.deepEqual(standing({ ...down, until: null, held: 0, cannotRun: "switch", switchTo: "codex" }, "en", true), { text: "Claude Code reached its limit. Codex answers.", wrong: false }, "under Switch the runs already go there: no button");
  assert.equal(standing({ ...down, until: null }, "nl", true)!.text, "De limiet van Claude Code is bereikt. 3 taken wachten.");
  assert.equal(standing(at(down), "nl", false)!.text, `De limiet is bereikt. Vanaf ${clock(at(down).until!, "nl")} kan hij weer. 3 taken wachten.`);
  assert.equal(standing({ ...down, why: "harness sign-in refused", held: 1, until: null }, "nl", true)!.text, "Claude Code is uitgelogd. 1 taak wacht.");
  assert.equal(standing({ ...down, why: "harness not signed in", held: 0, until: null }, "nl", false)!.text, "Hij is niet ingelogd.");
  const notHere = { ...down, why: "not prepared" as const, until: null, held: 0 };
  assert.equal(standing(notHere, "en", false)!.text, "Your home doesn't have Claude Code yet. Set up your home again to get it.");
  assert.equal(standing({ ...notHere, held: 2 }, "nl", true)!.text, "Claude Code staat thuis nog niet klaar. Installeer Your Canvas thuis opnieuw om het op te halen. 2 taken wachten.");
  assert.equal(ASSISTANT_WORDS.en.cannotShort(notHere.why, null), "Your home doesn't have Claude Code yet. Set up your home again to get it.");
  assert.equal(ASSISTANT_WORDS.nl.cannotShort(notHere.why, null), "Claude Code staat thuis nog niet klaar. Installeer Your Canvas thuis opnieuw om het op te halen.");
  const bare = theDefault({ harness: "opencode", harnesses: { opencode: { model: null, effort: null, typed: true, ...fine } } });
  assert.deepEqual(standing(bare, "en", true), { text: "OpenCode has no model yet. Type a model name first.", wrong: true });
  assert.deepEqual(standing(bare, "nl", false), { text: "Hij heeft nog geen model. Vul eerst een modelnaam in.", wrong: true });
  assert.equal(standing(theDefault({ harness: "opencode", harnesses: { opencode: { model: "kimi-k2", effort: null, typed: true, ...fine } } }), "en", true), undefined);
});

test("a run's outcome is said by its kind alone, and the notes of a run come from its own fields in plain words", () => {
  assert.equal(outcomeWords({ kind: "done" }), "Done.");
  const switched = { harness: "codex" as const, switchedFrom: { harness: "claude code" as const, reason: "harness sign-in refused" as const }, effort: null, effortSent: null };
  assert.deepEqual(runNotes(switched, "en"), ["This ran on Codex because Claude Code couldn't run (signed out)."]);
  assert.deepEqual(runNotes(switched, "nl"), ["Dit draaide op Codex, omdat Claude Code niet kon draaien (uitgelogd)."]);
  const notHere = { ...switched, switchedFrom: { harness: "claude code" as const, reason: "not prepared" as const } };
  assert.deepEqual(runNotes(notHere, "en"), ["This ran on Codex because Claude Code couldn't run (not on your home yet)."]);
  assert.deepEqual(runNotes(notHere, "nl"), ["Dit draaide op Codex, omdat Claude Code niet kon draaien (staat thuis nog niet klaar)."]);
  assert.deepEqual(runNotes({ ...switched, switchedFrom: { harness: "claude code", reason: "model refused" } }, "en"),
    ["This ran on Codex because Claude Code couldn't run (it couldn't use its model)."], "a reason the client words by its code");
  assert.deepEqual(runNotes({ harness: "claude code", switchedFrom: null, effort: "xhigh", effortSent: "high" }, "en"), ["The model used the effort “high” instead of “xhigh”."]);
  assert.deepEqual(runNotes({ harness: "claude code", switchedFrom: null, effort: "high", effortSent: "high" }, "en"), []);
  assert.deepEqual(runNotes({ harness: "claude code", switchedFrom: null, effort: null, effortSent: "medium" }, "en"), [], "no effort asked: the harness's own");
  assert.equal(endWords({ kind: "done" }, "codex"), undefined);
  assert.deepEqual(endWords({ kind: "no assistant" }, "claude code", "nl"),
    { text: "Kies eerst je assistent in Instellingen.", wrong: true, place: { href: "#/assistant", words: "Instellingen › Assistent" } });
});


test("another model keeps the chosen effort when it takes it; else that model's own default", () => {
  const efforts = ["low", "medium", "high", "xhigh", "max"];
  const entry = (model: string | null, defaultEffort: string | null, takes = efforts) => ({ model, label: model ?? "own", efforts: takes, defaultEffort, newest: false });
  const chosen = { ...claude, effort: "max" };
  assert.deepEqual(withModel(chosen, entry("sonnet", "medium")), { ...claude, model: "sonnet", effort: "max" }, "kept: the new model takes it");
  assert.deepEqual(withModel(chosen, entry(null, null)), { ...claude, model: null, effort: "max" }, "kept for the harness's own model too");
  assert.deepEqual(withModel(chosen, entry("mini", "medium", ["low", "medium", "high"])), { ...claude, model: "mini", effort: "medium" }, "not taken: the new model's own");
  assert.deepEqual(withModel(chosen, entry("haiku", null, [])), { ...claude, model: "haiku", effort: null }, "a model without levels: none");
  assert.deepEqual(withModel({ ...claude, effort: null }, entry("opus", "high")), { ...claude, model: "opus", effort: "high" }, "none chosen: the model's own");
  assert.deepEqual(withModel({ ...claude, model: "custom", effort: "turbo", typed: true }, entry("opus", "high")), { ...claude, model: "opus", effort: "high" }, "from a typed model: not taken, the model's own");
});
