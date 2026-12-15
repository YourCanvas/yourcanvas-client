import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Canvas } from "@yourcanvas/protocol/contracts/assistant-engine";
import { canvasCommands, type CanvasCommands, type CanvasRead } from "../../lib/canvases.ts";
import type { Read } from "../../lib/reads.ts";
import type { Client } from "../../lib/client.ts";
import { setCity } from "../../lib/name.ts";
import { offerZone } from "../../lib/zone.ts";
import { unreachable } from "../../lib/errors.ts";
import { markFirstCanvasMade, unmadeFirstCanvas } from "../intro/first-canvas.ts";
import { addFirstWidgets, firstPicks } from "../intro/first-widgets.ts";
import { chosenLanguage } from "../intro/language.ts";
import { useLive } from "../live.tsx";
import { problemWords } from "../words.ts";
import { keepCanvas, keptCanvas } from "../shell/kept.ts";

const READ_MS = 15_000;

let making: Promise<void> | undefined;

function makeFirstCanvas(cv: CanvasCommands, client: Client, timeZone: string): Promise<void> | undefined {
  const first = unmadeFirstCanvas();
  if (!first) return undefined;
  return (making ??= (async () => {
    const wall = "own" in first.wall ? { upload: first.wall.own.slice(first.wall.own.indexOf(",") + 1) } : first.wall;
    const purpose = first.personal && first.business ? "both" : first.business ? "business" : "personal";
    const city = first.city?.trim();
    if (city) await setCity(client, city);
    const canvas = await cv.add({ name: first.name.trim().slice(0, 60) || "Morning", wall, text: "#ffffff", purpose, ...(first.empty ? { greeting: false } : {}) });
    markFirstCanvasMade();
    keepCanvas(localStorage, canvas.id);
    if (!first.empty) {
      const lang = chosenLanguage(localStorage, navigator.languages);
      const picks = firstPicks({ city: city ?? "", personal: first.personal === true, business: first.business === true }, lang);
      if (picks.length) {
        void offerZone(client.within(READ_MS)).catch(() => timeZone).then((zone) => addFirstWidgets(client, canvas, picks, city ?? "", lang, zone));
      }
    }
  })().finally(() => (making = undefined)));
}

export interface Canvases {
  cv: CanvasCommands;
  list?: Canvas[];
  shown?: Canvas;
  read?: CanvasRead;
  problem?: string;
  away: boolean;
  choose(id: number): void;
  again(): void;
}

export function useCanvases(): Canvases {
  const { client, follow, zone } = useLive();
  const cv = useMemo(() => canvasCommands(client), [client]);
  const quick = useMemo(() => canvasCommands(client.within(READ_MS)), [client]);
  const [list, setList] = useState<Canvas[]>();
  const [read, setRead] = useState<CanvasRead>();
  const [problem, setProblem] = useState<string>();
  const [away, setAway] = useState(false);
  const failed = (error: unknown) => (setProblem(problemWords(error)), setAway(unreachable(error)));
  const [chosen, setChosen] = useState(() => keptCanvas(localStorage));
  const [listAt, setListAt] = useState(0);
  const [readAt, setReadAt] = useState(0);

  useEffect(() => {
    let gone = false;
    quick.list().then(async (canvases) => {
      if (gone) return;
      const make = canvases.length === 0 ? makeFirstCanvas(cv, client, zone) : undefined;
      if (make) return void make.then(() => gone || setListAt((n) => n + 1), (error) => gone || failed(error));
      setList(canvases);
      setProblem(undefined);
      setAway(false);
    }, (error) => gone || failed(error));
    return () => void (gone = true);
  }, [cv, listAt]);

  const shown = list?.find((c) => c.id === chosen) ?? list?.[0];
  useEffect(() => {
    if (!shown) return;
    let gone = false;
    quick.get(shown.id).then((r) => gone || (setRead(r), setProblem(undefined), setAway(false)), (error) => gone || failed(error));
    return () => void (gone = true);
  }, [cv, shown?.id, readAt]);

  useEffect(() => follow(["canvases"], () => setListAt((n) => n + 1), true), [follow]);
  const touching: Read[] = shown ? [`canvas:${shown.id}`, "actions", ...new Set((read?.canvas.id === shown.id ? read.placements : []).flatMap((p) => (p.tile.task ? [`task:${p.tile.task}` as const] : [])))] : [];
  const following = touching.join("\n");
  const followed = useRef("");
  useEffect(() => {
    if (!touching.length) return undefined;
    const off = follow(touching, () => setReadAt((n) => n + 1), true);
    const before = new Set(followed.current.split("\n"));
    followed.current = following;
    if (before.has(touching[0]!) && touching.some((r) => !before.has(r))) setReadAt((n) => n + 1);
    return off;
  }, [follow, following]);

  const choose = useCallback((id: number) => {
    keepCanvas(localStorage, id);
    setChosen(id);
  }, []);
  const again = useCallback(() => (setListAt((n) => n + 1), setReadAt((n) => n + 1)), []);
  return { cv, list, shown, read: read && shown && read.canvas.id === shown.id ? read : undefined, problem, away, choose, again };
}
