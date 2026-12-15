import assert from "node:assert/strict";
import { test } from "node:test";
import { type Asked, asking, MOST_ASKED, waitsIn } from "../src/page/asking.ts";
import { writtenLines, type TextContext } from "../src/page/canvas/text.ts";
import type { Resolved } from "@yourcanvas/protocol/widget/resolve";

const item = (tile: number, name = `Widget ${tile}`): Asked => ({
  tile, placement: tile + 100, name, canvas: "Morning", sources: [], drawn: {} as Asked["drawn"], line: "", look: "standard",
  size: { width: 416, height: 388 }, sizeNow: () => ({ width: 416, height: 388 }), around: { name: null, canvas: "", widgets: "", widget: () => undefined }, write: () => [],
});
const tiles = () => asking.get().items.map((i) => i.tile);

test("the chips wait in the field they were put in: up to five, each once; another field's take their place", () => {
  asking.sent(asking.get().target);
  for (let t = 1; t <= MOST_ASKED + 2; t++) asking.add(item(t), "new");
  assert.deepEqual(tiles(), [1, 2, 3, 4, 5]);
  asking.add(item(2), "new");
  assert.deepEqual(tiles(), [1, 3, 4, 5, 2], "the same widget once, last asked last");
  assert.equal(asking.get().focus, true);
  asking.focused();
  assert.equal(asking.get().focus, false);
  asking.add(item(9), 7);
  assert.deepEqual([asking.get().target, tiles()], [7, [9]]);
  assert.equal(waitsIn(asking.get(), 7), true);
  assert.equal(waitsIn(asking.get(), 8), false, "another conversation never shows them");
  assert.equal(waitsIn(asking.get(), undefined), false);
  asking.carry(8);
  assert.equal(asking.get().target, 7);
  asking.carry(7);
  assert.equal(asking.get().target, "new");
  asking.move(12);
  assert.equal(asking.get().target, 12);
  asking.sent(3);
  assert.deepEqual(tiles(), [9], "sent from another field: they stay");
  asking.sent(12);
  assert.deepEqual(tiles(), []);
});

test("a chip whose widget left every canvas goes, and the line names it; the cross takes one out and the line with it", () => {
  asking.sent(asking.get().target);
  asking.add(item(1, "Weather"), "new");
  asking.add(item(2, "Inbox"), "new");
  asking.keepOnly(new Set([1, 2]));
  assert.equal(asking.get().gone, undefined, "all still there: nothing changes");
  asking.keepOnly(new Set([1]));
  assert.deepEqual([tiles(), asking.get().gone], [[1], "Inbox"]);
  asking.remove(1);
  assert.deepEqual([tiles(), asking.get().gone], [[], undefined]);
});

test("a message taken back puts its widgets' chips in its field again: as sent from here, else as the canvas draws them, before those there", async () => {
  asking.sent(asking.get().target);
  const stop = asking.drawsChips(async (tile) => (tile === 4 ? item(4, "Drawn here") : undefined));
  asking.add(item(9), 7);
  asking.focused();
  await asking.restore(7, [1, 4, 6], [item(1, "Sent")]);
  assert.deepEqual(tiles(), [1, 4, 9], "one on no canvas here stays out");
  assert.deepEqual(asking.get().items.map((i) => i.name), ["Sent", "Drawn here", "Widget 9"]);
  assert.equal(asking.get().focus, false, "the field takes the focus from Take back itself");
  await asking.restore(8, [4]);
  assert.deepEqual([asking.get().target, tiles()], [8, [4]]);
  stop();
  await asking.restore(8, [4]);
  assert.deepEqual(tiles(), [4], "once the canvas went, nothing more is drawn");
  asking.sent(8);
});

test("the lines a device writes into a widget: each text with a local value or another widget's, in order, a list's items too", () => {
  const c: TextContext = { lang: "en", now: Date.parse("2026-12-06T18:30:00"), name: "Anna", canvas: "Morning", widgets: "Your 11 widgets are up to date.", widget: () => undefined, at: null };
  const view = { type: "col", children: [
    { type: "text", role: "display", parts: [{ local: "greeting" }, { text: ", " }, { local: "name" }, { text: "." }] },
    { type: "text", role: "body", parts: [{ text: "Fixed words only" }] },
    { type: "repeat", items: [{ block: { type: "text", role: "meta", parts: [{ local: "canvas" }] } }] },
    { type: "text", role: "meta", parts: [{ local: "widgets" }] },
  ] } as unknown as Resolved;
  assert.deepEqual(writtenLines(view, c), ["Good evening, Anna.", "Morning", "Your 11 widgets are up to date."]);
});
