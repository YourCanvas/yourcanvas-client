import assert from "node:assert/strict";
import { test } from "node:test";
import type { YourcanvasAccount } from "../src/lib/types.ts";
import { accountValue, accountWords, calmLine, codeLeft, safeLink } from "../src/page/account/words.ts";

const en = accountWords("en");
const nl = accountWords("nl");
const NOTHING = { site: "https://account.stand-in.invalid", link: null, code: null, endsAt: null, name: null, email: null, reason: null };
const as = (a: Partial<YourcanvasAccount>): YourcanvasAccount => ({ state: "signed out", ...NOTHING, ...a });

test("the Dutch words have every English one, with the same shape", () => {
  const shape = (o: object): unknown => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "object" && v ? shape(v) : typeof v]));
  assert.deepEqual(shape(nl), shape(en));
});

test("the value in the rail: not signed in, waiting for you, the name, or Signed in without one", () => {
  for (const state of ["signed out", "declined", "expired"] as const) assert.equal(accountValue(en, as({ state })), "Not signed in");
  assert.equal(accountValue(en, as({ state: "waiting for you" })), "Waiting for you");
  assert.equal(accountValue(nl, as({ state: "waiting for you" })), "Wacht op jou");
  assert.equal(accountValue(en, as({ state: "signed in", name: "Anna de Vries" })), "Anna de Vries");
  assert.equal(accountValue(en, as({ state: "signed in", reason: { code: "account service unreachable" } })), "Signed in");
  assert.equal(accountValue(nl, as({ state: "signed in" })), "Ingelogd");
});

test("the calm line: the client's own words for declined and expired, in both languages; any other reason is worded by its code in the chosen language", () => {
  assert.deepEqual(calmLine(en, as({ state: "expired", reason: { code: "account sign-in timed out" } }), "en"),
    { title: "The code wasn't approved in time.", en: false, sub: "You're not signed in. Try again whenever you're ready." });
  assert.deepEqual(calmLine(nl, as({ state: "declined", reason: { code: "account sign-in declined" } }), "nl"),
    { title: "Je hebt het inloggen geweigerd.", en: false, sub: "Je bent niet ingelogd. Probeer het opnieuw als je zover bent." });
  assert.deepEqual(calmLine(nl, as({ reason: { code: "account gone" } }), "nl"), { title: "Je login is verlopen. Log opnieuw in.", en: false, sub: undefined });
  assert.deepEqual(calmLine(en, as({ state: "signed in", reason: { code: "account service unreachable" } }), "en"),
    { title: "The account site can't be reached right now. Try again in a moment.", en: false, sub: "You're still signed in. Your name shows again once the account site answers." });
  assert.equal(calmLine(en, as({}), "en"), undefined);
  assert.equal(calmLine(en, as({ state: "signed in", name: "Anna" }), "en"), undefined);
  assert.equal(calmLine(en, as({ state: "signed in" }), "en"), undefined, "no name and no reason: the card says it, no line");
});

test("only an https link without a name or password in it may be opened", () => {
  assert.equal(safeLink("https://account.yourcanvas.ai/device?user_code=AB12CD34")?.host, "account.yourcanvas.ai");
  for (const bad of [null, "", "http://account.yourcanvas.ai/device", "javascript:alert(1)", "data:text/html,hi", "https://a:b@account.yourcanvas.ai/device", "/device", "not a link"]) {
    assert.equal(safeLink(bad), undefined, String(bad));
  }
});

test("not signed in: an account is optional and what it is for, and the promise that signing in sends no canvases or sources; Manage says where to delete the account", () => {
  assert.equal(en.optional, "Optional. For likes and reports in the gallery, and for Connect.");
  assert.equal(nl.optional, "Hoeft niet. Voor likes en meldingen in de galerij, en voor Connect.");
  assert.equal(en.promise, "Signing in sends none of your canvases or sources.");
  assert.equal(nl.promise, "Je canvassen en bronnen gaan bij het inloggen niet mee.");
  assert.match(en.manageText, /delete your account/);
  assert.match(nl.manageText, /verwijder je account/);
});

test("until when the code works: the clock time and the minutes left, under a minute, then that it no longer works", () => {
  const end = new Date(2026, 10, 27, 18, 15).getTime();
  assert.equal(codeLeft(en, "en", new Date(end).toISOString(), end - 13 * 60_000), "The code works until 18:15 (13 minutes left).");
  assert.equal(codeLeft(en, "en", new Date(end).toISOString(), end - 61_000), "The code works until 18:15 (2 minutes left).");
  assert.equal(codeLeft(en, "en", new Date(end).toISOString(), end - 60_000), "The code works until 18:15 (1 minute left).");
  assert.equal(codeLeft(nl, "nl", new Date(end).toISOString(), end - 30_000), "De code werkt tot 18:15 (nog minder dan een minuut).");
  assert.equal(codeLeft(nl, "nl", new Date(end).toISOString(), end), "De code werkt niet meer.");
  assert.equal(codeLeft(en, "en", null, end), undefined);
});

