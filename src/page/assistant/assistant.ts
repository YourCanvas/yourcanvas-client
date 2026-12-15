import type { Client } from "../../lib/client.ts";
import type { Assistant, AssistantIn, Harness } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { DefaultAssistant, HarnessSignInStatus, ModelEntry, ModelList, Run } from "../../lib/types.ts";
import type { Lang } from "../intro/language.ts";
import { HARNESS_NAMES } from "../words.ts";
import { PROVIDER_NAMES } from "./providers.ts";
import { ASSISTANT_WORDS } from "./words.ts";
import type { Coded } from "@yourcanvas/protocol/codes";
import { codeWords } from "../code-words.ts";

export const HARNESSES: Harness[] = ["claude code", "codex", "opencode"];
export const MARKS: Record<Harness, string> = { "claude code": "C", codex: "X", opencode: "O" };

const SLUGS: Record<Harness, string> = { "claude code": "claude-code", codex: "codex", opencode: "opencode" };
export const pageOf = (h: Harness) => `#/assistant/${SLUGS[h]}`;
export const harnessAt = (slug: string | undefined): Harness | undefined => HARNESSES.find((h) => SLUGS[h] === slug);

export function vendorOf(harness: Harness, signIns: HarnessSignInStatus[] | undefined, address?: string | null): string {
  if (address) {
    try {
      return new URL(address).host;
    } catch {
      return address;
    }
  }
  if (harness === "claude code") return "Anthropic";
  if (harness === "codex") return "OpenAI";
  const provider = signIns?.find((s) => s.harness === harness)?.provider;
  return provider ? PROVIDER_NAMES[provider] : "OpenCode";
}

export const needsModel = (d: DefaultAssistant, harness: Harness) => harness === "opencode" && !d.harnesses[harness]?.model;

export async function defaultIfNone(client: Client, harness: Harness): Promise<void> {
  const d = await client.assistant<DefaultAssistant>("default.get");
  if (!d.harness) await client.assistant("default.set", { harness, cannotRun: "wait" });
}

export const given = (a: Assistant): AssistantIn => ({
  harness: a.harness, ...(a.model !== null ? { model: a.model } : {}), ...(a.effort !== null ? { effort: a.effort } : {}), ...(a.typed ? { typed: true } : {}),
});

export const assistantLine = (a: Pick<Assistant, "harness" | "model" | "effort">) => [HARNESS_NAMES[a.harness], a.model, a.effort].filter(Boolean).join(" · ");

export function modelLine(a: Assistant, list: ModelList | undefined, lang: Lang): string {
  if (a.model === null && a.effort === null && a.harness !== "opencode") return "";
  const w = ASSISTANT_WORDS[lang];
  const entry = entryOf(list, a);
  const model = a.model === null ? (a.harness === "opencode" ? w.noModel : w.auto) : entry?.label ?? a.model;
  return [model, a.effort ?? entry?.defaultEffort].filter(Boolean).join(" · ");
}

export function whoWords(harness: Harness, signIns: HarnessSignInStatus[] | undefined, lang: Lang): string {
  const s = signIns?.find((x) => x.harness === harness);
  return s?.kind ? `${HARNESS_NAMES[harness]} · ${ASSISTANT_WORDS[lang].account(s)}` : HARNESS_NAMES[harness];
}

export const entryOf = (list: ModelList | undefined, a: Pick<Assistant, "model" | "typed">): ModelEntry | undefined =>
  a.typed ? undefined : list?.models.find((m) => m.model === a.model);

export const withModel = (a: Assistant, m: ModelEntry): Assistant =>
  ({ ...a, model: m.model, effort: a.effort !== null && m.efforts.includes(a.effort) ? a.effort : m.defaultEffort, typed: false });

export const choiceOf = (d: DefaultAssistant, harness: Harness): Assistant => {
  const c = d.harnesses[harness];
  return { harness, model: c?.model ?? null, effort: c?.effort ?? null, typed: c?.typed ?? false };
};

export const defaultOf = (d: DefaultAssistant): Assistant | null => (d.harness ? choiceOf(d, d.harness) : null);

export function answering(d: DefaultAssistant): Assistant | null {
  if (!d.harness) return null;
  if (d.canRun === false && d.cannotRun === "switch" && d.other && d.other.harness === d.switchTo) return d.other;
  return choiceOf(d, d.harness);
}

export function choiceLine(a: Pick<Assistant, "harness" | "model" | "effort">, lang: Lang): string {
  const w = ASSISTANT_WORDS[lang];
  return [a.model ?? (a.harness === "opencode" ? w.noModel : w.own(HARNESS_NAMES[a.harness])), a.effort].filter(Boolean).join(" · ");
}

export function asksFirst(d: DefaultAssistant, harness: Harness): boolean {
  if (d.harness === harness) return false;
  const talks = Object.values(d.following.conversations).reduce((n, c) => n + (c ?? 0), 0);
  return d.following.tasks > 0 || talks > 0;
}

export function clock(t: number, lang: Lang, now = Date.now()): string {
  const d = new Date(t);
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  if (new Date(now).toDateString() === d.toDateString()) return time;
  return `${d.toLocaleDateString(lang === "nl" ? "nl-NL" : "en-GB", { weekday: "short" })} ${time}`;
}

export function standing(d: DefaultAssistant, lang: Lang, named: boolean): { text: string; wrong: boolean } | undefined {
  if (!d.harness) return undefined;
  const w = ASSISTANT_WORDS[lang];
  const until = d.until !== null ? clock(d.until, lang) : null;
  const who = named ? HARNESS_NAMES[d.harness] : null;
  if (d.canRun !== false) return needsModel(d, d.harness) ? { text: w.noModelYet(who), wrong: true } : undefined;
  if (d.cannotRun === "switch" && d.other && d.other.harness === d.switchTo)
    return { text: `${w.cannot(who, d.why, until)} ${w.answers(HARNESS_NAMES[d.other.harness])}`, wrong: false };
  const text = [w.cannot(who, d.why, until), d.held > 0 ? w.held(d.held) : ""].filter(Boolean).join(" ");
  return { text, wrong: true };
}


export function runNotes(run: Pick<Run, "harness" | "switchedFrom" | "effort" | "effortSent">, lang: Lang): string[] {
  const w = ASSISTANT_WORDS[lang];
  const notes: string[] = [];
  if (run.switchedFrom && run.harness) {
    const reason = w.reasons[run.switchedFrom.reason] ?? codeWords({ code: run.switchedFrom.reason } as Coded, lang);
    notes.push(w.switched(HARNESS_NAMES[run.harness], HARNESS_NAMES[run.switchedFrom.harness], reason));
  }
  if (run.effort && run.effortSent && run.effortSent !== run.effort) notes.push(w.effortSent(run.effortSent, run.effort));
  return notes;
}
