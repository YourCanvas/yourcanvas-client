import assert from "node:assert/strict";
import { test } from "node:test";
import type { Resolved } from "@yourcanvas/protocol/widget/resolve";
import { picturesIn } from "../src/page/canvas/acts.ts";
import { holdsThread, showsData, splitThreadHead } from "../src/lib/views.ts";

const id = "b".repeat(64);
const message = (picture: string | null) => ({ text: { as: "text" as const, value: "Hi" }, media: null, at: null, sender: null, mine: false, picture: picture ? { as: "picture" as const, value: picture } : null });
const thread = (messages: ReturnType<typeof message>[], total = messages.length): Resolved => ({ type: "thread", messages, total });

test("an opened chat's pictures are fetched, and a thread with messages shows data", () => {
  assert.deepEqual(picturesIn({ type: "col", children: [{ type: "text", role: "head", parts: [{ text: "Priya" }] }, thread([message(null), message(id), message(id)])] }), [id]);
  assert.equal(showsData(thread([message(null)])), true);
  assert.equal(showsData(thread([])), false);
});

test("the opened item scrolls to its newest message when its view holds a thread, else to its top", () => {
  const withHead: Resolved = { type: "col", children: [{ type: "text", role: "head", parts: [{ text: "Priya" }] }, thread([message(null)])] };
  assert.equal(holdsThread(withHead), true);
  assert.equal(holdsThread({ type: "col", children: [{ type: "text", role: "body", parts: [{ text: "A mail" }] }] }), false);
  const split = splitThreadHead(withHead);
  assert.ok(split);
  assert.deepEqual(split.head.parts, [{ text: "Priya" }]);
  assert.equal(holdsThread(split.body), true);
  assert.equal(splitThreadHead(thread([message(null)])), undefined);
  assert.equal(splitThreadHead({ type: "col", children: [{ type: "text", role: "head", parts: [{ text: "A mail" }] }, { type: "text", role: "body", parts: [{ text: "Body" }] }] }), undefined);
});
