import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Client } from "../src/lib/client.ts";
import { noticeFor } from "../src/lib/notices.ts";
import type { Sender } from "../src/lib/sender.ts";

function clientOver(lists: Record<string, unknown>) {
  const sender: Sender = {
    send: async (_method, path) => (path in lists ? Response.json(lists[path]) : Response.json({ error: "There is no such route." }, { status: 404 })),
    approval: async (fields) => ({ fields }),
    address: (path) => path,
  };
  return new Client(sender);
}

const lists = {
  "/accounts": [{ id: "acc-1", source: "webmail", name: "anna@webmail.test" }],
  "/operations": [{ source: "webmail", id: "send", title: "Send an email" }],
};

test("an action that starts waiting: what kind of action, on which account, never what it would send; it opens that approval", async () => {
  const notice = await noticeFor("connection", { type: "action pending", data: { id: "act 1", account: "acc-1", operation: "send" } }, clientOver(lists));
  assert.deepEqual(notice, { tag: "action:act 1", title: "Waiting for your approval", body: "Send an email, on anna@webmail.test.", place: "#/approvals/act%201" });
  const bare = await noticeFor("connection", { type: "action pending", data: { id: "act-1", account: "acc-1", operation: "send" } }, clientOver({}));
  assert.equal(bare?.body, "An action, on one of your accounts.");
});

test("the engine seeing the site signed out tells that the session ended; another session state, or a failed run, tells nothing", async () => {
  const state = (s: string) => ({ type: "session state", data: { account: "acc-1", state: s, since: "2026-11-22T10:00:00Z", evidence: { kind: "read", at: "2026-11-22T10:00:00Z" } } });
  const ended = await noticeFor("connection", state("signed-out"), clientOver(lists));
  assert.deepEqual(ended, { tag: "session:acc-1", title: "Your session ended", body: "You were signed out on anna@webmail.test. Sign in again to go on reading it.", place: "#/sources/acc-1" });
  for (const s of ["signed-in", "other-account", "challenge", "never-signed-in", "not-known"]) assert.equal(await noticeFor("connection", state(s), clientOver(lists)), undefined, s);
  assert.equal(await noticeFor("connection", { type: "run finished", data: { kind: "read", account: "acc-1", operation: "inbox", outcome: "failed" } }, clientOver(lists)), undefined);
  assert.equal(await noticeFor("connection", { type: "run finished", data: { kind: "action", account: "acc-1", operation: "send", outcome: "failed" } }, clientOver(lists)), undefined);
});

test("the assistant's events, as the front door passes them whole: a refused harness sign-in, a failed run, and nothing for the rest", async () => {
  const client = clientOver(lists);
  const whole = (type: string, data: Record<string, unknown>) => ({ type, id: `${type}:1`, data: { id: `${type}:1`, type, at: 1, data } });
  assert.deepEqual(await noticeFor("assistant", whole("sign-in refused", { harness: "claude code" }), client),
    { tag: "harness:claude code", title: "Your assistant needs you", body: "Claude Code refused to renew its sign-in. Its tasks wait until you sign in again.", place: "#/assistant" });
  assert.deepEqual(await noticeFor("assistant", whole("run finished", { run: 7, task: "morning mail", outcome: { kind: "harness error" } }), client),
    { tag: "run:7", title: "A run failed", body: "The task “morning mail” did not finish. Open it to see why.", place: "#/tasks/morning%20mail" });
  assert.equal(await noticeFor("assistant", whole("run finished", { run: 11, task: "weather", outcome: { kind: "harness error" }, quiet: true }), client), undefined,
    "a quiet run's device shows its end itself: a widget just added whose first run failed is taken back");
  assert.deepEqual(await noticeFor("assistant", whole("run finished", { run: 9, task: "conversation 3", outcome: { kind: "cut off by a restart", of: "engine" } }), client),
    { tag: "run:9", title: "An answer did not come", body: "Your assistant could not finish answering your message. Open the conversation to see why.", place: "#/chat/3" });
  assert.deepEqual(await noticeFor("assistant", whole("run finished", { run: 10, task: "task proposal 4", outcome: { kind: "harness error" } }), client),
    { tag: "run:10", title: "A run failed", body: "Your try did not finish. Open it to see why.", place: "#/approvals/tasks" });
  for (const outcome of [{ kind: "done" }, { kind: "nothing new" }, { kind: "first look", count: 12 }, { kind: "cancelled" }, { kind: "waiting for you", actions: ["a1"] }, { kind: "waiting for limit", until: 1_800_000_000_000 }]) {
    assert.equal(await noticeFor("assistant", whole("run finished", { run: 8, task: "t", outcome }), client), undefined, outcome.kind);
  }
  assert.equal(await noticeFor("assistant", whole("action waiting", { action: "a1" }), client), undefined, "the connection engine's own event tells it");
  assert.equal(await noticeFor("assistant", whole("sign-in renewed", { harness: "codex" }), client), undefined);
});

test("a run that went to the other assistant is told each time, a task's on its task and a conversation's on it", async () => {
  const client = clientOver(lists);
  const whole = (type: string, data: Record<string, unknown>) => ({ type, id: `${type}:1`, data: { id: `${type}:1`, type, at: 1, data } });
  assert.deepEqual(await noticeFor("assistant", whole("run switched", { run: 12, task: "morning mail", from: "claude code", to: "codex", reason: "harness sign-in refused" }), client),
    { tag: "switched:12", title: "Your assistant switched", body: "“morning mail” ran on Codex, as Claude Code could not run.", place: "#/tasks/morning%20mail" });
  assert.equal((await noticeFor("assistant", whole("run switched", { run: 13, task: "morning mail", from: "claude code", to: "codex", reason: "waits for limit" }), client))!.tag, "switched:13");
  assert.deepEqual(await noticeFor("assistant", whole("run switched", { run: 14, task: "conversation 3", from: "codex", to: "claude code", reason: "harness not signed in" }), client),
    { tag: "switched:14", title: "Your assistant switched", body: "Your conversation went to Claude Code, as Codex could not run.", place: "#/chat/3" });
  assert.deepEqual(await noticeFor("assistant", whole("run switched", { run: 15, task: "task proposal 4", from: "claude code", to: "codex", reason: "harness not signed in" }), client),
    { tag: "switched:15", title: "Your assistant switched", body: "Your try ran on Codex, as Claude Code could not run.", place: "#/approvals/tasks" });
  assert.equal(await noticeFor("assistant", whole("run finished", { run: 12, task: "morning mail", outcome: { kind: "done" } }), client), undefined);
  assert.equal(await noticeFor("assistant", whole("default changed", { harness: "codex" }), client), undefined);
});

test("notices come in English and Dutch with no colons or semicolons", async () => {
  const nlLists = {
    "/accounts": [{ id: "acc-1", source: "webmail", name: "anna@webmail.test" }],
    "/operations?language=nl": [{ source: "webmail", id: "send", title: "Een e-mail versturen" }],
  };
  const client = clientOver(nlLists);
  const whole = (type: string, data: Record<string, unknown>) => ({ type, id: `${type}:1`, data: { id: `${type}:1`, type, at: 1, data } });
  const events: Array<["connection" | "assistant", { type: string; data: any }]> = [
    ["connection", { type: "action pending", data: { id: "act-1", account: "acc-1", operation: "send" } }],
    ["connection", { type: "session state", data: { account: "acc-1", state: "signed-out" } }],
    ["assistant", whole("sign-in refused", { harness: "claude code" })],
    ["assistant", whole("sign-in refused", { harness: "opencode" })],
    ["assistant", whole("run switched", { run: 12, task: "morning mail", from: "claude code", to: "codex" })],
    ["assistant", whole("run switched", { run: 14, task: "conversation 3", from: "codex", to: "claude code" })],
    ["assistant", whole("run switched", { run: 15, task: "task proposal 4", from: "claude code", to: "codex" })],
    ["assistant", whole("run finished", { run: 7, task: "morning mail", outcome: { kind: "harness error" } })],
    ["assistant", whole("run finished", { run: 9, task: "conversation 3", outcome: { kind: "harness error" } })],
    ["assistant", whole("run finished", { run: 10, task: "task proposal 4", outcome: { kind: "harness error" } })],
  ];
  for (const [stream, event] of events) {
    const en = await noticeFor(stream, event, clientOver(lists), "en");
    const nl = await noticeFor(stream, event, client, "nl");
    assert.ok(en && nl, `${stream} ${event.type}`);
    assert.notEqual(nl.title, en.title, `Dutch title differs for ${event.type}`);
    assert.notEqual(nl.body, en.body, `Dutch body differs for ${event.type}`);
    for (const n of [en, nl]) {
      assert.doesNotMatch(n.title, /[:;]/, `no colon/semicolon in title: ${n.title}`);
      assert.doesNotMatch(n.body, /[:;]/, `no colon/semicolon in body: ${n.body}`);
    }
  }
  const approval = await noticeFor("connection", events[0]![1], client, "nl");
  assert.deepEqual(approval, { tag: "action:act-1", title: "Wacht op je goedkeuring", body: "Een e-mail versturen, op anna@webmail.test.", place: "#/approvals/act-1" });
});

test("the program's follower posts nothing once closed, also for a notice that was still being worded", async () => {
  const { followNotices } = await import("../src/program/notices.ts");
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  const enc = new TextEncoder();
  const sender: Sender = {
    async send(_method, path) {
      if (path === "/events") {
        return new Response(new ReadableStream({ start(c) { c.enqueue(enc.encode('event: action pending\ndata: {"id":"a1","account":"acc-1","operation":"send"}\n\n')); } }), { headers: { "content-type": "text/event-stream" } });
      }
      if (path.startsWith("/assistant/events")) return new Response(new ReadableStream({ start() {} }), { headers: { "content-type": "text/event-stream" } });
      await held;
      return Response.json((lists as Record<string, unknown>)[path] ?? []);
    },
    approval: async (fields) => ({ fields }),
    address: (path) => path,
  };
  const posted: string[] = [];
  const following = followNotices(new Client(sender), { ask: async () => {}, post: async (n) => void posted.push(n.tag) }, "http://127.0.0.1:1");
  await new Promise((r) => setTimeout(r, 50));
  following.close();
  release();
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(posted, []);
});

type Shown = { way: string; title: string; options: unknown };

async function noticesIn(g: { app?: "granted" | "denied"; worker?: "ok" | "refused"; front?: boolean; android?: boolean }) {
  const shown: Shown[] = [];
  const taps: ((a: unknown) => void)[] = [];
  const messages: ((e: unknown) => void)[] = [];
  const store = new Map<string, string>();
  class PageNotification {
    static permission = "granted";
    static requestPermission = async () => "granted";
    onclick = () => {};
    constructor(title: string, options: unknown) {
      shown.push({ way: "page", title, options });
    }
  }
  const registration = { active: {}, showNotification: async (title: string, options: unknown) => void shown.push({ way: "worker", title, options }) };
  const globals: Record<string, unknown> = {
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
    document: { visibilityState: g.front ? "visible" : "hidden", hasFocus: () => !!g.front },
    location: { hash: "" },
    Notification: g.app ? undefined : PageNotification,
    navigator: {
      userAgent: g.android ? "Mozilla/5.0 (Linux; Android 15) Chrome/152.0 Mobile Safari/537.36" : "Mozilla/5.0 (Macintosh)",
      serviceWorker: g.worker && {
        register: async () => (g.worker === "ok" ? registration : Promise.reject(new Error("The certificate is not trusted."))),
        addEventListener: (_: string, f: (e: unknown) => void) => messages.push(f),
        startMessages() {},
      },
    },
    Capacitor: g.app && {
      Plugins: {
        LocalNotifications: {
          checkPermissions: async () => ({ display: g.app }),
          requestPermissions: async () => ({ display: g.app }),
          schedule: async ({ notifications: [n] }: { notifications: { id: number; title: string; body: string; extra: unknown; isExactNotification?: boolean }[] }) => void shown.push({ way: "app", title: n!.title, options: { id: n!.id, body: n!.body, extra: n!.extra, exact: n!.isExactNotification } }),
          addListener: (_: string, f: (a: unknown) => void) => taps.push(f),
        },
      },
    },
  };
  const before = Object.fromEntries(Object.keys(globals).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, value] of Object.entries(globals)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  const restore = () => {
    for (const [k, d] of Object.entries(before)) d ? Object.defineProperty(globalThis, k, d) : delete (globalThis as Record<string, unknown>)[k];
  };
  const n = await import(`../src/page/notices.ts?${Math.random()}`) as typeof import("../src/page/notices.ts");
  return { n, shown, taps, messages, location: globals.location as { hash: string }, restore };
}

const waiting = { tag: "action:act-1", title: "Waiting for your approval", body: "Send an email, on anna@webmail.test.", place: "#/approvals/act-1" };

test("a notice goes the way the device has: the phone app's system notices, else a browser's service worker, else the page itself; never while the page is in front", async (t) => {
  const app = await noticesIn({ app: "granted" });
  t.after(app.restore);
  assert.equal(app.n.pageNotices(), "off", "off until switched on");
  assert.equal(await app.n.switchPageNotices(true), "on");
  await app.n.showPageNotice(waiting);
  assert.equal(app.shown.length, 1);
  const [{ way, title, options }] = app.shown as [Shown];
  const { id, extra, exact } = options as { id: number; extra: unknown; exact?: boolean };
  assert.deepEqual([way, title, extra], ["app", "Waiting for your approval", { place: "#/approvals/act-1" }]);
  // An exact alarm would first open Android's Alarms & reminders screen, which waits until the app is in front again.
  assert.equal(exact, false, "shown at once, not held for the exact-alarm permission");
  assert.ok(Number.isInteger(id) && id >= 0 && id <= 0x7fffffff, "an id the system takes, the same for the same tag");
  app.restore();

  const front = await noticesIn({ app: "granted", front: true });
  await front.n.switchPageNotices(true);
  await front.n.showPageNotice(waiting);
  assert.deepEqual(front.shown, [], "in front, the page tells it itself");
  front.restore();

  const refused = await noticesIn({ app: "denied" });
  assert.equal(await refused.n.switchPageNotices(true), "blocked", "the phone said no");
  assert.equal(refused.n.pageNotices(), "blocked");
  refused.restore();

  const phone = await noticesIn({ worker: "ok" });
  await phone.n.switchPageNotices(true);
  await phone.n.showPageNotice(waiting);
  assert.deepEqual(phone.shown, [{ way: "worker", title: "Waiting for your approval", options: { body: waiting.body, tag: waiting.tag, data: { place: waiting.place } } }]);
  phone.restore();

  const untrusted = await noticesIn({ worker: "refused" });
  await untrusted.n.switchPageNotices(true);
  await untrusted.n.showPageNotice(waiting);
  assert.deepEqual(untrusted.shown.map((s) => s.way), ["page"], "no worker on a certificate the browser does not trust: the page shows it");
  untrusted.restore();

  const android = await noticesIn({ worker: "refused", android: true });
  assert.equal(await android.n.switchPageNotices(true), "unsupported", "Android's browser shows none from the page itself: never told on when it cannot");
  assert.equal(android.n.pageNotices(), "off");
  android.restore();
});

test("in the phone app, revoking notification permission in system settings shows as blocked instead of stale on", async (t) => {
  let display = "granted";
  const app = await noticesIn({ app: "granted" });
  t.after(app.restore);
  (globalThis as any).Capacitor.Plugins.LocalNotifications.checkPermissions = async () => ({ display });
  assert.equal(await app.n.switchPageNotices(true), "on");
  assert.equal(await app.n.readPageNotices(), "on");
  display = "denied";
  assert.equal(await app.n.readPageNotices(), "blocked");
  assert.equal(app.n.pageNotices(), "blocked");
});

test("a tapped notice opens its place, from the phone app's system and from the worker; a place that is not one of the page's is ignored", async (t) => {
  const app = await noticesIn({ app: "granted", worker: "ok" });
  t.after(app.restore);
  app.n.followNoticeTaps();
  app.taps[0]!({ notification: { extra: { place: "#/approvals/act-1" } } });
  assert.equal(app.location.hash, "#/approvals/act-1");
  app.messages[0]!({ data: { place: "#/sources/acc-1" } });
  assert.equal(app.location.hash, "#/sources/acc-1");
  app.messages[0]!({ data: { place: "https://elsewhere.example/" } });
  app.taps[0]!({ notification: {} });
  assert.equal(app.location.hash, "#/sources/acc-1");
});

test("the worker: a tap focuses an open page and hands it the place, or opens the client at it", async () => {
  const source = readFileSync(new URL("../public/notices-worker.js", import.meta.url), "utf8");
  for (const open of [true, false]) {
    const did: string[] = [];
    let click!: (e: unknown) => void;
    const page = { focused: false, focus: async () => void did.push("focus"), postMessage: (m: { place: string }) => void did.push(`message ${m.place}`) };
    const self = {
      addEventListener: (_: string, f: (e: unknown) => void) => (click = f),
      clients: { matchAll: async () => (open ? [page] : []), openWindow: async (url: string) => void did.push(`open ${url}`) },
    };
    new Function("self", source)(self);
    let work: Promise<unknown> = Promise.resolve();
    click({ notification: { close: () => did.push("close"), data: { place: "#/approvals/act-1" } }, waitUntil: (p: Promise<unknown>) => (work = p) });
    await work;
    assert.deepEqual(did, open ? ["close", "focus", "message #/approvals/act-1"] : ["close", "open /#/approvals/act-1"]);
  }
});
