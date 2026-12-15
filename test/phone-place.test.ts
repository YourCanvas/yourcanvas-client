import assert from "node:assert/strict";
import { test } from "node:test";
import { belowFloor, type Place, warnedOnce } from "../src/lib/connect.ts";
import { WORDS } from "../src/page/intro/words.ts";

const place = (o: Partial<Place>): Place => ({ where: "browser", load: async () => undefined, pair: async () => { throw new Error("no"); }, forget: async () => {}, ...o });

test("only a browser warned about the front door's certificate: not the client program, not the phone app", () => {
  assert.equal(warnedOnce(place({})), true);
  assert.equal(warnedOnce(place({ where: "program" })), false);
  assert.equal(warnedOnce(place({ phone: true })), false);
});

test("a browser is below the floor without checkVisibility, AbortSignal.timeout or .any, or an Ed25519 key", async () => {
  const fine = { Element: { prototype: { checkVisibility() {} } }, AbortSignal, crypto };
  assert.equal(await belowFloor(fine), false, "Node makes an Ed25519 key");
  assert.equal(await belowFloor(), false, "Node itself, without Element");
  assert.equal(await belowFloor({ ...fine, Element: { prototype: {} } }), true, "Safari before 17.4");
  assert.equal(await belowFloor({ ...fine, AbortSignal: { timeout() {} } }), true, "no AbortSignal.any");
  const refusing = { generateKey: async () => { throw new DOMException("Unrecognized name.", "NotSupportedError"); } } as unknown as SubtleCrypto;
  assert.equal(await belowFloor({ ...fine, crypto: { subtle: refusing } }), true, "Android System WebView before 137");
  assert.equal(await belowFloor({ ...fine, crypto: {} }), true, "no WebCrypto, as on plain http");
});

test("the line says what to update, in both languages", () => {
  assert.match(WORDS.en.pair.webviewTooOld, /Android System WebView.*137/);
  assert.match(WORDS.nl.pair.webviewTooOld, /Android System WebView.*137/);
  for (const lang of ["en", "nl"] as const) assert.match(WORDS[lang].pair.browserTooOld, /Safari 17\.4, Chrome 137, Firefox 129/);
});
