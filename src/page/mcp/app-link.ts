import { useSyncExternalStore } from "react";
import { appLinkOf, type AppLink } from "../../lib/app-link.ts";

type Kind = AppLink["kind"];
type Taker<K extends Kind> = (link: Extract<AppLink, { kind: K }>) => void;

const waiting: { [K in Kind]: Extract<AppLink, { kind: K }>[] } = { oauth: [], gallery: [] };
const takers: { [K in Kind]: Set<Taker<K>> } = { oauth: new Set(), gallery: new Set() };
const seen = new Set<string>();

function arrive(text: unknown): void {
  const link = appLinkOf(text);
  if (!link) return;
  if (link.kind === "oauth") {
    if (seen.has(link.link)) return;
    seen.add(link.link);
  }
  const here = takers[link.kind] as Set<Taker<Kind>>;
  if (!here.size) return void (waiting[link.kind] as AppLink[]).push(link);
  for (const take of here) take(link);
}

export function onAppLink<K extends Kind>(kind: K, take: Taker<K>): () => void {
  takers[kind].add(take);
  for (const link of waiting[kind].splice(0)) take(link);
  return () => void takers[kind].delete(take);
}

interface DoorLinks {
  addListener?(event: "appLink", listener: (e: { url?: string }) => void): unknown;
}

let started = false;
export function startAppLinks(): void {
  if (started) return;
  started = true;
  window.addEventListener("yourcanvas-app-link", (e) => arrive((e as CustomEvent).detail));
  const door = (globalThis as { Capacitor?: { Plugins?: { Door?: DoorLinks } } }).Capacitor?.Plugins?.Door;
  door?.addListener?.("appLink", (e) => arrive(e?.url));
}

export function inApp(doc: Document = document): boolean {
  const mark = doc.querySelector('meta[name="yourcanvas-client"]')?.getAttribute("content");
  return mark === "program" || mark === "phone";
}

const following = new Map<string, number>();

export function follow(account: string): () => void {
  following.set(account, (following.get(account) ?? 0) + 1);
  return () => void (following.get(account) === 1 ? following.delete(account) : following.set(account, following.get(account)! - 1));
}

export const followed = (account: string): boolean => following.has(account);

export type SignInOutcome = { at: number; account: string; listing?: unknown } | { at: number; error: unknown };

let outcome: SignInOutcome | undefined;
const watchers = new Set<() => void>();

export function finished(o: { account: string; listing?: unknown } | { error: unknown }): void {
  outcome = { ...o, at: Date.now() };
  for (const w of watchers) w();
}

export function listed(account: string): void {
  if (!outcome || !("account" in outcome) || outcome.account !== account || outcome.listing === undefined) return;
  const { listing: _, ...rest } = outcome;
  outcome = rest;
  for (const w of watchers) w();
}

export function useSignInOutcome(): SignInOutcome | undefined {
  return useSyncExternalStore((w) => (watchers.add(w), () => void watchers.delete(w)), () => outcome);
}
