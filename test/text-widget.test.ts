process.env.TZ = "Europe/Amsterdam";
import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTile, resolveTile } from "@yourcanvas/protocol/widget/tiles";
import type { Block } from "@yourcanvas/protocol/widget/blocks";
import type { DrawnTile } from "../src/lib/canvases.ts";
import { givenLines, linesOf, withLines, withoutWidgets } from "../src/lib/views.ts";
import { chipLabel, counted, isoWeek, lineText, localized, localValue, ownWords, partOfDay, takesGone, toNextMinute, type Part, type TextContext, writeLine } from "../src/page/canvas/text.ts";
import { CANVAS_WORDS } from "../src/page/canvas/words.ts";

const MORNING = Date.parse("2026-12-04T08:05:00Z");
const at = (iso: string) => Date.parse(iso);
const ctx = (more: Partial<TextContext> = {}): TextContext => ({
  lang: "en", now: MORNING, name: "Anna", canvas: "Morning", widgets: "Your 6 widgets are up to date.", widget: () => undefined, at: null, ...more,
});
const parts = (...p: Part[]): Part[] => p;
const write = (p: Part[], c: TextContext) => lineText(writeLine(p, c)).replace(/[\u00a0\u202f]/g, " ");
const BIG = parts({ local: "greeting" }, { text: ", " }, { local: "name" }, { text: "." });
const SMALL = parts({ local: "date" }, { text: " · " }, { local: "widgets" });

test("the default greeting in English and Dutch: month first in English, day first in Dutch", () => {
  assert.equal(write(BIG, ctx()), "Good morning, Anna.");
  assert.equal(write(SMALL, ctx()), "December 4 · Your 6 widgets are up to date.");
  const nl = ctx({ lang: "nl", widgets: CANVAS_WORDS.nl.sentence(6, 0) });
  assert.equal(write(BIG, nl), "Goedemorgen, Anna.");
  assert.equal(write(SMALL, nl), "4 december · Je 6 widgets zijn bijgewerkt.");
});

test("each local value in English and Dutch, a capital only at a line's start", () => {
  const values = (lang: "en" | "nl", hourCycle: "h23" | "h12") => Object.fromEntries((["greeting", "day", "date", "time", "week", "name", "canvas", "widgets"] as const)
    .map((local) => [local, localValue(local, ctx({ lang }), hourCycle)]));
  assert.deepEqual(values("en", "h23"), { greeting: "good morning", day: "Friday", date: "December 4", time: "09:05", week: "week 49", name: "Anna", canvas: "Morning", widgets: "Your 6 widgets are up to date." });
  assert.deepEqual(values("nl", "h23"), { greeting: "goedemorgen", day: "vrijdag", date: "4 december", time: "09:05", week: "week 49", name: "Anna", canvas: "Morning", widgets: "Your 6 widgets are up to date." });
  assert.match(values("en", "h12").time!, /^9:05\s?AM$/i, "the device's 12-hour clock");
  assert.equal(write(parts({ local: "week" }, { text: ", " }, { local: "day" }), ctx({ lang: "nl" })), "Week 49, vrijdag");
  assert.equal(write(parts({ text: "Het is " }, { local: "day" }, { text: ", " }, { local: "week" }), ctx({ lang: "nl" })), "Het is vrijdag, week 49");
  assert.equal(write(parts({ local: "canvas" }, { text: " — " }, { local: "greeting" }), ctx()), "Morning — good morning");
});

test("the part of the day: morning from 05:00, afternoon from 12:00, evening from 18:00 until 04:59", () => {
  const day = (h: number, m = 0) => new Date(2026, 11, 4, h, m);
  assert.deepEqual([day(4, 59), day(5), day(11, 59), day(12), day(17, 59), day(18), day(23, 59)].map(partOfDay),
    ["evening", "morning", "morning", "afternoon", "afternoon", "evening", "evening"]);
  assert.equal(write(BIG, ctx({ now: at("2026-12-04T13:30:00Z") })), "Good afternoon, Anna.");
  assert.equal(write(BIG, ctx({ lang: "nl", now: at("2026-12-04T19:00:00Z") })), "Goedenavond, Anna.");
});

test("no name: an empty value takes its separator along; a name still read shows nothing, never a dash", () => {
  assert.equal(write(BIG, ctx({ name: null })), "Good morning.");
  assert.equal(write(BIG, ctx({ name: "  " })), "Good morning.");
  assert.equal(write(BIG, ctx({ name: undefined })), "Good morning.", "while it is read");
  assert.equal(write(parts({ local: "day" }, { text: " · " }, { local: "name" }), ctx({ name: null })), "Friday");
  assert.equal(write(parts({ local: "name" }, { text: ", hello" }), ctx({ name: null })), ", hello", "only the separator before a value goes");
});

test("the minute and the midnight: the next tick on the minute; the day, date, week and greeting turn at midnight", () => {
  assert.equal(toNextMinute(at("2026-12-04T08:05:00.000Z")), 60_000);
  assert.equal(toNextMinute(at("2026-12-04T08:05:59.250Z")), 750);
  const before = ctx({ now: at("2026-12-06T22:59:00Z") });
  const after = ctx({ now: at("2026-12-06T23:00:00Z") });
  assert.deepEqual(["day", "date", "week", "greeting", "time"].map((l) => localValue(l as never, before, "h23")), ["Sunday", "December 6", "week 49", "good evening", "23:59"]);
  assert.deepEqual(["day", "date", "week", "greeting", "time"].map((l) => localValue(l as never, after, "h23")), ["Monday", "December 7", "week 50", "good evening", "00:00"]);
  assert.deepEqual([isoWeek(new Date(2026, 0, 1)), isoWeek(new Date(2027, 0, 1)), isoWeek(new Date(2026, 11, 31))], [1, 53, 53]);
});

const figure = (value: unknown, at: number | null = MORNING): DrawnTile => ({
  id: 9, task: "mail", view: { type: "text", role: "figure", key: "value", parts: [{ value: value as never }] }, hasDetail: false, at, run: 1, problem: null, running: false,
  last: null, waiting: null, paused: null, source: [],
});

test("a value from another widget, as that widget shows it; gone from the canvas a dash, and its menu says why", () => {
  const amount = figure({ as: "amount", value: 1840.5, currency: "EUR" });
  const here = ctx({ widget: (id) => (id === 7 ? { tile: amount, name: "Gmail" } : undefined) });
  const small = parts({ widget: { placement: 7, field: "value" } }, { text: " paid this month" });
  assert.equal(write(small, here), "€1,840.50 paid this month");
  assert.equal(write(small, { ...here, lang: "nl" }), "€ 1.840,50 paid this month");
  const gone = ctx();
  assert.deepEqual(writeLine(small, gone), [{ text: "–", value: true, gone: true }, { text: " paid this month" }]);
  const text: DrawnTile = { ...figure(null), kind: "text", view: { type: "col", children: [{ type: "text", role: "display", parts: BIG }, { type: "text", role: "body", parts: small }] } };
  assert.equal(takesGone(text, gone), true);
  assert.equal(takesGone(text, here), false);
  const loading = ctx({ widget: () => ({ tile: figure(null, null), name: "Gmail" }) });
  assert.equal(write(small, loading), " paid this month");
  const list: DrawnTile = { ...figure(null), view: { type: "repeat", total: 1, items: [{ block: { type: "text", role: "title", key: "text", parts: [{ value: { as: "text", value: "Jan Smit" } }] } }] } };
  assert.equal(write(parts({ text: "From " }, { widget: { placement: 3, field: "0.text" } }), ctx({ widget: () => ({ tile: list, name: "Inbox" }) })), "From Jan Smit");
  const drawn = localized(text.view, here);
  assert.deepEqual(linesOf(drawn).big?.parts, [{ text: "Good morning, Anna." }]);
  assert.deepEqual(linesOf(localized(figure(3).view, here)).big?.parts, [{ value: 3 }]);
});

test("a text widget with a task and a condition, in English and Dutch: resolved by the protocol as the engine resolves it", () => {
  const tile = parseTile({
    task: "weather", kind: "text",
    view: { type: "col", children: [
      { type: "text", role: "display", key: "big", parts: ["Utrecht, ", { $from: "now", path: "temperature", as: "number", unit: "celsius" }] },
      { type: "text", role: "body", key: "small", parts: [{ cases: { on: { $from: "now", path: "rain" }, when: [{ is: { above: 0.2 }, value: "Bring an umbrella." }], otherwise: "It stays dry." } }, " ", { local: "day" }] }] },
  });
  const result = (rain: number) => ({ task: "weather", run: 3, at: MORNING, markdown: "", json: { steps: { now: { temperature: 7.4, rain } } } });
  const lines = (r: ReturnType<typeof result> | undefined) => linesOf(resolveTile(tile, r).view) as { big: { parts: Part[] }; small: { parts: Part[] } };
  const wet = lines(result(1.2));
  assert.equal(write(wet.big.parts, ctx({ at: MORNING })), "Utrecht, 7.4°C");
  assert.equal(write(wet.small.parts, ctx({ at: MORNING })), "Bring an umbrella. Friday");
  assert.equal(write(wet.big.parts, ctx({ lang: "nl", at: MORNING })), "Utrecht, 7,4°C");
  assert.equal(write(lines(result(0)).small.parts, ctx({ lang: "nl", at: MORNING })), "It stays dry. vrijdag");
  assert.equal(write(lines(undefined).big.parts, ctx({ at: null })), "Utrecht");
  assert.equal(write(lines(undefined).big.parts, ctx({ at: MORNING })), "Utrecht, –");
  const quiet = parseTile({ ...tile, view: withLines(tile.view, givenLines(tile.view).big!.parts!, [{ local: "day" }, " · ", { cases: { on: { $from: "now", path: "rain" }, when: [{ is: { above: 0.2 }, value: "Umbrella." }], otherwise: "" } }]) });
  assert.equal(write((linesOf(resolveTile(quiet, result(0)).view).small!.parts), ctx({ at: MORNING })), "Friday");
  const w = CANVAS_WORDS.en;
  const given = givenLines(tile.view);
  assert.deepEqual([chipLabel(given.big!.parts![1]!, w, []), chipLabel(given.small!.parts![0]!, w, []), chipLabel({ local: "name" }, w, [])], ["temperature", "Depends on rain", "Your name"]);
  assert.equal(chipLabel({ widget: { placement: 7, field: "value" } }, w, [{ id: 7, tile: figure(1), name: "Gmail" }]), "Gmail · Value");
  assert.equal(chipLabel({ widget: { placement: 7, field: "value" } }, CANVAS_WORDS.nl, []), "Weg · Waarde");
  assert.equal(ownWords(given.small!.parts!), 1);
});

test("Edit text writes its two lines back into the view as given: in place, a small line added under the big one, or taken out", () => {
  const big = (parts: unknown[]) => ({ type: "text", role: "display", key: "big", parts }) as Block;
  const small = (parts: unknown[]) => ({ type: "text", role: "body", key: "small", parts }) as Block;
  const both: Block = { type: "col", gap: "xs", children: [big(["Hi"]), small(["there"])] };
  assert.deepEqual(withLines(both, ["Hello"], ["you"]), { type: "col", gap: "xs", children: [big(["Hello"]), small(["you"])] });
  assert.deepEqual(withLines(both, ["Hello"], []), { type: "col", gap: "xs", children: [big(["Hello"])] }, "an empty small line goes");
  assert.deepEqual(withLines(big(["Hi"]), ["Hi"], ["there"]), { type: "col", gap: "xs", children: [big(["Hi"]), small(["there"])] }, "a small line comes under");
  const shown = { ...small(["Umbrella"]), when: { on: { $result: "json.rain" }, is: { above: 0 } } } as Block;
  const more: Block = { type: "col", children: [big(["Hi"]), shown, { type: "dot", tone: "hi" }] };
  assert.deepEqual(withLines(more, ["Hey"], ["Take one"]), { type: "col", children: [big(["Hey"]), { ...shown, parts: ["Take one"] }, { type: "dot", tone: "hi" }] });
});

test("the canvas's counts leave text widgets out: an otherwise empty canvas still asks for a widget", () => {
  const p = (kind?: "text") => ({ tile: { kind } });
  assert.deepEqual(counted([p("text"), p(), p("text"), p()]).length, 2);
  assert.equal(CANVAS_WORDS.en.sentence(counted([p("text")]).length, 0), "Ask your assistant for a widget, or add one from Discover.");
  assert.equal(write(SMALL, ctx({ widgets: CANVAS_WORDS.en.sentence(0, 0) })), "December 4 · Ask your assistant for a widget, or add one from Discover.");
});

test("Edit text's hint says, in one short sentence, that the assistant can change it with values from a source and conditions, in English and Dutch", () => {
  const en = CANVAS_WORDS.en.text.dialog.ask;
  const nl = CANVAS_WORDS.nl.text.dialog.ask;
  assert.equal(en, "Your assistant can change the text too, with values from a source and conditions.");
  assert.equal(nl, "Je assistent kan de tekst ook aanpassen, met waarden uit een bron en voorwaarden.");
  for (const s of [en, nl]) assert.equal(s.split(". ").length, 1, "one sentence");
});

test("Undo follows a value from another widget in a list's item too, and drops one whose widget is gone (withoutWidgets)", () => {
  const item = (placement: number): Block => ({ type: "text", role: "body", parts: [{ $item: "title" }, " · ", { widget: { placement, field: "text" } }] } as Block);
  const view = { type: "col", children: [{ type: "repeat", items: { $result: "json.items" }, item: item(5) }] } as Block;
  const back = withoutWidgets(view, (p) => (p === 5 ? 9 : undefined));
  assert.equal(back.took, true);
  assert.deepEqual(back.view, { type: "col", children: [{ type: "repeat", items: { $result: "json.items" }, item: item(9) }] });
  const gone = withoutWidgets(view, () => undefined).view as unknown as { children: [{ item: { parts: unknown[] } }] };
  assert.deepEqual(gone.children[0].item.parts, [{ $item: "title" }, " · "]);
});
