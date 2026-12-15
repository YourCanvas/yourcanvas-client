import assert from "node:assert/strict";
import { test } from "node:test";
import { connectSaid, type DoorPlugin, onPhone, phoneWays } from "../src/lib/connect.ts";

const NAME = "bcdfghjkmnpq";
const CONNECT = `https://${NAME}.connect.yourcanvas.ai:9443`;
const KEY = "a".repeat(64);
const NEXT = "b".repeat(64);
const PIN = "c".repeat(64);
const HOME_LINK = `https://192.168.1.20:7443/#code=ABCDEFGHJKMNPQRSTUVW&certificate=${PIN}&connect=${NAME}.connect.yourcanvas.ai:9443&connectKey=${KEY}`;
const CONNECT_LINK = `${CONNECT}/#code=ABCDEFGHJKMNPQRSTUVW&connectKey=${KEY}&home=192.168.1.20:7443&certificate=${PIN}`;
const HOME = "https://192.168.1.20:7443";

const reach = { home: true, connect: true, health: 200 };
const asked: string[] = [];
const wayOf = (url: string) => (url.startsWith(HOME) ? "home" : url.startsWith(CONNECT) ? "connect" : "elsewhere");

function phone(connectInState: () => unknown, origins?: () => unknown) {
  let network: (() => void) | undefined;
  const used: Parameters<DoorPlugin["use"]>[0][] = [];
  const store = new Map<string, string>();
  const door: Required<DoorPlugin> & { addListener(event: string, f: () => void): void } = {
    addListener(event, f) {
      if (event === "network") network = f;
    },
    use: async (d) => (used.push(structuredClone(d)), { base: d.address }),
    keyLoad: async () => (store.has("key") ? { publicKey: "pk", device: { id: "dev-1", name: "Phone", fingerprint: "f" } } : {}),
    keyCreate: async () => ({ publicKey: "pk" }),
    keySign: async () => ({ signature: "sig" }),
    keyKeep: async () => void store.set("key", "kept"),
    keyForget: async () => void store.delete("key"),
  };
  Object.assign(globalThis, {
    Capacitor: { Plugins: { Door: door } },
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
    fetch: async (url: string, init?: RequestInit) => {
      asked.push(url);
      const way = wayOf(url);
      if ((way === "home" && !reach.home) || (way === "connect" && !reach.connect)) throw new TypeError("Load failed");
      if (url.endsWith("/supervisor/health")) return new Response(null, { status: reach.health });
      if (url.endsWith("/events")) return new Response(new ReadableStream({ start: (c) => init?.signal?.addEventListener("abort", () => c.error(init.signal!.reason)) }), { headers: { "content-type": "text/event-stream" } });
      const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
      if (url.endsWith("/supervisor/pair")) return json(201, { id: "dev-1", name: "Phone", fingerprint: "f" });
      if (url.endsWith("/supervisor/state")) return json(200, { frontDoor: { address: "https://192.168.1.20:7443", certificate: PIN, connect: connectInState(), addresses: origins?.() } });
      return json(404, { error: "no" });
    },
  });
  Object.assign(reach, { home: true, connect: true, health: 200 });
  asked.length = 0;
  return { used, network: () => network!(), saved: () => JSON.parse(store.get("yourcanvas-phone-door")!) };
}

const settled = () => new Promise((r) => setTimeout(r, 20));

test("a link from Connect while the home network is silent: the Door pins both ways, and the page pairs and sends over Connect", async () => {
  const { used, saved } = phone(() => ({ address: CONNECT, keys: [KEY] }));
  reach.home = false;
  const { client } = await onPhone().pair(CONNECT_LINK, "Phone");
  assert.deepEqual(used, [{ address: HOME, host: "192.168.1.20:7443", certificate: PIN, connect: { address: CONNECT, keys: [KEY] } }]);
  assert.ok(asked.includes(`${CONNECT}/supervisor/pair`));
  assert.equal(client.sender.address("/x"), `${CONNECT}/x`);
  assert.deepEqual(saved(), { address: HOME, host: "192.168.1.20:7443", certificate: PIN, connect: { address: CONNECT, keys: [KEY] } });
});

test("paired at home, the app sends home while the home network answers, and over Connect once it does not", async () => {
  phone(() => ({ address: CONNECT, keys: [KEY] }));
  await onPhone().pair(HOME_LINK, "Phone");
  assert.ok(asked.includes(`${HOME}/supervisor/pair`));
  assert.ok(!asked.some((u) => u.startsWith(CONNECT)), "the home answered at once: Connect is not asked");
  const { client } = (await onPhone().load())!;
  await client.state();
  await settled();
  assert.equal(client.sender.address("/x"), `${HOME}/x`);
  reach.home = false;
  await assert.rejects(client.state(), "the request that finds the home gone fails, one request never waits for both");
  await client.state();
  assert.equal(asked.at(-1), `${CONNECT}/supervisor/state`);
  assert.equal(client.sender.address("/x"), `${CONNECT}/x`);
});

test("a home link pins both ways for pairing then immediately removes a route the home withdrew", async () => {
  const { used } = phone(() => null);
  await onPhone().pair(HOME_LINK, "Phone");
  assert.deepEqual(used, [
    { address: HOME, host: "192.168.1.20:7443", certificate: PIN, connect: { address: CONNECT, keys: [KEY] } },
    { address: HOME, host: "192.168.1.20:7443", certificate: PIN, connect: null },
  ]);
});

test("at each start the Door learns the keys the home's state names: its next key before the change", async () => {
  let said: unknown = { address: CONNECT, keys: [KEY] };
  const { used, saved } = phone(() => said);
  await onPhone().pair(CONNECT_LINK, "Phone");
  said = { address: CONNECT, keys: [KEY, NEXT] };
  await onPhone().load();
  await settled();
  assert.deepEqual(used.at(-1)?.connect, { address: CONNECT, keys: [KEY, NEXT] });
  assert.deepEqual(saved().connect, { address: CONNECT, keys: [KEY, NEXT] });
  const before = used.length;
  await onPhone().load();
  await settled();
  assert.equal(used.length, before + 1, "the same keys: only the start's own use");
});

test("paired through Connect, a state without Connect or with another address keeps the door's own keys", () => {
  const door = { address: CONNECT, host: `${NAME}.connect.yourcanvas.ai:9443`, certificate: null, connect: { address: CONNECT, keys: [KEY] } };
  assert.equal(connectSaid(door, null), undefined);
  assert.equal(connectSaid(door, { address: "https://zzzzzzzzzzzz.connect.yourcanvas.ai:9443", keys: [NEXT] }), undefined);
  assert.equal(connectSaid(door, { address: CONNECT, keys: "not a list" }), undefined);
  assert.deepEqual(connectSaid(door, { address: CONNECT, keys: [NEXT] }), { address: CONNECT, keys: [NEXT] });
});

test("paired at home, Connect turned on and off follows the state", () => {
  const door = { address: "https://192.168.1.20:7443", host: "192.168.1.20:7443", certificate: PIN };
  assert.deepEqual(connectSaid(door, { address: CONNECT, keys: [KEY] }), { address: CONNECT, keys: [KEY] });
  assert.equal(connectSaid({ ...door, connect: { address: CONNECT, keys: [KEY] } }, null), null);
  assert.equal(connectSaid(door, null), undefined, "no Connect before, none now");
});

function ways(times = {}) {
  phone(() => null);
  return phoneWays({ address: HOME, host: "192.168.1.20:7443", certificate: PIN, connect: { address: CONNECT, keys: [KEY] } }, { homeAgainMs: 30, ...times });
}

test("home first: while the home answers within 400 ms, Connect is not asked", async () => {
  const w = ways({ connectAfterMs: 400 });
  const res = await w.fetch(`${HOME}/supervisor/state`, { method: "GET" });
  assert.equal(res.status, 200);
  assert.deepEqual(asked, [`${HOME}/supervisor/health`, `${HOME}/supervisor/state`]);
  w.close();
});

test("a locked home answers 423 and counts as reachable", async () => {
  const w = ways();
  reach.health = 423;
  await w.fetch(`${HOME}/supervisor/state`, { method: "GET" });
  assert.equal(w.base(), HOME);
  w.close();
});

test("on Connect the home network is tried again; once it answers, the streams over Connect end and open again at home", async () => {
  const w = ways();
  reach.home = false;
  const stream = await w.fetch(`${HOME}/events`, { method: "GET", signal: new AbortController().signal });
  assert.equal(w.base(), CONNECT);
  const read = stream.body!.getReader().read();
  reach.home = true;
  await assert.rejects(read, "the stream over Connect ends");
  await w.fetch(`${HOME}/supervisor/state`, { method: "GET" });
  assert.equal(asked.at(-1), `${HOME}/supervisor/state`);
  assert.equal(w.base(), HOME);
  w.close();
});

test("a Connect certificate the Door refuses and a silent home: the request fails, nothing is sent", async () => {
  const w = ways();
  reach.home = false;
  reach.connect = false;
  await assert.rejects(w.fetch(`${HOME}/supervisor/state`, { method: "GET" }));
  assert.ok(!asked.some((u) => u.endsWith("/supervisor/state")));
  w.close();
});

test("a fetch for another address is refused", async () => {
  const w = ways();
  await assert.rejects(w.fetch("https://elsewhere.example/x", { method: "GET" }), TypeError);
  w.close();
});

test("closed, the ways end their streams over Connect, so they open again over the ways that follow", async () => {
  const w = ways();
  reach.home = false;
  const stream = await w.fetch(`${HOME}/events`, { method: "GET", signal: new AbortController().signal });
  const read = stream.body!.getReader().read();
  w.close();
  await assert.rejects(read);
});

test("a stream over Connect whose answer comes after the close ends too", async () => {
  phone(() => null);
  reach.home = false;
  const sent = Promise.withResolvers<void>();
  const finish = Promise.withResolvers<void>();
  const w = phoneWays({ address: HOME, host: new URL(HOME).host, certificate: PIN, connect: { address: CONNECT, keys: [KEY] } }, {
    fetch: async (target, init) => {
      const response = await fetch(target, init);
      if (target.endsWith("/events")) {
        sent.resolve();
        await finish.promise;
      }
      return response;
    },
  });
  const fetching = w.fetch(`${HOME}/events`, { method: "GET", signal: new AbortController().signal });
  await sent.promise;
  w.close();
  finish.resolve();
  await assert.rejects((await fetching).body!.getReader().read());
});

const VPN = "https://100.95.10.2:7443";
const DNS = "https://laptop.example.test:7443";
const DIRECT = HOME_LINK.split("&connect=")[0]!;

test("after one pairing the phone learns a VPN route, changes networks and returns to Wi-Fi without Connect", async () => {
  const { used, network, saved } = phone(() => null, () => [HOME, VPN]);
  const place = onPhone();
  const { client } = await place.pair(DIRECT, "Phone");
  assert.deepEqual(saved().addresses, [HOME, VPN]);
  assert.deepEqual(used.at(-1), { address: HOME, addresses: [HOME, VPN], host: new URL(HOME).host, certificate: PIN, connect: null });
  reach.home = false;
  network();
  await client.state();
  assert.equal(asked.at(-1), VPN + "/supervisor/state");
  const { current, saved: routes } = await client.localRoutes!.status();
  assert.deepEqual({ current, routes }, { current: VPN, routes: [HOME, VPN] });
  assert.equal(await client.localRoutes!.test(VPN), true);
  assert.equal(await client.localRoutes!.test(HOME), false);
  assert.equal(await client.localRoutes!.test(DNS), false);
  assert.equal(client.sender.address("/events"), VPN + "/events");
  const events = await client.sender.send("GET", "/events");
  const reading = assert.rejects(events.body!.getReader().read());
  reach.home = true;
  network();
  await client.state();
  await reading;
  assert.equal(client.sender.address("/events"), HOME + "/events");
  assert.ok(asked.every((url) => url.startsWith(HOME) || url.startsWith(VPN)));
  assert.equal(asked.filter((path) => path.endsWith("/supervisor/pair")).length, 1);
  await place.forget();
  assert.deepEqual(used.at(-1)?.addresses, []);
});

test("pairing over the VPN preserves the original signing base as alternatives change and aligns native trust", async () => {
  let addresses: string[] | undefined = [HOME, VPN];
  const { saved, used } = phone(() => null, () => addresses);
  const place = onPhone();
  const { client } = await place.pair(DIRECT.replace(HOME, VPN), "Phone");
  assert.equal(asked[0], VPN + "/supervisor/pair");
  assert.equal(saved().address, VPN);
  addresses = [DNS];
  await client.state();
  assert.deepEqual(saved().addresses, [DNS]);
  assert.equal(used.at(-1)?.certificate, PIN);
  await client.state();
  assert.equal(asked.at(-1), DNS + "/supervisor/state");
  addresses = undefined;
  await client.state();
  assert.deepEqual(saved().addresses, [DNS]);
  const count = used.length;
  addresses = [DNS, "http://old.example:7443"];
  await client.state();
  assert.equal(used.length, count);
  assert.deepEqual(saved().addresses, [DNS]);
  addresses = [];
  await client.state();
  assert.deepEqual(saved().addresses, []);
  const before = asked.length;
  await assert.rejects(client.state(), /cannot be reached/);
  assert.equal(asked.length, before, "the pairing address has been withdrawn too");
  await place.forget();
});

test("an interrupted call or a host refusal invalidates selection without replaying the operation", async () => {
  for (const reason of ["interrupted", "refused"]) {
    const attempts: string[] = [];
    const checks: string[] = [];
    const routes = phoneWays({ address: HOME, addresses: [HOME, VPN], host: new URL(HOME).host, certificate: PIN }, {
      fetch: async (url, init) => {
        assert.equal(init.redirect, "error");
        if (url.endsWith("/supervisor/health")) {
          assert.equal(init.method, "GET");
          assert.equal(init.headers, undefined);
          assert.equal(init.credentials, "omit");
          checks.push(url);
          return new Response("{}");
        }
        attempts.push(url);
        if (reason === "interrupted") throw new Error("interrupted");
        return new Response("wrong host", { status: 421 });
      },
    });
    const sending = routes.fetch(HOME + "/action", { method: "POST" });
    if (reason === "interrupted") await assert.rejects(sending, /interrupted/);
    else assert.equal((await sending).status, 421);
    assert.deepEqual(attempts, [HOME + "/action"]);
    assert.equal(routes.base(), HOME);
    await routes.fetch(HOME + "/supervisor/health", { method: "GET" });
    assert.equal(checks.at(-1), VPN + "/supervisor/health");
    assert.equal(routes.base(), VPN);
    assert.equal(attempts.length, 1);
    routes.close();
  }
});

test("network changes retire phone streams and refresh the view even when the same DNS name wins", async () => {
  phone(() => null);
  let changes = 0;
  const ways = phoneWays({ address: DNS, host: new URL(DNS).host, certificate: PIN, addresses: [DNS, VPN] }, {}, () => { changes++; });
  try {
    const response = await ways.fetch(DNS + "/events", { method: "GET" });
    const ended = assert.rejects(response.body!.getReader().read());
    assert.equal(ways.current(), DNS);
    ways.refresh();
    await ways.fetch(DNS + "/supervisor/state", { method: "GET" });
    assert.equal(ways.current(), DNS);
    assert.equal(changes, 1);
    await ended;
  } finally {
    ways.close();
  }
});

test("aborting one phone request leaves its neighbour's route choice alive", async () => {
  const wait = Promise.withResolvers<void>();
  let checks = 0;
  const sent: string[] = [];
  const ways = phoneWays({ address: HOME, host: new URL(HOME).host, certificate: PIN, addresses: [HOME, VPN] }, {
    staggerMs: 2000, checkMs: 5000,
    fetch: async (target, init) => {
      if (target.endsWith("/supervisor/health")) {
        checks++;
        await wait.promise;
        assert.equal(init.signal?.aborted, false);
      } else sent.push(target);
      return Response.json({});
    },
  });
  const mine = new AbortController();
  try {
    const first = ways.fetch(HOME + "/never", { method: "POST", signal: mine.signal });
    const second = ways.fetch(HOME + "/read", { method: "GET" });
    mine.abort();
    await assert.rejects(first, { name: "AbortError" });
    assert.equal(checks, 1);
    wait.resolve();
    await second;
    assert.equal(checks, 1);
    assert.deepEqual(sent, [HOME + "/read"]);
  } finally {
    wait.resolve();
    ways.close();
  }
});

test("the first request after saving addresses can use a different direct route when the previous one is gone", async () => {
  phone(() => null);
  reach.home = false;
  const ways = phoneWays({ address: HOME, host: new URL(HOME).host, certificate: PIN, addresses: [HOME, VPN] }, { prefer: HOME });
  try {
    assert.equal((await ways.fetch(HOME + "/supervisor/state", { method: "GET" })).status, 200);
    assert.equal(ways.current(), VPN);
    assert.equal(asked.filter((url) => url.endsWith("/supervisor/state")).length, 1);
  } finally {
    ways.close();
  }
});
