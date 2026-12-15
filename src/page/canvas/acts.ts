import type { Resolved } from "@yourcanvas/protocol/widget/resolve";
import { blocksOf } from "../../lib/views.ts";

type Kept = Pick<Storage, "getItem" | "setItem">;
const page = (): Kept => localStorage;


const CHECKS = "yourcanvas-checks";
const checkKey = (tile: number, words: string) => `${tile}:${words}`;
export function keptChecks(kept: Kept = page()): Record<string, boolean> {
  try {
    const got = JSON.parse(kept.getItem(CHECKS) ?? "{}") as unknown;
    return got && typeof got === "object" && !Array.isArray(got) ? (got as Record<string, boolean>) : {};
  } catch {
    return {};
  }
}
export function keepCheck(tile: number, words: string, done: boolean, kept: Kept = page()): void {
  const all = keptChecks(kept);
  delete all[checkKey(tile, words)];
  all[checkKey(tile, words)] = done;
  const keys = Object.keys(all);
  for (const k of keys.slice(0, Math.max(0, keys.length - 500))) delete all[k];
  try {
    kept.setItem(CHECKS, JSON.stringify(all));
  } catch {}
}
const checkWords = (b: Extract<Resolved, { type: "check" }>) => b.parts.map((p) => ("text" in p ? p.text : "value" in p ? String(p.value?.value ?? "") : "")).join("");

export function checkKeys(view: Resolved): string[] {
  const seen = new Map<string, number>();
  return [...blocksOf(view)].flatMap(({ block }) => {
    if (block.type !== "check") return [];
    const words = checkWords(block);
    const n = seen.get(words) ?? 0;
    seen.set(words, n + 1);
    return [n ? JSON.stringify([words, n]) : words];
  });
}

export function withChecks(view: Resolved, tile: number | undefined, kept = keptChecks()): Resolved {
  if (tile === undefined) return view;
  const keys = checkKeys(view);
  let at = 0;
  const walk = (b: Resolved): Resolved => {
    if (b.type === "check") {
      const here = kept[checkKey(tile, keys[at++]!)];
      return here === undefined ? b : { ...b, done: here };
    }
    let out: Resolved = b;
    if ("children" in out && Array.isArray(out.children)) out = { ...out, children: (out.children as Resolved[]).map(walk) } as unknown as Resolved;
    if ((out.type === "repeat" || out.type === "timeline") && Array.isArray(out.items)) out = { ...out, items: out.items.map((i) => ({ ...i, block: walk(i.block) })) } as unknown as Resolved;
    return out;
  };
  return walk(view);
}

export const picturesIn = (view: Resolved): string[] => [...new Set([...blocksOf(view)].flatMap(({ block: b }) =>
  ((b.type === "avatar" || b.type === "image") ? [b.picture]
    : b.type === "thread" ? b.messages.flatMap((m) => [m.picture, m.avatar, m.clip, ...(m.pictures ?? [])])
    : b.type === "pictures" ? b.pictures : [])
    .flatMap((p) => (p?.as === "picture" && typeof p.value === "string" ? [p.value] : []))))];

export const LONG_PRESS = 450;
export function opensOnTap(target: Element | null, heldFor: number): boolean {
  if (heldFor >= LONG_PRESS || !target) return false;
  return !target.closest("button, a, input, textarea, label, [data-input], [data-check], [data-ask], [data-tap=run], [data-tap=link], .tile-more, .tile-grip, .tile-x, .tile-trouble");
}

export const httpsHost = (href: string | undefined): string | undefined => {
  try {
    const u = new URL(href ?? "");
    return u.protocol === "https:" ? u.host : undefined;
  } catch {
    return undefined;
  }
};

export const itemAt = (target: EventTarget | null): string | undefined =>
  (target instanceof Element ? target.closest<HTMLElement>("[data-key]")?.dataset.key : undefined);

export function opensItems(view: unknown): boolean {
  if (Array.isArray(view)) return view.some(opensItems);
  if (!view || typeof view !== "object") return false;
  const v = view as Record<string, unknown>;
  for (const list of [v.items, v.rows]) if (Array.isArray(list) && list.some((i) => typeof (i as { key?: unknown })?.key === "string" && (i as { opens?: unknown }).opens !== false)) return true;
  return Object.values(v).some((x) => typeof x === "object" && opensItems(x));
}

export const OPENS = "[data-key][data-tap=open]";

export async function setAside(ask: (command: "tile.aside", input: { tile: number; item: string; typed?: Record<string, string> }) => Promise<{ action: string; status: string }>, ui: { approve(action: string): void; toast(text: string): void }, tile: number, item: string, words: (error: unknown) => string, typed?: Record<string, string>): Promise<boolean> {
  try {
    const asked = await ask("tile.aside", { tile, item, ...(typed ? { typed } : {}) });
    if (asked.status === "pending") ui.approve(asked.action);
    return true;
  } catch (error) {
    ui.toast(words(error));
    return false;
  }
}

export const openAddress = (tile: number, item?: string) => `#/open/${tile}${item ? `/${encodeURIComponent(item)}` : ""}`;

export const typedText = (text: string, oneLine: boolean) => (oneLine ? text.replace(/[\r\n]+/g, " ") : text.replace(/\r\n?/g, "\n")).trim();

export class Typed {
  private kept = new Map<string, Map<string, { base: string; text: string }>>();
  set(item: string, name: string, base: string, text: string) {
    const fields = this.kept.get(item) ?? new Map();
    fields.set(name, { base, text });
    this.kept.set(item, fields);
  }
  drop(item: string, name: string) {
    this.kept.get(item)?.delete(name);
  }
  of(item: string, view: Resolved): Record<string, string> {
    const fields = this.kept.get(item);
    const out: Record<string, string> = {};
    if (!fields) return out;
    for (const { block } of blocksOf(view)) {
      if (block.type !== "input") continue;
      const got = fields.get(block.name);
      if (got && got.base === block.text) out[block.name] = got.text;
      else fields.delete(block.name);
    }
    return out;
  }
}
