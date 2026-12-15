import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { homedir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { cryptoKeySigner, signatureHeaders } from "@yourcanvas/protocol/signing";
import { keepKeysFor } from "../src/program/file-keys.ts";
import { homePaths } from "../src/program/home.ts";
import { paired } from "../src/program/paired.ts";
import { standInStore } from "../src/program/remembered.ts";
import { serveClient } from "../src/program/serve.ts";
import { supervisorSocket } from "@yourcanvas/protocol/socket-folder";
import { pairAtStart, machineReporter, sayThisMachine, supervisorHome, windowsAddresses } from "../src/program/supervisor.ts";
import { testDir } from "./support/dir.ts";
import { standInConnectionEngine } from "./stand-ins/connection-engine.ts";
import { PAIRING_CODE, standInFrontDoor } from "./stand-ins/front-door.ts";
import { standInSupervisorSocket } from "./stand-ins/supervisor-socket.ts";

async function unpaired(t: TestContext) {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir);
  t.after(() => door.close());
  const lines: string[] = [];
  return { dir, door, home: path.join(dir, "home"), supervisor: path.join(dir, "supervisor"), lines, log: (l: string) => void lines.push(l) };
}

async function socket(t: TestContext, home: string, answer: Parameters<typeof standInSupervisorSocket>[1]) {
  const s = await standInSupervisorSocket(home, answer);
  t.after(() => s.close());
  return s;
}

test("the supervisor's home is where the supervisor keeps it by default, per platform", () => {
  assert.equal(supervisorHome("darwin", {}), path.join(homedir(), "Library", "Application Support", "yourcanvas-supervisor"));
  assert.equal(supervisorHome("linux", { XDG_DATA_HOME: "/data" }), path.join("/data", "yourcanvas-supervisor"));
  assert.equal(supervisorHome("linux", {}), path.join(homedir(), ".local", "share", "yourcanvas-supervisor"));
});

test("a program that is not paired pairs with the supervisor that answers on this computer, under the computer's name", async (t) => {
  const { door, home, supervisor, lines, log } = await unpaired(t);
  const s = await socket(t, supervisor, () => ({ ok: true, answer: door.pairingLink() }));
  assert.equal(await pairAtStart({ home, supervisorHome: supervisor, name: "Anna's Mac", log }), "paired");
  assert.deepEqual(s.asked, ["pairing-link"]);
  const kept = (await paired(home))!;
  assert.equal(kept.device.name, "Anna's Mac");
  assert.equal(door.devices[0]!.name, "Anna's Mac");
  assert.deepEqual(JSON.parse(readFileSync(homePaths(home).frontDoor, "utf8")), { address: door.address, certificate: door.fingerprint, ownHome: true }, "marked as this computer's own home");
  assert.doesNotMatch(lines.join("\n"), new RegExp(`${PAIRING_CODE}|${door.fingerprint}|#code=`), "never the link or its code");
});

test("a program already paired asks no supervisor", async (t) => {
  const { door, home, supervisor, log } = await unpaired(t);
  const s = await socket(t, supervisor, () => ({ ok: true, answer: door.pairingLink() }));
  assert.equal(await pairAtStart({ home, supervisorHome: supervisor, name: "Anna's Mac", log }), "paired");
  assert.equal(await pairAtStart({ home, supervisorHome: supervisor, name: "Anna's Mac", log }), undefined);
  assert.equal(s.asked.length, 1);
  assert.equal(door.devices.length, 1);
});

test("a program whose kept key the system's store does not open now asks no supervisor, so pairing does not write over the key", async (t) => {
  t.after(() => keepKeysFor(undefined));
  const { door, home, supervisor, log } = await unpaired(t);
  const s = await socket(t, supervisor, () => ({ ok: true, answer: door.pairingLink() }));
  keepKeysFor({ store: standInStore("keyring") });
  assert.equal(await pairAtStart({ home, supervisorHome: supervisor, name: "Anna's laptop", log, platform: "linux" }), "paired");
  const key = readFileSync(homePaths(home).device, "utf8");
  keepKeysFor({});
  assert.equal(await pairAtStart({ home, supervisorHome: supervisor, name: "Anna's laptop", log, platform: "linux" }), undefined);
  assert.equal(s.asked.length, 1);
  assert.equal(readFileSync(homePaths(home).device, "utf8"), key);
});

test("without a supervisor that answers, the program stays unpaired and the page asks for a link", async (t) => {
  const { door, home, supervisor, dir, lines, log } = await unpaired(t);
  const none = (h: string, timeoutMs?: number) => pairAtStart({ home, supervisorHome: h, name: "Anna's Mac", log, timeoutMs });

  assert.equal(await none(path.join(dir, "no-supervisor")), "none", "no home at all");
  const left = supervisorSocket(path.join(dir, "left"));
  mkdirSync(path.dirname(left), { mode: 0o700 });
  t.after(() => rmSync(path.dirname(left), { recursive: true, force: true }));
  writeFileSync(left, "");
  assert.equal(await none(path.join(dir, "left")), "none", "a socket's file that nobody listens on");
  await socket(t, path.join(dir, "silent"), () => "silent");
  assert.equal(await none(path.join(dir, "silent"), 200), "none", "a supervisor that never replies");
  await socket(t, supervisor, () => ({ ok: false, error: "The connection engine is not running." }));
  assert.equal(await none(supervisor), "none", "a supervisor whose engine is down");
  await socket(t, path.join(dir, "odd"), () => ({ ok: true, answer: "not a link" }));
  assert.equal(await none(path.join(dir, "odd")), "none", "an answer that is not a pairing link");
  await socket(t, path.join(dir, "other"), () => ({ ok: true, answer: door.pairingLink().replace(door.fingerprint, "0".repeat(64)) }));
  assert.equal(await none(path.join(dir, "other")), "none", "a link whose certificate the front door does not show");

  assert.equal(await paired(home), undefined);
  assert.equal(door.devices.length, 0);
  assert.doesNotMatch(lines.join("\n"), new RegExp(`${PAIRING_CODE}|#code=`));
});

test("the supervisor's socket is in its folder in /tmp, asked only while that folder is this user's own and closed to others", async (t) => {
  const { door, home, supervisor, dir, log } = await unpaired(t);
  const s = await socket(t, supervisor, () => ({ ok: true, answer: door.pairingLink() }));
  const folder = path.dirname(supervisorSocket(supervisor));
  chmodSync(folder, 0o755);
  assert.equal(await pairAtStart({ home, supervisorHome: supervisor, name: "Anna's Mac", log }), "none");
  chmodSync(folder, 0o700);
  const other = path.join(dir, "other-home");
  const link = path.dirname(supervisorSocket(other));
  symlinkSync(folder, link);
  t.after(() => rmSync(link, { force: true }));
  assert.equal(await pairAtStart({ home, supervisorHome: other, name: "Anna's Mac", log }), "none");
  assert.deepEqual(s.asked, [], "nothing was sent");
  assert.equal(await pairAtStart({ home, supervisorHome: supervisor, name: "Anna's Mac", log }), "paired");
  assert.deepEqual(s.asked, ["pairing-link"]);
});

test("on Windows the program asks the supervisor in the home's own Linux, never a socket here; with no home there the page asks for a link; Linux asks its socket", async (t) => {
  const { door, home, supervisor, lines, log } = await unpaired(t);
  const s = await socket(t, supervisor, () => ({ ok: true, answer: door.pairingLink() }));
  assert.equal(await pairAtStart({ home, supervisorHome: supervisor, name: "Anna's PC", log, platform: "win32" }), "none");
  assert.deepEqual(s.asked, []);
  assert.deepEqual(lines, ["No supervisor answered on this computer; the client asks for a pairing link."]);
  assert.equal(await pairAtStart({ home, supervisorHome: supervisor, name: "Anna's laptop", log, platform: "linux" }), "paired");
  assert.deepEqual(s.asked, ["pairing-link"]);
});

test("once the supervisor on this computer has a device, it gives no link: the program says so quietly and the page asks for one", async (t) => {
  const { door, home, supervisor, lines, log } = await unpaired(t);
  const refusal = "A device is already paired with this host, so a new device pairs only with a code from a paired device (Add a device).";
  await socket(t, supervisor, () => ({ ok: false, error: refusal, coded: { code: "first device only" } }));
  assert.equal(await pairAtStart({ home, supervisorHome: supervisor, name: "Anna's Mac", log }), "none");
  assert.deepEqual(lines, ["The supervisor on this computer pairs its first device only; this one pairs with a link from a paired device (Add a device)."]);
  assert.equal(await paired(home), undefined);
  assert.equal(door.devices.length, 0);
});

test("the page is told whether the program paired with the supervisor on this computer, in where it runs", async (t) => {
  const dir = testDir(t);
  const files = path.join(dir, "dist");
  mkdirSync(files);
  writeFileSync(path.join(files, "index.html"), '<!doctype html><meta name="yourcanvas-client" content="browser"><title>yourcanvas</title>');
  const index = async (localSupervisor?: "paired" | "none") => {
    const served = await serveClient({ home: path.join(dir, "home"), port: 0, files, localSupervisor });
    t.after(() => served.close());
    return (await fetch(`http://127.0.0.1:${served.port}/`)).text();
  };
  assert.match(await index("paired"), /<meta name="yourcanvas-client" content="program" data-local-supervisor="paired">/);
  assert.match(await index("none"), /<meta name="yourcanvas-client" content="program" data-local-supervisor="none">/);
  assert.match(await index(), /<meta name="yourcanvas-client" content="program">/);
});

test("once paired, the program says on the supervisor's socket which device runs on this computer; a refusal is one quiet line", async (t) => {
  const { dir, lines, log } = await unpaired(t);
  const home = path.join(dir, "taking");
  const s = await standInSupervisorSocket(home, () => ({ ok: false, error: "no" }), (device) => ({ ok: true, answer: `The device ${device} runs on this host.` }));
  t.after(() => s.close());
  assert.equal(await sayThisMachine({ supervisorHome: home, device: "dev-1", log }), true);
  assert.deepEqual(s.machines, ["dev-1"]);
  assert.deepEqual(lines, []);

  const refusing = await socket(t, path.join(dir, "refusing"), () => ({ ok: false, error: "no" }));
  assert.equal(await sayThisMachine({ supervisorHome: path.join(dir, "refusing"), device: "dev-2", log }), false);
  assert.deepEqual(refusing.machines, ["dev-2"]);
  assert.deepEqual(lines, ["The supervisor on this computer did not take that this device runs here: There is no paired person's device with this id."]);
  assert.equal(await sayThisMachine({ supervisorHome: path.join(dir, "nobody"), device: "dev-3", log }), false, "nothing answers: nothing said");
  assert.equal(await sayThisMachine({ supervisorHome: home, device: "dev-4", log, platform: "win32" }), false);
  assert.deepEqual(s.machines, ["dev-1"], "no supervisor runs on Windows");
});

test("a program the page pairs tells it, so the desktop app can say this device runs on this computer; again after the supervisor restarted", async (t) => {
  const { dir, door, home } = await unpaired(t);
  const files = path.join(dir, "dist");
  mkdirSync(files);
  writeFileSync(path.join(files, "index.html"), '<!doctype html><meta name="yourcanvas-client" content="browser"><title>yourcanvas</title>');
  const told: string[] = [];
  const served = await serveClient({ home, port: 0, files, onPaired: (device) => void told.push(device) });
  t.after(() => served.close());
  const session = new URL(served.opening).hash.slice("#session=".length);
  const res = await fetch(`http://127.0.0.1:${served.port}/program/pair`, {
    method: "POST", headers: { "yc-session": session, "content-type": "application/json" }, body: JSON.stringify({ link: door.pairingLink(), name: "Anna's Mac" }),
  });
  assert.equal(res.status, 201);
  const device = door.devices[0]!.id;
  assert.deepEqual(told, [device]);
  const state = () => fetch(`http://127.0.0.1:${served.port}/supervisor/state`, { headers: { "yc-session": session } }).then((r) => r.json());
  assert.equal((await state()).supervisor.startedAt, "2026-11-22T08:00:00.000Z");
  await state();
  assert.deepEqual(told, [device, device]);
  door.flags.supervisorStartedAt = "2026-11-29T12:00:00.000Z";
  assert.equal((await state()).supervisor.startedAt, "2026-11-29T12:00:00.000Z");
  await state();
  assert.deepEqual(told, [device, device, device]);
});

test("the stand-in connection engine accepts the host's own key on GET /accounts and refuses it on person-only routes", async (t) => {
  const pair = generateKeyPairSync("ed25519");
  const hostKey = (pair.publicKey.export({ format: "jwk" }) as { x: string }).x;
  const signer = cryptoKeySigner(await pair.privateKey.toCryptoKey("Ed25519", false, ["sign"]));
  const engine = standInConnectionEngine({ hostKey });
  const server = http.createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c);
    await engine.handle(req, res, Buffer.concat(chunks));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  t.after(() => new Promise<void>((r) => (server.closeAllConnections(), server.close(() => r()))));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  const ok = await fetch(`${base}/accounts`, { headers: await signatureHeaders(signer, "host", "GET", "/accounts") });
  assert.equal(ok.status, 200);
  const listed = await ok.json() as Array<{ id: string }>;
  assert.ok(listed.some((a) => a.id === "acc-1"));

  const refused = await fetch(`${base}/actions`, { headers: await signatureHeaders(signer, "host", "GET", "/actions") });
  assert.equal(refused.status, 403);
});

test("the Windows host tells its local supervisor only about private, non-loopback IPv4 addresses", () => {
  const ip = (address: string, internal = false): import("node:os").NetworkInterfaceInfo => ({
    address, family: "IPv4", internal, netmask: "255.255.255.0", mac: "00:00:00:00:00:00", cidr: null,
  });
  assert.deepEqual(windowsAddresses({
    lan: [ip("192.168.10.3"), ip("10.0.0.1"), ip("169.254.1.1"), ip("127.0.0.1", true), ip("203.0.113.1")],
    vpn: [ip("100.64.1.2"), ip("100.128.1.2"), ip("172.29.2.3"), ip("10.0.0.1"), ip("10.0.0.2", true)],
  }), ["10.0.0.1", "100.64.1.2", "172.29.2.3", "192.168.10.3"]);
});

test("local device registration survives a missing supervisor, a restart and a later pairing", async () => {
  const calls: string[] = [];
  const reporter = machineReporter(async (device) => {
    calls.push(device);
    return calls.length > 1;
  });
  await reporter.refresh();
  await reporter.paired("one");
  await reporter.refresh();
  await reporter.refresh();
  await reporter.paired("two");
  await reporter.refresh();
  assert.deepEqual(calls, ["one", "one", "one", "two", "two"]);
});
