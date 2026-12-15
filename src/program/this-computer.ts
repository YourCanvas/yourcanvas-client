import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statfsSync, statSync, symlinkSync } from "node:fs";
import { open } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { compareVersions, ListRefused, MAX_LIST_BYTES, MAX_SIGNATURE_BYTES, readReleaseList, RELEASE_KEYS, RELEASE_LIST, signatureOf, type ReleaseList } from "@yourcanvas/protocol/release";
import { STAGES, type Stage } from "../lib/setup-stages.ts";
import { homePaths } from "./home.ts";
import { paired } from "./paired.ts";
import { pairAtStart, supervisorAnswers, supervisorState } from "./supervisor.ts";

const GB = 1_000_000_000;
export const DISK_BESIDE = 4 * GB;
/** On Windows the home's Linux and the images unpacked in it grow its virtual disk on the same drive. */
export const WINDOWS_UNPACKED = 3.5 * GB;
export const PACKAGE_GUESS = 60_000_000;
/** macOS 26 is Darwin 25. */
const DARWIN_FLOOR = 25;
/** As the supervisor's setup: a Raspberry Pi 4 with 4 GB says about 3.9 GB. */
const MIN_MEMORY = 3.5 * 1024 ** 3;
const GLIBC_FLOOR = "2.34";
const FRONT_DOOR_PORT = 7443;
const ENGINE_PORT = 7110;
const LINUX_PATH = "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin";

const WEIGHT: Record<Stage, number> = { copy: 0.02, fetch: 0.75, unpack: 0.11, start: 0.08, pair: 0.04 };

export type NotHere = "elsewhere" | "runtime" | "windows10" | "windowsArm" | "windowsMemory" | "wslMemory" | "wslPolicy" | "wslNested" | "processor" | "macos" | "kvm" | "memory" | "glibc" | "systemd" | "disk" | "supervisor" | "paired";

export type Need = { need: "root"; commands: string[] } | { need: "restart" } | { need: "otherLinux" };

export type SetupState = { linux?: true; windows?: true } & (
  | { kind: "none"; why: NotHere; removable: boolean; need?: number }
  | { kind: "possible"; download: number; removable: false }
  | ({ kind: "running" | "failed" | "done"; stage: Stage; progress: number; fetched: number; download: number; removable: boolean } & Partial<Need>));

export interface ComputerHost {
  platform: NodeJS.Platform;
  arch: string;
  release: string;
  free: (place: string) => number;
  portFree: (port: number) => Promise<boolean>;
  memory: number;
  glibc: string | undefined;
  kvm: () => "none" | "root only" | { group: string };
  userManager: () => Promise<boolean>;
  /** Asked inside the service manager, which runs the job: its groups and the device's ACL count, not this app's. */
  jobOpensKvm: () => Promise<boolean>;
  asRoot: (script: string) => Promise<number>;
  side?: (place: string) => HomeSide;
  windows?: WindowsSteps;
}

export interface HomeSide {
  downloads: (version: string) => { here: string; there: string };
  exists: (file: string) => Promise<boolean>;
  readlink: (link: string) => Promise<string | undefined>;
  release: (dir: string, keys: readonly string[]) => Promise<ReleaseList | undefined>;
  folders: (dir: string) => Promise<string[]>;
  point: (place: string, version: string) => Promise<void>;
  move: (from: string, to: string) => Promise<void>;
  remove: (file: string) => Promise<void>;
  run: (command: string, args: string[], env: NodeJS.ProcessEnv, log: (line: string) => void) => Promise<string>;
}

export interface WindowsSteps {
  notHere: () => Promise<{ why: NotHere; need?: number } | undefined>;
  root: (version: string) => string;
  around: (o: { port: number; log: (line: string) => void }) => Promise<void>;
  imported: () => Promise<boolean>;
  ownLinux: (image: string | undefined, log: (line: string) => void) => Promise<void>;
  gone: () => Promise<boolean>;
  removed: (o: { data: boolean; log: (line: string) => void }) => Promise<void>;
  consent: () => void;
  startsItself: (log?: (line: string) => void) => Promise<boolean>;
}

export interface ThisComputer {
  state(): Promise<SetupState>;
  pendingUpdate(): Promise<string | undefined>;
  update(): Promise<SetupState>;
  homeFirst(next: string, track: Track & { download: number }, ready: () => Promise<void>): Promise<boolean>;
  start(): Promise<SetupState>;
  remove(o: { data: boolean }): Promise<void>;
  canRestart(): boolean;
  restart(): Promise<void>;
  homeGone(): Promise<boolean>;
  notSetUp(): Promise<boolean>;
  aroundAgain(): Promise<void>;
}

type ListedFile = ReleaseList["files"][number];

function readList(dir: string, name: string, keys: readonly string[]): ReleaseList | undefined {
  try {
    const list = path.join(dir, name);
    return readReleaseList(readFileSync(list), existsSync(`${list}.sig`) ? readFileSync(`${list}.sig`) : Buffer.alloc(0), keys);
  } catch (error) {
    if (error instanceof ListRefused || (error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

export const readRelease = (dir: string, keys: readonly string[] = RELEASE_KEYS): ReleaseList | undefined => readList(dir, "manifest.json", keys);

export const packageName = (version: string, platform: NodeJS.Platform, arch: string) =>
  `yourcanvas-server-${version}-${platform === "darwin" ? "mac" : "linux"}-${arch}.tar.xz`;

export async function takeOverAtStart(computer: Pick<ThisComputer, "pendingUpdate" | "update">, home: { restoredFrom?: string } | undefined): Promise<boolean> {
  if (!home) return false;
  const pending = await computer.pendingUpdate();
  if (!pending || pending === home.restoredFrom) return false;
  void computer.update();
  return true;
}

export interface Track {
  stage: Stage;
  fetched: number;
}

export class Failed extends Error {}
class Missing extends Failed {}
export class Stopped extends Failed {
  readonly need: Need;
  constructor(message: string, need: Need) {
    super(message);
    this.need = need;
  }
}

const out = (command: string, args: string[]) => new Promise<string | undefined>((resolve) => {
  execFile(command, args, { encoding: "utf8", timeout: 10_000 }, (error, stdout) => resolve(error ? undefined : stdout.trim()));
});

// Electron sets DBUS_SESSION_BUS_ADDRESS to "disabled:" when the session gave none: passed on, systemd-run --user finds no
// bus, where without it systemd takes $XDG_RUNTIME_DIR/bus.
const linuxEnv = (): NodeJS.ProcessEnv => Object.fromEntries(["XDG_RUNTIME_DIR", "DBUS_SESSION_BUS_ADDRESS", "DISPLAY", "WAYLAND_DISPLAY"].flatMap((k) => (process.env[k] && process.env[k] !== "disabled:" ? [[k, process.env[k]]] : [])));

export const computerHost = (): ComputerHost => ({
  platform: process.platform, arch: process.arch, release: os.release(),
  free: (place) => {
    let dir = place;
    while (!existsSync(dir)) dir = path.dirname(dir);
    const fs = statfsSync(dir);
    return fs.bavail * fs.bsize;
  },
  portFree: (port) => new Promise((resolve) => {
    const s = net.createServer();
    s.once("error", () => resolve(false));
    s.listen(port, "127.0.0.1", () => s.close(() => resolve(true)));
  }),
  memory: os.totalmem(),
  glibc: (process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined)?.header?.glibcVersionRuntime,
  kvm: () => {
    try {
      const s = statSync("/dev/kvm");
      if (s.gid === 0 && (s.mode & 0o066) === 0) return "root only";
      const line = readFileSync("/etc/group", "utf8").split("\n").find((l) => l.split(":")[2] === String(s.gid));
      return { group: line?.split(":")[0] ?? String(s.gid) };
    } catch {
      return "none";
    }
  },
  userManager: async () => (await out("systemctl", ["--user", "show", "--property=Version", "--value"])) !== undefined,
  jobOpensKvm: async () => {
    const env = { PATH: LINUX_PATH, ...linuxEnv() };
    return new Promise((resolve) => execFile("systemd-run", ["--user", "--wait", "--quiet", "--collect", "--", "/bin/sh", "-c", "test -r /dev/kvm && test -w /dev/kvm"], { env, timeout: 30_000 }, (error) => resolve(!error)));
  },
  asRoot: (script) => new Promise((resolve) => {
    execFile("pkexec", ["/bin/sh", "-c", script], { timeout: 10 * 60_000 }, (error) => resolve(!error ? 0 : (error as NodeJS.ErrnoException).code === "ENOENT" ? 127 : typeof error.code === "number" ? error.code : 1));
  }),
});

const freePort = () => new Promise<number>((resolve, reject) => {
  const s = net.createServer();
  s.once("error", reject);
  s.listen(0, "127.0.0.1", () => {
    const { port } = s.address() as net.AddressInfo;
    s.close(() => resolve(port));
  });
});

function run(command: string, args: string[], env: NodeJS.ProcessEnv, log: (line: string) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { env, maxBuffer: 16 * 1024 * 1024 }, (error, stdout, stderr) => {
      const said = `${stdout}${stderr}`.trim();
      for (const line of said.split("\n").slice(-20)) if (line) log(`  ${line}`);
      if (error) reject(new Failed(`${path.basename(command)} ${args[0]} ended ${typeof error.code === "number" ? `with code ${error.code}` : `(${error.message})`}`));
      else resolve(stdout);
    });
  });
}

const older = (have: string, need: string) => compareVersions(`${have}.0`.split(".").slice(0, 3).join("."), `${need}.0`) < 0;
const quote = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;

export const localSide = (place: string): HomeSide => ({
  downloads: (version) => {
    const dir = path.join(place, ".downloads", version);
    return { here: dir, there: dir };
  },
  exists: async (file) => existsSync(file),
  readlink: async (link) => {
    try {
      return readlinkSync(link);
    } catch {
      return undefined;
    }
  },
  release: async (dir, keys) => readRelease(dir, keys),
  folders: async (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : []),
  point: async (at, version) => {
    const link = path.join(at, ".current.new");
    rmSync(link, { force: true });
    symlinkSync(version, link);
    renameSync(link, path.join(at, "current"));
  },
  move: async (from, to) => {
    rmSync(to, { recursive: true, force: true });
    renameSync(from, to);
  },
  remove: async (file) => rmSync(file, { recursive: true, force: true }),
  run,
});

export function thisComputer({ home, supervisorHome, release, place, from, name, log, onPaired, host = computerHost(), engineWaitMs = 600_000, pollMs = 1_000, keys = RELEASE_KEYS }: {
  home: string;
  supervisorHome: string;
  release: ReleaseList | undefined;
  place: string;
  from?: string;
  name: string;
  log: (line: string) => void;
  onPaired: (device: string) => void;
  host?: ComputerHost;
  engineWaitMs?: number;
  pollMs?: number;
  keys?: readonly string[];
}): ThisComputer {
  const mac = host.platform === "darwin";
  const windows = host.platform === "win32" ? host.windows : undefined;
  const side = (host.side ?? localSide)(place);
  const join = windows ? path.posix.join : path.join;
  const here = mac ? "this Mac" : "this computer";
  const Here = mac ? "This Mac" : "This computer";
  const current = join(place, "current");
  const configured = join(supervisorHome, "supervisor.json");
  const fetchedOf = (version: string) => side.downloads(version);
  let whole: ReleaseList | undefined;
  let download = 0;
  let now: ({ kind: "running" | "failed" | "done"; stage: Stage; fetched: number } & Partial<Need>) | undefined;
  let running: Promise<void> | undefined;
  let restartable = false;
  const addresses = () => (from ? [from] : release!.addresses);
  const pkgName = () => packageName(release!.version, host.platform, host.arch);

  const progress = () => {
    if (!now) return 0;
    if (now.kind === "done") return 1;
    const before = STAGES.slice(0, STAGES.indexOf(now.stage)).reduce((sum, s) => sum + WEIGHT[s], 0);
    return before + (now.stage === "fetch" && download ? WEIGHT.fetch * Math.min(1, now.fetched / download) : 0);
  };
  const imagesOf = (list: ReleaseList) => {
    const found = (["engine-root", "agent-root"] as const).map((n) => list.files.find((f) => f.name === `${n}-${list.version}-${host.arch}.img.zst`));
    if (found.some((f) => !f)) return undefined;
    return [{ listed: found[0]!, unpacked: join("machine", "engine-root.img") }, { listed: found[1]!, unpacked: join("agentvm", "agent-root.img") }];
  };
  const rootOf = (list: ReleaseList) => (windows ? list.files.find((f) => f.name === windows.root(list.version)) : undefined);
  const held = async (list: ReleaseList, { listed, unpacked }: { listed: ListedFile; unpacked: string }) => {
    const kind = listed.name.slice(0, listed.name.indexOf(`-${list.version}-`));
    for (const name of await side.folders(place)) {
      if (name.startsWith(".") || name === list.version) continue;
      const theirs = await side.release(join(place, name), keys);
      const same = theirs?.files.find((f) => f.name === `${kind}-${theirs.version}-${host.arch}.img.zst`);
      if (same?.sha256 === listed.sha256 && same.size === listed.size && (await side.exists(join(place, name, unpacked)))) return true;
    }
    return false;
  };
  const missing = async (list: ReleaseList) => {
    const left: { listed: ListedFile; unpacked: string }[] = [];
    for (const image of imagesOf(list) ?? []) {
      if (await side.exists(join(place, list.version, image.unpacked))) continue;
      if (existsSync(path.join(fetchedOf(list.version).here, image.listed.name)) || (await held(list, image))) continue;
      left.push(image);
    }
    return left;
  };
  const rootMissing = async (list: ReleaseList) => {
    const root = rootOf(list);
    if (!root || existsSync(path.join(fetchedOf(list.version).here, root.name)) || (await windows!.imported())) return [];
    return [root];
  };
  const placed = () => side.exists(join(place, release!.version, "manifest.json"));
  const packageBytes = async () => ((await placed()) || existsSync(path.join(fetchedOf(release!.version).here, pkgName())) ? 0 : whole?.files.find((f) => f.name === pkgName())?.size ?? PACKAGE_GUESS);
  const toFetch = async () => (await packageBytes()) + [...(await missing(release!)).map((i) => i.listed), ...(await rootMissing(release!))].reduce((sum, listed) => sum + listed.size, 0);
  const left = async () => (await toFetch()) - [pkgName(), ...(await missing(release!)).map(({ listed }) => listed.name), ...(await rootMissing(release!)).map((r) => r.name)]
    .map((name) => path.join(fetchedOf(release!.version).here, `${name}.part`))
    .reduce((sum, part) => sum + (existsSync(part) ? statSync(part).size : 0), 0);
  const currentVersion = () => side.readlink(current);
  const removable = async () => now?.kind !== "running" && (await side.exists(current));
  const known = async () => (restartable = (await side.exists(current)) && (await side.exists(configured)));

  const notSetUp = async () => (await side.exists(configured)) && !(await side.exists(current));

  async function notHere(): Promise<{ why: NotHere; need?: number } | undefined> {
    const door = await paired(home);
    if (door && !(door.ownHome && (await notSetUp()))) return { why: "paired" };
    if (host.platform === "win32") {
      const not = windows ? await windows.notHere() : { why: "elsewhere" as const };
      if (not) return not;
    }
    if (mac && host.arch !== "arm64") return { why: "processor" };
    if (mac && Number(host.release.split(".")[0]) < DARWIN_FLOOR) return { why: "macos" };
    if (!mac && !windows && host.platform !== "linux") return { why: "elsewhere" };
    if (host.platform === "linux") {
      const kvm = host.kvm();
      if (kvm === "none" || kvm === "root only") return { why: "kvm" };
      if (host.memory < MIN_MEMORY) return { why: "memory" };
      if (!host.glibc || older(host.glibc, GLIBC_FLOOR)) return { why: "glibc" };
    }
    if (!release || !imagesOf(release) || (windows && !rootOf(release))) return { why: "runtime" };
    if (host.platform === "linux" && !(await host.userManager())) return { why: "systemd" };
    if (await supervisorState(supervisorHome, 3_000).then((s) => s !== undefined)) return { why: "supervisor" };
    const unpacked = async () => {
      for (const image of imagesOf(release) ?? []) if (!(await side.exists(join(place, release.version, image.unpacked)))) return false;
      return true;
    };
    const unpacking = windows && !((await windows.imported()) && (await unpacked())) ? WINDOWS_UNPACKED : 0;
    const need = (await left()) + DISK_BESIDE + unpacking;
    if (host.free(fetchedOf(release.version).here) < need) return { why: "disk", need };
    return undefined;
  }

  async function state(): Promise<SetupState> {
    const on = mac ? {} : windows ? { linux: true as const, windows: true as const } : { linux: true as const };
    if (now) return { ...now, progress: progress(), download, removable: await removable(), ...on };
    const not = await notHere();
    return not ? { kind: "none", ...not, removable: await removable(), ...on } : { kind: "possible", download: await toFetch(), removable: false, ...on };
  }

  const env = (): NodeJS.ProcessEnv => {
    const { locale } = Intl.DateTimeFormat().resolvedOptions();
    const l = new Intl.Locale(locale);
    const lang = `${l.language}${l.region ? `_${l.region}` : ""}.UTF-8`;
    if (windows) return { LANG: lang };
    return {
      HOME: os.homedir(), PATH: mac ? "/usr/bin:/bin:/usr/sbin:/sbin" : LINUX_PATH, TMPDIR: process.env.TMPDIR ?? "/tmp",
      LANG: lang, ...(mac ? {} : linuxEnv()),
    };
  };

  async function fetchOne(address: string, version: string, listed: ListedFile, file: string, seen: (bytes: number) => void): Promise<void> {
    const part = `${file}.part`;
    let hash = createHash("sha256");
    let have = existsSync(part) ? statSync(part).size : 0;
    if (have > listed.size) (rmSync(part), (have = 0));
    if (have) for await (const chunk of createReadStream(part)) hash.update(chunk);
    seen(have);
    if (have === listed.size) {
      if (hash.digest("hex") !== listed.sha256) {
        rmSync(part, { force: true });
        throw new Failed(`${listed.name} does not match the list of release ${version}; nothing of it was kept`);
      }
      return void renameSync(part, file);
    }
    const url = `${address.replace(/\/+$/, "")}/${listed.name}`;
    let answer: Response;
    try {
      answer = await fetch(url, { headers: have ? { range: `bytes=${have}-` } : {} });
    } catch (error) {
      throw new Missing(`${url} could not be reached (${(error as Error & { cause?: Error }).cause?.message ?? (error as Error).message})`);
    }
    if (answer.status === 404) throw new Missing(`${url} answered 404`);
    if (have && answer.status === 200) {
      seen(-have);
      have = 0;
      hash = createHash("sha256");
    }
    if (answer.status !== (have ? 206 : 200) || !answer.body) {
      if (answer.status === 416) rmSync(part, { force: true });
      throw new Failed(`${url} answered ${answer.status}`);
    }
    const handle = await open(part, have ? "a" : "w", 0o600);
    try {
      for await (const chunk of answer.body as unknown as AsyncIterable<Uint8Array>) {
        have += chunk.length;
        if (have > listed.size) {
          rmSync(part, { force: true });
          throw new Failed(`${listed.name} is larger than the list says; nothing of it was kept`);
        }
        hash.update(chunk);
        await handle.write(chunk);
        seen(chunk.length);
      }
    } catch (error) {
      if (error instanceof Failed) throw error;
      throw new Missing(`${url} stopped after ${have} of ${listed.size} bytes (${(error as Error & { cause?: Error }).cause?.message ?? (error as Error).message})`);
    } finally {
      await handle.close();
    }
    if (have !== listed.size) throw new Failed(`${listed.name} stopped after ${have} of ${listed.size} bytes`);
    if (hash.digest("hex") !== listed.sha256) {
      rmSync(part, { force: true });
      throw new Failed(`${listed.name} does not match the list of release ${version}; nothing of it was kept`);
    }
    renameSync(part, file);
  }

  async function fetchFirst(version: string, listed: ListedFile, file: string, seen: (bytes: number) => void): Promise<void> {
    const froms = addresses();
    for (const [n, address] of froms.entries()) {
      let counted = 0;
      try {
        return await fetchOne(address, version, listed, file, (bytes) => void ((counted += bytes), seen(bytes)));
      } catch (error) {
        if (!(error instanceof Missing) || n === froms.length - 1) throw error;
        seen(-counted);
        log(`${error.message}; trying the next address.`);
      }
    }
  }

  async function wholeList(): Promise<ReleaseList> {
    if (whole) return whole;
    const why: string[] = [];
    for (const address of addresses()) {
      const get = async (file: string, max: number) => {
        const answer = await fetch(`${address.replace(/\/+$/, "")}/${file}`, { signal: AbortSignal.timeout(30_000) });
        if (!answer.ok) throw new Error(`${file} answered ${answer.status}`);
        return Buffer.from(await answer.arrayBuffer()).subarray(0, max + 1);
      };
      try {
        const list = readReleaseList(await get(RELEASE_LIST, MAX_LIST_BYTES), await get(signatureOf(RELEASE_LIST), MAX_SIGNATURE_BYTES), keys);
        if (list.version !== release!.version) throw new Error(`it is the list of release ${list.version}`);
        return (whole = list);
      } catch (error) {
        why.push(`${address}: ${(error as Error & { cause?: Error }).cause?.message ?? (error as Error).message}`);
      }
    }
    throw new Missing(`the list of release ${release!.version} could not be read (${why.join("; ")})`);
  }

  async function fetchAll(track: Track, at: (stage: Stage) => void, before: () => Promise<void> = async () => {}): Promise<{ here: string; there: string }> {
    const version = release!.version;
    const fetched = fetchedOf(version);
    at("copy");
    track.fetched = 0;
    let listed: ListedFile | undefined;
    if (!(await placed())) {
      listed = (await wholeList()).files.find((f) => f.name === pkgName());
      if (!listed) throw new Failed(`the list of release ${version} has no ${pkgName()}`);
    }
    download = await toFetch();
    await before();

    at("fetch");
    mkdirSync(fetched.here, { recursive: true, mode: 0o700 });
    const seen = (bytes: number) => void (track.fetched += bytes);
    for (const root of await rootMissing(release!)) await fetchFirst(version, root, path.join(fetched.here, root.name), seen);
    if (listed && !existsSync(path.join(fetched.here, listed.name))) await fetchFirst(version, listed, path.join(fetched.here, listed.name), seen);
    for (const { listed: image } of await missing(release!)) await fetchFirst(version, image, path.join(fetched.here, image.name), seen);
    return fetched;
  }

  async function unpackPackage(fetched: { here: string; there: string }): Promise<void> {
    if (await placed()) return;
    const version = release!.version;
    const unpacking = join(place, `.${version}.unpacking`);
    await side.remove(unpacking);
    await side.run("mkdir", ["-p", "-m", "700", unpacking], env(), log);
    await side.run("tar", ["-xJf", join(fetched.there, pkgName()), "-C", unpacking], env(), log);
    if ((await side.release(join(unpacking, "yourcanvas-server"), keys))?.version !== version) {
      await side.remove(unpacking);
      throw new Failed(`${pkgName()} holds no package of release ${version} signed by the release key`);
    }
    await side.move(join(unpacking, "yourcanvas-server"), join(place, version));
    await side.remove(unpacking);
    rmSync(path.join(fetched.here, pkgName()), { force: true });
  }

  const stageAt = (what: string, track: Track) => (stage: Stage) => {
    track.stage = stage;
    log(`${what}: ${stage}.`);
  };

  async function kvmForJob(): Promise<void> {
    if (host.platform !== "linux" || (await host.jobOpensKvm())) return;
    const kvm = host.kvm();
    const group = typeof kvm === "object" ? kvm.group : "kvm";
    const user = os.userInfo().username;
    const commands = [`gpasswd -a ${quote(user)} ${quote(group)}`, `setfacl -m u:${quote(user)}:rw /dev/kvm`];
    log(`The job cannot open /dev/kvm yet: the system asks the person to run as root: ${commands.join(" && ")}`);
    const code = await host.asRoot(`${commands[0]} && { command -v setfacl > /dev/null 2>&1 && ${commands[1]} || true; }`);
    if (code !== 0) throw new Stopped(`the commands as root did not run (${code === 127 ? "no pkexec, or it was refused" : `code ${code}`})`, { need: "root", commands: commands.map((c) => `sudo ${c}`) });
    if (!(await host.jobOpensKvm())) throw new Stopped("the job still cannot open /dev/kvm: it takes the group at the next start of the computer", { need: "restart" });
  }

  async function ports(): Promise<{ door: number; engine: number; args: string[] }> {
    if (await side.exists(configured)) {
      const said = JSON.parse(await side.run("cat", [configured], env(), () => {})) as { frontDoor?: { port?: unknown } };
      return { door: typeof said.frontDoor?.port === "number" ? said.frontDoor.port : FRONT_DOOR_PORT, engine: ENGINE_PORT, args: [] };
    }
    const door = (await host.portFree(FRONT_DOOR_PORT)) ? undefined : await freePort();
    let engine = (await host.portFree(ENGINE_PORT)) ? undefined : await freePort();
    while (engine !== undefined && engine === door) engine = await freePort();
    const args = [...(door ? ["--port", String(door)] : []), ...(engine ? ["--engine-port", String(engine)] : [])];
    if (args.length) log(`Setting up ${here}: a port Your Canvas uses is taken here, so it takes another (${args.join(" ")}).`);
    return { door: door ?? FRONT_DOOR_PORT, engine: engine ?? ENGINE_PORT, args };
  }

  async function setUp(): Promise<void> {
    const at = stageAt(`Setting up ${here}`, now!);
    const version = release!.version;
    const yourcanvas = join(place, version, "yourcanvas");
    let chosen: Awaited<ReturnType<typeof ports>> | undefined;
    const fetched = await fetchAll(now!, at, async () => {
      if (!windows) return;
      chosen = await ports();
      await windows.around({ port: chosen.door, log });
    });

    at("unpack");
    if (windows) {
      const root = rootOf(release!);
      await windows.ownLinux(root && path.join(fetched.here, root.name), log);
      if (root) rmSync(path.join(fetched.here, root.name), { force: true });
    }
    await unpackPackage(fetched);
    await side.run(yourcanvas, ["prepare", "--home", supervisorHome, "--from", fetched.there], env(), log);
    rmSync(path.dirname(fetched.here), { recursive: true, force: true });
    await side.point(place, version);

    at("start");
    await kvmForJob();
    chosen ??= await ports();
    await side.run(yourcanvas, ["install", "--home", supervisorHome, ...chosen.args], env(), log);
    const began = Date.now();
    for (;;) {
      const s = await supervisorState(supervisorHome, 5_000) as { lock?: string; connectionEngine?: Engine; assistantEngine?: Engine } | undefined;
      if (s?.connectionEngine?.state === "running" && s.assistantEngine?.state === "running") break;
      if (s?.lock === "locked" && (await paired(home).catch(() => undefined))) break;
      for (const [what, e] of [["the connection engine", s?.connectionEngine], ["the assistant engine", s?.assistantEngine]] as const) {
        if (e && e.restarts >= 3) throw new Failed(`${what} does not start: ${e.lastExit ?? "it did not say why"}`);
      }
      if (Date.now() - began > engineWaitMs) throw new Failed(`both engines did not run within ${Math.round(engineWaitMs / 60_000)} minutes`);
      await sleep(pollMs);
    }
    restartable = true;

    at("pair");
    const pairing = await pairAtStart({ home, supervisorHome, name, log });
    const door = await paired(home);
    if (pairing === "none" || !door) throw new Failed(`the supervisor on ${here} did not pair this device`);
    onPaired(door.device.id);
    now = { kind: "done", stage: "pair", fetched: download };
    log(`Set up ${here}: Your Canvas runs here, and this device is paired with it.`);
  }

  let takingOver = false;
  async function pendingUpdate(): Promise<string | undefined> {
    if (takingOver && release) return release.version;
    const set = await currentVersion();
    if (!release || !set || compareVersions(release.version, set) <= 0) return undefined;
    return release.version;
  }

  async function takeOver(track: Track): Promise<void> {
    const version = release!.version;
    const at = stageAt(`Updating ${here} to release ${version}`, track);
    await windows?.ownLinux(undefined, log);
    const fetched = await fetchAll(track, at);
    at("unpack");
    await unpackPackage(fetched);
    await side.run(join(place, version, "yourcanvas"), ["switch", "--home", supervisorHome, "--from", fetched.there], env(), log);
    try {
      rmSync(path.dirname(fetched.here), { recursive: true, force: true });
    } catch (error) {
      log(`The downloads of release ${version} stay in ${path.dirname(fetched.here)}: ${(error as Error).message}`);
    }
    log(`Updated ${here}: release ${version} runs.`);
  }

  async function homeRun(): Promise<{ version: string; failed?: string; download?: number; fetched?: number } | undefined> {
    const s = await supervisorState(supervisorHome, 5_000) as { supervisor?: { update?: { version: string; failed?: string; download?: number; fetched?: number } } } | undefined;
    return s?.supervisor?.update;
  }

  async function homeUpdating(): Promise<boolean> {
    const run = await homeRun();
    return run !== undefined && !run.failed;
  }

  async function following(work: Promise<void>, version: string, track: Track & { download: number }): Promise<void> {
    let done = false;
    let failed: { error: unknown } | undefined;
    const stop = new AbortController();
    const ended = work.then(
      () => {},
      (error) => { failed = { error }; },
    ).finally(() => {
      done = true;
      stop.abort();
    });
    const every = Math.min(pollMs, 500);
    while (!done) {
      const run = await homeRun();
      if (run?.version === version && !run.failed && run.download) Object.assign(track, { download: run.download, fetched: Math.min(run.fetched ?? 0, run.download) });
      if (!done) await sleep(every, undefined, { signal: stop.signal }).catch(() => {});
    }
    await ended;
    if (failed) throw failed.error;
    track.fetched = track.download;
  }

  let restarting: Promise<void> | undefined;
  async function restart(): Promise<void> {
    const yourcanvas = join(current, "yourcanvas");
    log(`Restarting Your Canvas on ${here}, as the person asked.`);
    await side.run(yourcanvas, ["stop", "--home", supervisorHome], env(), log).catch((error: Error) => log(`Stopping Your Canvas on ${here}: ${error.message}; starting it anyway.`));
    await side.run(yourcanvas, ["start", "--home", supervisorHome], env(), log);
    log(`Your Canvas on ${here} was started again.`);
  }

  const failedAt = (what: string) => (error: unknown) => {
    now = { kind: "failed", stage: now!.stage, fetched: now!.fetched, ...(error instanceof Stopped ? error.need : {}) };
    log(`${what} stopped at ${now.stage}: ${error instanceof Error ? error.message : String(error)}`);
  };

  void known();
  return {
    state,
    pendingUpdate,
    notSetUp,
    async aroundAgain() {
      if (!windows || running) return;
      const door = await paired(home).catch(() => undefined);
      if (!door?.ownHome || !(await windows.imported()) || !(await side.exists(current)) || (await windows.startsItself(log))) return;
      log(`Your Canvas on ${here} was kept when the app was removed, without the task that starts it: the app sets it up again.`);
      await windows.around({ port: (await ports()).door, log }).catch((error: Error) => log(`The task and the firewall rule of Your Canvas on ${here} stay missing: ${error.message}`));
    },
    canRestart: () => restartable,
    async homeGone() {
      const gone = windows ? await windows.gone() : !(await side.exists(configured)) && !(await supervisorAnswers(supervisorHome));
      if (gone && now?.kind === "done") {
        now = undefined;
        restartable = false;
      }
      return gone;
    },
    async restart() {
      if (restarting) return restarting;
      if (running || now?.kind === "running" || takingOver) throw new Error(`Your Canvas is being set up or updated on ${here}: wait until that is done.`);
      restarting = (async () => {
        if (!(await known())) throw new Error(`The app did not set Your Canvas up on ${here}, so it does not restart it.`);
        await restart().catch((error: unknown) => {
          log(`Restarting Your Canvas on ${here} stopped: ${error instanceof Error ? error.message : String(error)}`);
          throw error;
        });
      })();
      running = restarting.then(() => {}, () => {}).finally(() => void ((restarting = undefined), (running = undefined)));
      return restarting;
    },
    async update() {
      if (running || now?.kind === "running") return state();
      if (!(await pendingUpdate())) throw new Error(`${Here} runs the app's release already.`);
      now = { kind: "running", stage: "copy", fetched: 0 };
      download = await toFetch();
      takingOver = true;
      running = takeOver(now).then(() => void (now = { kind: "done", stage: "pair", fetched: download })).catch(failedAt(`Updating ${here}`))
        .finally(() => void ((takingOver = false), (running = undefined)));
      return state();
    },
    async homeFirst(next, track, ready) {
      const set = await currentVersion();
      if (!set || compareVersions(next, set) <= 0) return false;
      if (running || now?.kind === "running") throw new Error(`Your Canvas is being set up or updated on ${here} already.`);
      const going = (async () => {
        const at = stageAt(`Updating ${here} to release ${next}`, track);
        await windows?.ownLinux(undefined, log);
        at("fetch");
        await following((async () => {
          while (await homeUpdating()) await sleep(pollMs);
          if ((await currentVersion()) !== next) await side.run(join(current, "yourcanvas"), ["update", "--fetch-only", "--version", next, "--home", supervisorHome], env(), log);
        })(), next, track);
        await ready();
        at("unpack");
        if ((await currentVersion()) !== next) await side.run(join(place, next, "yourcanvas"), ["switch", "--home", supervisorHome], env(), log);
        log(`Updated ${here}: release ${next} runs.`);
      })();
      running = going.then(() => {}, () => {}).finally(() => void (running = undefined));
      await going;
      return true;
    },
    async start() {
      if (now?.kind === "running" || now?.kind === "done") return state();
      if (!now) {
        const not = await notHere();
        if (not) throw new Error(`${Here} is not set up by the app (${not.why}).`);
      }
      if (running) throw new Error(`Your Canvas is being restarted, updated or removed on ${here}: wait until that is done.`);
      if (now?.need === "otherLinux") windows?.consent();
      now = { kind: "running", stage: now?.stage ?? "copy", fetched: now?.fetched ?? 0 };
      download = await toFetch();
      running = setUp().catch(failedAt(`Setting up ${here}`)).finally(() => void (running = undefined));
      return state();
    },
    async remove({ data }) {
      if (running || now?.kind === "running") throw new Error(`Your Canvas is being set up on ${here}: wait until that is done.`);
      if (!(await side.exists(current))) throw new Error(`The app did not set Your Canvas up on ${here}, so it does not remove it.`);
      const removing = (async () => {
        await side.run(join(current, "yourcanvas"), ["uninstall", "--home", supervisorHome], env(), log);
        await side.remove(place);
        if (data) await side.remove(supervisorHome);
        await windows?.removed({ data, log });
        if (data) for (const file of [homePaths(home).device, homePaths(home).frontDoor, homePaths(home).remembered]) rmSync(file, { force: true });
        now = undefined;
        restartable = false;
        log(`Removed Your Canvas from ${here}${data ? ", with its home" : `; its home stays: ${supervisorHome}`}.`);
      })();
      running = removing.then(() => {}, () => {}).finally(() => void (running = undefined));
      await removing;
    },
  };
}

type Engine = { state: string; restarts: number; lastExit: string | null };
