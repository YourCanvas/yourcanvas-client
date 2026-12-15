import type { Resolved } from "@yourcanvas/protocol/widget/resolve";
import { partsText } from "@yourcanvas/protocol/view";
import { partsOff } from "@yourcanvas/protocol/widget/blocks";
import { resolveTile, type Drawing, type Result, type Tile } from "@yourcanvas/protocol/widget/tiles";

export function slotsIn(...trees: unknown[]): string[] {
  const out: string[] = [];
  const walk = (x: unknown) => {
    if (!x || typeof x !== "object") return;
    if (Array.isArray(x)) return x.forEach(walk);
    const n = x as Record<string, any>;
    if (typeof n.slot === "string" && !out.includes(n.slot)) out.push(n.slot);
    for (const [k, v] of Object.entries(n)) if (k !== "slot" && typeof v === "object") walk(v);
  };
  trees.forEach(walk);
  return out;
}

const saysSomething = (parts: any[] = []) => parts.some((p) => p.local || p.widget) || partsText(parts).trim() !== "";
function drawsSomething(n: any): boolean {
  switch (n?.type) {
    case "col": case "row": case "grid": return (n.children ?? []).some(drawsSomething);
    case "text": case "badge": return saysSomething(n.parts);
    case "repeat": return n.items.some((i: any) => drawsSomething(i.block)) || (!n.items.length && !!n.empty);
    case "timeline": return n.items.length > 0 || !!n.empty;
    case "table": return n.rows.length > 0 || !!n.empty;
    case "thread": return n.messages.length > 0 || !!n.empty;
    default: return true;
  }
}

export const drawnWith = (tile: Tile, off: readonly string[], result: Result | undefined, drawing: Drawing): { view: Resolved; hasDetail: boolean } =>
  resolveTile({ ...tile, hidden: [...off] }, result, drawing);

export const showsWith = (tile: Tile, off: readonly string[], result: Result | undefined, drawing: Drawing): boolean =>
  !partsOff(tile.view, off).has(tile.view) && drawsSomething(drawnWith(tile, off, result, drawing).view);

export const mayTurnOff = (tile: Tile, off: readonly string[], s: string, result: Result | undefined, drawing: Drawing): boolean =>
  showsWith(tile, [...off, s], result, drawing);
