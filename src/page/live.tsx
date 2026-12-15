import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { Client } from "../lib/client.ts";
import type { PairedDevice } from "../lib/device-key.ts";
import { isLocked, notLetIn401, unreachable } from "../lib/errors.ts";
import { noticeFor, type EngineStream } from "../lib/notices.ts";
import { ALL, type Read, touched } from "../lib/reads.ts";
import type { StreamEvent } from "../lib/streams.ts";
import { deviceZone, offerZone } from "../lib/zone.ts";
import type { Account, Action, Operation, Package, SignIn } from "@yourcanvas/protocol/contracts/connection-engine";
import type { AssistantEvent, GalleryAnswer, GalleryLikes, Proposal, SupervisorState } from "../lib/types.ts";
import { pageNotices, readProgramNotices, setProgramNoticesLang, showPageNotice, type ProgramNotices } from "./notices.ts";
import { message, problemWords, titleFor } from "./words.ts";
import type { Lang } from "./intro/language.ts";
import { Pictures } from "./canvas/Picture.tsx";
import type { GalleryChecks } from "./ideas/widgets.ts";
import type { Previews } from "./ideas/previews.ts";

export const serialOf = (answer: GalleryAnswer | undefined): number | null | undefined => {
  if (!answer) return undefined;
  const serial = (answer.index as { serial?: unknown } | null | undefined)?.serial;
  return Number.isSafeInteger(serial) ? serial as number : null;
};

export interface Live {
  client: Client;
  device: PairedDevice;
  where: "browser" | "program";
  refresh(): void;
  readHome(): void;
  reopen(): void;
  follow(on: readonly Read[], again: (stale: ReadonlySet<Read> | typeof ALL) => void, atOnce?: boolean): () => void;
  listen(on: (e: AssistantEvent | "reopened") => void): () => void;
  home?: SupervisorState;
  homeProblem?: string;
  away?: boolean;
  actions?: Action[];
  proposals?: Proposal[];
  listsProblem?: string;
  proposalsProblem?: string;
  accounts: Account[];
  packages: Package[];
  operations: Operation[];
  signIns: Record<string, SignIn>;
  gallery: { answer?: GalleryAnswer; error?: string };
  readGallery(): Promise<void>;
  checks: { now?: GalleryChecks; failed?: boolean };
  readChecks(): void;
  discover: { likes?: GalleryLikes; previews?: Previews };
  programNotices?: ProgramNotices;
  setProgramNotices(n: ProgramNotices): void;
  covered(on: boolean): void;
  zone: string;
  setZone(zone: string): void;
}

const LiveContext = createContext<Live | null>(null);

export const ACTIONS_DAYS = 30;

const SHELL_READS: readonly Read[] = ["home", "actions", "accounts", "sources", "proposals"];

export function useLive(): Live {
  const live = useContext(LiveContext);
  if (!live) throw new Error("useLive outside LiveProvider");
  return live;
}

export function useRead<T>(read: (client: Client) => Promise<T>, deps: unknown[], on: readonly Read[]): { data?: T; error?: string; reload(): Promise<void> } {
  const { client, follow } = useLive();
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  const [again, setAgain] = useState(0);
  const waiters = useRef<Array<() => void>>([]);
  const following = on.join("\n");
  useEffect(() => follow(on, () => setAgain((n) => n + 1)), [follow, following]);
  useEffect(() => {
    let gone = false;
    let settled = false;
    const pending = waiters.current;
    waiters.current = [];
    const settle = () => {
      if (settled) return;
      settled = true;
      for (const done of pending) done();
    };
    read(client).then(
      (data) => { if (!gone) (setState({ data }), settle()); },
      (error) => { if (!gone) (setState((s) => ({ data: s.data, error: problemWords(error) })), settle()); },
    );
    return () => {
      gone = true;
      if (!settled && pending.length) waiters.current.push(...pending);
    };
  }, [client, again, ...deps]);
  const reload = useCallback(() => new Promise<void>((resolve) => {
    waiters.current.push(resolve);
    setAgain((n) => n + 1);
  }), []);
  return { ...state, reload };
}

export type Lock = "unknown" | "locked" | "open";

type LockedSurface = (p: {
  client: Client; where: "browser" | "program";
  onUnlocked: (note?: (close: () => void) => ReactNode) => void;
  onLost: (why: string) => void;
}) => ReactNode;

export function LiveProvider({ client, device, where, lang, onLost, onLock, locked: Surface, frame: Frame, children }: {
  client: Client; device: PairedDevice; where: "browser" | "program";
  frame: (p: { children: ReactNode }) => ReactNode;
  onLock?: (lock: Lock) => void;
  lang: Lang;
  onLost: (why: string) => void; locked: LockedSurface; children: ReactNode;
}) {
  const [listsAt, setListsAt] = useState(0);
  const [lock, setLock] = useState<Lock>("unknown");
  const locked = lock === "locked";
  const lockedNow = useRef(false);
  lockedNow.current = locked;
  const lockAt = useRef(lock);
  lockAt.current = lock;
  const shown = useRef(false);
  if (lock === "open") shown.current = true;
  const [lists, setLists] = useState<Pick<Live, "home" | "homeProblem" | "away" | "actions" | "proposals" | "accounts" | "packages" | "operations">
    & { problems: Partial<Record<"actions" | "accounts" | "packages" | "operations" | "proposals", string>> }>({ accounts: [], packages: [], operations: [], problems: {} });
  const [signIns, setSignIns] = useState<Record<string, SignIn>>({});
  const [programNotices, setProgramNotices] = useState<ProgramNotices>();
  const [cover, covered] = useState(false);
  const streamsNow = useRef<{ wake(): void }[]>([]);
  const reopen = useCallback(() => {
    for (const s of streamsNow.current) s.wake();
  }, []);
  const [gallery, setGallery] = useState<Live["gallery"]>({});
  const galleryAsked = useRef(0);
  const galleryLanded = useRef(0);
  const galleryJson = useRef<string>(undefined);
  const readGallery = useCallback(async () => {
    const at = ++galleryAsked.current;
    const land = (next: (g: Live["gallery"]) => Live["gallery"]) => {
      if (at < galleryLanded.current) return;
      galleryLanded.current = at;
      setGallery(next);
    };
    await client.galleryIndex().then((answer) => {
      if (at < galleryLanded.current) return;
      const raw = JSON.stringify(answer);
      const same = galleryJson.current === raw;
      galleryJson.current = raw;
      land((g) => (same && g.error === undefined && g.answer !== undefined ? g : { answer }));
    }, (error) => land((g) => ({ ...g, error: problemWords(error) })));
  }, [client]);
  const [checks, setChecks] = useState<Live["checks"]>({});
  const checksBusy = useRef<"no" | "yes" | "again">("no");
  const readChecks = useCallback(() => {
    if (checksBusy.current !== "no") return void (checksBusy.current = "again");
    checksBusy.current = "yes";
    void client.assistant<GalleryChecks>("gallery.checks", {}).then((now) => setChecks({ now }), () => setChecks((c) => ({ ...c, failed: true }))).finally(() => {
      const again = checksBusy.current === "again";
      checksBusy.current = "no";
      if (again) readChecks();
    });
  }, [client]);
  const discover = useRef<Live["discover"]>({}).current;
  useEffect(() => () => void (discover.previews = undefined), []);
  useEffect(() => void (discover.previews?.lang !== lang && (discover.previews = undefined)), [lang]);
  const pagePosts = useRef(false);
  pagePosts.current = where === "browser" || programNotices?.system === false;
  const lost = useRef(onLost);
  lost.current = onLost;
  const listeners = useRef(new Set<(e: AssistantEvent | "reopened") => void>());
  const listen = useCallback((on: (e: AssistantEvent | "reopened") => void) => {
    listeners.current.add(on);
    return () => void listeners.current.delete(on);
  }, []);
  type Follower = { on: readonly Read[]; again: (stale: ReadonlySet<Read> | typeof ALL) => void; atOnce: boolean };
  const followers = useRef(new Set<Follower>());
  const follow = useCallback((on: readonly Read[], again: Follower["again"], atOnce = false) => {
    const f = { on, again, atOnce };
    followers.current.add(f);
    return () => void followers.current.delete(f);
  }, []);
  const stale = useRef<Set<Read> | typeof ALL>(new Set());
  const soon = useRef<ReturnType<typeof setTimeout>>(undefined);
  const bump = useCallback((reads: readonly Read[] | typeof ALL, mine = false) => {
    if (lockedNow.current || reads.length === 0) return;
    const touches = (f: Follower, now: ReadonlySet<Read> | typeof ALL) => now === ALL || f.on.some((r) => now.has(r));
    const now = reads === ALL ? ALL : new Set(reads);
    if (!mine) for (const f of [...followers.current]) if (f.atOnce && touches(f, now)) f.again(now);
    stale.current = reads === ALL || stale.current === ALL ? ALL : new Set([...stale.current, ...reads]);
    clearTimeout(soon.current);
    soon.current = setTimeout(() => {
      const now = stale.current;
      stale.current = new Set();
      for (const f of [...followers.current]) if (!f.atOnce && touches(f, now)) f.again(now);
    }, 80);
  }, []);
  const refresh = useCallback(() => bump(ALL, true), [bump]);
  const readHome = useCallback(() => bump(["home"]), [bump]);
  const listsStale = useRef<Set<Read> | typeof ALL>(ALL);
  useEffect(() => follow(SHELL_READS, (now) => {
    const was = listsStale.current;
    listsStale.current = now === ALL || was === ALL ? ALL : new Set([...was, ...SHELL_READS.filter((r) => now.has(r))]);
    setListsAt((n) => n + 1);
  }), [follow]);

  const langNow = useRef(lang);
  langNow.current = lang;
  useEffect(() => {
    if (where === "program") {
      readProgramNotices(client).then(setProgramNotices, () => {});
      void setProgramNoticesLang(client, lang);
    }
  }, [client, where, lang]);

  useEffect(() => {
    if (lock !== "open") return;
    void readGallery();
    readChecks();
  }, [readGallery, readChecks, lock]);
  useEffect(() => follow(["gallery"], () => lockAt.current === "open" && readChecks()), [follow, readChecks]);
  const listSerial = serialOf(gallery.answer);
  useEffect(() => {
    if (checks.now?.serial != null && listSerial !== undefined && checks.now.serial > (listSerial ?? 0)) (discover.previews = undefined, void readGallery());
  }, [checks.now, listSerial, readGallery]);
  useEffect(() => void (discover.previews?.serial !== listSerial && (discover.previews = undefined)), [listSerial]);

  const awayNow = useRef(false);
  awayNow.current = lists.away === true;
  useEffect(() => {
    if (lock !== "open") return;
    const handlers = (stream: EngineStream, down = false) => ({
      onEvent: (e: StreamEvent) => {
        if (stream === "connection" && e.type === "sign-in state") setSignIns((s) => ({ ...s, [e.data.id]: e.data, ...(e.data.account ? { [e.data.account]: e.data } : {}) }));
        if (pagePosts.current && pageNotices() === "on") void noticeFor(stream, e, client, langNow.current).then((n) => n && showPageNotice(n)).catch(() => {});
        if (stream === "assistant") for (const on of listeners.current) on(e.data as AssistantEvent);
        bump(touched(stream, stream === "assistant" ? e.data as AssistantEvent : e));
      },
      onOpen: (again: boolean) => {
        if (!again && !awayNow.current && !down) return;
        down = false;
        if (stream === "assistant") for (const on of listeners.current) on("reopened");
        bump(ALL);
      },
      onDown: (error: Error) => {
        down = true;
        if (isLocked(error)) setLock("locked");
        else bump(stream === "assistant" ? ["home", "canvases"] : ["home"]);
      },
      onEnd: (error: Error) => lost.current(message(error)),
    });
    const streams = [client.connectionEvents(handlers("connection")), client.assistantEvents(handlers("assistant"))];
    streamsNow.current = streams;
    const every = setInterval(() => bump(["home"]), 30_000);
    return () => {
      for (const s of streams) s.close();
      streamsNow.current = [];
      clearInterval(every);
    };
  }, [client, bump, lock]);

  const listsLang = useRef(lang);
  useEffect(() => {
    let gone = false;
    const stale = listsLang.current === lang ? listsStale.current : ALL;
    listsStale.current = new Set();
    listsLang.current = lang;
    const wants = (r: Read) => stale === ALL || stale.has(r);
    type Settled<T> = { ok: true; v: T } | { ok: false; e: unknown };
    const settle = <T,>(p: Promise<T>): Promise<Settled<T>> => p.then((v) => ({ ok: true as const, v }), (e) => ({ ok: false as const, e }));
    const quick = client.within(15_000);
    const ifStale = <T,>(r: Read, read: () => Promise<T>) => (wants(r) ? settle(read()) : undefined);
    const lockedBy = (home: Settled<SupervisorState> | undefined) => home !== undefined && (home.ok ? home.v.lock === "locked" : isLocked(home.e));
    const state = wants("home") ? settle(client.within(10_000).state()) : Promise.resolve(undefined);
    void state.then((home) => gone || !home || setLock((l) => (lockedBy(home) ? "locked" : l === "locked" ? l : "open")));
    const lists = () => Promise.all([
      ifStale("actions", () => quick.engine<Action[]>("GET", `/actions?since=${new Date(Date.now() - ACTIONS_DAYS * 86_400_000).toISOString()}`)),
      ifStale("accounts", () => quick.engine<Account[]>("GET", `/accounts?language=${encodeURIComponent(lang)}`)),
      ifStale("sources", () => quick.engine<Package[]>("GET", `/packages?language=${encodeURIComponent(lang)}`)),
      ifStale("sources", () => quick.engine<Operation[]>("GET", `/operations?language=${encodeURIComponent(lang)}`)),
      ifStale("proposals", () => quick.assistant<{ proposals: Proposal[] }>("proposal.list")),
    ] as const);
    const known = lockAt.current !== "unknown";
    let landed = false;
    const none: [undefined, undefined, undefined, undefined, undefined] = [undefined, undefined, undefined, undefined, undefined];
    void Promise.all([state, known ? lists() : state.then((home) => (lockedBy(home) ? undefined : home && !home.ok && unreachable(home.e) ? none : lists()))]).then(([home, rest]) => {
      if (gone) return;
      landed = true;
      if (!rest || lockedBy(home) || [home, ...rest].some((r) => r && !r.ok && isLocked(r.e))) return setLock("locked");
      const [actions, accounts, packages, operations, proposals] = rest;
      for (const r of [actions, accounts]) {
        if (r && !r.ok && notLetIn401(r.e)) return lost.current(message(r.e));
      }
      const problem = (r: Settled<unknown> | undefined, before: string | undefined) => (r ? (r.ok ? undefined : problemWords(r.e, lang)) : before);
      setLists((l) => ({
        home: home?.ok ? home.v : l.home,
        homeProblem: home ? (home.ok ? undefined : problemWords(home.e, lang)) : l.homeProblem,
        away: home ? !home.ok && unreachable(home.e) : l.away,
        actions: actions?.ok ? actions.v : l.actions,
        proposals: proposals?.ok ? proposals.v.proposals : l.proposals,
        problems: {
          actions: problem(actions, l.problems.actions), accounts: problem(accounts, l.problems.accounts),
          packages: problem(packages, l.problems.packages), operations: problem(operations, l.problems.operations),
          proposals: problem(proposals, l.problems.proposals),
        },
        accounts: accounts?.ok ? accounts.v : l.accounts,
        packages: packages?.ok ? packages.v : l.packages,
        operations: operations?.ok ? operations.v : l.operations,
      }));
    });
    return () => {
      gone = true;
      if (!landed) listsStale.current = stale === ALL || listsStale.current === ALL ? ALL : new Set([...listsStale.current, ...stale]);
    };
  }, [client, listsAt, lang]);

  const [zone, setZone] = useState(deviceZone);
  const [zoneAgain, setZoneAgain] = useState(0);
  const zoneChanged = useCallback((z: string) => (setZone(z), bump(ALL)), [bump]);
  useEffect(() => listen((e) => e === "reopened" && setZoneAgain((n) => n + 1)), [listen]);
  useEffect(() => {
    if (lock !== "open") return;
    let gone = false;
    offerZone(client).then((z) => gone || setZone(z), () => {});
    return () => void (gone = true);
  }, [client, lock, zoneAgain]);

  const { problems, ...listed } = lists;
  const listsProblem = [problems.actions, problems.accounts, problems.packages, problems.operations].find(Boolean);
  const value = useMemo<Live>(() => ({ client, device, where, refresh, readHome, reopen, follow, listen, signIns, gallery, readGallery, checks, readChecks, discover, programNotices, setProgramNotices, covered, zone, setZone: zoneChanged, ...listed, listsProblem, proposalsProblem: problems.proposals }),
    [client, device, where, refresh, reopen, follow, listen, signIns, gallery, readGallery, checks, readChecks, discover, programNotices, lists, zone, zoneChanged]);
  const [note, setNote] = useState<(close: () => void) => ReactNode>();
  const unlocked = useCallback((said?: (close: () => void) => ReactNode) => {
    lockedNow.current = false;
    setLock("open");
    setNote(() => said);
    bump(ALL);
  }, [bump]);
  useEffect(() => onLock?.(lock), [lock]);
  useEffect(() => () => onLock?.("unknown"), []);
  return (
    <LiveContext.Provider value={value}>
      <Frame>
        {(shown.current || cover) && <div className="yc-live" inert={(locked && !cover) || undefined}><Pictures client={client}>{children}</Pictures></div>}
        {locked && !cover && <Surface client={client} where={where} onUnlocked={unlocked} onLost={(why) => lost.current(why)} />}
        {!locked && note?.(() => setNote(undefined))}
      </Frame>
    </LiveContext.Provider>
  );
}

export function titleOf(operations: Operation[], source: string, id: string, digest?: string): string {
  return titleFor(operations, source, id, digest);
}
