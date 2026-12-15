import type { Account, Operation } from "@yourcanvas/protocol/contracts/connection-engine";
import type { DrawnTile } from "../../lib/canvases.ts";
import type { Task } from "../../lib/types.ts";

type Call = { account?: unknown; operation?: unknown };
const stepsOf = (task: Task): Call[] => (Array.isArray(task.what.steps) ? (task.what.steps as Call[]) : []);
const checkRead = (task: Task): Call | undefined => (task.check?.read as Call | undefined) ?? undefined;

export function goneAccount(tile: Pick<DrawnTile, "source">, accounts: Pick<Account, "id">[]): string | undefined {
  return tile.source.find((s) => !accounts.some((a) => a.id === s.account))?.account;
}

export function goneSource(tile: Pick<DrawnTile, "source">, accounts: Pick<Account, "id">[]): string | undefined {
  const gone = goneAccount(tile, accounts);
  return tile.source.find((s) => s.account === gone)?.source ?? undefined;
}

const settingReads = (task: Task): Call[] => Object.values((task as { settings?: Record<string, { from?: Call }> }).settings ?? {}).flatMap((s) => (s.from ? [s.from] : []));

export function readsOn(task: Task, account: string): string[] {
  const calls = [...stepsOf(task), ...[checkRead(task)].filter((c) => !!c), ...settingReads(task)];
  return [...new Set(calls.flatMap((c) => (c.account === account && typeof c.operation === "string" ? [c.operation] : [])))];
}

const usable = (a: Pick<Account, "session">) => !a.session || ["signed-in", "challenge"].includes(a.session.state);

export function candidatesFor(task: Task, from: string, accounts: Account[], operations: Pick<Operation, "source" | "id">[], source?: string | null): Account[] {
  const reads = readsOn(task, from);
  if (!reads.length) return source ? accounts.filter((a) => a.id !== from && usable(a) && a.source === source) : [];
  return accounts.filter((a) => a.id !== from && usable(a) && reads.every((r) => operations.some((o) => o.source === a.source && o.id === r)));
}

export function moved(task: Task, from: string, to: string): Task {
  const swap = (c: Call) => (c.account === from ? { ...c, account: to } : c);
  const check = checkRead(task);
  return {
    ...task,
    accounts: [...new Set(task.accounts.map((a) => (a === from ? to : a)))],
    what: Array.isArray(task.what.steps) ? { ...task.what, steps: stepsOf(task).map(swap) } : task.what,
    ...(task.check && check ? { check: { ...task.check, read: swap(check) } } : {}),
    ...(task.settings ? { settings: Object.fromEntries(Object.entries(task.settings).map(([id, s]) => [id, s.from ? { ...s, from: swap(s.from) } : s])) } : {}),
  } as Task;
}
