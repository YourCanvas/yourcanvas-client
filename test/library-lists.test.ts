import assert from "node:assert/strict";
import { test } from "node:test";
import type { Canvas } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { LibraryTile } from "../src/lib/canvases.ts";
import { foundIn, isLastOfTask, listsOf } from "../src/page/library/lists.ts";

const canvas = (id: number, name: string, position: number): Canvas => ({ id, name, position, wall: { photo: "denali" }, purpose: null, text: "#ffffff", changedAt: 0 });
const tile = (id: number, more: Omit<Partial<LibraryTile>, "task"> & { task?: string | null }): LibraryTile => {
  const { task = `task ${id}`, ...rest } = more;
  return {
    id, origin: null, madeAt: id * 1000, leftAt: null, canvases: [], label: task ?? "photo",
    tile: { id, task, view: { type: "col", children: [] }, hasDetail: false, at: null, run: null, problem: null, running: false, last: null, waiting: null, paused: null, source: [] },
    task: task === null ? null : { name: task, kind: "fixed run", when: "by hand", on: true, ai: false },
    ...rest,
  };
};

test("the lists: each canvas in its order with its widgets; saved is on no canvas and never placed, newest first; made by your assistant wherever it stands; recently used on no canvas after it stood on one, newest off first", () => {
  const morning = canvas(1, "Morning", 1);
  const work = canvas(2, "Work", 0);
  const tiles = [
    tile(1, { canvases: [1, 2], origin: { from: "gallery", widget: "weather", version: 1 } }),
    tile(2, { canvases: [1], origin: { from: "assistant" } }),
    tile(3, { origin: { from: "assistant" }, madeAt: 5000 }),
    tile(4, { origin: { from: "assistant" }, madeAt: 9000 }),
    tile(5, { leftAt: 7000, origin: { from: "gallery", widget: "rain", version: 1 } }),
    tile(6, { leftAt: 8000, madeAt: null }),
    tile(7, { madeAt: null }),
  ];
  const lists = listsOf(tiles, [morning, work]);
  assert.deepEqual(lists.canvases.map((c) => [c.canvas.name, c.tiles.map((t) => t.id)]), [["Work", [1]], ["Morning", [1, 2]]]);
  assert.deepEqual(lists.oncanvas.map((t) => t.id), [1, 2], "each widget once");
  assert.deepEqual(lists.saved.map((t) => t.id), [4, 3, 7], "newest first; one with no time last");
  assert.deepEqual(lists.made.map((t) => t.id), [4, 3, 2], "newest first, on a canvas or not");
  assert.deepEqual(lists.recent.map((t) => t.id), [6, 5], "newest taken off first");
});

test("a search over the Library's own widgets, by their names, in the order made", () => {
  const tiles = [tile(1, { task: "Morning mail" }), tile(2, { task: "Rain radar" }), tile(3, { task: null })];
  const name = (t: LibraryTile) => (t.task ? t.label : "Photo");
  assert.deepEqual(foundIn(tiles, " MAIL ", name).map((t) => t.id), [1]);
  assert.deepEqual(foundIn(tiles, "photo", name).map((t) => t.id), [3], "a tile with no task by its shape's word in the person's language");
  assert.deepEqual(foundIn(tiles, "", name).map((t) => t.id), [1, 2, 3]);
});

test("throwing a tile away takes its task when it is that task's last", () => {
  const tiles = [tile(1, { task: "mail", canvases: [] }), tile(2, { task: "mail", canvases: [] }), tile(3, { task: "news", canvases: [1] }), tile(4, { task: "rain" }), tile(5, { task: null })];
  assert.deepEqual(tiles.map((t) => isLastOfTask(tiles, t)), [false, false, true, true, false]);
});
