import assert from "node:assert/strict";
import { test } from "node:test";
import { directOrigins, learned, validRoutes, watchState, type Routes } from "../src/lib/direct.ts";

const HOME = "https://192.168.11.20:7443";
const VPN = "https://100.71.8.9:7443";
const DNS = "https://laptop.example.test:7443";
const PIN = "d".repeat(64);
const relay = { address: "https://bcdfghjkmnpq.connect.test:9443", keys: ["a".repeat(64)] };
const original = { address: HOME, certificate: PIN, connect: relay, ownHome: true };

test("only complete sets of HTTPS origins on the paired port are learned without changing home identity", () => {
  const update = (addresses: unknown) => learned(original, { addresses, certificate: PIN });
  const addresses = [HOME, VPN, DNS, "https://172.31.0.1:7443", "https://10.0.1.1:7443"];
  const next = update(addresses);
  assert.deepEqual(next, { ...original, addresses });
  assert.equal(learned(next!, { connect: relay, certificate: PIN }), undefined);
  assert.deepEqual(directOrigins(learned(next!, { addresses: [], certificate: PIN })!), []);
  assert.equal(learned(original, { addresses, certificate: "b".repeat(64) }), undefined);
  assert.equal(learned(original, { addresses, certificate: null }), undefined);
  assert.equal(learned(original, { addresses }), undefined);
  assert.equal(learned(original, { addresses, certificate: PIN, connect: { address: DNS } }), undefined);
  for (const bad of [null, 1, HOME, [HOME, HOME], Array.from({ length: 17 }, (_, i) => "https://host" + i + ".example:7443")]) {
    assert.equal(update(bad), undefined);
  }
  for (const wrong of [
    null, "http://home:7443", "https://home:7444", "https://example.test", "https://user@home:7443", DNS + "?value", DNS + "#fragment", DNS + "/",
    "https://127.0.0.1:7443", "https://0.0.0.0:7443", "https://169.254.1.2:7443", "https://localhost:7443", "https://*.test:7443",
    "https://172.32.0.1:7443", "https://100.128.1.2:7443", "https://100.63.1.2:7443", "https://public.connect.yourcanvas.ai:7443",
    "https://[::1]:7443", "https://host:0", "https://100.71.8.9:07443",
  ]) assert.equal(update([VPN, wrong]), undefined);
  const conflict = { ...original, connect: { ...relay, address: "https://bcdfghjkmnpq.connect.test:7443" } };
  assert.equal(learned(conflict, { addresses: [conflict.connect.address], certificate: PIN, connect: null }), undefined);
});

test("CA homes only use DNS names and a missing pin cannot mean CA trust", () => {
  const ca: Routes = { address: DNS, certificate: null };
  assert.equal(validRoutes({ ...ca, addresses: [VPN] }), false);
  assert.equal(validRoutes({ address: HOME, certificate: null }), false);
  assert.equal(validRoutes({ ...ca, certificate: undefined } as unknown as Routes), false);
  assert.equal(validRoutes({ ...ca, addresses: [DNS, "https://home.example.test:7443"] }), true);
});

test("only successful state requests refresh routes, and an older reply cannot overwrite a newer one", async () => {
  const seen: unknown[] = [];
  const first = Promise.withResolvers<Response>();
  const json = (frontDoor: unknown, status = 200) => Response.json({ frontDoor }, { status });
  const results = [first.promise, json([VPN]), json([DNS], 421), json([DNS]), json([DNS])];
  const observe = watchState((routes) => { seen.push(routes); });
  const sender = () => observe({
    send: async () => results.shift()!,
    address: (path) => path,
    approval: async (fields) => ({ fields }),
  });
  const delayed = sender().send("GET", "/supervisor/state");
  const second = await sender().send("GET", "/supervisor/state");
  assert.deepEqual(await second.json(), { frontDoor: [VPN] }, "the caller can still read the response");
  first.resolve(json([HOME]));
  await delayed;
  await sender().send("GET", "/supervisor/state");
  await sender().send("GET", "/supervisor/health");
  await sender().send("GET", "/supervisor/addresses");
  assert.deepEqual(seen, [[VPN]]);
});

test("an operator primary is legal for pairing but public IPs cannot be added silently to a VPN pairing", () => {
  const primary = "https://203.0.113.1:7443";
  const state = { address: primary, certificate: PIN, addresses: [primary, VPN] };
  assert.ok(validRoutes(state));
  assert.deepEqual(learned({ address: VPN, certificate: PIN }, state), { address: VPN, certificate: PIN, addresses: [VPN] });
  assert.equal(learned(original, { addresses: [primary, VPN], certificate: PIN }), undefined);
  assert.equal(validRoutes({ address: "https://home.test:443", certificate: null, addresses: ["https://home.test"] }), true);
});
