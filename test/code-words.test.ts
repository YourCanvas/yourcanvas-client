import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { CODES, OUTCOMES, REASONS, type Coded, type Outcome } from "@yourcanvas/protocol/codes";
import { codeWords, outcomeSentence, outcomeWrong, reasonWords, UNKNOWN, wordedCodes, wordedOutcomes, wordedReasons } from "../src/page/code-words.ts";
import { FrontDoorError } from "../src/lib/errors.ts";
import { message } from "../src/page/words.ts";
import { connectWords } from "../src/page/connect/words.ts";
import { addDeviceWords } from "../src/page/devices/words.ts";
import { literals } from "./support/literals.ts";

test("every code and every outcome of the protocol has words in English and Dutch, and none more", () => {
  for (const lang of ["en", "nl"] as const) {
    assert.deepEqual([...wordedCodes(lang)].sort(), [...CODES].sort(), `codes in ${lang}`);
    assert.deepEqual([...wordedOutcomes(lang)].sort(), [...OUTCOMES].sort(), `outcomes in ${lang}`);
  }
});

test("every reason a read failed or an action was not done has words in English and Dutch: its own, or its code's; never the code, never a colon", () => {
  for (const lang of ["en", "nl"] as const) {
    assert.deepEqual(wordedReasons(lang).filter((r) => !(REASONS as readonly string[]).includes(r)), [], `no words for a reason the list lacks, in ${lang}`);
    for (const reason of REASONS) {
      const said = reasonWords(reason, lang);
      assert.ok(said && said !== reason && said !== UNKNOWN[lang], `${reason} in ${lang}: ${said}`);
      assert.match(said, /[.!?]$/, `${reason} in ${lang} is a sentence: ${said}`);
      assert.doesNotMatch(said, /[:;]/, `${reason} in ${lang}: no colon or semicolon`);
    }
  }
  assert.notEqual(reasonWords("too-slow", "en"), reasonWords("too-slow", "nl"));
  assert.equal(reasonWords("mcp needs sign-in", "nl"), codeWords({ code: "mcp needs sign-in" }, "nl"), "a reason that is a code has the code's words");
  assert.equal(reasonWords("read-back", "en", "cc"), "“cc” on the page didn't match what you approved, so nothing was sent.");
  assert.equal(reasonWords("read-back", "nl", "body"), "“body” op de pagina klopte niet met wat je goedkeurde, dus er is niets verstuurd.");
  assert.equal(reasonWords("read-back", "en"), "The page didn't match what you approved, so nothing was sent.");
  assert.equal(reasonWords("rate-limited", "en"), "The site asked us to slow down. Trying again later.");
  assert.equal(reasonWords("refused-request", "en"), "The site may or may not have done this. Check before trying again.", "said of an action");
  assert.equal(reasonWords("refused-request", "nl"), "De site heeft dit misschien wel of niet gedaan. Kijk eerst voor je het opnieuw probeert.");
  assert.equal(reasonWords("refused-request", "en", null, "read"), "The page tried to send something while it was only being read, so it was stopped.", "said of a read");
  assert.equal(reasonWords("refused-request", "nl", null, "read"), "De pagina probeerde iets te versturen tijdens het lezen, dus het is gestopt.");
  assert.equal(reasonWords("a new reason", "en"), UNKNOWN.en);
  assert.equal(reasonWords(null, "nl"), UNKNOWN.nl);
});

const VALUES = {
  where: "supervisor", engine: "connection engine", at: Date.UTC(2026, 10, 25, 9), max: 40, count: 11, word: 3, first: 2, second: 9,
  retryAfter: 90, turning: "on", field: "password", status: 502, reason: "", state: "cancelled", check: "robot check", account: "anna@webmail.test",
  task: "Morning news", tiles: 2, tile: 2, widget: "Inbox", form: "wide", harness: "codex", model: "gpt-6", effort: "max", efforts: ["low", "high"], minutes: 10, detail: "x", outcome: { kind: "sign in again" },
  source: "webmail", until: Date.UTC(2026, 10, 25, 15), runs: 3, actions: ["a1"], of: "engine", provider: "OpenRouter", operation: "inbox.list", step: "read", rule: "often", limit: 30, now: Date.UTC(2026, 10, 30, 12),
};

test("each code and outcome is a sentence or a short reason: never empty, never the code, never English in Dutch where it has its own", () => {
  for (const lang of ["en", "nl"] as const) {
    for (const code of CODES) {
      const said = codeWords({ ...VALUES, code } as unknown as Coded, lang);
      assert.ok(said && said !== code && said !== UNKNOWN[lang], `${code} in ${lang}: ${said}`);
      assert.doesNotMatch(said, /undefined|NaN|\[object/, `${code} in ${lang}`);
      assert.doesNotMatch(said, / [–—] /, `${code} in ${lang}: no dash as punctuation`);
    }
    for (const kind of OUTCOMES) {
      const said = outcomeSentence({ ...VALUES, status: "denied", kind } as unknown as Outcome, lang);
      assert.match(said, /[.!?]$/, `${kind} in ${lang} is a sentence: ${said}`);
      assert.doesNotMatch(said, /undefined|NaN|\[object/, `${kind} in ${lang}`);
    }
  }
  assert.notEqual(codeWords({ code: "password wrong" }, "nl"), codeWords({ code: "password wrong" }, "en"));
});

test("a code or a kind this client does not know reads as one plain line, never as the code", () => {
  assert.equal(codeWords({ code: "a code from a newer home server" } as unknown as Coded, "en"), UNKNOWN.en);
  assert.equal(codeWords({ code: "a code from a newer home server" } as unknown as Coded, "nl"), UNKNOWN.nl);
  assert.equal(outcomeSentence({ kind: "a kind from a newer engine" } as unknown as Outcome, "nl"), UNKNOWN.nl);
});

test("the values go into the words: a time, a count, an account, the brake's wait in seconds or minutes", () => {
  assert.equal(codeWords({ code: "too many tries", retryAfter: 30 }, "en"), "Too many wrong tries. Try again in 30 seconds.");
  assert.equal(codeWords({ code: "too many tries", retryAfter: 900 }, "nl"), "Te vaak een verkeerde poging. Probeer het over 15 minuten opnieuw.");
  assert.equal(codeWords({ code: "phrase word count", count: 11 }, "en"), "A recovery phrase has 12 words. You typed 11.");
  assert.equal(codeWords({ code: "other account", account: "anna@webmail.test" }, "nl"), "De site laat een ander account zien dan anna@webmail.test. Log in met anna@webmail.test.");
  assert.equal(codeWords({ code: "task shown by tiles", task: "Nieuws", tiles: 1 }, "en"), "“Nieuws” has a widget. Throw it away in the Library to remove the task.");
  assert.equal(codeWords({ code: "widget would not fit", tile: 2, widget: "Inbox" }, "en"), "“Inbox” would no longer work with this change. Keep what it reads, or ask your assistant to change both.");
  assert.equal(codeWords({ code: "widget would not fit", tile: 2 }, "en"), "Widget 2 would no longer work with this change. Keep what it reads, or ask your assistant to change both.");
  assert.equal(codeWords({ code: "widget would not fit", tile: 2, widget: "Inbox" }, "nl"), "“Inbox” werkt niet meer met deze wijziging. Houd wat hij leest, of vraag je assistent beide aan te passen.");
  assert.equal(codeWords({ code: "widget would not fit", tile: 2 }, "nl"), "Widget 2 werkt niet meer met deze wijziging. Houd wat hij leest, of vraag je assistent beide aan te passen.");
  assert.equal(outcomeSentence({ kind: "first look", count: 1 }, "en"), "Looked for the first time and noted 1 item.");
  assert.equal(outcomeSentence({ kind: "action not done", action: "a1", status: "denied" }, "nl"), "Je hebt de actie afgewezen, dus er is niets verstuurd.");
});

test("another protocol number says which side to update, by which is older", () => {
  assert.equal(codeWords({ code: "protocol differs", sent: 1, reads: 3, oldest: 2 }, "en"), "This app is older than your home. Update the app to carry on.");
  assert.equal(codeWords({ code: "protocol differs", sent: null, reads: 3, oldest: 2 }, "nl"), "Deze app is ouder dan Your Canvas thuis. Werk de app bij om verder te gaan.");
  assert.equal(codeWords({ code: "protocol differs", sent: 4, reads: 3, oldest: 2 }, "en"), "Your home is older than this app. Update your home to carry on.");
  assert.equal(codeWords({ code: "protocol differs", sent: 4, reads: 3, oldest: 2 }, "nl"), "Your Canvas thuis is ouder dan deze app. Werk Your Canvas thuis bij om verder te gaan.");
  assert.equal(codeWords({ code: "home older" }, "en"), "Your home is older than this app. Update your home to use this.");
  assert.equal(codeWords({ code: "home older" }, "nl"), "Your Canvas thuis is ouder dan deze app. Werk Your Canvas thuis bij om dit te gebruiken.");
  assert.equal(codeWords({ code: "mcp server error", status: 403, detail: "Tasks MCP API disabled." }, "en"), "The server answered 403. Tasks MCP API disabled.");
  assert.equal(codeWords({ code: "mcp server error", status: 403, detail: "Tasks MCP API disabled." }, "nl"), "De server gaf 403 terug. Tasks MCP API disabled.");
  assert.equal(codeWords({ code: "mcp server error", detail: "Forbidden." }, "en"), "The server answered with a problem. Forbidden.");
  assert.equal(codeWords({ code: "mcp server error", status: 500 }, "en"), "The server ran into a problem (500). Try again later.");
});

test("a refusal with a code is said by its code, in the language asked for; one without by its English", () => {
  assert.equal(message(new FrontDoorError("home locked", 423, undefined, { code: "home locked" }), "nl"), "Thuis is op slot. Ontgrendel het met je wachtwoord.");
  assert.equal(message(new FrontDoorError("There is no GET /x.", 404), "nl"), "There is no GET /x.");
  assert.equal(new FrontDoorError("too many tries", 429, undefined, { code: "too many tries", retryAfter: 60 }).retryAfter, 60);
});

test("an outcome is wrong unless it went well, its check ended it, it waits for the person or the limit, or the person stopped it", () => {
  for (const kind of ["done", "nothing new", "waiting for you", "cancelled"] as const) assert.equal(outcomeWrong({ kind } as Outcome), false, kind);
  assert.equal(outcomeWrong({ kind: "first look", count: 2 }), false);
  assert.equal(outcomeWrong({ kind: "waiting for limit", until: 1 }), false);
  assert.equal(outcomeWrong({ kind: "signed out", account: "a" }), true);
  assert.equal(outcomeWrong(null), false, "while it runs");
});

test("the name is written Your Canvas in the words, in English and Dutch, never YourCanvas, yourcanvas-app or yourcanvas-account", () => {
  for (const lang of ["en", "nl"] as const) {
    const said = [codeWords({ code: "account not signed in" }, lang), connectWords(lang).mark.text, addDeviceWords(lang).lead].join("\n");
    assert.doesNotMatch(said, /yourcanvas/i, lang);
    assert.match(said, /Your Canvas/, lang);
  }
  assert.equal(codeWords({ code: "account not signed in" }, "nl"), "Er is niemand ingelogd met een Your Canvas-account.");
});

async function everyWord(): Promise<Set<string>> {
  const ANY: unknown = new Proxy(function () {}, {
    get: (_t, k) => (k === Symbol.toPrimitive ? (hint: string) => (hint === "number" ? 2 : "Anna") : k === "then" ? undefined : ANY),
    apply: () => ANY,
  });
  const SAMPLES: unknown[][] = [[], [2], ["Anna"], [ANY], [ANY, ANY, ANY]];
  const out = new Set<string>();
  const seen = new Set<unknown>();
  const walk = (v: unknown, depth: number): void => {
    if (depth > 6 || v == null || v === ANY) return;
    if (typeof v === "string") return void out.add(v);
    if (typeof v === "function") {
      for (const args of SAMPLES) {
        try { walk(v(...args), depth + 1); } catch { }
      }
      return;
    }
    if (typeof v !== "object" || seen.has(v)) return;
    seen.add(v);
    for (const x of Object.values(v)) walk(x, depth + 1);
  };
  const src = new URL("../src/", import.meta.url);
  const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => /words\.ts$/.test(f));
  assert.ok(files.length > 20, `${files.length} words files`);
  for (const file of files) {
    for (const v of Object.values(await import(new URL(file, src).href))) {
      if (typeof v === "function") for (const lang of ["en", "nl"]) {
        try { walk(v(lang), 0); } catch { }
      }
      walk(v, 0);
    }
  }
  for (const lang of ["en", "nl"] as const) {
    for (const code of CODES) out.add(codeWords({ ...VALUES, code } as unknown as Coded, lang));
    for (const kind of OUTCOMES) out.add(outcomeSentence({ ...VALUES, status: "denied", kind } as unknown as Outcome, lang));
  }
  for (const code of [...CODES, ...OUTCOMES]) out.delete(code);
  return out;
}

const AVOIDED: { word: string; found: (s: string) => boolean; meant: string[] }[] = [
  { word: "tile / tegel (a widget)", found: (s) => /\b(tiles?|tegels?)\b/i.test(s), meant: [] },
  { word: "Ideas / Ideeën (Discover)", found: (s) => /\b(Ideas|Ideeën)\b/.test(s), meant: ["Ideas for this widget", "Ideeën voor deze widget"] },
  { word: "home server / thuisserver (your home)", found: (s) => /home ?server|thuisserver/i.test(s), meant: [] },
  { word: "template / sjabloon (a card)", found: (s) => /\btemplates?\b|sjablo(o)?n/i.test(s), meant: [] },
  // OpenCode's own page is called "Personal API keys": the words name the place a person must find there.
  { word: "API key (a key)", found: (s) => /\bAPI[- ]?(keys?|sleutels?)\b/i.test(s) && !/Personal API keys/.test(s), meant: [] },
  { word: "detail view (open)", found: (s) => /detail ?view|detailweergave/i.test(s), meant: [] },
  { word: "YourCanvas or yourcanvas (the name is Your Canvas)", found: (s) => /(?<![\w./@~-])yourcanvas(?![.:/]\w)/i.test(s), meant: [] },
];

test("no words file says a word the glossary avoids, in English or Dutch: tile, Ideas, home server, template, API key, detail view, or YourCanvas in one word", async () => {
  const words = [...(await everyWord())];
  assert.ok(words.length > 3000, `${words.length} strings`);
  assert.deepEqual(AVOIDED.flatMap(({ word, found, meant }) => words.filter((s) => found(s) && !meant.includes(s)).map((s) => `${word}: ${s}`)), []);
});

const proseColon = (text: string) => /[^\s:;][:;](\s|$)/.test(text);
const KEEPS_COLON: Record<string, string> = {
  "mcp:": "the start of a person's own MCP server's source id (mcp:<account id>), never shown (words.ts isMcpSource)",
  "https:": "a URL's protocol, compared, never shown (account/words.ts safeLink)",
};

test("no words file writes a colon or semicolon in prose, in English or Dutch; data keeps its own", () => {
  const src = new URL("../src/", import.meta.url);
  const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => /words\.ts$/.test(f));
  assert.ok(files.length > 20, `${files.length} words files`);
  const found = files.flatMap((file) => literals(readFileSync(new URL(file, src), "utf8"))
    .filter(({ text }) => proseColon(text) && !(text in KEEPS_COLON))
    .map(({ line, text }) => `src/${file}:${line} writes ${JSON.stringify(text)}. In text a person reads, write two short sentences, a line break or a separate element instead of ":" or ";".`));
  assert.deepEqual(found, []);
});

test("the colon check tells prose from data", () => {
  for (const text of ["Nothing to paste: copy some text first.", "Reading only looks; it never sends.", "Type this code on that page:", "{…}: {…}", "You: "]) assert.ok(proseColon(text), text);
  for (const text of ["Warning:", "Voorbeeld:", "Note; "]) assert.ok(proseColon(text), `${text}, a label of one word`);
  for (const text of ["Every day at 18:00", "Give the full address, starting with https://.", "On a schedule, FREQ=WEEKLY;BYDAY=MO", "12 nov, 09:12"]) assert.ok(!proseColon(text), text);
  for (const text of Object.keys(KEEPS_COLON)) assert.ok(proseColon(text), `${text} is kept by name, not by the rule`);
  assert.deepEqual(literals("const a = { x: `Hi: ${b ? \"c: d\" : 'e'}`, re: /a: b/ }; // f: g").map((l) => l.text), ["c: d", "e", "Hi: {…}"]);
});


test("no text in src opens a quote with „: Dutch quotes are “…”, as English ones", () => {
  const src = new URL("../src/", import.meta.url);
  const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => /\.(ts|tsx|js|mjs)$/.test(f));
  const found = files.flatMap((file) => literals(readFileSync(new URL(file, src), "utf8"))
    .filter(({ text }) => text.includes("„"))
    .map(({ line, text }) => `src/${file}:${line} writes ${JSON.stringify(text)}. Write “…” instead of „…”.`));
  assert.deepEqual(found, []);
});
