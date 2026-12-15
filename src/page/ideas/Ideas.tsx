import { Changed } from "../components/Changed.tsx";
import { type CSSProperties, type FormEvent, memo, useCallback, useContext, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Canvas, WidgetDerived } from "@yourcanvas/protocol/contracts/assistant-engine";
import { FrontDoorError } from "../../lib/errors.ts";
import type { Account, Catalogue, CatalogueEntry } from "@yourcanvas/protocol/contracts/connection-engine";
import { type GalleryAnswer, type GalleryLikes, type NewAccount, REPORT_REASONS, type ReportReason } from "../../lib/types.ts";
import { TileAlone } from "../canvas/CanvasView.tsx";
import { localeOf } from "../canvas/format.ts";
import { useAnnounce } from "../components/Announcer.tsx";
import { BigSheet, SheetLeaving } from "../components/BigSheet.tsx";
import { MADE_BY_WORDS, MadeBy, MadeByYC, type Maker } from "../components/MadeBy.tsx";
import { matches } from "../sources/catalogue.ts";
import { type Lang, LANGUAGES } from "../intro/language.ts";
import { reducedMotion } from "../intro/motion.ts";
import { Mark } from "../intro/placeholders.tsx";
import { photoUrl } from "../intro/wall.tsx";
import { serialOf, useLive, useRead } from "../live.tsx";
import { ALL } from "../../lib/reads.ts";
import { AddAccount, SignInLayer } from "../screens/Sources.tsx";
import { standingOf } from "../session.ts";
import { AccountSignIn, useMcpRecords } from "../sources/Versions.tsx";
import { UI_ICON } from "../shell/icons.ts";
import { sourceLink } from "../sources/List.tsx";
import { SOURCES_WORDS } from "../sources/words.ts";
import { capital, message } from "../words.ts";
import { Library, type LikedWidget } from "../library/Library.tsx";
import { LIBRARY_WORDS } from "../library/words.ts";
import { AccountWindow } from "../account/AccountWindow.tsx";
import { addWidget, knownNow, type Made, type Plan, type Progress, type Step, Stopped, stepsOf } from "./add.ts";
import { afterLike, type Asked, type Gated, type Heart, heartOf, heartsShown, signedOut, type Tapped, throughAccount } from "./likes.ts";
import type { Answer } from "@yourcanvas/protocol/widget";
import { SettingControl, type SettingShape } from "../canvas/SettingRows.tsx";
import { OPEN_WORDS } from "../canvas/open-words.ts";
import { isEmptySetting, settingValueWrong, type SettingValue, type TaskSetting } from "@yourcanvas/protocol/widget/settings";
import { carriedOver } from "@yourcanvas/protocol/widget/update";
import { keeperOf, type Previews, previewsFor } from "./previews.ts";
import { aboutOf, askedSettings, checkedOf, exampleOf, taskSettingsOf, filesOf, type GalleryChecks, GROUPS, groupsFor, type Group, inOrder, isBy, isShown, makerOf, needsSignIn, type Order, photoOf, readsOf, sampleClock, type Whom, type WidgetFile, withdrawnOf, wordsOf } from "./widgets.ts";
import { PopMenu } from "../shell/PopMenu.tsx";
import { createPortal } from "react-dom";
import { IDEAS_WORDS, type IdeasWords, oftenWords } from "./words.ts";
import { codeWords } from "../code-words.ts";
import { onAppLink } from "../mcp/app-link.ts";
import { canvasCommands } from "../../lib/canvases.ts";
import type { Client } from "../../lib/client.ts";
import type { TaskRead } from "../../lib/types.ts";

interface Adding {
  progress: Progress[];
  stopped?: Stopped;
  done?: boolean;
  kept: string[];
  made?: Made;
  replaces?: number;
}

interface Item {
  file: WidgetFile;
  derived: WidgetDerived;
  words: ReturnType<typeof wordsOf>;
}

export function Label({ text, icon }: { text: string; icon?: string }) {
  return (
    <span className="yc-btn__label">
      <span>{icon && <Mark svg={icon} />}<span className="yc-clip">{text}</span></span>
      <span aria-hidden="true">{icon && <Mark svg={icon} />}<span className="yc-clip">{text}</span></span>
    </span>
  );
}

function when(t: string, lang: Lang, w: IdeasWords): string {
  const d = new Date(t);
  const time = d.toLocaleTimeString(localeOf(lang), { hour: "2-digit", minute: "2-digit" });
  return new Date().toDateString() === d.toDateString() ? w.list.today(time) : w.list.at(d.toLocaleDateString(localeOf(lang), { day: "numeric", month: "long" }), time);
}

const UPDATING_MS = 1000;
const SLOW_MS = 3000;

function useGallery(): { answer?: GalleryAnswer; error?: string } {
  const { gallery, readGallery } = useLive();
  useEffect(() => void readGallery(), [readGallery]);
  return gallery;
}

export function useGalleryAppLinks(): void {
  useEffect(() => onAppLink("gallery", ({ widget }) => void (location.hash = `#/ideas/${widget}`)), []);
}

function useFor(on: boolean, ms: number): boolean {
  const [long, setLong] = useState(false);
  useEffect(() => {
    setLong(false);
    if (!on) return;
    const t = setTimeout(() => setLong(true), ms);
    return () => clearTimeout(t);
  }, [on, ms]);
  return on && long;
}

function useChecks(): GalleryChecks | undefined {
  const { follow, checks, readChecks } = useLive();
  useEffect(() => follow(["home"], (now) => now !== ALL && !now.has("gallery") && readChecks()), [follow, readChecks]);
  const failed = useRef(checks.failed);
  useEffect(() => void (failed.current && readChecks()), [readChecks]);
  return checks.now;
}

function useLikes(ask: (asked: Asked) => Promise<boolean>): {
  heart(id: string): Heart | undefined;
  answers: boolean;
  counted: boolean;
  readHere: boolean;
  tap(id: string, name: string): Promise<Gated>;
  report(id: string, name: string, reason: ReportReason): Promise<Gated>;
} {
  const { client, discover } = useLive();
  const [read, setRead] = useState<GalleryLikes | undefined>(discover.likes);
  useEffect(() => void (read && (discover.likes = read)), [discover, read]);
  const [going, setGoing] = useState<Record<string, Heart>>({});
  const busy = useRef(new Set<string>());
  const readNow = useRef(read);
  readNow.current = read;
  const changes = useRef(0);
  const gone = useRef(false);

  const [readHere, setReadHere] = useState(false);
  const readHereNow = useRef(readHere);
  readHereNow.current = readHere;
  const reread = useCallback(() => {
    const at = changes.current;
    client.galleryLikes().then((r) => gone.current || at !== changes.current || (setRead(r), setReadHere(true)),
      () => gone.current || at !== changes.current || readHereNow.current || setRead(undefined));
  }, [client]);
  useEffect(() => {
    gone.current = false;
    reread();
    return () => void (gone.current = true);
  }, [reread]);

  const heart = (id: string) => (heartsShown(read) ? heartOf(read, id, going[id]) : undefined);

  const like = async (id: string, liked?: boolean): Promise<Tapped> => {
    const now = readNow.current;
    if (!heartsShown(now)) return "refused";
    if (liked === undefined && signedOut(now)) return "sign in";
    if (busy.current.has(id)) return "busy";
    busy.current.add(id);
    const was = heartOf(now, id);
    const to = liked ?? !was.mine;
    if (to !== was.mine) setGoing((g) => ({ ...g, [id]: { mine: to, count: Math.max(0, was.count + (to ? 1 : -1)) } }));
    const settle = (next?: (r: GalleryLikes) => GalleryLikes) => {
      busy.current.delete(id);
      if (gone.current) return;
      if (next) setRead((r) => (r ? next(r) : r));
      setGoing(({ [id]: _, ...rest }) => rest);
    };
    try {
      const answer = await client.like(id, to);
      changes.current++;
      settle((r) => afterLike(r, answer));
      reread();
      return "done";
    } catch (error) {
      settle();
      if (error instanceof FrontDoorError && error.status === 409) {
        reread();
        return "sign in";
      }
      return "refused";
    }
  };

  const send = async (id: string, reason: ReportReason, checked = true): Promise<Tapped> => {
    if (checked && signedOut(readNow.current)) return "sign in";
    try {
      await client.report(id, reason);
      return "done";
    } catch (error) {
      if (error instanceof FrontDoorError && error.status === 409) {
        reread();
        return "sign in";
      }
      return "refused";
    }
  };

  const signIn = (asked: Asked) => ask(asked).then((signedIn) => (signedIn && reread(), signedIn));
  const tapNow = useRef<(id: string, name: string) => Promise<Gated>>(null!);
  tapNow.current = (id: string, name: string) => throughAccount(() => like(id), () => signIn({ kind: "like", name }), () => like(id, true));
  const tap = useCallback((id: string, name: string) => tapNow.current(id, name), []);
  const report = (id: string, name: string, reason: ReportReason) =>
    throughAccount(() => send(id, reason), () => signIn({ kind: "report", name }), () => send(id, reason, false));

  return { heart, tap, report, answers: !!read && read.mine !== null && read.problem === null, counted: heartsShown(read), readHere };
}

export function Ideas({ lang, side = "discover", cardId, replaces, libraryRoute = [], canvas, onClose, onPlaced, toast, appBehind }: {
  lang: Lang;
  side?: "discover" | "library";
  cardId?: string;
  replaces?: number;
  libraryRoute?: string[];
  canvas?: Canvas;
  onClose: () => void;
  onPlaced: () => void;
  toast: (text: string, action?: { label: string; run: () => void }) => void;
  appBehind?: { update?: () => void };
}) {
  const w = IDEAS_WORDS[lang];
  const live = useLive();
  const { client, packages, accounts, signIns } = live;
  const liveNow = useRef(live);
  liveNow.current = live;
  const mcp = useMcpRecords();
  const mcpNow = useRef(mcp);
  mcpNow.current = mcp;
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<Group | "all">("all");
  const [order, setOrder] = useState<Order>("likes");
  const [noSignIn, setNoSignIn] = useState(false);
  const [whom, setWhom] = useState<ReadonlySet<Whom>>(new Set());
  const [sortMenu, setSortMenu] = useState<HTMLElement>();
  const [added, setAdded] = useState<Record<string, number>>({});
  const [adding, setAdding] = useState<Record<string, Adding>>({});

  const gallery = useGallery();
  const [asked, setAsked] = useState<{ asked: Asked; resolve: (signedIn: boolean) => void }>();
  const leaving = useContext(SheetLeaving);
  const leavingNow = useRef(leaving);
  leavingNow.current = leaving;
  const likes = useLikes(useCallback((a: Asked) => new Promise<boolean>((resolve) => (leavingNow.current ? resolve(false) : setAsked({ asked: a, resolve }))), []));
  useEffect(() => {
    if (leaving && asked) (setAsked(undefined), asked.resolve(false));
  }, [leaving, asked]);
  const askedNow = useRef(asked);
  askedNow.current = asked;
  useEffect(() => () => {
    askedNow.current?.resolve(false);
    leavingNow.current = true;
  }, []);
  const accountWindow = asked && !leaving && <AccountWindow lang={lang} asked={asked.asked} onDone={(signedIn) => (setAsked(undefined), asked.resolve(signedIn))} />;
  const homeChecks = useChecks();
  const pairNow = useMemo(() => {
    const answer = gallery.answer;
    if (!answer) return undefined;
    if (answer.index === null) return { answer, checks: { serial: null, checking: false, checks: {} } as GalleryChecks };
    return homeChecks && homeChecks.serial === serialOf(answer) ? { answer, checks: homeChecks } : undefined;
  }, [gallery.answer, homeChecks]);
  const lastPair = useRef(pairNow);
  if (pairNow) lastPair.current = pairNow;
  const pair = pairNow ?? lastPair.current;
  const { files, newer: newerInList, total } = useMemo(() => filesOf(pair?.answer.index), [pair?.answer]);
  const about = useMemo(() => aboutOf(pair?.answer.index), [pair?.answer]);
  const withdrawn = useMemo(() => withdrawnOf(pair?.answer.index), [pair?.answer]);
  const allChecks = useMemo(() => (pair ? checkedOf(pair.answer.index, pair.checks.checks) : undefined), [pair]);
  const checks = useMemo(() => allChecks?.filter((c) => !withdrawn.has(c.file.id)), [allChecks, withdrawn]);
  const current = pair !== undefined;
  const catalogue = useRead((c) => c.engine<Catalogue>("GET", `/catalogue?language=${encodeURIComponent(lang)}`), [lang], ["catalogue"]);
  const entry = (id: string): CatalogueEntry | undefined => catalogue.data?.sources.find((s) => s.id === id);
  const previews = previewsFor(live.discover, pair && serialOf(pair.answer), lang);
  useEffect(() => void (previews && catalogue.data && (previews.catalogue = catalogue.data)), [previews, catalogue.data]);
  const names = catalogue.data ?? previews?.catalogue;
  const sourceName = useCallback((id: string) => names?.sources.find((s) => s.id === id)?.name ?? names?.mcpServers?.find((s) => s.id === id)?.name
    ?? packages.find((p) => p.id === id)?.name ?? w.anySource[id] ?? id,
    [names, packages, w]);

  const items = useMemo<Item[]>(() => (checks ?? []).filter(isShown).map((c) => ({ ...c, words: wordsOf(c.file, lang) })), [checks, lang]);
  const makers = useMemo(() => new Map(items.map((i) => [i.file.id, makerOf(about, i.file.id)])), [items, about]);
  const waiting = current ? (checks ?? []).filter((c) => "waiting" in c).length : 0;
  const clock = current && (checks ?? []).some((c) => "waiting" in c && c.clock);
  const newer = current ? newerInList + (checks ?? []).filter((c) => "newer" in c).length : 0;
  const notShown = current ? total - items.length - waiting - newer - ((allChecks?.length ?? 0) - (checks?.length ?? 0)) : 0;
  const held: { file: WidgetFile; why: string; en: boolean }[] = current
    ? (checks ?? []).flatMap((c): { file: WidgetFile; why: string; en: boolean }[] => (isShown(c) ? [] : "refused" in c ? [{ file: c.file, why: c.refused, en: true }] : "derived" in c ? [{ file: c.file, why: w.list.notHere, en: false }] : []))
    : [];
  const item = items.find((i) => i.file.id === cardId);
  const first = useRef<{ ids: ReadonlySet<string>; groups: readonly Group[] }>(undefined);
  if (!first.current && side === "discover" && !item && items.length > 0) {
    first.current = { ids: new Set(files.map((f) => f.id)), groups: GROUPS.filter((g) => items.some((i) => i.file.group === g)) };
  }
  const isNew = (i: Item) => !!first.current && !first.current.ids.has(i.file.id);

  const signedIn = (a: Account) => !standingOf(a, liveNow.current.signIns[a.id], mcpNow.current).signIn;
  const readSources = (i: Item) => i.derived.sources.filter((s) => readsOf(i.file).some((st) => st.source === s.id));
  const toBring = (i: Item) => i.derived.sources.filter((s) => (s.any && s.matching?.length ? !s.matching.some((m) => packages.some((p) => p.id === m)) : !packages.some((p) => p.id === s.id)));
  const need = (i: Item): string | undefined => {
    const ask = Object.entries(i.file.asks ?? {})[0];
    if (ask) return ask[1].kind === "address" ? w.needs.address : w.needs.text;
    const setting = askedSettings(i.file)[0];
    if (setting) return i.words.pick(setting[0]) || (setting[1].kind === "place" ? w.needs.place : w.needs.text);
    const bring = toBring(i).length;
    if (bring) return w.needs.brings(bring);
    for (const s of readSources(i).filter((s) => s.signIn)) {
      const matching = s.matching?.length ? s.matching : [s.id];
      const mine = accounts.filter((a) => matching.includes(a.entry ?? a.source));
      if (!mine.some((a) => a.entry !== undefined || !standingOf(a, signIns[a.id], mcp).signIn)) return mine[0] && standingOf(mine[0], signIns[mine[0].id], mcp).signIn === "Sign in again" ? w.needs.signInAgain : w.needs.signIn;
    }
    return undefined;
  };

  const [asking, setAsking] = useState<{ id: string; source: string; resolve: (a: Account) => void; reject: (s: Stopped) => void }>();
  const signIn = (id: string) => (source: string) => new Promise<Account>((resolve, reject) => {
    live.refresh();
    location.hash = cardHash(id, replaces);
    setAsking({ id, source, resolve: (a) => (setAsking(undefined), resolve(a)), reject: (s) => (setAsking(undefined), reject(s)) });
  });

  const add = async (i: Item, answers: Record<string, Answer>, chosen: Record<string, string> = {}, settings?: Record<string, SettingValue>, given?: number, id = i.file.id, chosenSource?: Record<string, string>) => {
    if (!canvas) return;
    const before = adding[id];
    const newer = given ?? (before?.stopped?.made ? before.replaces : undefined);
    const also = newer !== undefined ? { replaces: newer } : {};
    const plan: Plan = {
      file: i.file, derived: i.derived, answers, ...(settings ? { settings } : {}), lang, chosen, ...(chosenSource ? { chosenSource } : {}), canvas: { id: canvas.id, name: canvas.name },
      timeZone: liveNow.current.zone, ...(newer !== undefined ? { replaces: newer } : {}), ...(before?.stopped?.made ? { made: before.stopped.made } : {}),
    };
    const kept = before?.stopped ? before.kept : [];
    setAdding((a) => ({ ...a, [id]: { progress: [], kept, ...also } }));
    try {
      const known = await knownNow(client, lang, signedIn);
      setAdding((a) => ({ ...a, [id]: { progress: stepsOf(plan, known).map((s) => ({ ...s, state: "waiting" })), kept, ...also } }));
      const made = await addWidget(client, known, plan, (progress) => setAdding((a) => ({ ...a, [id]: { ...a[id]!, progress } })), signIn(i.file.id));
      setAdding((a) => ({ ...a, [id]: { ...a[id]!, done: true } }));
      if (newer !== undefined) {
        setAdding(({ [id]: _, ...rest }) => rest);
        location.hash = "#/";
        toast(w.upToDate(i.words.name));
        return void (live.refresh(), onPlaced());
      }
      setAdded((n) => ({ ...n, [id]: (n[id] ?? 0) + 1 }));
      toast(w.added(i.words.name, canvas.name), { label: w.show, run: () => {
        location.hash = "#/";
        setTimeout(() => {
          const tile = document.querySelector(`.cv-tiles .tile[data-placement="${made.placement}"]`);
          tile?.querySelector<HTMLElement>(".tile-more")?.focus({ preventScroll: true });
          tile?.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" });
        }, 120);
      } });
    } catch (error) {
      const caught = error instanceof Stopped ? error : new Stopped(message(error));
      const stopped = caught.made || !plan.made ? caught : new Stopped(caught.message, caught.kept, plan.made);
      setAdding((a) => ({ ...a, [id]: { progress: a[id]?.progress ?? [], kept: [...new Set([...kept, ...stopped.kept])], stopped, made: stopped.made, ...also } }));
    }
    live.refresh();
    onPlaced();
  };
  const addFromShelfNow = useRef<(i: Item) => void>(null!);
  addFromShelfNow.current = (i: Item) => (need(i) ? void (location.hash = `#/ideas/${encodeURIComponent(i.file.id)}`) : void add(i, {}));
  const addFromShelf = useCallback((i: Item) => addFromShelfNow.current(i), []);

  const main = useRef<HTMLDivElement>(null);
  useEffect(() => {
    main.current?.scrollTo({ top: 0 });
  }, [cardId]);

  const deferredQuery = useDeferredValue(query);
  const q = deferredQuery.trim().toLowerCase();
  const maker = (i: Item) => makers.get(i.file.id);
  const chosen = useMemo(() => (about.makers ? whom : new Set<Whom>()), [about.makers, whom]);
  const filtered = noSignIn || chosen.size > 0;
  const toggleWhom = (k: Whom) => setWhom((was) => { const now = new Set(was); if (!now.delete(k)) now.add(k); return now; });
  const orders = ([likes.counted && "likes", Object.keys(about.added).length > 0 && "new"] as const).filter((o): o is Order => !!o);
  const ordered: Order | undefined = orders.includes(order) ? order : orders[0];
  const sortCounts = useMemo(() => Object.fromEntries(items.map((i) => [i.file.id, likes.heart(i.file.id)?.count ?? 0])),
    [ordered, items, likes.counted, likes.readHere]);
  const groups = useMemo(() => groupsFor(canvas?.purpose).filter((g) => items.some((i) => i.file.group === g))
    .sort((a, b) => Number(!!first.current && !first.current.groups.includes(a)) - Number(!!first.current && !first.current.groups.includes(b))),
    [canvas?.purpose, items]);
  const shownByGroup = useMemo(() => {
    const team = MADE_BY_WORDS[lang].team;
    const byName = (m: Maker | undefined) => (m ? (m.team ? team : m.login) : "");
    const found = (i: Item) => matches(q, [
      ...LANGUAGES.flatMap((l) => (l.id === lang ? [i.words] : [wordsOf(i.file, l.id)]).flatMap((w) => [w.name, w.line])),
      byName(makers.get(i.file.id)), ...i.derived.sources.flatMap((s) => [s.id, ...(s.matching ?? [])]).map(sourceName),
    ]);
    const passes = (i: Item) => found(i) && !(noSignIn && needsSignIn(i)) && isBy(makers.get(i.file.id), chosen);
    const map = new Map<Group, Item[]>();
    for (const g of groups) {
      const here = items.filter((i) => i.file.group === g && passes(i));
      const sorted = ordered ? inOrder(here, ordered, (id) => sortCounts[id] ?? 0, about) : here;
      map.set(g, [...sorted.filter((i) => !isNew(i)), ...sorted.filter(isNew)]);
    }
    return { map, anyFound: !q || items.some(found) };
  }, [groups, items, q, noSignIn, chosen, ordered, sortCounts, about, lang, makers, sourceName]);
  const shown = (g: Group) => shownByGroup.map.get(g) ?? [];
  const inView = groups.filter((g) => group === "all" || group === g).reduce((n, g) => n + shown(g).length, 0);
  const clearFilters = () => (setNoSignIn(false), setWhom(new Set()));
  const view = item ? "card" : "shelf";
  const answer = gallery.answer;
  const problem = answer?.problem ?? (answer ? undefined : gallery.error);
  const missing = !!cardId && !item && current && answer !== undefined && waiting === 0 && !clock && !(problem && files.length === 0);
  const canvasName = canvas?.name;
  const card = (i: Item) => {
    const h = likes.heart(i.file.id);
    return (
      <CardItem key={i.file.id} i={i} w={w} lang={lang} canvasName={canvasName} sourceName={sourceName} previews={previews} need={need(i)} added={added[i.file.id] ?? 0}
        adding={adding[i.file.id]} onAdd={addFromShelf} heartMine={h?.mine} heartCount={h?.count} onLike={likes.tap} maker={maker(i)}
        isNew={side === "discover" && isNew(i)} />
    );
  };
  const loading = view === "shelf" && (answer === undefined || !current || waiting > 0) && items.length === 0 && !problem && !clock;
  const slow = useFor(loading, SLOW_MS);
  const firstShown = view === "shelf" ? groups.filter((g) => group === "all" || group === g).find((g) => shown(g).length > 0) : undefined;
  const updating = useFor(items.length > 0 && (pair !== pairNow || !!pair?.checks.checking), UPDATING_MS) && !!firstShown;

  const lw = LIBRARY_WORDS[lang];
  const sides = (
    <nav className="sseg" aria-label={lw.sides}>
      <a href="#/ideas" aria-current={side === "discover" ? "page" : undefined}><Mark svg={UI_ICON.discover} /><span>{w.title}</span></a>
      <a href="#/library" aria-current={side === "library" ? "page" : undefined}><Mark svg={UI_ICON.library} /><span>{lw.title}</span></a>
    </nav>
  );
  if (side === "library") {
    const liked: LikedWidget[] | undefined = likes.answers
      ? items.filter((i) => likes.heart(i.file.id)?.mine).map((i) => ({ id: i.file.id, name: i.words.name, line: i.words.line, lang: i.words.lang === lang ? undefined : i.words.lang, card: card(i) }))
      : undefined;
    return (
      <BigSheet className="ideas" labelledBy="ideas-title" onClose={onClose}>
        <Library lang={lang} canvas={canvas} route={libraryRoute} liked={liked} sides={sides} toast={toast} onClose={onClose}
          onSearchDiscover={(q) => (setQuery(q), setGroup("all"), void (location.hash = "#/ideas"))} />
        {accountWindow}
      </BigSheet>
    );
  }

  return (
    <BigSheet className="ideas" labelledBy="ideas-title" onClose={onClose}>
        <aside className="srail">
          <h1 id="ideas-title" className="yc-sr-only">{w.title}</h1>
          {sides}
          <label className="find">
            <Mark svg={UI_ICON.search} />
            <input type="search" placeholder={w.find} aria-label={w.find} value={query} onChange={(e) => {
              setQuery(e.target.value);
              if (cardId) location.hash = "#/ideas";
            }} />
          </label>
          <nav aria-label={w.title}>
            {(["all", ...groups] as const).map((g) => {
              const n = g === "all" ? items.length : items.filter((i) => i.file.group === g).length;
              const on = !item && group === g;
              return (
                <button key={g} type="button" aria-current={on ? "page" : undefined} onClick={() => {
                  main.current?.querySelector<HTMLElement>(".view")?.setAttribute("data-settled", "");
                  setGroup(g);
                  if (cardId) location.hash = "#/ideas";
                }}>
                  {g === "all" ? w.all : w.groups[g]}{g !== "all" && <small>{n}</small>}
                </button>
              );
            })}
            {loading && [96, 74, 58].map((width) => <span key={width} className="shape-k" aria-hidden="true"><i style={{ width }} /></span>)}
          </nav>
        </aside>
        <div className="smain" ref={main}>
          <Said words={loading ? (slow ? `${w.list.slow} ${w.list.slowMore}` : w.list.reading) : updating ? w.list.updating : ""} />
          <button type="button" className="sx" onClick={onClose}><Mark svg={UI_ICON.close} /><span className="yc-sr-only">{w.close}</span></button>
          <div className="view" key={item ? item.file.id : "shelf"} onAnimationEnd={settle}>
            {view === "shelf" && (
              <>
                {items.length > 0 && (
                  <div className="fbar">
                    <div className="fl" role="group" aria-label={w.shelf.filters}>
                      <button type="button" className={`fchip${noSignIn ? " on" : ""}`} aria-pressed={noSignIn} onClick={() => setNoSignIn(!noSignIn)}>
                        <span>{w.shelf.noSignIn}</span>
                      </button>
                      {about.makers && (["team", "makers"] as const).map((k) => (
                        <button key={k} type="button" className={`fchip${chosen.has(k) ? " on" : ""}`} aria-pressed={chosen.has(k)} title={w.shelf.whomNote[k]} onClick={() => toggleWhom(k)}>
                          <Mark svg={k === "team" ? UI_ICON.made : UI_ICON.reviewed} /><span>{w.shelf.whom[k]}</span>
                        </button>
                      ))}
                    </div>
                    {ordered && (
                      <button type="button" className="fchip fsort" aria-haspopup="menu" aria-expanded={!!sortMenu} aria-label={`${w.shelf.sort}: ${w.shelf.orders[ordered]}`}
                        onClick={(e) => setSortMenu(sortMenu ? undefined : e.currentTarget)}>
                        <Mark svg={UI_ICON.sort} /><span>{w.shelf.orders[ordered]}</span><Mark svg={UI_ICON.down} />
                      </button>
                    )}
                    {sortMenu && ordered && createPortal(
                      <PopMenu label={w.shelf.sort} from={sortMenu} onClose={(refocus) => (setSortMenu(undefined), refocus && sortMenu.focus({ preventScroll: true }))}
                        items={orders.map((o) => ({ label: w.shelf.orders[o], icon: o === ordered ? UI_ICON.check : "", checked: o === ordered, run: () => setOrder(o) }))} />,
                      sortMenu.closest<HTMLElement>(".yc-shell") ?? document.body,
                    )}
                  </div>
                )}
                {filtered && items.length > 0 && (
                  <p className="fsum" role="status">{w.shelf.count(inView)}<button type="button" className="plain" onClick={clearFilters}>{w.shelf.clear}</button></p>
                )}
                {problem && (
                  <div className="list-note" role="status">
                    <p><b>{w.list.problem}</b> {typeof problem === "string" ? problem : codeWords(problem, lang)}{answer?.fetchedAt && files.length > 0 ? ` ${w.list.from(when(answer.fetchedAt, lang, w))}` : ""}</p>
                  </div>
                )}

                {missing && <p className="quiet missing" role="status">{w.list.missing}</p>}
                {groups.filter((g) => group === "all" || group === g).map((g, i) => shown(g).length > 0 && (
                  <section key={g} className="group" style={{ "--i": i } as CSSProperties}>
                    <div className="sec"><h2>{w.groups[g]}</h2>{updating && g === firstShown && <span className="updating" aria-hidden="true"><i className="spin" />{w.list.updating}</span>}</div>
                    <div className="cards">{shown(g).map(card)}</div>
                  </section>
                ))}
                {loading && <Shapes slow={slow && <p className="slow-note"><Mark svg={UI_ICON.clock} /><span><b>{w.list.slow}</b> {w.list.slowMore}</span></p>} />}
                {clock && <p className="quiet" role="status">{w.list.clock}</p>}
                {(answer !== undefined || problem) && current && items.length === 0 && (problem || files.length === 0) && <p className="quiet" role="status">{w.list.empty}</p>}
                {items.length > 0 && inView === 0 && (filtered
                  ? <p className="quiet" role="status">{w.shelf.nothing}</p>
                  : !shownByGroup.anyFound && <p className="quiet" role="status">{w.none(deferredQuery.trim())}</p>)}
                {newer > 0 && (appBehind
                  ? <p className="quiet not-shown">{w.list.behind(newer)}{appBehind.update && <> <button type="button" className="plain" onClick={appBehind.update}>{w.list.update}</button></>}</p>
                  : <p className="quiet not-shown">{w.list.newer(newer)}</p>)}
                {notShown > 0 && (held.length === 0
                  ? <p className="quiet not-shown">{w.list.notShown(notShown)}</p>
                  : (
                    <details className="quiet not-shown">
                      <summary>{w.list.notShown(notShown)}</summary>
                      <ul>
                        {held.map(({ file, why, en }) => {
                          const named = wordsOf(file, lang);
                          return <li key={file.id}><b lang={named.lang === lang ? undefined : named.lang}>{named.name}</b> <span lang={en && lang !== "en" ? "en" : undefined}>{why}</span></li>;
                        })}
                      </ul>
                    </details>
                  ))}
              </>
            )}
            {item && (
              <CardPage key={`${item.file.id} ${replaces ?? ""}`} i={item} w={w} lang={lang} canvas={canvas} entry={entry} sourceName={sourceName} adding={adding[keyOf(item.file.id, replaces)]}
                added={added[keyOf(item.file.id, replaces)] ?? 0} signedIn={signedIn} asking={asking?.id === item.file.id ? asking : undefined} replaces={replaces}
                onAdd={(answers, chosen, settings, newer, chosenSource) => void add(item, answers, chosen, settings, newer, keyOf(item.file.id, replaces), chosenSource)} onBack={() => void (location.hash = "#/ideas")}
                heart={likes.heart(item.file.id)} onLike={() => likes.tap(item.file.id, item.words.name)} onReport={(reason) => likes.report(item.file.id, item.words.name, reason)}
                more={items.filter((i) => i.file.id !== item.file.id).slice(0, 3).map(card)} maker={maker(item)} />
            )}
          </div>
        </div>
        {accountWindow}
    </BigSheet>
  );
}

const keyOf = (id: string, replaces?: number) => (replaces === undefined ? id : `${id} ${replaces}`);

const cardHash = (id: string, replaces?: number) => `#/ideas/${encodeURIComponent(id)}${replaces === undefined ? "" : `/replaces/${replaces}`}`;

function settle(e: React.AnimationEvent<HTMLElement>) {
  const view = e.currentTarget;
  if (![...view.children].some((c) => c.getAnimations().some((a) => a.playState === "running"))) view.dataset.settled = "";
}

/** A status mounted empty, given its words a frame later, so a screen reader hears the first words too. */
function Said({ words }: { words: string }) {
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setSpeaking(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  return <p className="yc-sr-only" role="status">{speaking ? words : ""}</p>;
}

function Shapes({ slow }: { slow: React.ReactNode }) {
  const card = (k: number) => (
    <div key={k} className="card-shape">
      <div className="pv"><div className="ts"><i /><i /><i /><i /></div></div>
      <div className="bd"><i /><i /><i /><i /><i /><div className="ft"><i /><i /></div></div>
    </div>
  );
  return (
    <>
      <div className="shape-slot">
        <div className="fbar shape-bar" aria-hidden="true" style={slow ? { visibility: "hidden" } : undefined}><i /><i /><i /><i /></div>
        {slow}
      </div>
      {[0, 1].map((g) => (
        <section key={g} className="group shape-group" aria-hidden="true">
          <div className="sec"><i /></div>
          <div className="cards">{[0, 1, 2].map(card)}</div>
        </section>
      ))}
    </>
  );
}

const CardItem = memo(function CardItem({ i, w, lang, canvasName, sourceName, previews, need, added, adding, onAdd, heartMine, heartCount, onLike, maker, isNew }: {
  i: Item; w: IdeasWords; lang: Lang; canvasName?: string; sourceName: (id: string) => string; previews?: Previews; need?: string; added: number; adding?: Adding; onAdd: (i: Item) => void;
  heartMine?: boolean; heartCount?: number; onLike: (id: string, name: string) => Promise<Gated>; maker?: Maker; isNew?: boolean;
}) {
  const { words, file } = i;
  const busy = adding && !adding.done && !adding.stopped;
  const step = busy ? adding.progress.find((p) => p.state === "doing") : undefined;
  const again = useRef<HTMLButtonElement>(null);
  const was = useRef(added);
  useEffect(() => {
    if (added > was.current) again.current?.focus({ preventScroll: true });
    was.current = added;
  }, [added]);
  const [said, setSaid] = useState<"refused">();
  const foot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!said) return;
    const away = (e: Event) => foot.current?.contains(e.target as Node) || setSaid(undefined);
    const escape = (e: KeyboardEvent) => e.key === "Escape" && (e.preventDefault(), setSaid(undefined));
    document.addEventListener("pointerdown", away, true);
    document.addEventListener("keydown", escape, true);
    return () => (document.removeEventListener("pointerdown", away, true), document.removeEventListener("keydown", escape, true));
  }, [said]);
  const heart = heartMine !== undefined && heartCount !== undefined ? { mine: heartMine, count: heartCount } : undefined;
  const like = async () => {
    const tapped = await onLike(file.id, words.name);
    if (tapped !== "busy") setSaid(tapped === "refused" ? tapped : undefined);
  };
  const heartButton = heart && <HeartButton w={w} lang={lang} name={words.name} heart={heart} onTap={() => void like()} />;
  const photo = photoOf(file);
  const first = readsOf(file)[0]!.source;
  const names = [...new Set([first, ...i.derived.sources.map((s) => s.id)])].map(sourceName).join("\n");
  const clock = useMemo(sampleClock, []);
  const keep = useMemo(() => keeperOf(previews, file.id), [previews, file.id]);
  const example = useMemo(() => () => <TileAlone tile={exampleOf(file, lang, {}, sourceName)} line={sourceName(first)} source={first} lang={lang} clock={clock} width={240} height={198} keep={keep} />,
    [file, lang, names, clock, keep]);
  return (
    <article className="card">
      <div className="pv" style={photo ? { backgroundImage: `url("${photoUrl(photo)}")` } : undefined}>
        <Mini>{example}</Mini>
      </div>
      <div className="bd">
        <span className="nm">
          <a className="open" href={`#/ideas/${encodeURIComponent(file.id)}`} lang={words.lang === lang ? undefined : words.lang}>{words.name}</a>
          {isNew && <span className="is-new">{w.list.isNew}</span>}
          {maker?.team && <MadeByYC lang={lang} short />}
        </span>
        <span className="l" lang={words.lang === lang ? undefined : words.lang}>{words.line}</span>
        {maker && !maker.team && <MadeBy lang={lang} maker={maker} />}
        <div className="ft" ref={foot}>
          {said && heart
            ? <span className="lft">{heartButton}<LikeSaid w={w} /></span>
            : busy
            ? <span className="doing" role="status"><i className="spin" aria-hidden="true" />{step ? stepWords(w, step, sourceName, canvasName ?? "") : w.adding}</span>
            : adding?.stopped
              ? <span className="stop" role="alert">{adding.stopped.made ? w.madeNotRun(canvasName ?? "") : w.stopped(adding.stopped.message)}</span>
              : added > 0
                ? <span className="did"><b><Mark svg={UI_ICON.check} />{w.on(canvasName ?? "")}</b></span>
                : <span className="lft">{heartButton}{need && <span className="need" title={need}>{need}</span>}</span>}
          {!busy && !(said && heart) && (
            <button type="button" ref={again} className={added > 0 && !adding?.stopped ? "again" : "yc-btn yc-btn--light small add"} disabled={canvasName === undefined} onClick={() => onAdd(i)}
              aria-label={added > 0 ? `${w.again}: ${words.name}` : `${w.add}: ${words.name}`} title={canvasName !== undefined ? undefined : w.noCanvas}>
              {added > 0 && !adding?.stopped ? w.again : <Label text={adding?.stopped ? w.tryAgain : w.add} icon={adding?.stopped ? undefined : UI_ICON.add} />}
            </button>
          )}
        </div>
      </div>
    </article>
  );
});

function scrollerOf(el: HTMLElement): HTMLElement | null {
  const main = el.closest<HTMLElement>(".smain");
  if (main) return main;
  for (let at = el.parentElement; at; at = at.parentElement) if (/auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  return null;
}

const MINI_PER_FRAME = 2;
const miniUrgent = new Map<HTMLElement, () => void>();
const miniSoon = new Map<HTMLElement, () => void>();
let miniFrame = 0;

function flushMini(): void {
  miniFrame = 0;
  for (let n = 0; n < MINI_PER_FRAME; n++) {
    const queue = miniUrgent.size > 0 ? miniUrgent : miniSoon;
    const next = queue.entries().next();
    if (next.done) break;
    const [el, mount] = next.value;
    queue.delete(el);
    mount();
  }
  if (miniUrgent.size > 0 || miniSoon.size > 0) miniFrame = requestAnimationFrame(flushMini);
}

function queueMini(el: HTMLElement, mount: () => void, urgent: boolean): void {
  (urgent ? miniSoon : miniUrgent).delete(el);
  (urgent ? miniUrgent : miniSoon).set(el, mount);
  if (!miniFrame) miniFrame = requestAnimationFrame(flushMini);
}

function unqueueMini(el: HTMLElement): void {
  miniUrgent.delete(el);
  miniSoon.delete(el);
}

interface MiniObserver {
  observer: IntersectionObserver;
  on: Map<Element, (e: IntersectionObserverEntry, top: number, bottom: number) => void>;
}
const miniObservers = new WeakMap<HTMLElement, MiniObserver>();
let viewportObserver: MiniObserver | undefined;

function observeMini(root: HTMLElement | null, el: HTMLElement, handler: (e: IntersectionObserverEntry, top: number, bottom: number) => void): () => void {
  let slot = root ? miniObservers.get(root) : viewportObserver;
  if (!slot) {
    const on = new Map<Element, (e: IntersectionObserverEntry, top: number, bottom: number) => void>();
    const observer = new IntersectionObserver((entries) => {
      const view = root?.getBoundingClientRect();
      const top = view ? view.top : 0;
      const bottom = view ? view.bottom : innerHeight;
      for (const e of entries) on.get(e.target)?.(e, top, bottom);
    }, { root, rootMargin: "300px 0px" });
    slot = { observer, on };
    if (root) miniObservers.set(root, slot);
    else viewportObserver = slot;
  }
  slot.on.set(el, handler);
  slot.observer.observe(el);
  return () => {
    slot.observer.unobserve(el);
    slot.on.delete(el);
    if (slot.on.size === 0) {
      slot.observer.disconnect();
      if (root) miniObservers.delete(root);
      else viewportObserver = undefined;
    }
  };
}

function Mini({ children }: { children: () => React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  const drawn = useMemo(() => near && children(), [near, children]);
  useLayoutEffect(() => {
    const el = box.current;
    if (near || !el) return;
    const root = scrollerOf(el);
    const view = root?.getBoundingClientRect() ?? new DOMRect(0, 0, innerWidth, innerHeight);
    const at = (el.closest<HTMLElement>(".card") ?? el).getBoundingClientRect();
    if (at.width > 0 && at.bottom > view.top && at.top < view.bottom) setNear(true);
  }, []);
  useEffect(() => {
    const el = box.current;
    if (near || !el) return;
    if (typeof IntersectionObserver !== "function") return setNear(true);
    const reveal = () => setNear(true);
    const target = el.closest<HTMLElement>(".pv") ?? el;
    const stop = observeMini(scrollerOf(el), target, (e, top, bottom) => {
      if (!e.isIntersecting || e.boundingClientRect.width <= 0) return unqueueMini(el);
      const urgent = e.boundingClientRect.bottom > top && e.boundingClientRect.top < bottom;
      queueMini(el, reveal, urgent);
    });
    const card = el.closest<HTMLElement>(".card") ?? el;
    const focused = () => (unqueueMini(el), setNear(true));
    card.addEventListener("focusin", focused);
    return () => (stop(), unqueueMini(el), card.removeEventListener("focusin", focused));
  }, [near]);
  return <div className="mini" ref={box} aria-hidden="true" inert>{drawn}</div>;
}

function stepWords(w: IdeasWords, step: Step, sourceName: (id: string) => string, canvas: string): string {
  switch (step.key) {
    case "source": return w.steps.source(sourceName(step.source!));
    case "connect": return w.steps.connect(sourceName(step.source!));
    case "account": return w.steps.account(sourceName(step.source!));
    case "test": return w.steps.test;
    case "make": return w.steps.make(canvas);
    case "replace": return w.steps.replace;
    case "run": return w.steps.run;
  }
}

const valueText = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v) ?? "").slice(0, 200);

function textFits(file: WidgetFile, setting: string, value: string, operations: { source: string; id: string; input?: unknown }[]): boolean {
  for (const step of readsOf(file)) {
    for (const [key, v] of Object.entries(step.input ?? {})) {
      if (typeof v !== "object" || v === null || (v as { $setting?: string }).$setting !== setting) continue;
      const schema = (operations.find((o) => o.source === step.source && o.id === step.operation)?.input as { properties?: Record<string, { pattern?: string; maxLength?: number; enum?: unknown[] }> } | undefined)?.properties?.[key];
      if (!schema) continue;
      try {
        if (schema.pattern && !new RegExp(schema.pattern, "u").test(value)) return false;
      } catch {}
      if (schema.maxLength !== undefined && value.length > schema.maxLength) return false;
      if (schema.enum && !schema.enum.includes(value)) return false;
    }
  }
  return true;
}

interface Carried {
  tile: number;
  settings: Record<string, SettingValue>;
  chosen: Record<string, string>;
  answers: Record<string, Answer>;
  current: boolean;
}

async function carriedFrom(client: Client, tile: number, file: WidgetFile, derived: WidgetDerived, resuming = false): Promise<Carried | null> {
  const old = (await canvasCommands(client).tiles()).find((t) => t.id === tile);
  const origin = old?.origin;
  if (!old?.task || old.customised || origin?.from !== "gallery" || origin.widget !== file.id) return null;
  if (origin.version >= file.version && !resuming) return { tile, settings: {}, chosen: {}, answers: {}, current: true };
  const [{ task }, accounts] = await Promise.all([client.assistant<TaskRead>("task.get", { name: old.task }), client.engine<Account[]>("GET", "/accounts")]);
  const had = (task as { settings?: Record<string, TaskSetting> }).settings;
  const carried = carriedOver(file, derived, { task: { accounts: task.accounts, ...(had ? { settings: had } : {}) }, tile: old }, accounts);
  return { tile, settings: carried.settings, chosen: carried.accounts, answers: carried.answers, current: origin.version >= file.version };
}

function CardPage({ i, w, lang, canvas, entry, sourceName, adding, added, signedIn, asking, replaces, onAdd, onBack, more, heart, onLike, onReport, maker }: {
  i: Item; w: IdeasWords; lang: Lang; canvas?: Canvas; entry: (id: string) => CatalogueEntry | undefined; sourceName: (id: string) => string;
  adding?: Adding; added: number; signedIn: (a: Account) => boolean;
  asking?: { source: string; resolve: (a: Account) => void; reject: (s: Stopped) => void };
  replaces?: number;
  onAdd: (answers: Record<string, Answer>, chosen: Record<string, string>, settings: Record<string, SettingValue>, replaces?: number, chosenSource?: Record<string, string>) => void; onBack: () => void; more: React.ReactNode;
  heart?: Heart; onLike: () => Promise<Gated>; onReport: (reason: ReportReason) => Promise<Gated>; maker?: Maker;
}) {
  const live = useLive();
  const sw = SOURCES_WORDS[lang];
  const { file, derived, words } = i;
  const busy = adding !== undefined && !adding.done && !adding.stopped;
  const asks = Object.entries(file.asks ?? {});
  const [answers, setAnswers] = useState<Record<string, Answer | undefined>>({});
  const asked = askedSettings(file);
  const [picked, setPicked] = useState<Record<string, SettingValue | undefined>>({});
  const [unfitSettings, setUnfitSettings] = useState<string[]>([]);
  const [approving, setApproving] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [chosenSource, setChosenSource] = useState<Record<string, string>>({});
  const [carried, setCarried] = useState<Carried | null | undefined | "failed">(replaces === undefined ? null : undefined);
  const [carry, setCarry] = useState(0);
  const resuming = !!adding?.stopped?.made;
  useEffect(() => {
    if (replaces === undefined) return;
    let gone = false;
    setCarried(undefined);
    carriedFrom(live.client, replaces, file, derived, resuming).then((c) => {
      if (gone) return;
      setCarried(c);
      if (!c || (c.current && !resuming)) return;
      setPicked((x) => ({ ...c.settings, ...x }));
      setChosen((x) => ({ ...c.chosen, ...x }));
      setAnswers((x) => ({ ...c.answers, ...x }));
    }, () => gone || setCarried("failed"));
    return () => void (gone = true);
  }, [replaces, file, carry]);
  const upgrade = carried === "failed" || !!carried;
  const upToDate = !!carried && carried !== "failed" && carried.current && !resuming;
  const [signingIn, setSigningIn] = useState<Account | NewAccount>();
  const addButton = useRef<HTMLButtonElement>(null);
  const answer = (id: string, a: Answer | undefined) => (setAnswers((x) => ({ ...x, [id]: a })), setProblem(undefined), setApproving(false));
  const [likeSaid, setLikeSaid] = useState(false);
  const like = async () => {
    const tapped = await onLike();
    if (tapped !== "busy") setLikeSaid(tapped === "refused");
  };

  const signInSources = derived.sources.filter((s) => s.signIn && readsOf(file).some((st) => st.source === s.id));
  const readsOn = (source: string): Account | undefined => {
    const s = derived.sources.find((x) => x.id === source);
    const matching = s?.matching?.length ? s.matching : [source];
    const mine = live.accounts.filter((a) => matching.includes(a.entry ?? a.source));
    const a = mine.find((x) => x.id === chosen[source]) ?? mine.find((x) => x.entry !== undefined || signedIn(x));
    return a && (a.entry !== undefined || signedIn(a)) ? a : undefined;
  };
  const readable = Object.entries(file.settings ?? {}).filter(([, s]) => s.default !== undefined && s.from && readsOn(s.from.source));
  const shapeOf = (id: string, s: (typeof asked)[number][1]): SettingShape => {
    const shape: SettingShape = taskSettingsOf(file, lang, { [id]: "" })[id] ?? { kind: s.kind, label: words.setting(id) };
    if (!s.from) return shape;
    const { source, ...read } = s.from;
    const on = readsOn(source);
    return { ...shape, from: { ...read, ...(on ? { account: on.id } : {}) } };
  };
  const concreteBring = (s: WidgetDerived["sources"][number]): string | undefined => {
    if (s.any && s.matching?.length) {
      if (s.matching.some((m) => live.packages.some((p) => p.id === m))) return undefined;
      const picked = chosenSource[s.id];
      return picked && s.matching.includes(picked) ? picked : s.matching[0];
    }
    return live.packages.some((p) => p.id === s.id) ? undefined : s.id;
  };
  const bring = [...new Set(derived.sources.map(concreteBring).filter((id): id is string => id !== undefined))];
  const and = new Intl.ListFormat(lang, { type: "conjunction" });
  const every = oftenWords(derived.often, lang);
  const addresses = asks.filter(([, a]) => a.kind === "address").map(([id]) => asAddress(String(answers[id] ?? "")));
  const ready = !!canvas && !busy && carried !== undefined && carried !== "failed" && !upToDate
    && asked.every(([id, s]) => !unfitSettings.includes(id) && (s.kind === "text" || (picked[id] !== undefined && !isEmptySetting(picked[id]))))
    && readable.every(([id]) => !unfitSettings.includes(id));

  const go = () => {
    if (!ready) return;
    setProblem(undefined);
    const given: Record<string, Answer> = {};
    for (const [id, a] of asks) {
      const v = answers[id];
      const text = a.kind === "address" ? asAddress(String(v ?? "")) : String(v ?? "").trim();
      if (a.kind === "address") {
        const wrong = addressProblem(text);
        if (wrong) return setProblem(wrong === "empty" ? w.address.empty : w.address.notHttps);
      } else if (!text) return setProblem(w.text.empty(words.label(id)));
      given[id] = text;
    }
    const settings: Record<string, SettingValue> = { ...(carried || undefined)?.settings };
    for (const [id, s] of asked) {
      const v = picked[id]!;
      if (s.kind === "text") {
        const text = String(v ?? "").trim();
        if (!text) return setProblem(w.text.empty(words.setting(id)));
        if (!textFits(file, id, text, live.operations)) return setProblem(w.text.wrong(words.setting(id)));
        settings[id] = text;
      } else settings[id] = v;
    }
    for (const [id] of readable) if (picked[id] !== undefined) settings[id] = picked[id]!;
    if (addresses.length && !approving) return setApproving(true);
    setApproving(false);
    const effectiveChosen: Record<string, string> = { ...chosen };
    for (const s of signInSources) {
      if (effectiveChosen[s.id]) continue;
      const matching = s.matching?.length ? s.matching : [s.id];
      const mine = live.accounts.filter((a) => matching.includes(a.entry ?? a.source));
      const shown = mine.find((a) => a.entry !== undefined || signedIn(a)) ?? mine[0];
      if (shown) effectiveChosen[s.id] = shown.id;
    }
    onAdd(given, effectiveChosen, settings, (carried || undefined)?.tile, chosenSource);
  };
  useEffect(() => {
    if (approving) document.getElementById("address-approve")?.focus({ preventScroll: false });
  }, [approving]);
  useEffect(() => {
    if (!asking) return;
    const there = live.accounts.find((a) => a.source === asking.source && a.id === chosen[asking.source]) ?? live.accounts.find((a) => a.source === asking.source);
    if (there) setSigningIn(there);
  }, [asking]);
  const noAccountYet = !!asking && !signingIn && !live.accounts.some((a) => a.source === asking.source);
  const [formHeldFor, setFormHeldFor] = useState<string>();
  useEffect(() => setFormHeldFor((was) => (!asking ? undefined : noAccountYet ? asking.source : was)), [asking, noAccountYet]);
  const formShown = !!asking && !signingIn && (noAccountYet || formHeldFor === asking.source);
  useEffect(() => {
    if (formShown) requestAnimationFrame(() => document.querySelector<HTMLInputElement>(".ideas .add-account input")?.focus());
  }, [formShown, live.packages.length]);
  const signInEnded = async (to: Account | NewAccount, endedWith?: string) => {
    live.refresh();
    const id = "id" in to ? to.id : endedWith;
    const now = id ? (await live.client.engine<Account[]>("GET", "/accounts").catch(() => [] as Account[])).find((a) => a.id === id) : undefined;
    const ready = now?.version === "mcp"
      ? !standingOf(now, undefined, (await live.client.mcpHost().catch(() => undefined))?.servers).signIn
      : now !== undefined && signedIn(now);
    setSigningIn(undefined);
    if (!id) asking?.reject(new Stopped(w.notSignedIn(sourceName(to.source))));
    else if (now && ready) asking?.resolve(now);
    else asking?.reject(new Stopped(w.notSignedIn(sourceName(to.source)), now || "id" in to ? [w.yourAccount((now ?? (to as Account)).name)] : []));
    requestAnimationFrame(() => addButton.current?.focus({ preventScroll: true }));
  };

  const reads = [...derived.reads.map((r) => ({ source: r.source, id: r.operation })), ...(derived.sources.some((s) => s.id === "places") && Object.values(file.settings ?? {}).some((s) => s.kind === "place") ? [{ source: "places", id: "place.lookup" }] : [])];
  const sends = [...new Map(reads.flatMap((r) => {
    const o = entry(r.source)?.operations.find((x) => x.id === r.id);
    return o?.sends ? [[o.sends, o.language ?? "en"] as const] : [];
  }))];
  const readTitle = (source: string, id: string) => entry(source)?.operations.find((o) => o.id === id)?.title ?? derived.reads.find((r) => r.source === source && r.operation === id)?.title ?? id;
  const marked = (language?: string) => (language && language !== lang ? language : undefined);
  const placeHere = live.home?.thisMachine ? sw.here.computer : sw.here.home;

  return (
    <>
      <button type="button" className="back" onClick={onBack}><Mark svg={UI_ICON.back} />{w.back}</button>
      <div className="one">
        <div className="stage" style={photoOf(file) ? { backgroundImage: `url("${photoUrl(photoOf(file)!)}")` } : undefined}>
          <TileAlone tile={exampleOf(file, lang, answers, sourceName, picked)} line={sourceName(readsOf(file)[0]!.source)} source={readsOf(file)[0]!.source} lang={lang} clock={sampleClock()} width={320} height={264} />
          <small>{w.example}</small>
        </div>
        <div className="about">
          <h2 lang={marked(words.lang)}>{words.name}</h2>
          <p lang={marked(words.lang)}>{words.line}</p>

          {asks.map(([id, a]) => (
            <div className="ask" key={id}>
              <label htmlFor={`idea-${id}`} lang={marked(words.lang)}>{words.label(id)}</label>
              <input id={`idea-${id}`} value={String(answers[id] ?? "")} placeholder={a.kind === "address" ? w.address.placeholder : undefined} autoComplete="off" spellCheck={false}
                inputMode={a.kind === "address" ? "url" : undefined} maxLength={a.kind === "address" ? 2000 : 200} disabled={busy}
                onChange={(e) => answer(id, e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), go())} />
            </div>
          ))}

          {[...asked, ...readable].map(([id, s]) => {
            const shape = shapeOf(id, s);
            return (
              <div className="ask" role="group" aria-labelledby={`idea-s-${id}`} key={id}
                onKeyDown={s.kind === "text" ? (e) => e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT" && (e.preventDefault(), go()) : undefined}>
                <span id={`idea-s-${id}`} lang={marked(words.lang)}>{words.setting(id)}</span>
                <SettingControl lang={lang} shape={shape} value={picked[id] ?? s.default} labelledBy={`idea-s-${id}`} disabled={busy} variant="ideas"
                  onChange={(v, fits) => {
                    setPicked((x) => ({ ...x, [id]: v }));
                    setUnfitSettings((x) => (fits ? x.filter((k) => k !== id) : x.includes(id) ? x : [...x, id]));
                    setProblem(undefined);
                  }} />
                <small>{OPEN_WORDS[lang].customise.later}</small>
              </div>
            );
          })}

          {signInSources.map((s) => {
            const matching = s.matching?.length ? s.matching : [s.id];
            const mine = live.accounts.filter((a) => matching.includes(a.entry ?? a.source));
            const account = mine.find((a) => a.id === chosen[s.id]) ?? mine.find((a) => a.entry !== undefined || signedIn(a));
            const selectedSource = (chosenSource[s.id] && matching.includes(chosenSource[s.id]!)) ? chosenSource[s.id]! : matching.find((m) => live.packages.some((p) => p.id === m)) ?? matching[0]!;
            const showSourcePick = mine.length === 0 && s.any !== undefined && matching.length > 1;
            return (mine.length > 1 || account || showSourcePick) && (
              <div className="signin-need" key={s.id}>
                {showSourcePick && (
                  <label className="ask"><span>{w.signIn.source}</span>
                    <select value={selectedSource} disabled={busy} onChange={(e) => setChosenSource((c) => ({ ...c, [s.id]: e.target.value }))}>
                      {matching.map((m) => <option key={m} value={m}>{sourceName(m)}</option>)}
                    </select>
                  </label>
                )}
                {mine.length > 1 && (
                  <label className="ask"><span>{`${w.signIn.account} · ${sourceName(s.id)}`}</span>
                    <select value={account?.id ?? mine[0]!.id} disabled={busy || carried === undefined} onChange={(e) => {
                      setChosen((c) => ({ ...c, [s.id]: e.target.value }));
                      const other = (id: string) => file.settings?.[id]?.from?.source !== s.id;
                      setPicked((x) => Object.fromEntries(Object.entries(x).filter(([id]) => other(id))));
                      setCarried((c) => (c && c !== "failed" ? { ...c, settings: Object.fromEntries(Object.entries(c.settings).filter(([id]) => other(id))) } : c));
                    }}>
                      {mine.map((a) => <option key={a.id} value={a.id}>{matching.length > 1 ? `${a.name} (${sourceName(a.entry ?? a.source)})` : a.name}</option>)}
                    </select>
                  </label>
                )}
                {account && (account.entry !== undefined || signedIn(account)) && <p className="ok"><Mark svg={UI_ICON.check} />{w.signIn.signedIn(account.name)}</p>}
              </div>
            );
          })}

          {approving && (
            <div className="approve" id="address-approve" tabIndex={-1} role="group" aria-labelledby="address-approve-title">
              <b id="address-approve-title">{w.address.approve}</b>
              {addresses.map((a) => <p key={a}>{w.address.approveText(a, every)}</p>)}
              <div className="row">
                <button type="button" className="yc-btn yc-btn--light small" onClick={go}><Label text={w.address.yes} /></button>
                <button type="button" className="plain" onClick={() => (setApproving(false), document.querySelector<HTMLInputElement>(".ideas .ask input")?.focus())}>{w.address.change}</button>
              </div>
            </div>
          )}
          {problem && <p className="wrong" role="alert">{problem}</p>}
          {carried === "failed" && (
            <p className="wrong" role="alert">{w.newerUnread} <button type="button" className="plain" onClick={() => setCarry((n) => n + 1)}>{w.tryAgain}</button></p>
          )}
          {bring.length > 0 && !busy && !approving && <p className="brings">{w.brings(and.format(bring.map((id) => sourceName(id))), bring.length)}</p>}
          {(!approving || heart) && (
            <div className="acts">
              {upToDate && <p className="did" role="status"><Mark svg={UI_ICON.check} />{w.isUpToDate}</p>}
              {!approving && !upToDate && (
                <button type="button" ref={addButton} className="yc-btn yc-btn--light go" disabled={!ready} onClick={go}>
                  <Label text={busy ? w.adding : upgrade ? w.useNewer : added > 0 && !adding?.stopped ? w.again : w.addTo(canvas?.name ?? "")} icon={busy || upgrade ? undefined : UI_ICON.add} />
                </button>
              )}
              {heart && <HeartButton w={w} lang={lang} name={words.name} heart={heart} onTap={() => void like()} />}
            </div>
          )}
          {likeSaid && heart && <p className="like-said"><LikeSaid w={w} /></p>}
          {!canvas && <p className="quiet">{w.noCanvas}</p>}
          {added > 0 && !busy && !adding?.stopped && <p className="did" role="status"><Mark svg={UI_ICON.check} />{w.on(canvas?.name ?? "")}</p>}
          {adding && <Steps w={w} lang={lang} canvas={canvas?.name ?? ""} sourceName={sourceName} adding={adding} onAgain={go} />}
          {asking && formShown && (
            <div className="needs add-account">
              <AddAccount w={sw} source={asking.source} lead={sw.addAccountText(placeHere)} submit={sw.signInNext}
                onStart={setSigningIn} onCancel={() => asking.reject(new Stopped(w.notSignedIn(sourceName(asking.source))))} onAdded={(a) => asking.resolve(a)} />
            </div>
          )}

          <div className="srcs">
            <h3>{w.sources}</h3>
            <ul>
              {derived.sources.flatMap((s) => {
                if (s.any && s.matching?.length) {
                  return s.matching.map((m) => (
                    <li key={`${s.id}:${m}`}>
                      <a className="yc-link" href={sourceLink(m)}>{sourceName(m)}</a>
                      <small>{[live.packages.some((p) => p.id === m) ? w.have : w.comesWith, s.signIn ? sw.signsIn : sw.noSignIn].join(" · ")}</small>
                    </li>
                  ));
                }
                return [(
                  <li key={s.id}>
                    <a className="yc-link" href={sourceLink(s.id)}>{sourceName(s.id)}</a>
                    <small>{[s.added || live.packages.some((p) => p.id === s.id) ? w.have : w.comesWith, s.signIn ? sw.signsIn : sw.noSignIn].join(" · ")}</small>
                  </li>
                )];
              })}
            </ul>
          </div>
          {derived.fixedInputs.length > 0 && (
            <div className="sends fixed">
              <h3>{w.fixed}</h3>
              {derived.fixedInputs.map((f, n) => <p key={n}><span>{readTitle(f.source, f.operation)}</span>: <code>{f.field.slice(0, 60)}</code> {valueText(f.value)}</p>)}
            </div>
          )}
          {sends.length > 0 && (
            <div className="sends">
              <h3>{w.sends}</h3>
              {sends.map(([text, language]) => <p key={text} lang={marked(language)}>{text}</p>)}
            </div>
          )}
          <ul className="facts">
            <li><span>{w.facts.reads}</span>{and.format(derived.reads.map((r) => readTitle(r.source, r.operation)))}</li>
            <li><span>{w.facts.fresh}</span>{w.freshFact(capital(every))}</li>
            <li><span>{w.facts.yours}</span>{w.yoursFact}</li>
            {maker && <li><span>{w.facts.by}</span><MadeBy lang={lang} maker={maker} long /></li>}
          </ul>
          <Report w={w} onSend={onReport} />
        </div>
      </div>
      <div className="sec"><h2>{w.more}</h2></div>
      <div className="cards">{more}</div>
      {signingIn && ("id" in signingIn
        ? <AccountSignIn account={signingIn} onClose={(endedWith) => void signInEnded(signingIn, endedWith)} onSignedIn={() => void signInEnded(signingIn)} />
        : <SignInLayer account={signingIn} onClose={(endedWith) => void signInEnded(signingIn, endedWith)} />)}
    </>
  );
}

/** iCloud gives a calendar's address as webcal://, which is the same address over https. */
const asAddress = (text: string) => text.trim().replace(/^webcal:\/\//i, "https://");

function addressProblem(address: string): "empty" | "not-https" | undefined {
  if (!address.trim()) return "empty";
  try {
    const u = new URL(address.trim());
    if (u.protocol !== "https:" || u.username || u.password || u.hash) return "not-https";
  } catch {
    return "not-https";
  }
  return undefined;
}

function HeartButton({ w, lang, name, heart, onTap }: { w: IdeasWords; lang: Lang; name: string; heart: Heart; onTap: () => void }) {
  const count = heart.count.toLocaleString(localeOf(lang));
  const [pop, setPop] = useState(false);
  const tapped = useRef(false);
  useEffect(() => {
    if (heart.mine && tapped.current) setPop(true);
    tapped.current = false;
  }, [heart.mine]);
  return (
    <button type="button" className={pop ? "like like-pop" : "like"} aria-pressed={heart.mine} aria-label={w.likes.label(name, heart.count, count)}
      onClick={() => ((tapped.current = true), onTap())} onAnimationEnd={(e) => e.animationName === "like-pop" && setPop(false)}>
      <Mark svg={UI_ICON.heart} />{heart.count > 0 && <Changed value={count}>{count}</Changed>}
    </button>
  );
}

function LikeSaid({ w, report }: { w: IdeasWords; report?: boolean }) {
  return <span className="said wrong" role="status">{report ? w.report.failed : w.likes.failed}</span>;
}

function Report({ w, onSend }: { w: IdeasWords; onSend: (reason: ReportReason) => Promise<Gated> }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReportReason>();
  const [sending, setSending] = useState(false);
  const [said, setSaid] = useState(false);
  const [done, setDone] = useState(false);
  const row = useRef<HTMLButtonElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const doneBox = useRef<HTMLDivElement>(null);
  const focusWasIn = useRef(false);
  const announce = useAnnounce();
  useEffect(() => {
    if (!done) return;
    if (focusWasIn.current) doneBox.current?.focus({ preventScroll: true });
    else announce(`${w.report.done}. ${w.report.doneText}`);
  }, [done]);
  const close = () => (setOpen(false), setSaid(false), row.current?.focus());
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!reason || sending) return;
    setSending(true);
    setSaid(false);
    const sent = await onSend(reason);
    setSending(false);
    if (sent === "done") {
      focusWasIn.current = !!box.current?.contains(document.activeElement);
      setDone(true);
    } else setSaid(sent === "refused");
  };
  if (done) {
    return (
      <div className="rep" ref={doneBox} tabIndex={-1}>
        <div className="rep-row done"><Mark svg={UI_ICON.check} /><span className="txt"><b>{w.report.done}</b><span>{w.report.doneText}</span></span></div>
      </div>
    );
  }
  return (
    <div className="rep" ref={box}>
      <button type="button" ref={row} className="rep-row" aria-expanded={open} aria-controls="rep-form" aria-labelledby="rep-title" aria-describedby="rep-sub"
        onClick={() => (open ? close() : setOpen(true))}>
        <Mark svg={UI_ICON.flag} /><span className="txt"><b id="rep-title">{w.report.title}</b><span id="rep-sub">{w.report.sub}</span></span><Mark svg={UI_ICON.next} />
      </button>
      {open && (
        <form id="rep-form" onSubmit={(e) => void send(e)}>
          <fieldset>
            <legend>{w.report.why}</legend>
            {REPORT_REASONS.map((r) => (
              <label key={r}><input type="radio" name="rep-why" value={r} checked={reason === r} onChange={() => (setReason(r), setSaid(false))} />{w.report.reasons[r]}</label>
            ))}
          </fieldset>
          <div className="btns">
            <button type="submit" className="yc-btn yc-btn--light small" disabled={!reason} aria-disabled={sending || undefined}><Label text={sending ? w.report.sending : w.report.send} /></button>
            <button type="button" className="yc-btn yc-btn--glass small" onClick={close}><Label text={w.report.cancel} /></button>
          </div>
          {said && <p className="like-said"><LikeSaid w={w} report /></p>}
        </form>
      )}
    </div>
  );
}

function Steps({ w, lang, canvas, sourceName, adding, onAgain }: { w: IdeasWords; lang: Lang; canvas: string; sourceName: (id: string) => string; adding: Adding; onAgain: () => void }) {
  const and = new Intl.ListFormat(lang, { type: "conjunction" });
  const stopped = adding.stopped;
  return (
    <div className="adding">
      <ol aria-label={w.adding}>
        {adding.progress.map((p, n) => (
          <li key={n} className={p.state}>
            <i aria-hidden="true">{p.state === "done" ? <Mark svg={UI_ICON.check} /> : p.state === "failed" ? <Mark svg={UI_ICON.close} /> : null}</i>
            <span>{stepWords(w, p, sourceName, canvas)}</span>
          </li>
        ))}
      </ol>
      {stopped && (
        <div className="stop" role="alert">
          <p><b>{w.stopped(stopped.message)}</b></p>
          <p>{stopped.made ? w.madeNotRun(canvas) : adding.kept.length ? w.kept(and.format(adding.kept)) : w.nothingAdded}</p>
          <button type="button" className="plain" onClick={onAgain}>{w.tryAgain}</button>
        </div>
      )}
    </div>
  );
}
