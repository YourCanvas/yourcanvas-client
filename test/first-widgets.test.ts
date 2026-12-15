import assert from "node:assert/strict";
import { test } from "node:test";
import { FIRST_FEEDS, firstPicks } from "../src/page/intro/first-widgets.ts";

test("the first canvas's widgets come from the city and purpose by fixed rules: weather where they wake up, then the news", () => {
  const news = (feed: string) => ({ widget: "news", answers: { feed } });
  const weather = { widget: "weather", answers: "place" };
  assert.deepEqual(firstPicks({ city: "Utrecht", personal: true, business: false }, "nl"), [weather, news(FIRST_FEEDS.nl.news)]);
  assert.deepEqual(firstPicks({ city: "Utrecht", personal: true, business: true }, "en"), [weather, news(FIRST_FEEDS.en.news)]);
  assert.deepEqual(firstPicks({ city: "Utrecht", personal: false, business: true }, "en"), [weather, news(FIRST_FEEDS.en.business)]);
  assert.deepEqual(firstPicks({ city: "  ", personal: true, business: false }, "en"), [news(FIRST_FEEDS.en.news)]);
  assert.deepEqual(firstPicks({ city: "", personal: false, business: true }, "nl"), [news(FIRST_FEEDS.nl.business)]);
  assert.deepEqual(firstPicks({ city: "Utrecht", personal: false, business: false }, "en"), []);
});
