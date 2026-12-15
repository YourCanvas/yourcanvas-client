import type { Account, Versions } from "@yourcanvas/protocol/contracts/connection-engine";
import type { Outcome } from "@yourcanvas/protocol/codes";

export type Version = "browser" | "mcp";
export const VERSIONS: readonly Version[] = ["browser", "mcp"];

export interface VersionedOp { id: string; title: string; effect: "read" | "action"; versions?: readonly Version[] }

export const runsIn = (op: Pick<VersionedOp, "versions">, version: Version): boolean => !op.versions || op.versions.includes(version);

export const isHeld = (op: Pick<VersionedOp, "versions">, account: Pick<Account, "version">): boolean =>
  account.version !== undefined && !runsIn(op, account.version);

export function countsOf(ops: VersionedOp[], version: Version): { reads: number; actions: number } {
  const ran = ops.filter((o) => runsIn(o, version));
  return { reads: ran.filter((o) => o.effect === "read").length, actions: ran.filter((o) => o.effect === "action").length };
}

export function changeOf<O extends VersionedOp>(ops: O[], to: Version): { pause: O[]; keep: O[] } {
  return { pause: ops.filter((o) => !runsIn(o, to)), keep: ops.filter((o) => runsIn(o, to)) };
}

export const other = (v: Version): Version => (v === "browser" ? "mcp" : "browser");

export const versionsOf = (...from: Array<{ versions?: Versions } | undefined>): Versions | undefined => from.find((f) => f?.versions)?.versions;

export function unnamed(account: Pick<Account, "name">, sourceName: string): boolean {
  const n = account.name.trim();
  return n === sourceName || (n.startsWith(`${sourceName} `) && /^\d+$/.test(n.slice(sourceName.length + 1)));
}

export function stepsOf(what: Record<string, unknown> | undefined): { account: string; operation: string }[] {
  const steps = (what as { steps?: unknown } | undefined)?.steps;
  if (!Array.isArray(steps)) return [];
  return steps.flatMap((s) => (s && typeof s === "object" && typeof (s as { account?: unknown }).account === "string" && typeof (s as { operation?: unknown }).operation === "string"
    ? [{ account: (s as { account: string }).account, operation: (s as { operation: string }).operation }] : []));
}

export function heldBy(outcome: Outcome | null | undefined): { kind: "only via browser" | "only via mcp"; account?: string; operation?: string } | undefined {
  if (!outcome) return undefined;
  if (outcome.kind === "only via browser") return { kind: "only via browser", account: outcome.account, operation: outcome.operation };
  if (outcome.kind === "read failed") {
    return outcome.reason === "only via browser" || outcome.reason === "only via mcp"
      ? { kind: outcome.reason, account: outcome.account, operation: outcome.operation }
      : undefined;
  }
  const detail = (outcome as { detail?: unknown }).detail;
  const matched = typeof detail === "string" ? /only via (browser|mcp)/i.exec(detail) : null;
  if (matched) {
    const kind = matched[1]!.toLowerCase() === "mcp" ? "only via mcp" : "only via browser";
    const account = (outcome as { account?: unknown }).account;
    return typeof account === "string" ? { kind, account } : { kind };
  }
  return undefined;
}
