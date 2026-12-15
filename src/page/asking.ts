import { useSyncExternalStore } from "react";
import type { DrawnTile } from "../lib/canvases.ts";
import type { Around } from "./canvas/CanvasView.tsx";

export const MOST_ASKED = 5;

export interface Asked {
  tile: number;
  placement: number;
  name: string;
  canvas: string;
  sources: string[];
  drawn: DrawnTile;
  line: string;
  look: string;
  size: { width: number; height: number };
  sizeNow(): { width: number; height: number };
  around: Around;
  write(): string[];
}

export type Target = "new" | number;

interface State {
  target: Target;
  items: Asked[];
  gone?: string;
  focus: boolean;
}

let state: State = { target: "new", items: [], focus: false };
let onCanvas: ((tile: number) => Promise<Asked | undefined>) | undefined;
let keeper: HTMLInputElement | undefined;
const listeners = new Set<() => void>();
const set = (next: State) => {
  state = next;
  for (const l of listeners) l();
};

export const asking = {
  get: () => state,
  add(item: Asked, target: Target) {
    const here = state.target === target ? state.items.filter((i) => i.tile !== item.tile) : [];
    const items = here.length >= MOST_ASKED ? here : [...here, item];
    set({ target, items, focus: true });
  },
  remove(tile: number) {
    set({ ...state, items: state.items.filter((i) => i.tile !== tile), gone: undefined });
  },
  carry(from: number) {
    if (state.target === from) set({ ...state, target: "new" });
  },
  move(to: number) {
    if (state.target === "new") set({ ...state, target: to });
  },
  async restore(target: Target, tiles: number[], kept: Asked[] = []) {
    const back = (await Promise.all(tiles.map((tile) => kept.find((i) => i.tile === tile) ?? onCanvas?.(tile).catch(() => undefined))))
      .filter((i): i is Asked => !!i);
    if (!back.length) return;
    const here = state.target === target ? state.items.filter((i) => !tiles.includes(i.tile)) : [];
    set({ target, items: [...back, ...here].slice(0, MOST_ASKED), focus: false });
  },
  drawsChips(draw: (tile: number) => Promise<Asked | undefined>) {
    onCanvas = draw;
    return () => void (onCanvas === draw && (onCanvas = undefined));
  },
  sent(target: Target) {
    if (state.target === target) set({ ...state, items: [], gone: undefined });
  },
  keepOnly(standing: Set<number>) {
    const left = state.items.filter((i) => standing.has(i.tile));
    if (left.length === state.items.length) return;
    set({ ...state, items: left, gone: state.items.find((i) => !standing.has(i.tile))!.name });
  },
  focused() {
    keeper?.remove();
    keeper = undefined;
    if (state.focus) set({ ...state, focus: false });
  },
  /**
   * Within the person's tap a field out of sight takes the focus, so the keyboard comes up (a phone opens it only for a
   * focus a tap gave); the assistant's field takes it over once it is drawn (`focused`).
   */
  holdKeyboard() {
    if (!matchMedia("(pointer: coarse)").matches) return;
    keeper?.remove();
    const mine = Object.assign(document.createElement("input"), { type: "text", tabIndex: -1 });
    mine.setAttribute("aria-hidden", "true");
    mine.setAttribute("data-keeps-keyboard", "");
    mine.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px;border:0;padding:0";
    document.body.append(mine);
    mine.focus({ preventScroll: true });
    keeper = mine;
    setTimeout(() => {
      mine.remove();
      if (keeper === mine) keeper = undefined;
    }, 3000);
  },
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
};

export const useAsking = (): State => useSyncExternalStore(asking.subscribe, asking.get);

export const waitsIn = (s: Pick<State, "target">, here: number | undefined) => s.target === (here ?? "new");
