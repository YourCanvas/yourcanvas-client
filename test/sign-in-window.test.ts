import assert from "node:assert/strict";
import { test } from "node:test";
import type { SignIn } from "@yourcanvas/protocol/contracts/connection-engine";
import { stripOf, windowSize } from "../src/page/sign-in/window.ts";
import { SIGN_IN_WORDS } from "../src/page/sign-in/words.ts";

const en = SIGN_IN_WORDS.en;
const nl = SIGN_IN_WORDS.nl;
const at = "2026-11-24T10:00:00.000Z";
const open = (fill?: SignIn["fill"]): SignIn => ({ id: "s", source: "gmail", account: "a", state: "open", startedAt: at, ...(fill ? { fill } : {}) });
const strip = (k: Parameters<typeof stripOf>[0], w = en) => stripOf(k, w, "Gmail", "anna@example.com");

test("connecting: the site opens, no button enabled", () => {
  for (const k of [{ connected: false }, { signIn: open(), connected: false }]) {
    assert.deepEqual(strip(k), { sentence: "Opening Gmail…", problem: false, fills: [], main: { label: "I'm signed in", does: "done", enabled: false } });
  }
  assert.equal(strip({ connected: false }, nl).sentence, "Gmail wordt geopend…");
});

test("open: the promise and the button; a fill only for what a saved login has to fill", () => {
  assert.deepEqual(strip({ signIn: open(), connected: true }), {
    sentence: "All Your Canvas sees is that you're signed in, not what you type.", problem: false, fills: [], main: { label: "I'm signed in", does: "done", enabled: true },
  });
  assert.deepEqual(strip({ signIn: open({ username: true, password: true }), connected: true }).fills, ["username", "password"]);
  assert.deepEqual(strip({ signIn: open({ username: true, password: false }), connected: true }).fills, ["username"]);
  assert.deepEqual(strip({ signIn: open({ username: false, password: false }), connected: true }).fills, []);
  assert.equal(strip({ signIn: open(), connected: true, busy: "fill" }).main.enabled, false, "one request at a time");
  assert.equal(strip({ signIn: open(), connected: true, note: en.nothingToPaste }).sentence, "Nothing to paste. Copy some text first.", "a passing note");
});

test("checking: said, every button disabled", () => {
  for (const k of [{ signIn: { ...open({ username: true, password: true }), state: "checking" as const }, connected: true }, { signIn: open(), connected: true, busy: "done" as const }]) {
    const s = strip(k);
    assert.equal(s.sentence, "Checking if you're signed in…");
    assert.equal(s.main.enabled, false);
  }
  assert.equal(strip({ signIn: open(), connected: true, busy: "done" }, nl).sentence, "Controleren of je bent ingelogd…");
});

test("ended: signed in says who and offers Done; refused, failed or cancelled say the engine's reason as a problem, with Close", () => {
  const done = { ...open(), state: "signed in" as const, endedAt: at };
  assert.deepEqual(strip({ signIn: done, connected: true }), { sentence: "You're signed in as anna@example.com.", problem: false, fills: [], main: { label: "Done", does: "close", enabled: true } });
  assert.deepEqual(strip({ signIn: done, connected: true }, nl).main.label, "Klaar");
  assert.equal(stripOf({ signIn: done, connected: true }, en, "Gmail", undefined).sentence, "You're signed in to Gmail.");
  assert.equal(stripOf({ signIn: done, connected: true }, nl, "Gmail", undefined).sentence, "Je bent ingelogd bij Gmail.");
  const refused = { ...open(), state: "refused" as const, reason: { code: "other account" as const, account: "anna@example.com" } };
  assert.deepEqual(strip({ signIn: refused, connected: true }), { sentence: "The site shows another account than anna@example.com. Sign in with anna@example.com.", problem: true, fills: [], main: { label: "Close", does: "close", enabled: true } });
  assert.equal(strip({ signIn: { ...open(), state: "failed" }, connected: true }).sentence, "Sign-in didn't work.");
  assert.equal(strip({ signIn: { ...refused, state: "cancelled" }, connected: false }, nl).main.label, "Sluiten");
  assert.equal(strip({ signIn: done, connected: true, problem: "lost" }).problem, false, "how it ended wins over a lost connection");
});

test("a sign-in that could not start, or a view that lost its connection, is a problem with Close", () => {
  assert.deepEqual(strip({ connected: false, problem: "A sign-in for this account is going on already." }), {
    sentence: "A sign-in for this account is going on already.", problem: true, fills: [], main: { label: "Close", does: "close", enabled: true },
  });
});

test("the window: the display's ratio, as large as fits with 24px around it under the bar and over the strip, never scaled up", () => {
  const display = { width: 1280, height: 900 };
  assert.deepEqual(windowSize({ width: 1440, height: 900 }, display), { width: 1041, site: 731 }, "about 1040 by 850 at 1440×900");
  assert.deepEqual(windowSize({ width: 1280, height: 800 }, display), { width: 898, site: 632 });
  assert.equal(windowSize({ width: 390, height: 844 }, display).width, 390, "on a phone the window fills the page");
  assert.deepEqual(windowSize({ width: 1680, height: 1050 }, display), { width: 1254, site: 882 });
  assert.deepEqual(windowSize({ width: 2560, height: 1600 }, display), { width: 1280, site: 900 }, "at most the display's own size");
  assert.deepEqual(windowSize({ width: 900, height: 1200 }, display), { width: 852, site: 599 }, "a narrow page: its width decides");
  assert.deepEqual(windowSize({ width: 1440, height: 900 }, display, 84), { width: 1012, site: 712 }, "a taller strip: a smaller site");
  assert.deepEqual(windowSize({ width: 1440, height: 900 }, { width: 1024, height: 768 }), { width: 976, site: 732 }, "another display's ratio");
});

test("every word is there in Dutch, and the dialog is named after the account", () => {
  assert.deepEqual(Object.keys(nl).sort(), Object.keys(en).sort());
  assert.equal(en.title("@annadv"), "Sign in as @annadv");
  assert.equal(nl.title("@annadv"), "Inloggen als @annadv");
  assert.equal(nl.close, "Venster sluiten");
});
