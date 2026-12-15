import assert from "node:assert/strict";
import { test } from "node:test";
import { ALL, touched } from "../src/lib/reads.ts";

const a = (type: string, data: Record<string, unknown> = {}) => touched("assistant", { type, data });
const c = (type: string, data: Record<string, unknown> = {}) => touched("connection", { type, data });

test("an event of the assistant engine touches the task, conversation, canvas or list it names", () => {
  assert.deepEqual(a("run started", { run: 4, task: "mail" }), ["queue", "tasks", "task:mail"]);
  assert.deepEqual(a("run finished", { run: 4, task: "mail", outcome: "done" }), ["queue", "library", "tasks", "task:mail"], "a widget may draw anew");
  assert.deepEqual(a("run queued", { run: 5, task: "conversation 7" }), ["queue", "conversations", "conversation:7"]);
  assert.deepEqual(a("run finished", { run: 6, task: "task proposal 3", outcome: "done" }), ["queue", "library", "proposals"]);
  assert.deepEqual(a("message part", { conversation: 7, message: 2, run: 5, part: { kind: "text" } }), ["conversation:7"], "a part: its conversation, nothing else");
  assert.deepEqual(a("message waiting", { conversation: 7, state: "waiting", message: null, run: null }), ["conversations", "conversation:7"], "a message that waits: its conversation and the list");
  assert.deepEqual(a("task proposal made", { proposal: 1, from: { task: "conversation 7", run: 5 } }), ["proposals", "conversations", "conversation:7"]);
  assert.deepEqual(a("task proposal made", { proposal: 2, from: { task: "mail", run: 4 } }), ["proposals"]);
  assert.deepEqual(a("source proposal settled", { proposal: 1, state: "added" }), ["source proposals"]);
  assert.deepEqual(a("action waiting", { action: "a1", run: 4 }), ["actions", "queue"]);
  assert.deepEqual(a("canvas changed", { canvas: 2, removed: false }), ["canvases", "canvas:2", "library"]);
  assert.deepEqual(a("library changed"), ["library"]);
  for (const type of ["default changed", "choice changed", "can run changed", "sign-in renewed", "sign-in refused"]) assert.deepEqual(a(type, { harness: "codex" }), ["assistant"], type);
  assert.deepEqual(a("name changed", { name: "Anna" }), [], "followed from the event itself");
  assert.equal(a("a type from a newer engine"), ALL, "one it does not know: everything");
});

test("an event of the connection engine touches its accounts, sources, actions or log", () => {
  assert.deepEqual(c("run finished", { kind: "read", account: "acc-1", operation: "inbox", outcome: "verified" }), ["log"], "a read's end: its log only");
  assert.deepEqual(c("run finished", { kind: "action", action: "a1", account: "acc-1", operation: "send", outcome: "done" }), ["actions", "sources", "log"], "an action: also its row's last status");
  assert.deepEqual(c("run finished", { kind: "try-out", account: "acc-1", operation: "inbox", outcome: "verified" }), ["sources", "accounts", "log"]);
  assert.deepEqual(c("action pending", { id: "a1", account: "acc-1", operation: "send" }), ["actions", "log"]);
  assert.deepEqual(c("session state", { account: "acc-1", state: "signed-in" }), ["accounts", "log"]);
  assert.deepEqual(c("sign-in state", { id: "s1", state: "signed in" }), ["accounts", "log"]);
  assert.deepEqual(c("read switched", { account: "acc-1", operation: "inbox", on: true }), ["sources", "log"]);
  assert.deepEqual(c("source added", { source: "weather" }), ["accounts", "sources", "catalogue", "log"]);
  assert.deepEqual(c("catalogue changed"), ["catalogue"]);
  assert.deepEqual(c("mcp server changed", { account: "srv-1" }), ["mcp", "accounts", "sources", "actions", "log"]);
  assert.deepEqual(c("account removed", { account: "srv-1", source: "mcp:srv-1" }), ["accounts", "sources", "catalogue", "log", "mcp"]);
  assert.deepEqual(c("account changed", { account: "acc-1" }), ["accounts", "sources", "actions", "test all", "log"], "a version switched or a name taken Via MCP");
  assert.deepEqual(c("action asking", { id: "a1", account: "acc-1", operation: "send" }), ["actions", "log"], "its server asks the person something");
  assert.equal(c("a type from a newer engine"), ALL);
});

test("an item set aside, or its action moved on, draws its task's widgets again, and an opened one; a denial is an action's change", () => {
  assert.deepEqual(a("aside changed", { task: "mail", action: "x", status: "done" }), ["task:mail", "aside:mail"]);
  assert.deepEqual(c("action denied", { id: "x", account: "a", operation: "o" }), ["actions", "log"]);
});
