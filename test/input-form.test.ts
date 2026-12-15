import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fieldTitle, formOf, inputOf, jsonStart, problemOf, startValues, type Field } from "../src/page/input-form.ts";

const real: { source: string; id: string; input: unknown }[] = JSON.parse(readFileSync(new URL("./fixtures/operations.json", import.meta.url), "utf8"));
const schema = (source: string, id: string) => real.find((o) => o.source === source && o.id === id)!.input;
const form = (source: string, id: string) => formOf(schema(source, id))!;
const problems = (fields: Field[], values: Record<string, string>) => Object.fromEntries(fields.map((f) => [f.key, problemOf(f, values[f.key]!)]).filter(([, p]) => p));

test("every read of reddit, x and gmail is a form, with a field per property in the schema's order", () => {
  assert.equal(real.length, 7);
  for (const o of real) assert.ok(formOf(o.input), `${o.source} ${o.id} is a form`);
  assert.deepEqual(form("reddit", "feed.list").map((f) => [f.key, f.kind, f.required]), [["subreddit", "text", false], ["sort", "choice", false], ["limit", "integer", true]]);
  assert.deepEqual(form("reddit", "post.comments").map((f) => [f.key, f.kind, f.required]), [["post", "text", true], ["sort", "choice", false], ["limit", "integer", true]]);
  assert.deepEqual(form("reddit", "search.list").map((f) => [f.key, f.kind, f.required]), [["query", "text", true], ["subreddit", "text", false], ["sort", "choice", false], ["time", "choice", false]]);
  assert.deepEqual(form("x", "profile.posts").map((f) => [f.key, f.kind, f.required]), [["handle", "text", true], ["limit", "integer", true]]);
  assert.deepEqual(form("gmail", "mail.open").map((f) => [f.key, f.kind, f.required]), [["id", "text", true]]);
  assert.deepEqual(form("gmail", "inbox.list"), [], "a read without properties shows no input at all");
});

test("a field is labelled from its title, else its name in words; its description is its help", () => {
  const [post] = form("reddit", "post.comments");
  assert.equal(post!.label, "Post");
  assert.equal(post!.help, "The post id, as in /comments/<id>/ (without t3_).");
  assert.equal(form("x", "home.list")[0]!.label, "Limit");
  assert.deepEqual(form("reddit", "feed.list").find((f) => f.key === "sort"), { key: "sort", label: "Sort", required: false, kind: "choice", options: ["hot", "new", "top", "rising"] });
  const titled = formOf({ type: "object", properties: { count: { type: "integer", title: "How many posts" }, maxResults: { type: "integer" }, from_date: { type: "string" } } })!;
  assert.deepEqual(titled.map((f) => f.label), ["How many posts", "Max results", "From date"], "a title wins; a name in camelCase or with underscores in words");
});

test("X's timeline starts at a limit of 10, which is what is sent; nothing else is guessed", () => {
  const fields = form("x", "home.list");
  const values = startValues(fields)!;
  assert.deepEqual(values, { limit: "10" });
  assert.deepEqual(problems(fields, values), {});
  assert.deepEqual(inputOf(fields, values), { limit: 10 });
  const feed = form("reddit", "feed.list");
  assert.deepEqual(startValues(feed), { subreddit: "", sort: "", limit: "10" });
  assert.deepEqual(inputOf(feed, startValues(feed)!), { limit: 10 }, "an optional field left empty is not sent");
  assert.deepEqual(startValues(form("x", "profile.posts")), { handle: "", limit: "10" }, "a required handle is left to the person");
  const small = formOf({ type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 5 } }, required: ["limit"] })!;
  assert.deepEqual(startValues(small), { limit: "5" });
  const big = formOf({ type: "object", properties: { limit: { type: "integer", minimum: 20 } }, required: ["limit"] })!;
  assert.deepEqual(startValues(big), { limit: "20" });
  const optional = formOf({ type: "object", properties: { limit: { type: "integer", minimum: 1 } } })!;
  assert.deepEqual(startValues(optional), { limit: "" }, "only a required limit is filled in");
});

test("WhatsApp's chat list is a form; its limit starts at the schema's default, which is what is sent", () => {
  const chats = { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 300, default: 30, description: "At most this many chats, from the top. 30 when left out." } }, additionalProperties: false };
  const fields = formOf(chats)!;
  assert.deepEqual(fields, [{ key: "limit", label: "Limit", help: "At most this many chats, from the top. 30 when left out.", required: false, kind: "integer", minimum: 1, maximum: 300, default: 30 }]);
  assert.deepEqual(startValues(fields), { limit: "30" });
  assert.deepEqual(problems(fields, startValues(fields)), {});
  assert.deepEqual(inputOf(fields, startValues(fields)), { limit: 30 });
  assert.equal(formOf({ type: "object", properties: { limit: { type: "integer", default: 2.5 } } }), undefined, "a default that is no whole number is the JSON box");
});

test("a required field is filled in before the read can start; a value says what is wrong with it", () => {
  const comments = form("reddit", "post.comments");
  assert.deepEqual(problems(comments, startValues(comments)!), { post: "Fill this in." });
  assert.deepEqual(problems(comments, { post: "1abc2d", sort: "top", limit: "10" }), {});
  assert.deepEqual(inputOf(comments, { post: "1abc2d", sort: "top", limit: "10" }), { post: "1abc2d", sort: "top", limit: 10 });
  assert.deepEqual(problems(comments, { post: "t3_1abc2d", sort: "", limit: "0" }), { post: "That is not in the form this read takes.", limit: "Between 1 and 500." });
  assert.deepEqual(problems(comments, { post: "1abc2d", sort: "", limit: "2.5" }), { limit: "A whole number." });
  assert.deepEqual(problems(comments, { post: "1abc2d", sort: "", limit: "" }), { limit: "Fill this in." });
  const feed = form("reddit", "feed.list");
  assert.deepEqual(problems(feed, { subreddit: "r/Netherlands", sort: "", limit: "10" }), { subreddit: "That is not in the form this read takes." });
  assert.deepEqual(problems(feed, { subreddit: "Netherlands", sort: "rising", limit: "100" }), {});
  assert.deepEqual(problems(feed, { subreddit: "", sort: "best", limit: "10" }), { sort: "One of the choices." });
  const search = form("reddit", "search.list");
  assert.deepEqual(problems(search, { query: "x".repeat(201), subreddit: "", sort: "", time: "" }), { query: "At most 200 characters." });
  assert.deepEqual(problems(form("x", "profile.posts"), { handle: "@annadevries", limit: "10" }), { handle: "That is not in the form this read takes." });
  const bounds = formOf({ type: "object", properties: { a: { type: "integer", minimum: 3 }, b: { type: "integer", maximum: 3 }, c: { type: "string", minLength: 2 } } })!;
  assert.deepEqual(problems(bounds, { a: "2", b: "4", c: "x" }), { a: "At least 3.", b: "At most 3.", c: "At least 2 characters." });
  assert.deepEqual(problems(bounds, { a: "", b: "", c: "" }), {}, "an optional field may stay empty");
});

test("a schema a form cannot show falls back to the JSON box, filled with its required keys", () => {
  const cannot: unknown[] = [
    { type: "object", properties: { tags: { type: "array", items: { type: "string" } } } },
    { type: "object", properties: { when: { type: "object", properties: {} } } },
    { type: "object", properties: { score: { type: "number" } } },
    { type: "object", properties: { unread: { type: "boolean" } } },
    { type: "object", properties: { limit: { type: "integer", exclusiveMinimum: 0 } } },
    { type: "object", properties: { level: { enum: [1, 2, 3] } } },
    { type: "object", properties: { id: { type: "string", format: "uuid" } } },
    { type: "object", properties: { id: { type: "string", pattern: "(" } } },
    { type: "object", properties: { a: { type: "string" } }, required: ["b"] },
    { type: "object", properties: { a: { type: "string" } }, oneOf: [{ required: ["a"] }] },
    { type: "object", properties: { a: { type: "string" } }, additionalProperties: { type: "string" } },
    { type: "array" },
    "nonsense",
    null,
  ];
  for (const s of cannot) assert.equal(formOf(s), undefined, JSON.stringify(s));
  const tags = { type: "object", properties: { tags: { type: "array" }, query: { type: "string" }, limit: { type: "integer", maximum: 5 }, score: { type: "number" } }, required: ["tags", "query", "limit", "score"] };
  assert.deepEqual(JSON.parse(jsonStart(tags)), { tags: null, query: "", limit: 5, score: null });
  assert.equal(jsonStart({ type: "object", properties: { tags: { type: "array" } } }), "{}");
  assert.equal(jsonStart("nonsense"), "{}");
});

test("an input is named by its title in the operation's input, else by its key in words (a failed read back, the fields of an approval)", () => {
  const input = { type: "object", properties: { cc: { type: "string", title: "Copy to" }, body: { type: "string" }, to: { type: "string", title: " " } } };
  assert.equal(fieldTitle(input, "cc"), "Copy to");
  assert.equal(fieldTitle(input, "body"), "Body", "no title: the key in words, never the raw key");
  assert.equal(fieldTitle(input, "to"), "To");
  assert.equal(fieldTitle(undefined, "fromAddress"), "From address", "an operation no longer listed, or a tool without titles");
});
