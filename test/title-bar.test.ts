import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { overlay, TITLE_BAR, titleBar } from "../src/desktop/title-bar.ts";

test("the band is as high as the page's menu at the top", () => {
  const canvas = readFileSync(new URL("../src/page/styles/canvas.css", import.meta.url), "utf8");
  assert.match(canvas, new RegExp(`--bar: calc\\(${TITLE_BAR}px \\+ var\\(--safe-t\\)\\)`));
});

test("on macOS the traffic lights stand centred in the band, which the page reads through the overlay", () => {
  const mac = titleBar("darwin");
  assert.equal(mac.titleBarStyle, "hiddenInset");
  assert.equal(mac.titleBarOverlay, true);
  assert.deepEqual(mac.trafficLightPosition, { x: 20, y: 31 });
});

test("on Windows and Linux the system's buttons stand over the page, in the band, over a clear background", () => {
  for (const platform of ["win32", "linux"] as const) {
    const other = titleBar(platform);
    assert.equal(other.titleBarStyle, "hidden");
    assert.deepEqual(other.titleBarOverlay, { color: "#00000000", symbolColor: "#ffffff", height: TITLE_BAR });
    assert.equal(other.trafficLightPosition, undefined);
  }
});

test("the buttons' symbols are dark over Paper's theme colour and white over the start screen's, any dark one and none", () => {
  assert.equal(overlay("#fbfaf6").symbolColor, "#1c1b18");
  assert.equal(overlay("#FFFFFF").symbolColor, "#1c1b18");
  for (const colour of ["#2b2631", "#1b2233", "#000000", "", null, undefined, "red", "#fff"]) assert.equal(overlay(colour).symbolColor, "#ffffff", String(colour));
});
