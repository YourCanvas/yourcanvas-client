import assert from "node:assert/strict";
import { test } from "node:test";
import { everyOf, saysAge } from "../src/page/canvas/density.ts";

test("how old is said while it refreshes and up to a quarter of an hour after a read; never without a read", () => {
  const now = Date.now();
  assert.equal(saysAge(now - 15 * 60_000, false, now), true);
  assert.equal(saysAge(now - 16 * 60_000, false, now), false);
  assert.equal(saysAge(now - 3 * 3_600_000, true, now), true);
  assert.equal(saysAge(null, false, now), false);
});

test("how old is said again once the data is stale: older than twice the task's own interval, a task by hand after a day; not while its schedule is unknown", () => {
  const now = Date.now();
  const hour = 3_600_000;
  const hourly = everyOf({ rrule: "FREQ=HOURLY;INTERVAL=1" });
  assert.equal(hourly, hour);
  assert.equal(saysAge(now - 2 * hour, false, now, hourly), false, "twice the interval: not yet");
  assert.equal(saysAge(now - 2 * hour - 1, false, now, hourly), true, "older than twice the interval: stale");
  assert.equal(saysAge(now - 30 * 60_000, false, now, everyOf({ rrule: "FREQ=MINUTELY;INTERVAL=10" })), true, "every 10 minutes, 30 minutes old");
  assert.equal(saysAge(now - 30 * hour, false, now, everyOf({ rrule: "FREQ=DAILY;BYHOUR=8;BYMINUTE=0" })), false, "daily, 30 hours old");
  assert.equal(everyOf("by hand"), null);
  assert.equal(saysAge(now - 24 * hour, false, now, null), false, "by hand, a day old: not yet");
  assert.equal(saysAge(now - 24 * hour - 1, false, now, null), true, "by hand, after a day");
  assert.equal(saysAge(now - 30 * 24 * hour, false, now), false, "schedule unknown: only the quarter of an hour");
});
