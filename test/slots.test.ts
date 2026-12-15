import assert from "node:assert/strict";
import { test } from "node:test";
import type { Block } from "@yourcanvas/protocol/widget/blocks";
import type { Result, Tile } from "@yourcanvas/protocol/widget/tiles";
import { drawnWith, mayTurnOff } from "../src/page/canvas/slots.ts";

const tile = (view: object): Tile => ({ task: "t", view: view as Block });
const result = (steps: object): Result => ({ task: "t", run: 1, at: 0, markdown: "", json: { steps } });
const UTC = { timeZone: "UTC" };

test("the last named part may not go while the block left shows only under a condition that does not hold now", () => {
  const t = tile({ type: "col", children: [
    { type: "text", value: { $from: "inbox", path: "unread", as: "number" }, slot: "Count" },
    { type: "text", value: "All read", when: { on: { $from: "inbox", path: "unread" }, is: { equals: 0 } } }] });
  assert.equal(mayTurnOff(t, [], "Count", result({ inbox: { unread: 4 } }), UTC), false, "4 unread: the count is all it draws");
  assert.equal(mayTurnOff(t, [], "Count", result({ inbox: { unread: 0 } }), UTC), true, "none unread: All read is left");
  const two = tile({ type: "col", children: [{ type: "text", value: "A", slot: "A" }, { type: "text", value: "B", slot: "B" }] });
  assert.equal(mayTurnOff(two, [], "A", undefined, UTC), true);
  assert.equal(mayTurnOff(two, ["B"], "A", undefined, UTC), false);
});

test("words that show nothing and a list that draws no row are nothing; a check's box and an ask strip are something", () => {
  const blank = tile({ type: "col", children: [
    { type: "text", value: "Mail", slot: "Title" },
    { type: "text", parts: [{ $from: "inbox", path: "who" }, " · ", { $from: "inbox", path: "site" }] },
    { type: "repeat", items: { $from: "inbox", path: "items" }, item: { type: "text", value: { $item: "subject" } } }] });
  assert.equal(mayTurnOff(blank, [], "Title", result({ inbox: { items: [] } }), UTC), false);
  for (const other of [{ type: "check", parts: [""] }, { type: "ask", parts: [""] }]) {
    assert.equal(mayTurnOff(tile({ type: "col", children: [{ type: "text", value: "Mail", slot: "Title" }, other] }), [], "Title", undefined, UTC), true, other.type);
  }
});

test("drawn as Save draws it: a list whose rows are only the parts off goes; one whose other blocks are off by a condition keeps its rows", () => {
  const faces = { type: "avatar", name: { $item: "from" }, slot: "Faces" };
  const only = tile({ type: "col", children: [{ type: "text", value: "Week", slot: "Title" }, { type: "text", value: "" },
    { type: "timeline", items: { $from: "inbox", path: "items" }, time: { $item: "at" }, item: { type: "row", children: [faces] } }] });
  const mails = result({ inbox: { items: [{ from: "Eva", subject: "Rent", at: "2026-12-05", unread: false }] } });
  assert.deepEqual((drawnWith(only, ["Faces"], mails, UTC).view as any).children.map((c: any) => c.type), ["text", "text"], "the timeline goes");
  assert.equal(mayTurnOff(only, ["Faces"], "Title", mails, UTC), false, "a blank text is all that is left");
  const unread = tile({ type: "col", children: [{ type: "text", value: "Week", slot: "Title" },
    { type: "timeline", items: { $from: "inbox", path: "items" }, time: { $item: "at" }, item: { type: "row", children: [faces,
      { type: "text", value: { $item: "subject" }, when: { on: { $item: "unread" }, is: { equals: true } } }] } }] });
  assert.equal((drawnWith(unread, ["Faces"], mails, UTC).view as any).children[1].items.length, 1, "its rows stay, their times drawn");
  assert.equal(mayTurnOff(unread, ["Faces"], "Title", mails, UTC), true);
  assert.ok(JSON.stringify(drawnWith(unread, [], mails, UTC).view).includes('"avatar"'));
});

test("the only list turned off opens nothing more", () => {
  const t = tile({ type: "col", children: [{ type: "text", value: "Mail" }, { type: "repeat", items: { $from: "inbox", path: "items" }, item: { type: "text", value: { $item: "subject" }, slot: "Rows" } }] });
  const mails = result({ inbox: { items: [{ subject: "Rent" }] } });
  assert.deepEqual([drawnWith(t, [], mails, UTC).hasDetail, drawnWith(t, ["Rows"], mails, UTC).hasDetail], [true, false]);
});
