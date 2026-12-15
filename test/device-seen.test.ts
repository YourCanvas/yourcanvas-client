import assert from "node:assert/strict";
import { test } from "node:test";
import { answered, changes, remember, type Seen } from "../src/page/devices/seen.ts";
import type { Device, DeviceList } from "../src/lib/types.ts";

const at = (h: number) => new Date(Date.UTC(2026, 10, 29, h)).toISOString();
const dev = (id: string, h: number, more: Partial<Device> = {}): Device =>
  ({ id, name: `Device ${id}`, fingerprint: "0000-0000-0000-0000", pairedAt: at(h), addedBy: "host", revokedAt: null, revokedBy: null, ...more });
const listOf = (devices: Device[], keysChanged: DeviceList["keysChanged"] = null): DeviceList => ({ devices, resetAt: null, keysChanged });
const kinds = (l: DeviceList, seen?: Seen) => changes(l, "me", seen).map((c) => `${c.kind} ${c.kind === "keys" ? c.at : c.kind === "new" ? c.device.id : c.id}`);

test("everything on the list when this device paired counts as seen, a first read later included", () => {
  const l = listOf([dev("a", 1), dev("old", 1, { revokedAt: at(2), revokedBy: "pairing reset" }), dev("me", 3)], { at: at(2), reason: "count" });
  assert.deepEqual(kinds(l), []);
});

test("a device paired after this one is new, added on the host or by a device by its name; one this device added is not", () => {
  const l = listOf([dev("a", 1), dev("me", 3), dev("mine", 4, { addedBy: "me" }), dev("b", 5, { addedBy: "a" }), dev("c", 6)]);
  const told = changes(l, "me");
  assert.deepEqual(told.map((c) => c.kind === "new" && [c.device.id, c.by]), [["b", { name: "Device a" }], ["c", "host"]]);
});

test("a known device revoked on the host or gone from the list is told; one a device revoked is not", () => {
  const l = listOf([
    dev("me", 4), dev("h", 2), dev("byA", 3), dev("a", 4),
  ]);
  const seen = remember(listOf([...l.devices, dev("lost", 0)]), "me");
  const later = listOf([
    dev("me", 4), dev("h", 2, { revokedAt: at(7), revokedBy: null }), dev("byA", 3, { revokedAt: at(6), revokedBy: "a" }), dev("a", 4),
  ]);
  assert.deepEqual(kinds(later, seen), ["gone h", "gone lost"]);
});

test("oldest first, one gone from the list last; and each stays until answered", () => {
  const before = listOf([dev("me", 1), dev("x", 1), dev("y", 1)]);
  let seen = remember(before, "me");
  const l = listOf([dev("me", 1), dev("y", 1, { revokedAt: at(9) }), dev("n", 5)], { at: at(7), reason: "count" });
  assert.deepEqual(kinds(l, seen), ["new n", "keys " + at(7), "gone y", "gone x"]);
  for (const c of changes(l, "me", seen)) {
    const left = changes(l, "me", seen).length;
    seen = answered(seen, c);
    assert.equal(changes(l, "me", seen).length, left - 1);
  }
  assert.deepEqual(kinds(l, seen), []);
  assert.deepEqual(kinds({ ...l, keysChanged: { at: at(10), reason: "restart" } }, seen), ["keys " + at(10)]);
});

test("a device forgotten from the note is revoked by this device: nothing more is told of it", () => {
  const l = listOf([dev("me", 1), dev("n", 2)]);
  const [c] = changes(l, "me");
  const seen = answered(undefined, c!);
  assert.deepEqual(kinds(listOf([dev("me", 1), dev("n", 2, { revokedAt: at(3), revokedBy: "me" })]), seen), []);
});

test("nothing is told to a device that is not paired on the list", () => {
  assert.deepEqual(kinds(listOf([dev("me", 1, { revokedAt: at(2), revokedBy: "a" }), dev("n", 3)])), []);
  assert.deepEqual(kinds(listOf([dev("n", 3)])), []);
});
