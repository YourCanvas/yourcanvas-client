import { type CSSProperties, type RefObject, useLayoutEffect, useRef, useState } from "react";
import type { Canvas } from "@yourcanvas/protocol/contracts/assistant-engine";
import { type CanvasRead, type DrawnTile, GRID } from "../../lib/canvases.ts";
import { boxOf, GAP, layoutOf, PAD, unitsOf } from "./option-layout.ts";
import type { Proposal } from "../../lib/types.ts";
import { showsData } from "../../lib/views.ts";
import { aroundOn, sourceLine, TileAlone } from "../canvas/CanvasView.tsx";
import { useForm } from "../canvas/grid.ts";
import { CANVAS_WORDS } from "../canvas/words.ts";
import type { ChatWords } from "../chat-words.ts";
import { Dialog } from "../components/Dialog.tsx";
import { useFlowConsent } from "../components/Steps.tsx";
import type { Line } from "../conversation.ts";
import type { Lang } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { useLive } from "../live.tsx";
import { UI_ICON } from "../shell/icons.ts";
import { message } from "../words.ts";
import { accept, acceptText, planOf } from "./build.ts";
import { added, flowsOf, type Placed, useTry, wallPiece } from "./try.tsx";
import { BUILD_WORDS } from "./words.ts";

export const left = () => !document.activeElement || document.activeElement === document.body;

export function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.clientWidth);
    const seen = new ResizeObserver(() => setWidth(el.clientWidth));
    seen.observe(el);
    return () => seen.disconnect();
  }, []);
  return [ref, width];
}

type OptionsNow = Extract<NonNullable<Extract<Line, { kind: "proposal" }>["now"]>, { waiting: true }>;

export function OptionsPart({ w, lang, now, full, canvases, ready, onSay }: {
  w: ChatWords; lang: Lang; now: OptionsNow; full?: Proposal;
  canvases: { list: Canvas[]; shown?: Canvas; onPlaced: (placed: Placed) => void; show: (canvas: number) => void };
  ready: boolean;
  onSay: (text: string) => void;
}) {
  const { client, accounts, packages, operations, refresh } = useLive();
  const { ask, consent } = useFlowConsent(lang);
  const on = now.canvases;
  const first = canvases.shown && on.includes(canvases.shown.id) ? canvases.shown.id : on[0];
  const [picked, setChosen] = useState<number[]>();
  const chosen = picked ?? (first === undefined ? [] : [first]);
  const [adding, setAdding] = useState<number>();
  const [problem, setProblem] = useState<string>();
  const { trying, tried, tryIt, options: tries, failed } = useTry(full, ask, lang);
  const options = now.options ?? [];
  const drawn = tries ?? (options.length && options.every((o) => o.tile.at != null && !o.tile.problem && !o.tile.running && o.tile.last?.outcome.kind === "done" && o.tile.last.run === o.tile.run) ? options.map((o) => o.tile) : null);
  useLayoutEffect(() => {
    if (full && !tried && !trying && !drawn && full.task?.kind === "fixed run" && !full.flows?.length) tryIt();
  }, [full?.id]);
  const [box, width] = useWidth<HTMLDivElement>();
  const firstAdd = useRef<HTMLButtonElement>(null);
  const bw = BUILD_WORDS[lang];
  const sizes = CANVAS_WORDS[lang].arranging.sizes as Record<string, string>;
  const busy = adding !== undefined || trying;
  const names = (ids: number[]) => ids.map((c) => canvases.list.find((x) => x.id === c)?.name ?? String(c));
  const plan = full?.task && planOf(full.task, { accounts, packages, operations }, lang);

  const add = (option: number) => {
    if (!full || !chosen.length) return;
    setAdding(option);
    setProblem(undefined);
    let made: Awaited<ReturnType<typeof accept>> | undefined;
    ask({
      flows: full.flows ?? [], read: () => flowsOf(client, full.id), accept: "accept",
      send: async (flows) => (made = await accept(client, full, { canvases: chosen, look: "standard", flows, option })),
      done: () => {
        if (!made) return;
        const here = made.placements.find((p) => p.canvas === canvases.shown?.id) ?? made.placements[0]!;
        added.set(full.id, { tile: made.tile, on: names(chosen), canvas: here.canvas });
        if (here.canvas !== canvases.shown?.id) canvases.show(here.canvas);
        canvases.onPlaced({ tile: made.tile, placement: here.id, task: made.name, canvas: names([here.canvas])[0]! });
      },
    }).catch((error) => setProblem(message(error))).finally(() => (setAdding(undefined), refresh()));
  };

  const layout = width ? layoutOf(options.map((o) => o.size), width, matchMedia("(pointer: coarse)").matches) : undefined;
  const room = !layout ? 0 : "swipe" in layout ? Math.min(340, width * 0.86) - 2 * PAD : (width - (layout.columns.length - 1) * GAP) / layout.columns.length - 2 * PAD;
  const card = (i: number) => {
    const o = options[i]!;
    const tile = drawn?.[i] ?? o.tile;
    const size = boxOf(unitsOf(o.size), room);
    return (
      <section key={i} className="opt" role="group" aria-label={`${w.option(i + 1)}: ${o.why}`}
        style={"swipe" in layout! ? { width: Math.max(size.width, 200) + 2 * PAD } : undefined}>
        <p className="opt-name"><b>{w.option(i + 1)}</b><span>{sizes[o.size] ?? o.size}</span></p>
        <figure className="opt-tile" style={{ ...wallPiece(canvases.shown), height: size.height + 2 * PAD } as CSSProperties} aria-label={w.example(tile.label ?? now.name)}>
          {drawn || showsData(tile.view)
            ? <TileAlone hidden={false} tile={tile} line={sourceLine(tile, packages, accounts)} lang={lang} width={size.width} height={size.height} text={canvases.shown?.text ?? "#ffffff"} />
            : <div className="opt-wait" style={size}>{trying ? bw.trying : w.beforeTryThem}</div>}
        </figure>
        <p className="opt-why">{o.why}</p>
        {drawn && (
          <button type="button" ref={i === 0 ? firstAdd : undefined} className="yc-button yc-button--primary yc-button--small" disabled={busy || !full || !chosen.length}
            aria-label={w.addThisTo(i + 1, chosen.length > 1 ? w.nCanvases(chosen.length) : names(chosen)[0] ?? "")} onClick={() => add(i)}>
            {adding === i ? w.adding : w.addThis}
          </button>
        )}
      </section>
    );
  };

  return (
    <section className="options-card yc-trusted" aria-label={w.options(now.name)}>
      <div className="opts" ref={box} data-swipe={layout && "swipe" in layout ? "" : undefined}>
        {layout && ("swipe" in layout
          ? options.map((_, i) => card(i))
          : layout.columns.map((col, c) => <div key={c} className="opts-col">{col.map(card)}</div>))}
      </div>
      {plan && <p className="widget-reads">{plan.every ? bw.reads(plan.sources, plan.every, plan.ai) : bw.readsByHand(plan.sources, plan.ai)}</p>}
      {!drawn && failed && !trying && <p className="wrong" role="alert">{failed}</p>}
      {drawn && on.length > 1 && (
        <div className="widget-on" role="group" aria-label={w.pick}>
          <span aria-hidden="true">{w.pick}</span>
          {on.map((c) => (
            <button key={c} type="button" aria-pressed={chosen.includes(c)} disabled={busy}
              onClick={() => setChosen(chosen.includes(c) ? chosen.filter((x) => x !== c) : [...chosen, c])}>
              <Mark svg={UI_ICON.check} />{names([c])[0]}
            </button>
          ))}
        </div>
      )}
      {problem && <p className="wrong" role="alert">{problem}</p>}
      <div className="yc-actions">
        {!drawn && (
          <button type="button" className="yc-button yc-button--primary" disabled={busy || !full}
            onClick={() => tryIt((a) => a.ok && a.options?.length && requestAnimationFrame(() => left() && firstAdd.current?.focus({ preventScroll: true })))}>
            {failed ? bw.tryAgain : w.tryThem}
          </button>
        )}
        <button type="button" className="yc-button" disabled={busy || !ready} onClick={() => onSay(w.notQuiteAsk)}>{w.notQuite}</button>
      </div>
      {consent}
    </section>
  );
}

export function IdeaCard({ w, lang, now, full, canvases, onUsed }: {
  w: ChatWords; lang: Lang; now: OptionsNow & { suggestion: { title: string; why: string } }; full?: Proposal;
  canvases: Shown;
  onUsed: () => void;
}) {
  const { client, accounts, packages, refresh } = useLive();
  const { ask, consent } = useFlowConsent(lang);
  const { trying, tryIt, drawn, failed } = useTry(full, ask, lang);
  const [using, setUsing] = useState(false);
  const [problem, setProblem] = useState<string>();
  const useButton = useRef<HTMLButtonElement>(null);
  const bw = BUILD_WORDS[lang];
  const busy = trying || using;
  const use = () => {
    if (!full) return;
    setUsing(true);
    setProblem(undefined);
    let made: unknown;
    ask({
      flows: full.flows ?? [], read: () => flowsOf(client, full.id), accept: "accept",
      send: async (flows) => (made = await acceptText(client, full, flows)),
      done: () => {
        if (!made) return;
        added.set(full.id, { tile: full.widget!, idea: true });
        onUsed();
      },
    }).catch((error) => setProblem(message(error))).finally(() => (setUsing(false), refresh()));
  };
  const title = `idea-${full?.id ?? now.name}`;
  return (
    <section className="idea yc-trusted" aria-labelledby={title}>
      <div className="idea-row">
        <span className="idea-mark" aria-hidden="true"><Mark svg={UI_ICON.spark} /></span>
        <div className="idea-words">
          <b id={title}>{now.suggestion.title}</b>
          <small>{now.suggestion.why}</small>
        </div>
        <div className="idea-acts">
          {!drawn && (
            <button type="button" className="yc-button yc-button--small" disabled={busy || !full}
              onClick={() => tryIt((a) => a.ok && a.tile && requestAnimationFrame(() => left() && useButton.current?.focus({ preventScroll: true })))}>
              {trying ? bw.trying : failed ? bw.tryAgain : bw.tryIt}
            </button>
          )}
          <button type="button" ref={useButton} className={`yc-button yc-button--small${drawn ? " yc-button--primary" : ""}`} disabled={busy || !full} onClick={use}>
            {using ? w.using : w.useThis}
          </button>
        </div>
      </div>
      {!drawn && failed && !trying && <p className="wrong" role="alert">{failed}</p>}
      {drawn && full?.widget != null && <ProposedTile lang={lang} tile={drawn} widget={full.widget} canvases={canvases} label={w.ideaPreview(now.suggestion.title)} line={sourceLine(drawn, packages, accounts)} className="opt-tile idea-tile" />}
      {problem && <p className="wrong" role="alert">{problem}</p>}
      {consent}
    </section>
  );
}

export interface Shown {
  shown?: Canvas;
  read?: CanvasRead;
  person?: string | null;
}

export function ProposedTile({ lang, tile, widget, size, canvases, label, line, className }: {
  lang: Lang; tile: DrawnTile; widget?: number | null; size?: string; canvases: Shown; label: string; line: string; className: string;
}) {
  const { accounts, packages, away } = useLive();
  const [box, width] = useWidth<HTMLElement>();
  const form = useForm();
  const read = canvases.read;
  const placement = widget == null ? undefined : read?.placements.find((p) => p.tile.id === widget);
  const units = placement ? { w: placement.places[form].w / GRID.unit[form], h: placement.places[form].h / GRID.unit[form] } : unitsOf(size ?? "square");
  const drawn = boxOf(units, Math.max(0, width - 2 * PAD));
  const around = tile.kind !== "text" ? undefined
    : read && (widget == null || placement) ? aroundOn(read.canvas.name, read.placements, read.placements, { lang, person: canvases.person, away, packages, accounts })
    : { name: canvases.person, canvas: "", widgets: "", widget: () => undefined };
  return (
    <figure className={className} ref={box} style={{ ...wallPiece(canvases.shown), height: drawn.height + 2 * PAD }} aria-label={label}>
      {width > 0 && (
        <div className="dp-tile">
          <TileAlone hidden={false} tile={tile} line={line} look={placement?.look} lang={lang} width={drawn.width} height={drawn.height}
            text={canvases.shown?.text ?? "#ffffff"} around={around} />
        </div>
      )}
    </figure>
  );
}

export const isIdea = (l: Line) => l.kind === "proposal" && (!!(l.now?.waiting && l.now.suggestion) || (() => {
  const a = added.get(l.proposal);
  return !!a && "idea" in a;
})());

export function ChooseDialog({ w, lang, p, drawn, busy, problem, onAdd, onClose }: {
  w: ChatWords; lang: Lang; p: Proposal; drawn: DrawnTile[] | null; busy?: number; problem?: string;
  onAdd: (option: number) => void; onClose: () => void;
}) {
  const { accounts, packages } = useLive();
  const sizes = CANVAS_WORDS[lang].arranging.sizes as Record<string, string>;
  return (
    <Dialog title={w.whichOne} className="wide choose" closeLabel={w.close} onClose={onClose}>
      <div className="choose-list">
        {(p.options ?? []).map((o, i) => {
          const size = o.tile.size ?? "square";
          const box = boxOf(unitsOf(size), 260);
          const tile = drawn?.[i];
          return (
            <section key={i} className="opt" role="group" aria-label={`${w.option(i + 1)}: ${o.why}`}>
              <p className="opt-name"><b>{w.option(i + 1)}</b><span>{sizes[size] ?? size}</span></p>
              {tile && (
                <figure className="opt-tile" style={{ ...wallPiece(), height: box.height + 2 * PAD }} aria-label={w.example(tile.label ?? p.name)}>
                  <TileAlone hidden={false} tile={tile} line={sourceLine(tile, packages, accounts)} lang={lang} width={box.width} height={box.height} />
                </figure>
              )}
              <p className="opt-why">{o.why}</p>
              <button type="button" className="yc-button yc-button--primary yc-button--small" disabled={busy !== undefined} data-autofocus={i === 0 || undefined}
                aria-label={w.addThisTo(i + 1, w.yourCanvas)} onClick={() => onAdd(i)}>
                {busy === i ? w.adding : w.addThis}
              </button>
            </section>
          );
        })}
      </div>
      {problem && <p className="wrong" role="alert">{problem}</p>}
    </Dialog>
  );
}
