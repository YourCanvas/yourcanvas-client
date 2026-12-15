import { figureView, steps } from "../support/tiles.ts";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser } from "playwright-core";
import type { Task } from "../../src/lib/types.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { pairFromLink } from "../support/intro.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const task = (name: string): Task => ({ name, kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox" }] }, accounts: ["acc-1"], when: "by hand", on: true });
const v = (as: "number" | "text", value: string | number) => ({ as, value });
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function readsAfter(d: StandInFrontDoor, fire: () => void): Promise<string[]> {
  const from = d.requests.length;
  fire();
  await pause(600);
  return d.requests.slice(from).filter((r) => !r.endsWith("/events")).map((r) => r.replace("POST /assistant/", "")).sort();
}

test("an event reads again only what it touches: on the canvas, on Tasks and in an open conversation", { timeout: 120_000 }, async (t: TestContext) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  for (const name of ["mail", "news", "other"]) d.tasks.add(task(name));
  const morning = d.canvases.canvas({ name: "Morning" });
  for (const name of ["mail", "news"]) d.canvases.place(morning, d.canvases.addTile({ task: name, view: figureView(name) }, { at: Date.now(), run: 1, problem: null, running: false, source: [], ...steps({ n: 3 }) }));
  const work = d.canvases.canvas({ name: "Work" });
  d.conversations.seed({ conversations: [{ id: 1, harness: "claude code", title: "Hi", startedAt: Date.now(), list: [] } as never] });
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, d.pairingLink());
  await page.locator(".cv-tiles .tile").first().waitFor();
  const a = (type: string, data: Record<string, unknown>) => () => d.assistantEvent({ id: `${type}:${Math.random()}`, type, at: Date.now(), data });
  const c = (type: string, data: Record<string, unknown>) => () => d.engine.emit(type, data);
  const part = a("message part", { conversation: 1, message: 1, run: 11, part: { kind: "text", text: "Three mails." } });
  const quiet = async () => {
    let n = -1;
    await until(async () => {
      const was = n;
      n = d.requests.length;
      await pause(300);
      return was === d.requests.length;
    }, 10_000);
  };
  await quiet();

  assert.deepEqual(await readsAfter(d, a("run finished", { run: 9, task: "mail", outcome: { kind: "done" } })), ["canvas.get"], "a widget's task: that canvas");
  assert.deepEqual(await readsAfter(d, a("run started", { run: 10, task: "other", kind: "fixed run", trigger: "schedule" })), [], "a task it does not show: nothing");
  assert.deepEqual(await readsAfter(d, part), [], "a part of an answer: nothing here");
  assert.deepEqual(await readsAfter(d, a("canvas changed", { canvas: work, removed: false })), ["canvas.list"], "another canvas: the list");
  assert.deepEqual(await readsAfter(d, a("choice changed", { harness: "codex" })), ["default.get", "sign-in.status"], "the assistant: the shell's line of it");
  assert.deepEqual(await readsAfter(d, a("task proposal made", { proposal: 1, change: "new", name: "x", from: { task: "mail", run: 9 } })), ["proposal.list"]);
  assert.deepEqual(await readsAfter(d, c("run finished", { kind: "read", account: "acc-1", operation: "inbox", outcome: "verified" })), [], "a read of the connection engine: nothing here");
  assert.deepEqual(await readsAfter(d, c("session state", { account: "acc-1", state: "signed-in", since: new Date().toISOString() })), ["GET /accounts"]);
  assert.deepEqual(await readsAfter(d, c("read switched", { account: "acc-1", operation: "inbox", on: true })), ["GET /operations", "GET /packages"]);
  assert.deepEqual(await readsAfter(d, () => {
    for (let i = 0; i < 5; i++) a("run finished", { run: 20 + i, task: "news", outcome: { kind: "done" } })();
  }), ["canvas.get"]);

  await page.evaluate(() => void (location.hash = "#/tasks"));
  await quiet();
  assert.deepEqual(await readsAfter(d, part), []);
  const run = await readsAfter(d, a("run started", { run: 30, task: "other", kind: "fixed run", trigger: "schedule" }));
  assert.ok(run.includes("task.list") && !run.includes("canvas.get") && !run.includes("default.get"), run.join(", "));

  await page.evaluate(() => void (location.hash = "#/chat/1"));
  await quiet();
  assert.deepEqual(await readsAfter(d, part), ["conversation.get"]);
  assert.deepEqual(await readsAfter(d, a("message part", { conversation: 2, message: 5, run: 12, part: { kind: "text", text: "Elsewhere." } })), [], "another conversation's part");
  assert.deepEqual(problems, []);
});
