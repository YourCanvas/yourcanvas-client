import assert from "node:assert/strict";
import { test } from "node:test";
import type { Client } from "../src/lib/client.ts";
import { optionsOf, readOptions } from "../src/page/canvas/read-options.ts";

const FROM = { operation: "boards", items: "data.boards", value: "url", label: "name", hint: "workspace.displayName" };

test("a read's options are each item's value, label and hint by their paths; each value once, an item without a value left out", () => {
  const output = { data: { boards: [
    { url: "https://trello.com/b/1", name: "Website relaunch", workspace: { displayName: "Studio" } },
    { url: "https://trello.com/b/2", name: null, workspace: null },
    { url: "https://trello.com/b/1", name: "Twice", workspace: { displayName: "Studio" } },
    { url: null, name: "No link" },
    { url: 42, name: "  Spaced   out  " },
    { url: "Book  club", name: "Book  club" },
    { url: "two\nlines", name: "Two lines" },
  ] } };
  assert.deepEqual(optionsOf(output, FROM), [
    { value: "https://trello.com/b/1", label: "Website relaunch", hint: "Studio" },
    { value: "https://trello.com/b/2", label: "https://trello.com/b/2" },
    { value: "42", label: "Spaced out" },
    { value: "Book  club", label: "Book club" },
  ], "the value kept exactly as a step takes it again, the label tidied");
  assert.deepEqual(optionsOf({ data: { boards: "none" } }, FROM), []);
  assert.deepEqual(optionsOf(null, FROM), []);
});

test("the options are read once per read and account as a lookup, and read again after a failure", async () => {
  const asked: unknown[] = [];
  let fail = true;
  const client = { engine: async (method: string, path: string, body: unknown) => {
    asked.push({ method, path, body });
    return { result: fail ? { outcome: "failed", reason: "signed-out" } : { outcome: "verified", output: { data: { boards: [{ url: "u", name: "Board" }] } } } };
  } } as unknown as Client;
  const from = { ...FROM, account: "acc-trello-x" };
  await assert.rejects(readOptions(client, from), /signed-out/);
  fail = false;
  assert.deepEqual(await readOptions(client, from), [{ value: "u", label: "Board" }]);
  assert.deepEqual(await readOptions(client, from), [{ value: "u", label: "Board" }]);
  assert.equal(asked.length, 2, "kept while the page is open, never after a failure");
  assert.deepEqual(asked[1], { method: "POST", path: "/tryouts", body: { account: "acc-trello-x", operation: "boards", input: {}, lookup: true } });
});
