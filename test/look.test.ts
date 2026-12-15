import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_LOOK, deepTones, keepLook, keptLook, solidOf, surfaceOf, TINT_COLOURS, tonesOf } from "../src/page/shell/look.ts";
import { PHOTO_IDS as PHOTOS, WALL_COLOURS } from "../src/lib/canvases.ts";
import { SHELL_WORDS } from "../src/page/shell/words.ts";

const storage = (kept: Record<string, string> = {}) => ({
  getItem: (k: string) => kept[k] ?? null,
  setItem: (k: string, v: string) => void (kept[k] = v),
  kept,
});

function contrast(alpha: number, under: string): number {
  const rgb = [1, 3, 5].map((i) => parseInt(under.slice(i, i + 2), 16));
  const mixed = rgb.map((c) => alpha * 255 + (1 - alpha) * c);
  const lum = (c: number[]) => c.map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i]!, 0);
  const [a, b] = [lum(mixed), lum(rgb)];
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test("the look is kept on the device; following the computer until chosen; anything else kept is passed over", () => {
  const s = storage();
  assert.deepEqual(keptLook(s), DEFAULT_LOOK);
  assert.deepEqual(DEFAULT_LOOK, { surface: "computer", tint: "wall" });
  assert.equal(surfaceOf(DEFAULT_LOOK, false), "paper", "a device that never chose shows Paper by day");
  assert.equal(surfaceOf(DEFAULT_LOOK, true), "dark", "and Dark at night");
  keepLook(s, { surface: "glass", tint: "wall" });
  assert.deepEqual(keptLook(s), { surface: "glass", tint: "wall" });
  keepLook(s, { surface: "tinted", tint: "#C0392B" });
  assert.deepEqual(keptLook(s), { surface: "tinted", tint: "#c0392b" });
  keepLook(s, { surface: "computer", tint: "wall" });
  assert.deepEqual(keptLook(s), { surface: "computer", tint: "wall" });
  assert.deepEqual(keptLook(storage({ "yourcanvas-look": '{"surface":"neon","tint":"red"}' })), DEFAULT_LOOK);
  assert.deepEqual(keptLook(storage({ "yourcanvas-look": "not json" })), DEFAULT_LOOK);
  const refusing = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
  assert.deepEqual(keptLook(refusing), DEFAULT_LOOK);
  assert.doesNotThrow(() => keepLook(refusing, { surface: "paper", tint: "wall" }));
});

test("following the computer: Paper by day, Dark at night; a look chosen stays whatever the computer is set to", () => {
  assert.equal(surfaceOf({ surface: "computer", tint: "wall" }, false), "paper");
  assert.equal(surfaceOf({ surface: "computer", tint: "wall" }, true), "dark");
  for (const surface of ["dark", "paper", "glass", "tinted"] as const) {
    assert.equal(surfaceOf({ surface, tint: "wall" }, true), surface);
    assert.equal(surfaceOf({ surface, tint: "wall" }, false), surface);
  }
});

test("a trusted surface is solid in every look: Glass's is Paper, the others their own", () => {
  assert.deepEqual((["dark", "paper", "glass", "tinted"] as const).map(solidOf), ["dark", "paper", "paper", "tinted"]);
});

test("Tinted: a colour picked wins over the wall; the wall's own deep tone otherwise, a photo's defined, a colour's derived", () => {
  assert.deepEqual([tonesOf(TINT_COLOURS.pine[0], { photo: "denali" }).top, tonesOf(TINT_COLOURS.pine[0], undefined).bottom], [...TINT_COLOURS.pine]);
  assert.equal(tonesOf("#c0392b", { photo: "denali" }).top, deepTones("#c0392b").top);
  assert.equal(tonesOf("wall", { photo: "lake-mcdonald" }).top, "#3a2c38", "the mock-up's tone for the lake");
  assert.notEqual(tonesOf("wall", { photo: "city-blue-hour" }).top, tonesOf("wall", { photo: "lake-mcdonald" }).top);
  assert.equal(tonesOf("wall", { colour: "#2d4a5e" }).top, deepTones("#2d4a5e").top);
  assert.equal(tonesOf("wall", undefined).top, "#3a2c38", "no canvas yet: the default wall's");
  assert.equal(tonesOf("wall", { photo: "gone" }).top, "#3a2c38");
  const [h, s] = ((c: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16) / 255) as [number, number, number];
    const max = Math.max(r, g, b), min = Math.min(r, g, b);
    return [max === r ? "r" : max === g ? "g" : "b", (max - min) > 0.05];
  })(deepTones("#c0392b").top);
  assert.deepEqual([h, s], ["r", true], "a red stays a red");
});

test("Tinted's tones carry white words and the muted words (70%) at AA, from any colour and every bundled wall", () => {
  const colours = [...WALL_COLOURS, "#ffffff", "#000000", "#ffff00", "#00ffff", "#f6e7c8", "#ff0000", "#7fd6a3", "#c0392b", "#808080"];
  const all = [...colours.map((c) => tonesOf(c, undefined)), ...colours.map((c) => tonesOf("wall", { colour: c })),
    ...PHOTOS.map((p) => tonesOf("wall", { photo: p })), ...Object.values(TINT_COLOURS).map(([top]) => tonesOf(top, undefined))];
  for (const t of all) {
    for (const tone of [t.top, t.bottom, t.raised]) {
      assert.ok(contrast(1, tone) >= 4.5, `white on ${tone}: ${contrast(1, tone).toFixed(2)}`);
      assert.ok(contrast(0.7, tone) >= 4.5, `70% white on ${tone}: ${contrast(0.7, tone).toFixed(2)}`);
    }
  }
});

test("the Look part's words are whole in both languages", () => {
  for (const lang of ["en", "nl"] as const) {
    const w = SHELL_WORDS[lang];
    for (const s of ["dark", "paper", "glass", "tinted"] as const) assert.ok(w.look.looks[s], `${lang} ${s}`);
    for (const c of ["wall", ...Object.keys(TINT_COLOURS), "own"] as const) assert.ok(w.look.colours[c as keyof typeof w.look.colours], `${lang} ${c}`);
    assert.ok(Object.values(w.inSettings.parts).every(Boolean));
  }
});
