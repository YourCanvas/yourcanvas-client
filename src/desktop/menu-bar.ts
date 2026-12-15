import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homePaths, prepareHome } from "../program/home.ts";

const TILES = [[1, 1, 11.5, 15], [15.5, 1, 11.5, 9], [1, 19, 11.5, 8], [15.5, 13, 11.5, 14]] as const;
const RADIUS = 3;
const SAMPLES = 4;
const INK = [0x1c, 0x1b, 0x18], CARD = [0xff, 0xfe, 0xfa], SUN = [0xf2, 0xb3, 0x00];
const BACK = 41.2, BACK_RADIUS = 9.2, INSET = 6.6;

const inRounded = (x: number, y: number, left: number, top: number, width: number, height: number, radius: number) => {
  const dx = x - Math.min(Math.max(x, left + radius), left + width - radius);
  const dy = y - Math.min(Math.max(y, top + radius), top + height - radius);
  return dx * dx + dy * dy <= radius * radius;
};
const tileAt = (x: number, y: number) => TILES.findIndex(([left, top, width, height]) => inRounded(x, y, left, top, width, height, RADIUS));

const LOOKS = {
  template: (x: number, y: number) => (tileAt(x * 28, y * 28) >= 0 ? [0, 0, 0] : undefined),
  coloured: (x: number, y: number) => {
    if (!inRounded(x * BACK, y * BACK, 0, 0, BACK, BACK, BACK_RADIUS)) return undefined;
    const tile = tileAt(x * BACK - INSET, y * BACK - INSET);
    return tile === 1 ? SUN : tile >= 0 ? CARD : INK;
  },
};

// Four bytes a pixel as Electron's bitmaps have them: blue, green, red, alpha, the colour times its alpha.
export function markPixels(size: number, look: keyof typeof LOOKS = "template"): Buffer {
  const pixels = Buffer.alloc(size * size * 4);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let [blue, green, red, alpha] = [0, 0, 0, 0];
      for (let sy = 0; sy < SAMPLES; sy++) {
        for (let sx = 0; sx < SAMPLES; sx++) {
          const colour = LOOKS[look]((px + (sx + 0.5) / SAMPLES) / size, (py + (sy + 0.5) / SAMPLES) / size);
          if (!colour) continue;
          [red, green, blue, alpha] = [red + colour[0]!, green + colour[1]!, blue + colour[2]!, alpha + 255];
        }
      }
      const at = (py * size + px) * 4;
      [blue, green, red, alpha].forEach((v, i) => (pixels[at + i] = Math.round(v / (SAMPLES * SAMPLES))));
    }
  }
  return pixels;
}

interface Kept { keepInDock?: boolean; startAtLoginSet?: boolean }
const read = (home: string): Kept => {
  const file = homePaths(home).menuBar;
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
};
const keep = (home: string, change: Kept) => {
  prepareHome(home);
  writeFileSync(homePaths(home).menuBar, `${JSON.stringify({ ...read(home), ...change })}\n`, { mode: 0o600 });
};

export const keepInDock = (home: string): boolean => read(home).keepInDock === true;
export const setKeepInDock = (home: string, on: boolean): void => keep(home, { keepInDock: on });

export interface LoginItem {
  on(): boolean;
  set(on: boolean): void;
  openedAtLogin(): boolean;
}

export function startAtLoginAtStart(home: string, login: LoginItem): boolean {
  if (read(home).startAtLoginSet !== true) {
    login.set(true);
    keep(home, { startAtLoginSet: true });
  }
  return login.openedAtLogin();
}
