import type { Account, Operation } from "@yourcanvas/protocol/contracts/connection-engine";
import type { Result } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { Task } from "../lib/types.ts";
import { capital, idWords } from "./words.ts";
import type { Lang } from "./intro/language.ts";

export interface Row {
  lead: string;
  quiet: string[];
  text?: string[];
}

export type Shown =
  | { kind: "rows"; rows: Row[] }
  | { kind: "fields"; fields: [name: string, value: Shown][] }
  | { kind: "words"; words: string }
  | { kind: "text"; text: string };

export interface How {
  lang?: Lang;
  locale?: string;
  timeZone?: string;
  now?: number;
}

const WORDS = {
  en: { yes: "yes", no: "no", none: "none", on: "on", read: "A read" },
  nl: { yes: "ja", no: "nee", none: "geen", on: "op", read: "Lezen" },
} satisfies Record<Lang, unknown>;

interface FixedRead {
  account?: string;
  operation?: string;
  output?: unknown;
}

export function fixedReads(result: Result, kind: Task["kind"] | undefined): FixedRead[] | undefined {
  const reads = (result.json as { reads?: unknown } | null | undefined)?.reads;
  return kind === "fixed run" && Array.isArray(reads) ? reads.map((r) => (typeof r === "object" && r !== null ? r : {}) as FixedRead) : undefined;
}

export const namedAccounts = (markdown: string, accounts: Pick<Account, "id" | "name">[]) =>
  accounts.reduce((text, a) => (a.id ? text.replaceAll(a.id, a.name) : text), markdown);

export function readLabel(read: FixedRead, accounts: Account[], operations: Operation[], lang: Lang = "en"): string {
  const w = WORDS[lang];
  const account = accounts.find((a) => a.id === read.account);
  const title = operations.find((op) => op.source === account?.source && op.id === read.operation)?.title ?? (read.operation ? idWords(read.operation) : w.read);
  return account ? `${title} ${w.on} ${account.name}` : title;
}

type Flat = Record<string, string | number | boolean | null>;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
export const isFlat = (v: unknown): v is Flat => isObject(v) && Object.values(v).every((x) => x === null || typeof x !== "object");

const leftOut = (key: string, v: unknown) => isId(key) || isLink(v);
const isId = (key: string) => /^id$|(Id|_id|ID)$/.test(key);
const isLink = (v: unknown): v is string => typeof v === "string" && /^https?:\/\/\S+$/.test(v);
const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) && !Number.isNaN(Date.parse(v));
const isShort = (v: string) => v.length <= 80 && !v.includes("\n") && v.trim().split(/\s+/).length <= 8;
const TITLES = /^(title|subject|headline|name)$/i;

const NL_FIELDS: Record<string, string> = {
  at: "tijd", day: "dag", start: "begin", end: "einde", published: "gepubliceerd", receivedAt: "ontvangen", title: "titel", name: "naam",
  unread: "ongelezen", lastFromMe: "laatste van jou", messages: "berichten", temperature: "temperatuur", rain: "regen", wind: "wind",
  windSpeed: "windsnelheid", low: "laagste", high: "hoogste", from: "vanaf", until: "tot",
};

export function fieldWords(key: string, lang: Lang = "en"): string {
  if (lang === "nl" && Object.hasOwn(NL_FIELDS, key)) return capital(NL_FIELDS[key]!);
  return capital(key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[-_.]+/g, " ").trim().toLowerCase());
}

function dateWords(v: string, how: How): string {
  const d = new Date(v);
  const now = new Date(how.now ?? Date.now());
  const year = (x: Date) => new Intl.DateTimeFormat("en", { year: "numeric", timeZone: how.timeZone }).format(x);
  return new Intl.DateTimeFormat(how.locale, {
    day: "numeric", month: "short", ...(year(d) === year(now) ? {} : { year: "numeric" }), hour: "2-digit", minute: "2-digit", timeZone: how.timeZone,
  }).format(d);
}

function valueWords(v: string | number | boolean | null, how: How): string {
  const w = WORDS[how.lang ?? "en"];
  if (v === null) return w.none;
  if (typeof v === "boolean") return v ? w.yes : w.no;
  if (typeof v === "number") return new Intl.NumberFormat(how.locale).format(v);
  return isDate(v) ? dateWords(v, how) : v;
}

export function rowOf(item: Flat, how: How): Row {
  const shown = Object.entries(item).filter(([k, v]) => !leftOut(k, v) && v !== null && v !== "");
  const text = (v: unknown): v is string => typeof v === "string" && !isDate(v);
  const lead = shown.find(([k, v]) => TITLES.test(k) && text(v)) ?? shown.find(([, v]) => text(v) && isShort(v));
  const rest = shown.filter((f) => f !== lead);
  const long = rest.filter(([, v]) => text(v) && !isShort(v)).map(([, v]) => v as string);
  const quiet = rest.filter(([, v]) => !(text(v) && !isShort(v)))
    .map(([k, v]) => (typeof v === "string" ? valueWords(v, how) : `${fieldWords(k, how.lang)}: ${valueWords(v, how)}`));
  return { lead: (lead?.[1] as string | undefined) ?? "", quiet, ...(long.length ? { text: long } : {}) };
}

function shown(v: unknown, how: How, depth: number): Shown {
  if (v === null || typeof v !== "object") return { kind: "words", words: valueWords(v as string | number | boolean | null, how) };
  if (depth > 6) return { kind: "words", words: JSON.stringify(v) };
  if (Array.isArray(v)) {
    if (v.every(isFlat)) return { kind: "rows", rows: v.map((item) => rowOf(item, how)) };
    if (v.every((x) => x === null || typeof x !== "object")) return { kind: "words", words: v.map((x) => valueWords(x, how)).join(", ") };
    return { kind: "fields", fields: v.map((x, i) => [String(i + 1), shown(x, how, depth + 1)]) };
  }
  const entries = Object.entries(v);
  if (entries.length === 1 && Array.isArray(entries[0]![1])) return shown(entries[0]![1], how, depth + 1);
  return { kind: "fields", fields: entries.filter(([k, x]) => !leftOut(k, x)).map(([k, x]) => [fieldWords(k, how.lang), shown(x, how, depth + 1)]) };
}

export function shownRead(output: unknown, how: How = {}): Shown {
  if (output === null || typeof output !== "object") return { kind: "text", text: typeof output === "string" ? output : JSON.stringify(output) ?? String(output) };
  return shown(output, how, 0);
}
