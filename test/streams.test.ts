import assert from "node:assert/strict";
import { test } from "node:test";
import { follow } from "../src/lib/streams.ts";

test("a stream paused after errors opens again at once when woken, and a stream that replays asks from where it was", async () => {
  const asked: (number | undefined)[] = [];
  let down = true;
  const opened: number[] = [];
  const event = (at: number) => `id: e${at}\nevent: x\ndata: ${JSON.stringify({ id: `e${at}`, at })}\n\n`;
  const s = follow(async (after) => {
    asked.push(after);
    if (down) throw new Error("no answer");
    return new Response(new ReadableStream({ start: (c) => (c.enqueue(new TextEncoder().encode(event(5_000))), undefined) }), { headers: { "content-type": "text/event-stream" } });
  }, { onEvent: () => {}, onOpen: () => void opened.push(Date.now()), onDown: () => {} }, { replays: true, pauseMs: [10_000, 30_000] });
  try {
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(asked.length, 1, "the first try failed; now it pauses ten seconds");
    down = false;
    const began = Date.now();
    s.wake();
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(opened.length, 1, "open again at once");
    assert.ok(Date.now() - began < 1_000);
  } finally {
    s.close();
  }
});

test("a home of another protocol, or one without the stream, is not asked again until woken; the stream does not end, and it opens once woken", async () => {
  for (const coded of [{ code: "protocol differs", sent: 3, reads: 2, oldest: 2 }, { code: "home older" }]) {
    let refuse = true;
    let asked = 0;
    const downs: unknown[] = [];
    const ends: unknown[] = [];
    let opened = 0;
    const s = follow(async () => {
      asked++;
      if (refuse) return Response.json(coded, { status: coded.code === "home older" ? 404 : 409 });
      return new Response(new ReadableStream({ start: () => undefined }), { headers: { "content-type": "text/event-stream" } });
    }, { onEvent: () => {}, onOpen: () => void opened++, onDown: (e) => void downs.push(e), onEnd: (e) => void ends.push(e) }, { pauseMs: [5, 10] });
    try {
      await new Promise((r) => setTimeout(r, 150));
      assert.equal(asked, 1, `${coded.code}: asked once, not again every few milliseconds`);
      assert.equal((downs[0] as { coded?: { code: string } }).coded?.code, coded.code, "said as down, with its code, for the screens to word");
      assert.deepEqual(ends, [], "never the end of a device no longer let in");
      refuse = false;
      s.wake();
      await new Promise((r) => setTimeout(r, 50));
      assert.deepEqual([asked, opened], [2, 1], `${coded.code}: woken (the home updated), it opens`);
    } finally {
      s.close();
    }
  }
});

test("a stream waiting to be woken stops when it is closed", async () => {
  let asked = 0;
  const s = follow(async () => (asked++, Response.json({ code: "home older" }, { status: 404 })), { onEvent: () => {} });
  await new Promise((r) => setTimeout(r, 50));
  s.close();
  s.wake();
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(asked, 1);
});

test("after the device slept, a stream paused after errors opens again at once, not after the pause that grew while it slept", async () => {
  let clock = 0;
  let down = true;
  let opened = 0;
  const s = follow(async () => {
    if (down) throw new Error("no answer");
    return new Response(new ReadableStream({ start: () => undefined }), { headers: { "content-type": "text/event-stream" } });
  }, { onEvent: () => {}, onOpen: () => void opened++ }, { now: () => clock, tickMs: 10, wakeMs: 1_000, pauseMs: [30_000, 30_000] });
  try {
    await new Promise((r) => setTimeout(r, 50));
    down = false;
    clock += 60_000;
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(opened, 1, "open again on the first tick after the sleep");
  } finally {
    s.close();
  }
});

test("a stream paused after errors opens again at once when the page comes back in front", async () => {
  const page = Object.assign(new EventTarget(), { visibilityState: "hidden" });
  (globalThis as { document?: unknown }).document = page;
  let down = true;
  let opened = 0;
  const s = follow(async () => {
    if (down) throw new Error("no answer");
    return new Response(new ReadableStream({ start: () => undefined }), { headers: { "content-type": "text/event-stream" } });
  }, { onEvent: () => {}, onOpen: () => void opened++ }, { pauseMs: [30_000, 30_000] });
  try {
    await new Promise((r) => setTimeout(r, 50));
    down = false;
    page.visibilityState = "visible";
    page.dispatchEvent(new Event("visibilitychange"));
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(opened, 1);
  } finally {
    s.close();
    delete (globalThis as { document?: unknown }).document;
  }
});

test("a stream still waiting for its home's answer when the page comes back in front asks again at once, without the pause", async () => {
  const page = Object.assign(new EventTarget(), { visibilityState: "hidden" });
  (globalThis as { document?: unknown }).document = page;
  let asked = 0;
  let opened = 0;
  const s = follow(async (_after, signal) => {
    if (++asked === 1) return new Promise<Response>((_, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true }));
    return new Response(new ReadableStream({ start: () => undefined }), { headers: { "content-type": "text/event-stream" } });
  }, { onEvent: () => {}, onOpen: () => void opened++ }, { pauseMs: [30_000, 30_000] });
  try {
    await new Promise((r) => setTimeout(r, 50));
    page.visibilityState = "visible";
    page.dispatchEvent(new Event("visibilitychange"));
    await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual([asked, opened], [2, 1]);
  } finally {
    s.close();
    delete (globalThis as { document?: unknown }).document;
  }
});
