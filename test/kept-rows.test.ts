import assert from "node:assert/strict";
import { test } from "node:test";
import type { Resolved } from "@yourcanvas/protocol/widget/resolve";
import { keptRows } from "../src/lib/views.ts";

const row = (key: string, opens = false) => ({ key, opens, block: { type: "text", role: "body", parts: [{ text: key }] } });
const list = (keys: string[], opens = false) => ({ type: "repeat", total: keys.length, items: keys.map((k) => row(k, opens)) }) as unknown as Resolved;
const keys = (view: Resolved) => (view as unknown as { items: Array<{ key: string }> }).items.map((i) => i.key);

test("a list read further keeps the rows it shows first, and adds only rows it did not show", () => {
  const { view, added } = keptRows(list(["c", "d", "a", "e"]), list(["a", "b", "c"]), false);
  assert.deepEqual(keys(view), ["a", "b", "c", "d", "e"]);
  assert.equal(added, 2);
  assert.equal((view as unknown as { total: number }).total, 5);
});

test("after a refresh the new rows lead and the rows shown before stay below; a list whose items open is the read's own", () => {
  const { view, added } = keptRows(list(["n1", "n2", "a"]), list(["a", "b", "c"]), true);
  assert.deepEqual(keys(view), ["n1", "n2", "a", "b", "c"]);
  assert.equal(added, 2);
  const opens = keptRows(list(["n1", "a"], true), list(["a", "b"], true), true);
  assert.deepEqual([keys(opens.view), opens.added], [["n1", "a"], 1]);
});

test("a list without keys, or nothing shown before, is the read's own", () => {
  const plain = { type: "repeat", total: 1, items: [{ block: { type: "text", role: "body", parts: [] } }] } as unknown as Resolved;
  assert.equal(keptRows(plain, plain, false).view, plain);
  const next = list(["a"]);
  assert.deepEqual(keptRows(next, undefined, true), { view: next, added: 0 });
});
