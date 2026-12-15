import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import type { Canvas } from "@yourcanvas/protocol/contracts/assistant-engine";
import { canvasCommands, type LibraryTile } from "../../lib/canvases.ts";
import type { Step, Task } from "../../lib/types.ts";
import { planOf } from "../builder/build.ts";
import { sourceLine, TileAlone } from "../canvas/CanvasView.tsx";
import { localeOf } from "../canvas/format.ts";
import { Label } from "../ideas/Ideas.tsx";
import { everyWords, IDEAS_WORDS } from "../ideas/words.ts";
import type { Lang } from "../intro/language.ts";
import { reducedMotion } from "../intro/motion.ts";
import { Mark } from "../intro/placeholders.tsx";
import { useLive } from "../live.tsx";
import { UI_ICON } from "../shell/icons.ts";
import { SiteIcon } from "../sources/List.tsx";
import { capital, message } from "../words.ts";
import { foundIn, isLastOfTask, type ListName, LISTS, listsOf } from "./lists.ts";
import { useLibrary } from "./useLibrary.ts";
import { LIBRARY_WORDS, type LibraryWords } from "./words.ts";
import { wallStyle } from "../wall/own.ts";

export interface LikedWidget {
  id: string;
  name: string;
  line: string;
  lang?: string;
  card: ReactNode;
}

const DAY = 864e5;
const ICONS: Record<ListName | "library", string> = {
  library: UI_ICON.library, oncanvas: UI_ICON.onCanvas, saved: UI_ICON.bookmark, made: UI_ICON.build, liked: UI_ICON.heartFull, recent: UI_ICON.clock,
};
const widgetLink = (id: number) => `#/library/widget/${id}`;
const listLink = (list: ListName | "library") => (list === "library" ? "#/library" : `#/library/${list}`);

export function Library({ lang, canvas, route, liked, sides, onSearchDiscover, toast, onClose }: {
  lang: Lang;
  canvas?: Canvas;
  route: string[];
  liked?: LikedWidget[];
  sides: ReactNode;
  onSearchDiscover: (query: string) => void;
  toast: (text: string, action?: { label: string; run: () => void }) => void;
  onClose: () => void;
}) {
  const lw = LIBRARY_WORDS[lang];
  const { tiles, canvases, error } = useLibrary();
  const [query, setQuery] = useState("");
  const lists = useMemo(() => (tiles && canvases ? listsOf(tiles, canvases) : undefined), [tiles, canvases]);
  const nameOf = (t: LibraryTile) => (t.task ? t.label : lw.shapes[t.label] ?? t.label);

  const widgetId = route[0] === "widget" ? Number(route[1]) : undefined;
  const list: ListName | "library" = widgetId === undefined && LISTS.includes(route[0] as ListName) && (route[0] !== "liked" || liked) ? (route[0] as ListName) : "library";
  const from = useRef<ListName | "library">("library");
  if (widgetId === undefined) from.current = list;
  const searching = widgetId === undefined && query.trim() !== "";

  const main = useRef<HTMLDivElement>(null);
  useEffect(() => {
    main.current?.scrollTo({ top: 0 });
  }, [list, widgetId]);
  useEffect(() => {
    if (document.activeElement === document.body) main.current?.querySelector<HTMLElement>("h2[tabindex]")?.focus({ preventScroll: true });
  }, [tiles]);

  const count = (l: ListName) => (l === "liked" ? liked?.length ?? 0 : lists?.[l].length ?? 0);
  const shownLists = LISTS.filter((l) => l !== "liked" || liked);
  const ago = (at: number) => {
    const days = Math.round((Date.now() - at) / DAY);
    return new Intl.RelativeTimeFormat(localeOf(lang), { numeric: "auto" }).format(-Math.max(0, days), "day");
  };
  const and = new Intl.ListFormat(localeOf(lang), { type: "conjunction" });
  const canvasName = (id: number) => canvases?.find((c) => c.id === id)?.name ?? "";
  const statusOf = (t: LibraryTile) => (t.canvases.length ? lw.onList(and.format(t.canvases.map(canvasName)))
    : t.leftAt !== null ? lw.leftAt(ago(t.leftAt)) : t.madeAt !== null ? lw.savedAt(ago(t.madeAt)) : lw.inLibrary);
  const statusIcon = (t: LibraryTile) => (t.canvases.length ? UI_ICON.onCanvas : t.leftAt !== null ? UI_ICON.clock : UI_ICON.bookmark);

  const view = searching ? "found" : widgetId !== undefined ? `widget-${widgetId}` : list;
  const head = (l: ListName | "library") => (
    <>
      <h2 className="s-title" tabIndex={-1}>{lw.lists[l]}</h2>
      <p className="s-lead">{lw.heads[l]}</p>
    </>
  );
  const card = (t: LibraryTile) => <LibraryCard key={t.id} t={t} lw={lw} lang={lang} name={nameOf(t)} status={statusOf(t)} statusIcon={statusIcon(t)} canvas={canvas} canvases={canvases ?? []} toast={toast} />;
  const empty = (l: ListName | "found", extra?: ReactNode) => (
    <div className="lib-none" role="status">
      <Mark svg={l === "found" ? UI_ICON.search : ICONS[l]} />
      <span className="s-txt"><b>{lw.empty[l][0]}</b><span>{lw.empty[l][1]}</span></span>
      {extra}
    </div>
  );
  const seeAll = (l: ListName, n: number) => (n > 0 ? <a className="see-all" href={listLink(l)} aria-label={lw.seeAllOf(lw.lists[l])}>{lw.seeAll}</a> : null);
  const sec = (l: ListName, n: number, body: ReactNode) => (
    <section className="lib-sec" aria-labelledby={`lib-${l}`}>
      <div className="sec"><h3 id={`lib-${l}`}>{lw.lists[l]}<small>{n}</small></h3>{seeAll(l, n)}</div>
      {body}
    </section>
  );
  const row = (t: LibraryTile, sub: string) => <LibraryRow key={t.id} t={t} lw={lw} name={nameOf(t)} sub={sub} canvas={canvas} toast={toast} />;
  const rows = (l: "made" | "recent", sub: (t: LibraryTile) => string) => {
    const its = lists?.[l] ?? [];
    return sec(l, its.length, its.length ? <div className="lib-rows">{its.slice(0, 4).map((t) => row(t, sub(t)))}</div> : empty(l));
  };

  let body: ReactNode;
  if (!tiles || !canvases || !lists) body = <p className="quiet" role="status">{error ? `${lw.problem} ${error}` : lw.reading}</p>;
  else if (searching) {
    const found = foundIn(tiles, query, nameOf);
    body = (
      <>
        {head("library")}
        <p className="lib-count" role="status">{lw.found(found.length)}</p>
        {found.length
          ? <div className="cards">{found.map(card)}</div>
          : empty("found", <button type="button" className="yc-btn yc-btn--glass small" onClick={() => onSearchDiscover(query.trim())}><Label text={lw.searchDiscover} /></button>)}
      </>
    );
  } else if (widgetId !== undefined) {
    const t = tiles.find((x) => x.id === widgetId);
    body = t
      ? <LibraryWidget key={t.id} t={t} tiles={tiles} lw={lw} lang={lang} name={nameOf(t)} status={statusOf(t)} canvas={canvas} canvases={canvases} back={from.current} toast={toast} />
      : <><BackLink lw={lw} to={from.current} /><p className="quiet" role="status">{lw.missing}</p></>;
  } else if (list === "library") {
    const savedFew = lists.saved.slice(0, 4);
    body = (
      <>
        {head("library")}
        {sec("oncanvas", lists.oncanvas.length, lists.oncanvas.length
          ? (
            <div className="lib-cvs">
              {lists.canvases.filter((c) => c.tiles.length).map((c) => (
                <div className="lib-cv" key={c.canvas.id}>
                  <h4>{c.canvas.name}<small>{lw.nWidgets(c.tiles.length)}</small>{c.canvas.id === canvas?.id && <span className="this">{lw.thisCanvas}</span>}</h4>
                  <div className="wchips">{c.tiles.map((t) => <a key={t.id} className="wchip" href={widgetLink(t.id)}><TileMark t={t} name={nameOf(t)} /><span>{nameOf(t)}</span></a>)}</div>
                </div>
              ))}
            </div>
          )
          : empty("oncanvas"))}
        {sec("saved", lists.saved.length, savedFew.length
          ? <><div className="cards lib-big">{savedFew.map(card)}</div><div className="lib-rows lib-small">{savedFew.map((t) => row(t, statusOf(t)))}</div></>
          : empty("saved"))}
        <div className="lib-pair">
          {rows("made", statusOf)}
          {liked && sec("liked", liked.length, liked.length
            ? <div className="lib-rows">{liked.slice(0, 4).map((l) => <LikedRow key={l.id} l={l} />)}</div>
            : empty("liked"))}
          {rows("recent", statusOf)}
        </div>
        <div className="to-other">
          <Mark svg={UI_ICON.discover} />
          <span>{lw.toDiscover[0]}<small>{lw.toDiscover[1]}</small></span>
          <a className="yc-btn yc-btn--light small" href="#/ideas"><Label text={lw.discoverBtn} /></a>
        </div>
      </>
    );
  } else if (list === "oncanvas") {
    const its = lists.canvases.filter((c) => c.tiles.length);
    body = (
      <>
        {head("oncanvas")}
        {its.length ? its.map((c) => (
          <section className="kind-sec" key={c.canvas.id} aria-label={c.canvas.name}>
            <div className="sec"><h3>{c.canvas.name}<small>{lw.nWidgets(c.tiles.length)}</small>{c.canvas.id === canvas?.id && <span className="this">{lw.thisCanvas}</span>}</h3></div>
            <div className="cards">{c.tiles.map(card)}</div>
          </section>
        )) : empty("oncanvas")}
      </>
    );
  } else if (list === "liked") {
    body = <>{head("liked")}{liked?.length ? <div className="cards">{liked.map((l) => <div key={l.id} className="liked-card">{l.card}</div>)}</div> : empty("liked")}</>;
  } else {
    const its = lists[list];
    body = <>{head(list)}{its.length ? <div className="cards">{its.map(card)}</div> : empty(list)}</>;
  }

  return (
    <>
      <aside className="srail">
        <h1 id="ideas-title" className="yc-sr-only">{lw.title}</h1>
        {sides}
        <label className="find">
          <Mark svg={UI_ICON.search} />
          <input type="search" placeholder={lw.find} aria-label={lw.find} value={query} onChange={(e) => {
            setQuery(e.target.value);
            if (widgetId !== undefined || list !== "library") location.hash = "#/library";
          }} />
        </label>
        <nav aria-label={lw.title}>
          {(["library", ...shownLists] as const).map((l) => (
            <a key={l} href={listLink(l)} aria-current={!searching && widgetId === undefined && list === l ? "page" : undefined} onClick={() => setQuery("")}>
              <Mark svg={ICONS[l]} /><span>{lw.lists[l]}</span>{l !== "library" && <small>{lists || l === "liked" ? count(l) : ""}</small>}
            </a>
          ))}
        </nav>
      </aside>
      <div className="smain" ref={main}>
        <button type="button" className="sx" onClick={onClose}><Mark svg={UI_ICON.close} /><span className="yc-sr-only">{lw.close}</span></button>
        <div className="view lib" key={view}>{body}</div>
      </div>
    </>
  );
}

function TileMark({ t, name }: { t: LibraryTile; name: string }) {
  const { packages } = useLive();
  const source = t.tile.source[0]?.source ?? undefined;
  return <SiteIcon source={source} name={source ? packages.find((p) => p.id === source)?.name ?? name : name} />;
}

function wallOf(t: LibraryTile, canvases: Canvas[], canvas?: Canvas): { style: CSSProperties; text: string } {
  const on = canvases.find((c) => t.canvases.includes(c.id)) ?? canvas;
  const wall = on?.wall ?? { photo: "lake-mcdonald" };
  return { style: wallStyle(wall), text: on?.text ?? "#ffffff" };
}

function usePlace(lw: LibraryWords, toast: (text: string, action?: { label: string; run: () => void }) => void) {
  const { client } = useLive();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const place = async (t: LibraryTile, name: string, to: Canvas) => {
    setBusy(true);
    setProblem(undefined);
    try {
      const { placements, taskOn } = await canvasCommands(client).addPlacement(t.id, [to.id]);
      const placement = placements[0]!.id;
      toast(lw.added(name, to.name), { label: lw.show, run: () => {
        location.hash = "#/";
        setTimeout(() => {
          const tile = document.querySelector(`.cv-tiles .tile[data-placement="${placement}"]`);
          tile?.querySelector<HTMLElement>(".tile-more")?.focus({ preventScroll: true });
          tile?.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
        }, 120);
      } });
      return { taskOn };
    } catch (error) {
      setProblem(message(error));
      return undefined;
    } finally {
      setBusy(false);
    }
  };
  return { busy, problem, place };
}

function LibraryCard({ t, lw, lang, name, status, statusIcon, canvas, canvases, toast }: {
  t: LibraryTile; lw: LibraryWords; lang: Lang; name: string; status: string; statusIcon: string; canvas?: Canvas; canvases: Canvas[];
  toast: (text: string, action?: { label: string; run: () => void }) => void;
}) {
  const { packages, accounts } = useLive();
  const { busy, problem, place } = usePlace(lw, toast);
  const wall = wallOf(t, canvases, canvas);
  return (
    <article className="card lib-card">
      <div className="pv" style={wall.style}>
        <div className="mini"><TileAlone tile={t.tile} line={sourceLine(t.tile, packages, accounts)} lang={lang} width={240} height={198} text={wall.text} /></div>
      </div>
      <div className="bd">
        <div className="nm"><a className="open" href={widgetLink(t.id)}>{name}</a>{t.task?.ai && <AiMark lw={lw} />}</div>
        <span className="st"><Mark svg={statusIcon} />{status}</span>
        {t.canvases.length === 0 && (
          <div className="ft">
            {problem ? <span className="stop" role="alert">{problem}</span> : <span />}
            <button type="button" className="yc-btn yc-btn--light small add" disabled={!canvas || busy} title={canvas ? undefined : lw.noCanvas}
              aria-label={canvas ? lw.addTo(name, canvas.name) : lw.add} onClick={() => canvas && void place(t, name, canvas)}>
              <Label text={busy ? lw.adding : lw.add} icon={busy ? undefined : UI_ICON.add} />
            </button>
          </div>
        )}
      </div>
    </article>
  );
}

function LibraryRow({ t, lw, name, sub, canvas, toast }: {
  t: LibraryTile; lw: LibraryWords; name: string; sub: string; canvas?: Canvas;
  toast: (text: string, action?: { label: string; run: () => void }) => void;
}) {
  const { busy, problem, place } = usePlace(lw, toast);
  return (
    <div className="lrow">
      <TileMark t={t} name={name} />
      <span className="s-txt"><a className="open" href={widgetLink(t.id)}>{name}</a><span className={problem ? "wrong" : undefined} role={problem ? "alert" : undefined}>{problem ?? sub}</span></span>
      {t.canvases.length === 0 && canvas && (
        <span className="act">
          <button type="button" className="yc-btn yc-btn--light small" disabled={busy} aria-label={lw.addTo(name, canvas.name)} onClick={() => void place(t, name, canvas)}>
            <Label text={busy ? lw.adding : lw.add} icon={busy ? undefined : UI_ICON.add} />
          </button>
        </span>
      )}
    </div>
  );
}

function LikedRow({ l }: { l: LikedWidget }) {
  return (
    <div className="lrow">
      <Mark svg={UI_ICON.heartFull} />
      <span className="s-txt"><a className="open" href={`#/ideas/${encodeURIComponent(l.id)}`} lang={l.lang}>{l.name}</a><span lang={l.lang}>{l.line}</span></span>
    </div>
  );
}

function AiMark({ lw }: { lw: LibraryWords }) {
  return <span className="ai" title={lw.usesAi}><Mark svg={UI_ICON.spark} /><span aria-hidden="true">AI</span><span className="yc-sr-only">{lw.usesAi}</span></span>;
}

function BackLink({ lw, to }: { lw: LibraryWords; to: ListName | "library" }) {
  return <a className="back" href={listLink(to)}><Mark svg={UI_ICON.back} />{lw.back(lw.lists[to])}</a>;
}

function LibraryWidget({ t, tiles, lw, lang, name, status, canvas, canvases, back, toast }: {
  t: LibraryTile; tiles: LibraryTile[]; lw: LibraryWords; lang: Lang; name: string; status: string; canvas?: Canvas; canvases: Canvas[];
  back: ListName | "library"; toast: (text: string, action?: { label: string; run: () => void }) => void;
}) {
  const live = useLive();
  const { client, packages, accounts, operations } = live;
  const wall = wallOf(t, canvases, canvas);
  const and = new Intl.ListFormat(localeOf(lang), { type: "conjunction" });
  const [task, setTask] = useState<Task>();
  useEffect(() => {
    if (!t.task) return;
    let gone = false;
    client.assistant<{ task: Task }>("task.get", { name: t.task.name }).then((r) => gone || setTask(r.task), () => {});
    return () => void (gone = true);
  }, [client, t.task?.name]);
  const plan = task && planOf(task, { accounts, packages, operations }, lang);
  const steps = ((task?.what as { steps?: Step[] } | undefined)?.steps ?? []);
  const reads = plan ? (steps.length ? and.format(plan.steps.map((s) => s.text)) : plan.sources || and.format(task!.accounts.map((id) => accounts.find((a) => a.id === id)?.name ?? id))) : undefined;
  const every = t.task && t.task.when !== "by hand" ? everyWords(t.task.when.rrule, lang) : undefined;
  const fresh = t.task ? (every ? lw.freshFact(capital(every), t.task.ai) : lw.byHand(t.task.ai)) : undefined;

  const [placing, setPlacing] = useState<number>();
  const [placed, setPlaced] = useState<{ said: string; off: boolean }>();
  const [putProblem, setPutProblem] = useState<string>();
  const notOn = canvases.filter((c) => !t.canvases.includes(c.id)).sort((a, b) => a.position - b.position);
  const put = async (to: Canvas) => {
    setPlacing(to.id);
    setPutProblem(undefined);
    setPlaced(undefined);
    try {
      const { taskOn } = await canvasCommands(client).addPlacement(t.id, [to.id]);
      const off = t.task !== null && !taskOn && !t.task.on;
      setPlaced({ off, said: !t.task ? lw.placed(to.name) : taskOn ? (t.task.ai ? lw.placedAi(to.name) : lw.placedFresh(to.name)) : off ? lw.placedOff(to.name) : lw.placed(to.name) });
    } catch (error) {
      setPutProblem(message(error));
    } finally {
      setPlacing(undefined);
    }
  };

  const [asking, setAsking] = useState(false);
  const [throwing, setThrowing] = useState(false);
  const [refused, setRefused] = useState<string>();
  const askBox = useRef<HTMLDivElement>(null);
  const throwButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (asking) askBox.current?.focus({ preventScroll: false });
  }, [asking]);
  const last = isLastOfTask(tiles, t);
  const throwAway = async () => {
    setThrowing(true);
    setRefused(undefined);
    try {
      await canvasCommands(client).removeTile(t.id);
      toast(lw.thrown(name));
      location.hash = listLink(back === "oncanvas" && t.canvases.length === 0 ? "library" : back);
    } catch (error) {
      setRefused(message(error));
      setAsking(false);
      requestAnimationFrame(() => throwButton.current?.focus({ preventScroll: true }));
    } finally {
      setThrowing(false);
    }
  };
  const standsOn = canvases.filter((c) => t.canvases.includes(c.id)).sort((a, b) => a.position - b.position).map((c) => c.name);

  return (
    <>
      <BackLink lw={lw} to={back} />
      <div className="one">
        <div className="stage" style={wall.style}>
          <TileAlone tile={t.tile} line={sourceLine(t.tile, packages, accounts)} lang={lang} width={320} height={264} text={wall.text} />
        </div>
        <div className="about">
          <h2>{name}</h2>
          <p className="st"><Mark svg={t.canvases.length ? UI_ICON.onCanvas : t.leftAt !== null ? UI_ICON.clock : UI_ICON.bookmark} />{status}{t.task?.ai && <AiMark lw={lw} />}</p>

          <ul className="facts">
            <li><span>{IDEAS_WORDS[lang].facts.reads}</span>{t.task ? reads ?? "…" : lw.noTask}</li>
            {fresh && <li><span>{IDEAS_WORDS[lang].facts.fresh}</span>{fresh}</li>}
            {t.task && <li><span>{lw.facts.ai}</span>{t.task.ai ? lw.aiYes : lw.aiNo}</li>}
          </ul>
          {t.task && t.canvases.length === 0 && <p className="lib-note">{lw.paused}</p>}

          <div className="lib-part">
            <h3>{lw.canvasesH}</h3>
            <p>{standsOn.length ? and.format(standsOn) : lw.onNone}</p>
          </div>

          <div className="lib-part">
            <h3>{lw.putH}</h3>
            {notOn.length === 0 ? <p>{lw.everywhere}</p> : (
              <>
                {t.task?.ai && t.canvases.length === 0 && <p className="lib-note">{lw.aiWaits}</p>}
                <div className="puts">
                  {notOn.map((c) => (
                    <button key={c.id} type="button" className={c.id === canvas?.id ? "yc-btn yc-btn--light small" : "yc-btn yc-btn--glass small"} disabled={placing !== undefined} onClick={() => void put(c)}>
                      <Label text={placing === c.id ? lw.adding : lw.putOn(c.name)} icon={placing === c.id ? undefined : UI_ICON.add} />
                    </button>
                  ))}
                </div>
              </>
            )}
            {placed && <p className="did" role="status"><Mark svg={UI_ICON.check} />{placed.said}</p>}
            {placed?.off && t.task && <p className="lib-note"><a className="yc-link" href={`#/tasks/${encodeURIComponent(t.task.name)}`}>{lw.openTask}</a></p>}
            {putProblem && <p className="wrong" role="alert">{putProblem}</p>}
          </div>

          <div className="lib-part throw">
            {asking ? (
              <div className="ask-throw" ref={askBox} tabIndex={-1} role="group" aria-labelledby="throw-title">
                <b id="throw-title">{lw.throwAsk.title(name)}</b>
                <p>{standsOn.length ? lw.throwAsk.from(and.format(standsOn)) : lw.throwAsk.onlyHere}{last && t.task ? ` ${lw.throwAsk.task(t.task.name)}` : ""}</p>
                <div className="row">
                  <button type="button" className="yc-btn yc-btn--danger small" disabled={throwing} onClick={() => void throwAway()}><Label text={lw.throwAsk.yes} /></button>
                  <button type="button" className="plain" disabled={throwing} onClick={() => (setAsking(false), requestAnimationFrame(() => throwButton.current?.focus({ preventScroll: true })))}>{lw.throwAsk.no}</button>
                </div>
              </div>
            ) : (
              <>
                <button type="button" ref={throwButton} className="throw-btn" onClick={() => (setRefused(undefined), setAsking(true))}><Mark svg={UI_ICON.remove} />{lw.throwAway}</button>
                {refused && <p className="wrong" role="alert">{refused}</p>}
              </>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
