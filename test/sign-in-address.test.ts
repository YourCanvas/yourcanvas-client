import assert from "node:assert/strict";
import { test } from "node:test";
import { Client } from "../src/lib/client.ts";
import type { Sender } from "../src/lib/sender.ts";
import { openSignIn, type ViewChange } from "../src/lib/sign-in.ts";

function pageIn(t: { after(f: () => void): void }) {
  const on = new Set<() => void>();
  const page = {
    visibilityState: "visible" as "visible" | "hidden",
    addEventListener: (_: string, f: () => void) => on.add(f),
    removeEventListener: (_: string, f: () => void) => on.delete(f),
    set(state: "visible" | "hidden") {
      page.visibilityState = state;
      for (const f of [...on]) f();
    },
    listening: () => on.size,
  };
  const before = Object.getOwnPropertyDescriptor(globalThis, "document");
  Object.defineProperty(globalThis, "document", { value: page, configurable: true, writable: true });
  t.after(() => (before ? Object.defineProperty(globalThis, "document", before) : delete (globalThis as { document?: unknown }).document));
  return page;
}

function homeWithViews() {
  let links = 0;
  const sender: Sender = {
    send: async (method, path) => {
      const answer = method === "POST" && path === "/accounts/acc-1/sign-in"
        ? { id: "sign-1", source: "webmail", account: "acc-1", state: "open", startedAt: "2026-11-29T10:00:00.000Z" }
        : method === "POST" && path === "/sign-ins/sign-1/view" ? { socket: `/view-socket/once-${++links}`, expiresAt: "2026-11-29T10:01:00.000Z" } : {};
      return new Response(JSON.stringify(answer), { status: 200, headers: { "content-type": "application/json" } });
    },
    approval: async (fields) => ({ fields }),
    address: (path) => `https://10.0.0.32:17443${path}`,
  };
  const views: { socket: string; change: (c: ViewChange) => void; closed: boolean }[] = [];
  const client = new Client(sender, {
    view: async () => (_root, options) => {
      const v = { socket: options.socket, change: options.onChange!, closed: false };
      views.push(v);
      return { focus() {}, keyboard() {}, paste: async () => {}, close: () => void (v.closed = true) };
    },
  });
  return { client, views, links: () => links };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

test("the view's socket is the front door's address of the one-time link", async (t) => {
  pageIn(t);
  const { client, views } = homeWithViews();
  await openSignIn(client, {} as HTMLElement, "acc-1", { onChange: () => {} });
  assert.equal(views[0]!.socket, "https://10.0.0.32:17443/view-socket/once-1");
});

test("a view the phone cut while the person was in another app opens again, once, when the app is back; a cut in front is told", async (t) => {
  const page = pageIn(t);
  const { client, views } = homeWithViews();
  const told: ViewChange[] = [];
  const open = await openSignIn(client, {} as HTMLElement, "acc-1", { onChange: (c) => told.push(c) });
  views[0]!.change({ state: "connected", width: 1280, height: 900 });
  page.set("hidden");
  views[0]!.change({ state: "closed" });
  await settle();
  assert.equal(views.length, 1, "not while the app is away");
  page.set("visible");
  await settle();
  assert.equal(views.length, 2, "a new link, a new view");
  assert.ok(views[0]!.closed);
  assert.equal(views[1]!.socket, "https://10.0.0.32:17443/view-socket/once-2");
  views[1]!.change({ state: "connected", width: 1280, height: 900 });
  assert.deepEqual(told.map((c) => "state" in c && c.state), ["connected", "opening", "connected"], "the person sees no lost window, only that it opens again");

  views[1]!.change({ state: "closed" });
  await settle();
  assert.equal(views.length, 2);
  assert.deepEqual(told.at(-1), { state: "closed" }, "closed with the app in front: the window says so");
  open.close();
  assert.equal(page.listening(), 0);
});

test("a window closed while the app was away does not open its view again", async (t) => {
  const page = pageIn(t);
  const { client, views, links } = homeWithViews();
  const open = await openSignIn(client, {} as HTMLElement, "acc-1", { onChange: () => {} });
  page.set("hidden");
  views[0]!.change({ state: "closed" });
  open.close();
  page.set("visible");
  await settle();
  assert.equal(views.length, 1);
  assert.equal(links(), 1, "no new link asked for");
});

test("a route switch reopens only the sign-in view with a fresh one-use link", async (t) => {
  pageIn(t);
  const { client, views, links } = homeWithViews();
  let active = "https://laptop.example.test:7443";
  let notify: (() => void) | undefined;
  const routed = new Client({ ...client.sender, address: (path) => active + path }, {
    view: client.view,
    localRoutes: {
      status: async () => ({ current: active, saved: [active] }),
      test: async () => true,
      onSwitch: (changed) => (notify = changed, () => { notify = undefined; }),
    },
  });
  const signIn = await openSignIn(routed, {} as HTMLElement, "acc-1", { onChange() {} });
  active = "https://100.66.71.8:7443";
  notify!();
  views[0]!.change({ state: "closed" });
  await settle();
  assert.equal(links(), 2);
  assert.ok(views[0]!.closed);
  assert.equal(views[1]!.socket, active + "/view-socket/once-2");
  signIn.close();
  assert.equal(notify, undefined);
});

test("the desktop reopens a retired sign-in after address changes when the active origin stays the same", async (t) => {
  pageIn(t);
  const { client, views, links } = homeWithViews();
  let generation = 1;
  const current = "https://home.example.test:7443";
  const routed = new Client(client.sender, {
    view: client.view,
    localRoutes: {
      status: async () => ({ current, generation, saved: [current] }),
      test: async () => true,
    },
  });
  const signIn = await openSignIn(routed, {} as HTMLElement, "acc-1", { onChange() {} });
  generation++;
  views[0]!.change({ state: "closed" });
  await settle();
  assert.equal(links(), 2);
  assert.ok(views[0]!.closed);
  views[1]!.change({ state: "closed" });
  await settle();
  assert.equal(links(), 2, "same generation, so a real close is reported");
  signIn.close();
});

test("a second route change during a failed view refresh recovers without another sign-in", async (t) => {
  pageIn(t);
  const { client, views } = homeWithViews();
  let notify!: () => void;
  let cancel!: () => void;
  let starts = 0;
  let requests = 0;
  const routed = new Client({
    ...client.sender,
    send: async (method, path, body, init) => {
      if (path.endsWith("/sign-in")) starts++;
      if (path.endsWith("/view") && ++requests === 2) {
        return new Promise<Response>((_, reject) => { cancel = () => reject(new Error("network changed")); });
      }
      return client.sender.send(method, path, body, init);
    },
  }, {
    view: client.view,
    localRoutes: {
      status: async () => ({ saved: [] }),
      test: async () => true,
      onSwitch: (changed) => (notify = changed, () => {}),
    },
  });
  const signIn = await openSignIn(routed, {} as HTMLElement, "acc-1", { onChange() {} });
  notify();
  await settle();
  notify();
  cancel();
  await settle();
  assert.equal(starts, 1);
  assert.equal(requests, 3);
  assert.equal(views.length, 2);
  assert.equal(views[1]!.closed, false);
  signIn.close();
});
