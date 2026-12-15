import type { BrowserWindowConstructorOptions, TitleBarOverlay } from "electron";

export const TITLE_BAR = 76;
const LIGHTS = 14;

export function titleBar(platform: NodeJS.Platform): BrowserWindowConstructorOptions {
  // On macOS the overlay draws nothing: it gives the page the band in env(titlebar-area-*), right of the lights.
  if (platform === "darwin") return { titleBarStyle: "hiddenInset", trafficLightPosition: { x: 20, y: (TITLE_BAR - LIGHTS) / 2 }, titleBarOverlay: true };
  return { titleBarStyle: "hidden", titleBarOverlay: overlay(undefined) };
}

export function overlay(colour: string | null | undefined): TitleBarOverlay {
  const rgb = /^#([0-9a-f]{6})$/i.exec(colour ?? "")?.[1];
  const light = rgb !== undefined && [0, 2, 4].reduce((sum, at, i) => sum + parseInt(rgb.slice(at, at + 2), 16) * [0.299, 0.587, 0.114][i]!, 0) > 160;
  return { color: "#00000000", symbolColor: light ? "#1c1b18" : "#ffffff", height: TITLE_BAR };
}
