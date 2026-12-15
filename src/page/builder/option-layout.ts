import { GRID, type Size } from "../../lib/canvases.ts";

export const GAP = 12;
const UNIT = 128;
export const PAD = 12;

export const unitsOf = (size: string): { w: number; h: number } => GRID.sizes[size as Size] ?? GRID.sizes.square;

export function boxOf(units: { w: number; h: number }, room: number): { width: number; height: number } {
  const unit = Math.max(48, Math.min(UNIT, (room - (units.w - 1) * GAP) / units.w));
  return { width: Math.round(units.w * unit + (units.w - 1) * GAP), height: Math.round(units.h * unit + (units.h - 1) * GAP) };
}

const COLUMN = 280;

export function layoutOf(sizes: string[], width: number, touch = false): { columns: number[][] } | { swipe: true } {
  const count = Math.max(1, Math.min(sizes.length, Math.floor((width + GAP) / (COLUMN + GAP))));
  if (count < 2 && touch) return { swipe: true };
  const room = (width - (count - 1) * GAP) / count - 2 * PAD;
  const columns: number[][] = Array.from({ length: count }, () => []);
  const heights = new Array<number>(count).fill(0);
  sizes.forEach((size, i) => {
    const at = heights.indexOf(Math.min(...heights));
    columns[at]!.push(i);
    heights[at]! += boxOf(unitsOf(size), room).height + 130;
  });
  return { columns };
}

