import assert from "node:assert/strict";
import { test } from "node:test";
import type { DrawnTile, LibraryTile } from "../src/lib/canvases.ts";
import type { Account, CatalogueEntry, CatalogueServer, Operation, Package, Versions } from "@yourcanvas/protocol/contracts/connection-engine";
import { categoriesIn, countriesOf, found, foundServer, isGone, needsYou, readersOf, roadsOf } from "../src/page/sources/catalogue.ts";
import { SOURCES_WORDS } from "../src/page/sources/words.ts";
import { CATEGORIES } from "../src/lib/types.ts";

const entry = (id: string, name: string, category: string | undefined, titles: string[] = [], more: Partial<CatalogueEntry> = {}): CatalogueEntry =>
  ({ id, name, kind: "open", operations: titles.map((title, i) => ({ id: `r${i}`, title, effect: "read" })), added: false, ...(category ? { category } : {}), ...more }) as CatalogueEntry;

test("the categories: in the owner's order, each with how many sources it has, an empty one left out, an unknown word nowhere", () => {
  const sources = [entry("w", "Weather", "weather"), entry("r", "Reddit", "social"), entry("x", "X", "social"), entry("q", "Odd", "gardening"), entry("n", "None", undefined)];
  assert.deepEqual(categoriesIn(sources), [{ id: "social", n: 2 }, { id: "weather", n: 1 }]);
});

test("the five categories of source format 5 (work, media, travel, shopping, sport) are listed in order and named in English and Dutch", () => {
  const sources = [entry("s", "Strava", "sport"), entry("y", "YouTube", "media"), entry("n", "Notion", "work"), entry("b", "Bol", "shopping"), entry("t", "NS", "travel")];
  assert.deepEqual(categoriesIn(sources).map((c) => c.id), ["work", "media", "travel", "shopping", "sport"]);
  for (const lang of ["en", "nl"] as const) {
    for (const id of CATEGORIES) assert.ok(SOURCES_WORDS[lang].categories[id]?.trim(), `${lang} names ${id}`);
  }
  assert.deepEqual(CATEGORIES.slice(8).map((id) => SOURCES_WORDS.nl.categories[id]), ["Werk", "Films, muziek en video", "Reizen", "Winkelen", "Sport"]);
});

test("search: by name and by what it reads, in the person's language and in English, without regard to case or accents", () => {
  const nl = entry("weather", "Weer", "weather", ["Het weer nu"]);
  const en = entry("weather", "Weather", "weather", ["The weather now"]);
  assert.ok(found(nl, "weer"));
  assert.ok(found(nl, "WEATHER", en), "the English name");
  assert.ok(found(nl, "weather now", en), "an English read's title");
  assert.ok(!found(nl, "weather"), "without the English entry, only its own words");
  assert.ok(found(entry("c", "Café-agenda", "news"), "cafe"), "accents do not count");
  assert.ok(found(nl, "  "), "an empty search finds everything");
  assert.ok(!found(nl, "reddit", en));
});

test("search: matches a source's site host (without www.) and a two-version source's MCP url host, keeping order", () => {
  const mcp = (url: string): Versions => ({
    browser: { about: "Normal sign-in." },
    mcp: { about: "Own server.", needs: "own-app", url },
  });
  const gmail = entry("gmail", "Gmail", "mail", ["Inbox"], {
    about: "Read, sort and answer your mail.",
    site: "https://mail.google.com/mail/u/0",
    versions: mcp("https://gmailmcp.googleapis.com/mcp/v1"),
  });
  const consoleSrc = entry("search-console", "Search Console", "work", ["Sites"], {
    about: "Queries, clicks and indexing.",
    site: "https://search.google.com",
  });
  const reddit = entry("reddit", "Reddit", "social", ["Home"], {
    about: "Posts from your subreddits.",
    site: "https://www.reddit.com/r/all",
  });
  const openNoSite = entry("gold-price", "Gold price", "money", ["Spot price"], {
    about: "Current price of gold.",
  });
  const wwwMcp = entry("acme", "Acme", "tools", [], {
    versions: mcp("https://www.mcp.acme.example/v2"),
  });
  const malformed = entry("odd", "Odd", "tools", [], {
    site: "not a url",
    versions: mcp("also not a url"),
  });

  assert.ok(found(gmail, "google"), "site host matches brand");
  assert.ok(found(gmail, "GOOGLE"), "case-insensitive host match");
  assert.ok(found(gmail, "mail.google.com"), "full site host");
  assert.ok(found(gmail, "google mail"), "multi-word query across host and name/about");
  assert.ok(found(consoleSrc, "google"), "Search Console found via search.google.com");
  assert.ok(!found(gmail, "https"), "scheme is not matched");
  assert.ok(!found(gmail, "u/0"), "site path is not matched");
  assert.ok(found(gmail, "googleapis"), "two-version source MCP url host");
  assert.ok(found(gmail, "gmailmcp.googleapis.com"), "full MCP url host");
  assert.ok(!found(gmail, "v1"), "MCP url path is not matched");

  assert.ok(found(reddit, "reddit.com"), "site host without www.");
  assert.ok(!found(reddit, "www"), "leading www. is stripped from site");
  assert.ok(!found(reddit, "all"), "path of site is ignored");

  assert.ok(found(wwwMcp, "mcp.acme.example"), "MCP url host without www.");
  assert.ok(!found(wwwMcp, "www"), "leading www. is stripped from MCP url");
  assert.ok(!found(wwwMcp, "v2"), "path of MCP url is ignored");

  assert.ok(found(openNoSite, "gold"), "source without site matches by name");
  assert.ok(!found(openNoSite, "google"), "source without site does not match unrelated host");
  assert.ok(found(malformed, "odd") && !found(malformed, "not"), "malformed URLs are ignored safely");

  const nlGmail = entry("gmail", "Gmail", "mail", ["Postvak IN"], { site: "https://mail.google.com" });
  assert.ok(found(nlGmail, "google"), "localized entry matches site host directly");

  const ordered = [consoleSrc, reddit, gmail, openNoSite];
  assert.deepEqual(ordered.filter((s) => found(s, "google")).map((s) => s.id), ["search-console", "gmail"], "keeps existing order");
});

test("server search: matches name, about and address host (without www., scheme or path)", () => {
  const calendar: Pick<CatalogueServer, "name" | "about" | "address"> = {
    name: "Google Calendar",
    about: "Read and manage events.",
    address: "https://calendarmcp.googleapis.com/mcp/v1",
  };
  const acme: Pick<CatalogueServer, "name" | "about" | "address"> = {
    name: "Acme",
    about: "Project board.",
    address: "https://www.acme.example/mcp/v2",
  };
  assert.ok(foundServer(calendar, "google"));
  assert.ok(foundServer(calendar, "googleapis"));
  assert.ok(foundServer(calendar, "calendarmcp.googleapis.com"));
  assert.ok(!foundServer(calendar, "https"));
  assert.ok(!foundServer(calendar, "v1"));
  assert.ok(foundServer(acme, "acme.example"));
  assert.ok(!foundServer(acme, "www"));
  assert.ok(!foundServer(acme, "v2"));
  assert.ok(foundServer(acme, "   "), "empty query matches");
  assert.ok(foundServer({ name: "Plain", about: "Simple server." }, "simple"), "works without address");
});

test("countries in the person's language; none is everywhere", () => {
  assert.deepEqual(countriesOf(["NL", "BE"], "en"), ["Netherlands", "Belgium"]);
  assert.deepEqual(countriesOf(["NL"], "nl"), ["Nederland"]);
  assert.deepEqual(countriesOf(undefined, "en"), []);
});

test("what needs you: an account whose sign-in ended, a source withdrawn, a read on whose last test failed", () => {
  const at = new Date().toISOString();
  const accounts: Account[] = [
    { id: "a1", source: "mail", name: "anna", settings: {}, addedAt: at, session: { state: "signed-in", since: at } },
    { id: "a2", source: "mail", name: "werk", settings: {}, addedAt: at, session: { state: "signed-out", since: at } },
    { id: "a3", source: "weather", name: "Weather", settings: {}, addedAt: at },
  ];
  const packages: Package[] = [
    { id: "mail", name: "Mail", kind: "signed-in", category: "mail", settings: {}, operations: [] },
    { id: "gone", name: "Gone", kind: "open", category: "tools", settings: {}, operations: [], withdrawn: "It broke the site's terms." },
  ];
  const read = { source: "mail", title: "", description: "", effect: "read", digest: "d", input: {}, output: {} } as const;
  const operations: Operation[] = [
    { ...read, id: "inbox", on: ["a1"], test: { a1: { at, outcome: "failed", reason: "incomplete" }, a2: { at, outcome: "failed" } } },
    { ...read, id: "sent", on: ["a1"], test: { a1: { at, outcome: "verified" } } },
  ];
  const needs = needsYou({ packages, accounts, operations, signIns: {} });
  assert.deepEqual(needs.accounts.map((a) => a.id), ["a2"]);
  assert.deepEqual(needs.withdrawn.map((p) => p.id), ["gone"]);
  assert.deepEqual(needs.reads.map((r) => [r.op.id, r.account.id]), [["inbox", "a1"]]);
  assert.equal(needs.count, 3);
});

const tile = (task: string | null, source: DrawnTile["source"]): DrawnTile =>
  ({ task, view: { type: "col", children: [] }, hasDetail: false, at: null, run: null, problem: null, running: false, last: null, waiting: null, paused: null, source });
const kept = (id: number, t: DrawnTile, canvases: number[]): LibraryTile =>
  ({ id, origin: null, madeAt: null, leftAt: canvases.length ? null : 1, canvases, tile: t, label: t.task ?? "", task: null });

test("the widgets that read a source, from the Library: by the source or by one of its accounts, each task once with the canvases it is on, none when it is only in the Library", () => {
  const canvases = [{ id: 1, name: "Morning" }, { id: 2, name: "Work" }];
  const tiles = [
    kept(1, tile("weather today", [{ account: "w1", source: "weather", name: "Weather" }]), [1, 2]),
    kept(2, tile("mail", [{ account: "m1", source: "mail", name: "anna" }]), [1]),
    kept(3, tile("rain", [{ account: "w2", source: null, name: null }]), [2]),
    kept(4, tile(null, []), [2]),
    kept(5, tile("storm", [{ account: "w1", source: "weather", name: "Weather" }]), []),
    kept(6, tile("weather today", [{ account: "w1", source: "weather", name: "Weather" }]), [2]),
  ];
  assert.deepEqual(readersOf(tiles, canvases, "weather", ["w1", "w2"]), [{ task: "weather today", canvases: ["Morning", "Work"] }, { task: "rain", canvases: ["Work"] }, { task: "storm", canvases: [] }]);
  assert.deepEqual(readersOf(tiles, canvases, "news", []), []);
});

test("a widget whose source is gone: an account of it no longer listed, once the lists were read", () => {
  const accounts = [{ id: "m1" }] as Account[];
  assert.equal(isGone(tile("mail", [{ account: "m1", source: "mail", name: "anna" }]), accounts, true), false);
  assert.equal(isGone(tile("rain", [{ account: "w2", source: null, name: null }]), accounts, true), true);
  assert.equal(isGone(tile("rain", [{ account: "w2", source: null, name: null }]), accounts, false), false, "not before the lists were read");
  assert.equal(isGone(tile(null, []), accounts, true), false, "a widget without a source");
});

test("source road chips derive from kind and versions in key order, never from free-text via", () => {
  const browser = { about: "Normal sign-in." };
  const mcp = { about: "Own server.", needs: "own-app" as const, url: "https://mail.example/mcp" };
  const versions = { browser, mcp } as Versions;
  const reversed = { mcp, browser } as Versions;

  assert.deepEqual(roadsOf({ kind: "open" }), ["web"]);
  assert.deepEqual(roadsOf({ kind: "signed-in" }), ["browser"]);
  assert.deepEqual(roadsOf({ kind: "imap" }), ["imap"]);
  assert.deepEqual(roadsOf({}), ["browser"]);
  assert.deepEqual(roadsOf({ kind: "signed-in", versions }), ["browser", "mcp"]);
  assert.deepEqual(roadsOf({ kind: "signed-in", versions: reversed }), ["mcp", "browser"], "keeps versions' key order");
  assert.deepEqual(roadsOf({ kind: "signed-in", versions: {} as Versions }), ["browser"], "empty versions falls back to browser");
  assert.deepEqual(roadsOf({ kind: "open", versions }), ["web"], "open ignores versions");
  assert.deepEqual(roadsOf({ kind: "imap", versions }), ["imap"], "imap ignores versions");

  for (const lang of ["en", "nl"] as const) {
    assert.deepEqual(SOURCES_WORDS[lang].road, { web: "Via web", browser: "Via browser", mcp: "Via MCP", imap: "Via IMAP" });
    assert.equal(SOURCES_WORDS[lang].versions.name.browser, SOURCES_WORDS[lang].road.browser);
    assert.equal(SOURCES_WORDS[lang].versions.name.mcp, SOURCES_WORDS[lang].road.mcp);
  }
});

