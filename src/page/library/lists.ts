import type { Canvas } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { LibraryTile } from "../../lib/canvases.ts";

export const LISTS = ["oncanvas", "saved", "made", "liked", "recent"] as const;
export type ListName = (typeof LISTS)[number];

interface Lists {
  canvases: { canvas: Canvas; tiles: LibraryTile[] }[];
  oncanvas: LibraryTile[];
  saved: LibraryTile[];
  made: LibraryTile[];
  recent: LibraryTile[];
}

const newest = (at: (t: LibraryTile) => number | null) => (a: LibraryTile, b: LibraryTile) => (at(b) ?? -Infinity) - (at(a) ?? -Infinity);

export function listsOf(tiles: LibraryTile[], canvases: Canvas[]): Lists {
  const off = tiles.filter((t) => t.canvases.length === 0);
  return {
    canvases: [...canvases].sort((a, b) => a.position - b.position).map((canvas) => ({ canvas, tiles: tiles.filter((t) => t.canvases.includes(canvas.id)) })),
    oncanvas: tiles.filter((t) => t.canvases.length > 0),
    saved: off.filter((t) => t.leftAt === null).sort(newest((t) => t.madeAt)),
    made: tiles.filter((t) => t.origin?.from === "assistant").sort(newest((t) => t.madeAt)),
    recent: off.filter((t) => t.leftAt !== null).sort(newest((t) => t.leftAt)),
  };
}

export function foundIn(tiles: LibraryTile[], query: string, name: (t: LibraryTile) => string): LibraryTile[] {
  const q = query.trim().toLowerCase();
  return q ? tiles.filter((t) => name(t).toLowerCase().includes(q)) : tiles;
}

export const isLastOfTask = (tiles: LibraryTile[], tile: LibraryTile) =>
  tile.task !== null && !tiles.some((t) => t.id !== tile.id && t.task?.name === tile.task!.name);
