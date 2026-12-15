import { useEffect, useState } from "react";
import type { Kept } from "../intro/language.ts";

export type MenuPlace = "top" | "left";

const MENU = "yourcanvas-menu";
const TOUR = "yourcanvas-tour";
const WIDGET_MENU = "yourcanvas-widget-menu-told";
const CANVAS = "yourcanvas-canvas";
const AI_OUT = "yourcanvas-ai-out";
const LARGER = "yourcanvas-larger";
const LATER = "yourcanvas-update-later";
const UPDATED_TO = "yourcanvas-updated-to";

function keptMenu(kept: Kept): MenuPlace {
  try {
    return kept.getItem(MENU) === "left" ? "left" : "top";
  } catch {
    return "top";
  }
}

function keepMenu(kept: Kept, place: MenuPlace): void {
  try {
    kept.setItem(MENU, place);
  } catch {}
}

export function tourSeen(kept: Kept): boolean {
  try {
    return kept.getItem(TOUR) === "seen";
  } catch {
    return false;
  }
}

export function keepTourSeen(kept: Kept): void {
  try {
    kept.setItem(TOUR, "seen");
  } catch {}
}

export function widgetMenuTold(kept: Kept): boolean {
  try {
    return kept.getItem(WIDGET_MENU) === "seen";
  } catch {
    return true;
  }
}

export function keepWidgetMenuTold(kept: Kept): void {
  try {
    kept.setItem(WIDGET_MENU, "seen");
  } catch {}
}

export function keptCanvas(kept: Kept): number | undefined {
  try {
    const id = Number(kept.getItem(CANVAS));
    return Number.isInteger(id) && id > 0 ? id : undefined;
  } catch {
    return undefined;
  }
}

export function keepCanvas(kept: Kept, id: number): void {
  try {
    kept.setItem(CANVAS, String(id));
  } catch {}
}

export function useMenuPlace(): [MenuPlace, (place: MenuPlace) => void] {
  const [place, setPlace] = useState<MenuPlace>(() => keptMenu(localStorage));
  useEffect(() => {
    const on = (e: StorageEvent) => e.key === MENU && setPlace(keptMenu(localStorage));
    window.addEventListener("storage", on);
    return () => window.removeEventListener("storage", on);
  }, []);
  return [place, (next) => {
    keepMenu(localStorage, next);
    setPlace(next);
  }];
}

function keptLarger(kept: Kept): boolean {
  try {
    return kept.getItem(LARGER) === "yes";
  } catch {
    return false;
  }
}

export function useLarger(): [boolean, (larger: boolean) => void] {
  const [larger, setLarger] = useState(() => keptLarger(localStorage));
  return [larger, (next) => {
    try {
      localStorage.setItem(LARGER, next ? "yes" : "no");
    } catch {}
    setLarger(next);
  }];
}

export function keptAiOut(kept: Kept): Record<string, number | null> {
  try {
    const seen = JSON.parse(kept.getItem(AI_OUT) ?? "{}");
    return seen && typeof seen === "object" && !Array.isArray(seen) ? seen : {};
  } catch {
    return {};
  }
}

export function keepAiOut(kept: Kept, seen: Record<string, number | null>): void {
  try {
    kept.setItem(AI_OUT, JSON.stringify(seen));
  } catch {}
}

export function keptLater(kept: Kept): string | undefined {
  try {
    return kept.getItem(LATER) ?? undefined;
  } catch {
    return undefined;
  }
}

export function keepLater(kept: Kept, answered: string): void {
  try {
    kept.setItem(LATER, answered);
  } catch {}
}

export function keptUpdatedTo(kept: Kept): string | undefined {
  try {
    return kept.getItem(UPDATED_TO) || undefined;
  } catch {
    return undefined;
  }
}

export function keepUpdatedTo(kept: Kept, version: string | undefined): void {
  try {
    kept.setItem(UPDATED_TO, version ?? "");
  } catch {}
}
