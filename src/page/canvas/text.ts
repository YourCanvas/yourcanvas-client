import type { Binding, Block, Local } from "@yourcanvas/protocol/widget/blocks";
import type { Part, Resolved } from "@yourcanvas/protocol/widget/resolve";
import type { DrawnTile } from "../../lib/canvases.ts";
import { blocksOf, fieldOf } from "../../lib/views.ts";
import type { Lang } from "../intro/language.ts";
import { formatValue, localeOf } from "./format.ts";
import type { CanvasWords } from "./words.ts";

export type { Binding, Local, Part };

export interface TextContext {
  lang: Lang;
  now: number;
  name: string | null | undefined;
  canvas: string;
  widgets: string;
  widget: (placement: number) => { tile: Pick<DrawnTile, "view" | "at">; name: string } | undefined;
  at: number | null;
}

export interface Piece {
  text: string;
  value?: true;
  gone?: true;
}

export function partOfDay(at: Date): "morning" | "afternoon" | "evening" {
  const h = at.getHours();
  return h >= 5 && h < 12 ? "morning" : h >= 12 && h < 18 ? "afternoon" : "evening";
}

const GREETINGS: Record<Lang, Record<ReturnType<typeof partOfDay>, string>> = {
  en: { morning: "good morning", afternoon: "good afternoon", evening: "good evening" },
  nl: { morning: "goedemorgen", afternoon: "goedemiddag", evening: "goedenavond" },
};

export function isoWeek(at: Date): number {
  const d = new Date(Date.UTC(at.getFullYear(), at.getMonth(), at.getDate()));
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - day);
  const first = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - first.getTime()) / 86_400_000 + 1) / 7);
}

const deviceHourCycle = () => new Intl.DateTimeFormat(undefined, { hour: "numeric" }).resolvedOptions().hourCycle;

export function localValue(local: Local, c: Pick<TextContext, "lang" | "now" | "name" | "canvas" | "widgets">, hourCycle = deviceHourCycle()): string | undefined {
  const at = new Date(c.now);
  const locale = localeOf(c.lang);
  switch (local) {
    case "greeting": return GREETINGS[c.lang][partOfDay(at)];
    case "day": return new Intl.DateTimeFormat(locale, { weekday: "long" }).format(at);
    case "date": return new Intl.DateTimeFormat(c.lang === "en" ? "en-US" : locale, { day: "numeric", month: "long" }).format(at);
    case "time": {
      const twelve = hourCycle === "h12" || hourCycle === "h11";
      return new Intl.DateTimeFormat(locale, { hour: twelve ? "numeric" : "2-digit", minute: "2-digit", ...(hourCycle ? { hourCycle } : {}) }).format(at);
    }
    case "week": return `week ${isoWeek(at)}`;
    case "name": return c.name === undefined ? undefined : (c.name ?? "").trim();
    case "canvas": return c.canvas;
    case "widgets": return c.widgets;
  }
}

const SEPARATORS = [", ", " · "];

export function writeLine(parts: Part[], c: TextContext, depth = 0): Piece[] {
  const pieces: Piece[] = [];
  for (const part of parts) {
    if ("text" in part) {
      if (part.text !== "") {
        pieces.push({ text: part.text });
        continue;
      }
    }
    let said: string | undefined;
    let gone = false;
    if ("text" in part) said = "";
    else if ("local" in part) said = localValue(part.local, c);
    else if ("widget" in part) {
      const from = depth === 0 ? c.widget(part.widget.placement) : undefined;
      const field = from && fieldOf(from.tile.view, part.widget.field);
      if (!from) (said = "–"), (gone = true);
      else said = field ? lineText(writeLine(field, { ...c, at: from.tile.at }, depth + 1)) : from.tile.at === null ? undefined : "";
    } else said = part.value === null && c.at === null ? undefined : part.value?.value === "" ? "" : formatValue(part.value, c.lang, c.now);
    if (said === undefined || said === "") {
      const before = pieces.at(-1);
      const sep = before && !before.value ? SEPARATORS.find((s) => before.text.endsWith(s)) : undefined;
      if (before && sep) before.text = before.text.slice(0, -sep.length);
      continue;
    }
    pieces.push({ text: said, value: true, ...(gone ? { gone: true } : {}) });
  }
  for (const [i, p] of pieces.entries()) {
    const next = pieces[i + 1];
    if (p.value && next && !next.value && /[.!?]$/.test(p.text) && next.text.startsWith(".")) next.text = next.text.slice(1);
  }
  const first = pieces.find((p) => p.text.trim() !== "");
  if (first?.value) first.text = first.text.charAt(0).toLocaleUpperCase(localeOf(c.lang)) + first.text.slice(1);
  return pieces.filter((p) => p.text !== "");
}

export const lineText = (pieces: Piece[]) => pieces.map((p) => p.text).join("");

const partsIn = (view: Resolved): Part[] => [...blocksOf(view)].flatMap(({ block }) => ("parts" in block && Array.isArray(block.parts) ? (block.parts as Part[]) : []));

export const takesGone = (tile: Pick<DrawnTile, "view">, c: Pick<TextContext, "widget">) =>
  partsIn(tile.view).some((part) => "widget" in part && !c.widget(part.widget.placement));

export function localized(view: Resolved, c: TextContext): Resolved {
  const writes = (parts: Part[]) => parts.some((p) => "local" in p || "widget" in p);
  const walk = (b: Resolved): Resolved => {
    let out = b;
    if ("parts" in b && Array.isArray(b.parts) && writes(b.parts as Part[])) out = { ...b, parts: [{ text: lineText(writeLine(b.parts as Part[], c)) }] } as Resolved;
    if ("children" in out && Array.isArray(out.children)) out = { ...out, children: (out.children as Resolved[]).map(walk) } as Resolved;
    if ((out.type === "repeat" || out.type === "timeline") && Array.isArray(out.items)) out = { ...out, items: out.items.map((i) => ({ ...i, block: walk(i.block) })) } as Resolved;
    return out;
  };
  return walk(view);
}

export function writtenLines(view: Resolved, c: TextContext): string[] {
  const out: string[] = [];
  const walk = (b: Resolved) => {
    if ("parts" in b && Array.isArray(b.parts) && (b.parts as Part[]).some((p) => "local" in p || "widget" in p)) out.push(lineText(writeLine(b.parts as Part[], c)));
    if ("children" in b && Array.isArray(b.children)) (b.children as Resolved[]).forEach(walk);
    if ((b.type === "repeat" || b.type === "timeline") && Array.isArray(b.items)) b.items.forEach((i) => walk(i.block));
  };
  walk(view);
  return out;
}

export function twoLines(view: Resolved): Resolved {
  const walk = (b: Resolved): Resolved => {
    if (b.type === "text") return b.lines ? b : { ...b, lines: 2 };
    return "children" in b && Array.isArray(b.children) ? ({ ...b, children: (b.children as Resolved[]).map(walk) } as Resolved) : b;
  };
  return walk(view);
}

export const counted = <P extends { tile: Pick<DrawnTile, "kind"> }>(placements: P[]) => placements.filter((p) => p.tile.kind !== "text");

export const toNextMinute = (now: number) => 60_000 - (now % 60_000);


export interface Other {
  id: number;
  tile: DrawnTile;
  name: string;
}

const lastOf = (path: string) => path.split(".").at(-1)!.replace(/[_-]+/g, " ");

const pathOf = (ref: Record<string, unknown>) => String(ref.path ?? ref.$result ?? ref.$item ?? ref.$open ?? "");

export function chipLabel(part: Binding, w: CanvasWords, others: Other[]): string {
  if (typeof part === "string") return part;
  if (typeof part === "number") return String(part);
  if ("local" in part) return w.text.locals[part.local];
  if ("widget" in part) {
    const from = others.find((o) => o.id === part.widget.placement);
    const field = fieldWords(part.widget.field, w);
    return from ? `${from.name} · ${field}` : `${w.text.goneChip} · ${field}`;
  }
  if ("cases" in part) return w.text.depends(lastOf(pathOf(part.cases.on as Record<string, unknown>)));
  if ("count" in part) return w.text.count(lastOf(pathOf(part.count as Record<string, unknown>)));
  return lastOf(pathOf(part as Record<string, unknown>));
}

export function fieldWords(field: string, w: CanvasWords): string {
  const row = /^(\d)\.(.+)$/.exec(field);
  const word = (f: string) => w.text.fields[f as keyof CanvasWords["text"]["fields"]] ?? lastOf(f);
  return row ? w.text.firstRow(word(row[2]!)) : word(field);
}

export const ownWords = (parts: Binding[]) => parts.reduce<number>((n, p) => n + (typeof p === "string" ? p.length : 0), 0);



export const GREETING_VIEW: Block = { type: "col", gap: "xs", children: [
  { type: "text", role: "display", key: "big", parts: [{ local: "greeting" }, ", ", { local: "name" }, "."] },
  { type: "text", role: "body", key: "small", parts: [{ local: "date" }, " · ", { local: "widgets" }] },
] };

export const greetingLine = (lang: Lang, name: string | null | undefined, now = Date.now()): string =>
  lineText(writeLine([{ local: "greeting" }, { text: ", " }, { local: "name" }, { text: "." }], { lang, now, name: name ?? null, canvas: "", widgets: "", widget: () => undefined, at: null }));
