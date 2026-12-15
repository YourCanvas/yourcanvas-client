import type { Condition, ListStep, Step } from "../lib/types.ts";
import type { Lang } from "./intro/language.ts";
import { fieldWords } from "./run-result.ts";

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const named = (key: string, lang: Lang) => lower(fieldWords(key, lang));
const field = (path: string, lang: Lang) => named(path.split(".").at(-1) ?? path, lang);
const tested = (path: string, lang: Lang) => `‘${fieldWords(path.split(".").at(-1) ?? path, lang)}’`;

const WORDS = {
  en: {
    and: "and", or: "or",
    takes: (n: string) => `One list from step ${n}`,
    joins: (n: string) => `One list of steps ${n}`,
    is: (f: string, v: string) => `${f} is ${v}`,
    oneOf: (f: string, v: string) => `${f} is ${v}`,
    above: (f: string, n: number) => `${f} is above ${n}`,
    below: (f: string, n: number) => `${f} is below ${n}`,
    contains: (f: string, v: string) => `${f} has “${v}”`,
    matches: (f: string, v: string) => `${f} matches “${v}”`,
    after: (f: string, d: number) => `${f} is after ${moment(d, "en")}`,
    before: (f: string, d: number) => `${f} is before ${moment(d, "en")}`,
    day: (f: string, d: string) => `${f} is ${d}`,
    today: "today", tomorrow: "tomorrow", dayWord: "day",
    weekday: (f: string, d: string) => `${f} is on ${d}`,
    not: (c: string) => `not ${c}`,
    keeps: (c: string) => `Keeps those where ${c}.`,
    group: (f: string, day: boolean) => (day ? `One line per day of ${f}` : `One line per ${f}`),
    total: (name: string, kind: string, f: string) => kind === "count" ? `${name} as the count` : `${name} as the ${({ sum: "sum", average: "average", min: "lowest", max: "highest" } as Record<string, string>)[kind]} of ${f}`,
    with: (t: string) => `, with ${t}.`,
    totals: (t: string) => `Adds up ${t}.`,
    order: (f: string, desc: boolean) => `Ordered by ${f}, ${desc ? "highest or newest first" : "lowest or oldest first"}.`,
    first: (n: number) => `Keeps the first ${n}.`,
    tagged: (v: string) => `Each says where it came from (${v}).`,
    days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  },
  nl: {
    and: "en", or: "of",
    takes: (n: string) => `Eén lijst uit stap ${n}`,
    joins: (n: string) => `Eén lijst van stap ${n}`,
    is: (f: string, v: string) => `${f} ${v} is`,
    oneOf: (f: string, v: string) => `${f} ${v} is`,
    above: (f: string, n: number) => `${f} boven ${n} is`,
    below: (f: string, n: number) => `${f} onder ${n} is`,
    contains: (f: string, v: string) => `${f} “${v}” bevat`,
    matches: (f: string, v: string) => `${f} past bij “${v}”`,
    after: (f: string, d: number) => `${f} na ${moment(d, "nl")} is`,
    before: (f: string, d: number) => `${f} vóór ${moment(d, "nl")} is`,
    day: (f: string, d: string) => `${f} ${d} is`,
    today: "vandaag", tomorrow: "morgen", dayWord: "dag",
    weekday: (f: string, d: string) => `${f} op ${d} is`,
    not: (c: string) => `niet ${c}`,
    keeps: (c: string) => `Houdt die waar ${c}.`,
    group: (f: string, day: boolean) => (day ? `Eén regel per dag van ${f}` : `Eén regel per ${f}`),
    total: (name: string, kind: string, f: string) => kind === "count" ? `${name} als het aantal` : `${name} als ${({ sum: "de som", average: "het gemiddelde", min: "de laagste", max: "de hoogste" } as Record<string, string>)[kind]} van ${f}`,
    with: (t: string) => `, met ${t}.`,
    totals: (t: string) => `Telt ${t} op.`,
    order: (f: string, desc: boolean) => `Op ${f}, ${desc ? "hoogste of nieuwste eerst" : "laagste of oudste eerst"}.`,
    first: (n: number) => `Houdt de eerste ${n}.`,
    tagged: (v: string) => `Elk zegt waar het vandaan komt (${v}).`,
    days: ["ma", "di", "wo", "do", "vr", "za", "zo"],
  },
};

function moment(d: number, lang: Lang): string {
  if (d === 0) return lang === "nl" ? "nu" : "now";
  if (lang === "nl") return d < 0 ? `${days(-d, lang)} geleden` : `over ${days(d, lang)}`;
  return d < 0 ? `${days(-d, lang)} ago` : `${days(d, lang)} from now`;
}

function days(n: number, lang: Lang): string {
  if (lang === "nl") return n === 1 ? "1 dag" : `${n} dagen`;
  return n === 1 ? "1 day" : `${n} days`;
}

const listed = (parts: string[], and: string) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")} ${and} ${parts.at(-1)}`);
const literal = (v: unknown, lang: Lang) => (typeof v === "string" ? `“${v}”` : typeof v === "boolean" ? (lang === "nl" ? (v ? "ja" : "nee") : v ? "yes" : "no") : String(v));

export function conditionWords(c: Condition | Condition[], lang: Lang): string {
  const w = WORDS[lang];
  const part = (x: Condition) => (((x.all?.length ?? 0) > 1 || (x.any?.length ?? 0) > 1) ? `(${conditionWords(x, lang)})` : conditionWords(x, lang));
  if (Array.isArray(c)) return listed(c.map(part), w.and);
  if (c.all) return listed(c.all.map(part), w.and);
  if (c.any) return listed(c.any.map(part), w.or);
  if (c.not) return w.not(part(c.not));
  const f = c.field === undefined ? (lang === "nl" ? "de waarde" : "the value") : tested(c.field, lang);
  if ("equals" in c) return w.is(f, literal(c.equals, lang));
  if (c.in) return w.oneOf(f, listed(c.in.map((v) => literal(v, lang)), w.or));
  if (c.above !== undefined) return w.above(f, c.above);
  if (c.below !== undefined) return w.below(f, c.below);
  if (c.contains !== undefined) return Array.isArray(c.contains) ? listed(c.contains.map((v) => w.contains(f, v)), w.or) : w.contains(f, c.contains);
  if (c.matches !== undefined) return w.matches(f, c.matches);
  if (c.after !== undefined) return w.after(f, c.days ?? 0);
  if (c.before !== undefined) return w.before(f, c.days ?? 0);
  if (c.day !== undefined) return w.day(f, w[c.day]);
  if (c.weekday) return w.weekday(f, listed(c.weekday.map((d) => w.days[["mon", "tue", "wed", "thu", "fri", "sat", "sun"].indexOf(d)]!), w.or));
  return f;
}

export function listStepWords(step: ListStep, steps: Array<Step | ListStep>, lang: Lang): { what: string; how: string } {
  const w = WORDS[lang];
  const { from, where, group, totals, orderBy, limit } = step.list;
  const numbers = [...new Set(from.map((l) => steps.findIndex((s) => s.id === l.$from) + 1))].map(String);
  const what = numbers.length === 1 ? w.takes(numbers[0]!) : w.joins(listed(numbers, w.and));
  const tags = from.flatMap((l) => Object.values(l.tag ?? {}));
  const sums = Object.entries(totals ?? {}).map(([name, total]) => {
    const [kind, path] = Object.entries(total)[0] as [string, string | true];
    return w.total(named(name, lang), kind, typeof path === "string" ? field(path, lang) : "");
  });
  const how = [
    tags.length > 1 ? w.tagged(listed(tags, w.and)) : "",
    where ? w.keeps(conditionWords(where, lang)) : "",
    group ? `${w.group(field(group.by, lang), group.per === "day")}${sums.length ? w.with(listed(sums, w.and)) : "."}` : sums.length ? w.totals(listed(sums, w.and)) : "",
    orderBy ? w.order(orderBy.field === "key" && group ? (group.per === "day" ? w.dayWord : field(group.by, lang)) : field(orderBy.field, lang), orderBy.dir === "desc") : "",
    w.first(limit),
  ].filter(Boolean).join(" ");
  return { what, how };
}
