import assert from "node:assert/strict";
import { test } from "node:test";
import { ageOf, formatMoment, formatTime, formatValue } from "../src/page/canvas/format.ts";

const now = new Date(2026, 10, 24, 10, 0).getTime();
const at = (...d: [number, number, number, number?, number?]) => new Date(d[0], d[1], d[2], d[3] ?? 0, d[4] ?? 0).getTime();

test("a number and an amount, in English and in Dutch", () => {
  const both = (v: Parameters<typeof formatValue>[0]) => [formatValue(v, "en", now), formatValue(v, "nl", now)];
  assert.deepEqual(both({ as: "number", value: 1234.5 }), ["1,234.5", "1.234,5"]);
  assert.deepEqual(both({ as: "number", value: "3" }), ["3", "3"], "a number the result gave as text");
  assert.deepEqual(both({ as: "number", value: 1.1634 }), ["1.16", "1,16"]);
  assert.deepEqual(both({ as: "amount", value: 18420, currency: "USD" }), ["$18,420", "$\u00a018.420"]);
  assert.deepEqual(both({ as: "amount", value: 240.5, currency: "EUR" }), ["€240.50", "€\u00a0240,50"]);
  assert.deepEqual(both({ as: "number", value: "about twelve" }), ["about twelve", "about twelve"], "no number in it: as it came");
});

test("a number with its unit, as the engine draws it: written with the unit in each language; one the browser does not know, the number alone", () => {
  const both = (v: Parameters<typeof formatValue>[0]) => [formatValue(v, "en", now), formatValue(v, "nl", now)];
  assert.deepEqual(both({ as: "number", value: 11, unit: "celsius" }), ["11°C", "11°C"]);
  assert.deepEqual(both({ as: "number", value: 4.25, unit: "kilometer-per-hour" }), ["4.25 km/h", "4,25 km/u"]);
  assert.deepEqual(both({ as: "number", value: 42, unit: "no-such-unit" }), ["42", "42"]);
});

test("a time as short as a tile wants it: today, this week, further, another year", () => {
  assert.deepEqual([formatValue({ as: "time", value: at(2026, 10, 24, 9, 30) }, "en", now), formatValue({ as: "time", value: at(2026, 10, 24, 9, 30) }, "nl", now)], ["09:30", "09:30"]);
  assert.equal(formatValue({ as: "time", value: new Date(at(2026, 10, 23, 16, 30)).toISOString() }, "en", now), "Mon 16:30", "an ISO time too");
  assert.equal(formatValue({ as: "time", value: at(2026, 10, 23, 16, 30) }, "nl", now), "ma 16:30");
  assert.deepEqual([formatTime(at(2026, 10, 26), "en", now), formatTime(at(2026, 10, 26), "nl", now)], ["Thu", "do"], "a day without a time of its own");
  assert.deepEqual([formatTime(at(2026, 11, 2), "en", now), formatTime(at(2026, 11, 2), "nl", now)], ["2 Dec", "2 dec"]);
  assert.equal(formatTime(at(2025, 11, 2), "en", now), "2 Dec 2025");
  assert.deepEqual([formatMoment(at(2026, 10, 26), "en", now), formatMoment(at(2026, 10, 26), "nl", now)], ["Thu 00:00", "do 00:00"], "a moment at midnight keeps its time: the next refresh");
  assert.equal(formatValue({ as: "time", value: "next week" }, "en", now), "next week", "not a time: as it came");
});

test("text stays text; a value the result did not have is an empty place", () => {
  assert.equal(formatValue({ as: "text", value: "<img src=x onerror=alert(1)>" }, "en", now), "<img src=x onerror=alert(1)>");
  assert.equal(formatValue({ as: "text", value: 42 }, "nl", now), "42");
  assert.equal(formatValue(null, "en", now), "–");
});

test("how old a result is", () => {
  const both = (ms: number) => [ageOf(now - ms, "en", now), ageOf(now - ms, "nl", now)];
  assert.deepEqual(both(20_000), ["just now", "zojuist"]);
  assert.deepEqual(both(12 * 60_000), ["12 min ago", "12 min. geleden"]);
  assert.deepEqual(both(3 * 3_600_000), ["3 hr ago", "3 uur geleden"]);
  assert.deepEqual(both(30 * 3_600_000), ["yesterday", "gisteren"]);
  assert.deepEqual(both(4 * 86_400_000), ["4 days ago", "4 dagen geleden"]);
});

test("a language other than English or Dutch writes in its own tag's way", () => {
  assert.equal(formatValue({ as: "number", value: 1234.5 }, "de", now), "1.234,5");
  assert.equal(formatValue({ as: "amount", value: 240, currency: "EUR" }, "fr", now), "240 €");
  assert.equal(formatValue({ as: "number", value: 1234.5 }, "pt-BR", now), "1.234,5");
  assert.equal(ageOf(now - 30 * 3_600_000, "de", now), "gestern");
});

test("decimals (widget format 6): a number or an amount always shows that many, in each language, so a column does not jump", () => {
  assert.equal(formatValue({ as: "amount", value: 0.2314, currency: "EUR", decimals: 3 }, "en"), "€0.231");
  assert.equal(formatValue({ as: "amount", value: 0.2, currency: "EUR", decimals: 3 }, "nl"), "€\u00a00,200");
  assert.equal(formatValue({ as: "amount", value: 12, currency: "EUR", decimals: 0 }, "en"), "€12");
  assert.equal(formatValue({ as: "number", value: 7, decimals: 2 }, "en"), "7.00");
  assert.equal(formatValue({ as: "number", value: 7.25, unit: "celsius", decimals: 0 }, "nl"), "7°C");
  assert.equal(formatValue({ as: "amount", value: 0.2314, currency: "EUR" }, "en"), "€0.23", "without decimals as before");
});
