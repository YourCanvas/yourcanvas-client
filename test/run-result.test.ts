import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fixedReads, namedAccounts, readLabel, rowOf, shownRead, type Row, type Shown } from "../src/page/run-result.ts";
import type { Account, Operation } from "@yourcanvas/protocol/contracts/connection-engine";
import type { Result } from "@yourcanvas/protocol/contracts/assistant-engine";

type Fixture = { source: string; id: string; output: { properties: Record<string, { items?: { properties: Record<string, unknown>; required: string[] } }>; required: string[] }; sample: Record<string, unknown> };
const fixtures: Fixture[] = JSON.parse(readFileSync(new URL("fixtures/read-outputs.json", import.meta.url), "utf8"));
const sample = (source: string, id: string) => fixtures.find((f) => f.source === source && f.id === id)!.sample;

const how = { locale: "en-GB", timeZone: "Europe/Amsterdam", now: Date.parse("2026-11-22T12:00:00Z") };
const rows = (s: Shown): Row[] => (assert.equal(s.kind, "rows"), (s as Extract<Shown, { kind: "rows" }>).rows);
const allWords = (s: Shown | Row): string => JSON.stringify(s);

test("the samples have exactly the fields their read's output schema gives", () => {
  for (const f of fixtures) {
    assert.deepEqual(Object.keys(f.sample).sort(), [...f.output.required].sort(), `${f.source} ${f.id}`);
    for (const [key, schema] of Object.entries(f.output.properties)) {
      if (!schema.items) continue;
      for (const item of f.sample[key] as Record<string, unknown>[]) assert.deepEqual(Object.keys(item).sort(), [...schema.items.required].sort(), `${f.source} ${f.id}`);
    }
  }
});

test("a Gmail inbox is one row per mail: its subject first, then the sender, the date and unread in words, the first lines under", () => {
  const [first, second] = rows(shownRead(sample("gmail", "inbox.list"), how));
  assert.deepEqual(first, {
    lead: "Boiler service on Thursday",
    quiet: ["Jan de Vries", "jan@verhuurutrecht.nl", "19 Nov, 08:12", "Unread: yes"],
    text: ["Hi Anna, the installer can come on Thursday or Friday morning between 9 and 12. Which suits you better? Jan"],
  });
  assert.deepEqual(second!.quiet, ["Studio Haven", "facturen@studiohaven.nl", "18 Nov, 16:42", "Unread: no"]);
  assert.doesNotMatch(allWords(shownRead(sample("gmail", "inbox.list"), how)), /19a4c2e8f01b7d33|T07:12|true|false/, "no id, no raw date, no true or false");
  const nl = { ...how, lang: "nl" as const, locale: "nl-NL" };
  assert.deepEqual(rows(shownRead(sample("gmail", "inbox.list"), nl))[0]!.quiet, ["Jan de Vries", "jan@verhuurutrecht.nl", "19 nov, 08:12", "Ongelezen: ja"]);
  assert.deepEqual(rowOf({ subject: "Re: Rollout plan", unread: true, messages: 3, lastFromMe: false, score: 2 }, nl).quiet, ["Ongelezen: ja", "Berichten: 3", "Laatste van jou: nee", "Score: 2"]);
  assert.deepEqual(shownRead({ unread: false, label: null }, nl), { kind: "fields", fields: [["Ongelezen", { kind: "words", words: "nee" }], ["Label", { kind: "words", words: "geen" }]] });
});

test("Reddit posts lead with their title and name a number by its field; an id, a link and nothing are left out", () => {
  const [first, second] = rows(shownRead(sample("reddit", "feed.list"), how));
  assert.deepEqual(first, {
    lead: "Fewer trains between Utrecht and Amersfoort this weekend",
    quiet: ["Netherlands", "spoorfan", "Score: 412", "Comments: 88", "19 Nov, 07:30"],
  });
  assert.deepEqual(second!.quiet, ["Utrecht", "broodje_kaas", "18 Nov, 21:05"], "a score of null says nothing");
  assert.doesNotMatch(allWords(shownRead(sample("reddit", "feed.list"), how)), /t3_|https:/);
  assert.deepEqual(rows(shownRead(sample("reddit", "post.comments"), how)), [{
    lead: "utrechter",
    quiet: ["Score: 57", "19 Nov, 08:01"],
    text: ["NS says the work runs until Monday 06:00, buses go every 15 minutes from Utrecht Centraal."],
  }]);
  assert.deepEqual(rows(shownRead(sample("reddit", "search.list"), how)), [], "a read that found nothing is an empty list");
});

test("X posts lead with the name, else the handle; the post's text under", () => {
  const [first, second] = rows(shownRead(sample("x", "home.list"), how));
  assert.equal(first!.lead, "NS");
  assert.deepEqual(first!.quiet, ["NS_online", "19 Nov, 09:00"]);
  assert.doesNotMatch(allWords(first!), /https:|1858203947120394752/);
  assert.match(first!.text![0]!, /^This weekend fewer trains/);
  assert.equal(second!.lead, "annadevries", "an empty name says nothing: the first short text leads");
  assert.deepEqual(second!.quiet, ["18 Nov, 20:10"]);
  assert.equal(rows(shownRead(sample("x", "profile.posts"), how))[0]!.lead, "annadevries");
});

test("any other shape is name: value lines, names in words, values readable, ids and links left out; only what is not an object is preformatted", () => {
  assert.deepEqual(shownRead(sample("gmail", "mail.open"), how), { kind: "fields", fields: [
    ["From", { kind: "words", words: "Jan de Vries" }],
    ["From address", { kind: "words", words: "jan@verhuurutrecht.nl" }],
    ["Subject", { kind: "words", words: "Boiler service on Thursday" }],
    ["Sent at", { kind: "words", words: "19 Nov, 08:12" }],
    ["Text", { kind: "words", words: "Hi Anna,\n\nThe installer can come on Thursday or Friday morning between 9 and 12. Which suits you better?\n\nJan" }],
  ] });
  assert.deepEqual(shownRead({ postId: "t3_x", url: "https://example.test/a", note: "kept" }, how), { kind: "fields", fields: [["Note", { kind: "words", words: "kept" }]] });
  assert.deepEqual(shownRead({ total: 1250, found: true, tags: ["rain", "trains"], last_seen: null, items: [{ title: "One" }] }, how), { kind: "fields", fields: [
    ["Total", { kind: "words", words: "1,250" }],
    ["Found", { kind: "words", words: "yes" }],
    ["Tags", { kind: "words", words: "rain, trains" }],
    ["Last seen", { kind: "words", words: "none" }],
    ["Items", { kind: "rows", rows: [{ lead: "One", quiet: [] }] }],
  ] });
  assert.deepEqual(shownRead({ page: { next: "b", posts: [{ title: "Two", nested: { a: 1 } }] } }, how), { kind: "fields", fields: [
    ["Page", { kind: "fields", fields: [
      ["Next", { kind: "words", words: "b" }],
      ["Posts", { kind: "fields", fields: [["1", { kind: "fields", fields: [["Title", { kind: "words", words: "Two" }], ["Nested", { kind: "fields", fields: [["A", { kind: "words", words: "1" }]] }]] }]] }],
    ] }],
  ] }, "a list of objects that are not flat is numbered fields");
  assert.deepEqual(shownRead("Just a line of text", how), { kind: "text", text: "Just a line of text" });
  assert.deepEqual(shownRead(42, how), { kind: "text", text: "42" });
  assert.deepEqual(shownRead(null, how), { kind: "text", text: "null" });
});

test("every item of a long list is a row, in order: the screen shows the first ten until Show all", () => {
  const many = { items: Array.from({ length: 23 }, (_, i) => ({ title: `Post ${i + 1}` })) };
  assert.deepEqual(rows(shownRead(many, how)).map((r) => r.lead), many.items.map((i) => i.title));
});

test("only a fixed run's result has reads to show, each as the engine keeps it: what was read and its output", () => {
  const result = (json?: unknown): Result => ({ task: "t", run: 1, at: 0, markdown: "x", ...(json === undefined ? {} : { json }) });
  const reads = [{ account: "acc-g", operation: "inbox.list", input: { limit: 20 }, output: sample("gmail", "inbox.list") }];
  assert.deepEqual(fixedReads(result({ reads, woken: [{ id: "a" }] }), "fixed run"), reads);
  assert.equal(fixedReads(result({ reads }), "agent run"), undefined);
  assert.equal(fixedReads(result({ reads }), "one question"), undefined);
  assert.equal(fixedReads(result(), "fixed run"), undefined);
  assert.equal(fixedReads(result({ reads: "no" }), "fixed run"), undefined);
  assert.deepEqual(fixedReads(result({ reads: [null] }), "fixed run"), [{}]);
});

test("a summary line that names a known account by its id names it by its name", () => {
  const accounts = [{ id: "1902a3c0-5b1e-4d2a-9f00-3c1d2e4f5a6b", name: "anna.devries@gmail.com" }] as Account[];
  assert.equal(namedAccounts("A fixed run of 2 reads:\n- inbox.list on 1902a3c0-5b1e-4d2a-9f00-3c1d2e4f5a6b\n- feed.list on 77aa0000-0000-4000-8000-000000000000", accounts),
    "A fixed run of 2 reads:\n- inbox.list on anna.devries@gmail.com\n- feed.list on 77aa0000-0000-4000-8000-000000000000");
});

test("each read of a run with more than one is named by its operation's title and its account's name", () => {
  const accounts = [{ id: "acc-g", source: "gmail", name: "anna@gmail.test" }, { id: "acc-r", source: "reddit", name: "u/annadv" }] as Account[];
  const operations = [{ source: "gmail", id: "inbox.list", title: "List inbox" }] as Operation[];
  assert.equal(readLabel({ account: "acc-g", operation: "inbox.list" }, accounts, operations), "List inbox on anna@gmail.test");
  assert.equal(readLabel({ account: "acc-r", operation: "feed.list" }, accounts, operations), "Feed list on u/annadv");
  assert.equal(readLabel({ account: "acc-gone", operation: "home.list" }, accounts, operations), "Home list");
  assert.equal(readLabel({}, accounts, operations), "A read");
  assert.equal(readLabel({ account: "acc-g", operation: "inbox.list" }, accounts, operations, "nl"), "List inbox op anna@gmail.test");
  assert.equal(readLabel({}, accounts, operations, "nl"), "Lezen");
});
