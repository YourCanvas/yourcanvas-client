import assert from "node:assert/strict";
import { test } from "node:test";
import { pairingLinkFor, parsePairingLink } from "../src/lib/pairing.ts";
import type { ConnectView } from "../src/lib/types.ts";
import { connectShown } from "../src/page/connect/state.ts";
import { connectWords, fullDay } from "../src/page/connect/words.ts";
import { addDeviceWords } from "../src/page/devices/words.ts";

const NOW = Date.parse("2026-11-30T12:00:00.000Z");
const ADDRESS = "https://k7m2x9pq4wtz.connect.yourcanvas.ai:9443";
const off: ConnectView = { state: "off", address: null, certificateEnds: null, reason: null };
const on = (reason: ConnectView["reason"] = null, ends = "2027-02-28T12:00:00.000Z"): ConnectView => ({ state: "on", address: ADDRESS, certificateEnds: ends, reason });
const shape = (o: object): unknown => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "object" && v ? shape(v) : typeof v]));

test("Settings › Connect: one state per card of the design, and the rail's word", () => {
  const at = (view: ConnectView, o: Parameters<typeof connectShown>[1] = {}) => connectShown(view, { now: NOW, ...o });
  assert.deepEqual(at(off, { signedIn: true }), { shown: "off", value: "off" });
  assert.deepEqual(at(off), { shown: "off", value: "off" }, "while the account is not known yet: off, with its button");
  assert.deepEqual(at(off, { signedIn: false }), { shown: "signIn", value: "off" });
  assert.deepEqual(at(off, { signedIn: true, notForAccount: true }), { shown: "none" }, "not on for the account: no word in the rail");
  assert.deepEqual(at({ state: "setting up", address: ADDRESS, certificateEnds: null, reason: null }), { shown: "setup", value: "setup", reason: undefined });
  assert.deepEqual(at({ state: "setting up", address: ADDRESS, certificateEnds: null, reason: { code: "connect challenge too often" } }).reason, { code: "connect challenge too often" });
  assert.deepEqual(at(on()), { shown: "on", value: "on" });
  assert.deepEqual(at(on({ code: "connect certificate not renewed" })), { shown: "renew", value: "on" }, "not renewed yet, still good: still on");
  assert.deepEqual(at(on({ code: "connect certificate not renewed" }, "2026-11-29T12:00:00.000Z")), { shown: "ended", value: "stopped" });
  assert.deepEqual(at(on({ code: "connect relay unreachable" })), { shown: "relay", value: "trying" });
  assert.deepEqual(at(on({ code: "connect off" })), { shown: "paused", value: "paused" });
  assert.deepEqual(at(on({ code: "connect name gone" })), { shown: "problem", value: "stopped", reason: { code: "connect name gone" } });
  assert.deepEqual(at(on({ code: "replaced" })), { shown: "problem", value: "trying", reason: { code: "replaced" } });
});

test("Add a device: the link for the home network or for Connect carries the other way, and reads back as both ways", () => {
  const fp = "3f".repeat(32);
  const key = "9d".repeat(32);
  const door = { address: "https://192.168.1.20:7443", certificate: fp, connect: { address: ADDRESS, keys: [key, "ab".repeat(32)] } };
  const home = pairingLinkFor(door, "KX7PM-R4TQW", "home");
  assert.equal(home, `https://192.168.1.20:7443/#code=KX7PM-R4TQW&certificate=${fp}&connect=k7m2x9pq4wtz.connect.yourcanvas.ai:9443&connectKey=${key}`);
  const away = pairingLinkFor(door, "KX7PM-R4TQW", "connect");
  assert.equal(away, `${ADDRESS}/#code=KX7PM-R4TQW&connectKey=${key}&home=192.168.1.20:7443&certificate=${fp}`);
  for (const link of [home, away]) {
    const read = parsePairingLink(link);
    assert.deepEqual(read.home, { address: "https://192.168.1.20:7443", certificate: fp });
    assert.deepEqual(read.connect, { address: ADDRESS, keys: [key] }, "the key in use");
    assert.equal(read.code, "KX7PM-R4TQW");
  }
  assert.equal(parsePairingLink(away).address, ADDRESS, "a browser that opens it is on Connect");
  assert.equal(pairingLinkFor({ ...door, connect: null }, "KX7PM", "connect"), `https://192.168.1.20:7443/#code=KX7PM&certificate=${fp}`);
  assert.equal(pairingLinkFor({ address: "https://home.example.com:7443", certificate: null, connect: { address: ADDRESS, keys: [key] } }, "KX7PM", "connect"),
    `${ADDRESS}/#code=KX7PM&connectKey=${key}&home=home.example.com:7443&trust=ca`);
});

test("Connect's words: the Dutch has every English word, with the same shape; a day in full in both", () => {
  assert.deepEqual(shape(connectWords("nl")), shape(connectWords("en")));
  assert.deepEqual(shape(addDeviceWords("nl")), shape(addDeviceWords("en")));
  assert.equal(fullDay("2027-02-28T12:00:00.000Z", "en"), "28 February 2027");
  assert.equal(fullDay("2027-02-28T12:00:00.000Z", "nl"), "28 februari 2027");
  for (const lang of ["en", "nl"] as const) {
    const w = connectWords(lang);
    assert.equal(w.notes.renew("x").length, 2);
    assert.equal(w.notes.ended("x").length, 2);
  }
});
