import type { ApprovalFields } from "@yourcanvas/protocol/approval";
import { chosenLanguage, type Lang } from "./intro/language.ts";
import { ConversionStopped, FrontDoorError } from "../lib/errors.ts";
import { homePlace, type HomePlace } from "../lib/home-place.ts";
import { PairingLinkError } from "../lib/pairing.ts";
import { WORDS } from "./intro/words.ts";
import { codeWords, outcomeSentence, outcomeWrong as wrongOutcome } from "./code-words.ts";
import type { Outcome } from "@yourcanvas/protocol/codes";
import type { Operation, Package } from "@yourcanvas/protocol/contracts/connection-engine";
import type { Harness, Provider } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { EngineState, HarnessSignInStatus, SupervisorState, When } from "../lib/types.ts";

export function message(error: unknown, lang: Lang = deviceLang()): string {
  const coded = error instanceof FrontDoorError || error instanceof ConversionStopped ? error.coded : undefined;
  if (coded) return codeWords(coded, lang);
  if (error instanceof PairingLinkError) return WORDS[lang].pair.faults[error.fault];
  return error instanceof Error ? error.message : String(error);
}

export function unreachableWords(lang: Lang = deviceLang(), place: HomePlace = homePlace()): string {
  if (place.here) {
    return lang === "nl" ? `Your Canvas op deze ${place.mac ? "Mac" : "computer"} antwoordt niet.` : `Your Canvas on this ${place.mac ? "Mac" : "computer"} isn't answering.`;
  }
  if (lang === "nl") return `${place.host ? `Your Canvas thuis op ${place.host} is niet te bereiken.` : "Je kunt thuis niet bereiken."} Staat alles aan? Controleer je thuisnetwerk of je VPN.`;
  return `${place.host ? `Can't reach your home at ${place.host}.` : "Can't reach your home."} Is it on? Check your home network or VPN.`;
}

export function problemWords(error: unknown, lang: Lang = deviceLang()): string {
  if (error instanceof FrontDoorError && error.status === 0) return unreachableWords(lang);
  return message(error, lang);
}

function deviceLang(): Lang {
  try {
    return chosenLanguage(localStorage, navigator.languages);
  } catch {
    return "en";
  }
}

export function greeting(lang: Lang, name?: string | null, now = new Date()): string {
  const day = new Intl.DateTimeFormat(lang, { weekday: "long" }).format(now);
  const said = `${day[0]!.toUpperCase()}${day.slice(1)}${name ? `, ${name}` : ""}`;
  return /[.!?]$/.test(said) ? said : `${said}.`;
}

const toDate = (t: string | number) => new Date(typeof t === "number" ? t : Date.parse(t));

export function when(t: string | number, now = Date.now(), lang: Lang = "en"): string {
  const d = toDate(t), locale = lang === "nl" ? "nl-NL" : "en-GB";
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  const days = Math.abs(now - d.getTime()) / 86_400_000;
  if (new Date(now).toDateString() === d.toDateString()) return time;
  if (days < 6) return `${d.toLocaleDateString(locale, { weekday: "short" })} ${time}`;
  return `${d.toLocaleDateString(locale, { day: "numeric", month: "short" })}, ${time}`;
}

export function ago(t: string | number, now = Date.now(), lang: Lang = "en"): string {
  const ms = toDate(t).getTime() - now;
  const future = ms > 0;
  const min = Math.round(Math.abs(ms) / 60_000);
  const nl = lang === "nl";
  const say = (n: number, unit: string) => (nl ? (future ? `over ${n} ${unit}` : `${n} ${unit} geleden`) : future ? `in ${n} ${unit}` : `${n} ${unit} ago`);
  if (min < 1) return nl ? (future ? "zo meteen" : "zojuist") : future ? "in a moment" : "just now";
  if (min < 60) return say(min, "min");
  const hours = Math.round(min / 60);
  if (hours < 24) return say(hours, nl ? "uur" : hours === 1 ? "hour" : "hours");
  const days = Math.round(hours / 24);
  if (days === 1) return nl ? (future ? "morgen" : "gisteren") : future ? "tomorrow" : "yesterday";
  return say(days, nl ? "dagen" : "days");
}

export function remaining(t: string | number, now = Date.now()): string {
  const ms = toDate(t).getTime() - now;
  if (ms <= 0) return "Expired";
  const s = Math.floor(ms / 1000);
  if (s < 3600) return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`;
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
}

export function left(t: string | number, now = Date.now()): string {
  const r = remaining(t, now);
  return r === "Expired" ? r : `${r} left`;
}

const DAYS: Record<Lang, Record<string, string>> = {
  en: { MO: "Monday", TU: "Tuesday", WE: "Wednesday", TH: "Thursday", FR: "Friday", SA: "Saturday", SU: "Sunday" },
  nl: { MO: "maandag", TU: "dinsdag", WE: "woensdag", TH: "donderdag", FR: "vrijdag", SA: "zaterdag", SU: "zondag" },
};

const SCHEDULE = {
  en: {
    byHand: "By hand only", whole: (rule: string) => `On a schedule, ${rule}`, at: (t: string) => ` at ${t}`,
    hour: (n: number) => (n === 1 ? "Every hour" : `Every ${n} hours`), minutes: (n: number) => (n === 1 ? "Every minute" : `Every ${n} minutes`),
    day: (n: number, at: string) => (n === 1 ? `Every day${at}` : `Every ${n} days${at}`), weekday: (at: string) => `Every weekday${at}`,
    days: (days: string, at: string) => `Every ${days}${at}`, short: (d: string) => d.slice(0, 3),
  },
  nl: {
    byHand: "Alleen met de hand", whole: (rule: string) => `Volgens een schema, ${rule}`, at: (t: string) => ` om ${t}`,
    hour: (n: number) => (n === 1 ? "Elk uur" : `Elke ${n} uur`), minutes: (n: number) => (n === 1 ? "Elke minuut" : n === 15 ? "Elk kwartier" : `Elke ${n} minuten`),
    day: (n: number, at: string) => (n === 1 ? `Elke dag${at}` : `Elke ${n} dagen${at}`), weekday: (at: string) => `Elke werkdag${at}`,
    days: (days: string, at: string) => `Elke ${days}${at}`, short: (d: string) => d.slice(0, 2),
  },
};

export function schedule(w: When, lang: Lang = "en"): string {
  const say = SCHEDULE[lang];
  if (w === "by hand") return say.byHand;
  const zone = w.timeZone === Intl.DateTimeFormat().resolvedOptions().timeZone ? "" : ` (${w.timeZone})`;
  const whole = `${say.whole(w.rrule)}${zone}`;
  const rule: Record<string, string> = Object.fromEntries(w.rrule.replace(/^RRULE:/, "").split(";").map((p) => p.split("=") as [string, string]));
  if (Object.keys(rule).some((k) => !["FREQ", "INTERVAL", "BYDAY", "BYHOUR", "BYMINUTE"].includes(k))) return whole;
  const every = Number(rule.INTERVAL ?? 1);
  const hour = rule.BYHOUR, minute = rule.BYMINUTE ?? "0";
  if (!Number.isInteger(every) || every < 1 || (hour !== undefined && !/^\d{1,2}$/.test(hour)) || !/^\d{1,2}$/.test(minute)) return whole;
  const at = hour !== undefined ? say.at(`${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`) : "";
  const days = rule.BYDAY?.split(",") ?? [];
  const names = DAYS[lang];
  if (days.some((d) => !names[d])) return whole;
  if (rule.BYMINUTE !== undefined && hour === undefined) return whole;
  let words: string | undefined;
  if (rule.FREQ === "HOURLY" && !days.length && hour === undefined) words = say.hour(every);
  else if (rule.FREQ === "MINUTELY" && !days.length && hour === undefined) words = say.minutes(every);
  else if (rule.FREQ === "DAILY" && !days.length) words = say.day(every, at);
  else if ((rule.FREQ === "WEEKLY" || rule.FREQ === "DAILY") && days.length && every === 1) {
    if (days.join() === "MO,TU,WE,TH,FR") words = say.weekday(at);
    else if (days.length === 1) words = say.days(names[days[0]!]!, at);
    else words = say.days(days.map((d) => say.short(names[d]!)).join(", "), at);
  }
  return words ? `${words}${zone}` : whole;
}

const ENGINE_STATES: Record<Lang, Record<EngineState["state"] | "not answering", string>> = {
  en: { running: "Running", starting: "Starting", "waiting to restart": "Stopped, restarts by itself", stopping: "Stopping", stopped: "Stopped", "not answering": "Not answering" },
  nl: { running: "Draait", starting: "Start op", "waiting to restart": "Gestopt, start vanzelf weer op", stopping: "Stopt", stopped: "Gestopt", "not answering": "Antwoordt niet" },
};

export const engineAnswers = (e: EngineState): boolean => e.state === "running" && e.health !== null;

export const engineWords = (e: EngineState, lang: Lang = "en"): string => ENGINE_STATES[lang][e.state === "running" && e.health === null ? "not answering" : e.state];

export type HomeKind = "problem" | "looking" | "runs" | "neither" | "connections" | "assistant";

export function homeKind(state: SupervisorState | undefined, problem: string | undefined): HomeKind {
  if (problem) return "problem";
  if (!state) return "looking";
  const down = (["connectionEngine", "assistantEngine"] as const).filter((k) => !engineAnswers(state[k]));
  if (!down.length) return "runs";
  if (down.length === 2) return "neither";
  return down[0] === "connectionEngine" ? "connections" : "assistant";
}

const HOME_WORDS: Record<Lang, Record<Exclude<HomeKind, "problem">, string>> = {
  en: {
    looking: "Checking your home…",
    runs: "Everything is running.",
    neither: "The connections and the assistant aren't running right now.",
    connections: "The connections aren't running right now.",
    assistant: "The assistant isn't running right now.",
  },
  nl: {
    looking: "We kijken hoe het thuis ervoor staat…",
    runs: "Alles draait.",
    neither: "De verbindingen en de assistent draaien nu niet.",
    connections: "De verbindingen draaien nu niet.",
    assistant: "De assistent draait nu niet.",
  },
};

export function homeSentence(state: SupervisorState | undefined, problem: string | undefined, lang: Lang = "en"): { text: string; wrong: boolean } {
  const kind = homeKind(state, problem);
  return { text: kind === "problem" ? problem! : HOME_WORDS[lang][kind], wrong: !["looking", "runs"].includes(kind) };
}

export function outcomeWords(outcome: Outcome | null, lang: Lang = "en"): string {
  if (outcome === null) return lang === "nl" ? "Loopt nu" : "Running now";
  return outcomeSentence(outcome, lang);
}

export const outcomeWrong = (outcome: Outcome | null) => wrongOutcome(outcome);

export const capital = (words: string) => words.charAt(0).toUpperCase() + words.slice(1);

export const idWords = (id: string) => capital(id.replace(/[-_.]+/g, " ").trim());

export const isMcpSource = (source: string) => source.startsWith("mcp:");

export const siteOf = (packages: { id: string; name: string }[], account: { source: string; name: string }): string =>
  isMcpSource(account.source) ? account.name : packages.find((p) => p.id === account.source)?.name ?? account.source;

type Named = Pick<ApprovalFields, "operation" | "digest"> & { account: Pick<ApprovalFields["account"], "source"> };

export const operationFor = (operations: Operation[], source: string, id: string, digest?: string): Operation | undefined =>
  operations.find((o) => o.source === source && o.id === id && (digest === undefined || o.digest === digest))
  ?? (isMcpSource(source)
    ? operations.find((o) => !isMcpSource(o.source) && o.id === id && (digest !== undefined ? o.digest === digest : o.on?.includes(source.slice("mcp:".length))))
    : undefined);

export const titleFor = (operations: Operation[], source: string, id: string, digest?: string): string =>
  (operationFor(operations, source, id, digest) ?? operationFor(operations, source, id))?.title ?? idWords(id);

export const signedOperation = (operations: Operation[], f: Named): Operation | undefined =>
  operationFor(operations, f.account.source, f.operation, f.digest);

export const fromGallery = (packages: Pick<Package, "id" | "imported">[], source: string): boolean =>
  !isMcpSource(source) && packages.some((p) => p.id === source && !p.imported);

export const sendsOut = (operation: Pick<Operation, "sendsOut"> | undefined, reviewed: boolean): boolean =>
  !reviewed || operation === undefined || operation.sendsOut === true;

export const reviewedFor = (packages: Pick<Package, "id" | "imported">[], source: string, operation: Pick<Operation, "source"> | undefined): boolean =>
  fromGallery(packages, source) || (isMcpSource(source) && operation !== undefined && !isMcpSource(operation.source));

export const signedTitle = (operations: Operation[], f: Named): string => signedOperation(operations, f)?.title ?? idWords(f.operation);

const short = (v: unknown) => (typeof v === "string" ? v.length <= 80 && !v.includes("\n") : v === null || typeof v !== "object");

export function shownFields(input: Record<string, unknown>, schema?: Record<string, unknown>): [string, unknown][] {
  const listed = Object.keys((schema?.properties as Record<string, unknown> | undefined) ?? {});
  const rank = (k: string) => (listed.includes(k) ? listed.indexOf(k) : listed.length);
  return Object.entries(input).sort(([a, va], [b, vb]) =>
    Number(!short(va)) - Number(!short(vb)) || rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0));
}

export const HARNESS_NAMES: Record<Harness, string> = { "claude code": "Claude Code", codex: "Codex", opencode: "OpenCode" };
const VENDORS: Record<Provider, string> = { anthropic: "Anthropic", openai: "OpenAI", openrouter: "OpenRouter", go: "OpenCode Go" };

export function refusedWords(s: HarnessSignInStatus, now = Date.now(), lang: Lang = "en"): string {
  const at = s.refusedAt ? ` (${when(s.refusedAt, now, lang)})` : "";
  const name = HARNESS_NAMES[s.harness];
  if (lang === "nl") {
    const vendor = s.provider ? VENDORS[s.provider] : "De aanbieder";
    if (s.kind === "key") return `${vendor} heeft je sleutel geweigerd${at}. Taken die ${name} gebruiken wachten tot je hem vervangt.`;
    return `${vendor} heeft je inlog niet verlengd${at}. Taken die ${name} gebruiken wachten tot je opnieuw inlogt.`;
  }
  const vendor = s.provider ? VENDORS[s.provider] : "Its vendor";
  if (s.kind === "key") return `${vendor} refused your key${at}. Tasks that use ${name} wait until you replace it.`;
  return `${vendor} didn't renew your sign-in${at}. Tasks that use ${name} wait until you sign in again.`;
}

export function waitingWords({ actions, tasks }: { actions: number; tasks: number }): string {
  const say = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`);
  const parts = [
    actions > 0 && say(actions, "an action is waiting for your approval", "actions are waiting for your approval"),
    tasks > 0 && say(tasks, "a task is waiting to be accepted", "tasks are waiting to be accepted"),
  ].filter((p) => typeof p === "string");
  return capital(parts.length > 1 ? `${parts.slice(0, -1).join(", ")}, and ${parts.at(-1)}` : parts[0] ?? "");
}
