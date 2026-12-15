import type { Account, Package } from "@yourcanvas/protocol/contracts/connection-engine";
import type { Fact, FactScope, InstructionsLine, MemoryUses, WaitingProposal } from "@yourcanvas/protocol/contracts/assistant-engine";
import { reads } from "@yourcanvas/protocol/memory";
import type { Task } from "../../lib/types.ts";
import { siteOf } from "../words.ts";
import type { MemoryWords } from "./words.ts";

export interface MemoryList {
  facts: Fact[];
  waiting: WaitingProposal[];
  uses: MemoryUses;
  most: number;
}

export interface Instructions {
  text: string;
  at: number | null;
  uses: MemoryUses;
}

export function accountLabel(id: string, accounts: Account[], packages: Pick<Package, "id" | "name">[], name?: string | null): string | null {
  const account = accounts.find((a) => a.id === id);
  if (!account) return name ?? null;
  const site = siteOf(packages, account);
  return site === account.name ? site : `${site} (${account.name})`;
}

interface Names {
  accounts: Account[];
  packages: Pick<Package, "id" | "name">[];
}

export function scopeWords(w: MemoryWords, scope: FactScope, names: Names, name?: string | null): string {
  if (scope === "everywhere") return w.everywhere;
  const label = accountLabel(scope.account, names.accounts, names.packages, name);
  return label ? w.only(label) : w.removedAccount;
}

export function cardScope(w: MemoryWords, scope: FactScope, names: Names, name?: string | null): string {
  if (scope === "everywhere") return w.cardEverywhere;
  return w.cardOnly(accountLabel(scope.account, names.accounts, names.packages, name) ?? w.removedAccount);
}

const ORIGIN = { person: "youAdded", remembered: "remembered", accepted: "accepted" } as const;

export const factLine = (w: MemoryWords, f: Fact, names: Names) => `${scopeWords(w, f.scope, names, f.account)} · ${w[ORIGIN[f.from]]}`;

export const runKind = (task: Pick<Task, "kind">) => (task.kind === "one question" || task.kind === "agent run" ? task.kind : undefined);

export function personalLine(w: MemoryWords, task: Pick<Task, "kind" | "personal">, uses: MemoryUses | undefined): string | undefined {
  const kind = runKind(task);
  if (!kind || !task.personal || !uses) return undefined;
  const own = reads(uses, kind, task.personal);
  const plain = reads(uses, kind);
  return own.instructions === plain.instructions && own.memory === plain.memory ? undefined : w.reads(own.instructions, own.memory);
}

export const marked = (lines: InstructionsLine[]) => lines.map((l) => [l.mark, l.line] as const);
