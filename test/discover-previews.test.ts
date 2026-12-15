import assert from "node:assert/strict";
import { test } from "node:test";
import { keeperOf, type Previews, previewsFor } from "../src/page/ideas/previews.ts";

const node = (name: string) => ({ name }) as unknown as HTMLElement;

test("Discover's previews are kept per list and language: a newer serial or another language starts empty, no list keeps none", () => {
  const store: { previews?: Previews } = {};
  assert.equal(previewsFor(store, null, "en"), undefined, "a home with no list");
  assert.equal(previewsFor(store, undefined, "en"), undefined, "before the list is read");
  const first = previewsFor(store, 40, "en")!;
  keeperOf(first, "air-quality")!.give("as 1", node("a"));
  assert.equal(previewsFor(store, 40, "en"), first, "the same list in the same language: the same previews");
  assert.equal(first.kept.size, 1);
  const newer = previewsFor(store, 41, "en")!;
  assert.notEqual(newer, first);
  assert.equal(newer.kept.size, 0, "a newer list keeps nothing of the one before");
  assert.equal(store.previews, newer, "and the one before is let go");
  keeperOf(newer, "air-quality")!.give("as 1", node("a"));
  const dutch = previewsFor(store, 41, "nl")!;
  assert.equal(dutch.kept.size, 0, "another language keeps nothing of the one before");
});

test("a widget takes back only what was drawn for the same key, and holds it while shown; one drawing per widget", () => {
  const previews = previewsFor({}, 40, "en")!;
  const keep = keeperOf(previews, "air-quality")!;
  const drawn = node("drawn");
  keep.give("view 240x198 look-paper", drawn);
  assert.equal(keep.take("view 240x198 look-dark"), undefined, "another look draws anew");
  assert.equal(keep.take("other view 240x198 look-paper"), undefined, "another view draws anew");
  assert.equal(previews.kept.size, 1, "a miss leaves it kept");
  assert.equal(keep.take("view 240x198 look-paper"), drawn);
  assert.equal(keep.take("view 240x198 look-paper"), undefined, "taken while it is shown: never in two places");
  keep.give("view 240x198 look-paper", drawn);
  keep.give("view 2 240x198 look-paper", node("again"));
  assert.equal(previews.kept.size, 1, "one per widget: the last drawn");
  assert.equal(keeperOf(undefined, "air-quality"), undefined, "nothing kept without a list");
});
