import { createPortal, flushSync } from "react-dom";
import { type CSSProperties, type KeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { Form, Place, Placement } from "@yourcanvas/protocol/contracts/assistant-engine";
import { BOUNDS, canvasCommands, CELLS, type CanvasRead, type DrawnTile, freeSpot, givenText, GRID, type Origin, putBack, resolve, SIZES, sizeOf, tidy, type Taken, type TileGiven, type TileListed } from "../../lib/canvases.ts";
import type { Account, Action, Catalogue, Operation, Package } from "@yourcanvas/protocol/contracts/connection-engine";
import { actsIn, blocksOf } from "../../lib/views.ts";
import { useAnnounce } from "../components/Announcer.tsx";
import type { Lang } from "../intro/language.ts";
import { reducedMotion } from "../intro/motion.ts";
import { Mark } from "../intro/placeholders.tsx";
import { titleOf, useLive, useRead } from "../live.tsx";
import { useFlowConsent } from "../components/Steps.tsx";
import { sameFlows } from "../steps.ts";
import { FrontDoorError } from "../../lib/errors.ts";
import { codeWords } from "../code-words.ts";
import type { Flow, TaskRead } from "../../lib/types.ts";
import { candidatesFor, goneAccount, goneSource, moved } from "./reconnect.ts";
import { TROUBLE_ICON, UI_ICON } from "../shell/icons.ts";
import { useRoute } from "../shell/route.ts";
import { useSurface } from "../shell/look.ts";
import type { PopItem } from "../shell/PopMenu.tsx";
import { capital, message, signedTitle } from "../words.ts";
import { ageOf } from "./format.ts";
import { everyOf, saysAge } from "./density.ts";
import { area, cellLeft, cellTop, type Measure, measure, nearestRow, rowsIn, rowsTo, underDock } from "./grid.ts";
import { counted, takesGone, type TextContext, toNextMinute, writtenLines } from "./text.ts";
import { type Asked, asking as chips, useAsking, waitsIn } from "../asking.ts";
import { EditText } from "./EditText.tsx";
import type { Canvases } from "./useCanvases.ts";
import { WHERE_WORDS } from "../ideas/words.ts";
import { withdrawnOf } from "../ideas/widgets.ts";
import { isGone } from "../sources/catalogue.ts";
import { heldBy, isHeld, stepsOf } from "../sources/versions.ts";
import { CANVAS_WORDS, type CanvasWords, LOOKS, type Trouble } from "./words.ts";
import { Widget, type WidgetHeader, type WidgetWords } from "./Widget.tsx";
import type { Keeper } from "../ideas/previews.ts";
import { tokensOf } from "./tokens.ts";
import { itemAt, openAddress, setAside as asideItem } from "./acts.ts";
import { Customise, type Draft } from "./Customise.tsx";
import { OPEN_WORDS } from "./open-words.ts";
import { titleFrom } from "../conversation.ts";
import { serverLink } from "../mcp/links.ts";
import { outsideOrg, shownQuestion } from "../sources/read-questions.ts";

type Drawn = Omit<Placement, "tile"> & { tile: DrawnTile };

const unknownSource = new Set<string>();

export interface CanvasUi {
  menu(label: string, from: HTMLElement, items: PopItem[], at?: { x: number; y: number; clear?: number }): void;
  closeMenu(): void;
  toast(text: string, undo?: () => void, label?: string): void;
  confirm(q: { title: string; body: string; yes: string; no: string }): Promise<boolean>;
  approve(action: string): void;
}


export const isDark = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! < 0.5;
};

const lookOf = (look: string | undefined) => (LOOKS.includes(look as never) ? look! : "standard");
const sourceName = (packages: Package[], id: string, accounts: Array<{ source?: string | null; name?: string | null }> = []) =>
  packages.find((p) => p.id === id)?.name ?? (id.startsWith("mcp:") ? accounts.find((a) => a.source === id)?.name : undefined) ?? id;

function sourceParts(tile: Pick<DrawnTile, "source" | "task">, packages: Package[], accounts: Account[] = []): { name: string; source?: string; account?: string } {
  const known = tile.source.filter((s) => s.source && s.name);
  if (known.length === 1) {
    const source = sourceName(packages, known[0]!.source!, [...accounts, ...tile.source]);
    const account = accounts.find((a) => a.id === known[0]!.account)?.name ?? known[0]!.name!;
    return source === account ? { name: source, source: known[0]!.source! } : { name: source, source: known[0]!.source!, account };
  }
  if (known.length > 1) return { name: [...new Set(known.map((s) => sourceName(packages, s.source!, [...accounts, ...tile.source])))].join(" · "), source: known[0]!.source! };
  return { name: tile.task ?? "" };
}

export function sourceLine(tile: Pick<DrawnTile, "source" | "task">, packages: Package[], accounts: Account[] = []): string {
  const { name, account } = sourceParts(tile, packages, accounts);
  return account ? `${name} · ${account}` : name;
}

const tileName = (tile: DrawnTile, packages: Package[], w: CanvasWords, accounts: Account[]) =>
  tile.kind === "text" ? w.text.name : tile.label ?? (sourceLine(tile, packages, accounts) || w.emptyTile);

export function useMinute(): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    let next: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(Date.now());
      clearTimeout(next);
      next = setTimeout(tick, toNextMinute(Date.now()) + 20);
    };
    next = setTimeout(tick, toNextMinute(Date.now()) + 20);
    const seen = () => document.visibilityState === "visible" && tick();
    document.addEventListener("visibilitychange", seen);
    window.addEventListener("focus", tick);
    return () => {
      clearTimeout(next);
      document.removeEventListener("visibilitychange", seen);
      window.removeEventListener("focus", tick);
    };
  }, []);
  return now;
}

export const widgetWords = (w: CanvasWords): WidgetWords => ({ more: w.tile.moreItems, review: w.tile.review, working: w.tile.working, link: w.tile.link });

export function headerOf(tile: DrawnTile, { packages, accounts, lang, now, icon, several, every }: {
  packages: Package[]; accounts: Account[]; lang: Lang; now: number; icon?: (source: string) => string | undefined; several?: Set<string>;
  every?: number | null;
}): WidgetHeader | undefined {
  if (tile.kind === "text") return undefined;
  const w = CANVAS_WORDS[lang];
  const parts = sourceParts(tile, packages, accounts);
  const line = sourceLine(tile, packages, accounts);
  const age = tile.running ? w.tile.refreshing : tile.at !== null ? ageOf(tile.at, lang, now) : undefined;
  const label = tile.label ?? (parts.name || undefined);
  if (!label) return undefined;
  const sub = tile.label ? tile.sub : parts.account && parts.source && several?.has(parts.source) ? parts.account : undefined;
  const first = parts.source ? sourceName(packages, parts.source, accounts) : label;
  return {
    label, sub,
    fresh: tile.running ? age : age && saysAge(tile.at, false, now, every) ? age : undefined,
    running: tile.running,
    icon: parts.source ? icon?.(parts.source) : undefined,
    letter: [...first.trim()][0]?.toLocaleUpperCase() ?? "",
    title: [tile.label && [tile.label, tile.sub].filter(Boolean).join(" · "), line, age].filter(Boolean).join(" · "),
  };
}

export function askOf(tile: Pick<DrawnTile, "approval">, w: CanvasWords, actions: Action[] | undefined, accounts: Account[], operations: Operation[]): string | undefined {
  const id = tile.approval?.action;
  if (!id) return undefined;
  const a = actions?.find((x) => x.id === id);
  const where = a && accounts.find((x) => x.id === a.account)?.name;
  const title = a && signedTitle(operations, { account: { source: a.source }, operation: a.operation, digest: a.digest });
  return a ? [title, where].filter(Boolean).join(" · ") : w.tile.waits;
}

export type Around = Omit<TextContext, "lang" | "now" | "at">;

const ALONE: Around = { name: null, canvas: "", widgets: "", widget: () => undefined };

export function aroundOn(canvas: string, placements: Pick<Drawn, "id" | "tile">[], live: Pick<Drawn, "id" | "tile">[], { lang, person, away, packages, accounts }: {
  lang: Lang; person: string | null | undefined; away?: boolean; packages: Package[]; accounts: Account[];
}): Around {
  const w = CANVAS_WORDS[lang];
  const wrong = counted(placements).filter((p) => p.tile.problem && p.tile.problem.kind !== "never ran").length;
  return {
    name: person, canvas, widgets: away ? w.lastRead : w.sentence(counted(live).length, wrong),
    widget: (id) => {
      const p = live.find((q) => q.id === id);
      return p && p.tile.kind !== "text" ? { tile: p.tile, name: tileName(p.tile, packages, w, accounts) } : undefined;
    },
  };
}

export function TileAlone({ tile, line, source, look = "standard", lang, width, height, text = "#ffffff", hidden = true, clock, around = ALONE, keep }: {
  tile: Pick<DrawnTile, "view"> & Partial<Pick<DrawnTile, "kind" | "at" | "running" | "problem" | "label" | "sub" | "foot" | "source" | "task" | "approval">>;
  line: string; look?: string; lang: Lang; width: number; height: number; text?: string;
  source?: string;
  hidden?: boolean;
  clock?: { now: number; timeZone: string };
  around?: Around;
  keep?: Keeper;
}) {
  const minute = useMinute();
  const now = clock?.now ?? minute;
  const surface = useSurface();
  const { client, gallery } = useLive();
  const w = CANVAS_WORDS[lang];
  const shaped = { at: null, run: null, problem: null, running: false, last: null, waiting: null, paused: null, source: [], task: null, hasDetail: false, ...tile } as DrawnTile;
  const header = headerOf(shaped, { packages: [], accounts: [], lang, now, icon: (s) => client.galleryIcon(gallery.answer?.index, s) });
  const icon = source ? client.galleryIcon(gallery.answer?.index, source) : undefined;
  const named = header ? { ...header, icon: header.icon ?? icon } : line && shaped.kind !== "text" ? { label: line, letter: [...line][0]?.toLocaleUpperCase(), icon } : undefined;
  const tokens = tokensOf(surface, lookOf(look), text);
  return (
    <div className={`cv-tiles alone${isDark(text) ? " ink" : ""}`} style={{ "--cv-text": text } as CSSProperties} aria-hidden={hidden || undefined}>
      <div className={`tile vw look-${lookOf(look)}${shaped.kind === "text" ? " is-text" : ""}${shaped.problem && shaped.problem.kind !== "never ran" && shaped.problem.kind !== "did not finish" ? " has-problem" : ""}`} style={{ width, height }}>
        <Widget tile={shaped} header={named} lang={lang} now={now} timeZone={clock?.timeZone} text={{ lang, now, at: shaped.at, ...around }} words={widgetWords(w)}
          className={tokens.className} bare={shaped.kind === "text" && lookOf(look) === "clear"} keep={keep} />
      </div>
    </div>
  );
}

function troubleOf(tile: DrawnTile, accounts: Account[], listed = false, heldNow?: ReadonlyMap<string, { account: string; operation: string }>): TroubleAt | undefined {
  if (tile.kind === "text" && tile.task === null) return undefined;
  const first = tile.source.find((s) => s.source)?.source ?? undefined;
  if (isGone(tile, accounts, listed)) {
    return { kind: tile.at === null && tile.run === null ? "needs source" : "source removed", source: goneSource(tile, accounts) ?? first, href: "#/sources" };
  }
  const step = tile.task ? heldNow?.get(tile.task) : undefined;
  if (step) {
    const account = accounts.find((a) => a.id === step.account);
    const source = account?.source ?? first;
    const kind = account?.version === "browser" ? "only via mcp" : "only via browser";
    return { kind, source, href: `#/sources/${encodeURIComponent(step.account)}`, operation: step.operation };
  }
  const problem = tile.problem;
  if (!problem) return undefined;
  if (problem.kind === "never ran" && tile.paused === "by hand") return { kind: "switched off", source: first, on: true };
  const held = heldBy(problem.outcome);
  if (held) {
    const blocked = held.kind === "only via browser" ? "mcp" : "browser";
    const at = tile.source.find((s) => s.account === held.account) ?? (tile.source.length === 1 ? tile.source[0] : undefined);
    const still = at ? accounts.find((a) => a.id === at.account)?.version === blocked : tile.source.some((s) => accounts.find((a) => a.id === s.account)?.version === blocked);
    if (!still) return { kind: "did not finish", source: first, run: true };
    return { kind: held.kind, source: at?.source ?? first, href: at ? `#/sources/${encodeURIComponent(at.account)}` : "#/sources", ...(held.operation ? { operation: held.operation } : {}) };
  }
  if (problem.kind === "never ran" && tile.running) return undefined;
  if (problem.outcome?.kind === "read failed" && problem.outcome.reason === "mcp asks") {
    const out = problem.outcome.account;
    const named = tile.source.length === 1 ? tile.source : tile.source.filter((s) => (s.name ?? accounts.find((a) => a.id === s.account)?.name) === out);
    const at = named.length === 1 ? named[0] : undefined;
    return { kind: "did not finish", source: at?.source ?? first, run: true, ...(at ? { asks: at.account } : {}) };
  }
  if (problem.kind === "sign in again") {
    const checks = tile.source.filter((s) => accounts.some((a) => a.id === s.account && a.session?.state === "challenge"));
    const out = problem.outcome?.kind === "signed out" || problem.outcome?.kind === "read failed" ? problem.outcome.account : undefined;
    const at = checks.length ? (checks.length === 1 ? checks[0] : undefined)
      : tile.source.length === 1 ? tile.source[0] : tile.source.find((s) => out !== undefined && (s.name ?? accounts.find((a) => a.id === s.account)?.name) === out);
    const href = !at ? "#/sources" : at.source?.startsWith("mcp:") ? serverLink(at.account) : `#/sources/${encodeURIComponent(at.account)}`;
    return { kind: checks.length ? "robot check" : "sign in again", source: at?.source ?? checks[0]?.source ?? first, href };
  }
  if (problem.kind === "a tool changed") {
    const changed = problem.outcome?.kind === "tool changed" ? problem.outcome : undefined;
    const at = tile.source.find((s) => s.account === changed?.account);
    return { kind: problem.kind, source: at?.source ?? first, href: changed ? serverLink(changed.account) : "#/assistant/mcp" };
  }
  if (problem.kind === "waits for your approval") return actsIn(tile.view) && tile.approval ? undefined : { kind: problem.kind, source: first, href: "#/approvals" };
  if (problem.kind === "never ran" && hasButton(tile.view)) return undefined;
  if (problem.kind === "the site changed") {
    const outcome = problem.outcome;
    const account = outcome && "account" in outcome ? outcome.account : undefined;
    const failed = tile.source.find((s) => s.account === account && s.source)?.source;
    return { kind: problem.kind, source: failed ?? first, run: true, update: true };
  }
  return { kind: problem.kind, source: first, run: true };
}

type TroubleAt = { kind: Trouble; source?: string; href?: string; run?: true; update?: true; on?: true; operation?: string; asks?: string };

type Offer = { title: string; text: string; act: string; short: string; busy: boolean; run: (from: HTMLElement, named: boolean) => void };

function RefreshStrip({ w, arranging, onRun, asks }: { w: CanvasWords; arranging: boolean; onRun: () => void; asks?: { text: string; question?: string } }) {
  const id = useId();
  return (
    <div className={`tile-strip${asks ? " asks" : ""}`}>
      <Mark svg={TROUBLE_ICON["did not finish"]} />
      <span className="ts-say" id={id} role="status" title={asks ? asks.question ?? asks.text : undefined}>{asks ? asks.text : w.refreshFailed.status}</span>
      <button type="button" className="ts-act" tabIndex={arranging ? -1 : undefined} aria-describedby={id} onClick={onRun}>{asks ? w.readAsks.act : w.refreshFailed.act}</button>
    </div>
  );
}

function TroubleLayer({ w, trouble, source, text, textLang, offer, arranging, asking, onRun, onAsk }: {
  w: CanvasWords; trouble: TroubleAt; source: string; arranging: boolean; asking: boolean; onRun: () => void; onAsk: () => void;
  text?: string;
  textLang?: string;
  offer?: Offer;
}) {
  const t = w.trouble[trouble.kind];
  const title = capital(offer?.title ?? t.title(source));
  const icon = offer ? UI_ICON.link : TROUBLE_ICON[trouble.kind];
  const inner = offer
    ? <><Mark svg={icon} /><span className="l">{offer.act}</span><span className="s">{offer.short}</span></>
    : <><Mark svg={icon} /><span className="l">{t.act}</span><span className="s">{t.short}</span></>;
  const layer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = layer.current;
    const ask = el?.querySelector<HTMLElement>(".tb-ask");
    if (!el || !ask) return;
    const fit = () => {
      ask.style.display = "";
      ask.style.display = el.firstElementChild!.getBoundingClientRect().top < el.getBoundingClientRect().top - 0.5 ? "none" : "";
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    void document.fonts.ready.then(fit);
    return () => watch.disconnect();
  }, [t.ask?.act, source, offer?.title]);
  return (
    <div ref={layer} className={`tile-trouble t-${trouble.kind.replace(/ /g, "-")}${offer ? " offers" : ""}`}>
      {(() => {
        const words = <><div className="th"><span className="ti"><Mark svg={icon} /></span><b title={title}>{title}</b></div>
          <p lang={offer ? undefined : textLang}>{offer?.text ?? text ?? t.text(source)}</p></>;
        return trouble.kind === "withdrawn" ? <div className="tw">{words}</div> : words;
      })()}
      {offer && (
        <div className="tbs">
          <button type="button" className="tb" tabIndex={arranging ? -1 : undefined} disabled={offer.busy}
            onClick={(e) => offer.run(e.currentTarget, getComputedStyle(layer.current!.querySelector("p")!).display !== "none")}>{inner}</button>
          <a className="tb tb-ask" href={trouble.href} tabIndex={arranging ? -1 : undefined}>{t.act}</a>
        </div>
      )}
      {!offer && t.act && (
        <div className="tbs">
          {trouble.href
            ? <a className="tb" href={trouble.href} tabIndex={arranging ? -1 : undefined}>{inner}</a>
            : <button type="button" className="tb" tabIndex={arranging ? -1 : undefined} onClick={onRun}>{inner}</button>}
          {t.ask && <button type="button" className="tb tb-ask" tabIndex={arranging ? -1 : undefined} disabled={asking} onClick={onAsk}>{t.ask.act}</button>}
        </div>
      )}
    </div>
  );
}


type Layout = Map<number, Place>;

const hasButton = (view: DrawnTile["view"]) => [...blocksOf(view)].some(({ block }) => block.type === "button");

const sizeWords = (aw: CanvasWords["arranging"], form: Form, p: { w: number; h: number }) => {
  const named = sizeOf(form, p);
  return named ? aw.sizes[named].toLowerCase() : aw.cells(p.w, p.h);
};

export function freeSize(form: Form, m: Measure, from: Place, width: number, height: number): Place {
  const { least, wide, high } = BOUNDS(form);
  const w = Math.max(least, Math.min(wide, GRID.columns[form] - from.x, Math.round((width + m.gap) / (m.cw + m.gap))));
  const h = Math.max(least, Math.min(high, rowsTo(form, m, from.y, cellTop(form, m, from.y) + height)));
  return { x: from.x, y: from.y, w, h };
}

export function shiftSize(form: Form, p: Place, sx: number, sy: number): Place | undefined {
  const { least, wide, high } = BOUNDS(form);
  const cols = GRID.columns[form];
  const w = Math.max(least, Math.min(wide, cols, p.w + sx));
  const h = Math.max(least, Math.min(high, p.h + sy));
  if (w === p.w && h === p.h) return undefined;
  return { x: Math.max(0, Math.min(p.x, cols - w)), y: p.y, w, h };
}

interface Drag {
  id: number;
  kind: "move" | "resize";
  base: Layout;
  from: Place;
  at: Place;
  layout: Layout;
  rect: { left: number; top: number; width: number; height: number };
  dx: number;
  dy: number;
  frame?: { left: number; top: number; width: number; height: number };
}

export function CanvasView({ lang, person, canvases, packages, form, arranging, arrangeFrom, onArrange, ui, ring, onCustomising, paused }: {
  lang: Lang;
  person?: string | null;
  canvases: Canvases; packages: Package[];
  form: Form;
  arranging: boolean;
  arrangeFrom?: number;
  onArrange: (on: boolean, from?: number) => void; ui: CanvasUi;
  ring?: number;
  onCustomising?: (on: boolean) => void;
  paused?: boolean;
}) {
  const w = CANVAS_WORDS[lang];
  const aw = w.arranging;
  const { client, accounts, actions, operations, listsProblem, away, gallery, zone } = useLive();
  const surface = useSurface();
  const icon = (source: string) => client.galleryIcon(gallery.answer?.index, source);
  const words = widgetWords(w);
  const listed = actions !== undefined && !listsProblem;
  const announce = useAnnounce();
  const now = useMinute();
  const { cv, read } = canvases;
  const asksSomewhere = (read?.placements ?? []).some((p) => p.tile.problem?.outcome?.kind === "read failed" && p.tile.problem.outcome.reason === "mcp asks");
  const galleryServers = useRead((c) => (asksSomewhere ? c.engine<Catalogue>("GET", `/catalogue?language=${encodeURIComponent(lang)}`) : Promise.resolve(undefined)),
    [lang, asksSomewhere], ["catalogue", "mcp"]).data?.mcpServers;
  const shownTasks = [...new Set((read?.placements ?? []).flatMap((p) => (p.tile.task ? [p.tile.task] : [])))].sort().join("\n");
  const withdrawn = withdrawnOf(gallery.answer?.index);
  const withdrawnKey = [...withdrawn.keys()].sort().join("\n");
  const shownTiles = [...new Set((read?.placements ?? []).map((p) => p.tile.id))].sort().join(",");
  const origins = useRead((c) => (withdrawnKey ? canvasCommands(c).tiles().then((list) => new Map<number, Origin>(list.map((t) => [t.id, t.origin]))) : Promise.resolve(new Map<number, Origin>())),
    [withdrawnKey, shownTiles], read ? [`canvas:${read.canvas.id}`] : []);
  const everyRead = useRead((c) => c.assistant<{ tasks: { name: string; when: "by hand" | { rrule: string } }[] }>("task.list")
    .then(({ tasks }) => new Map(tasks.map((t) => [t.name, everyOf(t.when)]))), [shownTasks], []);
  const waiting = useAsking();
  const [screen, chatId] = useRoute();
  const askedHere = new Set(screen === "chat" && chatId !== "all" && waitsIn(waiting, chatId ? Number(chatId) : undefined) ? waiting.items.map((i) => i.placement) : []);
  const grid = useRef<HTMLDivElement>(null);
  const cols = GRID.columns[form];

  const [m, setM] = useState<Measure>();
  useLayoutEffect(() => {
    const g = grid.current, stage = g?.closest<HTMLElement>(".cv-stage");
    if (!g || !stage) return;
    const again = () => setM((old) => {
      const next = measure(form, stage, g);
      return old && (Object.keys(next) as (keyof Measure)[]).every((k) => Math.abs(next[k] - old[k]) < 0.5) ? old : next;
    });
    again();
    const watch = new ResizeObserver(again);
    watch.observe(stage);
    return () => watch.disconnect();
  }, [form, read !== undefined]);

  const [mine, setMine] = useState<Record<number, { look: string; since: number }>>({});
  const [pending, setPending] = useState<{ form: Form; layout: Layout; since: number; answered: boolean }>();
  const asked = useRef(0);
  const [taken, setTaken] = useState<Set<number>>(new Set());
  const [leaving, setLeaving] = useState<Drawn[]>([]);
  const seen = useRef<{ canvas?: number; ids: Set<number> }>({ ids: new Set() });
  const prevRead = useRef<CanvasRead>(undefined);
  const [landed, setLanded] = useState<Set<number>>(new Set());
  useEffect(() => {
    if (!read) return;
    const ids = new Set(read.placements.map((p) => p.id));
    const before = seen.current;
    if (before.canvas === read.canvas.id) {
      setLanded(new Set([...ids].filter((id) => !before.ids.has(id))));
      setLeaving((old) => [...old.filter((p) => !ids.has(p.id)), ...(prevRead.current?.placements ?? []).filter((p) => !ids.has(p.id) && !old.some((o) => o.id === p.id))]);
    } else {
      setLeaving([]);
      setPending(undefined);
    }
    seen.current = { canvas: read.canvas.id, ids };
    prevRead.current = read;
    setMine((old) => Object.fromEntries(Object.entries(old).filter(([id, c]) => {
      const p = read.placements.find((x) => x.id === Number(id));
      return p && Date.now() - c.since < 4000 && p.look !== c.look;
    })));
    setPending((old) => {
      if (!old?.answered) return old;
      const same = read.placements.every((p) => { const q = old.layout.get(p.id); return !q || (q.x === p.places[old.form].x && q.y === p.places[old.form].y && q.w === p.places[old.form].w && q.h === p.places[old.form].h); });
      return same || Date.now() - old.since > 4000 ? undefined : old;
    });
    setTaken((t) => new Set([...t].filter((id) => ids.has(id))));
  }, [read]);
  useEffect(() => {
    if (!leaving.length) return;
    const t = setTimeout(() => setLeaving([]), 400);
    return () => clearTimeout(t);
  }, [leaving]);
  useEffect(() => {
    if (!pending?.answered) return;
    const t = setTimeout(() => setPending((p) => (p === pending ? undefined : p)), Math.max(0, pending.since + 4050 - Date.now()));
    return () => clearTimeout(t);
  }, [pending]);

  const queue = useRef(Promise.resolve());
  const send = (change: () => Promise<unknown>, undo: () => void) => {
    queue.current = queue.current.then(change).then(() => canvases.again(), (error) => {
      undo();
      ui.toast(w.failed(message(error)));
    });
  };

  const placements: Drawn[] = (read?.placements ?? []).map((p) => ({ ...p, ...(mine[p.id] ? { look: mine[p.id]!.look } : {}) }));
  const live = placements.filter((p) => !taken.has(p.id));
  const around = aroundOn(read?.canvas.name ?? "", placements, live, { lang, person, away, packages, accounts });
  const textOf = (tile: DrawnTile): TextContext => ({ lang, now, at: tile.at, ...around });
  const [editing, setEditing] = useState<{ p: Drawn; given: TileGiven }>();
  const edit = (p: Drawn) => void cv.tiles().then((list) => {
    const given = list.find((t) => t.id === p.tile.id);
    if (given) setEditing({ p, given: { task: given.task, view: given.view, ...(given.kind ? { kind: given.kind } : {}) } });
  }, (error) => ui.toast(w.failed(message(error))));
  const accountsOf = new Map<string, Set<string>>();
  for (const s of placements.flatMap((p) => p.tile.source)) if (s.source) accountsOf.set(s.source, (accountsOf.get(s.source) ?? new Set()).add(s.account));
  const several = new Set([...accountsOf].filter(([, a]) => a.size > 1).map(([source]) => source));

  const [drag, setDrag] = useState<Drag>();
  const [custom, setCustom] = useState<{ id: number; draft: Draft }>();
  const drawnLayout = (): Layout => new Map(live.map((p) => [p.id, (pending?.form === form ? pending.layout.get(p.id) : undefined) ?? p.places[form]]));
  const layout = drag?.layout ?? (custom?.draft.size ? resolve(form, drawnLayout(), custom.id, custom.draft.size) : drawnLayout());
  const placeOf = (p: Drawn) => layout.get(p.id) ?? p.places[form];

  const commit = (p: Drawn, to: Place, base: Layout = drawnLayout()) => {
    const from = base.get(p.id);
    if (from && from.x === to.x && from.y === to.y && from.w === to.w && from.h === to.h) return;
    const n = ++asked.current;
    const f = form;
    setPending({ form: f, layout: resolve(f, base, p.id, to), since: Date.now(), answered: false });
    const name = tileName(p.tile, packages, w, accounts);
    announce(from && (from.w !== to.w || from.h !== to.h) ? aw.sized(name, sizeWords(aw, f, to)) : aw.moved(name, to.x, to.y));
    queue.current = queue.current.then(() => cv.place(p.id, f, to)).then((answer) => {
      if (n === asked.current) setPending({ form: f, layout: new Map(answer.layout.map(({ id, ...q }) => [id, q])), since: Date.now(), answered: true });
      canvases.again();
    }, (error) => {
      if (n === asked.current) setPending(undefined);
      ui.toast(w.failed(message(error)));
    });
  };

  const tidyUp = () => {
    if (!read) return;
    const n = ++asked.current;
    const f = form;
    setPending({ form: f, layout: tidy(f, drawnLayout()), since: Date.now(), answered: false });
    announce(aw.tidied);
    queue.current = queue.current.then(() => cv.tidy(read.canvas.id, f)).then((answer) => {
      if (n === asked.current) setPending({ form: f, layout: new Map(answer.layout.map(({ id, ...q }) => [id, q])), since: Date.now(), answered: true });
      canvases.again();
    }, (error) => {
      if (n === asked.current) setPending(undefined);
      ui.toast(w.failed(message(error)));
    });
  };

  const dragRef = useRef<Drag>(undefined);
  dragRef.current = drag;
  const dropped = useRef(0);
  const touched = useRef(0);
  const menuAt = useRef<(p: Drawn, tile: HTMLElement, at?: { x: number; y: number; clear?: number }, item?: string) => void>(() => {});
  const startPointer = (p: Drawn, grip: boolean) => (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || dragRef.current || !m || !read) return;
    const touch = e.pointerType === "touch";
    const own = !grip && (e.target as HTMLElement).closest("button, a, input, .tile-grip") !== null;
    if (own && (!touch || arranging || (e.target as HTMLElement).closest("input, .tile-grip, .tile-more, .tile-x"))) return;
    if (document.querySelector(".cv-dock.open, .tip, dialog[open], .big-sheet:not(.out), .cust")) return;
    if (touch) touched.current = Date.now();
    const tile = e.currentTarget.closest<HTMLElement>(".tile")!;
    const item = itemAt(e.target);
    const g = grid.current!, stage = g.closest<HTMLElement>(".cv-stage")!;
    const start = { x: e.clientX, y: e.clientY, scroll: stage.scrollTop };
    const id = e.pointerId;
    let live = false;
    let held = false;
    let last = { x: e.clientX, y: e.clientY };
    let hold: ReturnType<typeof setTimeout> | undefined;
    let raf = 0;
    const base = drawnLayout();
    const from = base.get(p.id)!;
    const rect = { left: tile.offsetLeft, top: tile.offsetTop, width: tile.offsetWidth, height: tile.offsetHeight };
    const offset = { x: e.clientX - tile.getBoundingClientRect().left, y: e.clientY - tile.getBoundingClientRect().top };
    const update = () => {
      const gr = g.getBoundingClientRect();
      const scrolled = stage.scrollTop - start.scroll;
      if (grip) {
        const width = Math.max(48, rect.width + last.x - start.x), height = Math.max(48, rect.height + last.y - start.y + scrolled);
        const at = { ...from, ...freeSize(form, m, from, width, height) };
        setDrag((d) => d && { ...d, at, layout: d.at.w === at.w && d.at.h === at.h ? d.layout : resolve(form, base, p.id, at), frame: { left: rect.left, top: rect.top, width, height } });
      } else {
        const left = last.x - offset.x - gr.left, top = last.y - offset.y - gr.top;
        const at = { ...from, x: Math.max(0, Math.min(cols - from.w, Math.round(left / (m.cw + m.gap)))), y: nearestRow(form, m, top) };
        setDrag((d) => d && { ...d, at, layout: d.at.x === at.x && d.at.y === at.y ? d.layout : resolve(form, base, p.id, at), dx: last.x - start.x, dy: last.y - start.y + scrolled });
      }
    };
    const edge = () => {
      cancelAnimationFrame(raf);
      const sr = stage.getBoundingClientRect(), near = 70;
      const v = last.y < sr.top + near ? -(sr.top + near - last.y) / 4 : last.y > sr.bottom - near ? (last.y - (sr.bottom - near)) / 4 : 0;
      if (!v || !live) return;
      const tick = () => {
        stage.scrollTop += v;
        update();
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    };
    const begin = () => {
      clearTimeout(hold);
      live = true;
      if (touch && !arranging) onArrange(true, p.id);
      try { tile.setPointerCapture(id); } catch {}
      document.body.classList.add("cv-dragging");
      if (touch) navigator.vibrate?.(8);
      setDrag({ id: p.id, kind: grip ? "resize" : "move", base, from, at: from, layout: base, rect, dx: 0, dy: 0 });
      update();
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      const dx = ev.clientX - start.x, dy = ev.clientY - start.y;
      last = { x: ev.clientX, y: ev.clientY };
      if (!live) {
        if (held) {
          if (Math.hypot(dx, dy) <= 8) return;
          held = false;
          ui.closeMenu();
          begin();
          return;
        }
        if (touch) return Math.hypot(dx, dy) > 10 ? stop() : undefined;
        if (Math.hypot(dx, dy) > 6) begin();
        return;
      }
      update();
      edge();
    };
    // A finger's moves go to what it pressed, also once that is drawn anew and no longer on the page, where the
    // document does not hear them.
    const noScroll = (ev: TouchEvent) => (live || held) && ev.preventDefault();
    const quietEnd = () => {
      const end = (ev: Event) => {
        pressed.removeEventListener("touchend", end);
        pressed.removeEventListener("touchcancel", end);
        if (ev.type === "touchend" && ev.cancelable) ev.preventDefault();
      };
      pressed.addEventListener("touchend", end, { passive: false });
      pressed.addEventListener("touchcancel", end);
    };
    const pressed = e.target as EventTarget;
    const stop = () => {
      clearTimeout(hold);
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      document.removeEventListener("touchmove", noScroll);
      pressed.removeEventListener("touchmove", noScroll as EventListener);
      document.body.classList.remove("cv-dragging");
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return;
      stop();
      const d = dragRef.current;
      if (!live || !d) {
        setDrag(undefined);
        if (held) dropped.current = Date.now();
        else if (arranging && !grip && ev.type === "pointerup") {
          if (touch) quietEnd();
          menuAt.current(p, tile, { x: ev.clientX, y: ev.clientY, clear: touch ? 14 : 0 });
        }
        return;
      }
      if (d.kind === "move") flipFrom.current.set(d.id, { left: d.rect.left + d.dx, top: d.rect.top + d.dy, width: d.rect.width, height: d.rect.height });
      dragRef.current = undefined;
      setDrag(undefined);
      dropped.current = Date.now();
      commit(p, d.at, d.base);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
    document.addEventListener("touchmove", noScroll, { passive: false });
    pressed.addEventListener("touchmove", noScroll as EventListener, { passive: false });
    if (grip) {
      e.preventDefault();
      e.stopPropagation();
      begin();
    } else if (touch) {
      hold = arranging ? setTimeout(begin, 220) : setTimeout(() => {
        held = true;
        navigator.vibrate?.(8);
        quietEnd();
        menuAt.current(p, tile, { ...last, clear: 14 }, item);
      }, 480);
    }
  };
  useEffect(() => {
    const on = (e: MouseEvent) => {
      if (Date.now() - dropped.current < 350) (e.stopPropagation(), e.preventDefault());
    };
    window.addEventListener("click", on, true);
    return () => window.removeEventListener("click", on, true);
  }, []);

  const rects = useRef(new Map<number, { left: number; top: number; width: number; height: number; at: string }>());
  const flipFrom = useRef(new Map<number, { left: number; top: number; width: number; height: number }>());
  const flipOf = useRef<string>(undefined);
  useLayoutEffect(() => {
    const g = grid.current;
    if (!g) return;
    const of = `${read?.canvas.id} ${form}`;
    if (flipOf.current !== of) (rects.current.clear(), (flipOf.current = of));
    const next = new Map<number, { left: number; top: number; width: number; height: number; at: string }>();
    for (const el of g.querySelectorAll<HTMLElement>(":scope > .tile[data-placement]:not(.lifted), :scope > .arr-ph")) {
      const id = Number(el.dataset.placement);
      const r = { left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight, at: el.style.gridArea };
      next.set(id, r);
      const old = flipFrom.current.get(id) ?? rects.current.get(id);
      const moved = flipFrom.current.has(id) || (old && "at" in old && old.at !== r.at);
      if (old && moved && r.width && old.width && !reducedMotion()) {
        const dx = old.left - r.left, dy = old.top - r.top, resized = Math.abs(old.width - r.width) > 0.5 || Math.abs(old.height - r.height) > 0.5;
        const ease = { duration: 260, easing: "cubic-bezier(.2, .7, .2, 1)" };
        if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], ease);
        if (resized && !el.classList.contains("sizing")) el.querySelector(":scope > .body")?.animate([{ opacity: 0, offset: 0 }], { duration: 180, easing: "ease-out" });
      }
    }
    flipFrom.current.clear();
    rects.current = next;
  });

  const [settled, setSettled] = useState<number>();
  const ringHere = ring !== undefined && read?.placements.some((p) => p.id === ring);
  useEffect(() => {
    if (!ringHere) return;
    const stage = grid.current?.closest<HTMLElement>(".cv-stage");
    const tile = grid.current?.querySelector(`.tile[data-placement="${ring}"]`);
    if (stage && tile) {
      const s = stage.getBoundingClientRect(), r = tile.getBoundingClientRect();
      const by = r.bottom > s.bottom - 24 ? r.bottom - s.bottom + 120 : r.top < s.top ? r.top - s.top - 24 : 0;
      if (by) stage.scrollBy({ top: by, behavior: reducedMotion() ? "auto" : "smooth" });
    }
    const t = setTimeout(() => setSettled(ring), 80);
    return () => clearTimeout(t);
  }, [ringHere, ring]);

  const undoing = (canvas: number, gone: Taken[], thrownAway: number[]) => () =>
    void putBack(client, canvas, gone, thrownAway).then(() => canvases.again(), (error) => ui.toast(w.failed(message(error))));
  const takenOf = (listed: TileListed[]) => (p: Drawn): Taken => ({ placement: p.id, places: p.places, look: p.look, tile: p.tile.id!, given: givenText(p.tile, listed) });
  const takeOff = (p: Drawn) => {
    const name = tileName(p.tile, packages, w, accounts);
    setTaken((t) => new Set(t).add(p.id));
    const gone: Taken[] = [];
    const text = p.tile.kind === "text" && p.tile.task === null;
    queue.current = queue.current.then(async () => {
      gone.push(takenOf(text ? await cv.tiles() : [])(p));
      return cv.removePlacement(p.id);
    }).then(({ thrownAway }) => {
      canvases.again();
      ui.toast(thrownAway ? w.textOff : w.takenOff(name), undoing(p.canvas, gone, thrownAway ? [p.tile.id!] : []));
    }, (error) => {
      setTaken((t) => new Set([...t].filter((id) => id !== p.id)));
      ui.toast(w.failed(message(error)));
    });
  };
  const removeAll = async () => {
    if (!read || !live.length) return;
    const canvas = read.canvas;
    let listed: TileListed[];
    let paused: string[];
    try {
      [listed, { tasksOff: paused }] = await Promise.all([cv.tiles(), cv.clear(canvas.id, true)]);
    } catch (error) {
      return ui.toast(w.failed(message(error)));
    }
    const its = live;
    if (!(await ui.confirm({ title: aw.allAsk.title(canvas.name), body: aw.allAsk.body(paused), yes: aw.allAsk.yes, no: aw.allAsk.no }))) return;
    setTaken(new Set(its.map((p) => p.id)));
    const gone = its.map(takenOf(listed));
    queue.current = queue.current.then(() => cv.clear(canvas.id)).then(({ thrownAway }) => {
      canvases.again();
      ui.toast(aw.allDone, undoing(canvas.id, gone, thrownAway));
    }, (error) => {
      setTaken(new Set());
      ui.toast(w.failed(message(error)));
    });
  };
  const addMenu = (from: HTMLElement) => ui.menu(aw.add, from, [
    { label: aw.fromDiscover, icon: UI_ICON.discover, run: () => void (location.hash = "#/ideas") },
    { label: aw.fromLibrary, icon: UI_ICON.library, run: () => void (location.hash = "#/library") },
    { label: aw.withAssistant, icon: UI_ICON.build, run: () => (onArrange(false), void (location.hash = "#/chat")) },
  ]);

  const keys = (p: Drawn) => (e: KeyboardEvent<HTMLElement>) => {
    if (!arranging || e.target !== e.currentTarget || drag) return;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      const list = [...grid.current!.querySelectorAll<HTMLElement>(":scope > .tile[tabindex]")];
      const i = list.indexOf(e.currentTarget);
      (list[i + 1] ?? list[i - 1])?.focus({ preventScroll: true });
      return void takeOff(p);
    }
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    const [sx, sy] = step as [number, number];
    const el = e.currentTarget;
    const base = drawnLayout();
    const { x, y, w: pw, h: ph } = base.get(p.id)!;
    let to = { x: Math.max(0, Math.min(cols - pw, x + sx)), y: Math.max(0, y + sy), w: pw, h: ph };
    if (e.shiftKey) {
      const next = shiftSize(form, { x, y, w: pw, h: ph }, sx, sy);
      if (!next) return;
      to = next;
    }
    commit(p, to, base);
    requestAnimationFrame(() => el.scrollIntoView({ block: "nearest" }));
  };

  const open = (p: Drawn, item?: string) => {
    const over = item !== undefined && matchMedia("(max-width: 820px)").matches;
    if (over) location.hash = openAddress(p.tile.id!);
    location.hash = openAddress(p.tile.id!, item);
    if (over) history.replaceState({ overList: true }, "");
  };
  const runTask = (task: string, name: string, update = false) => {
    announce(w.tile.asked(name));
    void (update ? client.engine("GET", `/catalogue?language=${encodeURIComponent(lang)}`) : Promise.resolve())
      .then(() => client.assistant("task.run", { name: task }))
      .then(() => canvases.again(), (error) => ui.toast(w.failed(message(error))));
  };
  const allowReads = (account: string, task: string, name: string) =>
    void client.engine("PUT", `/accounts/${encodeURIComponent(account)}/read-questions`, { allowed: true })
      .then(() => runTask(task, name), (error) => ui.toast(w.failed(message(error))));
  const switchOn = (task: string) =>
    void client.assistant("task.on", { name: task }).then(() => canvases.again(), (error) => ui.toast(w.failed(message(error))));
  const [asking, setAsking] = useState(false);
  const askAbout = async (p: Drawn, name: string, trouble: TroubleAt, source: string, canvas: { id: number; name: string }) => {
    const says = w.trouble[trouble.kind].ask?.says;
    if (!says || asking) return;
    setAsking(true);
    try {
      const text = OPEN_WORDS[lang].customise.askAbout(name, p.tile.id!, canvas.name, says(source));
      const started = (await client.assistant<{ conversation: { id: number } }>("conversation.start", { title: titleFrom(text) })).conversation.id;
      await client.assistant("conversation.send", { id: started, text, canvas: canvas.id, timeZone: zone });
      location.hash = `#/chat/${started}`;
    } catch (error) {
      ui.toast(w.failed(message(error)));
    } finally {
      setAsking(false);
    }
  };
  const pressed = useRef(new Map<string, { run?: number }>());
  const act = (task: string, name: string) => {
    if (pressed.current.has(task)) return;
    announce(w.tile.asked(name));
    const press: { run?: number } = {};
    pressed.current.set(task, press);
    void client.assistant<{ run: number }>("task.run", { name: task, started: true }).then((answer) => {
      press.run = answer.run;
      canvases.again();
    }, (error) => {
      if (pressed.current.get(task) === press) pressed.current.delete(task);
      ui.toast(w.failed(message(error)));
    });
  };
  useEffect(() => {
    for (const [task, { run }] of pressed.current) {
      if (run === undefined) continue;
      const its = placements.filter((p) => p.tile.task === task);
      const card = its.find((p) => p.tile.approval?.run === run && hasButton(p.tile.view))?.tile.approval;
      if (card) ui.approve(card.action);
      if (card || its.some((p) => (p.tile.last?.run ?? 0) >= run)) pressed.current.delete(task);
    }
  });
  const style = (p: Drawn, look: string) => {
    const was = p.look;
    setMine((old) => ({ ...old, [p.id]: { look, since: Date.now() } }));
    send(() => cv.stylePlacement(p.id, look), () => setMine((old) => ({ ...old, [p.id]: { look: was, since: Date.now() } })));
  };
  const sizes = (p: Drawn, from: HTMLElement, where?: { x: number; y: number; clear?: number }) => {
    const at = placeOf(p);
    const now = sizeOf(form, at);
    ui.menu(aw.size, from, SIZES.map((size) => ({
      label: aw.sizes[size], icon: now === size ? UI_ICON.check : "", checked: now === size,
      run: () => {
        const cells = CELLS[size][form];
        if (now !== size) commit(p, { x: Math.max(0, Math.min(at.x, cols - cells.w)), y: at.y, ...cells });
      },
    })), where);
  };
  const menuOf = (p: Drawn, from: HTMLElement, where?: { x: number; y: number; clear?: number }, item?: string) => {
    const name = tileName(p.tile, packages, w, accounts);
    const aside = item !== undefined && p.tile.aside && !p.tile.aside.typed ? p.tile.aside : undefined;
    const task = p.tile.task;
    const look = lookOf(p.look);
    const text = p.tile.kind === "text";
    const named = sizeOf(form, placeOf(p));
    const first: PopItem[] = [
      ...(aside ? [{ label: aside.verb, icon: UI_ICON.check, sep: true, run: () => void setAside(p.tile, item!) }] : []),
      { label: w.tile.askAssistant, icon: UI_ICON.spark, sep: true, run: () => askAssistant(p, name) },
      ...(opensNow(p) ? [{ label: w.tile.showAll, icon: UI_ICON.expand, run: () => open(p) }] : []),
      ...(text ? [{ label: w.text.edit, icon: UI_ICON.text, run: () => edit(p) }] : []),
      ...(text && takesGone(p.tile, textOf(p.tile)) ? [{ label: w.text.gone, icon: UI_ICON.where, className: "note", run: () => edit(p) }] : []),
      ...(task ? [
        { label: w.tile.refresh, icon: UI_ICON.refresh, run: () => runTask(task, name) },
        { label: w.tile.openTask, icon: UI_ICON.task, run: () => void (location.hash = `#/tasks/${encodeURIComponent(task)}`) },
        { label: WHERE_WORDS[lang].more, icon: UI_ICON.where, run: () => void (location.hash = `#/where/${p.tile.id}`) },
      ] : []),
    ];
    const then: PopItem[] = [
      ...(!text ? [{ label: OPEN_WORDS[lang].customise.menu, icon: UI_ICON.palette, run: () => customise(p) }] : []),
      ...(!arranging ? [{ label: w.tile.arrange, icon: UI_ICON.arrange, run: () => onArrange(true, p.id) }] : []),
      { label: aw.size, value: named ? aw.sizes[named] : aw.cells(placeOf(p).w, placeOf(p).h), icon: UI_ICON.expand, run: () => sizes(p, from, where) },
    ];
    if (first.length) then[0] = { ...then[0]!, sep: true };
    ui.menu(w.tile.more(name), from, [
      ...first,
      ...then,
      { label: aw.look, icon: "", sep: true, run: () => {}, choice: LOOKS.map((l) => ({ label: aw.looks[l], checked: look === l, run: () => void (look !== l && style(p, l)) })) },
      { label: w.tile.takeOff, icon: UI_ICON.remove, run: () => void takeOff(p), sep: true, danger: true },
    ], where);
  };
  const setAside = async (tile: DrawnTile, item: string) => {
    if (tile.id === undefined) return;
    if (await asideItem((command, input) => client.assistant(command, input), ui, tile.id, item, (error) => message(error, lang))) canvases.again();
  };
  const askAssistant = (p: Drawn, name: string) => {
    const [screen, id] = location.hash.replace(/^#\/?/, "").split("/");
    const open = screen === "chat" && id !== "all" ? (id ? Number(id) : "new") : undefined;
    chips.add(askedOf(p, name), open ?? "new");
    chips.holdKeyboard();
    if (open === undefined) location.hash = "#/chat";
  };
  const shownNow = useRef({ placements, around });
  shownNow.current = { placements, around };
  const askedOf = (p: Drawn, name: string, elsewhere?: { canvas: string; around: Around }): Asked => {
    const on = elsewhere ?? { canvas: read!.canvas.name, around };
    const el = grid.current?.querySelector<HTMLElement>(`.tile[data-placement="${p.id}"]`);
    const cells = p.places[form];
    const r = el?.getBoundingClientRect() ?? (m && cells ? { width: cells.w * m.cw + (cells.w - 1) * m.gap, height: cells.h * m.ch + (cells.h - 1) * m.gap } : undefined);
    return {
      tile: p.tile.id!, placement: p.id, name, canvas: on.canvas, drawn: p.tile, line: sourceLine(p.tile, packages, accounts), look: p.look,
      sources: p.tile.source.map((s) => [s.source && sourceName(packages, s.source, accounts), accounts.find((a) => a.id === s.account)?.name ?? s.name].filter(Boolean).join(", ")).filter(Boolean),
      size: { width: Math.round(r?.width || 200), height: Math.round(r?.height || 186) }, around: on.around,
      sizeNow: () => {
        const now = document.querySelector(`.cv-grid > .tile[data-placement="${p.id}"]`)?.getBoundingClientRect();
        return now ? { width: Math.round(now.width), height: Math.round(now.height) } : { width: Math.round(r?.width || 200), height: Math.round(r?.height || 186) };
      },
      write: () => {
        const here = elsewhere ? undefined : shownNow.current.placements.find((x) => x.id === p.id);
        const now = here ? { tile: here.tile, around: shownNow.current.around } : { tile: p.tile, around: on.around };
        return writtenLines(now.tile.view, { lang, at: now.tile.at, ...now.around, now: Date.now() });
      },
    };
  };
  const viaMcp = new Set(accounts.filter((a) => a.version === "mcp").map((a) => a.id));
  const mcpTasks = [...new Set(placements.flatMap((p) => (p.tile.task && p.tile.source.some((s) => viaMcp.has(s.account)) ? [p.tile.task] : [])))];
  const mcpRead = useRead((c) => Promise.all(mcpTasks.map((name) => c.assistant<TaskRead>("task.get", { name }).then((r) => [name, r] as const, () => [name, undefined] as const))),
    [mcpTasks.join("\n")], mcpTasks.map((name) => `task:${name}` as const));
  const heldSteps = new Map((mcpRead.data ?? []).flatMap(([name, r]) => {
    const step = stepsOf(r?.task.what).find((st) => {
      const account = accounts.find((a) => a.id === st.account);
      const op = account && operations.find((o) => o.source === account.source && o.id === st.operation);
      return !!account && !!op && isHeld(op, account);
    });
    return step ? [[name, step] as const] : [];
  }));
  const goneTasks = listed ? [...new Set(placements.flatMap((p) => (p.tile.task && isGone(p.tile, accounts, listed) ? [p.tile.task] : [])))] : [];
  const goneRead = useRead((c) => Promise.all(goneTasks.map((name) => c.assistant<TaskRead>("task.get", { name }).then((r) => [name, r] as const, () => [name, undefined] as const)))
    .then((pairs) => new Map(pairs)), [goneTasks.join("\n")], goneTasks.map((name) => `task:${name}` as const));
  const { ask: askFlows, consent } = useFlowConsent(lang);
  const [reconnecting, setReconnecting] = useState<string>();
  const offerOf = (p: Drawn): Offer | undefined => {
    const name = p.tile.task;
    const from = goneAccount(p.tile, accounts);
    const now = name ? goneRead.data?.get(name) : undefined;
    if (!name || !from || !now || unknownSource.has(name)) return undefined;
    const can = candidatesFor(now.task, from, accounts, operations, p.tile.source.find((s) => s.account === from)?.source);
    if (!can.length) return undefined;
    const sources = new Set(can.map((a) => a.source));
    const rw = w.reconnect;
    const choose = (from_: HTMLElement) => ui.menu(rw.which, from_, can.map((a) => ({ label: rw.useAccount(a.name), icon: UI_ICON.link, run: () => void reconnect(now, from, a) })));
    return {
      title: p.tile.at === null && p.tile.run === null ? rw.ready(sourceName(packages, can[0]!.source)) : sources.size === 1 ? rw.title(sourceName(packages, can[0]!.source)) : rw.titleAny,
      text: can.length === 1 ? rw.one(can[0]!.name) : rw.several,
      act: reconnecting === name ? rw.using : can.length === 1 ? rw.use : rw.choose,
      short: reconnecting === name ? rw.using : can.length === 1 ? rw.use : rw.chooseShort,
      busy: reconnecting === name,
      run: (el, named) => (can.length === 1 && named ? void reconnect(now, from, can[0]!) : choose(el)),
    };
  };
  const reconnect = async (now: TaskRead, from: string, to: Account) => {
    const name = now.task.name;
    setReconnecting(name);
    const flowsOf = async () => {
      const flows = (await client.assistant<{ flows: Flow[] }>("task.flows", { task: moved(now.task, from, to.id) })).flows;
      return flows.length && !sameFlows(flows, now.flows) ? flows : [];
    };
    try {
      await askFlows({
        flows: await flowsOf(), read: flowsOf, accept: "accept",
        send: (flows) => client.assistant("task.reconnect", { name, from, to: to.id, ...(flows.length ? { flows } : {}) }),
        done: () => ui.toast(w.reconnect.done(to.name)),
      });
    } catch (error) {
      if (error instanceof FrontDoorError && error.coded?.code === "source unknown") unknownSource.add(name);
      ui.toast(w.failed(message(error)));
    } finally {
      setReconnecting(undefined);
      canvases.again();
    }
  };
  useEffect(() => chips.drawsChips(async (tile) => {
    const p = placements.find((x) => x.tile.id === tile);
    if (p) return askedOf(p, tileName(p.tile, packages, w, accounts));
    const on = (await cv.tiles()).find((t) => t.id === tile)?.canvases[0];
    if (on === undefined) return undefined;
    const there = await cv.get(on);
    const q = there.placements.find((x) => x.tile.id === tile);
    return q && askedOf(q, tileName(q.tile, packages, w, accounts),
      { canvas: there.canvas.name, around: aroundOn(there.canvas.name, there.placements, there.placements, { lang, person, packages, accounts }) });
  }));
  const more = (p: Drawn) => (e: ReactMouseEvent<HTMLButtonElement>) => menuOf(p, e.currentTarget);
  const menuFrom = (tile: HTMLElement) => tile.querySelector<HTMLElement>(":scope > .tile-more") ?? tile;
  menuAt.current = (p, tile, at, item) => menuOf(p, tile, at, item);
  const context = (p: Drawn) => (e: ReactMouseEvent<HTMLElement>) => {
    // A browser that does not say the pointer's kind skips this event for 1.5 s after a touch.
    e.preventDefault();
    const kind = (e.nativeEvent as Partial<PointerEvent>).pointerType;
    if (dragRef.current || (kind === undefined ? Date.now() - touched.current < 1500 : kind === "touch")) return;
    const tile = e.currentTarget;
    const r = tile.getBoundingClientRect();
    const byPointer = e.button === 2 || e.ctrlKey;
    menuOf(p, byPointer ? tile : menuFrom(tile), byPointer ? { x: e.clientX, y: e.clientY } : arranging ? { x: r.left + 16, y: r.top + 16 } : undefined, byPointer && !arranging ? itemAt(e.target) : undefined);
  };
  const menuKey = (p: Drawn) => (e: KeyboardEvent<HTMLElement>): boolean => {
    const asked = e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey) || (arranging && e.key === "Enter" && e.target === e.currentTarget);
    if (!asked || drag) return false;
    e.preventDefault();
    const tile = e.currentTarget;
    const r = tile.getBoundingClientRect();
    menuOf(p, menuFrom(tile), arranging ? { x: r.left + 16, y: r.top + 16 } : undefined);
    return true;
  };

  const opensNow = (p: Drawn) => (custom?.id === p.id && custom.draft.drawn ? false : p.tile.hasDetail);
  const customise = (p: Drawn) => {
    if (arranging) onArrange(false);
    flushSync(() => {
      setCustom({ id: p.id, draft: {} });
      onCustomising?.(true);
    });
    requestAnimationFrame(() => grid.current?.querySelector(`.tile[data-placement="${p.id}"]`)?.scrollIntoView({ block: form === "narrow" ? "start" : "nearest", behavior: reducedMotion() ? "auto" : "smooth" }));
  };
  useEffect(() => {
    if (arranging || (custom && !live.some((p) => p.id === custom.id))) setCustom(undefined);
  }, [arranging, read]);
  useEffect(() => {
    onCustomising?.(!!custom);
    return () => onCustomising?.(false);
  }, [!!custom]);
  const [shift, setShift] = useState(0);
  useLayoutEffect(() => {
    const el = custom && innerWidth > 820 ? grid.current?.querySelector<HTMLElement>(`.tile[data-placement="${custom.id}"]`) : undefined;
    if (!el) return void (shift && setShift(0));
    const r = el.getBoundingClientRect();
    const moved = parseFloat(getComputedStyle(grid.current!).translate) || 0;
    const room = innerWidth - 24 - 430 - 24;
    const next = Math.round(Math.max(0, Math.min(r.right - moved - room, r.left - moved - 24)));
    if (Math.abs(next - shift) > 1) setShift(next);
  });
  const closeCustom = (saved?: string) => {
    const id = custom?.id;
    setCustom(undefined);
    if (saved !== undefined) ui.toast(OPEN_WORDS[lang].customise.saved(saved || w.emptyTile));
    requestAnimationFrame(() => grid.current?.querySelector<HTMLElement>(`.tile[data-placement="${id}"] .tile-more`)?.focus({ preventScroll: true }));
  };

  useEffect(() => {
    if (!arranging) return;
    const from = arrangeFrom !== undefined ? grid.current?.querySelector<HTMLElement>(`.tile[data-placement="${arrangeFrom}"]`) : null;
    (from ?? document.getElementById("arr-done"))?.focus({ preventScroll: true });
  }, [arranging]);
  useEffect(() => {
    if (!arranging) return;
    const on = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && !document.querySelector("dialog[open], .pop, .tip")) onArrange(false);
    };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  }, [arranging]);

  if (!read) return null;
  const ink = isDark(read.canvas.text);
  const gridding = arranging || drag !== undefined;
  const shown = [...placements, ...leaving.filter((l) => !placements.some((p) => p.id === l.id))];
  const empty = counted(live).length === 0 && counted(leaving).length === 0;
  const emptyAt = (() => {
    const taken = [...layout.values()];
    const want = form === "wide" ? { w: 8, h: 3 } : { w: cols, h: 4 };
    return freeSpot(form, want.w, want.h, taken) ?? { x: 0, y: Math.max(0, ...taken.map((q) => q.y + q.h)), ...want };
  })();
  const bottom = Math.max(0, ...[...layout.values()].map((q) => q.y + q.h), empty ? emptyAt.y + emptyAt.h : 0);
  const rows = Math.max(m ? rowsIn(m) : 0, bottom + (drag ? 4 : 0));
  const reaches = m !== undefined && (cellTop(form, m, gridding ? rows : bottom) - m.gap > m.room + 0.5 || [...layout.values()].some((q) => underDock(form, m, q)));
  const dots: string[] = [];
  if (gridding && m) {
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        dots.push(`M${(cellLeft(m, i) - m.gap / 2).toFixed(1)} ${(cellTop(form, m, j) - m.gap / 2).toFixed(1)}h.01`);
      }
    }
  }
  const style0 = {
    "--cv-text": read.canvas.text, "--cols": cols,
    ...(m ? { "--ch": `${m.ch.toFixed(2)}px` } : {}),
  } as CSSProperties;
  return (
    <div className={`cv-tiles cv-grid form-${form} arrive${arranging ? " arranging" : ""}${gridding ? " gridding" : ""}${reaches ? " reaches" : ""}${ink ? " ink" : ""}${custom ? " customising" : ""}`} ref={grid} key={read.canvas.id}
      style={{ ...style0, ...(shift ? { translate: `${-shift}px 0` } : {}) }}>
      {gridding && m && (
        <svg className="arr-dots" aria-hidden="true" width="1" height="1"><path d={dots.join("")} /></svg>
      )}
      {empty && (
        <button type="button" className="cv-empty" style={{ gridArea: area(form, emptyAt) }} aria-haspopup="menu" onClick={(e) => addMenu(e.currentTarget)}>
          <Mark svg={UI_ICON.plus} /><span>{aw.empty}</span>
        </button>
      )}
      {shown.map((p, i) => {
        const gone = taken.has(p.id) || (leaving.some((l) => l.id === p.id) && !placements.some((x) => x.id === p.id));
        const lifted = drag?.id === p.id && drag.kind === "move";
        const sizing = drag?.id === p.id && drag.kind === "resize";
        const at = gone ? p.places[form] : placeOf(p);
        const cust = custom?.id === p.id ? custom.draft : undefined;
        const tile = cust ? { ...p.tile, ...(cust.label !== undefined ? { label: cust.label.trim() || undefined } : {}), ...(cust.drawn ? cust.drawn : {}) } as DrawnTile : p.tile;
        const name = tileName(p.tile, packages, w, accounts);
        const look = lookOf(cust?.look ?? p.look);
        const origin = p.tile.id === undefined ? undefined : origins.data?.get(p.tile.id);
        const out = origin?.from === "gallery" ? withdrawn.get(origin.widget) : undefined;
        const trouble = out !== undefined ? { kind: "withdrawn" as const } : troubleOf(tile, accounts, listed, heldSteps);
        const text = p.tile.kind === "text";
        const tokens = tokensOf(surface, look, read.canvas.text);
        const cls = ["tile", "vw", tokens.className, `look-${look}`, text && "is-text", opensNow(p) && !arranging && "opens",
          trouble && (trouble.kind === "did not finish" ? "has-strip" : "has-problem"), gone && "gone", lifted && "lifted", sizing && "sizing", landed.has(p.id) && "landed",
          ring === p.id && "lit", ring === p.id && settled === p.id && "settle", cust && "customised",
          askedHere.has(p.id) && "asked-about"].filter(Boolean).join(" ");
        const styleOf: CSSProperties = {
          ...({ "--i": i + 1 } as CSSProperties),
          ...(lifted
            ? { position: "absolute", left: drag.rect.left, top: drag.rect.top, width: drag.rect.width, height: drag.rect.height, translate: `${drag.dx}px ${drag.dy}px` }
            : { gridArea: area(form, at) }),
        };
        const busy = arranging || gone;
        return (
          <div key={p.id} className={cls} style={styleOf} data-placement={p.id} data-tile={p.tile.id}
            tabIndex={gone ? undefined : arranging ? 0 : -1} aria-label={arranging ? aw.tile(name, at.x, at.y, sizeWords(aw, form, at)) : undefined}
            aria-roledescription={arranging ? "widget" : undefined} aria-describedby={arranging ? "arr-keys" : undefined} role={arranging ? "group" : undefined}
            onPointerDown={gone ? undefined : startPointer(p, false)} onKeyDown={(e) => void (menuKey(p)(e) || keys(p)(e))} onContextMenu={gone ? undefined : context(p)}
            inert={gone || undefined}>
            {cust && <span className="cust-tag" aria-hidden="true">{OPEN_WORDS[lang].customise.preview(tileName(tile, packages, w, accounts))}</span>}
            <Widget tile={tile} tileId={p.tile.id} header={headerOf(tile, { packages, accounts, lang, now, icon, several, every: tile.task ? everyRead.data?.get(tile.task) : undefined })} lang={lang} now={now} timeZone={zone}
              text={textOf(p.tile)} words={words} ask={askOf(p.tile, w, actions, accounts, operations)} className={tokens.className}
              bare={text && look === "clear"} still={busy} paused={paused}
              onOpen={busy ? undefined : (item) => open(p, item)}
              onRun={busy || !p.tile.task ? undefined : () => act(p.tile.task!, name)}
              onReview={busy ? undefined : ui.approve}
              onLink={busy ? undefined : (href, host, from) => ui.menu(w.tile.link(host), from, [{ label: w.tile.link(host), icon: UI_ICON.external, run: () => void window.open(href, "_blank", "noopener,noreferrer") }])} />
            {trouble && out !== undefined && (
              <TroubleLayer w={w} trouble={trouble} source="" text={out} textLang={lang === "en" ? undefined : "en"} arranging={arranging} asking={asking} onRun={() => takeOff(p)} onAsk={() => {}} />
            )}
            {trouble && out === undefined && (() => {
              const source = trouble.source ? sourceName(packages, trouble.source, [...accounts, ...p.tile.source]) : w.aSource;
              const removed = trouble.kind === "source removed" || trouble.kind === "needs source";
              const text = trouble.kind === "only via browser" ? (trouble.operation && trouble.source ? w.onlyVia(titleOf(operations, trouble.source, trouble.operation)) : undefined)
                : trouble.kind === "only via mcp" ? (trouble.operation && trouble.source ? w.onlyViaMcp(titleOf(operations, trouble.source, trouble.operation)) : undefined)
                : !removed ? undefined : p.tile.task && unknownSource.has(p.tile.task) ? codeWords({ code: "source unknown" }, lang)
                : p.tile.paused === null ? w.reconnect.readsNothing : undefined;
              const onRun = () => (cust?.retry ? cust.retry() : trouble.on ? p.tile.task && switchOn(p.tile.task) : p.tile.task && runTask(p.tile.task, name, trouble.update));
              if (trouble.kind === "did not finish") {
                const asked = trouble.asks === undefined ? undefined : accounts.find((a) => a.id === trouble.asks);
                if (!asked || asked.readQuestions?.allowed) return <RefreshStrip w={w} arranging={arranging} onRun={onRun} />;
                const named = (asked.entry && galleryServers?.find((s) => s.id === asked.entry)?.name) || source;
                const question = asked.readQuestions?.question;
                const asks = { text: outsideOrg(question) ? w.readAsks.outside(named) : w.readAsks.any(named), ...(question ? { question: shownQuestion(question) } : {}) };
                return <RefreshStrip w={w} arranging={arranging} asks={asks} onRun={() => p.tile.task && allowReads(asked.id, p.tile.task, name)} />;
              }
              return <TroubleLayer w={w} trouble={trouble} source={source} text={text} offer={removed ? offerOf(p) : undefined} arranging={arranging} asking={asking}
                onRun={onRun} onAsk={() => void askAbout(p, name, trouble, source, read.canvas)} />;
            })()}
            {!arranging && (
              <button type="button" className="tile-more" aria-haspopup="menu" aria-label={w.tile.more(name)} onClick={more(p)}><Mark svg={UI_ICON.more} /></button>
            )}
            {arranging && (
              <button type="button" className="tile-x" aria-label={aw.remove(name)} title={aw.remove(name)} tabIndex={0} onClick={() => void takeOff(p)}>
                <Mark svg={UI_ICON.close} />
              </button>
            )}
            <span className="tile-grip" aria-hidden="true" onPointerDown={gone ? undefined : startPointer(p, true)} />
          </div>
        );
      })}
      {editing && (
        <EditText lang={lang} tile={editing.p.tile} given={editing.given} placement={editing.p.id} c={textOf(editing.p.tile)}
          others={live.filter((q) => q.id !== editing.p.id && q.tile.kind !== "text").map((q) => ({ id: q.id, tile: q.tile, name: tileName(q.tile, packages, w, accounts) }))}
          onSave={async (tile) => {
            await cv.editTile(editing.p.tile.id!, tile);
            canvases.again();
            setEditing(undefined);
          }}
          onClose={() => setEditing(undefined)} />
      )}
      {custom && (() => {
        const p = live.find((q) => q.id === custom.id);
        return p && <Customise key={p.id} lang={lang} tile={p.tile} look={lookOf(p.look)} at={drawnLayout().get(p.id) ?? p.places[form]} form={form}
          canvas={{ id: read.canvas.id, name: read.canvas.name }} draft={custom.draft} onDraft={(draft) => setCustom((c) => (c?.id === p.id ? { id: p.id, draft } : c))}
          onPlace={async (to) => {
            const answer = await cv.place(p.id, form, to);
            setPending({ form, layout: new Map(answer.layout.map(({ id, ...q }) => [id, q])), since: Date.now(), answered: true });
          }}
          onStyle={async (look) => {
            await cv.stylePlacement(p.id, look);
            setMine((old) => ({ ...old, [p.id]: { look, since: Date.now() } }));
          }}
          again={canvases.again} onClose={closeCustom} />;
      })()}
      {consent}
      {drag?.kind === "move" && <div className="arr-ph" aria-hidden="true" data-placement={drag.id} style={{ gridArea: area(form, drag.layout.get(drag.id) ?? drag.at) }} />}
      {gridding && <i className="arr-room" aria-hidden="true" style={{ gridArea: area(form, { x: 0, y: rows - 1, w: 1, h: 1 }) }} />}
      {drag?.frame && <div className="arr-frame" aria-hidden="true" style={drag.frame} />}
      {arranging && document.getElementById("cv") && createPortal(
        <div className="arr-bar yc-base" role="toolbar" aria-label={aw.bar(read.canvas.name)}>
          <span className="arr-hint">{matchMedia("(hover: none)").matches ? aw.hintTouch : aw.hint}</span>
          <button type="button" className="arr-add" aria-haspopup="menu" onClick={(e) => addMenu(e.currentTarget)}><Mark svg={UI_ICON.plus} /><span>{aw.add}</span></button>
          <button type="button" className="arr-tidy" title={aw.tidy} disabled={!live.length} onClick={tidyUp}><Mark svg={UI_ICON.tidy} /><span>{aw.tidy}</span></button>
          <button type="button" className="arr-all" aria-haspopup="dialog" disabled={!live.length} onClick={() => void removeAll()}>{aw.removeAll}</button>
          <button type="button" className="yc-btn yc-btn--light arr-done" id="arr-done" onClick={() => onArrange(false)}>
            <span className="yc-btn__label"><span>{w.done}</span><span aria-hidden="true">{w.done}</span></span>
          </button>
          <span className="yc-sr-only" id="arr-keys">{aw.help}</span>
        </div>,
        document.getElementById("cv")!,
      )}
    </div>
  );
}
