import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, constants, createReadStream, existsSync, mkdirSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { access, open } from "node:fs/promises";
import path from "node:path";
import { appBehind } from "../lib/app-behind.ts";
import type { Stage } from "../lib/setup-stages.ts";
import { allowsMacTeamChange, compareVersions, latestReleases, ListRefused, MAX_LIST_BYTES, MAX_SIGNATURE_BYTES, readReleaseList, RELEASE_KEYS, RELEASE_LIST, signatureOf, type ReleaseList } from "@yourcanvas/protocol/release";
import { MAX_MAP_BYTES, readMap, sync } from "@yourcanvas/protocol/sync";

export type AppUpdateState =
  | { kind: "none" }
  | ({ kind: "running"; version: string; step: Step; stage?: Stage } & Bytes & { have: number })
  | ({ kind: "ready"; version: string } & Bytes)
  | { kind: "failed"; version: string; code: FailureCode; why: string; folder?: string }
  | { kind: "done"; version: string };

export type Bytes = { app: number; home: number };

export type LookOutcome = "ok" | "failed" | "unavailable";

export type Step = "fetch" | "check" | "place" | "home";

export type FailureCode = "fetch" | "checks" | "place" | "home" | "other";

/**
 * The Windows installer, run silently, seeded from the one NSIS keeps of the last install
 * (`%LOCALAPPDATA%\yourcanvas-updater\installer.exe`).
 */
export type System =
  | { kind: "mac"; app: string }
  | { kind: "windows"; arch: string; installer: string }
  | { kind: "linux"; arch: string; appImage: string | undefined; deb?: boolean };

export function wholeFile(system: System, version: string): string {
  if (system.kind === "mac") return `yourcanvas-${version}-mac-arm64.dmg`;
  if (system.kind === "windows") return `yourcanvas-${version}-windows-${system.arch}.exe`;
  return `yourcanvas-${version}-linux-${system.arch}.${system.deb ? "deb" : "AppImage"}`;
}

export type HomeFirst = (next: string, track: { stage: Stage; fetched: number; download: number }, ready: () => Promise<void>) => Promise<boolean>;

export interface AppUpdate {
  readonly version: string;
  readonly byHand?: boolean;
  state(): AppUpdateState;
  newest(): string | undefined;
  download(): string | undefined;
  urgent(): boolean;
  look(): Promise<LookOutcome>;
  start(version: string): Promise<AppUpdateState>;
  finish(): Promise<AppUpdateState>;
  finishing(): Promise<void> | undefined;
}

export function quitAfterSwitch(update: AppUpdate | undefined, quit: () => void): boolean {
  const finishing = update?.finishing();
  if (!finishing) return false;
  void finishing.then(quit);
  return true;
}

export const LOOK_EVERY_MS = 60 * 60 * 1000;

type Run = (command: string, args: string[]) => Promise<{ code: number; stdout: string; stderr: string }>;

const runCommand: Run = (command, args) => new Promise((resolve) => {
  execFile(command, args, { maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
    resolve({ code: error ? (typeof error.code === "number" ? error.code : 1) : 0, stdout, stderr });
  });
});

type Detach = (command: string, args: string[], env?: NodeJS.ProcessEnv) => void;

const detached: Detach = (command, args, env) => spawn(command, args, { detached: true, stdio: "ignore", windowsHide: true, ...(env ? { env } : {}) }).unref();

const quoted = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;
const psQuoted = (s: string) => `'${s.replace(/'/g, "''")}'`;
/** An AppImage's runtime sets these for the program in it; the next start of the new file must not inherit them. */
const APPIMAGE_ENV = ["APPIMAGE", "APPDIR", "OWD", "ARGV0"];
/**
 * Starts the new AppImage once this app is gone. It first closes what it inherited past stderr: the old AppImage's mount
 * stays up while any process holds its keep-alive pipe or its folder (fds 3 and 1023), which bash closes, sh cannot.
 */
const RELAUNCH = 'for fd in /proc/$$/fd/*; do n=${fd##*/}; [ "$n" -gt 2 ] 2> /dev/null && eval "exec $n<&-"; done; while kill -0 "$1" 2> /dev/null; do sleep 0.05; done; exec "$2"';

class Failed extends Error {
  readonly code: FailureCode;
  readonly folder?: string;
  constructor(code: FailureCode, message: string, folder?: string) {
    super(message);
    this.code = code;
    this.folder = folder;
  }
}
class Missing extends Failed {
  constructor(message: string) {
    super("fetch", message);
  }
}

async function fromFirst<T>(froms: string[], attempt: (from: string) => Promise<T>): Promise<T> {
  let missing: Missing | undefined;
  for (const from of froms) {
    try {
      return await attempt(from);
    } catch (error) {
      if (!(error instanceof Missing)) throw error;
      missing = error;
    }
  }
  throw missing ?? new Failed("fetch", "there is no address to fetch from");
}

async function fetchSmall(from: string, name: string, max: number): Promise<Buffer | undefined> {
  const address = `${from}/${name}`;
  let answer: Response;
  try {
    answer = await fetch(address, { signal: AbortSignal.timeout(30_000) });
  } catch (error) {
    throw new Missing(`${address} could not be reached (${(error as Error & { cause?: Error }).cause?.message ?? (error as Error).message})`);
  }
  if (answer.status === 404) return undefined;
  if (!answer.ok) throw new Failed("fetch", `${address} answered ${answer.status}`);
  let bytes: Buffer;
  try {
    bytes = Buffer.from(await answer.arrayBuffer());
  } catch (error) {
    throw new Missing(`${address} stopped (${(error as Error & { cause?: Error }).cause?.message ?? (error as Error).message})`);
  }
  return bytes.subarray(0, max + 1);
}

const BUNDLE_ID = "ai.yourcanvas.client";
const TEAM_ID = /^[A-Z0-9]{10}$/;

async function signerOf(run: Run, app: string): Promise<{ identifier?: string; team?: string }> {
  const { code, stderr } = await run("codesign", ["-dv", "--verbose=2", app]);
  if (code !== 0) throw new Failed("checks", `codesign could not read the signature of ${app}`);
  const field = (name: string) => new RegExp(`^${name}=(.*)$`, "m").exec(stderr)?.[1]?.trim();
  const team = field("TeamIdentifier");
  return { identifier: field("Identifier"), team: team === "not set" ? undefined : team };
}

async function sealed(run: Run, app: string, key: string): Promise<string | undefined> {
  const { code, stdout } = await run("plutil", ["-extract", key, "raw", "-o", "-", path.join(app, "Contents", "Info.plist")]);
  return code === 0 ? stdout.trim() : undefined;
}

/** A Developer ID app of this bundle, by the given team, notarised (a stapled ticket holds offline). */
const developerId = (team: string) => `anchor apple generic and identifier "${BUNDLE_ID}" and certificate 1[field.1.2.840.113635.100.6.2.6] exists`
  + ` and certificate leaf[field.1.2.840.113635.100.6.1.13] exists and certificate leaf[subject.OU] = "${team}" and notarized`;

export function appUpdate({ system, version, addresses, from, home, homeFirst, quit, quitAfter = 750, log = () => {}, keys = RELEASE_KEYS, transitionKeys, adHoc = false, run = runCommand, detach = detached, pid = process.pid, env = process.env }: {
  system: System;
  version: string;
  addresses: string[];
  from?: string;
  home: string;
  homeFirst?: HomeFirst;
  quit: () => void;
  quitAfter?: number;
  log?: (line: string) => void;
  keys?: readonly string[];
  transitionKeys?: readonly string[];
  /** Takes apps signed ad hoc, by no team, as the same signer: for tests on this Mac only. */
  adHoc?: boolean;
  run?: Run;
  detach?: Detach;
  pid?: number;
  env?: NodeJS.ProcessEnv;
}): AppUpdate {
  const override = from?.replace(/\/+$/, "");
  let now: AppUpdateState = { kind: "none" };
  let found: string | undefined;
  let download: string | undefined;
  let urgent = false;
  let lookFailed = false;
  const folder = path.join(home, "update");
  const track = { stage: "copy" as Stage, fetched: 0, download: 0 };
  let homeGoing: Promise<unknown> | undefined;
  let looking: Promise<LookOutcome> | undefined;
  let finished: Promise<AppUpdateState> | undefined;
  let finishing: ((error?: unknown) => void) | undefined;
  let staged: { copy: string; list: ReleaseList } | undefined;

  async function newest(): Promise<ReleaseList> {
    const froms = override ? [override] : addresses.flatMap((a) => latestReleases(a) ?? []);
    if (froms.length === 0) throw new Failed("fetch", `there is no address of the newest release beside ${addresses.join(" or ")}`);
    return fromFirst(froms, async (source) => {
      const list = await fetchSmall(source, RELEASE_LIST, MAX_LIST_BYTES);
      if (!list) throw new Missing(`there is no list of a release at ${source}`);
      try {
        const signature = await fetchSmall(source, signatureOf(RELEASE_LIST), MAX_SIGNATURE_BYTES);
        if (!signature) throw new Missing(`there is no signature beside the list at ${source}`);
        return readReleaseList(list, signature, keys);
      } catch (error) {
        if (error instanceof ListRefused) throw new Failed("checks", `the list of the newest release was refused: ${error.message}`);
        throw error;
      }
    });
  }

  async function fetchWhole(list: ReleaseList, name: string, file = path.join(folder, name)): Promise<string> {
    const listed = list.files.find((f) => f.name === name);
    if (!listed) throw new Failed("fetch", `the list of release ${list.version} has no ${name}`);
    if (now.kind === "running") Object.assign(now, { app: listed.size, have: 0 });
    if (existsSync(file)) {
      const kept = await sumOf(file);
      if (kept.size === listed.size && kept.sha256 === listed.sha256) {
        if (now.kind === "running") now.have = listed.size;
        return file;
      }
    }
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const part = `${file}.part`;
    await fromFirst(override ? [override] : list.addresses, async (source) => {
      rmSync(part, { force: true });
      const address = `${source}/${name}`;
      let answer: Response;
      try {
        answer = await fetch(address);
      } catch (error) {
        throw new Missing(`${address} could not be reached (${(error as Error & { cause?: Error }).cause?.message ?? (error as Error).message})`);
      }
      if (answer.status === 404) throw new Missing(`${address} answered 404`);
      if (!answer.ok || !answer.body) throw new Failed("fetch", `${address} answered ${answer.status}`);
      const hash = createHash("sha256");
      const out = await open(part, "w", 0o600);
      let seen = 0;
      try {
        for await (const chunk of answer.body as unknown as AsyncIterable<Uint8Array>) {
          seen += chunk.length;
          if (seen > listed.size) throw new Failed("checks", `${name} is larger than the list says; nothing of it was kept`);
          hash.update(chunk);
          await out.write(chunk);
          if (now.kind === "running") now.have = seen;
        }
      } catch (error) {
        await out.close();
        rmSync(part, { force: true });
        if (error instanceof Failed) throw error;
        throw new Missing(`${address} stopped after ${seen} of ${listed.size} bytes (${(error as Error & { cause?: Error }).cause?.message ?? (error as Error).message})`);
      }
      await out.close();
      if (seen !== listed.size || hash.digest("hex") !== listed.sha256) {
        rmSync(part, { force: true });
        throw new Failed("checks", `${name} does not match the list of release ${list.version}; nothing of it was kept`);
      }
    });
    renameSync(part, file);
    return file;
  }

  const at = (step: Step) => void (now.kind === "running" && (now.step = step));

  async function checked(inside: string, list: ReleaseList): Promise<void> {
    if (system.kind !== "mac") return;
    const mine = await signerOf(run, system.app);
    const theirs = await signerOf(run, inside);
    const signed = (team: string | undefined) => (team === undefined ? adHoc : TEAM_ID.test(team));
    if (!signed(mine.team) || mine.identifier !== BUNDLE_ID) throw new Failed("checks", `this app is not signed as ${BUNDLE_ID} by a Developer ID team, so it does not update itself`);
    if (!signed(theirs.team) || theirs.identifier !== BUNDLE_ID) throw new Failed("checks", `the new app is not signed as ${BUNDLE_ID} by a Developer ID team`);
    const installed = await run("codesign", ["--verify", "--deep", "--strict", ...(mine.team ? [`-R=${developerId(mine.team)}`] : []), system.app]);
    if (installed.code !== 0 || (await sealed(run, system.app, "CFBundleIdentifier")) !== BUNDLE_ID) throw new Failed("checks", "this app's signature does not hold");
    const verified = await run("codesign", ["--verify", "--deep", "--strict", ...(theirs.team ? [`-R=${developerId(theirs.team)}`] : []), inside]);
    if (verified.code !== 0) throw new Failed("checks", `the new app's signature does not hold (${verified.stderr.trim().split("\n")[0]})`);
    if ((await sealed(run, inside, "CFBundleIdentifier")) !== BUNDLE_ID) throw new Failed("checks", `the new app is not ${BUNDLE_ID}`);
    const sealedVersion = await sealed(run, inside, "CFBundleShortVersionString");
    if (sealedVersion !== list.version) throw new Failed("checks", `the new app says it is release ${sealedVersion ?? "(none)"}, not ${list.version} as the list says`);
    if (compareVersions(list.version, version) <= 0) throw new Failed("checks", `release ${list.version} is not newer than this app's ${version}`);
    if (mine.team === theirs.team) return;
    if (!mine.team || !theirs.team || !allowsMacTeamChange(list, mine.team, theirs.team, Date.now(), transitionKeys)) {
      throw new Failed("checks", "the new app is signed by another team than this one, and no valid approval in the list allows that change");
    }
  }

  async function synced(list: ReleaseList, base: string, seeds: string[], into: string): Promise<boolean> {
    const map = list.files.find((f) => f.name === `${base}.ycmap.zst`);
    const file = list.files.find((f) => f.name === (system.kind === "mac" ? `${base}.ycpack` : base));
    if (!map || !file) return false;
    for (const source of override ? [override] : list.addresses) {
      try {
        const bytes = await fetchSmall(source, map.name, MAX_MAP_BYTES);
        if (!bytes) continue;
        rmSync(into, { recursive: true, force: true });
        const result = await sync({
          map: readMap(bytes, map), source: `${source}/${file.name}`, seeds, into,
          onProgress: ({ fetched, total }) => void (now.kind === "running" && Object.assign(now, { app: bytes.length + total, have: bytes.length + fetched })),
        });
        if (result.full) {
          log(`The app's update to release ${list.version} fetches the whole ${wholeFile(system, list.version)}: ${result.reason}.`);
          return false;
        }
        if (now.kind === "running") now.app = now.have = bytes.length + result.fetched;
        return true;
      } catch (error) {
        log(`The app's small update to release ${list.version} from ${source} did not work: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return false;
  }

  async function besideApp(list: ReleaseList, app: string, dmg: string, copy: string): Promise<string> {
    at("check");
    const mount = path.join(folder, "mounted");
    rmSync(mount, { recursive: true, force: true });
    mkdirSync(mount, { recursive: true });
    const attached = await run("hdiutil", ["attach", "-nobrowse", "-readonly", "-noautoopen", "-mountpoint", mount, dmg]);
    if (attached.code !== 0) throw new Failed("checks", `the dmg could not be opened (${attached.stderr.trim()})`);
    try {
      const inside = path.join(mount, "Your Canvas.app");
      if (!existsSync(inside)) throw new Failed("checks", "the dmg holds no Your Canvas.app");
      await checked(inside, list);
      at("place");
      rmSync(copy, { recursive: true, force: true });
      const copied = await run("ditto", [inside, copy]);
      if (copied.code !== 0) {
        rmSync(copy, { recursive: true, force: true });
        throw new Failed("place", `the new app could not be put beside this one in ${path.dirname(app)} (${copied.stderr.trim()})`, path.dirname(app));
      }
      return copy;
    } finally {
      await run("hdiutil", ["detach", mount, "-force"]);
      rmSync(mount, { recursive: true, force: true });
    }
  }

  function swapScript(app: string, copy: string, dmg?: string): string {
    const old = path.join(path.dirname(app), `.yourcanvas-replaced.app`);
    const script = path.join(folder, "swap.sh");
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    writeFileSync(script, [
      "#!/bin/sh",
      `while kill -0 ${pid} 2> /dev/null; do sleep 0.05; done`,
      `rm -rf ${quoted(old)}`,
      `mv ${quoted(app)} ${quoted(old)} || exit 1`,
      `if mv ${quoted(copy)} ${quoted(app)}; then rm -rf ${quoted(old)}${dmg ? ` ${quoted(dmg)}` : ""}; else mv ${quoted(old)} ${quoted(app)}; fi`,
      `open ${quoted(app)}`,
      "",
    ].join("\n"));
    chmodSync(script, 0o700);
    return script;
  }

  async function sumOf(file: string): Promise<{ size: number; sha256: string }> {
    const hash = createHash("sha256");
    let size = 0;
    for await (const chunk of createReadStream(file)) {
      size += (chunk as Buffer).length;
      hash.update(chunk as Buffer);
    }
    return { size, sha256: hash.digest("hex") };
  }

  async function builtFile(list: ReleaseList, name: string, seeds: string[], file: string, into: string): Promise<void> {
    rmSync(file, { force: true });
    if (!(await synced(list, name, seeds, into))) return void (await fetchWhole(list, name, file));
    at("check");
    try {
      renameSync(path.join(into, name), file);
    } finally {
      rmSync(into, { recursive: true, force: true });
    }
    const listed = list.files.find((f) => f.name === name)!;
    const got = await sumOf(file);
    if (got.size !== listed.size || got.sha256 !== listed.sha256) {
      rmSync(file, { force: true });
      throw new Failed("checks", `${name} built by a small update does not match the list of release ${list.version}; nothing of it was kept`);
    }
  }

  async function writable(): Promise<void> {
    if (system.kind === "windows") return;
    if (system.kind === "linux" && system.deb) throw new Failed("other", "this app was installed from a .deb, which does not replace itself: the new .deb is offered to download");
    if (system.kind === "linux" && !system.appImage) throw new Failed("other", "this app runs unpacked, not from an AppImage, so it does not update itself");
    let place: string;
    try {
      place = path.dirname(system.kind === "mac" ? system.app : realpathSync(system.appImage!));
    } catch (error) {
      throw new Failed("other", `the AppImage this app runs from is not there (${(error as Error).message})`);
    }
    try {
      await access(place, constants.W_OK);
    } catch {
      throw new Failed("place", `the new app could not be put beside this one in ${place}, which cannot be written to`, place);
    }
  }

  async function stillChecked(copy: string, list: ReleaseList): Promise<void> {
    try {
      await checked(copy, list);
    } catch (error) {
      rmSync(copy, { recursive: true, force: true });
      throw error;
    }
  }

  async function built(list: ReleaseList): Promise<{ copy: string; dmg?: string }> {
    const next = list.version;
    const name = wholeFile(system, next);
    if (system.kind === "windows") {
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      const file = path.join(folder, name);
      await builtFile(list, name, [system.installer], file, path.join(folder, `.yourcanvas-${next}`));
      return { copy: file };
    }
    if (system.kind === "linux") {
      const appImage = realpathSync(system.appImage!);
      const file = path.join(path.dirname(appImage), `.yourcanvas-${next}.AppImage`);
      await builtFile(list, name, [appImage], file, path.join(path.dirname(appImage), `.yourcanvas-${next}.sync`));
      chmodSync(file, 0o755);
      return { copy: file };
    }
    const app = system.app;
    const copy = path.join(path.dirname(app), `.yourcanvas-${next}.app`);
    if (await synced(list, `yourcanvas-${next}-mac-arm64.app`, [app], copy)) {
      at("check");
      await stillChecked(copy, list);
      return { copy };
    }
    const dmg = await fetchWhole(list, name);
    return { copy: await besideApp(list, app, dmg, copy), dmg };
  }

  function place({ copy, dmg }: { copy: string; dmg?: string }): void {
    if (system.kind === "mac") return detach("/bin/sh", [swapScript(system.app, copy, dmg)]);
    if (system.kind === "windows") {
      const script = [
        `Wait-Process -Id ${pid} -ErrorAction SilentlyContinue`,
        `$p = Start-Process -FilePath ${psQuoted(copy)} -ArgumentList '--updated','/S','--force-run' -PassThru`,
        "$p.WaitForExit()",
        `Remove-Item -LiteralPath ${psQuoted(copy)} -ErrorAction SilentlyContinue`,
      ].join("; ");
      // A detached PowerShell has no console and does nothing: `start` gives it one, minimised, which it hides.
      return detach("cmd.exe", ["/d", "/c", "start", '""', "/min", "powershell.exe", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")]);
    }
    const appImage = realpathSync(system.appImage!);
    try {
      renameSync(copy, appImage);
    } catch (error) {
      rmSync(copy, { force: true });
      throw new Failed("place", `the new AppImage could not take the place of ${appImage} (${(error as Error).message})`, path.dirname(appImage));
    }
    const clean = Object.fromEntries(Object.entries(env).filter(([name]) => !APPIMAGE_ENV.includes(name)));
    detach("/bin/bash", ["-c", RELAUNCH, "bash", String(pid), appImage], clean);
  }

  const state = (): AppUpdateState => (now.kind === "running" && now.step === "home"
    ? { ...now, stage: track.stage, home: track.download || now.home, have: track.fetched }
    : now);

  async function ready(): Promise<void> {
    const was = state();
    if (was.kind !== "running") return;
    const back = now;
    now = { kind: "ready", version: was.version, app: was.app, home: was.home };
    await new Promise<void>((resolve, reject) => (finishing = (error) => ((finishing = undefined), (now = back), error ? reject(error) : resolve())));
  }

  async function update(offered: string): Promise<void> {
    const list = await newest();
    const next = list.version;
    if (compareVersions(next, offered) < 0) throw new Failed("other", `the newest release is ${next}, older than ${offered}`);
    await writable();
    now = { kind: "running", version: next, step: "fetch", app: 0, home: 0, have: 0 };
    const made = await built(list);
    staged = { copy: made.copy, list };
    let waited = false;
    const waits = () => ((waited = true), ready());
    if (homeFirst) {
      at("home");
      Object.assign(track, { stage: "copy", fetched: 0, download: 0 });
      homeGoing = homeFirst(next, track, waits);
      try {
        await homeGoing;
      } catch (error) {
        rmSync(made.copy, { recursive: true, force: true });
        if (error instanceof Failed) throw error;
        throw new Failed("home", `the home on this computer did not take release ${next} over: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        homeGoing = undefined;
      }
    }
    if (!waited) {
      if (now.kind === "running") now.home = 0;
      await waits();
    }
    place(made);
    now = { kind: "done", version: next };
    setTimeout(quit, quitAfter);
  }

  return {
    version,
    byHand: system.kind === "linux" && system.deb === true,
    state,
    finishing: () => (homeGoing && track.stage === "unpack" ? homeGoing.then(() => {}, () => {}) : undefined),
    newest: () => found,
    download: () => download,
    urgent: () => found !== undefined && urgent,
    look: () => (looking ??= (async (): Promise<LookOutcome> => {
      try {
        const list = await newest();
        const next = compareVersions(list.version, version) > 0 ? list.version : undefined;
        if (next && next !== found) log(`Release ${next} is out${list.urgent ? ", marked urgent" : ""}; this app is ${version}.`);
        found = next;
        download = next && `${override ?? list.addresses[0]}/${wholeFile(system, next)}`;
        urgent = list.urgent;
        lookFailed = false;
        return "ok";
      } catch (error) {
        if (!lookFailed) log(`The app could not look for a newer release: ${error instanceof Error ? error.message : String(error)}`);
        lookFailed = true;
        return "failed";
      }
    })().finally(() => (looking = undefined))),
    async start(next) {
      if (now.kind === "running" || now.kind === "ready" || now.kind === "done") return state();
      if (compareVersions(next, version) <= 0) throw new Error(`This app is release ${version} already.`);
      now = { kind: "running", version: next, step: "fetch", app: 0, home: 0, have: 0 };
      void update(next).catch((error) => {
        const why = error instanceof Error ? error.message : String(error);
        const failed = error instanceof Failed ? error : undefined;
        now = { kind: "failed", version: now.kind === "none" ? next : now.version, code: failed?.code ?? "other", why, ...(failed?.folder ? { folder: failed.folder } : {}) };
        log(`The app's update to release ${now.version} failed: ${why}`);
      });
      return now;
    },
    finish: () => (finished ??= (async (): Promise<AppUpdateState> => {
      const go = finishing;
      if (!go) throw new Error("No update waits to be finished.");
      const recheck = system.kind === "mac" && staged ? stillChecked(staged.copy, staged.list) : Promise.resolve();
      go(await recheck.then(() => undefined, (error: unknown) => error));
      await new Promise((resolve) => setImmediate(resolve));
      return state();
    })().finally(() => (finished = undefined))),
  };
}

export async function updateByItself(update: AppUpdate, home: { version?: string; restoredFrom?: string; locked?: boolean } | undefined): Promise<void> {
  if (update.byHand) return;
  const newest = update.newest();
  const must = update.urgent() || appBehind(update.version, home?.version);
  const target = must && newest !== home?.restoredFrom ? newest : undefined;
  if (!target || compareVersions(target, update.version) <= 0) return;
  const now = update.state();
  if (now.kind === "none") await update.start(target);
  else if (now.kind === "ready" && now.version !== home?.restoredFrom && !home?.locked) await update.finish();
}
