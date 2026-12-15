import type { DrawnTile, LibraryTile } from "../../lib/canvases.ts";
import type { Canvas } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { Client } from "../../lib/client.ts";
import type { Account, CatalogueEntry, CatalogueServer, Operation, Package, SignIn, Versions } from "@yourcanvas/protocol/contracts/connection-engine";
import { CATEGORIES, type Category } from "../../lib/types.ts";
import type { Lang } from "../intro/language.ts";
import { mcpSessionOf, sessionOf, underWay } from "../session.ts";
import type { McpHostRecord } from "../../lib/types.ts";
import { VERSIONS, type Version } from "./versions.ts";

export const addSource = (client: Client, id: string, lang: string) =>
  client.engine<Package>("POST", `/packages?language=${encodeURIComponent(lang)}`, { source: id });

export async function bringSource(client: Client, source: string, lang: string): Promise<string> {
  try {
    return (await addSource(client, source, lang)).name;
  } catch (error) {
    const there = (await client.engine<Package[]>("GET", `/packages?language=${encodeURIComponent(lang)}`).catch(() => [])).find((p) => p.id === source);
    if (there) return there.name;
    throw error;
  }
}

export const isCategory = (c: string | undefined): c is Category => (CATEGORIES as readonly string[]).includes(c ?? "");

export function categoriesIn(sources: Array<Pick<CatalogueEntry, "category">>): { id: Category; n: number }[] {
  return CATEGORIES.map((id) => ({ id, n: sources.filter((s) => s.category === id).length })).filter((c) => c.n > 0);
}

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase().replace(/\s+/g, " ").trim();

const hostOf = (address: string | undefined): string => {
  if (!address) return "";
  try {
    return new URL(address).hostname.replace(/^www\./i, "");
  } catch {
    return "";
  }
};

export function matches(query: string, texts: readonly (string | undefined)[]): boolean {
  const words = fold(query).split(" ").filter(Boolean);
  if (!words.length) return true;
  const text = fold(texts.filter(Boolean).join(" "));
  return words.every((w) => text.includes(w));
}

export const found = (entry: CatalogueEntry, query: string, english?: CatalogueEntry): boolean =>
  matches(query, [entry, english].filter((e): e is CatalogueEntry => !!e)
    .flatMap((e) => [e.name, e.about, hostOf(e.site), hostOf(e.versions?.mcp?.url), ...e.operations.map((o) => o.title)]));

export const foundServer = (entry: Pick<CatalogueServer, "name" | "about"> & Partial<Pick<CatalogueServer, "address">>, query: string): boolean =>
  matches(query, [entry.name, entry.about, hostOf(entry.address)]);

export type Road = "web" | "browser" | "mcp" | "imap";

const isVersion = (k: string): k is Version => (VERSIONS as readonly string[]).includes(k);

export function roadsOf(source: { kind?: CatalogueEntry["kind"]; versions?: Versions }): Road[] {
  if (source.kind === "open") return ["web"];
  if (source.kind === "imap") return ["imap"];
  if (source.versions) {
    const listed = Object.keys(source.versions).filter(isVersion);
    if (listed.length > 0) return listed;
  }
  return ["browser"];
}

export function countriesOf(codes: string[] | undefined, lang: Lang): string[] {
  if (!codes?.length) return [];
  const names = new Intl.DisplayNames([lang], { type: "region" });
  return codes.map((c) => names.of(c) ?? c);
}

export interface ReadNeed { op: Operation; account: Account }

export const failedOn = (operations: Operation[], account: string) =>
  operations.filter((o) => o.effect === "read" && o.on?.includes(account) && o.test?.[account]?.outcome === "failed");

export const lastReadOf = (operations: Operation[], account: string): string | undefined =>
  operations.map((o) => (o.test?.[account]?.outcome === "verified" ? o.test[account]!.at : "")).sort().at(-1) || undefined;

export function needsYou({ packages, accounts, operations, signIns, mcp }: {
  packages: Package[]; accounts: Account[]; operations: Operation[]; signIns: Record<string, SignIn>; mcp?: McpHostRecord[];
}): { accounts: Account[]; withdrawn: Package[]; reads: ReadNeed[]; count: number } {
  accounts = accounts.filter((a) => a.kind !== "mcp");
  const ended = accounts.filter((a) => (a.version === "mcp" ? mcpSessionOf(mcp?.find((r) => r.account === a.id), undefined).wrong : a.session && sessionOf(a, signIns[a.id]).wrong));
  const withdrawn = packages.filter((p) => p.withdrawn);
  const reads = accounts.flatMap((a) => failedOn(operations, a.id).map((op) => ({ op, account: a })));
  return { accounts: ended, withdrawn, reads, count: ended.length + withdrawn.length + reads.length };
}

export type RowLabel = "works" | "signing-in" | "not-signed-in" | "signed-out" | "other-account" | "challenge"
  | "test-failed" | "taken-out";

export interface RowState {
  label: RowLabel;
  act?: { kind: "sign-in" | "sign-in-again" } | { kind: "test"; op: Operation };
  readAt?: string;
}

export function rowOf(account: Account, pkg: Package, { operations, signIns, mcp }: {
  operations: Operation[]; signIns: Record<string, SignIn>; mcp?: McpHostRecord[];
}): RowState {
  const evidence = account.session?.evidence;
  const times = [evidence && evidence.kind !== "sign-in" ? evidence.at : undefined,
    ...operations.filter((o) => o.source === account.source).map((o) => o.test?.[account.id]?.at)].filter((t): t is string => !!t);
  const readAt = times.sort((a, b) => Date.parse(b) - Date.parse(a))[0];
  const at = readAt ? { readAt } : {};
  if (pkg.withdrawn) return { label: "taken-out" };
  if (account.version === "mcp" && mcp) {
    const { signIn } = mcpSessionOf(mcp.find((r) => r.account === account.id), undefined);
    if (signIn) return { label: signIn === "Sign in" ? "not-signed-in" : "signed-out", act: { kind: signIn === "Sign in" ? "sign-in" : "sign-in-again" }, ...at };
  }
  const kept = account.version === "mcp" ? undefined : account.session;
  if (kept && pkg.kind !== "open") {
    if (underWay(account, signIns[account.id])) return { label: "signing-in" };
    const { signIn } = sessionOf(account, signIns[account.id]);
    if (signIn === "Sign in") return { label: "not-signed-in", act: { kind: "sign-in" }, ...at };
    if (signIn === "Sign in again") {
      return { label: kept.state === "other-account" || kept.state === "challenge" ? kept.state : "signed-out", act: { kind: "sign-in-again" }, ...at };
    }
  }
  const failed = failedOn(operations, account.id)[0];
  if (failed) return { label: "test-failed", act: { kind: "test", op: failed }, ...at };
  return { label: "works", ...at };
}

export type SignInMark =
  | { state: "open" } | { state: "you-sign-in" } | { state: "signed-in" } | { state: "taken-out" }
  | { state: "sign-in"; account?: Account } | { state: "sign-in-again"; account: Account };

export function signInOf(source: { id: string; kind: CatalogueEntry["kind"] }, added: boolean, { packages, accounts, signIns }: {
  packages: Package[]; accounts: Account[]; signIns: Record<string, SignIn>;
}): SignInMark {
  if (source.kind === "open") return { state: "open" };
  if (!added) return { state: "you-sign-in" };
  if (packages.find((p) => p.id === source.id)?.withdrawn) return { state: "taken-out" };
  const mine = accounts.filter((a) => a.source === source.id && a.kind !== "mcp" && a.kind !== "open" && a.version !== "mcp")
    .map((a) => ({ a, s: sessionOf(a, underWay(a, signIns[a.id]) ? undefined : signIns[a.id]).signIn }));
  if (mine.some((m) => m.s === false)) return { state: "signed-in" };
  const ended = mine.find((m) => m.s === "Sign in again");
  if (ended) return { state: "sign-in-again", account: ended.a };
  const first = mine[0]?.a;
  return first ? { state: "sign-in", account: first } : { state: "sign-in" };
}

export function readersOf(tiles: LibraryTile[], canvases: Pick<Canvas, "id" | "name">[], source: string, accounts: string[]): { task: string; canvases: string[] }[] {
  const out: { task: string; canvases: string[] }[] = [];
  for (const { tile: t, canvases: on } of tiles) {
    if (!t.task || !t.source.some((s) => s.source === source || accounts.includes(s.account))) continue;
    const names = on.flatMap((id) => canvases.find((c) => c.id === id)?.name ?? []);
    const known = out.find((o) => o.task === t.task);
    if (!known) out.push({ task: t.task, canvases: [...new Set(names)] });
    else for (const n of names) if (!known.canvases.includes(n)) known.canvases.push(n);
  }
  return out;
}

export function isGone(tile: Pick<DrawnTile, "task" | "source">, accounts: Pick<Account, "id">[], listed: boolean): boolean {
  return listed && tile.task !== null && tile.source.some((s) => !accounts.some((a) => a.id === s.account));
}
