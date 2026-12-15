import { useEffect, useState } from "react";
import type { Form, Place } from "@yourcanvas/protocol/contracts/assistant-engine";
import { BOUNDS, formOf, GRID } from "../../lib/canvases.ts";

const ROWS_ABOVE_DOCK = 6;

export function useForm(): Form {
  const [form, setForm] = useState(() => formOf(innerWidth));
  useEffect(() => {
    const on = () => setForm(formOf(innerWidth));
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return form;
}

export const area = (_form: Form, p: Place) => `${p.y + 1} / ${p.x + 1} / span ${p.h} / span ${p.w}`;

export interface Measure {
  cols: number;
  cw: number;
  ch: number;
  gap: number;
  room: number;
  reserve: number;
  dockTop: number;
  dockLeft: number;
}

export function measure(form: Form, stage: HTMLElement, grid: HTMLElement): Measure {
  const cols = GRID.columns[form];
  const gs = getComputedStyle(grid), ss = getComputedStyle(stage);
  const gap = parseFloat(gs.columnGap) || 16;
  const cw = (grid.clientWidth - (cols - 1) * gap) / cols;
  const edge = parseFloat(ss.paddingBottom);
  const room = stage.clientHeight - parseFloat(ss.paddingTop) - edge;
  const reserve = parseFloat(ss.scrollPaddingBottom) || 0;
  const dockLeft = grid.clientWidth - (parseFloat(ss.getPropertyValue("--dock-w")) || 0);
  let ch = cw;
  if (form !== "narrow") ch = Math.min(cw, (room - reserve - (ROWS_ABOVE_DOCK - 1) * gap) / ROWS_ABOVE_DOCK);
  ch = Math.max(30, ch);
  return { cols, cw, ch, gap, room, reserve, dockTop: room + edge - reserve, dockLeft };
}

export const underDock = (form: Form, m: Measure, p: Place) =>
  cellTop(form, m, p.y + p.h) - m.gap > m.dockTop + 0.5 && cellLeft(m, p.x + p.w) - m.gap > m.dockLeft + 0.5;

export const rowsIn = (m: Measure) => Math.max(1, Math.floor((m.room + m.gap) / (m.ch + m.gap)));

export const cellTop = (_form: Form, m: Measure, y: number) => y * (m.ch + m.gap);

export const cellLeft = (m: Measure, x: number) => x * (m.cw + m.gap);

export function nearestRow(form: Form, m: Measure, top: number): number {
  let best = 0;
  for (let y = 1; y < GRID.rows; y++) {
    if (Math.abs(cellTop(form, m, y) - top) < Math.abs(cellTop(form, m, best) - top)) best = y;
    else if (cellTop(form, m, y) > top) break;
  }
  return best;
}

export function rowsTo(form: Form, m: Measure, y: number, bottom: number): number {
  const { least, high } = BOUNDS(form);
  let h: number = least;
  for (let k = h + 1; k <= high; k++) {
    if (Math.abs(cellTop(form, m, y + k) - m.gap - bottom) < Math.abs(cellTop(form, m, y + h) - m.gap - bottom)) h = k;
    else if (cellTop(form, m, y + k) > bottom) break;
  }
  return h;
}
