import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { homePaths } from "../src/program/home.ts";
import { paired } from "../src/program/paired.ts";
import type { Stage } from "../src/lib/setup-stages.ts";
import { DISK_BESIDE, WINDOWS_UNPACKED, localSide, readRelease, thisComputer, type ComputerHost, type SetupState, type WindowsSteps } from "../src/program/this-computer.ts";
import { testDir, until } from "./support/dir.ts";
import { standInFrontDoor } from "./stand-ins/front-door.ts";
import { KEYS, standInImages, standInImageSource, standInJob, standInRelease, standInRuntime, VERSION, type StandInImage } from "./stand-ins/mac-runtime.ts";
import { standInSupervisorSocket } from "./stand-ins/supervisor-socket.ts";

const GB = 1_000_000_000;
const HOST: ComputerHost = {
  platform: "darwin", arch: "arm64", release: "25.6.0", free: () => 100 * GB, portFree: async () => true,
  memory: 8 * GB, glibc: "2.39", kvm: () => ({ group: "kvm" }), userManager: async () => true, jobOpensKvm: async () => true, asRoot: async () => 0,
};
const LINUX: Partial<ComputerHost> = { platform: "linux", release: "6.8.0" };

async function computer(t: TestContext, o: { host?: Partial<ComputerHost>; files?: (dir: string) => StandInImage[]; runtime?: (dir: string) => string; cut?: { name: string; after: number }; release?: boolean; supervisor?: () => Record<string, unknown> } = {}) {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir);
  t.after(() => door.close());
  const os = o.host?.platform === "linux" ? "linux" : "mac";
  const source = await standInImageSource(o.files ? o.files(dir) : standInRelease(dir, { os }), { cut: o.cut });
  t.after(() => source.close());
  const supervisorHome = path.join(dir, "supervisor");
  const job = standInJob(supervisorHome, () => door.pairingLink(), o.supervisor);
  t.after(() => job.close());
  const lines: string[] = [];
  const told: string[] = [];
  const home = path.join(dir, "home");
  const place = path.join(dir, "place");
  const release = o.release === false ? undefined : readRelease((o.runtime ?? standInRuntime)(path.join(dir, "app-release")), KEYS);
  const make = (more: Partial<Parameters<typeof thisComputer>[0]> = {}) => thisComputer({
    home, supervisorHome, release, place, from: source.address, name: "Anna's Mac", log: (l) => void lines.push(l),
    onPaired: (d) => void told.push(d), host: { ...HOST, ...o.host }, pollMs: 20, engineWaitMs: 10_000, keys: KEYS, ...more,
  });
  const setup = make();
  const commands = () => (existsSync(path.join(dir, "commands.log")) ? readFileSync(path.join(dir, "commands.log"), "utf8").trim().split("\n") : []);
  const settled = async (s0 = setup) => {
    let s: SetupState = await s0.state();
    await until(async () => ((s = await s0.state()), s.kind === "done" || s.kind === "failed"), 20_000);
    return s;
  };
  return { dir, door, source, supervisorHome, home, place, setup, make, lines, told, commands, settled };
}

const packageOf = (c: { source: { asked: { name: string }[] } }) => c.source.asked.map((a) => a.name);

test("a Mac that can run it is set up in order: its release's list read, the home's package and the images fetched, the package unpacked, then a current link, the job, both engines, then paired", async (t) => {
  const c = await computer(t);
  const images = standInImages().reduce((sum, i) => sum + i.bytes.length, 0);
  const possible = await c.setup.state();
  assert.equal(possible.kind, "possible");
  assert.equal(possible.kind === "possible" && possible.download > images, true, "the package counted too, by a guess before the list is read");
  await c.setup.start();
  const done = await c.settled();
  assert.equal(done.kind, "done", c.lines.join("\n"));
  const tar = statSync(path.join(c.dir, `yourcanvas-server-${VERSION}-mac-arm64.tar.xz`)).size;
  assert.deepEqual(done, { kind: "done", stage: "pair", progress: 1, fetched: tar + images, download: tar + images, removable: true });
  assert.deepEqual(packageOf(c).slice(0, 3), ["yourcanvas-manifest.json", "yourcanvas-manifest.json.sig", `yourcanvas-server-${VERSION}-mac-arm64.tar.xz`]);
  const dir = path.join(c.place, VERSION);
  assert.ok(existsSync(path.join(dir, "manifest.json")) && existsSync(path.join(dir, "yourcanvas")), "the package in its folder");
  assert.deepEqual(readdirSync(c.place).sort(), [VERSION, "current"], "no download or unpacking left over");
  assert.ok(lstatSync(path.join(c.place, "current")).isSymbolicLink());
  assert.equal(readlinkSync(path.join(c.place, "current")), VERSION);
  assert.equal(statSync(path.join(dir, "machine", "engine-root.img")).size, 300_000);
  assert.deepEqual(c.commands(), [`prepare --home ${c.supervisorHome} --from ${path.join(c.place, ".downloads", VERSION)}`, `install --home ${c.supervisorHome}`]);
  const kept = (await paired(c.home))!;
  assert.deepEqual(c.told, [kept.device.id], "the supervisor hears which device runs here");
  assert.equal((await c.setup.start()).kind, "done");
  assert.doesNotMatch(c.lines.join("\n"), /#code=|PAIRS-WITHA/, "never the link or its code");
});

test("a package that does not match its release's list, or a list another key signed, is refused: nothing is placed", async (t) => {
  for (const [files, said, stage] of [
    [(dir: string) => standInRelease(dir, { damage: true }), /yourcanvas-server-0\.0\.99-mac-arm64\.tar\.xz does not match the list of release 0\.0\.99; nothing of it was kept/, "fetch"],
    [(dir: string) => standInRelease(dir).map((f) => (f.name.endsWith(".sig") ? { ...f, bytes: Buffer.from("AAAA\n") } : f)), /the list of release 0\.0\.99 could not be read/, "copy"],
    [(dir: string) => standInRelease(dir, { version: "0.0.98" }).map((f) => (f.name.includes("0.0.98") ? { ...f, name: f.name.replace("0.0.98", VERSION) } : f)), /it is the list of release 0\.0\.98/, "copy"],
  ] as const) {
    const c = await computer(t, { files });
    await c.setup.start();
    const failed = await c.settled();
    assert.equal(failed.kind === "failed" && failed.stage, stage, c.lines.join("\n"));
    assert.match(c.lines.join("\n"), said);
    assert.equal(existsSync(path.join(c.place, VERSION)), false);
    assert.deepEqual(c.commands(), []);
  }
});

test("an interrupted download goes on where it stopped at Try again: only the rest is asked for, and checked whole", async (t) => {
  const [engine] = standInImages();
  const c = await computer(t, { cut: { name: engine!.name, after: 120_000 } });
  await c.setup.start();
  const failed = await c.settled();
  assert.equal(failed.kind === "failed" && failed.stage, "fetch");
  assert.equal(statSync(path.join(c.place, ".downloads", VERSION, `${engine!.name}.part`)).size, 120_000, "what came is kept");
  await c.setup.start();
  assert.equal((await c.settled()).kind, "done", c.lines.join("\n"));
  assert.deepEqual(c.source.asked.filter((a) => a.name === engine!.name), [{ name: engine!.name, range: undefined }, { name: engine!.name, range: "bytes=120000-" }]);
  assert.equal(c.source.asked.filter((a) => a.name.endsWith(".tar.xz")).length, 1, "the package is fetched already");
});

test("after an interruption the disk check counts only what is still to download", async (t) => {
  const [engine] = standInImages();
  let free = 100 * GB;
  const c = await computer(t, { cut: { name: engine!.name, after: 120_000 }, host: { free: () => free } });
  await c.setup.start();
  assert.equal((await c.settled()).kind, "failed");
  const later = c.make({ host: { ...HOST, free: () => free } });
  free = 500_000 - 120_000 + DISK_BESIDE;
  assert.equal((await later.state()).kind, "possible");
  free -= 1;
  assert.deepEqual(await later.state(), { kind: "none", why: "disk", need: free + 1, removable: false });
});

test("an image that does not match the list is refused, and nothing of it is kept", async (t) => {
  const c = await computer(t, { files: (dir) => standInRelease(dir).map((f) => (f.name.startsWith("engine-root") ? { ...f, bytes: Buffer.alloc(f.bytes.length, "x") } : f)) });
  await c.setup.start();
  const failed = await c.settled();
  assert.equal(failed.kind === "failed" && failed.stage, "fetch");
  assert.match(c.lines.join("\n"), /does not match the list of release 0\.0\.99; nothing of it was kept/);
  assert.equal(existsSync(path.join(c.place, VERSION, "machine", "engine-root.img")), false);
  assert.deepEqual(c.commands(), [], "no prepare, no job");
});

test("a computer that cannot run it, or where a supervisor answers already or this device is paired, is left alone, by the computer's own reason first", async (t) => {
  const cases: [Parameters<typeof computer>[1], string][] = [
    [{ host: { platform: "win32", arch: "x64" } }, "elsewhere"],
    [{ host: { arch: "x64" } }, "processor"],
    [{ host: { release: "24.6.0" }, release: false }, "macos"],
    [{ host: { free: () => 3 * GB } }, "disk"],
    [{ release: false }, "runtime"],
    [{ host: { ...LINUX, kvm: () => "none" } }, "kvm"],
    [{ host: { ...LINUX, kvm: () => "root only", memory: GB } }, "kvm"],
    [{ host: { ...LINUX, memory: 2 * GB } }, "memory"],
    [{ host: { ...LINUX, glibc: "2.31" } }, "glibc"],
    [{ host: { ...LINUX, glibc: undefined } }, "glibc"],
    [{ host: { ...LINUX, userManager: async () => false } }, "systemd"],
  ];
  for (const [o, why] of cases) {
    const c = await computer(t, o);
    const { need, linux, ...said } = await c.setup.state() as { need?: number; linux?: true };
    assert.deepEqual(said, { kind: "none", why, removable: false }, why);
    assert.equal(linux, (o?.host?.platform !== undefined && o.host.platform !== "darwin") || undefined, "a computer that is not a Mac says so, for the words");
    assert.equal(need === undefined, why !== "disk", why);
    await assert.rejects(c.setup.start(), new RegExp(`(This Mac|This computer) is not set up by the app \\(${why}\\)`));
    assert.deepEqual(c.commands(), []);
  }
  const c = await computer(t);
  const s = await standInSupervisorSocket(c.supervisorHome, () => ({ ok: true, answer: c.door.pairingLink() }), undefined, () => ({ ok: true, answer: { lock: "off" } }));
  t.after(() => s.close());
  assert.deepEqual(await c.setup.state(), { kind: "none", why: "supervisor", removable: false });
  await s.close();
  assert.equal((await c.setup.start()).kind, "running");
  assert.equal((await c.settled()).kind, "done");
  assert.equal((await c.setup.state()).removable, true);
});

test("Linux: the home's package for Linux, its commands with the session's own bus; a job that cannot open /dev/kvm gets it from one system prompt", async (t) => {
  let opens = false;
  const asked: string[] = [];
  const c = await computer(t, { host: { ...LINUX, jobOpensKvm: async () => opens, asRoot: async (script) => (asked.push(script), (opens = true), 0) } });
  const was = { runtime: process.env.XDG_RUNTIME_DIR, bus: process.env.DBUS_SESSION_BUS_ADDRESS };
  process.env.XDG_RUNTIME_DIR = "/run/user/1000";
  process.env.DBUS_SESSION_BUS_ADDRESS = "disabled:";
  t.after(() => {
    if (was.runtime === undefined) delete process.env.XDG_RUNTIME_DIR;
    else process.env.XDG_RUNTIME_DIR = was.runtime;
    if (was.bus === undefined) delete process.env.DBUS_SESSION_BUS_ADDRESS;
    else process.env.DBUS_SESSION_BUS_ADDRESS = was.bus;
  });
  await c.setup.start();
  assert.equal((await c.settled()).kind, "done", c.lines.join("\n"));
  assert.ok(packageOf(c).includes(`yourcanvas-server-${VERSION}-linux-arm64.tar.xz`));
  assert.equal(asked.length, 1);
  assert.match(asked[0]!, /^gpasswd -a '[^']+' 'kvm' && \{ command -v setfacl > \/dev\/null 2>&1 && setfacl -m u:'[^']+':rw \/dev\/kvm \|\| true; \}$/);
  const env = readFileSync(path.join(c.dir, "env.log"), "utf8");
  assert.match(env, /^install \/run\/user\/1000 \/usr\/local\/sbin:/m, "systemctl --user needs the session's runtime folder");
  assert.match(env, /^install .* -$/m, "Electron's \"disabled:\" bus is not passed on: systemd takes the bus in the runtime folder");
});

test("Linux: no system prompt, or the job still without /dev/kvm: setting up stops and says what only the person can do; it goes on from there", async (t) => {
  let opens = false;
  let answer = 126;
  const c = await computer(t, { host: { ...LINUX, jobOpensKvm: async () => opens, asRoot: async () => answer } });
  await c.setup.start();
  const root = await c.settled();
  assert.equal(root.kind === "failed" && root.stage, "start");
  assert.equal(root.kind === "failed" && root.need, "root");
  assert.match((root as { commands?: string[] }).commands?.join("\n") ?? "", /^sudo gpasswd -a '.+' 'kvm'\nsudo setfacl -m u:'.+':rw \/dev\/kvm$/);
  answer = 0;
  await c.setup.start();
  const restart = await c.settled();
  assert.equal(restart.kind === "failed" && restart.need, "restart");
  opens = true;
  await c.setup.start();
  assert.equal((await c.settled()).kind, "done", c.lines.join("\n"));
  assert.equal(c.source.asked.filter((a) => a.name.endsWith(".tar.xz")).length, 1, "fetched once");
});

function windowsComputer(t: TestContext, did: string[], more: { free?: number } = {}) {
  const x64 = standInImages().map((i) => ({ ...i, name: i.name.replace("arm64", "x64") }));
  const root = { name: `yourcanvas-home-root-${VERSION}-x64.tar.gz`, bytes: Buffer.alloc(90_000, "r") };
  let imported = false;
  const windows: WindowsSteps = {
    notHere: async () => undefined,
    root: (version) => `yourcanvas-home-root-${version}-x64.tar.gz`,
    imported: async () => imported,
    gone: async () => !imported,
    around: async ({ port }) => void did.push(`around ${port}`),
    ownLinux: async (image) => void (did.push(`own Linux from ${image && path.basename(image)} (${image && statSync(image).size} bytes)`), (imported = true)),
    removed: async ({ data }) => void did.push(`removed ${data}`),
    consent: () => void did.push("consent"),
    startsItself: async () => true,
  };
  const host: Partial<ComputerHost> = {
    platform: "win32", arch: "x64", windows, ...(more.free === undefined ? {} : { free: () => more.free! }),
    side: (place) => ({ ...localSide(place), downloads: (v) => ({ here: path.join(place, "..", "win", v), there: path.join(place, "..", "win", v) }) }),
  };
  return { root, windows, host, c: computer(t, { host, files: (dir) => standInRelease(dir, { os: "linux", arch: "x64", images: [...x64, root] }), runtime: (dir) => standInRuntime(dir, [...x64, root]) }) };
}

test("Windows: the PC around the home made ready after the list is read, the root image fetched with the rest, the home's Linux from it, then the Linux home as on Linux", async (t) => {
  const did: string[] = [];
  const w = windowsComputer(t, did);
  const { root, windows } = w;
  const c = await w.c;
  const possible = await c.setup.state();
  assert.deepEqual([possible.kind, possible.linux, possible.windows], ["possible", true, true]);
  await c.setup.start();
  assert.equal((await c.settled()).kind, "done", c.lines.join("\n"));
  assert.deepEqual(did, ["around 7443", `own Linux from ${root.name} (90000 bytes)`]);
  assert.ok(packageOf(c).indexOf(root.name) < packageOf(c).indexOf(`yourcanvas-server-${VERSION}-linux-x64.tar.xz`), "the root image first");
  assert.deepEqual(c.commands(), [`prepare --home ${c.supervisorHome} --from ${path.join(c.place, "..", "win", VERSION)}`, `install --home ${c.supervisorHome}`]);
  assert.equal(existsSync(path.join(c.place, "..", "win")), false, "the downloads go");
  assert.equal(await c.setup.homeGone(), false);
  const later = c.make({ release: undefined, host: { ...HOST, platform: "win32", arch: "x64", windows, side: localSide } });
  await later.remove({ data: false });
  assert.equal(did.at(-1), "removed false");
});

test("a home kept with encrypted data starts locked when set up again: setting up ends, and the device it keeps paired unlocks it", async (t) => {
  let lock = "off";
  const c = await computer(t, { supervisor: () => ({ lock }) });
  await c.setup.start();
  assert.equal((await c.settled()).kind, "done");
  await c.make({ release: undefined }).remove({ data: false });
  lock = "locked";
  const again = c.make();
  await until(async () => (await again.state()).kind === "possible", 2_000);
  await again.start();
  assert.equal((await c.settled(again)).kind, "done", c.lines.join("\n"));
});

test("Windows: a home kept over a reinstall of the app (its task and firewall rule gone with the uninstaller) gets them again at the app's start, once", async (t) => {
  const did: string[] = [];
  const w = windowsComputer(t, did);
  const c = await w.c;
  await c.setup.start();
  assert.equal((await c.settled()).kind, "done", c.lines.join("\n"));
  let starts = true;
  const windows: WindowsSteps = { ...w.windows, startsItself: async () => starts, around: async (o) => (await w.windows.around(o), void (starts = true)) };
  const reinstalled = () => c.make({ release: undefined, host: { ...HOST, ...w.host, windows } });
  did.length = 0;
  await reinstalled().aroundAgain();
  assert.deepEqual(did, [], "its task is there: nothing to do");
  starts = false;
  await reinstalled().aroundAgain();
  assert.deepEqual(did, ["around 7443"], "the task and the firewall rule again, at the home's own port");
  assert.match(c.lines.join("\n"), /was kept when the app was removed, without the task that starts it/);
  await reinstalled().aroundAgain();
  assert.deepEqual(did, ["around 7443"], "once");
});

test("Windows: the disk counts the home's Linux and the images unpacked on the same drive; a home kept from before keeps its own port for the firewall rule", async (t) => {
  const short = await windowsComputer(t, [], { free: DISK_BESIDE + WINDOWS_UNPACKED }).c;
  const s = await short.setup.state();
  assert.equal(s.kind === "none" && s.why, "disk");
  assert.ok(s.kind === "none" && s.need! > DISK_BESIDE + WINDOWS_UNPACKED);
  const did: string[] = [];
  const kept = await windowsComputer(t, did).c;
  mkdirSync(kept.supervisorHome, { recursive: true });
  writeFileSync(path.join(kept.supervisorHome, "supervisor.json"), JSON.stringify({ frontDoor: { port: 7543 } }));
  await kept.setup.start();
  assert.equal((await kept.settled()).kind, "done", kept.lines.join("\n"));
  assert.equal(did[0], "around 7543");
});

test("a home this run set up that is gone with its data (removed by hand) can be set up again in the same run", async (t) => {
  const c = await computer(t);
  await c.setup.start();
  assert.equal((await c.settled()).kind, "done");
  assert.equal(await c.setup.homeGone(), false);
  rmSync(c.supervisorHome, { recursive: true, force: true });
  rmSync(homePaths(c.home).frontDoor);
  await until(async () => await c.setup.homeGone(), 2_000);
  assert.notEqual((await c.setup.state()).kind, "done");
  assert.equal(c.setup.canRestart(), false);
});

test("taken ports: the first configuration gets free ones instead of 7443 and 7110", async (t) => {
  const c = await computer(t, { host: { portFree: async () => false } });
  await c.setup.start();
  assert.equal((await c.settled()).kind, "done", c.lines.join("\n"));
  const [, door, engine] = /--port (\d+) --engine-port (\d+)$/.exec(c.commands()[1]!) ?? [];
  assert.ok(door && engine && door !== engine && Number(door) >= 1024);
});

test("removing it stops and removes the job, the releases and the images; the home and this device's pairing with it stay unless asked", async (t) => {
  for (const data of [false, true]) {
    const c = await computer(t);
    await c.setup.start();
    assert.equal((await c.settled()).kind, "done");
    const device = (await paired(c.home))!.device.id;
    const later = c.make({ release: undefined });
    assert.deepEqual(await later.state(), { kind: "none", why: "paired", removable: true });
    assert.deepEqual([await later.homeGone(), await later.notSetUp()], [false, false]);
    await later.remove({ data });
    await until(async () => (await later.homeGone()) === data, 2_000).catch(() => {});
    assert.equal(await later.homeGone(), data, "gone only with its data");
    assert.equal(c.commands().at(-1), `uninstall --home ${c.supervisorHome}`);
    assert.equal(existsSync(c.place), false);
    assert.equal(existsSync(c.supervisorHome), !data);
    assert.equal((await paired(c.home))?.device.id, data ? undefined : device, "the key stays with the home that keeps it paired");
    assert.equal(existsSync(homePaths(c.home).frontDoor), !data);
    assert.equal(await later.notSetUp(), !data, "its data kept, without its release");
    await assert.rejects(later.remove({ data }), /The app did not set Your Canvas up on this Mac/);
  }
});

test("a home kept when it was removed is set up again over its data: its pairing with this device does not stop it, and no new pairing is asked", async (t) => {
  const c = await computer(t);
  await c.setup.start();
  assert.equal((await c.settled()).kind, "done");
  const device = (await paired(c.home))!.device.id;
  await c.make({ release: undefined }).remove({ data: false });
  const again = c.make();
  await until(async () => (await again.state()).kind === "possible", 2_000);
  await again.start();
  assert.equal((await c.settled(again)).kind, "done", c.lines.join("\n"));
  assert.equal((await paired(c.home))!.device.id, device, "the same device: the home keeps it paired");
  assert.deepEqual([await again.notSetUp(), (await again.state()).kind], [false, "done"]);
});

test("a home older than the app: at its start the app fetches its own release's package and images, then that release's switch", async (t) => {
  const c = await computer(t);
  await c.setup.start();
  assert.equal((await c.settled()).kind, "done");
  assert.equal(await c.setup.pendingUpdate(), undefined, "its own release runs");
  const next = await standInImageSource(standInRelease(c.dir, { version: "0.0.100", images: standInImages().map((i) => ({ ...i, bytes: Buffer.alloc(i.bytes.length, "n") })) }));
  t.after(() => next.close());
  const lines: string[] = [];
  const again = c.make({ release: readRelease(standInRuntime(path.join(c.dir, "app-next"), standInImages(), "0.0.100"), KEYS), from: next.address, log: (l) => void lines.push(l) });
  assert.equal(await again.pendingUpdate(), "0.0.100");
  assert.equal((await again.update()).kind, "running");
  await until(async () => (await again.state()).kind === "done", 20_000);
  assert.equal(readlinkSync(path.join(c.place, "current")), "0.0.100");
  assert.equal(c.commands().at(-1), `switch --home ${c.supervisorHome} --from ${path.join(c.place, ".downloads", "0.0.100")}`);
  assert.equal(await again.pendingUpdate(), undefined);
  assert.match(lines.join("\n"), /Updated this Mac: release 0\.0\.100 runs\./);
  const older = c.make({ release: readRelease(standInRuntime(path.join(c.dir, "app-old"), standInImages(), "0.0.98"), KEYS) });
  assert.equal(await older.pendingUpdate(), undefined, "a home newer than the app is left as it is");
});

test("the app's own update lets its home go first by the home's commands: it fetches the release, following what came as the home says, waits until the person finishes, then switches", async (t) => {
  let homeRun: Record<string, unknown> | undefined;
  const c = await computer(t, { supervisor: () => (homeRun ? { update: homeRun } : {}) });
  await c.setup.start();
  assert.equal((await c.settled()).kind, "done");
  standInRuntime(path.join(c.dir, "available", "0.0.100"), standInImages(), "0.0.100");
  const track = { stage: "copy" as Stage, fetched: 0, download: 0 };
  assert.equal(await c.setup.homeFirst("0.0.99", track, async () => assert.fail("not older")), false);
  homeRun = { version: "0.0.100", stage: "fetch", download: 1_000, fetched: 400 };
  let finish = () => {};
  let waited: string | undefined;
  const going = c.setup.homeFirst("0.0.100", track, () => new Promise<void>((resolve) => ((waited = `${track.stage} ${track.fetched} of ${track.download}`), (finish = resolve))));
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(c.commands().length, 2, "while the home updates by itself, the app waits for it");
  assert.deepEqual(track, { stage: "fetch", fetched: 400, download: 1_000 }, "and follows what came");
  homeRun = { version: "0.0.100", stage: "fetch", failed: "It stopped.", download: 9_000, fetched: 9_000 };
  await until(async () => waited !== undefined, 20_000);
  assert.equal(waited, "fetch 1000 of 1000", "a failed run's numbers are ignored, and all of it came once the home's fetch ended well");
  assert.equal(c.commands().at(-1), `update --fetch-only --version 0.0.100 --home ${c.supervisorHome}`);
  assert.ok(!c.commands().some((l) => l.startsWith("switch")), "no switch while it waits");
  finish();
  assert.equal(await going, true);
  assert.equal(track.stage, "unpack");
  assert.equal(c.commands().at(-1), `switch --home ${c.supervisorHome}`);
  assert.equal(readlinkSync(path.join(c.place, "current")), "0.0.100");
  assert.equal(await c.setup.homeFirst("0.0.100", track, async () => assert.fail("runs it already")), false);
});

test("Windows: an update makes the home's own Linux as it should be again, without a root image", async (t) => {
  const did: string[] = [];
  const c = await windowsComputer(t, did).c;
  await c.setup.start();
  assert.equal((await c.settled()).kind, "done", c.lines.join("\n"));
  standInRuntime(path.join(c.dir, "available", "0.0.100"), standInImages(), "0.0.100");
  assert.equal(await c.setup.homeFirst("0.0.100", { stage: "copy", fetched: 0, download: 0 }, async () => {}), true);
  assert.equal(did.at(-1), "own Linux from undefined (undefined bytes)");
  assert.equal(readlinkSync(path.join(c.place, "current")), "0.0.100");
});

test("a home that does not take the new release stays on the one it runs, and the app says where it stopped", async (t) => {
  const c = await computer(t);
  await c.setup.start();
  assert.equal((await c.settled()).kind, "done");
  standInRuntime(path.join(c.dir, "available", "0.0.100"), standInImages(), "0.0.100");
  writeFileSync(path.join(c.place, "switch-fails"), "");
  const track = { stage: "copy" as Stage, fetched: 0, download: 0 };
  await assert.rejects(c.setup.homeFirst("0.0.100", track, async () => {}), /yourcanvas switch ended with code 1/);
  assert.equal(readlinkSync(path.join(c.place, "current")), VERSION);
  const unhandled: unknown[] = [];
  const onUnhandled = (reason: unknown) => unhandled.push(reason);
  process.on("unhandledRejection", onUnhandled);
  try {
    await assert.rejects(c.setup.homeFirst("0.0.101", track, async () => assert.fail("not fetched")), /yourcanvas update ended with code 1/, "a newer release than the home finds");
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
  assert.deepEqual(unhandled, [], "a failing fetch command emits no unhandled rejection while polling state");
  symlinkSync("0.0.102", path.join(c.place, "newer"));
  renameSync(path.join(c.place, "newer"), path.join(c.place, "current"));
  assert.equal(await c.setup.homeFirst("0.0.101", track, async () => {}), false, "a home newer than that is left as it is");
});

test("Restart home: the release's stop, then its start, by the job and not the socket; a stop that fails still starts; refused while it is set up, and not offered for a home the app did not set up", async (t) => {
  const c = await computer(t);
  assert.equal(c.setup.canRestart(), false);
  await assert.rejects(c.setup.restart(), /did not set Your Canvas up/);
  await c.setup.start();
  await assert.rejects(c.setup.restart(), /being set up or updated/);
  await c.settled();
  assert.equal(c.setup.canRestart(), true);
  const going = c.setup.restart();
  await assert.rejects(c.setup.remove({ data: false }), /being set up/);
  await Promise.all([going, c.setup.restart()]);
  assert.deepEqual(c.commands().slice(2), [`stop --home ${c.supervisorHome}`, `start --home ${c.supervisorHome}`], "two asks at once restart once");
  writeFileSync(path.join(c.place, "stop-fails"), "");
  await c.setup.restart();
  assert.deepEqual(c.commands().slice(4), [`stop --home ${c.supervisorHome}`, `start --home ${c.supervisorHome}`]);
  assert.match(c.lines.join("\n"), /starting it anyway/);
});
