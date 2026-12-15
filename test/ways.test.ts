import assert from "node:assert/strict";
import { test } from "node:test";
import { chooser, type Way } from "../src/lib/ways.ts";

const answering = (name: Way["name"]): Way => ({ name, address: `https://${name}.test`, fetch: async () => new Response("{}", { status: 200 }) });
const silent = (name: Way["name"]): Way => ({
  name, address: `https://${name}.test`,
  fetch: (_url, init) => new Promise((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new Error("aborted")))),
});

test("without AbortSignal.timeout, as in iOS 15's web view, a way that answers is picked and a silent one gives up after its time", async (t) => {
  const timeout = Object.getOwnPropertyDescriptor(AbortSignal, "timeout")!;
  delete (AbortSignal as { timeout?: unknown }).timeout;
  t.after(() => Object.defineProperty(AbortSignal, "timeout", timeout));
  const home = answering("home");
  const ways = chooser(home, silent("connect"), () => {}, { checkMs: 100 });
  t.after(() => ways.close());
  assert.equal(await ways.pick(), home);
  const none = chooser(silent("home"), silent("connect"), () => {}, { checkMs: 100, connectAfterMs: 10 });
  t.after(() => none.close());
  const started = Date.now();
  await assert.rejects(none.pick(), /cannot be reached/);
  assert.ok(Date.now() - started >= 90, "it waited for the check's time");
});

test("two stalled routes cannot starve the others, and only two probes run simultaneously", async (t) => {
  let active = 0;
  let peak = 0;
  const seen: string[] = [];
  const waiting = (i: number): Way => ({
    name: "home", address: "https://home" + i + ".test",
    fetch: (url, init) => new Promise((_resolve, reject) => {
      active++;
      peak = Math.max(peak, active);
      seen.push(url);
      init.signal!.addEventListener("abort", () => { active--; reject(); });
    }),
  });
  const answer = answering("home");
  const ways = chooser([waiting(1), waiting(2), waiting(3), answer], undefined, () => {}, { staggerMs: 1, checkMs: 300 });
  t.after(() => ways.close());
  const first = ways.pick();
  const second = ways.pick();
  assert.equal(first, second, "concurrent requests share one decision");
  assert.equal(await first, answer);
  assert.equal(active, 0);
  assert.equal(peak, 2);
  assert.equal(seen.length, 3);
  assert.ok(seen.every((url) => url.endsWith("/supervisor/health")));
});

test("Connect starts after its grace period even with several silent direct routes", async (t) => {
  const relay = answering("connect");
  const ways = chooser([silent("home"), silent("home"), silent("home")], relay, () => {}, { staggerMs: 1, connectAfterMs: 25, checkMs: 700 });
  t.after(() => ways.close());
  const start = Date.now();
  assert.equal(await ways.pick(), relay);
  assert.ok(Date.now() - start >= 20);
});

test("network changes cancel outstanding probes and a closed chooser never starts another request", async () => {
  let network = "first";
  const direct = answering("home");
  const initial = silent("home");
  const ways = chooser([initial, direct], undefined, () => {}, { staggerMs: 2, checkMs: 200, network: () => network });
  const initialPick = assert.rejects(ways.pick(), /cannot be reached/);
  network = "next";
  assert.equal(await ways.pick(), direct);
  await initialPick;
  ways.close();
  await assert.rejects(ways.pick(), /cannot be reached/);
  assert.equal(await ways.test(direct.address), false);
});
