import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import tls from "node:tls";
import { parsePairingLink } from "../src/lib/pairing.ts";
import { signedSender } from "../src/lib/sender.ts";
import { Client } from "../src/lib/client.ts";
import { fileKeys } from "../src/program/file-keys.ts";
import { homePaths } from "../src/program/home.ts";
import { pairProgram, paired } from "../src/program/paired.ts";
import { connectSocket } from "../src/program/pinned.ts";
import { serveClient } from "../src/program/serve.ts";
import { doorWays, type KeptDoor, type WaysTimes } from "../src/program/ways.ts";
import { testDir } from "./support/dir.ts";
import { testAuthority } from "./support/test-authority.ts";
import { publicKeyOf, standInFrontDoor } from "./stand-ins/front-door.ts";

const NAME = "bcdfghjkmnpq.connect.localhost";
const KEY = "ab".repeat(32);

async function connectHome(t: TestContext) {
  const dir = testDir(t);
  const authority = testAuthority(dir);
  const before = tls.getCACertificates("default");
  tls.setDefaultCACertificates([...before, authority.cert]);
  t.after(() => tls.setDefaultCACertificates(before));
  const door = await standInFrontDoor(dir, { connect: { name: NAME, ...authority.issue(NAME) } });
  t.after(() => door.close());
  return { dir, authority, door, home: path.join(dir, "home") };
}

const kept = (home: string): KeptDoor => JSON.parse(readFileSync(homePaths(home).frontDoor, "utf8"));

async function waysOf(t: TestContext, home: string, times: WaysTimes = {}) {
  const ways = doorWays(kept(home), times);
  t.after(() => ways.close());
  const keys = (await fileKeys(home).load())!;
  const sender = signedSender({ base: kept(home).address, key: keys.key, device: keys.device.id, fetch: ways.fetch });
  return { ways, sender, client: new Client(sender) };
}

test("a pairing link carries both ways: from the home network `connect` and `connectKey`, from Connect `home` and the home's pin", () => {
  const fp = "cd".repeat(32);
  assert.deepEqual(parsePairingLink(`https://pi4.local:7443/#code=ABCDE&certificate=${fp}&connect=${NAME}:9443&connectKey=${KEY}`), {
    address: "https://pi4.local:7443", host: "pi4.local:7443", code: "ABCDE", certificate: fp,
    home: { address: "https://pi4.local:7443", certificate: fp }, connect: { address: `https://${NAME}:9443`, keys: [KEY] },
  });
  assert.deepEqual(parsePairingLink(`https://${NAME}:9443/#code=ABCDE&connectKey=${KEY}&home=pi4.local:7443&certificate=${fp}`), {
    address: `https://${NAME}:9443`, host: `${NAME}:9443`, code: "ABCDE", certificate: null,
    home: { address: "https://pi4.local:7443", certificate: fp }, connect: { address: `https://${NAME}:9443`, keys: [KEY] },
  });
  assert.equal(parsePairingLink(`https://${NAME}:9443/#code=ABCDE&connectKey=${KEY}&home=home.example.com:7443&trust=ca`).home.certificate, null);
  for (const bad of [
    `https://pi4.local:7443/#code=A&certificate=${fp}&connect=${NAME}:9443`,
    `https://pi4.local:7443/#code=A&certificate=${fp}&connectKey=${KEY}`,
    `https://pi4.local:7443/#code=A&certificate=${fp}&connect=elsewhere.example:9443&connectKey=${KEY}`,
    `https://pi4.local:7443/#code=A&certificate=${fp}&connect=${NAME}:9443&connectKey=${KEY.toUpperCase()}`,
    `https://pi4.local:7443/#code=A&certificate=${fp}&home=pi4.local:7443&connectKey=${KEY}`,
    `https://${NAME}:9443/#code=A&certificate=${fp}&home=pi4.local:7443&connect=${NAME}&connectKey=${KEY}`,
    `https://${NAME}:9443/#code=A&certificate=${fp}&home=a/b&connectKey=${KEY}`,
  ]) assert.throws(() => parsePairingLink(bad), /The Connect part of this pairing link is not whole/, bad);
  assert.throws(() => parsePairingLink(`https://${NAME}:9443/#code=A&connectKey=${KEY}&home=192.168.1.20:7443&trust=ca`), /trusted by its name, and this link names an address/);
});

test("paired by a link from the home network, the program keeps Connect's way beside the home's address, and uses the home network while it answers", async (t) => {
  const { door, home } = await connectHome(t);
  await pairProgram(home, door.pairingLink("home"), "Anna's Mac");
  assert.deepEqual(kept(home), { address: door.address, certificate: door.fingerprint, connect: { address: door.connectAddress, keys: [door.flags.connect!.keys[0]] } });
  const { ways, client } = await waysOf(t, home);
  assert.equal(await ways.way(), "home");
  await client.state();
  assert.deepEqual(door.connectRequests, [], "Connect was not asked: the home answered within 400 ms");
});

test("paired by a link from Connect while the home network is silent: over Connect, with the same key and signed requests", async (t) => {
  const { door, home } = await connectHome(t);
  door.flags.homeSilent = true;
  await pairProgram(home, door.pairingLink("connect"), "Anna's Phone");
  assert.deepEqual(kept(home), { address: door.address, certificate: door.fingerprint, connect: { address: door.connectAddress, keys: [door.flags.connect!.keys[0]] } });
  assert.deepEqual(door.connectRequests, ["GET /supervisor/health", "POST /supervisor/pair", "GET /supervisor/state"]);
  const { ways, client } = await waysOf(t, home);
  const state = await client.state();
  assert.equal(await ways.way(), "connect");
  assert.equal(state.frontDoor.address, door.address);
  assert.ok(door.connectRequests.includes("GET /supervisor/state"));
  assert.equal(door.engine.seen.at(-1)!.device, door.devices[0]!.id, "signed by the device paired, as on the home network");
});

test("while on Connect the home network is tried again; once it answers the streams move back and requests go home", async (t) => {
  const { door, home } = await connectHome(t);
  await pairProgram(home, door.pairingLink("home"), "Anna's Mac");
  door.flags.homeSilent = true;
  const { ways, sender, client } = await waysOf(t, home, { homeAgainMs: 200, checkMs: 1_000 });
  assert.equal(await ways.way(), "connect");
  const stream = await sender.send("GET", "/assistant/events");
  assert.equal(stream.status, 200);
  const ended = stream.body!.pipeTo(new WritableStream()).then(() => "ended", () => "ended");
  door.flags.homeSilent = false;
  assert.equal(await ended, "ended", "the stream through Connect was ended, to be opened again over the home network");
  assert.equal(await ways.way(), "home");
  const before = door.requests.length;
  await client.state();
  assert.equal(door.requests.at(-1), "GET /supervisor/state");
  assert.ok(door.requests.length > before);
});

test("a request that cannot reach its way makes the next one choose again", async (t) => {
  const { door, home } = await connectHome(t);
  await pairProgram(home, door.pairingLink("home"), "Anna's Mac");
  const { ways, client } = await waysOf(t, home);
  assert.equal(await ways.way(), "home");
  door.flags.homeRefuses = true;
  assert.equal(await ways.way(), "home", "no request failed yet: the way stays");
  await assert.rejects(() => client.state(), /cannot be reached/);
  assert.equal(await ways.way(), "connect");
  await client.state();
});

test("a network change chooses again", async (t) => {
  const { door, home } = await connectHome(t);
  await pairProgram(home, door.pairingLink("home"), "Anna's Mac");
  let network = "wifi at home";
  const { ways, sender } = await waysOf(t, home, { network: () => network, checkMs: 1_000 });
  assert.equal(await ways.way(), "home");
  door.flags.homeSilent = true;
  assert.equal(await ways.way(), "home", "the same network: the way stays");
  network = "mobile data";
  assert.equal(await ways.way(), "connect");
  const stream = await sender.send("GET", "/assistant/events");
  const ended = stream.body!.pipeTo(new WritableStream()).then(() => "ended", () => "ended");
  door.flags.homeSilent = false;
  network = "wifi at home";
  assert.equal(await ways.way(), "home");
  assert.equal(await ended, "ended", "back on the home network, the stream through Connect moves back too");
});

test("through Connect one connection is kept open and used again", async (t) => {
  const { door, home } = await connectHome(t);
  await pairProgram(home, door.pairingLink("home"), "Anna's Mac");
  door.flags.homeSilent = true;
  const { client } = await waysOf(t, home);
  for (let i = 0; i < 4; i++) await client.state();
  assert.equal(door.connectHandshakes.count, 1);
});

test("a Connect certificate for the home's name from a trusted authority but with another key gets nothing", async (t) => {
  const { authority, door, home } = await connectHome(t);
  await pairProgram(home, door.pairingLink("home"), "Anna's Mac");
  door.flags.homeSilent = true;
  door.renewConnect(authority.issue(NAME));
  const { ways, client } = await waysOf(t, home, { checkMs: 1_000 });
  await assert.rejects(() => client.state());
  assert.deepEqual(door.connectRequests, [], "nothing was sent through Connect");
  await assert.rejects(() => ways.way());
  await assert.rejects(() => connectSocket(kept(home).connect!), /shows a certificate with another key than your home's, so nothing was sent/);
  assert.deepEqual(door.connectRequests, []);
});

test("a Connect certificate with the right key from an authority this computer does not know gets nothing", async (t) => {
  const { dir, door, home } = await connectHome(t);
  await pairProgram(home, door.pairingLink("home"), "Anna's Mac");
  const stranger = testAuthority(dir, "stranger").issue(NAME);
  door.renewConnect(stranger);
  door.flags.homeSilent = true;
  const door2 = { ...kept(home), connect: { address: door.connectAddress, keys: [publicKeyOf(stranger.cert)] } };
  const ways = doorWays(door2, { checkMs: 1_000 });
  t.after(() => ways.close());
  await assert.rejects(() => ways.way());
  await assert.rejects(() => connectSocket(door2.connect), /shows a certificate this computer does not trust for bcdfghjkmnpq\.connect\.localhost, so nothing was sent/);
  assert.deepEqual(door.connectRequests, []);
});

test("a locked home is reachable through Connect: its health answers 423, and it unlocks there", async (t) => {
  const { door, home } = await connectHome(t);
  await pairProgram(home, door.pairingLink("home"), "Anna's Mac");
  Object.assign(door.encryption.state, { password: "correct horse", locked: true });
  door.flags.homeSilent = true;
  const { ways, sender } = await waysOf(t, home);
  assert.equal(await ways.way(), "connect");
  assert.ok(door.connectRequests.includes("GET /supervisor/health"));
  const unlocked = await sender.send("POST", "/supervisor/unlock", JSON.stringify({ password: "correct horse" }));
  assert.equal(unlocked.status, 200, await unlocked.clone().text());
  assert.equal(door.encryption.lock(), "unlocked");
});

test("the state's frontDoor.connect is kept as the home says it now, over either way, and its end too", async (t) => {
  const { door, home } = await connectHome(t);
  await pairProgram(home, door.pairingLink("home"), "Anna's Mac");
  const served = await serveClient({ home, port: 0, files: null });
  t.after(() => served.close());
  const session = new URL(served.opening).hash.slice("#session=".length);
  const page = (target: string) => fetch(`http://127.0.0.1:${served.port}${target}`, { headers: { "yc-session": session } });
  const next = "ef".repeat(32);
  door.flags.connect = { address: door.connectAddress, keys: [door.flags.connect!.keys[0]!, next] };
  assert.equal((await page("/supervisor/state")).status, 200);
  assert.deepEqual(kept(home).connect, door.flags.connect);
  const before = kept(home).connect;
  door.flags.connect = { address: "https://elsewhere.example:9443", keys: [next] };
  await page("/supervisor/state");
  assert.deepEqual(kept(home).connect, before);
  door.flags.connect = null;
  await page("/supervisor/state");
  assert.deepEqual(kept(home), { address: door.address, certificate: door.fingerprint });
  assert.equal((await paired(home))!.connect, undefined);
});

test("the program says the way it went last: none before a request, the home network, then Connect once the home refuses (the mark on the canvas)", async (t) => {
  const { door, home } = await connectHome(t);
  await pairProgram(home, door.pairingLink("home"), "Anna's Mac");
  const served = await serveClient({ home, port: 0, files: null });
  t.after(() => served.close());
  const session = new URL(served.opening).hash.slice("#session=".length);
  const page = (target: string) => fetch(`http://127.0.0.1:${served.port}${target}`, { headers: { "yc-session": session } });
  const way = async () => ((await (await page("/program/way")).json()) as { way: string | null }).way;
  assert.equal(await way(), null, "nothing was asked yet");
  assert.equal((await page("/supervisor/state")).status, 200);
  assert.equal(await way(), "home");
  door.flags.homeRefuses = true;
  assert.notEqual((await page("/supervisor/state")).status, 200);
  assert.equal((await page("/supervisor/state")).status, 200);
  assert.equal(await way(), "connect");
  assert.equal((await fetch(`http://127.0.0.1:${served.port}/program/way`)).status, 401, "only the program's own page asks");
});

test("a read past its time is ended, as no answer, its request ended too; one ended by its caller stays the caller's", async () => {
  const { withinSender } = await import("../src/lib/sender.ts");
  const { FrontDoorError } = await import("../src/lib/errors.ts");
  let seen: AbortSignal | undefined;
  const hangs = {
    send: (_m: string, _p: string, _b?: unknown, init: { signal?: AbortSignal } = {}) => new Promise<Response>((_, reject) => {
      seen = init.signal;
      init.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
    }),
    approval: async (fields: string) => ({ fields }), address: (p: string) => p,
  };
  const quick = withinSender(hangs, 50);
  await assert.rejects(quick.send("GET", "/supervisor/state"), (e: unknown) => e instanceof FrontDoorError && e.status === 0);
  assert.equal(seen?.aborted, true, "the request itself was ended");
  const mine = new AbortController();
  const going = quick.send("GET", "/supervisor/state", undefined, { signal: mine.signal });
  mine.abort();
  await assert.rejects(going, (e: unknown) => (e as Error).name === "AbortError");
  const answers = { ...hangs, send: async () => new Response('{"ok":true}', { status: 200 }) };
  assert.deepEqual(await (await withinSender(answers, 50).send("GET", "/x")).json(), { ok: true });
});

test("the program learns direct addresses after pairing and uses a saved VPN host for signed requests and view sockets", async (t) => {
  const dir = testDir(t);
  const name = "home.vpn.test";
  const door = await standInFrontDoor(dir, { names: [name] });
  t.after(() => door.close());
  const home = path.join(dir, "client");
  const via = "https://" + name + ":" + door.port;
  door.flags.directAddresses = [door.address, via];
  const connect = tls.connect;
  t.mock.method(tls, "connect", (options: tls.ConnectionOptions) =>
    connect(options.host === name ? { ...options, host: "127.0.0.1" } : options));
  await pairProgram(home, door.pairingLink(), "Computer", true);
  assert.deepEqual(kept(home).addresses, [door.address, via]);
  const first = (await paired(home))!;
  const served = await serveClient({ home, port: 0, files: null });
  t.after(() => served.close());
  const session = new URL(served.opening).hash.slice("#session=".length);
  const page = (target: string, address?: string) => fetch("http://127.0.0.1:" + served.port + target, {
    headers: { "yc-session": session }, ...(address ? { method: "POST", body: JSON.stringify({ address }) } : {}),
  });
  assert.equal((await (await page("/program/routes/test", via)).json()).reached, true);
  const before = door.requests.length;
  assert.equal((await (await page("/program/routes/test", via + "/path")).json()).reached, false);
  assert.equal(door.requests.length, before);
  door.flags.directAddresses = [via];
  await page("/supervisor/state");
  assert.deepEqual(kept(home).addresses, [via]);
  assert.equal(kept(home).ownHome, true);
  assert.equal(kept(home).address, door.address);
  assert.equal((await page("/accounts")).status, 200);
  assert.equal(door.engine.seen.at(-1)!.headers.host, new URL(via).host);
  const { current, saved } = await (await page("/program/routes")).json();
  assert.deepEqual({ current, saved }, { current: via, saved: [via] });
  const stream = await first.open();
  assert.equal(stream.host, new URL(via).host);
  const closed = new Promise((resolve) => stream.socket.once("close", resolve));
  door.flags.directAddresses = [door.address];
  await first.client.state();
  await closed;
  assert.deepEqual(kept(home).addresses, [door.address]);
  assert.equal((await page("/accounts")).status, 200);
  assert.equal(door.engine.seen.at(-1)!.headers.host, new URL(door.address).host);
  assert.equal(door.devices.length, 1);
  assert.deepEqual(door.connectRequests, []);
});

test("a route update that arrives after another pairing cannot change its settings", async (t) => {
  const { door, home } = await connectHome(t);
  await pairProgram(home, door.pairingLink("home"), "Computer");
  const old = (await paired(home))!;
  const replacement = await standInFrontDoor(testDir(t));
  t.after(() => replacement.close());
  await pairProgram(home, replacement.pairingLink(), "Computer");
  await assert.rejects(() => old.client.state());
  assert.equal(kept(home).address, replacement.address);
});

test("replacing the route list invalidates a desktop view even when its DNS origin stays active", async (t) => {
  const { door, home } = await connectHome(t);
  await pairProgram(home, door.pairingLink(), "Computer");
  const first = (await paired(home))!;
  const view = await first.open();
  const closed = new Promise((resolve) => view.socket.once("close", resolve));
  const before = await first.routes.status();
  door.flags.directAddresses = [door.address, "https://home.vpn.test:" + door.port];
  await first.client.state();
  await closed;
  const after = await first.routes.status();
  assert.equal(after.current, before.current);
  assert.notEqual(after.generation, before.generation);
  const next = await first.open();
  const retired = new Promise((resolve) => next.socket.once("close", resolve));
  first.reset();
  await first.client.state();
  const resumed = await first.routes.status();
  assert.equal(resumed.current, after.current);
  assert.notEqual(resumed.generation, after.generation);
  await retired;
});

test("cancelling desktop requests and socket opens does not cancel the shared probe", async (t) => {
  const { door, home } = await connectHome(t);
  await pairProgram(home, door.pairingLink(), "Computer");
  const { ways, sender } = await waysOf(t, home, { connectAfterMs: 800, checkMs: 5000 });
  door.flags.homeSilent = true;
  const mine = new AbortController();
  const start = Date.now();
  const selected = ways.way();
  const call = sender.send("GET", "/supervisor/state", undefined, { signal: mine.signal });
  const view = ways.open(mine.signal);
  const checks = Promise.all([assert.rejects(call, { name: "AbortError" }), assert.rejects(view, { name: "AbortError" })]);
  await new Promise((resolve) => setTimeout(resolve, 10));
  mine.abort();
  await checks;
  assert.ok(Date.now() - start < 600);
  assert.equal(await selected, "connect");
});
