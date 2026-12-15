import assert from "node:assert/strict";
import { test } from "node:test";
import type { Fact } from "@yourcanvas/protocol/contracts/assistant-engine";
import { MEMORY_USES } from "@yourcanvas/protocol/memory";
import { touched } from "../src/lib/reads.ts";
import { accountLabel, cardScope, factLine, personalLine, scopeWords } from "../src/page/memory/memory.ts";
import { memoryWords } from "../src/page/memory/words.ts";
import { shownMessages } from "../src/page/conversation.ts";

const names = {
  accounts: [
    { id: "acc-gmail", source: "gmail", name: "anna.devries@gmail.com", settings: {}, addedAt: "2026-12-01T00:00:00Z" },
    { id: "acc-mcp", source: "mcp:notion", name: "Notion", settings: {}, addedAt: "2026-12-01T00:00:00Z" },
  ] as never[],
  packages: [{ id: "gmail", name: "Gmail" }],
};
const en = memoryWords("en");
const nl = memoryWords("nl");
const fact = (over: Partial<Fact>): Fact => ({ id: 1, text: "Pays invoices in the bank app.", scope: "everywhere", account: null, pinned: false, at: 0, from: "person", conversation: null, ...over });

test("an account reads as its source with the account, once for a server that is its own name", () => {
  assert.equal(accountLabel("acc-gmail", names.accounts, names.packages), "Gmail (anna.devries@gmail.com)");
  assert.equal(accountLabel("acc-mcp", names.accounts, names.packages), "Notion");
  assert.equal(accountLabel("acc-gone", names.accounts, names.packages, "old@example.com"), "old@example.com");
  assert.equal(accountLabel("acc-gone", names.accounts, names.packages), null);
});

test("where a fact is used: under it, and as one sentence on the card, in both languages", () => {
  const gmail = { account: "acc-gmail" };
  assert.equal(scopeWords(en, "everywhere", names), "In any chat or task");
  assert.equal(scopeWords(en, gmail, names), "When using Gmail (anna.devries@gmail.com)");
  assert.equal(scopeWords(nl, gmail, names), "Alleen voor Gmail (anna.devries@gmail.com)");
  assert.equal(scopeWords(en, { account: "acc-gone" }, names), "An account you removed");
  assert.equal(cardScope(en, "everywhere", names), "Your assistant can use this in any chat or task.");
  assert.equal(cardScope(en, gmail, names), "Your assistant only uses this when working with Gmail (anna.devries@gmail.com).");
  assert.equal(cardScope(nl, "everywhere", names), "Je assistent kan dit in elke chat en taak gebruiken.");
  assert.equal(cardScope(nl, gmail, names), "Je assistent gebruikt dit alleen in chats en taken met Gmail (anna.devries@gmail.com).");
});

test("the line under a fact says where it is used and who saved it", () => {
  assert.equal(factLine(en, fact({}), names), "In any chat or task · You added this");
  assert.equal(factLine(en, fact({ from: "remembered", conversation: 3 }), names), "In any chat or task · Your assistant remembered this");
  assert.equal(factLine(en, fact({ from: "accepted", scope: { account: "acc-gmail" } }), names), "When using Gmail (anna.devries@gmail.com) · You accepted this");
  assert.equal(factLine(nl, fact({ from: "accepted" }), names), "Elke chat en taak · Door jou geaccepteerd");
  assert.equal(factLine(nl, fact({ from: "remembered" }), names), "Elke chat en taak · Onthouden door je assistent");
  assert.equal(factLine(nl, fact({}), names), "Elke chat en taak · Zelf toegevoegd");
});

test("a task's card says what it reads only when the task chose otherwise than the default", () => {
  const uses = structuredClone(MEMORY_USES);
  assert.equal(personalLine(en, { kind: "agent run" }, uses), undefined, "no choice of its own");
  assert.equal(personalLine(en, { kind: "agent run", personal: { instructions: true } }, uses), undefined, "the same as the default");
  assert.equal(personalLine(en, { kind: "one question", personal: { memory: false } }, uses), "Uses your instructions. Not your memory.");
  assert.equal(personalLine(en, { kind: "agent run", personal: { instructions: false, memory: false } }, uses), "Uses neither your instructions nor your memory.");
  uses.instructions.agentRun = false;
  assert.equal(personalLine(en, { kind: "agent run", personal: { instructions: true } }, uses), "Uses your instructions and your memory.");
  assert.equal(personalLine(nl, { kind: "agent run", personal: { memory: false } }, MEMORY_USES), "Gebruikt je instructies. Niet je geheugen.");
  assert.equal(personalLine(en, { kind: "fixed run", personal: { memory: false } } as never, uses), undefined, "a fixed run reads neither");
  assert.equal(personalLine(en, { kind: "one question", personal: { memory: false } }, undefined), undefined, "not before the defaults are read");
});

test("a change to the memory or the instructions reads them again, nothing else", () => {
  assert.deepEqual(touched("assistant", { type: "memory changed", data: { changes: 4 } }), ["memory"]);
});

test("the chat draws the three new parts as the memory card and the Undo line", () => {
  const message = { id: 1, run: 2, text: "Remember this.", sentAt: 0, answer: null, outcome: { kind: "done" }, queuedAt: 0, harnessAt: 0, endedAt: 1, parts: [
    { at: 1, part: { kind: "remembered", fact: 4 }, now: { remembered: "kept", text: "Prefers short answers." } },
    { at: 2, part: { kind: "memory proposal", proposal: 1 }, now: { state: "waiting", stale: false, lines: null, changes: [{ add: "Invoices go to Receipts.", scope: "everywhere", account: null }] } },
    { at: 3, part: { kind: "instructions proposal", proposal: 2 }, now: { state: "declined", stale: false, lines: null, changes: null } },
  ] };
  const [shown] = shownMessages({ conversation: { id: 1, harness: "claude code", title: null, startedAt: 0, lastAt: 1, messages: 1, running: null }, messages: [message] } as never,
    { approvals: {}, proposals: [], queue: { running: [], waiting: [] } }, { accounts: [], packages: [], operations: [] });
  assert.deepEqual(shown!.lines.map((l) => l.kind === "memory card" ? [l.kind, l.of, l.proposal, l.now?.state] : l.kind === "remembered" ? [l.kind, l.fact, l.now?.remembered] : [l.kind]), [
    ["remembered", 4, "kept"], ["memory card", "memory", 1, "waiting"], ["memory card", "instructions", 2, "declined"],
  ]);
});

test("the words a person reads have no colon or semicolon, and the Dutch accepted matches its Accept button", () => {
  for (const lang of ["en", "nl"] as const) {
    const w = memoryWords(lang);
    const said = Object.values(w).flatMap((v) => (typeof v === "string" ? [v] : typeof v === "function" ? [(v as (...a: unknown[]) => string)("Gmail (a@b.nl)", "x"), (v as (...a: unknown[]) => string)(true, false)] : []));
    for (const s of said) assert.doesNotMatch(String(s), /[:;]/, `${lang}: ${s}`);
  }
  assert.equal(nl.accept, "Accepteren");
  assert.equal(nl.accepted, "Door jou geaccepteerd");
});
