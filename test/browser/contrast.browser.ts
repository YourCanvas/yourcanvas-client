import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright-core";
import { measure, ratio } from "../support/contrast.ts";

test("measure() takes in the opacity of the parts around a word and a colour written as color(srgb …)", { timeout: 30_000 }, async (t) => {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 600, height: 300 } });
  const html = (body: string) => page.setContent(`<body style="margin:0;background:#fff;font:16px sans-serif"><main>${body}</main></body>`);

  await html(`<div style="opacity:.45"><p style="opacity:.45">Dimmed words</p></div>`);
  const dimmed = await measure(page, "main");
  assert.ok(dimmed.text.ratio < 2.5, `dimmed by the parts around it: ${dimmed.text.ratio}`);
  assert.equal(dimmed.failures.length, 1);

  await html(`<p style="color:color(srgb .8 .8 .8)">Grey words</p>`);
  const grey = await measure(page, "main");
  assert.ok(grey.text.ratio < 2, `color(srgb …) measured: ${grey.text.ratio}`);
  assert.equal(grey.failures.length, 1);

  await html(`<p style="color:color(srgb 0 0 0 / .1)">Faint words</p>`);
  const faint = await measure(page, "main");
  assert.ok(faint.text.ratio < 1.5, `color(srgb … / alpha) measured: ${faint.text.ratio}`);

  await html(`<p style="color:#000">Plain words</p>`);
  const plain = await measure(page, "main");
  assert.ok(plain.text.ratio > 19, `plain: ${plain.text.ratio}`);
  assert.deepEqual(plain.failures, []);
});

test("measure() takes a word inside a faded part as drawn: over its own panel, the whole faded together; a faded control's fill still counts as its edge", { timeout: 30_000 }, async (t) => {
  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 600, height: 300 } });
  const html = (body: string) => page.setContent(`<body style="margin:0;background:#fff;font:16px sans-serif"><main>${body}</main></body>`);
  const grey = (v: number) => [v, v, v];
  const mix = (a: number, b: number, d: number) => d * a + (1 - d) * b;

  await html(`<div style="opacity:.6;background:#777;padding:20px"><p style="color:#000;margin:0">Words on a faded panel</p></div>`);
  const drawn = ratio(grey(mix(0, 255, 0.6)), grey(mix(0x77, 255, 0.6)));
  const panel = await measure(page, "main");
  assert.ok(Math.abs(panel.text.ratio - drawn) < 0.15, `as drawn ${drawn.toFixed(2)}, measured ${panel.text.ratio.toFixed(2)}`);
  assert.equal(panel.failures.length, 1);
  await html(`<div style="opacity:.75"><div style="opacity:.8;background:#777;padding:20px"><p style="color:#000;margin:0">Words on a faded panel</p></div></div>`);
  const nested = await measure(page, "main");
  assert.ok(Math.abs(nested.text.ratio - drawn) < 0.15, `nested: as drawn ${drawn.toFixed(2)}, measured ${nested.text.ratio.toFixed(2)}`);

  await html(`<div style="position:relative;height:80px"><div style="position:absolute;inset:0;background:#000;opacity:.7;color:#fff;display:flex;align-items:flex-end;justify-content:flex-end;padding:4px">Its own words</div><p style="position:relative;opacity:.45;color:#fff;margin:0;padding:20px">Words over a faded part</p></div>`);
  const under = mix(0, 255, 0.7);
  const beside = ratio(grey(mix(255, under, 0.45)), grey(under));
  const overlap = await measure(page, "main");
  assert.ok(Math.abs(overlap.text.ratio - beside) < 0.15, `beside: as drawn ${beside.toFixed(2)}, measured ${overlap.text.ratio.toFixed(2)}`);
  assert.equal(await page.locator("[data-yc-faded], [data-yc-full]").count(), 0, "nothing left behind");

  await html(`<button class="yc-btn" style="background:#000;border:0;box-shadow:none;opacity:.4;width:120px;height:40px;margin:40px">Go</button>`);
  const button = await measure(page, "main");
  const edge = ratio(grey(mix(0, 255, 0.4)), grey(255));
  assert.ok(Math.abs(button.edge.ratio - edge) < 0.15, `edge as drawn ${edge.toFixed(2)}, measured ${button.edge.ratio}`);
  assert.ok(button.failures.some((f) => f.startsWith("edge of button")), button.failures.join("; "));
});
