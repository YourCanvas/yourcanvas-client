import { type Dispatch, type SetStateAction, useEffect, useRef, useState } from "react";
import { downloadOf } from "../../lib/connect.ts";
import { appBehind } from "../../lib/app-behind.ts";
import { answer, FrontDoorError } from "../../lib/errors.ts";
import { useLive } from "../live.tsx";
import { keepLater, keepUpdatedTo, keptLater, keptUpdatedTo } from "./kept.ts";
import { holdProgress, laterKey, percent, updateView, updating, type ProgressFloor, type Updating, type View } from "./update-steps.ts";
import { type Program, type Stands } from "./update-words.ts";

type LookOutcome = "ok" | "failed" | "unavailable";

export type Looked = "looking" | "latest" | "failed";

const READ_AFTER_LOOK_MS = 3_000;

const whenTrue = (done: () => boolean, ms: number) => new Promise<void>((resolve) => {
  const until = Date.now() + ms;
  const tick = () => (done() || Date.now() >= until ? resolve() : void setTimeout(tick, 50));
  tick();
});

const HOME_BUSY_MS = 500;
const PROGRAM_BUSY_MS = 500;

const DONE_MS = 6_000;

export type ProgramUpdate = { program: Program | null | undefined; setProgram: Dispatch<SetStateAction<Program | null | undefined>>; again: () => void };

export function useProgramUpdate(): ProgramUpdate {
  const { client, home, where } = useLive();
  const newer = home?.supervisor.newer;
  const inApp = where === "program";
  const [program, setProgram] = useState<Program | null>();
  const [again, setAgain] = useState(0);
  useEffect(() => {
    if (!inApp) return;
    let gone = false;
    client.sender.send("GET", "/program/update").then((r) => answer<Program>(r)).then((p) => gone || setProgram(p), () => gone || setProgram((p) => p ?? null));
    return () => void (gone = true);
  }, [client, newer, inApp, again]);
  const busy = updating(program) !== undefined;
  useEffect(() => {
    if (!inApp) return;
    const every = setInterval(() => setAgain((n) => n + 1), busy ? PROGRAM_BUSY_MS : 60_000);
    return () => clearInterval(every);
  }, [inApp, busy]);
  return { program, setProgram, again: () => setAgain((n) => n + 1) };
}

export interface Update {
  view: View | undefined;
  behind: boolean;
  download: string | undefined;
  lastPercent: number | undefined;
  start(): void;
  finish(): void;
  later(): void;
  goBack(): void;
  back(): void;
  looked: Looked | undefined;
  look(): void;
  forgetLook(): void;
}

export function useUpdate({ program, setProgram, again }: ProgramUpdate): Update {
  const { client, home, where, refresh, readHome } = useLive();
  const inApp = where === "program";
  const [later, setLater] = useState(() => keptLater(localStorage));
  const [asked, setAsked] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [homeAsked, setHomeAsked] = useState<number>();
  const [going, setGoing] = useState<{ version: string; startedAt: string; failed: boolean }>();
  const [updatedTo, setUpdatedTo] = useState(() => (inApp ? keptUpdatedTo(localStorage) : undefined));
  const [switchFailed, setSwitchFailed] = useState<Updating>();
  const [homeDone, setHomeDone] = useState<string>();
  const [looked, setLooked] = useState<Looked>();
  const looking = useRef(false);
  const homeNow = useRef(home);
  homeNow.current = home;
  const wasChecking = useRef<string | undefined>(undefined);
  const tookHome = useRef(true);
  const lastPercent = useRef<number | undefined>(undefined);
  const progressFloor = useRef<ProgressFloor | undefined>(undefined);
  const lastCover = useRef<Updating | undefined>(undefined);
  const appState = program?.app?.state;
  if (appState && (appState.kind === "running" || appState.kind === "ready")) tookHome.current = (appState.home ?? 0) > 0 || appState.step === "home";
  const sv = home?.supervisor;
  const checking = sv?.checking && home?.lock !== "locked" ? sv.version : undefined;
  const behind = inApp && appBehind(program?.app?.version, sv?.version);
  const seen = {
    program, inApp, here: inApp && home?.thisMachine === true, newer: sv?.newer,
    later, asked: asked || (homeAsked !== undefined && !sv?.update && Date.now() - homeAsked < 60_000), finishing, home: tookHome.current, switchFailed, updatedTo: updatedTo ?? homeDone, checking,
    urgent: sv?.urgent, restoredFrom: sv?.restoredFrom, appUrgent: program?.app?.urgent, behind, run: sv?.update,
    going: going && { version: going.version, failed: going.failed },
  };
  const homeBusy = going !== undefined || homeAsked !== undefined || (sv?.update !== undefined && !sv.update.failed) || checking !== undefined;
  useEffect(() => {
    if (!homeBusy) return;
    const every = setInterval(readHome, HOME_BUSY_MS);
    return () => clearInterval(every);
  }, [homeBusy, readHome]);
  useEffect(() => {
    if (homeAsked !== undefined && (sv?.update || Date.now() - homeAsked >= 60_000)) setHomeAsked(undefined);
  });
  useEffect(() => {
    if (!going || !sv) return;
    if (sv.version === going.version) setGoing(undefined);
    else if (sv.startedAt !== going.startedAt && !going.failed) setGoing({ ...going, failed: true });
  }, [sv?.version, sv?.startedAt]);
  let view = updateView(seen);
  if (view?.kind === "failed" && lastCover.current && (view.takeover || view.stands.code === "home")) view = updateView({ ...seen, switchFailed: lastCover.current });
  if (view?.kind !== "cover" && view?.kind !== "cover failed" && view?.kind !== "failed") lastCover.current = undefined;
  if (view?.kind === "down") {
    const held = holdProgress(view.run, progressFloor.current);
    progressFloor.current = held.floor;
    view = { ...view, run: held.run };
    lastPercent.current = percent(held.run);
  } else {
    progressFloor.current = undefined;
  }

  const covered = view?.kind === "cover" ? view.run : undefined;
  useEffect(() => {
    if (!covered) return;
    lastCover.current = covered;
    if (covered.what === "app" && covered.version) keepUpdatedTo(localStorage, covered.version);
  }, [covered?.what, covered?.version, covered?.now.id]);
  const failedCovered = view?.kind === "cover failed" && !switchFailed;
  useEffect(() => {
    const was = lastCover.current;
    if (!failedCovered || !was) return;
    setSwitchFailed(was);
    lastCover.current = undefined;
    keepUpdatedTo(localStorage, undefined);
  }, [failedCovered]);

  useEffect(() => {
    const was = wasChecking.current;
    if (!sv) return;
    wasChecking.current = checking;
    if (was !== undefined && checking === undefined && sv.version === was && !sv.update?.wentBack) setHomeDone(was);
  }, [checking, sv?.version, sv?.update?.wentBack]);
  useEffect(() => {
    if (!homeDone || checking) return;
    const gone = setTimeout(() => setHomeDone(undefined), DONE_MS);
    return () => clearTimeout(gone);
  }, [homeDone, checking]);

  useEffect(() => {
    if (!updatedTo || program === undefined || checking) return;
    if (program?.app?.version !== updatedTo) return void (keepUpdatedTo(localStorage, undefined), setUpdatedTo(undefined));
    const gone = setTimeout(() => (keepUpdatedTo(localStorage, undefined), setUpdatedTo(undefined)), DONE_MS);
    return () => clearTimeout(gone);
  }, [updatedTo, program === undefined, checking]);

  const said = (state: Stands, takeover: boolean) => setProgram((p) => p && (takeover ? { ...p, thisMac: p.thisMac && { ...p.thisMac, state } } : { ...p, app: p.app && { ...p.app, state } }));
  const keepAnswer = (answered: string) => (keepLater(localStorage, answered), setLater(answered));

  return {
    view,
    behind,
    download: inApp ? downloadOf(program?.app) : undefined,
    lastPercent: lastPercent.current,
    looked,
    look() {
      if (looking.current) return;
      looking.current = true;
      setLooked("looking");
      const ask = (path: string): Promise<LookOutcome> => client.sender.send("POST", path, "{}")
        .then((r) => answer<{ outcome: LookOutcome }>(r)).then((a) => a.outcome, () => "failed");
      void (async () => {
        const outcomes = await Promise.all([ask("/supervisor/update/check"), inApp ? ask("/program/update/check") : "unavailable" as const]);
        const before = homeNow.current;
        readHome();
        const program = inApp ? client.sender.send("GET", "/program/update").then((r) => answer<Program>(r)).then(setProgram, () => {}) : undefined;
        await Promise.all([program, whenTrue(() => homeNow.current !== before, READ_AFTER_LOOK_MS)]);
        if (keptLater(localStorage)?.startsWith("offer ")) (keepLater(localStorage, ""), setLater(undefined));
        setLooked(outcomes.includes("failed") || !outcomes.includes("ok") ? "failed" : "latest");
      })().finally(() => (looking.current = false));
    },
    forgetLook() {
      if (!looking.current) setLooked(undefined);
    },
    start() {
      if (view?.kind !== "offer" && view?.kind !== "failed" && view?.kind !== "cover failed") return;
      if ((view.kind === "offer" && view.how !== "app") || (view.kind === "failed" && view.home)) {
        keepLater(localStorage, "");
        setLater(undefined);
        setHomeAsked(Date.now());
        void client.sender.send("POST", "/supervisor/update", "{}").then((r) => answer(r)).then(
          () => refresh(),
          (error) => {
            setHomeAsked(undefined);
            refresh();
          },
        );
        return;
      }
      const takeover = (view.kind === "failed" || view.kind === "cover failed") && view.takeover;
      setSwitchFailed(undefined);
      keepLater(localStorage, "");
      setLater(undefined);
      setAsked(true);
      void client.sender.send("POST", "/program/update", JSON.stringify({ version: view.version }))
        .then((r) => answer<{ app?: Stands; thisMac?: Stands }>(r))
        .then((now) => {
          const state = now.app ?? now.thisMac;
          if (state) said(state, now.thisMac !== undefined);
          again();
        }, () => said({ kind: "failed" }, takeover))
        .finally(() => setAsked(false));
    },
    finish() {
      if (view?.kind !== "ready") return;
      setFinishing(true);
      void client.sender.send("POST", "/program/update/finish", "{}")
        .then((r) => answer<{ app: Stands }>(r))
        .then((now) => said(now.app, false), () => {})
        .finally(() => (setFinishing(false), again()));
    },
    goBack() {
      const previous = sv?.previous;
      if (!previous || !sv) return;
      setGoing({ version: previous.version, startedAt: sv.startedAt, failed: false });
      void client.sender.send("POST", "/supervisor/restore", JSON.stringify({ version: previous.version })).then((r) => answer(r)).catch(() => setGoing((g) => g && { ...g, failed: true }));
    },
    later() {
      if (view?.kind === "offer" || view?.kind === "ready" || view?.kind === "failed") keepAnswer(laterKey(view.kind, view.version));
    },
    back() {
      if (view?.kind === "cover failed") keepAnswer(laterKey("failed", view.version));
      setSwitchFailed(undefined);
      setGoing(undefined);
    },
  };
}
