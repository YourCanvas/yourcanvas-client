import type { FactScope, InstructionsLine, MemoryChange, MemoryUses } from "@yourcanvas/protocol/contracts/assistant-engine";
import { chars, FACT_CHARS, FACTS_MOST, INSTRUCTIONS_CHARS, looksSecret, MEMORY_EXPORT_FORMAT, MEMORY_USES } from "@yourcanvas/protocol/memory";
import type { Part } from "../../lib/types.ts";
import type { AssistantEventStored } from "./assistant-engine.ts";

type Answer = [number, unknown];
type From = "person" | "remembered" | "accepted";
type Change = { add: string; scope: FactScope } | { change: number; text: string } | { forget: number };

interface KeptFact { id: number; text: string; scope: FactScope; pinned: boolean; at: number; from: From; conversation: number | null }
interface KeptProposal {
  id: number;
  kind: "instructions" | "memory";
  conversation: number;
  at: number;
  why: string;
  state: "waiting" | "accepted" | "declined" | "replaced";
  base: string | Record<number, number>;
  text?: string;
  changes?: Change[];
}

const refused = (code: "proposal settled" | "fact changed" | "instructions changed"): Answer => [409, { code, kind: "refused" }];
const invalid = (code: "looks secret" | "too long", max?: number): Answer => [422, { code, ...(max === undefined ? {} : { max }), kind: "invalid" }];

function lineChange(from: string, to: string): InstructionsLine[] {
  const a = from ? from.split("\n") : [];
  const b = to ? to.split("\n") : [];
  const same: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) same[i]![j] = a[i] === b[j] ? same[i + 1]![j + 1]! + 1 : Math.max(same[i + 1]![j]!, same[i]![j + 1]!);
  const lines: InstructionsLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) (lines.push({ mark: " ", line: a[i++]! }), j++);
    else if (i < a.length && (j === b.length || same[i + 1]![j]! >= same[i]![j + 1]!)) lines.push({ mark: "-", line: a[i++]! });
    else lines.push({ mark: "+", line: b[j++]! });
  }
  return lines;
}

export function memoryStore({ emit, accounts, titleOf, now: clock = Date.now }: {
  emit: (e: AssistantEventStored) => void;
  accounts: () => { id: string; name: string }[];
  titleOf: (conversation: number) => string | null | undefined;
  now?: () => number;
}) {
  const instructions = { text: "", at: null as number | null };
  let uses: MemoryUses = structuredClone(MEMORY_USES);
  const facts: KeptFact[] = [];
  const proposals: KeptProposal[] = [];
  let nextFact = 1;
  let nextProposal = 1;
  let changes = 0;
  const changed = () => emit({ id: `memory changed:${++changes}`, type: "memory changed", at: clock(), data: { changes } });
  const nameOf = (scope: FactScope) => (scope === "everywhere" ? null : accounts().find((a) => a.id === scope.account)?.name ?? null);
  const factOut = (f: KeptFact) => ({ ...f, account: nameOf(f.scope), conversation: f.conversation !== null && titleOf(f.conversation) !== undefined ? f.conversation : null });
  const listed = () => [...facts].sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.at - a.at || b.id - a.id);
  const fact = (id: unknown) => facts.find((f) => f.id === id);
  const checkFact = (text: unknown): Answer | undefined => {
    if (typeof text !== "string" || !text.trim() || /[\r\n]/.test(text) || chars(text) > FACT_CHARS) return invalid("too long", FACT_CHARS);
    if (looksSecret(text)) return invalid("looks secret");
    return undefined;
  };
  const stale = (p: KeptProposal) => (p.kind === "instructions" ? p.base !== instructions.text
    : Object.entries(p.base as Record<number, number>).some(([id, at]) => fact(Number(id))?.at !== at));
  const changesOut = (p: KeptProposal): MemoryChange[] => p.changes!.map((c) => ("add" in c ? { add: c.add, scope: c.scope, account: nameOf(c.scope) }
    : "change" in c ? { change: c.change, text: c.text, was: fact(c.change)?.text ?? null } : { forget: c.forget, was: fact(c.forget)?.text ?? null }));
  const cardNow = (p: KeptProposal) => (p.state !== "waiting" ? { state: p.state, stale: false, lines: null, changes: null } : {
    state: p.state, stale: stale(p),
    lines: p.kind === "instructions" ? lineChange(p.base as string, p.text!) : null,
    changes: p.kind === "memory" ? changesOut(p) : null,
  });
  const settle = (p: KeptProposal, state: KeptProposal["state"]) => {
    p.state = state;
    delete p.text;
    delete p.changes;
  };

  const api = {
    get instructions() {
      return instructions.text;
    },
    handle(command: string, input: Record<string, any>): Answer | undefined {
      switch (command) {
        case "instructions.get": return [200, { text: instructions.text, at: instructions.at, uses }];
        case "instructions.set": {
          if (typeof input.text !== "string" || chars(input.text) > INSTRUCTIONS_CHARS) return invalid("too long", INSTRUCTIONS_CHARS);
          if (looksSecret(input.text)) return invalid("looks secret");
          if (input.base !== instructions.text) return refused("instructions changed");
          Object.assign(instructions, { text: input.text, at: clock() });
          changed();
          return [200, { text: instructions.text, at: instructions.at }];
        }
        case "memory.uses": {
          uses = { instructions: { ...uses.instructions, ...input.instructions }, memory: { ...uses.memory, ...input.memory } };
          changed();
          return [200, { uses }];
        }
        case "memory.list": {
          const waiting = proposals.filter((p) => p.state === "waiting").sort((a, b) => b.at - a.at || b.id - a.id).map((p) => {
            const { lines, changes: c, stale: s } = cardNow(p);
            return { id: p.id, kind: p.kind, at: p.at, why: p.why, conversation: { id: p.conversation, title: titleOf(p.conversation) ?? null }, stale: s, lines, changes: c };
          });
          return [200, { facts: listed().map(factOut), waiting, uses, most: FACTS_MOST }];
        }
        case "memory.add": {
          const no = checkFact(input.text);
          if (no) return no;
          if (facts.length >= FACTS_MOST) return [409, { code: "memory full", max: FACTS_MOST, kind: "refused" }];
          const f: KeptFact = { id: nextFact++, text: input.text.trim(), scope: input.scope, pinned: false, at: clock(), from: "person", conversation: null };
          facts.push(f);
          changed();
          return [200, { fact: factOut(f) }];
        }
        case "memory.edit": {
          const f = fact(input.id);
          if (!f) return [404, { error: `There is no fact ${input.id}.`, kind: "not found" }];
          if (input.text !== undefined) {
            const no = checkFact(input.text);
            if (no) return no;
          }
          if (input.text !== undefined || input.scope !== undefined) {
            Object.assign(f, { text: input.text?.trim() ?? f.text, scope: input.scope ?? f.scope, at: clock(), from: "person", conversation: null });
          }
          if (input.pinned !== undefined) f.pinned = input.pinned;
          changed();
          return [200, { fact: factOut(f) }];
        }
        case "memory.remove": {
          const f = fact(input.id);
          if (!f) return [404, { error: `There is no fact ${input.id}.`, kind: "not found" }];
          facts.splice(facts.indexOf(f), 1);
          changed();
          return [200, { id: f.id }];
        }
        case "memory.clear": {
          facts.splice(0);
          for (const p of proposals) if (p.state === "waiting" && p.kind === "memory") settle(p, "replaced");
          changed();
          return [200, {}];
        }
        case "memory.export": {
          return [200, { file: { format: MEMORY_EXPORT_FORMAT, exportedAt: clock(), instructions: instructions.text,
            facts: listed().map((f) => ({ text: f.text, scope: f.scope === "everywhere" ? "everywhere" : { account: nameOf(f.scope) }, pinned: f.pinned, at: f.at })) } }];
        }
        case "memory.accept": case "memory.decline": {
          const p = proposals.find((x) => x.id === input.id);
          if (!p) return [404, { error: `There is no proposal ${input.id}.`, kind: "not found" }];
          if (p.state !== "waiting") return refused("proposal settled");
          if (command === "memory.accept") {
            if (stale(p)) return refused(p.kind === "instructions" ? "instructions changed" : "fact changed");
            if (p.kind === "instructions") Object.assign(instructions, { text: p.text!, at: clock() });
            for (const c of p.changes ?? []) {
              if ("add" in c) facts.push({ id: nextFact++, text: c.add, scope: c.scope, pinned: false, at: clock(), from: "accepted", conversation: p.conversation });
              else if ("change" in c) Object.assign(fact(c.change)!, { text: c.text, at: clock(), from: "accepted", conversation: p.conversation });
              else facts.splice(facts.indexOf(fact(c.forget)!), 1);
            }
          }
          settle(p, command === "memory.accept" ? "accepted" : "declined");
          changed();
          return [200, { id: p.id }];
        }
        case "memory.undo": {
          const f = fact(input.id);
          if (!f) return [404, { error: `There is no fact ${input.id}.`, kind: "not found" }];
          if (f.from !== "remembered") return refused("fact changed");
          facts.splice(facts.indexOf(f), 1);
          changed();
          return [200, { id: f.id }];
        }
      }
      return undefined;
    },
    now(part: Part): Record<string, unknown> | undefined {
      if (part.kind === "remembered") {
        const f = fact(part.fact);
        return { now: { remembered: !f ? "gone" : f.from === "remembered" ? "kept" : "changed", text: f?.text ?? null } };
      }
      if (part.kind !== "instructions proposal" && part.kind !== "memory proposal") return undefined;
      const p = proposals.find((x) => x.id === part.proposal);
      return { now: p ? cardNow(p) : { state: "replaced", stale: false, lines: null, changes: null } };
    },
    remember(conversation: number, text: string, scope: FactScope = "everywhere"): Part {
      const f: KeptFact = { id: nextFact++, text, scope, pinned: false, at: clock(), from: "remembered", conversation };
      facts.push(f);
      changed();
      return { kind: "remembered", fact: f.id };
    },
    propose(conversation: number, given: { text: string; why?: string } | { changes: Change[]; why?: string }): Part {
      const kind = "text" in given ? "instructions" : "memory";
      for (const p of proposals) if (p.state === "waiting" && p.kind === kind && p.conversation === conversation) settle(p, "replaced");
      const base = "text" in given ? instructions.text
        : Object.fromEntries(given.changes.flatMap((c) => ("change" in c ? [[c.change, fact(c.change)!.at]] : "forget" in c ? [[c.forget, fact(c.forget)!.at]] : [])));
      const p: KeptProposal = { id: nextProposal++, kind, conversation, at: clock(), why: given.why ?? "", state: "waiting", base,
        ...("text" in given ? { text: given.text } : { changes: given.changes }) };
      proposals.push(p);
      changed();
      return { kind: kind === "instructions" ? "instructions proposal" : "memory proposal", proposal: p.id };
    },
    dropConversation(conversation: number) {
      const before = proposals.length;
      for (let i = proposals.length - 1; i >= 0; i--) if (proposals[i]!.conversation === conversation) proposals.splice(i, 1);
      if (proposals.length !== before) changed();
    },
    seed(start: { instructions?: string; facts?: (Omit<KeptFact, "id" | "pinned" | "conversation" | "from"> & Partial<Pick<KeptFact, "pinned" | "from" | "conversation">>)[] }) {
      if (start.instructions !== undefined) Object.assign(instructions, { text: start.instructions, at: clock() });
      for (const f of start.facts ?? []) facts.push({ id: nextFact++, pinned: false, from: "person", conversation: null, ...f });
    },
  };
  return api;
}

export type MemoryStore = ReturnType<typeof memoryStore>;
