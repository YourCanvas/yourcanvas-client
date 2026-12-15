import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { homePaths } from "../src/program/home.ts";
import { keepInDock, markPixels, setKeepInDock, startAtLoginAtStart, type LoginItem } from "../src/desktop/menu-bar.ts";
import { testDir } from "./support/dir.ts";

function loginItems({ on = false, atLogin = false } = {}) {
  const changes: boolean[] = [];
  const item: LoginItem = { on: () => on, set: (to) => void (changes.push(to), (on = to)), openedAtLogin: () => atLogin };
  return { item, changes, isOn: () => on };
}

test("the mark is drawn as a template image: black, its four tiles opaque, the space around them clear and between them light, its edges smoothed", () => {
  for (const size of [16, 32]) {
    const pixels = markPixels(size);
    assert.equal(pixels.length, size * size * 4);
    const alpha = (x: number, y: number) => pixels[(y * size + x) * 4 + 3]!;
    for (let i = 0; i < pixels.length; i += 4) assert.deepEqual([...pixels.subarray(i, i + 3)], [0, 0, 0]);
    const at = (u: number) => Math.floor((u / 28) * size);
    assert.equal(alpha(at(6.75), at(8.5)), 255, "inside the first tile");
    assert.equal(alpha(at(21.25), at(20)), 255, "inside the fourth tile");
    assert.equal(alpha(0, 0), 0, "the corner, outside the rounded tile");
    assert.ok(alpha(at(14), at(17.5)) < 128, "where the gaps cross, under two pixels wide at 16");
    assert.ok([...pixels].some((v, i) => i % 4 === 3 && v > 0 && v < 255), "smoothed edges");
  }
});

test("in its colours, for Windows and Linux: card tiles and the sun tile on ink to the picture's edges, its corners clear, as Electron's bitmaps have them", () => {
  for (const size of [16, 32]) {
    const pixels = markPixels(size, "coloured");
    assert.equal(pixels.length, size * size * 4);
    // Blue, green, red, alpha, the colour times its alpha.
    const pixel = (x: number, y: number) => [...pixels.subarray((y * size + x) * 4, (y * size + x) * 4 + 4)];
    const at = (u: number) => Math.floor(((u + 6.6) / 41.2) * size);
    assert.deepEqual(pixel(at(6.75), at(8.5)), [0xfa, 0xfe, 0xff, 255], "card, inside the first tile");
    assert.deepEqual(pixel(at(21.25), at(5.5)), [0x00, 0xb3, 0xf2, 255], "sun, inside the second tile");
    assert.deepEqual(pixel(at(21.25), at(20)), [0xfa, 0xfe, 0xff, 255], "card, inside the fourth tile");
    assert.deepEqual(pixel(size / 2, 0), [0x18, 0x1b, 0x1c, 255], "ink at the top edge's middle");
    assert.deepEqual(pixel(0, 0), [0, 0, 0, 0], "the corner, outside the rounded ink tile");
    for (let i = 0; i < pixels.length; i += 4) assert.ok(pixels.subarray(i, i + 3).every((v) => v <= pixels[i + 3]!), "no colour above its alpha");
  }
});

test("the Dock icon goes with the window unless the person keeps it, a choice kept in the program's home", (t) => {
  const home = path.join(testDir(t), "home");
  assert.equal(keepInDock(home), false, "hidden by default");
  setKeepInDock(home, true);
  assert.equal(keepInDock(home), true);
  assert.equal(statSync(homePaths(home).menuBar).mode & 0o777, 0o600);
  setKeepInDock(home, false);
  assert.equal(keepInDock(home), false);
});

test("the first start switches starting at login on; later starts leave the person's choice alone", (t) => {
  const home = path.join(testDir(t), "home");
  const login = loginItems();
  assert.equal(startAtLoginAtStart(home, login.item), false, "started by the person, not at login");
  assert.deepEqual(login.changes, [true]);
  assert.equal(JSON.parse(readFileSync(homePaths(home).menuBar, "utf8")).startAtLoginSet, true);

  login.item.set(false);
  assert.equal(startAtLoginAtStart(home, login.item), false);
  assert.deepEqual(login.changes, [true, false], "not switched on again");
  assert.equal(login.isOn(), false);
});

test("a start at login says so, so the window stays closed", (t) => {
  const home = path.join(testDir(t), "home");
  assert.equal(startAtLoginAtStart(home, loginItems({ on: true, atLogin: true }).item), true);
});

test("keeping the Dock icon and starting at login share the home's file without undoing each other", (t) => {
  const home = path.join(testDir(t), "home");
  setKeepInDock(home, true);
  startAtLoginAtStart(home, loginItems().item);
  assert.equal(keepInDock(home), true);
  setKeepInDock(home, false);
  const login = loginItems();
  startAtLoginAtStart(home, login.item);
  assert.deepEqual(login.changes, [], "the first start was earlier");
});
