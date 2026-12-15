import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { onFirst } from "../src/desktop/first-show.ts";

const start = () => {
  const window = new EventEmitter();
  const contents = new EventEmitter();
  let shown = 0;
  onFirst([[window, "ready-to-show"], [contents, "did-finish-load"]], () => void shown++);
  return { window, contents, shown: () => shown };
};

test("on Wayland, where ready-to-show never comes, the end of the first load shows the window", () => {
  const s = start();
  s.contents.emit("did-finish-load");
  assert.equal(s.shown(), 1);
});

test("on X11 both come and the window shows once; a window hidden later is not opened again by the late one", () => {
  const first = start();
  first.window.emit("ready-to-show");
  first.contents.emit("did-finish-load");
  assert.equal(first.shown(), 1);
  const other = start();
  other.contents.emit("did-finish-load");
  other.window.emit("ready-to-show");
  other.contents.emit("did-finish-load");
  assert.equal(other.shown(), 1);
});

test("the desktop app shows its window on the first of the two, the load only on Linux, and not when started at login", () => {
  const main = readFileSync(new URL("../src/desktop/main.ts", import.meta.url), "utf8");
  assert.match(main, /onFirst\(\[\[window, "ready-to-show"\], \.\.\.\(process\.platform === "linux" \? \[\[contents, "did-finish-load"\] as const\] : \[\]\)\], \(\) => void \(atLogin \|\| show\(\)\)\);/);
  assert.doesNotMatch(main, /window\.once\("ready-to-show"/);
});
