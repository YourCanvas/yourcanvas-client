import assert from "node:assert/strict";
import { test } from "node:test";
import type { Task } from "../src/lib/types.ts";
import { planOf } from "../src/page/builder/build.ts";
import { conditionWords } from "../src/page/list-words.ts";
import { stepLines } from "../src/page/steps.ts";

const feeds = { id: "emerce", account: "acc-e", operation: "items.list", input: { limit: 5 } };
const fd = { id: "fd", account: "acc-f", operation: "items.list", input: { limit: 5 } };
const news = { id: "news", list: {
  from: [{ $from: "emerce", items: "items", tag: { source: "Emerce" } }, { $from: "fd", items: "items", tag: { source: "FD" } }],
  where: [{ not: { field: "title", matches: "^Sponsored:" } }], orderBy: { field: "published", dir: "desc" as const }, limit: 5,
} };
const forecast = { id: "forecast", account: "acc-w", operation: "forecast.hours", input: {} };
const weekend = { id: "weekend", list: {
  from: [{ $from: "forecast", items: "hours" }], where: [{ field: "at", weekday: ["sat" as const, "sun" as const] }],
  group: { by: "at", per: "day" as const }, totals: { low: { min: "temperature" }, high: { max: "temperature" }, rain: { sum: "rain" } },
  orderBy: { field: "key", dir: "asc" as const }, limit: 2,
} };
const task = (steps: object[]): Task => ({ name: "t", kind: "fixed run", what: { steps }, accounts: ["acc-e", "acc-f", "acc-w"], when: "by hand" });
const accounts = [{ id: "acc-e", source: "feeds", name: "Emerce", settings: {}, addedAt: "" }, { id: "acc-f", source: "feeds", name: "FD", settings: {}, addedAt: "" }, { id: "acc-w", source: "weather", name: "Weather", settings: {}, addedAt: "" }];

test("a list step reads as one list of its steps, then what it keeps, groups, adds up, orders and how many", () => {
  const lines = stepLines(task([feeds, fd, news]), accounts as any, []);
  assert.deepEqual(lines[2], { id: "news", n: 3, action: false, what: "One list of steps 1 and 2",
    how: "Each says where it came from (Emerce and FD). Keeps those where not ‘Title’ matches “^Sponsored:”. Ordered by published, highest or newest first. Keeps the first 5." });
  assert.deepEqual(stepLines(task([forecast, weekend]), accounts as any, [])[1], { id: "weekend", n: 2, action: false, what: "One list from step 1",
    how: "Keeps those where ‘At’ is on Sat or Sun. One line per day of at, with low as the lowest of temperature, high as the highest of temperature and rain as the sum of rain. Ordered by day, lowest or oldest first. Keeps the first 2." });
});

test("a proposal's plan says a list step in the person's language, and names only the sources it reads", () => {
  const names = { accounts, packages: [{ id: "weather", name: "Weather", kind: "open" }], operations: [] } as any;
  const nl = planOf(task([forecast, weekend]), names, "nl");
  assert.deepEqual(nl.steps.map((s) => s.text), ["forecast.hours, op Weather",
    "Eén lijst uit stap 1. Houdt die waar ‘Tijd’ op za of zo is. Eén regel per dag van tijd, met laagste als de laagste van temperatuur, hoogste als de hoogste van temperatuur en regen als de som van regen. Op dag, laagste of oudste eerst. Houdt de eerste 2."]);
  assert.equal(nl.sources, "Weather");
});

test("every test and combinator has its words", () => {
  const said = (c: object) => conditionWords(c as any, "en");
  assert.equal(said({ field: "region", in: ["zuid", "heel Nederland"] }), "‘Region’ is “zuid” or “heel Nederland”");
  assert.equal(said({ field: "end", after: "now" }), "‘End’ is after now");
  assert.equal(said({ field: "published", after: "now", days: -1 }), "‘Published’ is after 1 day ago");
  assert.equal(said({ field: "start", before: "now", days: 7 }), "‘Start’ is before 7 days from now");
  assert.equal(said({ all: [{ any: [{ field: "a", equals: 1 }, { field: "b", equals: 2 }] }, { field: "c", equals: 3 }] }), "(‘A’ is 1 or ‘B’ is 2) and ‘C’ is 3");
  assert.equal(said({ any: [{ field: "a", equals: 1 }, { all: [{ field: "b", equals: 2 }, { field: "c", equals: 3 }] }] }), "‘A’ is 1 or (‘B’ is 2 and ‘C’ is 3)");
  assert.equal(said({ not: { any: [{ field: "a", equals: 1 }, { field: "b", equals: 2 }] } }), "not (‘A’ is 1 or ‘B’ is 2)");
  assert.equal(said({ field: "start", day: "tomorrow" }), "‘Start’ is tomorrow");
  assert.equal(said({ any: [{ field: "score", above: 100 }, { field: "comments", below: 3 }] }), "‘Score’ is above 100 or ‘Comments’ is below 3");
  assert.equal(said({ all: [{ field: "title", contains: "down" }, { field: "status", equals: true }] }), "‘Title’ has “down” and ‘Status’ is yes");
  assert.equal(conditionWords({ field: "end", after: "now" }, "nl"), "‘Einde’ na nu is");
});

test("in Dutch a list step says its fields in Dutch; a field it has no word for keeps its name; a field a condition tests is quoted as its run's result labels it, so it reads naturally", () => {
  const waiting = { id: "waiting", list: { from: [{ $from: "inbox", items: "items" }], where: [{ field: "lastFromMe", equals: false }], orderBy: { field: "receivedAt", dir: "asc" as const }, limit: 20 } };
  const inbox = { id: "inbox", account: "acc-e", operation: "inbox.list", input: {} };
  assert.equal(stepLines(task([inbox, waiting]), accounts as any, [], "nl")[1]!.how, "Houdt die waar ‘Laatste van jou’ nee is. Op ontvangen, laagste of oudste eerst. Houdt de eerste 20.");
  assert.equal(stepLines(task([inbox, waiting]), accounts as any, [], "en")[1]!.how, "Keeps those where ‘Last from me’ is no. Ordered by received at, lowest or oldest first. Keeps the first 20.");
  assert.equal(conditionWords({ all: [{ field: "unread", equals: true }, { field: "starred", in: [false, true] }] } as any, "nl"), "‘Ongelezen’ ja is en ‘Starred’ nee of ja is");
  const holidays = { id: "next", list: { from: [{ $from: "inbox", items: "years.holidays.regions", carry: ["name"] }], group: { by: "name" }, totals: { from: { min: "start" }, until: { max: "end" } }, orderBy: { field: "from", dir: "asc" as const }, limit: 8 } };
  assert.equal(stepLines(task([inbox, holidays as any]), accounts as any, [], "nl")[1]!.how, "Eén regel per naam, met vanaf als de laagste van begin en tot als de hoogste van einde. Op vanaf, laagste of oudste eerst. Houdt de eerste 8.");
});

test("Discover draws a widget file's list step from its reads' samples, and every condition of a tone or count with the protocol's meets", async () => {
  const { exampleOf } = await import("../src/page/ideas/widgets.ts");
  const { drawFrom } = await import("../src/lib/canvases.ts");
  const file = {
    format: 6, id: "two", version: 1, group: "follow", wall: "sea-of-cloud", name: "Two", line: "Two feeds.", taskName: "Two", when: { rrule: "FREQ=HOURLY" },
    steps: [{ id: "a", source: "feeds", operation: "items.list" }, { id: "b", source: "reddit", operation: "feed.list" },
      { id: "all", list: { from: [{ $from: "a", items: "items", tag: { source: "News" } }, { $from: "b", items: "items", tag: { source: "Reddit" } }], limit: 5 } }],
    tile: { view: { type: "repeat", items: { $from: "all", path: "items" }, item: { type: "col", children: [{ type: "text", value: { $item: "title", as: "text" } }, { type: "text", role: "meta", value: { $item: "source", as: "text" } }] } } },
    sample: { a: { items: [{ title: "One" }] }, b: { items: [{ title: "Two" }] } },
  };
  const { viewWords } = await import("./support/views.ts");
  assert.deepEqual(viewWords(exampleOf(file as any, "en", {}, (id) => id).view), ["One", "News", "Two", "Reddit"]);
  const result = { run: 1, at: Date.now(), json: { steps: { a: { items: [{ title: "Investigating: slow" }, { title: "Resolved: fine" }] } } } };
  const list = drawFrom({ task: "t", view: { type: "repeat", items: { $from: "a", path: "items" }, item: { type: "text", value: { $item: "title" }, tone: { bad: { field: "title", matches: "^Investigating" } } } } }, result).view;
  assert.deepEqual(list.type === "repeat" && list.items.map((i) => i.block.tone), ["bad", null]);
  const figure = drawFrom({ task: "t", view: { type: "text", role: "figure", value: { count: { $from: "a", path: "items", where: { any: [{ field: "title", contains: "slow" }, { field: "title", contains: "down" }] } } } } }, result).view;
  assert.deepEqual(figure.type === "text" && figure.parts, [{ value: { as: "number", value: 1 } }]);
});
