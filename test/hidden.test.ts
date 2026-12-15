import assert from "node:assert/strict";
import { test } from "node:test";
import { hasHidden, hiddenMarks } from "../src/lib/hidden.ts";

test("direction overrides, zero-width characters and tags stand as their code point; the visible text stays as it is", () => {
  assert.deepEqual(hiddenMarks("Pay \u202Eoof.exe\u202C now"), ["Pay ", { code: "U+202E" }, "oof.exe", { code: "U+202C" }, " now"]);
  assert.deepEqual(hiddenMarks("a\u200Bb\u2066c\u2069\uFEFF"), ["a", { code: "U+200B" }, "b", { code: "U+2066" }, "c", { code: "U+2069" }, { code: "U+FEFF" }]);
  assert.deepEqual(hiddenMarks("soft\u00ADhyphen\u{E0041}"), ["soft", { code: "U+00AD" }, "hyphen", { code: "U+E0041" }]);
  assert.deepEqual(hiddenMarks("\u3164"), [{ code: "U+3164" }]);
  // Drawn as nothing though not a format character: the grapheme joiner, a variation selector that can carry bytes.
  assert.deepEqual(hiddenMarks("a\u034Fb\u{E0100}"), ["a", { code: "U+034F" }, "b", { code: "U+E0100" }]);
  assert.deepEqual(hiddenMarks("Tot zo \u2764\uFE0F"), ["Tot zo \u2764\uFE0F"], "an emoji's own look stays");
  assert.deepEqual(hiddenMarks("Hallo Jan, tot donderdag! שלום"), ["Hallo Jan, tot donderdag! שלום"]);
  assert.deepEqual(hiddenMarks(""), []);
  assert.equal(hasHidden("x\u200Dy"), true);
  assert.equal(hasHidden("x\u200Dy"), true, "the expression keeps no state between calls");
  assert.equal(hasHidden("Re: the keys"), false);
});
