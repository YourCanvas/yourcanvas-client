import type { Program, Stands } from "./update-words.ts";

export type StepId = "app" | "check" | "home" | "switch" | "restart" | "putBack";

export interface UpdateStep {
  id: StepId;
  at: "done" | "now" | "later";
  blocks: boolean;
  bytes?: number;
}

export interface Updating {
  what: "app" | "home";
  version: string;
  steps: UpdateStep[];
  now: UpdateStep;
  blocking: boolean;
  have: number;
  total: number;
  pct?: number;
}

const BLOCKS: ReadonlySet<StepId> = new Set(["switch", "restart", "putBack"]);
const WITH_HOME: StepId[] = ["app", "check", "home", "switch", "restart"];
const APP_ONLY: StepId[] = ["app", "check", "restart"];

function steps(order: StepId[], now: StepId, bytes: Partial<Record<StepId, number>> = {}): Pick<Updating, "steps" | "now" | "blocking"> {
  const at = order.indexOf(now);
  const list = order.map((id, n): UpdateStep => ({
    id, at: n < at ? "done" : n === at ? "now" : "later", blocks: BLOCKS.has(id), ...(bytes[id] ? { bytes: bytes[id] } : {}),
  }));
  return { steps: list, now: list[at]!, blocking: BLOCKS.has(now) };
}

const takeoverOf = (program: Program | null | undefined) => {
  const kind = program?.thisMac?.state.kind;
  return kind === "none" || kind === "done" ? null : program?.thisMac ?? null;
};

export function updating(program: Program | null | undefined, { home = true, withHome = false }: { home?: boolean; withHome?: boolean } = {}): Updating | undefined {
  const takeover = takeoverOf(program);
  const t = takeover?.state;
  if (takeover && t && t.kind !== "failed" && t.kind !== "done") {
    const total = t.download ?? 0;
    const now: StepId = t.kind === "running" && t.stage !== "copy" && t.stage !== "fetch" ? "switch" : "home";
    return { ...steps(["home", "switch"], now, { home: total }), what: "home", version: takeover.version, have: Math.min(t.fetched ?? 0, total), total };
  }
  const app = program?.app?.state;
  if (app?.kind === "done") return { ...steps(home ? WITH_HOME : APP_ONLY, "restart"), what: "app", version: app.version ?? "", have: 0, total: 0 };
  if (app?.kind !== "running") return undefined;
  return running(app, withHome);
}

function running(app: Stands, withHome = false): Updating {
  const total = (app.step === "home" ? app.home : app.app) ?? 0;
  const now: StepId = app.step === "check" || app.step === "place" ? "check"
    : app.step === "home" ? (app.stage === "copy" || app.stage === "fetch" ? "home" : "switch")
    : "app";
  const order = withHome || (app.home ?? 0) > 0 || app.step === "home" ? WITH_HOME : APP_ONLY;
  return { ...steps(order, now, { app: app.app, home: app.home }), what: "app", version: app.version ?? "", have: Math.min(app.have ?? 0, total), total };
}

export const percent = (u: Pick<Updating, "have" | "total" | "pct">): number | undefined =>
  u.pct !== undefined ? u.pct : u.total > 0 ? Math.min(100, Math.floor((u.have / u.total) * 100)) : undefined;

export interface ProgressFloor {
  key: string;
  pct: number;
}

export function holdProgress(run: Updating, floor: ProgressFloor | undefined): { run: Updating; floor: ProgressFloor | undefined } {
  const key = `${run.what}:${run.version}:${run.now.id}`;
  const raw = percent({ have: run.have, total: run.total });
  const prev = floor?.key === key ? floor.pct : undefined;
  if (raw === undefined) return prev === undefined ? { run, floor: undefined } : { run: { ...run, pct: prev }, floor };
  const pct = prev === undefined ? raw : Math.max(prev, raw);
  return { run: { ...run, pct }, floor: { key, pct } };
}

export const coverPercent = (u: Updating): number => (u.now.id === "restart" ? 96 : 86);

export type View =
  | { kind: "offer"; how: "app" | "home"; version: string; quiet: boolean; urgent: boolean; byHand?: boolean; behind?: boolean }
  | { kind: "down"; run: Updating }
  | { kind: "ready"; version: string; quiet: boolean; urgent: boolean }
  | { kind: "failed"; version: string; stands: Stands; takeover: boolean; quiet: boolean; urgent: boolean; home?: boolean }
  | { kind: "back"; version: string; failed: boolean }
  | { kind: "cover"; run: Updating }
  | { kind: "cover failed"; run: Updating; version: string; stands: Stands; takeover: boolean }
  | { kind: "checking"; version: string }
  | { kind: "done"; version: string };

export const laterKey = (kind: "offer" | "ready" | "failed", version: string) => `${kind} ${version}`;

export interface Seen {
  program: Program | null | undefined;
  inApp: boolean;
  here: boolean;
  newer?: string;
  later?: string;
  asked: boolean;
  finishing: boolean;
  home: boolean;
  switchFailed?: Updating;
  updatedTo?: string;
  urgent?: boolean;
  restoredFrom?: string;
  appUrgent?: boolean;
  behind?: boolean;
  run?: { version: string; stage: "fetch" | "switch"; failed?: string; wentBack?: boolean; download?: number; fetched?: number };
  going?: { version: string; failed: boolean };
  checking?: string;
}

const homeRun = (now: StepId, version: string, run?: Seen["run"]): Updating => {
  const total = run?.download ?? 0;
  return { ...steps(["home", "switch"], now, { home: total }), what: "home", version, have: Math.min(run?.fetched ?? 0, total), total };
};

export function updateView(s: Seen): View | undefined {
  const { program, inApp, here, newer, later } = s;
  if (s.going) return { kind: "back", version: s.going.version, failed: s.going.failed };
  const urgentOf = (version: string, app = false) => (app ? s.appUrgent === true || s.behind === true : s.urgent === true && version === newer) && version !== s.restoredFrom;
  const quietOf = (kind: "offer" | "ready" | "failed", version: string, app = false) => !urgentOf(version, app) && later === laterKey(kind, version);
  const takeover = takeoverOf(program);
  const app = program?.app ?? null;
  const appNewer = !takeover && app ? app.newest ?? (here && newer !== undefined && newer !== app.version ? newer : undefined) ?? app.state.version : undefined;
  const offered = takeover?.version ?? appNewer;
  const willUpdateHome = here && newer !== undefined;
  const run = updating(program, { home: s.home, withHome: willUpdateHome });
  if (run?.blocking) return { kind: "cover", run };
  const homeFailed = (failed: NonNullable<Seen["run"]>): View => {
    const code = failed.wentBack ? "went back" : failed.stage === "fetch" ? "fetch" : "home";
    return { kind: "failed", version: failed.version, stands: { kind: "failed", code }, takeover: false, quiet: quietOf("failed", failed.version), urgent: urgentOf(failed.version), home: true };
  };
  const past = (version: string | undefined) => version !== undefined && version !== s.run?.version;
  const wentBack = s.run?.failed && s.run.wentBack ? s.run : undefined;
  if (wentBack && !past(newer) && !past(offered)) return homeFailed(wentBack);
  const state = app?.state;
  if (s.finishing && state?.kind === "ready") {
    const order = s.home ? WITH_HOME : APP_ONLY;
    return { kind: "cover", run: { ...steps(order, s.home ? "switch" : "restart", { app: state.app, home: state.home }), what: "app", version: state.version ?? "", have: 0, total: 0 } };
  }
  if (inApp && program === undefined) return undefined;
  if (run) return { kind: "down", run };
  if (state?.kind === "ready" && state.version) return { kind: "ready", version: state.version, quiet: quietOf("ready", state.version, true), urgent: urgentOf(state.version, true) };
  if (offered === undefined) {
    if (s.checking) return { kind: "checking", version: s.checking };
    if (s.updatedTo) return { kind: "done", version: s.updatedTo };
    const going = s.run && !s.run.failed ? s.run : undefined;
    if (going) return going.stage === "switch" ? { kind: "cover", run: homeRun("switch", going.version, going) } : { kind: "down", run: homeRun("home", going.version, going) };
    if (s.asked && newer) return { kind: "down", run: homeRun("home", newer) };
    if (s.run?.failed && !wentBack && !past(newer)) return homeFailed(s.run);
    if (!newer) return undefined;
    return { kind: "offer", how: "home", version: newer, quiet: quietOf("offer", newer), urgent: urgentOf(newer) };
  }
  const stands = takeover ? takeover.state : app!.state;
  if (s.asked) {
    const started = takeover
      ? { ...steps(["home", "switch"], "home"), what: "home" as const }
      : { ...steps(willUpdateHome ? WITH_HOME : APP_ONLY, "app"), what: "app" as const };
    return { kind: "down", run: { ...started, version: offered, have: 0, total: 0 } };
  }
  if (stands.kind === "failed") {
    const failed = { version: offered, stands, takeover: takeover !== null };
    if (s.switchFailed) return { kind: "cover failed", run: s.switchFailed, ...failed };
    return { kind: "failed", ...failed, quiet: quietOf("failed", offered, true), urgent: urgentOf(offered, true) };
  }
  return { kind: "offer", how: "app", version: offered, quiet: quietOf("offer", offered, true), urgent: urgentOf(offered, true), ...(!takeover && app?.byHand ? { byHand: true } : {}), ...(!takeover && s.behind ? { behind: true } : {}) };
}
