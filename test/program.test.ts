import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { homedir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { fileKeys, keepKeysFor, keyKeptBy, KeyShut } from "../src/program/file-keys.ts";
import { defaultHome, homePaths, prepareHome } from "../src/program/home.ts";
import { systemNotices, type NoticeSender } from "../src/program/notices.ts";
import { standInStore, type SystemStore } from "../src/program/remembered.ts";
import { serveClient, serveOnKeptPort } from "../src/program/serve.ts";
import { FrontDoorError, unreachable } from "../src/lib/errors.ts";
import { programSender } from "../src/lib/sender.ts";
import type { Notice } from "../src/lib/notices.ts";
import { testDir, until } from "./support/dir.ts";
import { STAND_IN_ICONS } from "../src/page/demo/reads.ts";
import { PAIRING_CODE, standInFrontDoor } from "./stand-ins/front-door.ts";

const MAIN = fileURLToPath(new URL("../src/program/main.ts", import.meta.url));

async function cli(...args: string[]) {
  try {
    const { stdout, stderr } = await promisify(execFile)(process.execPath, [MAIN, ...args]);
    return { stdout, stderr, code: 0 };
  } catch (error) {
    const e = error as { stdout: string; stderr: string; code: number };
    return { stdout: e.stdout, stderr: e.stderr, code: e.code };
  }
}

async function pairedProgram(t: TestContext) {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir);
  t.after(() => door.close());
  const home = path.join(dir, "home");
  const paired = await cli("pair", door.pairingLink(), "--home", home, "--name", "Anna's Mac");
  assert.equal(paired.code, 0, paired.stderr);
  return { dir, door, home, paired };
}

async function serving(t: TestContext, home: string, dir: string, notices?: NoticeSender, store?: SystemStore, more: Partial<Parameters<typeof serveClient>[0]> = {}) {
  const files = path.join(dir, "dist");
  mkdirSync(files, { recursive: true });
  writeFileSync(path.join(files, "index.html"), '<!doctype html><meta name="yourcanvas-client" content="browser"><title>yourcanvas</title>');
  const served = await serveClient({ home, port: 0, files, notices, store, ...more });
  t.after(() => served.close());
  const session = new URL(served.opening).hash.slice("#session=".length);
  const page = (target: string, o: { method?: string; headers?: Record<string, string>; body?: string; session?: boolean } = {}) =>
    fetch(`http://127.0.0.1:${served.port}${target}`, {
      method: o.method ?? "GET", body: o.body,
      headers: { ...(o.session === false ? {} : { "yc-session": session }), ...(o.body ? { "content-type": "application/json" } : {}), ...o.headers },
    });
  return { served, session, page };
}

test("the desktop app's program serves on the port its home keeps, so its page's origin stays; a taken one gives way to a free one, kept from then on", async (t) => {
  const home = path.join(testDir(t), "home");
  const first = await serveOnKeptPort({ home, files: null });
  const port = first.port;
  assert.equal(JSON.parse(readFileSync(homePaths(home).port, "utf8")).port, port);
  await first.close();
  const again = await serveOnKeptPort({ home, files: null });
  assert.equal(again.port, port, "the second launch: the same address");
  const other = await serveOnKeptPort({ home, files: null });
  t.after(() => other.close());
  assert.notEqual(other.port, port);
  assert.equal(JSON.parse(readFileSync(homePaths(home).port, "utf8")).port, other.port);
  await again.close();
});

test("the program's home is the platform's place for a program's own data; on Windows the person's local application data", () => {
  assert.equal(defaultHome("darwin", {}), path.join(homedir(), "Library", "Application Support", "yourcanvas-client"));
  assert.equal(defaultHome("linux", { XDG_DATA_HOME: "/data" }), path.join("/data", "yourcanvas-client"));
  assert.equal(defaultHome("linux", {}), path.join(homedir(), ".local", "share", "yourcanvas-client"));
  assert.equal(defaultHome("win32", { LOCALAPPDATA: "C:\\Users\\anna\\AppData\\Local" }), path.join("C:\\Users\\anna\\AppData\\Local", "yourcanvas-client"));
});

test("the home is closed to everyone but its owner, also when it was open; on Windows its place closes it, not a mode", (t) => {
  const home = path.join(testDir(t), "home");
  mkdirSync(home, { mode: 0o755 });
  chmodSync(home, 0o755);
  prepareHome(home, "win32");
  assert.equal(statSync(home).mode & 0o777, 0o755, "no chmod on Windows");
  prepareHome(home, "darwin");
  assert.equal(statSync(home).mode & 0o777, 0o700);
});

test("a device key others can read is refused, except on Windows, where a file's mode says nothing", async (t) => {
  const home = path.join(testDir(t), "home");
  const keys = fileKeys(home, "darwin");
  await keys.keep(await keys.create(), { id: "d1", name: "Anna's PC", fingerprint: "f" });
  chmodSync(homePaths(home).device, 0o666); // as Node reports any writable file on Windows
  await assert.rejects(keys.load(), /can be read by others than you/);
  assert.equal((await fileKeys(home, "win32").load())?.device.id, "d1");
});

test("in the desktop app the device key is sealed by the system's store on a Mac, on Windows and on Linux with a keyring: the file holds no key in the clear", async (t) => {
  t.after(() => keepKeysFor(undefined));
  for (const kind of ["keychain", "windows", "keyring"] as const) {
    const home = path.join(testDir(t), kind);
    const store = standInStore(kind);
    keepKeysFor({ store });
    const keys = fileKeys(home, kind === "windows" ? "win32" : "darwin");
    const key = await keys.create();
    await keys.keep(key, { id: "d1", name: "Anna's PC", fingerprint: "f" });
    const kept = JSON.parse(readFileSync(homePaths(home).device, "utf8"));
    assert.equal(kept.privateKey, undefined, kind);
    assert.equal(typeof kept.sealed, "string", kind);
    assert.equal(statSync(homePaths(home).device).mode & 0o777, 0o600);
    const loaded = await keys.load();
    assert.equal(await loaded?.key.publicKey(), await key.publicKey(), kind);
    assert.equal(loaded?.device.id, "d1");
    assert.equal(keyKeptBy(), kind);
    keepKeysFor(undefined);
    await assert.rejects(keys.load(), /kept by the system for the desktop app/);
    assert.ok(existsSync(homePaths(home).device));
  }
});

test("the desktop app on a Linux without a keyring keeps the key in a file only you can read, as the command line does", async (t) => {
  t.after(() => keepKeysFor(undefined));
  keepKeysFor({});
  const home = path.join(testDir(t), "home");
  const keys = fileKeys(home, "linux");
  const key = await keys.create();
  await keys.keep(key, { id: "d1", name: "Anna's laptop", fingerprint: "f" });
  assert.equal(typeof JSON.parse(readFileSync(homePaths(home).device, "utf8")).privateKey, "object");
  assert.equal(statSync(homePaths(home).device).mode & 0o777, 0o600);
  assert.equal(await (await keys.load())?.key.publicKey(), await key.publicKey());
  assert.equal(keyKeptBy(), "file");
});

test("a plain key is reset when the system store is required, but a sealed key is kept when access fails", async (t) => {
  t.after(() => keepKeysFor(undefined));
  const { dir, door, home } = await pairedProgram(t);
  writeFileSync(homePaths(home).remembered, "c2VjcmV0\n", { mode: 0o600 });
  keepKeysFor({ store: standInStore("keychain") });
  const { page } = await serving(t, home, dir);
  assert.deepEqual(await (await page("/program/status")).json(), { paired: false, keyLost: true, remember: null });
  for (const f of [homePaths(home).device, homePaths(home).frontDoor, homePaths(home).remembered]) assert.ok(!existsSync(f), f);
  const paired = await page("/program/pair", { method: "POST", body: JSON.stringify({ link: door.pairingLink(), name: "Anna's Mac" }) });
  assert.equal(paired.status, 201);
  const status = await (await page("/program/status")).json();
  assert.equal(status.paired, true);
  assert.equal(status.key, "keychain");
  assert.equal(status.keyFile, undefined);
  const other = standInStore("keychain");
  keepKeysFor({ store: { ...other, seal: async (text) => Buffer.from(`other:${text}`), open: async (sealed) => sealed.toString().startsWith("other:") ? sealed.toString().slice(6) : other.open(Buffer.alloc(0)) } });
  assert.deepEqual(await (await page("/program/status")).json(), { paired: false, keyShut: true, remember: null });
  assert.ok(existsSync(homePaths(home).device));
  const statusBefore = readFileSync(homePaths(home).device);
  const automatic = await page("/program/unpaired", { method: "POST", body: "{}" });
  assert.equal(automatic.ok, false);
  assert.deepEqual(readFileSync(homePaths(home).device), statusBefore);
  const explicit = await page("/program/unpaired", { method: "POST", body: JSON.stringify({ asked: true }) });
  assert.equal(explicit.status, 200);
  assert.ok(!existsSync(homePaths(home).device));
  assert.ok(!existsSync(homePaths(home).frontDoor));
});

test("a store that is not there yet, or opens nothing now, forgets nothing: the program says so and opens the key once the store does", async (t) => {
  t.after(() => keepKeysFor(undefined));
  const { dir, door, home } = await pairedProgram(t);
  keepKeysFor({ store: standInStore("keyring") });
  const { page } = await serving(t, home, dir);
  const pairing = await page("/program/pair", { method: "POST", body: JSON.stringify({ link: door.pairingLink(), name: "Anna's laptop" }) });
  assert.equal(pairing.status, 201);
  writeFileSync(homePaths(home).remembered, "c2VjcmV0\n", { mode: 0o600 });
  const kept = [homePaths(home).device, homePaths(home).frontDoor, homePaths(home).remembered].map((f) => readFileSync(f, "utf8"));
  keepKeysFor({});
  assert.deepEqual(await (await page("/program/status")).json(), { paired: false, keyShut: true, remember: null });
  await assert.rejects(fileKeys(home, "linux").load(), KeyShut);
  const fromCli = await cli("pair", door.pairingLink(), "--home", home, "--name", "Anna's laptop");
  assert.notEqual(fromCli.code, 0);
  assert.deepEqual([homePaths(home).device, homePaths(home).frontDoor, homePaths(home).remembered].map((f) => readFileSync(f, "utf8")), kept);
  const over = await page("/program/pair", { method: "POST", body: JSON.stringify({ link: door.pairingLink(), name: "Anna's laptop" }) });
  assert.equal(over.status, 400);
  assert.match((await over.json()).error, /does not open now/);
  keepKeysFor({ store: { kind: "keyring", seal: async () => { throw new Error("locked"); }, open: async () => { throw new Error("locked"); } } });
  assert.deepEqual(await (await page("/program/status")).json(), { paired: false, keyShut: true, remember: null });
  assert.deepEqual([homePaths(home).device, homePaths(home).frontDoor, homePaths(home).remembered].map((f) => readFileSync(f, "utf8")), kept);
  const real = standInStore("keyring");
  let refusals = 1;
  keepKeysFor({ store: { ...real, open: async (sealed) => (refusals-- > 0 ? Promise.reject(new Error("locked")) : real.open(sealed)) } });
  assert.equal((await (await page("/program/status")).json()).paired, true);
  assert.deepEqual([homePaths(home).device, homePaths(home).frontDoor, homePaths(home).remembered].map((f) => readFileSync(f, "utf8")), kept);
  keepKeysFor({ store: standInStore("keyring") });
  const status = await (await page("/program/status")).json();
  assert.equal(status.paired, true);
  assert.equal(status.device.name, "Anna's laptop");
});

test("a new pairing written while the store refused the old key is read immediately", async (t) => {
  t.after(() => keepKeysFor(undefined));
  const home = path.join(testDir(t), "home");
  prepareHome(home);
  writeFileSync(homePaths(home).device, `${JSON.stringify({ device: { id: "old" }, sealed: Buffer.from("another keychain's").toString("base64") })}\n`, { mode: 0o600 });
  let release!: () => void;
  const slow = new Promise<void>((r) => (release = r));
  keepKeysFor({ store: {
    kind: "keyring",
    seal: async (text) => Buffer.from(`sealed:${text}`),
    open: async (sealed) => {
      const text = sealed.toString();
      if (text.startsWith("sealed:")) return text.slice("sealed:".length);
      await slow;
      throw new Error("not this keychain's");
    },
  } });
  const reading = fileKeys(home, "linux").load();
  const jwk = generateKeyPairSync("ed25519").privateKey.export({ format: "jwk" });
  const fresh = `${JSON.stringify({ device: { id: "new" }, sealed: Buffer.from(`sealed:${JSON.stringify(jwk)}`).toString("base64") })}\n`;
  writeFileSync(homePaths(home).device, fresh, { mode: 0o600 });
  release();
  assert.equal((await reading)?.device.id, "new", "the new key is read instead");
  assert.equal(readFileSync(homePaths(home).device, "utf8"), fresh);
});

test("pair <link> pins the certificate, keeps the key where only its owner reads it, and never prints the code", async (t) => {
  const { door, home, paired } = await pairedProgram(t);
  assert.equal(paired.stdout, `Paired as “Anna's Mac” with the front door at ${door.address}.\n`);
  assert.doesNotMatch(paired.stdout + paired.stderr, new RegExp(`${PAIRING_CODE}|${door.fingerprint}`));
  assert.equal(statSync(home).mode & 0o777, 0o700);
  assert.equal(statSync(homePaths(home).device).mode & 0o777, 0o600);
  assert.deepEqual(JSON.parse(readFileSync(homePaths(home).frontDoor, "utf8")), { address: door.address, certificate: door.fingerprint });
  assert.equal(door.devices[0]!.name, "Anna's Mac");

  const status = await cli("status", "--home", home);
  assert.equal(status.code, 0, status.stderr);
  assert.match(status.stdout, /^Paired as “Anna's Mac” with the front door at https:\/\/127\.0\.0\.1:\d+\.\nThe supervisor 0\.0\.0 runs, since .+\.\nConnection engine: running since .+, 0 restarts, version 0\.1\.0\nAssistant engine: waiting to restart since .+, 2 restarts, version 0\.2\.0, last stop: It exited with code 1\.\n$/);
});

test("a front door that shows another certificate than the link's gets nothing, not even the pairing request", async (t) => {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir);
  t.after(() => door.close());
  const other = door.pairingLink().replace(door.fingerprint, "0".repeat(64));
  const paired = await cli("pair", other, "--home", path.join(dir, "home"));
  assert.equal(paired.code, 1);
  assert.match(paired.stderr, /shows another certificate than the one in the pairing link, so nothing was sent/);
  assert.equal(door.engine.seen.length, 0);
  const status = await cli("status", "--home", path.join(dir, "home"));
  assert.equal(status.code, 3);
  assert.match(status.stderr, /not paired yet/);
});

test("the page the program serves knows it, and its requests are signed by the program with the front door's Host", async (t) => {
  const { dir, door, home } = await pairedProgram(t);
  const { page } = await serving(t, home, dir);
  const index = await (await page("/", { session: false })).text();
  assert.match(index, /<meta name="yourcanvas-client" content="program">/);

  const status = await (await page("/program/status")).json();
  assert.equal(status.paired, true);
  assert.equal(status.device.name, "Anna's Mac");
  const accounts = await page("/accounts");
  assert.equal(accounts.status, 200);
  assert.equal((await accounts.json())[0].id, "acc-1");
  const state = await (await page("/supervisor/state")).json();
  assert.equal(state.connectionEngine.state, "running");
  const passed = door.engine.seen.find((s) => s.url === "/accounts")!;
  assert.equal(passed.device, door.devices[0]!.id, "signed by the program's own device");
  assert.equal(passed.headers.host, `127.0.0.1:${door.port}`);
  assert.equal(passed.headers.origin, undefined);
  assert.equal(passed.headers["yc-session"], undefined, "the page's session stays with the program");
});

test("a home out of reach comes to the page as no answer, not as the program's refusal, so the page says it cannot reach the home", async (t) => {
  const { dir, door, home } = await pairedProgram(t);
  const { served, session } = await serving(t, home, dir);
  const sender = programSender(session, (target, init) => fetch(`http://127.0.0.1:${served.port}${target}`, init));
  assert.equal((await sender.send("GET", "/accounts")).status, 200);
  assert.equal((await sender.send("GET", "/no-such-route")).status, 404);
  await door.close();
  const error = await sender.send("GET", "/accounts").then(() => undefined, (e: unknown) => e);
  assert.ok(error instanceof FrontDoorError && unreachable(error), String(error));
  assert.equal((await sender.send("GET", "/program/status")).status, 200);
});

test("only the person's own page gets in: its Host, its Origin, its session", async (t) => {
  const { dir, door, home } = await pairedProgram(t);
  const { page, served } = await serving(t, home, dir);
  const before = door.engine.seen.length;
  const refused = async (res: Response, status: number, words: RegExp) => {
    assert.equal(res.status, status);
    assert.match((await res.json()).error, words);
  };
  await refused(await page("/accounts", { session: false }), 401, /address the client program printed/);
  await refused(await page("/accounts", { headers: { "yc-session": "not-it" } }), 401, /address the client program printed/);
  await refused(await page("/actions/act-1/approve", { method: "POST", session: false, body: JSON.stringify({ fields: "x" }) }), 401, /address the client program printed/);
  await refused(await page("/pairing-codes", { method: "POST", session: false }), 401, /address the client program printed/);
  await refused(await page("/accounts", { headers: { origin: "http://127.0.0.1:8080" } }), 403, /only its own page/);
  await refused(await page("/actions/act-1/deny", { method: "POST", headers: { origin: "https://elsewhere.example" } }), 403, /only its own page/);
  const rebound = await new Promise<number>((resolve) => http.get({ host: "127.0.0.1", port: served.port, path: "/", headers: { host: `rebound.example:${served.port}` } }, (r) => (r.resume(), resolve(r.statusCode!))));
  assert.equal(rebound, 421);
  await refused(await page("/supervisor/pair", { method: "POST", body: "{}" }), 404, /pairs through the client program/);
  assert.equal(door.engine.seen.length, before, "nothing reached the front door");
  assert.equal((await page(`/accounts`, { headers: { origin: `http://localhost:${served.port}` } })).status, 200);
});

test("setting up this Mac is the desktop app's only, and the page's: the routes need its session; the command line's program offers none", async (t) => {
  const { dir, home } = await pairedProgram(t);
  const { page } = await serving(t, home, dir);
  for (const [target, method] of [["/program/host", "GET"], ["/program/install", "POST"], ["/program/uninstall", "POST"]] as const) {
    const res = await page(target, { method, session: false, body: method === "POST" ? "{}" : undefined });
    assert.equal(res.status, 401, target);
    assert.equal((await page(target, { method, headers: { origin: "https://elsewhere.example" }, body: method === "POST" ? "{}" : undefined })).status, 403, target);
  }
  assert.deepEqual(await (await page("/program/host")).json(), { kind: "none", why: "elsewhere", removable: false });
  assert.deepEqual(await (await page("/program/update/check", { method: "POST", body: "{}" })).json(), { outcome: "unavailable" }, "a program that does not update itself does not look");
  const install = await page("/program/install", { method: "POST", body: "{}" });
  assert.equal(install.status, 409);
  assert.match((await install.json()).error, /does not set up the computer it runs on/);
  assert.equal((await page("/program/uninstall", { method: "POST", body: JSON.stringify({ data: false }) })).status, 409);
});

test("updating through the program: the app's own update to a newer release, or, once the app is that release, this Mac's takeover; the page's session only", async (t) => {
  const { dir, home } = await pairedProgram(t);
  const started: string[] = [];
  const asked: string[] = [];
  let pending: string | undefined;
  let newest: string | undefined;
  let waits = false;
  let looks = 0;
  const appUpdate = {
    version: "0.0.11", state: () => ({ kind: "none" as const }), newest: () => newest, download: () => newest && `https://example.test/yourcanvas-${newest}-mac-arm64.dmg`, urgent: () => newest === "0.0.14", look: async () => (looks++, "ok" as const), finishing: () => undefined,
    start: async (v: string) => (started.push(v), { kind: "running" as const, version: v, step: "fetch" as const, app: 1, home: 0, have: 0 }),
    finish: async () => {
      if (!waits) throw new Error("No update waits to be finished.");
      return { kind: "running" as const, version: "0.0.12", step: "home" as const, stage: "unpack" as const, app: 1, home: 1, have: 2 };
    },
  };
  const thisMac = {
    state: async () => ({ kind: "none" as const, why: "paired" as const, removable: true }), start: async () => { throw new Error("no"); }, remove: async () => {},
    homeFirst: async () => false, homeBytes: () => 0, canRestart: () => false, restart: async () => {}, homeGone: async () => false, notSetUp: async () => false, aroundAgain: async () => {}, pendingUpdate: async () => pending, update: async () => (asked.push(pending!), { kind: "running" as const, stage: "copy" as const, progress: 0, fetched: 0, download: 1, removable: false }),
  };
  const { page } = await serving(t, home, dir, undefined, undefined, { appUpdate, thisMac });
  assert.equal((await page("/program/update", { session: false })).status, 401);
  assert.equal((await page("/program/update", { method: "POST", headers: { origin: "https://elsewhere.example" }, body: "{}" })).status, 403);
  assert.deepEqual(await (await page("/program/update")).json(), { app: { version: "0.0.11", urgent: false, state: { kind: "none" } }, thisMac: null });
  assert.equal((await page("/program/update/check", { method: "POST", session: false, body: "{}" })).status, 401);
  assert.deepEqual([await (await page("/program/update/check", { method: "POST", body: "{}" })).json(), looks], [{ outcome: "ok" }, 1], "a look asked for now");
  newest = "0.0.13";
  assert.deepEqual((await (await page("/program/update")).json()).app, { version: "0.0.11", newest: "0.0.13", download: "https://example.test/yourcanvas-0.0.13-mac-arm64.dmg", urgent: false, state: { kind: "none" } }, "a newer release the app's own look found, and its file to download by hand");
  newest = "0.0.14";
  assert.equal((await (await page("/program/update")).json()).app.urgent, true, "marked urgent in its list");
  newest = undefined;
  pending = "0.0.11";
  assert.deepEqual((await (await page("/program/update")).json()).thisMac, { version: "0.0.11", state: { kind: "none", why: "paired", removable: true } }, "a takeover still to do, with how it stands");
  pending = undefined;
  const app = await page("/program/update", { method: "POST", body: JSON.stringify({ version: "0.0.12" }) });
  assert.equal(app.status, 202);
  assert.deepEqual(started, ["0.0.12"]);
  pending = "0.0.11";
  assert.equal((await page("/program/update", { method: "POST", body: JSON.stringify({ version: "0.0.11" }) })).status, 202);
  assert.deepEqual(asked, ["0.0.11"]);
  const none = await page("/program/update", { method: "POST", body: JSON.stringify({ version: "0.0.10" }) });
  assert.equal(none.status, 409);
  assert.match((await none.json()).error, /does not update to that release/);
  const early = await page("/program/update/finish", { method: "POST", body: "{}" });
  assert.equal(early.status, 409);
  assert.match((await early.json()).error, /No update waits to be finished/);
  assert.equal((await page("/program/update/finish", { method: "POST", headers: { origin: "https://elsewhere.example" }, body: "{}" })).status, 403);
  waits = true;
  const finished = await page("/program/update/finish", { method: "POST", body: "{}" });
  assert.equal(finished.status, 202);
  assert.deepEqual(((await finished.json()) as { app: { stage: string } }).app.stage, "unpack");
});

test("a source's icon passes the program without a session, as an <img> asks, and unsigned to the front door; nothing else new does", async (t) => {
  const { dir, door, home } = await pairedProgram(t);
  const { page } = await serving(t, home, dir);
  const before = door.engine.seen.length;
  const v = STAND_IN_ICONS.reddit!.sha256;
  const icon = await page(`/supervisor/gallery/icon/reddit?v=${v}`, { session: false });
  assert.equal(icon.status, 200);
  assert.equal(icon.headers.get("content-type"), "image/png");
  assert.equal(icon.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.deepEqual(Buffer.from(await icon.arrayBuffer()), Buffer.from(STAND_IN_ICONS.reddit!.png, "base64"));
  assert.equal((await page(`/supervisor/gallery/icon/reddit?v=${"0".repeat(64)}`, { session: false })).status, 404, "the front door's own answer");
  assert.equal(door.engine.seen.length, before, "passed on unsigned");
  for (const [target, method] of [["/supervisor/gallery/index", "GET"], [`/supervisor/gallery/icon/reddit?v=${v}`, "POST"], [`/supervisor/gallery/icon/../likes`, "GET"], [`/supervisor/gallery/icon/%2e%2e/likes`, "GET"]] as const) {
    const res = await page(target, { method, session: false });
    assert.equal(res.status, 401, `${method} ${target}`);
  }
  assert.equal(door.engine.seen.length, before, "nothing reached the front door");
});

test("the engine's view files never pass the program: their code would run in the page's origin", async (t) => {
  const { dir, door, home } = await pairedProgram(t);
  const { page } = await serving(t, home, dir);
  const before = door.engine.seen.length;
  for (const target of ["/view/view.js", "/view/novnc/core/rfb.js"]) {
    assert.equal((await page(target, { session: false })).status, 401, `${target} without the session`);
    const res = await page(target);
    assert.equal(res.status, 404, `${target} with the session`);
    assert.doesNotMatch(await res.text(), /openView/);
  }
  assert.equal(door.engine.seen.length, before, "nothing reached the front door");
});

test("the page approves through the program, which signs only the action's own fields, after checking them", async (t) => {
  const { dir, door, home } = await pairedProgram(t);
  const { page } = await serving(t, home, dir);
  const action = await (await page("/actions/act-1")).json();
  const other = await page("/actions/act-1/approve", { method: "POST", body: JSON.stringify({ fields: action.fields.replace("send", "sendx") }) });
  assert.equal(other.status, 409);
  assert.match((await other.json()).error, /not the fields of this action/);
  assert.equal(door.engine.seen.some((s) => s.url.endsWith("/approve")), false);
  const approved = await page("/actions/act-1/approve", { method: "POST", body: JSON.stringify({ fields: action.fields }) });
  assert.equal(approved.status, 200, await approved.clone().text());
  assert.equal((await approved.json()).status, "running");
  assert.equal(door.engine.actions[0]!.approvedBy, door.devices[0]!.id);
});

test("the page puts an action on Without asking through the program, which signs only this action's grant as the engine makes it", async (t) => {
  const { dir, door, home } = await pairedProgram(t);
  const { page } = await serving(t, home, dir);
  const at = "/accounts/acc-1/operations/send";
  const { fields } = await (await page(`${at}/grant`)).json();
  const put = (body: unknown, path = at) => page(path, { method: "PUT", body: JSON.stringify(body) });
  const bad: Array<[unknown, RegExp]> = [
    [{ mode: "free" }, /names the grant's fields/],
    [{ mode: "free", fields: fields.replace('"mode":"free"', '"mode":"ask"') }, /not the fields of a standing grant/],
    [{ mode: "free", fields: fields.replace("d".repeat(64), "e".repeat(64)) }, /as it stands now/],
  ];
  for (const [body, why] of bad) {
    const refused = await put(body);
    assert.ok(refused.status >= 400, JSON.stringify(body));
    assert.match((await refused.json()).error, why);
  }
  const elsewhere = await put({ mode: "free", fields }, "/accounts/acc-1/operations/inbox");
  assert.match((await elsewhere.json()).error, /not this action's fields/);
  assert.equal(door.engine.switches.length, 0, "nothing reached the front door");
  const granted = await put({ mode: "free", fields, signature: "the page's" });
  assert.equal(granted.status, 200, await granted.clone().text());
  assert.deepEqual(await granted.json(), { account: "acc-1", operation: "send", on: true, mode: "free" });
  assert.equal((await put({ on: false })).status, 200);
});

test("an event stream passes through the program as it comes", async (t) => {
  const { dir, door, home } = await pairedProgram(t);
  const { page } = await serving(t, home, dir);
  const res = await page("/events");
  assert.equal(res.headers.get("content-type"), "text/event-stream");
  const reader = res.body!.getReader();
  const decoder = new TextDecoder();
  let text = decoder.decode((await reader.read()).value);
  door.engine.emit("action pending", { id: "act-1", account: "acc-1", operation: "send" });
  while (!text.includes("action pending")) text += decoder.decode((await reader.read()).value);
  assert.match(text, /event: action pending\ndata: \{"id":"act-1"/);
  await reader.cancel();
});

test("the sign-in view's WebSocket opens from the page's own origin, to the front door with its Host and no Origin", async (t) => {
  const { dir, door, home } = await pairedProgram(t);
  const { page, served } = await serving(t, home, dir);
  const view = await (await page("/sign-ins/sign-1/view", { method: "POST" })).json();

  const greeting = Buffer.from("RFB 003.008\n");
  const ours = Buffer.concat([Buffer.from([0x82, 0x80 | greeting.length, 0, 0, 0, 0]), greeting]);
  const upgrade = (origin: string | undefined, socketPath: string) => new Promise<{ status: string; through?: boolean }>((resolve) => {
    const socket = net.connect(served.port, "127.0.0.1", () => {
      socket.write([`GET ${socketPath} HTTP/1.1`, `Host: 127.0.0.1:${served.port}`, ...(origin ? [`Origin: ${origin}`] : []),
        "Upgrade: websocket", "Connection: Upgrade", "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==", "Sec-WebSocket-Version: 13",
        "Sec-WebSocket-Protocol: binary", "", ""].join("\r\n"));
    });
    let got = Buffer.alloc(0);
    let answered = false;
    const status = () => got.toString("latin1").split("\r\n")[0] ?? "";
    socket.on("data", (d: Buffer) => {
      got = Buffer.concat([got, d]);
      if (!got.includes("\r\n\r\n")) return;
      if (!status().includes("101")) return (socket.destroy(), resolve({ status: status() }));
      if (got.includes(Buffer.from([0x82, 2, 1, 1]))) return (socket.destroy(), resolve({ status: status(), through: true }));
      if (got.includes(greeting) && !answered) (answered = true, socket.write(ours));
    });
    socket.on("close", () => resolve({ status: status() }));
  });
  assert.match((await upgrade(undefined, view.socket)).status, /403/);
  assert.match((await upgrade("http://127.0.0.1:8080", view.socket)).status, /403/);
  const opened = await upgrade(`http://127.0.0.1:${served.port}`, view.socket);
  assert.match(opened.status, /101/);
  assert.equal(opened.through, true);
  const reached = door.engine.seen.filter((s) => s.url.startsWith("/view-socket/"));
  assert.equal(reached.length, 1, "the refused ones never reached the front door");
  assert.equal(reached[0]!.headers.host, `127.0.0.1:${door.port}`);
  assert.equal(reached[0]!.headers.origin, undefined);
  assert.equal(reached[0]!.headers["sec-websocket-protocol"], "binary");
});

test("stopping the program ends an open sign-in view's WebSocket, so it never waits on a page that keeps one open", async (t) => {
  const { dir, home } = await pairedProgram(t);
  const { page, served } = await serving(t, home, dir);
  const view = await (await page("/sign-ins/sign-1/view", { method: "POST" })).json();
  const socket = net.connect(served.port, "127.0.0.1", () => {
    socket.write([`GET ${view.socket} HTTP/1.1`, `Host: 127.0.0.1:${served.port}`, `Origin: http://127.0.0.1:${served.port}`,
      "Upgrade: websocket", "Connection: Upgrade", "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==", "Sec-WebSocket-Version: 13", "", ""].join("\r\n"));
  });
  const closed = new Promise((resolve) => socket.on("close", resolve));
  await new Promise<void>((resolve) => socket.once("data", (d) => (assert.match(String(d), /101/), resolve())));
  const stopped = await Promise.race([served.close().then(() => "stopped"), new Promise((r) => setTimeout(() => r("still waiting"), 2_000))]);
  assert.equal(stopped, "stopped");
  await closed;
});

function standInNotices() {
  const posted: { notice: Notice; opening: string }[] = [];
  let asked = 0;
  const sender: NoticeSender = { ask: async () => void asked++, post: async (notice, opening) => void posted.push({ notice, opening }) };
  return { sender, posted, asked: () => asked };
}

test("the program posts notices from both streams itself once the person switched them on, opening the client on the matter", async (t) => {
  const { dir, door, home } = await pairedProgram(t);
  const notices = standInNotices();
  const { served, page } = await serving(t, home, dir, notices.sender);
  assert.deepEqual(await (await page("/program/notices")).json(), { system: true, on: false }, "off until the person switches them on");
  door.engine.emit("action pending", { id: "act-1", account: "acc-1", operation: "send" });

  const on = await page("/program/notices", { method: "PUT", body: JSON.stringify({ on: true }) });
  assert.deepEqual(await on.json(), { system: true, on: true });
  assert.equal(notices.asked(), 1, "the system asks the person when they switch them on");
  assert.equal(statSync(homePaths(home).notices).mode & 0o777, 0o600);
  await until(() => door.engine.seen.filter((s) => s.url === "/events").length > 0);
  door.engine.emit("action pending", { id: "act-1", account: "acc-1", operation: "send" });
  await until(() => notices.posted.length === 1);
  assert.deepEqual(notices.posted[0], {
    notice: { tag: "action:act-1", title: "Waiting for your approval", body: "Send an email, on anna@webmail.test.", place: "#/approvals/act-1" },
    opening: `http://127.0.0.1:${served.port}/#/approvals/act-1`,
  });
  await until(() => {
    door.assistantEvent({ id: "run finished:7", type: "run finished", at: Date.now(), data: { run: 7, task: "morning mail", outcome: { kind: "harness error" } } });
    return notices.posted.length > 1;
  });
  assert.equal(notices.posted[1]!.notice.title, "A run failed");

  await page("/program/notices", { method: "PUT", body: JSON.stringify({ lang: "nl" }) });
  door.engine.emit("action pending", { id: "act-nl", account: "acc-1", operation: "send" });
  await until(() => notices.posted.some((p) => p.notice.tag === "action:act-nl"));
  assert.equal(notices.posted.find((p) => p.notice.tag === "action:act-nl")!.notice.title, "Wacht op je goedkeuring");

  await page("/program/notices", { method: "PUT", body: JSON.stringify({ on: false }) });
  await new Promise((r) => setTimeout(r, 100));
  const before = notices.posted.length;
  door.engine.emit("action pending", { id: "act-2", account: "acc-1", operation: "send" });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(notices.posted.length, before);
});

test("without the system's notices (Linux, or no helper built) the program posts none and says so", async (t) => {
  const { dir, home } = await pairedProgram(t);
  const { page } = await serving(t, home, dir);
  assert.deepEqual(await (await page("/program/notices")).json(), { system: false, on: false });
  const on = await page("/program/notices", { method: "PUT", body: JSON.stringify({ on: true }) });
  assert.equal(on.status, 409);
  assert.match((await on.json()).error, /this page's own notifications/);
  assert.equal(systemNotices("linux"), undefined);
  assert.equal(systemNotices("darwin", path.join(dir, "not-built.app")), undefined);
});

test("Start at login: the page reads and sets the system's login item the menu bar's menu sets; without one it is not offered", async (t) => {
  const { dir, home } = await pairedProgram(t);
  let on = false;
  const { page } = await serving(t, home, dir, undefined, undefined, { login: { on: () => on, set: (v) => void (on = v) } });
  assert.deepEqual(await (await page("/program/login")).json(), { offered: true, on: false });
  on = true;
  assert.deepEqual(await (await page("/program/login")).json(), { offered: true, on: true }, "switched elsewhere: the page reads it");
  const off = await page("/program/login", { method: "PUT", body: JSON.stringify({ on: false }) });
  assert.deepEqual(await off.json(), { offered: true, on: false });
  assert.equal(on, false);
  assert.equal((await page("/program/login", { method: "PUT", body: JSON.stringify({ on: "yes" }) })).status, 400);
  assert.equal((await page("/program/login", { session: false })).status, 401, "only the program's own page");

  const elsewhere = await serving(t, home, path.join(dir, "elsewhere"));
  assert.deepEqual(await (await elsewhere.page("/program/login")).json(), { offered: false, on: false });
  assert.equal((await elsewhere.page("/program/login", { method: "PUT", body: JSON.stringify({ on: true }) })).status, 409);
});

test("Keep in Dock: the page reads and sets what the menu bar's menu sets; without a Dock it is not offered", async (t) => {
  const { dir, home } = await pairedProgram(t);
  let on = false;
  const { page } = await serving(t, home, dir, undefined, undefined, { dock: { on: () => on, set: (v) => void (on = v) } });
  assert.deepEqual(await (await page("/program/dock")).json(), { offered: true, on: false });
  const set = await page("/program/dock", { method: "PUT", body: JSON.stringify({ on: true }) });
  assert.deepEqual(await set.json(), { offered: true, on: true });
  assert.equal(on, true);
  assert.deepEqual(await (await page("/program/login")).json(), { offered: false, on: false }, "each its own");
  assert.equal((await page("/program/dock", { method: "PUT", body: JSON.stringify({ on: 1 }) })).status, 400);
  assert.equal((await page("/program/dock", { session: false })).status, 401, "only the program's own page");

  const elsewhere = await serving(t, home, path.join(dir, "elsewhere"));
  assert.deepEqual(await (await elsewhere.page("/program/dock")).json(), { offered: false, on: false });
  assert.equal((await elsewhere.page("/program/dock", { method: "PUT", body: JSON.stringify({ on: true }) })).status, 409);
});

test("Remember on this device: the program asks for the secret with the password, keeps it sealed by the system's store, and the page never sees it", async (t) => {
  const { dir, door, home } = await pairedProgram(t);
  const { page } = await serving(t, home, dir, undefined, standInStore());
  const post = (target: string, body?: unknown) => page(target, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
  assert.equal((await (await page("/program/status")).json()).remember, "keychain");
  door.encryption.turnOn("correct horse");

  const direct = await post("/supervisor/encryption/remember", { password: "correct horse" });
  assert.equal(direct.status, 403);
  assert.equal(door.engine.seen.filter((s) => s.url === "/supervisor/encryption/remember").length, 0);
  assert.equal(door.encryption.state.rememberers.size, 0);

  const wrong = await post("/program/remember", { password: "not it" });
  assert.equal(wrong.status, 403);
  assert.deepEqual(await wrong.json(), { code: "password wrong" });
  assert.equal(existsSync(homePaths(home).remembered), false);

  const kept = await post("/program/remember", { password: "correct horse" });
  assert.equal(kept.status, 200);
  const said = await kept.text();
  assert.equal(said, "{}", "the secret stays with the program");
  const device = door.devices[0]!.id;
  const secret = door.encryption.state.rememberers.get(device)!;
  assert.match(secret, /^[A-Za-z0-9_-]{43}$/);
  const file = readFileSync(homePaths(home).remembered, "utf8");
  assert.doesNotMatch(file, new RegExp(secret), "sealed, not in the clear");
  assert.equal(statSync(homePaths(home).remembered).mode & 0o777, 0o600);
  assert.deepEqual((await (await page("/supervisor/state")).json()).remembered, [device]);

  door.restart();
  door.encryption.state.startingMs = 0;
  const unlocked = await post("/program/unlock");
  assert.equal(unlocked.status, 200);
  assert.deepEqual(await unlocked.json(), { lock: "unlocked" });
  assert.equal(door.encryption.lock(), "unlocked");
  const sent = door.engine.seen.filter((s) => s.url === "/supervisor/unlock");
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.device, device, "signed by this device: the secret opens only its own envelope");
});

test("a secret the home server no longer takes is forgotten, and the page is told to ask the password", async (t) => {
  const { dir, door, home } = await pairedProgram(t);
  const { page } = await serving(t, home, dir, undefined, standInStore());
  const post = (target: string, body?: unknown) => page(target, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
  door.encryption.turnOn("correct horse");
  assert.equal((await post("/program/remember", { password: "correct horse" })).status, 200);
  door.encryption.state.rememberers.clear();
  door.restart();
  const refused = await post("/program/unlock");
  assert.equal(refused.status, 403);
  assert.deepEqual(await refused.json(), { code: "not remembered" });
  assert.equal(existsSync(homePaths(home).remembered), false);
  assert.equal(door.encryption.lock(), "locked");
  const nothing = await post("/program/unlock");
  assert.equal(nothing.status, 404, "nothing kept: nothing sent");
  assert.equal(door.engine.seen.filter((s) => s.url === "/supervisor/unlock").length, 1);
});

test("forgetting this device's secret takes no password: the program asks with an empty body and forgets it too, also when the home server had forgotten it", async (t) => {
  const { dir, door, home } = await pairedProgram(t);
  const { page } = await serving(t, home, dir, undefined, standInStore());
  const post = (target: string, body?: unknown) => page(target, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
  door.encryption.turnOn("correct horse");
  assert.equal((await post("/program/remember", { password: "correct horse" })).status, 200);
  const device = door.devices[0]!.id;
  const forgot = await post("/program/forget");
  assert.equal(forgot.status, 200);
  assert.equal(existsSync(homePaths(home).remembered), false);
  assert.equal(door.encryption.state.rememberers.has(device), false);
  assert.equal((await post("/program/remember", { password: "correct horse" })).status, 200);
  door.encryption.state.rememberers.clear();
  assert.equal((await post("/program/forget")).status, 200);
  assert.equal(existsSync(homePaths(home).remembered), false);
  assert.equal(door.engine.seen.filter((s) => s.url === "/supervisor/encryption/forget").length, 2, "each asked of the home server, with no field");
});

test("a device told it is no longer paired: the program asks the front door itself, and only once refused there removes its device key, the front door and its remembered secret", async (t) => {
  const { dir, door, home } = await pairedProgram(t);
  const { page } = await serving(t, home, dir, undefined, standInStore());
  const post = (target: string, body?: unknown) => page(target, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
  door.encryption.turnOn("correct horse");
  assert.equal((await post("/program/remember", { password: "correct horse" })).status, 200);
  const kept = [homePaths(home).device, homePaths(home).frontDoor, homePaths(home).remembered];
  const still = await post("/program/unpaired");
  assert.equal(still.status, 409);
  assert.deepEqual(await still.json(), { error: "This device is still paired with your home." });
  for (const file of kept) assert.equal(existsSync(file), true, file);

  door.revoke(door.devices[0]!.id);
  const gone = await post("/program/unpaired");
  assert.equal(gone.status, 200);
  for (const file of kept) assert.equal(existsSync(file), false, file);
  assert.deepEqual(await (await page("/program/status")).json(), { paired: false, remember: "keychain" });
  assert.equal((await post("/program/unpaired")).status, 200);
});

test("a device the host no longer knows (its device list erased) is no longer paired either: the program removes what it kept", async (t) => {
  const { dir, door, home } = await pairedProgram(t);
  const { page } = await serving(t, home, dir);
  door.devices.splice(0);
  const gone = await page("/program/unpaired", { method: "POST" });
  assert.equal(gone.status, 200);
  assert.equal(existsSync(homePaths(home).device), false);
  assert.deepEqual(await (await page("/program/status")).json(), { paired: false, remember: null });
});

test("another certificate at the home's address (a home set up anew there, another one, or someone in between) is only out of reach: the program forgets nothing, even when the page asks", async (t) => {
  const { dir, door, home } = await pairedProgram(t);
  const { page } = await serving(t, home, dir);
  const file = homePaths(home).frontDoor;
  const kept = [homePaths(home).device, file];
  writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), certificate: "0".repeat(64) }));
  const answer = await page("/accounts");
  assert.equal(answer.headers.has("yc-unreachable"), true, "no answer, not a refusal");
  assert.notEqual((await answer.json()).code, "device not paired");
  const asked = await page("/program/unpaired", { method: "POST" });
  assert.notEqual(asked.status, 200);
  for (const f of kept) assert.equal(existsSync(f), true, f);
  assert.equal((await (await page("/program/status")).json()).paired, true);
  assert.equal(door.devices.length, 1);
  assert.equal((await page("/program/unpaired", { method: "POST", body: JSON.stringify({ asked: true }) })).status, 200);
  for (const f of kept) assert.equal(existsSync(f), false, f);
  assert.equal((await (await page("/program/status")).json()).paired, false);
});

test("without the system's protected store (the command line, basic_text) the program offers no remembering", async (t) => {
  const { dir, door, home } = await pairedProgram(t);
  const { page } = await serving(t, home, dir);
  door.encryption.turnOn("correct horse");
  assert.equal((await (await page("/program/status")).json()).remember, null);
  for (const route of ["/program/remember", "/program/unlock", "/program/forget"]) {
    const refused = await page(route, { method: "POST", body: JSON.stringify({ password: "correct horse" }) });
    assert.equal(refused.status, 409, route);
  }
  assert.equal(door.encryption.state.rememberers.size, 0);
});

test("the app's log reaches the page through the program, its last 200 lines scrubbed, with the platform; only with the page's session", async (t) => {
  const { dir, home } = await pairedProgram(t);
  const lines = Array.from({ length: 230 }, (_, i) => `2026-12-08T08:00:00.000Z Line ${i}.`);
  lines.push(`2026-12-08T08:02:11.913Z Paired as “Anna's Mac” with the front door at https://192.168.1.20:8443.`);
  lines.push(`2026-12-08T08:02:12.000Z Wrote /Users/anna/Library/x as Anna's Mac, open at http://127.0.0.1:5199/#session=abcdef0123456789abcdef0123456789.`);
  writeFileSync(homePaths(home).log, `${lines.join("\n")}\n`);
  const { page } = await serving(t, home, dir);
  assert.equal((await page("/program/log", { session: false })).status, 401);
  const log = await (await page("/program/log")).json();
  assert.deepEqual([log.platform, log.arch, log.lines.length], [process.platform, process.arch, 200]);
  assert.equal(log.lines.at(-2), "2026-12-08T08:02:11.913Z Paired as “[name]” with the front door at https://[address]:8443.");
  assert.ok(!log.lines.at(-1).includes("Anna") && !log.lines.at(-1).includes("abcdef0123") && log.lines.at(-1).includes("/Users/[name]/Library"), log.lines.at(-1));
});
