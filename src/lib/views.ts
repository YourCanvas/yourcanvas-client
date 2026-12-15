import type { Binding, Block } from "@yourcanvas/protocol/widget/blocks";
import type { Part, Resolved, Value } from "@yourcanvas/protocol/widget/resolve";

export function* blocksOf(view: Resolved, inItem = false): Generator<{ block: Resolved; inItem: boolean }> {
  yield { block: view, inItem };
  if ("children" in view && Array.isArray(view.children)) for (const c of view.children as Resolved[]) yield* blocksOf(c, inItem);
  if ((view.type === "repeat" || view.type === "timeline") && Array.isArray(view.items)) for (const i of view.items) yield* blocksOf(i.block, true);
}

export const holdsThread = (view: Resolved): boolean => [...blocksOf(view)].some(({ block: b }) => b.type === "thread");

export function splitThreadHead(view: Resolved): { head: Extract<Resolved, { type: "text" }>; body: Resolved } | undefined {
  if (!holdsThread(view) || view.type !== "col" || view.children.length < 2) return undefined;
  const first = view.children[0];
  if (!first || first.type !== "text" || first.role !== "head") return undefined;
  return { head: first, body: { ...view, children: view.children.slice(1) } };
}

export const actsIn = (view: Resolved): boolean => [...blocksOf(view)].some(({ block: b }) => b.type === "button" || b.type === "ask" || b.tap === "run");

export function linesOf(view: Resolved): { big?: Extract<Resolved, { type: "text" }>; small?: Extract<Resolved, { type: "text" }> } {
  const texts = [...blocksOf(view)].map(({ block }) => block).filter((b): b is Extract<Resolved, { type: "text" }> => b.type === "text");
  const big = texts.find((t) => t.key === "big") ?? texts[0];
  const small = texts.find((t) => t.key === "small") ?? texts.find((t) => t !== big);
  return { big, small };
}

export function withoutWidgets(view: Block, to: (placement: number) => number | undefined): { view: Block; took: boolean } {
  let took = false;
  const walk = (b: Block): Block => {
    if (b.type === "text" && Array.isArray(b.parts)) {
      const parts = b.parts.flatMap((p): Binding[] => {
        if (typeof p !== "object" || !("widget" in p)) return [p];
        took = true;
        const placement = to(p.widget.placement);
        return placement === undefined ? [] : [{ widget: { ...p.widget, placement } }];
      });
      return { ...b, parts: parts.length ? parts : [{ local: "greeting" }] };
    }
    if ("children" in b && Array.isArray(b.children)) return { ...b, children: b.children.map(walk) } as Block;
    if (b.type === "repeat" || b.type === "timeline") return { ...b, item: walk(b.item) };
    return b;
  };
  return { view: walk(view), took };
}

const valueParts = (b: Resolved): Part[] | undefined =>
  "parts" in b && Array.isArray(b.parts) ? (b.parts as Part[]) : "value" in b && b.value !== undefined ? [{ value: (b.value as Value | null) ?? null }] : undefined;

export function fieldsOf(view: Resolved): Array<{ field: string; parts: Part[] }> {
  const out: Array<{ field: string; parts: Part[] }> = [];
  const seen = new Set<string>();
  const add = (field: string, b: Resolved) => {
    const parts = valueParts(b);
    if (!parts || seen.has(field)) return;
    seen.add(field);
    out.push({ field, parts });
  };
  for (const { block, inItem } of blocksOf(view)) if (!inItem && block.key) add(block.key, block);
  const list = [...blocksOf(view)].map(({ block }) => block).find((b): b is Extract<Resolved, { type: "repeat" | "timeline" }> => b.type === "repeat" || b.type === "timeline");
  const first = list?.items[0];
  if (first) for (const { block } of blocksOf(first.block, true)) if (block.key) add(`0.${block.key}`, block);
  return out;
}

export const showsData = (view: Resolved): boolean => [...blocksOf(view)].some(({ block: b }) => {
  if (b.type === "repeat" || b.type === "timeline" || b.type === "table" || b.type === "thread") return b.total > 0;
  if (b.type === "spark") return b.points.some((p) => p !== null);
  if (b.type === "bars") return b.bars.some((x) => x.value !== null);
  if ("parts" in b && Array.isArray(b.parts)) return (b.parts as Part[]).some((p) => "value" in p && p.value !== null);
  return "value" in b && b.value !== null && b.value !== undefined;
});

export const fieldOf = (view: Resolved, field: string): Part[] | undefined => fieldsOf(view).find((f) => f.field === field)?.parts;

type TextBlock = Extract<Block, { type: "text" }>;

export function givenLines(view: Block): { big?: TextBlock; small?: TextBlock } {
  const texts: TextBlock[] = [];
  const walk = (b: Block) => {
    if (b.type === "text") texts.push(b);
    if ("children" in b && Array.isArray(b.children)) b.children.forEach(walk);
  };
  walk(view);
  const big = texts.find((t) => t.key === "big") ?? texts[0];
  return { big, small: texts.find((t) => t.key === "small") ?? texts.find((t) => t !== big) };
}

export const partsOfText = (t: TextBlock | undefined): Binding[] => (t ? (t.parts ?? (t.value !== undefined ? [t.value] : [])) : []);

export function withLines(view: Block, big: Binding[], small: Binding[]): Block {
  const { big: was, small: under } = givenLines(view);
  const set = (t: TextBlock, parts: Binding[]): TextBlock => {
    const { value: _v, ...rest } = t;
    return { ...rest, parts };
  };
  const smallBlock: TextBlock = { type: "text", role: "body", key: "small", parts: small };
  const walk = (b: Block): Block | undefined => {
    if (b === was) return set(b as TextBlock, big);
    if (b === under) return small.length ? set(b as TextBlock, small) : undefined;
    if ("children" in b && Array.isArray(b.children)) {
      const children = b.children.map(walk).filter((c): c is Block => c !== undefined);
      if (b.type === "col" && !under && small.length && b.children.includes(was!)) children.splice(b.children.indexOf(was!) + 1, 0, smallBlock);
      return { ...b, children } as Block;
    }
    return b;
  };
  if (!was) return small.length ? { type: "col", gap: "xs", children: [{ type: "text", role: "display", key: "big", parts: big }, smallBlock] } : { type: "text", role: "display", key: "big", parts: big };
  if (view === was) return !under && small.length ? { type: "col", gap: "xs", children: [set(was, big), smallBlock] } : set(was, big);
  return walk(view) ?? view;
}

type Keyed = { key?: string; opens?: boolean };

function keyedList(view: Resolved): { items: Keyed[]; at: Record<string, unknown>; field: "items" | "rows" } | undefined {
  for (const { block } of blocksOf(view)) {
    const at = block as unknown as Record<string, unknown>;
    for (const field of ["items", "rows"] as const) {
      const items = at[field];
      if (Array.isArray(items) && items.length > 0 && items.every((i: Keyed) => typeof i?.key === "string")) return { items, at, field };
    }
  }
  return undefined;
}

export function keptRows(next: Resolved, kept: Resolved | undefined, refreshed: boolean): { view: Resolved; added: number } {
  const had = kept ? keyedList(kept) : undefined;
  if (!had || !keyedList(next)) return { view: next, added: 0 };
  const view = structuredClone(next);
  const now = keyedList(view)!;
  const hadKeys = new Set(had.items.map((i) => i.key));
  const added = now.items.filter((i) => !hadKeys.has(i.key)).length;
  if (refreshed && now.items.some((i) => i.opens !== false)) return { view: next, added };
  const nowKeys = new Set(now.items.map((i) => i.key));
  const items = refreshed
    ? [...now.items, ...had.items.filter((i) => !nowKeys.has(i.key))]
    : [...had.items, ...now.items.filter((i) => !hadKeys.has(i.key))];
  now.at[now.field] = items;
  if (typeof now.at.total === "number") now.at.total = Math.max(now.at.total, items.length);
  return { view, added };
}
