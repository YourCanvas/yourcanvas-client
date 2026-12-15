import assert from "node:assert/strict";
import { test } from "node:test";
import { EVENTS, eventWords, hostOf, logRows, reasonWords, VALUES, valueWords, whoOf } from "../src/page/devices/log.ts";
import { logWords } from "../src/page/devices/words.ts";
import type { LogLine } from "@yourcanvas/protocol/contracts/connection-engine";

let n = 0;
const line = (event: string, detail: Record<string, unknown> | null = null, who = "engine"): LogLine =>
  ({ id: ++n, at: new Date(Date.UTC(2026, 10, 26, 9, 0, n)).toISOString(), who, event, detail });
const refused = (account: string, address: string, who = "token:t-1") => line("refused", { account, operation: "feed", by: "filter", method: "GET", address }, who);

test("refused requests of one account that follow each other are one row: their count, the hosts each once in the order first seen, the newest time", () => {
  n = 0;
  const lines = [
    line("read", { account: "acc-r", operation: "feed", outcome: "verified" }, "token:t-1"),
    refused("acc-r", "https://www.redditstatic.com/a.js"),
    refused("acc-r", "https://events.reddit.com/v2"),
    refused("acc-r", "https://www.redditstatic.com/b.css"),
    refused("acc-r", "gql.reddit.com:443", "engine"),
    line("action asked", { action: "act-7" }, "token:t-1"),
  ];
  const rows = logRows(lines);
  assert.deepEqual(rows.map((r) => r.kind), ["line", "blocked", "line"], "newest first");
  const blocked = rows[1]!;
  assert.equal(blocked.kind, "blocked");
  if (blocked.kind !== "blocked") return;
  assert.equal(blocked.count, 4);
  assert.equal(blocked.account, "acc-r");
  assert.deepEqual(blocked.hosts, ["www.redditstatic.com", "events.reddit.com", "gql.reddit.com"]);
  assert.equal(blocked.at, lines[4]!.at, "the newest line's time");
  assert.equal(blocked.key, lines[1]!.id, "keyed on its first line, so it keeps its key as lines join it");
});

test("a refusal of another account, or any line between, starts a new row", () => {
  n = 0;
  const rows = logRows([
    refused("acc-r", "https://a.test/"),
    refused("acc-x", "https://b.test/"),
    refused("acc-x", "https://b.test/x"),
    line("read", { account: "acc-x", operation: "timeline", outcome: "verified" }),
    refused("acc-x", "https://c.test/"),
  ]);
  assert.deepEqual(rows.map((r) => (r.kind === "blocked" ? `${r.account} ${r.count} ${r.hosts.join(",")}` : r.line.event)),
    ["acc-x 1 c.test", "read", "acc-x 2 b.test", "acc-r 1 a.test"]);
});

test("other equal lines that follow each other are one row with their count; lines that differ in who or detail are not", () => {
  n = 0;
  const read = (who: string, outcome = "verified") => line("read", { account: "acc-g", operation: "inbox", outcome }, who);
  const lines = [read("token:t-1"), read("token:t-1"), read("token:t-1"), read("token:t-2"), read("token:t-2", "failed"), line("view opened", null, "dev-l"), line("view opened", null, "dev-l")];
  const rows = logRows(lines);
  assert.deepEqual(rows.map((r) => (r.kind === "line" ? `${r.line.who} ${r.line.event} ${r.count}` : "blocked")),
    ["dev-l view opened 2", "token:t-2 read 1", "token:t-2 read 1", "token:t-1 read 3"]);
  assert.equal(rows.at(-1)!.at, lines[2]!.at, "the newest line's time");
  assert.equal(rows.at(-1)!.key, lines[0]!.id);
  assert.deepEqual(logRows([]), []);
});

test("a host is the name only: from an address, or a host and port; never a path; none when there is no name", () => {
  assert.equal(hostOf("https://www.reddit.com/r/all/top.json"), "www.reddit.com");
  assert.equal(hostOf("wss://Gateway.Example.test:8443/socket"), "gateway.example.test");
  assert.equal(hostOf("gql.reddit.com:443"), "gql.reddit.com");
  assert.equal(hostOf("[2001:db8::1]:443"), "2001:db8::1");
  assert.equal(hostOf("http://[2001:db8::1]/x"), "2001:db8::1");
  assert.equal(hostOf("data:text/plain,hi"), undefined);
  assert.equal(hostOf(""), undefined);
  assert.equal(hostOf("not an address"), undefined);
});

const ENGINE_EVENTS = [
  "sign-in started", "login filled in", "text pasted", "sign-in done pressed", "sign-in cancelled", "sign-in ended",
  "account added", "read switched on", "site icon", "view opened",
  "read", "page shape", "refused",
  "approval expiry set", "action asked", "action asked again", "action approved", "action denied", "action marked done", "action expired", "action finished",
  "token issued", "token revoked", "token ended",
  "read switched off", "read tested", "account removed", "source added", "source removed", "source updated", "source withdrawn", "source back",
  "catalogue taken", "catalogue refused",
  "read looked up",
];

test("the table knows every event the connection engine logs, each in English and in Dutch; an event it does not know is the engine's word", () => {
  assert.deepEqual(Object.keys(EVENTS).sort(), [...ENGINE_EVENTS].sort());
  for (const [event, words] of Object.entries(EVENTS)) {
    assert.ok(words.en && words.nl && words.en !== words.nl, event);
    assert.notEqual(words.en, event === "read" ? "" : event, `${event}: plain words, not the engine's shorthand`);
  }
  assert.equal(eventWords("read", "nl"), "lezen");
  assert.equal(eventWords("action asked", "en"), "asked for an action");
  assert.equal(eventWords("action asked", "nl"), "actie gevraagd");
  assert.equal(eventWords("site icon", "nl"), "icoon van de site gezocht");
  assert.equal(eventWords("something new", "nl"), "something new");
});

test("who did it: this device, the assistant (its tokens and the assistant engine's own key), the connections, a device by its name, else a device", () => {
  const devices = [{ id: "dev-ipad", name: "Kitchen iPad", fingerprint: "f", pairedAt: "2026-11-29T09:00:00.000Z", addedBy: "host", revokedAt: null, revokedBy: null }];
  for (const lang of ["en", "nl"] as const) {
    const w = logWords(lang);
    assert.deepEqual(["dev-me", "token:t-1", "assistant-engine", "engine", "dev-ipad", "dev-gone"].map((who) => whoOf(who, "dev-me", devices, w)),
      [w.thisDevice, w.assistant, w.assistant, w.connections, "Kitchen iPad", w.aDevice]);
  }
  assert.equal(whoOf("assistant-engine", "dev-me", [], logWords("en")), "Your assistant");
  assert.equal(whoOf("assistant-engine", "dev-me", [], logWords("nl")), "Je assistent");
});

test("every outcome the engine logs, a site icon's and a login's field, in both languages; one it does not know is its own word", () => {
  for (const v of ["verified", "failed", "error", "done", "uncertain", "signed in", "refused", "cancelled", "taken", "none", "username", "password"])
    assert.ok(VALUES[v]?.en && VALUES[v]!.nl !== VALUES[v]!.en, v);
  assert.equal(valueWords("verified", "en"), "verified");
  assert.equal(valueWords("verified", "nl"), "gelukt");
  assert.equal(valueWords("failed", "nl"), "mislukt");
  assert.equal(valueWords("refused", "nl"), "geweigerd");
  assert.equal(valueWords("taken", "nl"), "gevonden");
  assert.equal(valueWords("odd", "nl"), "odd");
});

test("why a line ended, in the person's language: a read's reason, an action's and an open source's; one it does not know is the engine's word", () => {
  const engine = ["changed", "engine-restarted", "error", "source withdrawn", "outside-origins", "moved", "refused-address", "too-many-redirects", "too-large", "too-slow", "unreachable", "service-error", "not-data"];
  for (const reason of engine) for (const lang of ["en", "nl"] as const) assert.notEqual(reasonWords(reason, lang), reason, `${reason} in ${lang}`);
  assert.notEqual(reasonWords("too-slow", "en"), reasonWords("too-slow", "nl"));
  assert.equal(reasonWords("signed-out", "nl"), "De site liet zien dat je bent uitgelogd.");
  assert.equal(reasonWords("engine-restarted", "en"), "The connections restarted while it ran.");
  assert.equal(reasonWords("something new", "nl"), "something new", "a Test all's own word, such as stopped, stays");
});
