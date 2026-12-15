import assert from "node:assert/strict";
import { execFile, execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test, type TestContext } from "node:test";
import { publicKeyOf, signMacTeamTransition, signReleaseList } from "@yourcanvas/protocol/release";
import { makeMap } from "@yourcanvas/protocol/sync";
import { generateKeyPairSync } from "node:crypto";
import { appUpdate, type AppUpdate, type AppUpdateState, type HomeFirst, quitAfterSwitch, updateByItself } from "../src/program/app-update.ts";
import { takeOverAtStart } from "../src/program/this-computer.ts";
import { testDir, until } from "./support/dir.ts";

const mac = process.platform === "darwin";
const key = generateKeyPairSync("ed25519").privateKey;
const KEYS = [publicKeyOf(key)];
const transitionKey = generateKeyPairSync("ed25519").privateKey;
const TRANSITION_KEYS = [publicKeyOf(transitionKey)];
const TEAM = "A1B2C3D4E5";
const NEW_TEAM = "F6G7H8J9K0";

type Ran = { code: number; stdout: string; stderr: string };
const runReal = (command: string, args: string[]) => new Promise<Ran>((resolve) => execFile(command, args, (error, stdout, stderr) => resolve({ code: error ? Number(error.code) || 1 : 0, stdout, stderr })));

function smallApp(at: string, version: string): string {
  const bin = path.join(at, "Contents", "MacOS");
  mkdirSync(bin, { recursive: true });
  writeFileSync(path.join(at, "Contents", "Info.plist"), `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict><key>CFBundleExecutable</key><string>yourcanvas</string><key>CFBundleIdentifier</key><string>ai.yourcanvas.client</string><key>CFBundleShortVersionString</key><string>${version}</string></dict></plist>
`);
  writeFileSync(path.join(bin, "yourcanvas"), `#!/bin/sh\necho release ${version}\n`);
  chmodSync(path.join(bin, "yourcanvas"), 0o755);
  mkdirSync(path.join(at, "Contents", "Resources"));
  writeFileSync(path.join(at, "Contents", "Resources", "shared.bin"), SHARED);
  execFileSync("codesign", ["--force", "--sign", "-", at], { stdio: "ignore" });
  return at;
}

const SHARED = Buffer.concat(Array.from({ length: 4096 }, (_, i) => createHash("sha256").update(`shared-${i}`).digest()));

type Made = { bytes: Buffer; app: string };
let made: { valid: Made; tampered: Made };
let madeIn = "";

before(async () => {
  if (!mac) return;
  madeIn = mkdtempSync(path.join(tmpdir(), "yct-dmgs-"));
  const make = async (name: string, afterSigning?: (app: string) => void): Promise<Made> => {
    const src = path.join(madeIn, name);
    const app = smallApp(path.join(src, "Your Canvas.app"), "0.0.12");
    afterSigning?.(app);
    const dmg = path.join(madeIn, `${name}.dmg`);
    let created = await runReal("hdiutil", ["create", "-quiet", "-fs", "HFS+", "-srcfolder", src, "-format", "UDZO", "-ov", dmg]);
    for (let attempt = 1; created.code !== 0 && attempt < 3; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 500 * attempt));
      created = await runReal("hdiutil", ["create", "-quiet", "-fs", "HFS+", "-srcfolder", src, "-format", "UDZO", "-ov", dmg]);
    }
    assert.equal(created.code, 0, created.stderr);
    return { bytes: readFileSync(dmg), app };
  };
  const valid = await make("valid");
  const tampered = await make("tampered", (app) => writeFileSync(path.join(app, "Contents", "MacOS", "yourcanvas"), "#!/bin/sh\necho changed\n"));
  made = { valid, tampered };
});
after(() => void (madeIn && rmSync(madeIn, { recursive: true, force: true })));

/** Who signed each app as codesign tells it: a team (undefined is ad hoc), the identifier, notarised or not, the sealed release. */
type Signers = { installed?: string; staged?: string; identifier?: string; notarized?: boolean; version?: string };

function standInRun(signers: Signers, held?: Promise<void>) {
  let mounted: Made | undefined;
  return async (command: string, args: string[]): Promise<Ran> => {
    const ok = { code: 0, stdout: "", stderr: "" };
    if (command === "hdiutil" && args[0] === "attach") {
      await held;
      const bytes = readFileSync(args.at(-1)!);
      mounted = [made.valid, made.tampered].find((m) => m.bytes.equals(bytes));
      if (!mounted) return { code: 1, stdout: "", stderr: "hdiutil: attach failed - image not recognized" };
      return runReal("ditto", [mounted.app, path.join(args[args.indexOf("-mountpoint") + 1]!, "Your Canvas.app")]);
    }
    if (command === "hdiutil" && args[0] === "detach") return (mounted = undefined), ok;
    if (command === "codesign" && args[0] === "-dv") {
      const installed = args.at(-1)!.endsWith(`${path.sep}Applications${path.sep}Your Canvas.app`);
      const team = installed ? signers.installed : signers.staged;
      const identifier = installed ? "ai.yourcanvas.client" : signers.identifier ?? "ai.yourcanvas.client";
      return { code: 0, stdout: "", stderr: `Executable=${args.at(-1)}/Contents/MacOS/yourcanvas\nIdentifier=${identifier}\nFormat=app bundle\nTeamIdentifier=${team ?? "not set"}\n` };
    }
    if (command === "codesign" && args[0] === "--verify") {
      const requirement = args.find((a) => a.startsWith("-R="));
      const verified = await runReal(command, args.filter((a) => a !== requirement));
      if (verified.code !== 0 || !requirement) return verified;
      const installed = args.at(-1)!.endsWith(`${path.sep}Applications${path.sep}Your Canvas.app`);
      const meets = (installed || signers.notarized !== false) && requirement.startsWith("-R=anchor apple generic and identifier \"ai.yourcanvas.client\" ")
        && requirement.includes(`certificate leaf[subject.OU] = "${installed ? signers.installed : signers.staged}"`) && requirement.endsWith(" and notarized");
      return meets ? verified : { code: 3, stdout: "", stderr: `${args.at(-1)}: test-requirement: code failed to satisfy specified code requirement(s)\n` };
    }
    if (command === "plutil" && args[1] === "CFBundleShortVersionString" && signers.version) return { ...ok, stdout: `${signers.version}\n` };
    if (command === "plutil" || command === "ditto") return runReal(command, args);
    throw new Error(`no stand-in for ${command} ${args[0]}`);
  };
}

type Approval = { fromTeam: string; toTeam: string; bundleId: string; minVersion: string; notAfter: string; signature: string };

function approval(o: Partial<Omit<Approval, "signature">> = {}, by = transitionKey): Approval {
  const statement = { fromTeam: TEAM, toTeam: NEW_TEAM, bundleId: "ai.yourcanvas.client", minVersion: "0.0.12", notAfter: new Date(Date.now() + 30 * 86_400_000).toISOString(), ...o };
  return { ...statement, signature: signMacTeamTransition(statement, by) };
}

const listedFile = (file: string) => {
  const bytes = readFileSync(file);
  return { name: path.basename(file), size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
};

async function release(dir: string, o: { change?: (dmg: Buffer) => Buffer; tampered?: boolean; small?: "ranges" | "whole" } = {}) {
  const out = path.join(dir, "release");
  mkdirSync(out, { recursive: true });
  const { bytes, app } = o.tampered ? made.tampered : made.valid;
  const dmg = path.join(out, "yourcanvas-0.0.12-mac-arm64.dmg");
  writeFileSync(dmg, o.change ? o.change(Buffer.from(bytes)) : bytes);
  const files = [{ name: path.basename(dmg), size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") }];
  if (o.small) {
    const map = path.join(out, "yourcanvas-0.0.12-mac-arm64.app.ycmap.zst");
    writeFileSync(map, await makeMap(app, path.join(out, "yourcanvas-0.0.12-mac-arm64.app.ycpack")));
    files.push(listedFile(map), listedFile(path.join(out, "yourcanvas-0.0.12-mac-arm64.app.ycpack")));
  }
  return { out, files };
}

type Asked = { n: number; names: string[]; bytes: number };
const asking = (): Asked => ({ n: 0, names: [], bytes: 0 });

async function serve(t: TestContext, folder: string, asked = asking(), cut?: RegExp, ranges = false, pauseRange?: () => Promise<void>): Promise<string> {
  const server = http.createServer((req, res) => {
    asked.n++;
    asked.names.push(path.basename(req.url ?? ""));
    const file = path.join(folder, path.basename(req.url ?? ""));
    if (!existsSync(file)) return void res.writeHead(404).end();
    const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? "");
    if (ranges && range) {
      const bytes = readFileSync(file);
      const part = bytes.subarray(Number(range[1]), Number(range[2]) + 1);
      asked.bytes += part.length;
      res.writeHead(206, { "content-range": `bytes ${range[1]}-${range[2]}/${bytes.length}`, "content-length": part.length });
      if (pauseRange && part.length > 2) {
        const half = Math.floor(part.length / 2);
        res.write(part.subarray(0, half));
        void pauseRange().then(() => res.end(part.subarray(half)));
        return;
      }
      return void res.end(part);
    }
    if (cut?.test(file)) {
      const bytes = readFileSync(file);
      res.writeHead(200, { "content-length": bytes.length }).write(bytes.subarray(0, 1000));
      return void setTimeout(() => res.destroy(), 50);
    }
    res.writeHead(200).end(readFileSync(file));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  t.after(() => new Promise<void>((r) => (server.closeAllConnections(), server.close(() => r()))));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}/o/r`;
}

type Where = { site?: "up" | "down" | "empty" | "cut"; github?: "up" | "down" };

async function updating(t: TestContext, o: Parameters<typeof release>[1] & { real?: boolean; adHoc?: boolean; signers?: Signers; transition?: Approval; hold?: boolean; sign?: boolean; running?: string; homeFirst?: HomeFirst; pauseRange?: () => Promise<void> } & Where = {}) {
  const running = o.running ?? "0.0.11";
  const dir = testDir(t);
  const asked = { site: asking(), github: asking() };
  const down = "http://127.0.0.1:9/o/r";
  const github = o.github === "down" ? down : await serve(t, path.join(dir, "release"), asked.github, undefined, o.small === "ranges", o.pauseRange);
  const site = o.site === "down" ? down : o.site === "empty" ? await serve(t, path.join(dir, "empty"), asked.site) : await serve(t, path.join(dir, "release"), asked.site, o.site === "cut" ? /\.dmg$/ : undefined);
  const at = (v: string) => o.site ? { releases: `${site}/releases/v${v}`, fallback: `${github}/releases/download/v${v}` } : { releases: `${github}/releases/download/v${v}` };
  const { out, files } = await release(dir, o);
  const list = Buffer.from(JSON.stringify({ version: "0.0.12", ...at("0.0.12"), files, ...(o.transition ? { macTeamTransition: o.transition } : {}) }));
  writeFileSync(path.join(out, "yourcanvas-manifest.json"), list);
  writeFileSync(path.join(out, "yourcanvas-manifest.json.sig"), o.sign === false ? "AAAA\n" : signReleaseList(list, key));
  const apps = path.join(dir, "Applications");
  const app = smallApp(path.join(apps, "Your Canvas.app"), running);
  const scripts: string[] = [];
  let quits = 0;
  const logged: string[] = [];
  const steps: string[] = [];
  let go = () => {};
  const runs = o.real ? runReal : standInRun(o.signers ?? { installed: TEAM, staged: TEAM }, o.hold ? new Promise<void>((resolve) => (go = resolve)) : undefined);
  const run = (command: string, args: string[]) => {
    const s = update.state();
    steps.push(`${args[0]!.includes("/") ? command : `${command} ${args[0]}`}: ${s.kind === "running" ? `${s.step} ${s.have === s.app ? "whole" : `${s.have} of ${s.app}`}` : s.kind}`);
    return runs(command, args);
  };
  const made = () => appUpdate({ log: (line) => void logged.push(line), run, homeFirst: o.homeFirst,
    system: { kind: "mac", app }, version: running, addresses: Object.values(at(running)), home: path.join(dir, "home"), keys: KEYS,
    transitionKeys: TRANSITION_KEYS, adHoc: o.adHoc ?? o.real === true,
    quit: () => void quits++, quitAfter: 0, detach: (_command, [script]) => void scripts.push(script!), pid: 999_999_99,
  });
  const update = made();
  const settled = async () => {
    let s: AppUpdateState = update.state();
    await until(async () => ((s = update.state()), s.kind === "ready" && void (await update.finish()), (s.kind === "done" && quits > 0) || s.kind === "failed"), 30_000);
    return s;
  };
  const says = () => execFileSync(path.join(app, "Contents", "MacOS", "yourcanvas"), { encoding: "utf8" }).trim();
  return { dir, apps, app, update, again: made, go: () => go(), scripts, quits: () => quits, settled, says, asked, logged, steps, size: files[0]!.size };
}

test("an app quit while its update waited to be finished fetches the dmg once: the next start's update takes the one it kept, once it checks out against the list", { skip: !mac }, async (t) => {
  const u = await updating(t);
  await u.update.start("0.0.12");
  await until(() => u.update.state().kind === "ready", 30_000);
  const dmgs = () => u.asked.github.names.filter((n) => n.endsWith(".dmg")).length;
  assert.equal(dmgs(), 1);
  const next = u.again();
  await next.start("0.0.12");
  await until(() => next.state().kind === "ready", 30_000);
  assert.equal(dmgs(), 1, "not fetched again");
  writeFileSync(path.join(u.dir, "home", "update", "yourcanvas-0.0.12-mac-arm64.dmg"), "not the dmg");
  const third = u.again();
  await third.start("0.0.12");
  await until(() => third.state().kind === "ready", 30_000);
  assert.equal(dmgs(), 2, "one that does not check out is fetched anew");
});

test("a running update says how far it is: the download's bytes once its size is known, then checking the new app, then placing it; done once the swap waits", { skip: !mac }, async (t) => {
  const u = await updating(t, { hold: true });
  const first = await u.update.start("0.0.12");
  assert.deepEqual(first, { kind: "running", version: "0.0.12", step: "fetch", app: 0, home: 0, have: 0 }, "nothing known yet of the size");
  let seen: AppUpdateState = first;
  await until(async () => ((seen = u.update.state()), seen.kind !== "running" || seen.app > 0), 30_000);
  assert.equal(seen.kind === "running" && seen.app, u.size, "the size from the list, while it runs");
  u.go();
  assert.deepEqual(await u.settled(), { kind: "done", version: "0.0.12" });
  const checks = (at: string) => ["codesign -dv", "codesign -dv", "codesign --verify", "plutil -extract", "codesign --verify", "plutil -extract", "plutil -extract"].map((step) => `${step}: ${at}`);
  assert.deepEqual(u.steps, [
    "hdiutil attach: check whole",
    ...checks("check whole"),
    "ditto: place whole",
    "hdiutil detach: place whole",
    ...checks("ready"),
  ], "the app in the dmg is checked, and the copy beside this one again before the swap");
});

describe("on the Mac's own hdiutil, codesign and ditto", { skip: !mac, concurrency: true }, () => {
  test("the app updates itself: the dmg of the newest release fetched and checked, its app verified and put beside this one, swapped in once this app quit, and opened", async (t) => {
    const u = await updating(t, { real: true });
    await assert.rejects(u.update.start("0.0.11"), /This app is release 0\.0\.11 already\./);
    assert.equal((await u.update.start("0.0.12")).kind, "running");
    assert.deepEqual(await u.settled(), { kind: "done", version: "0.0.12" });
    assert.equal(u.quits(), 1);
    assert.deepEqual(await u.update.start("0.0.12"), { kind: "done", version: "0.0.12" }, "not started again while the swap waits");
    assert.equal(u.scripts.length, 1);
    assert.deepEqual(readdirSync(u.apps).sort(), [".yourcanvas-0.0.12.app", "Your Canvas.app"]);
    assert.equal(u.says(), "release 0.0.11", "nothing swapped while this app runs");
    const script = readFileSync(u.scripts[0]!, "utf8").replace(/^open .*$/m, "echo opened");
    writeFileSync(u.scripts[0]!, script);
    assert.equal(execFileSync("/bin/sh", [u.scripts[0]!], { encoding: "utf8" }).trim(), "opened");
    assert.equal(u.says(), "release 0.0.12");
    assert.deepEqual(readdirSync(u.apps), ["Your Canvas.app"], "the old app is gone");
    assert.equal(existsSync(path.join(u.dir, "home", "update", "yourcanvas-0.0.12-mac-arm64.dmg")), false, "the dmg too");
  });

  test("an app whose signature does not hold changes nothing: refused on the mounted dmg, which is let go again", async (t) => {
    const u = await updating(t, { tampered: true, real: true });
    await u.update.start("0.0.12");
    const s = await u.settled();
    assert.deepEqual(s.kind === "failed" && s.code, "checks");
    assert.match(s.kind === "failed" ? s.why : "", /the new app's signature does not hold/);
    assert.deepEqual(u.steps.map((step) => step.replace(/:.*/, "")), ["hdiutil attach", "codesign -dv", "codesign -dv", "codesign --verify", "plutil -extract", "codesign --verify", "hdiutil detach"]);
    assert.deepEqual([u.quits(), u.scripts.length, readdirSync(u.apps), u.says()], [0, 0, ["Your Canvas.app"], "release 0.0.11"]);
    const mount = path.join(u.dir, "home", "update", "mounted");
    assert.equal(existsSync(mount), false);
    assert.doesNotMatch(execFileSync("hdiutil", ["info"], { encoding: "utf8" }), new RegExp(mount.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), "nothing left mounted");
  });
});

describe("a small update, on the Mac's own codesign", { skip: !mac, concurrency: true }, () => {
  test("the new app is built beside this one from it and the chunks that changed, checked and swapped in; no dmg is fetched, and the bytes it shows are the bytes fetched", async (t) => {
    let releaseRange = () => {};
    let paused = false;
    const u = await updating(t, {
      real: true, small: "ranges",
      pauseRange: () => (paused ? Promise.resolve() : (paused = true, new Promise<void>((r) => (releaseRange = r)))),
    });
    await u.update.start("0.0.12");
    await until(() => paused, 15_000);
    let mid: Extract<AppUpdateState, { kind: "running" }> | undefined;
    await until(() => {
      const s = u.update.state();
      if (s.kind === "running" && s.app > 0 && s.have > 0 && s.have < s.app) mid = s;
      return mid !== undefined;
    }, 5_000);
    assert.ok(mid && mid.have > 0 && mid.have < mid.app, `live small-update progress: ${mid?.have} of ${mid?.app}`);
    releaseRange();
    await until(async () => u.update.state().kind === "ready", 30_000);
    const fetched = u.asked.github.bytes + readFileSync(path.join(u.dir, "release", "yourcanvas-0.0.12-mac-arm64.app.ycmap.zst")).length;
    assert.deepEqual(u.update.state(), { kind: "ready", version: "0.0.12", app: fetched, home: 0 });
    assert.ok(fetched < SHARED.length / 2, `fetched ${fetched} bytes`);
    await u.update.finish();
    assert.deepEqual(await u.settled(), { kind: "done", version: "0.0.12" });
    assert.deepEqual(u.asked.github.names.filter((n) => !n.endsWith(".ycpack")), ["yourcanvas-manifest.json", "yourcanvas-manifest.json.sig", "yourcanvas-0.0.12-mac-arm64.app.ycmap.zst"]);
    assert.deepEqual(u.steps.map((step) => step.replace(/:.*/, "")), Array(2).fill(["codesign -dv", "codesign -dv", "codesign --verify", "plutil -extract", "codesign --verify", "plutil -extract", "plutil -extract"]).flat(), "checked once built, and again before the swap");
    writeFileSync(u.scripts[0]!, readFileSync(u.scripts[0]!, "utf8").replace(/^open .*$/m, "echo opened"));
    execFileSync("/bin/sh", [u.scripts[0]!]);
    assert.equal(u.says(), "release 0.0.12");
    assert.deepEqual(readdirSync(u.apps), ["Your Canvas.app"]);
  });

  test("a server that sends whole files only: the whole dmg instead, as before", async (t) => {
    const u = await updating(t, { real: true, small: "whole" });
    await u.update.start("0.0.12");
    assert.deepEqual(await u.settled(), { kind: "done", version: "0.0.12" });
    assert.ok(u.asked.github.names.includes("yourcanvas-0.0.12-mac-arm64.dmg"));
    assert.match(u.logged.join("\n"), /fetches the whole yourcanvas-0\.0\.12-mac-arm64\.dmg: the server sends whole files only\./);
  });

  test("an app built from a small update whose signature does not hold changes nothing", async (t) => {
    const u = await updating(t, { real: true, small: "ranges", tampered: true });
    await u.update.start("0.0.12");
    const s = await u.settled();
    assert.deepEqual(s.kind === "failed" && s.code, "checks");
    assert.match(s.kind === "failed" ? s.why : "", /the new app's signature does not hold/);
    assert.equal(u.asked.github.names.includes("yourcanvas-0.0.12-mac-arm64.dmg"), false);
    assert.deepEqual([u.quits(), u.scripts.length, readdirSync(u.apps), u.says()], [0, 0, ["Your Canvas.app"], "release 0.0.11"]);
  });
});

test("the background part done, the update waits until finishing is asked: no swap and no quit before; without a home here, no home bytes", { skip: !mac }, async (t) => {
  const u = await updating(t);
  await u.update.start("0.0.12");
  await until(async () => u.update.state().kind === "ready", 30_000);
  assert.deepEqual(u.update.state(), { kind: "ready", version: "0.0.12", app: u.size, home: 0 });
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.deepEqual([u.scripts.length, u.quits()], [0, 0]);
  await u.update.finish();
  assert.deepEqual(await u.settled(), { kind: "done", version: "0.0.12" });
  assert.deepEqual([u.scripts.length, u.quits()], [1, 1]);
});

test("the app looks for a newer release itself: the newest list's release once it is newer than the app, kept when a later look fails, said once in the log; two looks at once share one", { skip: !mac }, async (t) => {
  const u = await updating(t);
  const lists = () => u.asked.github.names.filter((n) => n === "yourcanvas-manifest.json").length;
  assert.equal(u.update.newest(), undefined, "nothing before a look");
  assert.equal(await u.update.look(), "ok");
  assert.equal(u.update.newest(), "0.0.12");
  assert.equal(u.update.state().kind, "none", "a look starts nothing");
  assert.deepEqual([await Promise.all([u.update.look(), u.update.look()]), lists()], [["ok", "ok"], 2], "the second waits on the look that runs");
  rmSync(path.join(u.dir, "release", "yourcanvas-manifest.json"));
  assert.equal(await u.update.look(), "failed");
  await u.update.look();
  assert.equal(u.update.newest(), "0.0.12", "what was found stays");
  assert.deepEqual(u.logged.map((l) => l.replace(/:.*/s, "")), ["Release 0.0.12 is out; this app is 0.0.11.", "The app could not look for a newer release"]);
  const same = await updating(t, { running: "0.0.12" });
  await same.update.look();
  assert.equal(same.update.newest(), undefined, "the app is the newest release");
});

test("a release that came out after the one offered is the one installed: offered 0.0.11, the newest is 0.0.12", { skip: !mac }, async (t) => {
  const u = await updating(t, { running: "0.0.10" });
  await u.update.start("0.0.11");
  assert.deepEqual(await u.settled(), { kind: "done", version: "0.0.12" });
  assert.equal(u.quits(), 1);
  assert.deepEqual(readdirSync(u.apps).sort(), [".yourcanvas-0.0.12.app", "Your Canvas.app"]);
});

test("a list the release key did not sign, a release that is not the newest or a dmg that does not match the list changes nothing", { skip: !mac }, async (t) => {
  for (const [o, next, why] of [
    [{ sign: false }, "0.0.12", /the list of the newest release was refused: it is not signed by the release key/],
    [{}, "0.0.13", /the newest release is 0\.0\.12, older than 0\.0\.13/],
    [{ change: (b: Buffer) => (b[b.length - 100]! ^= 1, b) }, "0.0.12", /yourcanvas-0\.0\.12-mac-arm64\.dmg does not match the list of release 0\.0\.12; nothing of it was kept/],
  ] as const) {
    const u = await updating(t, o);
    await u.update.start(next);
    const s = await u.settled();
    assert.equal(s.kind, "failed");
    assert.match(s.kind === "failed" ? s.why : "", why);
    assert.equal(s.kind === "failed" ? s.code : "", why.source.startsWith("the newest release") ? "other" : "checks");
    assert.deepEqual([u.quits(), u.scripts.length, readdirSync(u.apps), u.says()], [0, 0, ["Your Canvas.app"], "release 0.0.11"]);
  }
});

test("the newest list and its dmg come from the first address that answers: the website down or without them, GitHub's release; the website up, GitHub's is not asked", { skip: !mac }, async (t) => {
  for (const [where, from] of [[{ site: "down" }, "github"], [{ site: "empty" }, "github"], [{ site: "cut" }, "github"], [{ site: "up", github: "down" }, "site"], [{ site: "up" }, "site"]] as const) {
    const u = await updating(t, where);
    await u.update.start("0.0.12");
    assert.deepEqual(await u.settled(), { kind: "done", version: "0.0.12" }, JSON.stringify(where));
    assert.equal(u.asked[from].n, where.site === "cut" ? 1 : 3, "the list, its signature and the dmg; after a cut only the dmg");
    if (from === "site") assert.equal(u.asked.github.n, 0);
  }
});

test("a dmg that does not match the list is refused from the website and from GitHub's release", { skip: !mac }, async (t) => {
  for (const where of [{ site: "up" }, { site: "down" }] as const) {
    const u = await updating(t, { ...where, change: (b: Buffer) => (b[b.length - 100]! ^= 1, b) });
    await u.update.start("0.0.12");
    const s = await u.settled();
    assert.match(s.kind === "failed" ? s.why : "", /does not match the list of release 0\.0\.12; nothing of it was kept/);
    assert.deepEqual([u.quits(), readdirSync(u.apps)], [0, ["Your Canvas.app"]]);
    if (where.site === "up") assert.equal(u.asked.github.n, 0, "the website's wrong dmg is not fetched again elsewhere");
  }
});

test("a failure says why by its code, with the sentence in the program's log: a release that cannot be fetched, an app that cannot be put beside this one (with the folder)", { skip: !mac }, async (t) => {
  {
    const u = await updating(t, { site: "down", github: "down" });
    await u.update.start("0.0.12");
    const s = await u.settled();
    assert.equal(s.kind === "failed" && s.code, "fetch");
    assert.match(u.logged.join("\n"), /^The app's update to release 0\.0\.12 failed: .*could not be reached/m);
  }
  const u = await updating(t);
  chmodSync(u.apps, 0o555);
  await u.update.start("0.0.12");
  const s = await u.settled().finally(() => chmodSync(u.apps, 0o755));
  assert.deepEqual(s.kind === "failed" && [s.code, s.folder], ["place", u.apps]);
  assert.deepEqual([u.quits(), u.scripts.length, readdirSync(u.apps), u.says()], [0, 0, ["Your Canvas.app"], "release 0.0.11"]);
  assert.match(u.logged.join("\n"), /failed: the new app could not be put beside this one in .*, which cannot be written to/);
  assert.equal(u.asked.github.names.includes("yourcanvas-0.0.12-mac-arm64.dmg"), false, "found before anything is fetched");
});

function standInHome(u: () => { scripts: string[]; apps: string; update: { state(): AppUpdateState } }, end: "takes over" | "skips" | "stops" = "takes over") {
  const given: { next: string; placed: boolean; scripts: number }[] = [];
  let go = () => {};
  const homeFirst: HomeFirst = async (next, track, ready) => {
    given.push({ next, placed: existsSync(path.join(u().apps, `.yourcanvas-${next}.app`)), scripts: u().scripts.length });
    if (end === "skips") return false;
    track.download = 1_000;
    track.stage = "fetch";
    track.fetched = 400;
    await new Promise<void>((resolve) => (go = resolve));
    await ready();
    track.stage = "unpack";
    await new Promise<void>((resolve) => (go = resolve));
    if (end === "stops") throw new Error("yourcanvas switch ended with code 1");
    return true;
  };
  return { homeFirst, given, go: () => go() };
}

test("the home on this computer goes first, once the new app is placed and before any swap; the state says the home's stage and bytes; then the swap", { skip: !mac }, async (t) => {
  let u!: Awaited<ReturnType<typeof updating>>;
  const home = standInHome(() => u);
  u = await updating(t, { hold: true, homeFirst: home.homeFirst });
  await u.update.start("0.0.12");
  await until(async () => u.update.state().kind !== "running" || (u.update.state() as { app: number }).app > 0, 30_000);
  u.go();
  await until(async () => home.given.length === 1, 30_000);
  assert.deepEqual(home.given, [{ next: "0.0.12", placed: true, scripts: 0 }], "placed, and not swapped yet");
  await until(async () => (u.update.state() as { have?: number }).have === 400, 5_000);
  assert.deepEqual(u.update.state(), { kind: "running", version: "0.0.12", step: "home", stage: "fetch", app: u.size, home: 1_000, have: 400 }, "the home's step has a bar of its own");
  assert.equal(u.update.finishing(), undefined, "a quit while it copies or fetches does not wait");
  home.go();
  await until(async () => u.update.state().kind === "ready", 5_000);
  assert.deepEqual(u.update.state(), { kind: "ready", version: "0.0.12", app: u.size, home: 1_000 }, "the background part is done: it waits");
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.deepEqual([u.update.state().kind, u.scripts.length, u.update.finishing()], ["ready", 0, undefined], "nothing goes on, and a quit does not wait");
  assert.deepEqual(await u.update.start("0.0.12"), u.update.state(), "not started again while it waits");
  const finished = await u.update.finish();
  assert.equal(finished.kind === "running" && finished.stage, "unpack", "finishing goes on to the home's switch at once");
  await assert.rejects(u.update.finish(), /No update waits to be finished\./);
  assert.equal(u.scripts.length, 0, "no swap while the home switches");
  home.go();
  assert.deepEqual(await u.settled(), { kind: "done", version: "0.0.12" });
  assert.equal(u.scripts.length, 1);
  assert.equal(u.quits(), 1);
});

test("a home that runs elsewhere or is that release already is skipped: straight on to the swap", { skip: !mac }, async (t) => {
  let u!: Awaited<ReturnType<typeof updating>>;
  const home = standInHome(() => u, "skips");
  u = await updating(t, { homeFirst: home.homeFirst });
  await u.update.start("0.0.12");
  assert.deepEqual(await u.settled(), { kind: "done", version: "0.0.12" });
  assert.equal(home.given.length, 1);
  assert.deepEqual([u.scripts.length, u.quits()], [1, 1]);
});

test("a home that does not take the release over: the placed app goes, nothing is swapped, the app says so with its code and runs on", { skip: !mac }, async (t) => {
  let u!: Awaited<ReturnType<typeof updating>>;
  const home = standInHome(() => u, "stops");
  u = await updating(t, { homeFirst: home.homeFirst });
  await u.update.start("0.0.12");
  await until(async () => home.given.length === 1, 30_000);
  home.go();
  await until(async () => u.update.state().kind === "ready", 5_000);
  await u.update.finish();
  await until(async () => (home.go(), u.update.state().kind === "failed"), 5_000);
  const s = u.update.state();
  assert.deepEqual(s.kind === "failed" && [s.code, s.version], ["home", "0.0.12"]);
  assert.match(s.kind === "failed" ? s.why : "", /the home on this computer did not take release 0\.0\.12 over: yourcanvas switch ended with code 1/);
  assert.deepEqual([u.quits(), u.scripts.length, readdirSync(u.apps), u.says()], [0, 0, ["Your Canvas.app"], "release 0.0.11"]);
});

test("a quit while the home switches waits until that ended, then quits: after the swap was set up; a quit before or after does not wait", { skip: !mac }, async (t) => {
  let u!: Awaited<ReturnType<typeof updating>>;
  const home = standInHome(() => u);
  u = await updating(t, { homeFirst: home.homeFirst });
  const quits: number[] = [];
  assert.equal(quitAfterSwitch(u.update, () => quits.push(u.scripts.length)), false, "nothing runs");
  await u.update.start("0.0.12");
  await until(async () => (u.update.state() as { stage?: string }).stage === "fetch", 30_000);
  assert.equal(quitAfterSwitch(u.update, () => quits.push(u.scripts.length)), false, "it fetches: the quit does not wait");
  home.go();
  await until(async () => u.update.state().kind === "ready", 5_000);
  assert.equal(quitAfterSwitch(u.update, () => quits.push(u.scripts.length)), false, "it waits to be finished: the quit does not wait");
  await u.update.finish();
  await until(async () => (u.update.state() as { stage?: string }).stage === "unpack", 5_000);
  assert.equal(quitAfterSwitch(u.update, () => quits.push(u.scripts.length)), true, "it switches: the quit waits");
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.equal(quits.length, 0);
  home.go();
  await until(async () => quits.length === 1, 5_000);
  assert.deepEqual(quits, [1], "quit once the swap waits for it");
  assert.equal(quitAfterSwitch(u.update, () => quits.push(-1)), false);
  assert.equal(quitAfterSwitch(undefined, () => quits.push(-1)), false, "no update of its own (not a packed Mac app)");
});

async function refusedBeforeAnyChange(t: TestContext, o: Parameters<typeof updating>[1], why: RegExp, what: string) {
  let homes = 0;
  const u = await updating(t, { ...o, homeFirst: async () => (homes++, true) });
  await u.update.start("0.0.12");
  const s = await u.settled();
  assert.deepEqual(s.kind === "failed" && s.code, "checks", what);
  assert.match(s.kind === "failed" ? s.why : "", why, what);
  assert.deepEqual([homes, u.quits(), u.scripts.length, readdirSync(u.apps), u.says()], [0, 0, 0, ["Your Canvas.app"], "release 0.0.11"], what);
  return u;
}

describe("a Mac app signed by another team", { skip: !mac, concurrency: true }, () => {
  test("updates once the signed list carries an approval for exactly that change, by the key this app trusts: from the dmg and by a small update", async (t) => {
    for (const small of [undefined, "ranges"] as const) {
      const u = await updating(t, { small, signers: { installed: TEAM, staged: NEW_TEAM }, transition: approval() });
      await u.update.start("0.0.12");
      assert.deepEqual(await u.settled(), { kind: "done", version: "0.0.12" }, small ?? "dmg");
      assert.equal(u.scripts.length, 1);
    }
  });

  test("an approval missing, for other teams, the other way round, expired, for a later release, for another app, signed by the release key or changed after signing is refused before the home or the app changes", async (t) => {
    const third = "Q1W2E3R4T5";
    const changed = { ...approval(), toTeam: third };
    const cases: [string, Signers, Approval | undefined][] = [
      ["no approval", { installed: TEAM, staged: NEW_TEAM }, undefined],
      ["from another team", { installed: third, staged: NEW_TEAM }, approval()],
      ["to another team", { installed: TEAM, staged: third }, approval()],
      ["the other way round", { installed: NEW_TEAM, staged: TEAM }, approval()],
      ["expired", { installed: TEAM, staged: NEW_TEAM }, approval({ notAfter: new Date(Date.now() - 60_000).toISOString() })],
      ["for a later release", { installed: TEAM, staged: NEW_TEAM }, approval({ minVersion: "0.0.13" })],
      ["for another app", { installed: TEAM, staged: NEW_TEAM }, approval({ bundleId: "ai.yourcanvas.other" })],
      ["signed by the release key", { installed: TEAM, staged: NEW_TEAM }, approval({}, key)],
      ["changed after signing", { installed: TEAM, staged: third }, changed],
    ];
    for (const small of [undefined, "ranges"] as const) {
      for (const [what, signers, transition] of cases) {
        await refusedBeforeAnyChange(t, { small, signers, transition }, /the new app is signed by another team than this one, and no valid approval in the list allows that change/, `${what}, ${small ?? "dmg"}`);
      }
    }
  });

  test("an approval never lets in an app that is not this one's Developer ID app of that release, notarised", async (t) => {
    const changing = { installed: TEAM, staged: NEW_TEAM };
    const cases: [string, Signers, RegExp][] = [
      ["ad hoc", { installed: TEAM, staged: undefined }, /the new app is not signed as ai\.yourcanvas\.client by a Developer ID team/],
      ["no team", { installed: TEAM, staged: "not-a-team" }, /the new app is not signed as ai\.yourcanvas\.client by a Developer ID team/],
      ["another identifier", { ...changing, identifier: "ai.yourcanvas.test" }, /the new app is not signed as ai\.yourcanvas\.client by a Developer ID team/],
      ["not notarised", { ...changing, notarized: false }, /the new app's signature does not hold \(.*test-requirement/],
      ["another release inside", { ...changing, version: "0.0.13" }, /the new app says it is release 0\.0\.13, not 0\.0\.12 as the list says/],
      ["this app ad hoc", { installed: undefined, staged: NEW_TEAM }, /this app is not signed as ai\.yourcanvas\.client by a Developer ID team, so it does not update itself/],
    ];
    for (const [what, signers, why] of cases) await refusedBeforeAnyChange(t, { signers, transition: approval() }, why, what);
  });
});

test("an app the Mac's own tools find signed ad hoc, by no team, does not update itself outside tests", { skip: !mac }, async (t) => {
  await refusedBeforeAnyChange(t, { real: true, adHoc: false }, /this app is not signed as ai\.yourcanvas\.client by a Developer ID team, so it does not update itself/, "ad hoc");
});

test("the new app beside this one is checked again when the update goes on: one changed while it waited is removed, and the home does not switch", { skip: !mac }, async (t) => {
  let u!: Awaited<ReturnType<typeof updating>>;
  const home = standInHome(() => u);
  u = await updating(t, { homeFirst: home.homeFirst, signers: { installed: TEAM, staged: NEW_TEAM }, transition: approval() });
  await u.update.start("0.0.12");
  await until(async () => home.given.length === 1, 30_000);
  home.go();
  await until(async () => u.update.state().kind === "ready", 5_000);
  const copy = path.join(u.apps, ".yourcanvas-0.0.12.app");
  writeFileSync(path.join(copy, "Contents", "MacOS", "yourcanvas"), "#!/bin/sh\necho changed\n");
  await u.update.finish();
  await until(async () => u.update.state().kind === "failed", 5_000);
  const s = u.update.state();
  assert.deepEqual(s.kind === "failed" && s.code, "checks");
  assert.match(s.kind === "failed" ? s.why : "", /the new app's signature does not hold/);
  assert.equal(u.update.finishing(), undefined, "the home never reached its switch");
  assert.deepEqual([u.quits(), u.scripts.length, readdirSync(u.apps), u.says()], [0, 0, ["Your Canvas.app"], "release 0.0.11"]);
});

const quote = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;

const program = (release: string, extra = "") => Buffer.concat([Buffer.from(`#!/bin/sh\necho release ${release}\nexit 0\n`), SHARED, Buffer.from(extra)]);

async function updatingFile(t: TestContext, kind: "windows" | "linux", o: { small?: "ranges" | "whole"; appImage?: false; deb?: true; listedSum?: string } = {}) {
  const dir = path.join(realpathSync(testDir(t)), "O'Brien");
  const out = path.join(dir, "release");
  mkdirSync(out, { recursive: true });
  const name = kind === "windows" ? "yourcanvas-0.0.12-windows-x64.exe" : "yourcanvas-0.0.12-linux-x64.AppImage";
  writeFileSync(path.join(out, name), program("0.0.12", "a change"), { mode: 0o755 });
  const files = [listedFile(path.join(out, name))];
  if (o.listedSum) files[0]!.sha256 = o.listedSum;
  if (o.small) {
    writeFileSync(path.join(out, `${name}.ycmap.zst`), await makeMap(path.join(out, name)));
    files.push(listedFile(path.join(out, `${name}.ycmap.zst`)));
  }
  const asked = asking();
  const github = await serve(t, out, asked, undefined, o.small === "ranges");
  const at = (v: string) => `${github}/releases/download/v${v}`;
  const list = Buffer.from(JSON.stringify({ version: "0.0.12", releases: at("0.0.12"), files }));
  writeFileSync(path.join(out, "yourcanvas-manifest.json"), list);
  writeFileSync(path.join(out, "yourcanvas-manifest.json.sig"), signReleaseList(list, key));
  const home = path.join(dir, "home");
  const apps = path.join(dir, "Applications");
  mkdirSync(apps);
  const running = kind === "windows" ? path.join(dir, "updater", "installer.exe") : path.join(apps, "Your Canvas.AppImage");
  mkdirSync(path.dirname(running), { recursive: true });
  writeFileSync(running, program("0.0.11"), { mode: 0o755 });
  const detached: { command: string; args: string[]; env?: NodeJS.ProcessEnv }[] = [];
  let quits = 0;
  const logged: string[] = [];
  const system = kind === "windows" ? { kind, arch: "x64", installer: running } as const : { kind, arch: "x64", appImage: o.appImage === false || o.deb ? undefined : running, deb: o.deb } as const;
  const update = appUpdate({ system, version: "0.0.11", addresses: [at("0.0.11")], home, keys: KEYS, log: (line) => void logged.push(line),
    quit: () => void quits++, quitAfter: 0, detach: (command, args, env) => void detached.push({ command, args, env }), pid: 999_999_99,
    env: { HOME: "/home/someone", APPIMAGE: running, APPDIR: "/tmp/.mount_x", OWD: dir, ARGV0: "Your Canvas.AppImage" },
  });
  const settled = async () => {
    let s: AppUpdateState = update.state();
    await until(async () => ((s = update.state()), s.kind === "ready" && void (await update.finish()), (s.kind === "done" && quits > 0) || s.kind === "failed"), 30_000);
    return s;
  };
  return { dir, out, name, home, apps, running, update, asked, detached, logged, settled, quits: () => quits, size: files[0]!.size };
}

describe("Windows and Linux", { concurrency: true }, () => {
  test("an AppImage updates by a small update: built beside this one from it and the changed chunks, checked against the list, renamed over it, started again once this app is gone without the old one's AppImage variables", async (t) => {
    const u = await updatingFile(t, "linux", { small: "ranges" });
    await u.update.start("0.0.12");
    await until(async () => u.update.state().kind === "ready", 30_000);
    const map = readFileSync(path.join(u.out, `${u.name}.ycmap.zst`)).length;
    assert.deepEqual(u.update.state(), { kind: "ready", version: "0.0.12", app: map + u.asked.bytes, home: 0 }, "the bytes shown are the bytes fetched");
    assert.ok(u.asked.bytes < SHARED.length / 2, `fetched ${u.asked.bytes} bytes`);
    assert.deepEqual(readdirSync(u.apps).sort(), [".yourcanvas-0.0.12.AppImage", "Your Canvas.AppImage"], "beside it, nothing swapped before finishing");
    await u.update.finish();
    assert.deepEqual(await u.settled(), { kind: "done", version: "0.0.12" });
    assert.deepEqual(readdirSync(u.apps), ["Your Canvas.AppImage"]);
    assert.ok(readFileSync(u.running).equals(readFileSync(path.join(u.out, u.name))), "the new AppImage under the same name");
    assert.equal(lstatSync(u.running).mode & 0o777, 0o755);
    assert.equal(u.asked.names.includes(u.name) && u.asked.bytes < u.size, true, "chunks of it by range, not all of it");
    assert.equal(u.detached.length, 1);
    const [{ command, args, env }] = u.detached;
    assert.deepEqual([command, args.slice(2)], ["/bin/bash", ["bash", "99999999", u.running]]);
    assert.deepEqual(env, { HOME: "/home/someone" });
    assert.equal(execFileSync(command, args, { encoding: "utf8" }).trim(), "release 0.0.12", "a process that is gone is not waited for; the new one starts");
    if (process.platform === "linux") {
      const held = path.join(u.dir, "held");
      writeFileSync(path.join(u.dir, "fds.sh"), `#!/bin/sh\nls /proc/$$/fd > ${quote(held)}\n`, { mode: 0o755 });
      execFileSync("/bin/bash", ["-c", `exec 5< /dev/null 1023< /dev/null; exec ${quote(command)} "$@"`, "bash", ...args.slice(0, -1), path.join(u.dir, "fds.sh")]);
      const open = readFileSync(held, "utf8").split("\n");
      assert.ok(open.includes("2") && !open.includes("5") && !open.includes("1023"), `what the old AppImage's processes held is not inherited: ${open.join(" ")}`);
    }
  });

  test("a server that sends whole files only: the whole AppImage, checked and placed the same way", async (t) => {
    const u = await updatingFile(t, "linux", { small: "whole" });
    await u.update.start("0.0.12");
    assert.deepEqual(await u.settled(), { kind: "done", version: "0.0.12" });
    assert.match(u.logged.join("\n"), /fetches the whole yourcanvas-0\.0\.12-linux-x64\.AppImage: the server sends whole files only\./);
    assert.ok(readFileSync(u.running).equals(readFileSync(path.join(u.out, u.name))));
    assert.equal(lstatSync(u.running).mode & 0o777, 0o755);
  });

  test("an AppImage that does not match the list changes nothing, small or whole", async (t) => {
    for (const small of ["ranges", undefined] as const) {
      const u = await updatingFile(t, "linux", { small, listedSum: "0".repeat(64) });
      await u.update.start("0.0.12");
      const s = await u.settled();
      assert.deepEqual(s.kind === "failed" && s.code, "checks", String(small));
      assert.match(s.kind === "failed" ? s.why : "", /does not match the list of release 0\.0\.12; nothing of it was kept/);
      assert.deepEqual([u.quits(), u.detached.length, readdirSync(u.apps)], [0, 0, ["Your Canvas.AppImage"]]);
      assert.equal(readFileSync(u.running, "utf8").split("\n")[1], "echo release 0.0.11");
    }
  });

  test("an app run unpacked (no $APPIMAGE) or from a folder that cannot be written to fails before anything is fetched, so the person downloads it", async (t) => {
    const unpacked = await updatingFile(t, "linux", { appImage: false });
    await unpacked.update.start("0.0.12");
    const s = await unpacked.settled();
    assert.deepEqual(s.kind === "failed" && s.code, "other");
    assert.match(s.kind === "failed" ? s.why : "", /runs unpacked/);
    const u = await updatingFile(t, "linux");
    chmodSync(u.apps, 0o555);
    await u.update.start("0.0.12");
    const t2 = await u.settled().finally(() => chmodSync(u.apps, 0o755));
    assert.deepEqual(t2.kind === "failed" && [t2.code, t2.folder], ["place", u.apps]);
    for (const asked of [unpacked.asked, u.asked]) assert.deepEqual(asked.names, ["yourcanvas-manifest.json", "yourcanvas-manifest.json.sig"]);
  });

  test("an app installed from the .deb does not replace itself: it offers the new .deb to download, and fails before fetching it", async (t) => {
    const u = await updatingFile(t, "linux", { deb: true });
    await u.update.look();
    assert.equal(u.update.newest(), "0.0.12");
    assert.match(u.update.download() ?? "", /\/releases\/download\/v0\.0\.12\/yourcanvas-0\.0\.12-linux-x64\.deb$/);
    await u.update.start("0.0.12");
    const s = await u.settled();
    assert.deepEqual(s.kind === "failed" && s.code, "other", "the card's Download button");
    assert.match(s.kind === "failed" ? s.why : "", /installed from a \.deb/);
    assert.deepEqual(u.asked.names.filter((n) => n !== "yourcanvas-manifest.json" && n !== "yourcanvas-manifest.json.sig"), [], "nothing but the list fetched");
    assert.deepEqual([u.quits(), u.detached.length], [0, 0]);
    assert.equal(u.update.byHand, true);
  });

  test("on Windows the installer is built in the update folder from the one the last install kept, and run silently once this app is gone, which starts the new app", async (t) => {
    const u = await updatingFile(t, "windows", { small: "ranges" });
    await u.update.start("0.0.12");
    assert.deepEqual(await u.settled(), { kind: "done", version: "0.0.12" });
    const installer = path.join(u.home, "update", u.name);
    assert.ok(readFileSync(installer).equals(readFileSync(path.join(u.out, u.name))));
    assert.deepEqual(readdirSync(path.join(u.home, "update")), [u.name], "nothing else left");
    assert.ok(u.asked.bytes < SHARED.length / 2, `fetched ${u.asked.bytes} bytes`);
    assert.deepEqual(u.logged.filter((l) => /did not work|fetches the whole/.test(l)), [], "a small update, into an update folder not made yet");
    assert.deepEqual(u.detached.map((d) => [d.command, d.args.slice(0, -1), d.env]), [["cmd.exe", ["/d", "/c", "start", '""', "/min", "powershell.exe", "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand"], undefined]]);
    const quotedInstaller = `'${installer.replace(/'/g, "''")}'`;
    assert.equal(Buffer.from(u.detached[0]!.args.at(-1)!, "base64").toString("utf16le"), [
      "Wait-Process -Id 99999999 -ErrorAction SilentlyContinue",
      `$p = Start-Process -FilePath ${quotedInstaller} -ArgumentList '--updated','/S','--force-run' -PassThru`,
      "$p.WaitForExit()",
      `Remove-Item -LiteralPath ${quotedInstaller} -ErrorAction SilentlyContinue`,
    ].join("; "));
  });

  test("the address to download the newest release by hand, once a look found it", async (t) => {
    for (const kind of ["windows", "linux"] as const) {
      const u = await updatingFile(t, kind);
      assert.equal(u.update.download(), undefined);
      await u.update.look();
      assert.equal(u.update.download(), `${JSON.parse(readFileSync(path.join(u.out, "yourcanvas-manifest.json"), "utf8")).releases}/${u.name}`);
    }
  });

  test("an explicit from address overrides both the manifest lookup and the range download while still checking the signed list", async (t) => {
    const dir = realpathSync(testDir(t));
    const out = path.join(dir, "release");
    mkdirSync(out, { recursive: true });
    const name = "yourcanvas-0.0.12-windows-x64.exe";
    writeFileSync(path.join(out, name), program("0.0.12", "a change"));
    writeFileSync(path.join(out, `${name}.ycmap.zst`), await makeMap(path.join(out, name)));
    const files = [listedFile(path.join(out, name)), listedFile(path.join(out, `${name}.ycmap.zst`))];
    const list = Buffer.from(JSON.stringify({ version: "0.0.12", releases: "http://127.0.0.1:9/releases/v0.0.12", files }));
    writeFileSync(path.join(out, "yourcanvas-manifest.json"), list);
    writeFileSync(path.join(out, "yourcanvas-manifest.json.sig"), signReleaseList(list, key));
    const asked = asking();
    const local = await serve(t, out, asked, undefined, true);
    const home = path.join(dir, "home");
    const running = path.join(dir, "updater", "installer.exe");
    mkdirSync(path.dirname(running), { recursive: true });
    writeFileSync(running, program("0.0.11"));
    const detached: { command: string; args: string[] }[] = [];
    let quits = 0;
    const update = appUpdate({
      system: { kind: "windows", arch: "x64", installer: running }, version: "0.0.11",
      addresses: ["http://127.0.0.1:9/releases/v0.0.11"], from: `${local}/`, home, keys: KEYS,
      quit: () => void quits++, quitAfter: 0, detach: (command, args) => void detached.push({ command, args }), pid: 999_999_99,
    });
    assert.equal(await update.look(), "ok");
    assert.equal(update.newest(), "0.0.12");
    assert.equal(update.download(), `${local}/${name}`);
    await update.start("0.0.12");
    let s: AppUpdateState = update.state();
    await until(async () => ((s = update.state()), s.kind === "ready" && void (await update.finish()), (s.kind === "done" && quits > 0) || s.kind === "failed"), 30_000);
    assert.deepEqual(s, { kind: "done", version: "0.0.12" });
    assert.equal(detached.length, 1);
    assert.ok(asked.bytes > 0 && asked.bytes < SHARED.length / 2, `fetched ${asked.bytes} bytes from local range server`);
    assert.ok(readFileSync(path.join(home, "update", name)).equals(readFileSync(path.join(out, name))));
  });
});

test("by itself the app takes an urgent release and finishes it once ready; never the release the home set aside, nor again after a failure", async () => {
  const calls: string[] = [];
  const stub = (o: { newest?: string; urgent?: boolean; byHand?: boolean; state: AppUpdateState }): AppUpdate => ({
    version: "0.0.11", byHand: o.byHand, newest: () => o.newest, download: () => undefined, urgent: () => o.urgent ?? false, state: () => o.state, look: async () => "ok", finishing: () => undefined,
    start: async (v) => (calls.push(`start ${v}`), o.state), finish: async () => (calls.push("finish"), o.state),
  });
  const none = { kind: "none" } as const;
  await updateByItself(stub({ newest: "0.0.12", state: none }), {});
  assert.equal(calls.length, 0, "not urgent: the person decides");
  await updateByItself(stub({ newest: "0.0.12", urgent: true, state: none }), {});
  await updateByItself(stub({ newest: "0.0.12", urgent: true, state: { kind: "ready", version: "0.0.12", app: 1, home: 1 } }), {});
  assert.deepEqual(calls.splice(0), ["start 0.0.12", "finish"]);
  await updateByItself(stub({ newest: "0.0.12", urgent: true, state: none }), { restoredFrom: "0.0.12" });
  await updateByItself(stub({ newest: "0.0.12", urgent: true, state: { kind: "failed", version: "0.0.12", code: "fetch", why: "x" } }), {});
  await updateByItself(stub({ newest: "0.0.12", urgent: true, byHand: true, state: none }), {});
  assert.deepEqual(calls.splice(0), [], "set aside by a going back; a failure waits for the person; a .deb is installed by the person");
  const ready = { kind: "ready", version: "0.0.12", app: 1, home: 1 } as const;
  await updateByItself(stub({ newest: "0.0.12", urgent: true, state: none }), { locked: true });
  await updateByItself(stub({ newest: "0.0.12", urgent: true, state: ready }), { locked: true });
  assert.deepEqual(calls.splice(0), ["start 0.0.12"]);
  await updateByItself(stub({ newest: "0.0.12", urgent: true, state: ready }), { locked: false });
  assert.deepEqual(calls, ["finish"]);
});

test("by itself an app older than its home takes the newest release, not urgent, and finishes it once ready: a 0.0.63 app on a 0.0.64 home", async () => {
  const calls: string[] = [];
  const stub = (o: { version?: string; newest?: string; state: AppUpdateState }): AppUpdate => ({
    version: o.version ?? "0.0.63", newest: () => o.newest, download: () => undefined, urgent: () => false, state: () => o.state, look: async () => "ok", finishing: () => undefined,
    start: async (v) => (calls.push(`start ${v}`), o.state), finish: async () => (calls.push("finish"), o.state),
  });
  const none = { kind: "none" } as const;
  await updateByItself(stub({ newest: "0.0.64", state: none }), { version: "0.0.64" });
  await updateByItself(stub({ newest: "0.0.64", state: { kind: "ready", version: "0.0.64", app: 1, home: 0 } }), { version: "0.0.64" });
  assert.deepEqual(calls.splice(0), ["start 0.0.64", "finish"]);
  await updateByItself(stub({ newest: "0.0.65", state: none }), { version: "0.0.64" });
  assert.deepEqual(calls.splice(0), ["start 0.0.65"], "the newest, which takes the home along");
  await updateByItself(stub({ version: "0.0.64", newest: "0.0.65", state: none }), { version: "0.0.64" });
  await updateByItself(stub({ newest: "0.0.64", state: none }), { version: "0.0.63" });
  await updateByItself(stub({ newest: "0.0.64", state: none }), undefined);
  await updateByItself(stub({ newest: undefined, state: none }), { version: "0.0.64" });
  await updateByItself(stub({ newest: "0.0.65", state: none }), { version: "0.0.64", restoredFrom: "0.0.65" });
  await updateByItself(stub({ newest: "0.0.64", state: { kind: "ready", version: "0.0.64", app: 1, home: 0 } }), { version: "0.0.64", locked: true });
  await updateByItself(stub({ newest: "0.0.66", state: { kind: "ready", version: "0.0.65", app: 1, home: 0 } }), { version: "0.0.64", restoredFrom: "0.0.65" });
  assert.deepEqual(calls, [], "as new as its home, the home not known, no newer release known, the one the home went back from (also one ready before), a locked home: the person decides");
});

test("at the app's start its own release takes over the older home on this computer, but not the release the home went back from", async () => {
  const taken: string[] = [];
  const mac = (pending: string | undefined) => ({ pendingUpdate: async () => pending, update: async () => (taken.push(pending!), { kind: "none" } as never) });
  assert.equal(await takeOverAtStart(mac("0.0.12"), undefined), false, "the home's state not known yet: it waits (review round 2)");
  assert.equal(await takeOverAtStart(mac("0.0.12"), {}), true);
  assert.equal(await takeOverAtStart(mac("0.0.12"), { restoredFrom: "0.0.12" }), false);
  assert.equal(await takeOverAtStart(mac(undefined), {}), false);
  assert.deepEqual(taken, ["0.0.12"]);
});

test("an installed app whose signature was damaged cannot authorise another signing team", { skip: !mac }, async (t) => {
  const u = await updating(t, { signers: { installed: TEAM, staged: NEW_TEAM }, transition: approval() });
  writeFileSync(path.join(u.app, "Contents", "Resources", "shared.bin"), "changed");
  await u.update.start("0.0.12");
  const result = await u.settled();
  assert.ok(result.kind === "failed" && result.code === "checks");
  assert.match(result.why, /this app's signature does not hold/);
  assert.deepEqual([u.quits(), u.scripts.length], [0, 0]);
});
