import assert from "node:assert/strict";
import { test } from "node:test";
import type { McpServer } from "@yourcanvas/protocol/contracts/connection-engine";
import { touched } from "../src/lib/reads.ts";
import { memoryMcp } from "../src/page/demo/mcp.ts";
import { needsWorkspace, serverLabel, showsWorkspace } from "../src/page/mcp/context.ts";

const base = (over: Partial<McpServer> = {}): McpServer => ({
  account: "m1", url: "https://mcp.work.test/mcp", name: "Work", addedAt: "2026-12-10T10:00:00Z",
  listedAt: "2026-12-10T10:00:00Z", problem: null, keyed: true, tools: [], ...over,
});

test("needsWorkspace and showsWorkspace flag unchosen or multi-workspace servers, never a single automatic workspace", () => {
  const two = [{ id: '{"w":"1"}', name: "Alpha" }, { id: '{"w":"2"}', name: "Beta" }];
  assert.equal(needsWorkspace(base()), false);
  assert.equal(showsWorkspace(base()), false);
  assert.equal(needsWorkspace(base({ context: { choices: [two[0]!], chosen: two[0]!.id } })), false);
  assert.equal(showsWorkspace(base({ context: { choices: [two[0]!], chosen: two[0]!.id } })), false);
  assert.equal(needsWorkspace(base({ context: { choices: two } })), true);
  assert.equal(showsWorkspace(base({ context: { choices: two } })), true);
  assert.equal(needsWorkspace(base({ context: { choices: two, chosen: two[1]!.id } })), false);
  assert.equal(showsWorkspace(base({ context: { choices: two, chosen: two[1]!.id } })), true);
  assert.equal(needsWorkspace(base({ context: { choices: [two[0]!] } })), true);
  assert.equal(showsWorkspace(base({ context: { choices: [two[0]!] } })), true);
  assert.equal(needsWorkspace(base({ context: { choices: [] } })), true);
  assert.equal(showsWorkspace(base({ context: { choices: [] } })), true);
  assert.equal(needsWorkspace(base({ problem: { code: "mcp needs sign-in" }, context: { choices: two } })), false);
  const reads = touched("connection", { type: "mcp server changed", data: { account: "m1" } });
  assert.ok(Array.isArray(reads) && reads.includes("actions"));
});

test("memoryMcp serves context choices and persists PUT /mcp-servers/:id/context", () => {
  const url = "https://mcp.work.test/mcp";
  const mcp = memoryMcp({
    accounts: [], operations: [],
    remotes: [{
      url, name: "Work", asks: "nothing", tools: [],
      contextChoices: [{ id: '{"w":"1"}', name: "Alpha", detail: "1" }, { id: '{"w":"2"}', name: "Beta", detail: "2" }],
    }],
  });
  const s = mcp.add(url);
  const [status1, before] = mcp.engineRoute(`GET /mcp-servers/${s.account}`, {})!;
  assert.equal(status1, 200);
  assert.equal((before as McpServer).context?.choices.length, 2);
  assert.equal((before as McpServer).context?.chosen, undefined);

  const [status2, after] = mcp.engineRoute(`PUT /mcp-servers/${s.account}/context`, { choice: '{"w":"2"}' })!;
  assert.equal(status2, 200);
  assert.equal((after as McpServer).context?.chosen, '{"w":"2"}');

  const [statusBad] = mcp.engineRoute(`PUT /mcp-servers/${s.account}/context`, { choice: "nope" })!;
  assert.equal(statusBad, 400);
});

test("serverLabel keeps the gallery source name as title and shows the account email as sub, preventing Calendar/Tasks row collisions", () => {
  const cal = { name: "Google Calendar" };
  const tasks = { name: "Google Tasks" };
  const signIn = { issuer: "https://accounts.google.com", client: "own" as const, signedIn: true, email: "robin@example.com", signedInAt: "2026-12-11T10:00:00Z" };
  const record = { account: "m1", url: "https://cal.example/mcp", key: false, home: false, signIn, savedAt: "2026-12-11T10:00:00Z" };
  assert.deepEqual(serverLabel(base({ name: "robin@example.com" }), record, cal), { title: "Google Calendar", email: "robin@example.com" });
  assert.deepEqual(serverLabel(base({ name: "robin@example.com" }), record, tasks), { title: "Google Tasks", email: "robin@example.com" });
  assert.deepEqual(serverLabel(base({ name: "robin@example.com" }), undefined, cal), { title: "Google Calendar", email: "robin@example.com" });
  assert.deepEqual(serverLabel(base({ name: "Work Calendar" }), record, cal), { title: "Work Calendar", email: "robin@example.com" });
  assert.deepEqual(serverLabel(base({ name: "Linear" }), undefined, undefined), { title: "Linear" });
});
