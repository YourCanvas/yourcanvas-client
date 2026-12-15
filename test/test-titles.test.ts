import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December";
const HISTORY: [string, RegExp][] = [
  ["a date", new RegExp(`\\([^)]*\\b\\d{1,2} (${MONTHS}) \\d{4}\\)`)],
  ["who decided", new RegExp(`\\((the )?owner\\b|\\bowner,? \\d{1,2} (${MONTHS})|\\b(Neon|Gemini|coordinator|tester round)\\b`, "i")],
  ["a review round", /\breview (round|r)\s?\d|\b[Rr]ound \d+\b/],
  ["a work package's code", /\b(?<![+\w-])(?!(?:A4|H[1-6]|P256|X11|F12|T3|U2)\b)[A-Z]{1,2}\d{1,2}[a-e]?\b|\b(?!(?:AES-GCM|ML-KEM|ML-DSA|CC-BY)\b)[A-Z]{1,3}-[A-Z]{2,}\d*\b/],
];

export function historyIn(title: string): string[] {
  return HISTORY.flatMap(([what, found]) => { const m = found.exec(title); return m ? [`${what} (${m[0]})`] : []; });
}

function titles(source: string): { line: number; title: string }[] {
  return [...source.matchAll(/\b(?:test|it|describe|suite)(?:\.(?:only|skip|todo))?\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1/g)]
    .map((m) => ({ line: source.slice(0, m.index).split("\n").length, title: m[2]! }));
}

test("no test's name holds history: who decided, when, a review round or a work package's code; git keeps those", () => {
  const root = new URL("./", import.meta.url);
  const files = readdirSync(root, { recursive: true, encoding: "utf8" }).filter((f) => /\.(ts|tsx|js|mjs)$/.test(f) && !f.startsWith("fixtures"));
  const found = files.flatMap((file) => titles(readFileSync(new URL(file, root), "utf8")).flatMap(({ line, title }) =>
    historyIn(title).map((what) => `test/${file}:${line} names ${what} in ${JSON.stringify(title)}. Say only the behaviour.`)));
  assert.deepEqual(found, []);
});

test("the history check tells history from behaviour", () => {
  for (const title of ["a link row (C3, owner, 7 December 2026): …", "the AI step's lines (V19, owner 7 December 2026)", "a step (the owner, 1 December 2026)", "after review round 2", "round 12: a deleted account stays deleted", "K4e: import", "Discover's cards (C-DISC2)"]) {
    assert.notDeepEqual(historyIn(title), [], title);
  }
  for (const title of ["the home is closed to everyone but its owner", "the categories in the owner's order", "at 1440 and 390, in English and Dutch", "an A4 page", "H1 is the title", "the 12 words", "Paper's green holds AA", "AES-GCM rejects a damaged tag", "2026-12-12 formats as 12 December 2026"]) {
    assert.deepEqual(historyIn(title), [], title);
  }
});
