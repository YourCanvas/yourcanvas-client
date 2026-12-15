import assert from "node:assert/strict";
import { test } from "node:test";
import type { Resolved } from "@yourcanvas/protocol/widget/resolve";
import { checkKeys, httpsHost, keepCheck, keptChecks, openAddress, opensOnTap, picturesIn, Typed, typedText, withChecks } from "../src/page/canvas/acts.ts";
import { parseTile } from "@yourcanvas/protocol/widget/tiles";
import { RECIPES } from "../src/page/demo/recipes.ts";

const memory = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
};
const check = (words: string, done: boolean | null): Resolved => ({ type: "check", parts: [{ value: { as: "text", value: words } }], done });
const list = (...items: Resolved[]): Resolved => ({ type: "repeat", total: items.length, items: items.map((block) => ({ block })) });

test("a check ticks on this device: kept per widget and line, over what the data says, and drawn so again after the next run", () => {
  const kept = memory();
  const view = list(check("Oat milk", true), check("Coffee beans", false));
  assert.deepEqual(withChecks(view, 7, keptChecks(kept)), view, "nothing kept: as the data has it");
  keepCheck(7, "Coffee beans", true, kept);
  keepCheck(7, "Oat milk", false, kept);
  keepCheck(8, "Coffee beans", false, kept);
  const drawn = withChecks(view, 7, keptChecks(kept)) as Extract<Resolved, { type: "repeat" }>;
  assert.deepEqual(drawn.items.map((i) => (i.block as Extract<Resolved, { type: "check" }>).done), [false, true]);
  const next = withChecks(list(check("Tulips", false), check("Coffee beans", false)), 7, keptChecks(kept)) as Extract<Resolved, { type: "repeat" }>;
  assert.deepEqual(next.items.map((i) => (i.block as Extract<Resolved, { type: "check" }>).done), [false, true]);
  assert.deepEqual(withChecks(view, undefined, keptChecks(kept)), view, "a preview keeps none");
  const twice = list(check("Milk", false), check("Milk", false), { type: "check", parts: [{ value: { as: "number", value: 1000 } }], done: false } as Resolved);
  assert.deepEqual(checkKeys(twice), ["Milk", '["Milk",1]', "1000"]);
  assert.deepEqual(checkKeys(list(check("Milk", false), check("Milk", false), check("Milk#1", false))), ["Milk", '["Milk",1]', "Milk#1"], "words that look like a second one are their own");
  keepCheck(10, '["Milk",1]', true, kept);
  keepCheck(10, "1000", true, kept);
  const ticked = withChecks(twice, 10, keptChecks(kept)) as Extract<Resolved, { type: "repeat" }>;
  assert.deepEqual(ticked.items.map((i) => (i.block as Extract<Resolved, { type: "check" }>).done), [false, true, true]);
  for (let i = 0; i < 520; i++) keepCheck(9, `line ${i}`, true, kept);
  const all = keptChecks(kept);
  assert.equal(Object.keys(all).length, 500);
  assert.equal(all["9:line 0"], undefined);
  assert.equal(all["9:line 519"], true);
});

test("a link opens only an https address, named by its host; opening a widget or an item has its own address; pictures by id", () => {
  assert.equal(httpsHost("https://news.ycombinator.com/item?id=1"), "news.ycombinator.com");
  assert.deepEqual(["http://example.org", "javascript:alert(1)", "ftp://x", "", undefined, "not a url"].map(httpsHost), [undefined, undefined, undefined, undefined, undefined, undefined]);
  assert.equal(openAddress(12), "#/open/12");
  assert.equal(openAddress(12, "a1b2/c d"), "#/open/12/a1b2%2Fc%20d");
  const id = "a".repeat(64);
  assert.deepEqual(picturesIn({ type: "col", children: [{ type: "image", picture: { as: "picture", value: id }, fit: "square" }, { type: "avatar", name: null, picture: { as: "picture", value: id }, size: "sm" }, { type: "image", photo: "denali", fit: "fill" }] } as Resolved), [id]);
  const other = "c".repeat(64);
  assert.deepEqual(picturesIn({ type: "quote", children: [{ type: "pictures", pictures: [{ as: "picture", value: other }, { as: "picture", value: id }] }] } as Resolved), [other, id], "a post's pictures, in a quoted post too");
  const [face, clip, a, b] = ["d", "e", "f", "0"].map((c) => c.repeat(64));
  const pic = (value: string) => ({ as: "picture" as const, value });
  const thread = { type: "thread", total: 2, messages: [
    { text: null, media: null, at: null, sender: null, mine: false, picture: pic(id), avatar: pic(face), clip: pic(clip), pictures: [pic(a), pic(b)] },
    { text: null, media: null, at: null, sender: null, mine: false, picture: null, avatar: pic(face) }] };
  assert.deepEqual(picturesIn(thread as Resolved), [id, face, clip, a, b], "a chat's faces, pictures and clips load as its pictures do");
});

test("every sample widget is a tile the protocol takes: a checklist has no add row, which widget format 6 no longer has", () => {
  for (const [name, { label, sub, view }] of Object.entries(RECIPES)) {
    assert.doesNotThrow(() => parseTile({ task: "sample", view, ...(label ? { label } : {}), ...(sub ? { sub } : {}) }), name);
  }
});

test("an item keyed to be set aside is no item that opens: opening finds only one marked so, and setting aside asks at home and opens a pending approval", async () => {
  const { opensItems, setAside } = await import("../src/page/canvas/acts.ts");
  const keyed = (opens?: boolean): Resolved => ({ type: "repeat", total: 1, items: [{ key: "0123456789abcdef", ...(opens === undefined ? {} : { opens }), block: check("x", null) }] });
  assert.equal(opensItems(keyed(false)), false, "keyed for its set-aside only");
  assert.equal(opensItems(keyed(true)), true);
  assert.equal(opensItems(keyed()), true, "an older home keys only items that open, and writes no opens");
  const approved: string[] = [];
  const told: string[] = [];
  const ui = { approve: (a: string) => void approved.push(a), toast: (t: string) => void told.push(t) };
  assert.equal(await setAside(async () => ({ action: "a1", status: "pending" }), ui, 3, "k", String), true);
  assert.equal(await setAside(async () => ({ action: "a2", status: "running" }), ui, 3, "k", String), true);
  assert.deepEqual(approved, ["a1"], "only one that waits for the person");
  assert.equal(await setAside(async () => { throw new Error("action off"); }, ui, 3, "k", (e) => `said: ${(e as Error).message}`), false);
  assert.deepEqual(told, ["said: action off"]);
});

test("what a person typed in an opened item's field is shown again while its start is the same, and dropped once a new one comes", () => {
  const field = (text: string): Resolved => ({ type: "col", children: [{ type: "input", name: "reply", label: "Your reply", text, lines: 4, most: 600, for: "action" }] });
  const typed = new Typed();
  typed.set("k1", "reply", "Ja, kan.", "Ja, zaterdag kan.");
  assert.deepEqual(typed.of("k1", field("Ja, kan.")), { reply: "Ja, zaterdag kan." });
  assert.deepEqual(typed.of("k2", field("Ja, kan.")), {}, "per item");
  assert.deepEqual(typed.of("k1", field("Ja, morgen om tien.")), {}, "a new draft wins");
  assert.deepEqual(typed.of("k1", field("Ja, kan.")), {}, "and the old text is gone");
  assert.equal(typedText("  twee\r\nregels \n", false), "twee\nregels");
  assert.equal(typedText("een\nregel", true), "een regel");
  assert.equal(opensOnTap(Object.assign(Object.create(null), { closest: (s: string) => (s.includes("textarea") ? {} : null) }) as Element, 0), false, "typing in a field opens nothing");
});
