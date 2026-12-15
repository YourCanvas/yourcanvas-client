import { useEffect, useState } from "react";
import type { Kept } from "../intro/language.ts";
import type { PhotoId } from "../intro/wall.tsx";

export type Surface = "dark" | "paper" | "glass" | "tinted";
export const SURFACES: readonly Surface[] = ["dark", "paper", "glass", "tinted"];

export interface Look {
  surface: Surface | "computer";
  tint: string;
}

export const DEFAULT_LOOK: Look = {
  surface: globalThis.document?.documentElement.dataset.defaultSurface === "tinted" ? "tinted" : "computer",
  tint: "wall",
};

const KEY = "yourcanvas-look";
const HEX = /^#[0-9a-f]{6}$/i;

export function keptLook(kept: Kept): Look {
  try {
    const got = JSON.parse(kept.getItem(KEY) ?? "null") as Partial<Look> | null;
    const surface = got?.surface === "computer" || SURFACES.includes(got?.surface as Surface) ? got!.surface! : DEFAULT_LOOK.surface;
    const tint = typeof got?.tint === "string" && (got.tint === "wall" || HEX.test(got.tint)) ? got.tint.toLowerCase() : DEFAULT_LOOK.tint;
    return { surface, tint };
  } catch {
    return DEFAULT_LOOK;
  }
}

export function keepLook(kept: Kept, look: Look): void {
  try {
    kept.setItem(KEY, JSON.stringify(look));
  } catch {}
}

export const surfaceOf = (look: Look, computerDark: boolean): Surface =>
  look.surface === "computer" ? (computerDark ? "dark" : "paper") : look.surface;

export const solidOf = (surface: Surface): Exclude<Surface, "glass"> => (surface === "glass" ? "paper" : surface);

export const TINT_COLOURS = {
  pine: ["#24423a", "#16282a"],
  ink: ["#243654", "#161f33"],
  clay: ["#51342a", "#2c1f1e"],
  plum: ["#422a50", "#231a30"],
  wine: ["#4d2430", "#2a171d"],
} as const satisfies Record<string, readonly [string, string]>;
export type TintColour = keyof typeof TINT_COLOURS;

const PHOTO_TINTS: Record<PhotoId, readonly [string, string]> = {
  "lake-mcdonald": ["#3a2c38", "#221d2b"],
  "sea-of-cloud": ["#3b3229", "#221d19"],
  "city-blue-hour": ["#22324a", "#141c2b"],
  "misty-forest": ["#2d3430", "#1a1f1c"],
  "valley-cloud": ["#2b303b", "#191c24"],
  denali: ["#2a3038", "#181b20"],
};

interface Tones {
  top: string;
  bottom: string;
  raised: string;
}

export function deepTones(colour: string): Tones {
  const [h, s] = hsl(colour);
  const sat = Math.min(s, 0.45);
  return { top: dark(h, sat, 0.2), bottom: dark(h, sat, 0.13), raised: dark(h, sat, 0.25) };
}

function dark(h: number, s: number, l: number): string {
  while (l > 0.04 && mutedContrast(hex(h, s, l)) < 5) l -= 0.01;
  return hex(h, s, l);
}

function mutedContrast(colour: string): number {
  const rgb = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
  const lum = (c: number[]) => c.map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
  return (lum(rgb.map((c) => 0.7 * 255 + 0.3 * c)) + 0.05) / (lum(rgb) + 0.05);
}

export function tonesOf(tint: string, wall: { photo: string } | { colour: string } | { own: number } | undefined): Tones {
  const given = Object.values(TINT_COLOURS).find(([top]) => top === tint);
  if (given) return { top: given[0], bottom: given[1], raised: lighter(given[0]) };
  if (HEX.test(tint)) return deepTones(tint);
  if (wall && "colour" in wall && HEX.test(wall.colour)) return deepTones(wall.colour);
  const photo = PHOTO_TINTS[(wall && "photo" in wall ? wall.photo : "lake-mcdonald") as PhotoId] ?? PHOTO_TINTS["lake-mcdonald"];
  return { top: photo[0], bottom: photo[1], raised: lighter(photo[0]) };
}

function lighter(colour: string): string {
  const [h, s, l] = hsl(colour);
  return dark(h, s, Math.min(1, l + 0.05));
}

function hsl(colour: string): [number, number, number] {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16) / 255) as [number, number, number];
  const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

function hex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
  const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
  return `#${[r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, "0")).join("")}`;
}

const CHANGED = "yourcanvas-look";

export function useLook(): [Look, (look: Look) => void] {
  const [look, setLook] = useState<Look>(() => keptLook(localStorage));
  useEffect(() => {
    const on = (e: Event) => (!(e instanceof StorageEvent) || e.key === KEY) && setLook(keptLook(localStorage));
    window.addEventListener(CHANGED, on);
    window.addEventListener("storage", on);
    return () => {
      window.removeEventListener(CHANGED, on);
      window.removeEventListener("storage", on);
    };
  }, []);
  return [look, (next) => {
    keepLook(localStorage, next);
    setLook(next);
    window.dispatchEvent(new Event(CHANGED));
  }];
}

export function useSurface(): Surface {
  const [look] = useLook();
  return surfaceOf(look, useComputerDark());
}

function useComputerDark(): boolean {
  const query = () => matchMedia("(prefers-color-scheme: dark)");
  const [dark, setDark] = useState(() => query().matches);
  useEffect(() => {
    const q = query();
    const on = () => setDark(q.matches);
    q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  return dark;
}

// Light icons over the wall and the dark looks ("DARK" in Capacitor's SystemBars), dark icons over Paper ("LIGHT").
const barsOver: { layer: number; paper: boolean }[] = [];
function setBars(): void {
  const top = barsOver.reduce<(typeof barsOver)[number] | undefined>((a, b) => (a && a.layer > b.layer ? a : b), undefined);
  type Bars = { setStyle(o: { style: "LIGHT" | "DARK" }): Promise<void> };
  const bars = (globalThis as { Capacitor?: { Plugins?: { SystemBars?: Bars } } }).Capacitor?.Plugins?.SystemBars;
  bars?.setStyle({ style: top?.paper ? "LIGHT" : "DARK" }).catch(() => {});
  let theme = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  if (!theme) document.head.append((theme = Object.assign(document.createElement("meta"), { name: "theme-color" })));
  theme.content = top?.paper ? "#fbfaf6" : "#2b2631";
}
export function usePhoneBars(layer: number, paper: boolean): void {
  useEffect(() => {
    const at = { layer, paper };
    barsOver.push(at);
    setBars();
    return () => {
      barsOver.splice(barsOver.indexOf(at), 1);
      setBars();
    };
  }, [layer, paper]);
}
