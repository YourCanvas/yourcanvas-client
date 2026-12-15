import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Client } from "../src/lib/client.ts";
import { FrontDoorError } from "../src/lib/errors.ts";
import { cleanName, nameIfNone, nameOf, setName } from "../src/lib/name.ts";
import { deviceZone, offerZone } from "../src/lib/zone.ts";
import { pair, parsePairingLink } from "../src/lib/pairing.ts";
import { signedSender } from "../src/lib/sender.ts";
import type { StreamEvent } from "../src/lib/streams.ts";
import { greetingLine } from "../src/page/canvas/text.ts";
import { pinnedFetch } from "../src/program/pinned.ts";
import { memoryKeys, testDir, until } from "./support/dir.ts";
import { standInFrontDoor } from "./stand-ins/front-door.ts";

async function pairedClient(t: TestContext) {
  const door = await standInFrontDoor(testDir(t));
  t.after(() => door.close());
  const link = parsePairingLink(door.pairingLink());
  const fetch = pinnedFetch({ address: link.address, certificate: link.certificate });
  const keys = memoryKeys();
  const device = await pair({ base: link.address, keys, key: await keys.create(), name: "Anna's laptop", code: link.code, fetch });
  const client = new Client(signedSender({ base: link.address, key: (await keys.load())!.key, device: device.id, fetch }));
  return { door, client };
}

test("the name: none at first, set, cleared, each change told as `name changed`; a second device's name only when none is set", async (t) => {
  const { client } = await pairedClient(t);
  const events: StreamEvent[] = [];
  const stream = client.assistantEvents({ onEvent: (e) => events.push(e) });
  t.after(() => stream.close());
  assert.equal(await nameOf(client), null);
  assert.equal(await setName(client, "Robin"), "Robin");
  assert.equal(await nameOf(client), "Robin");
  assert.equal(await nameIfNone(client, "Sam"), "Robin", "a home that has a name keeps it");
  assert.equal(await setName(client, null), null);
  assert.equal(await nameIfNone(client, "Sam"), "Sam");
  await until(() => events.filter((e) => e.type === "name changed").length === 3);
  assert.deepEqual(events.filter((e) => e.type === "name changed").map((e) => e.data.data.name), ["Robin", null, "Sam"]);
  await assert.rejects(setName(client, "x".repeat(41)), (e: unknown) => e instanceof FrontDoorError && e.status === 422);
});

test("the time zone: this device's when none is set; a second device, or this one on a trip, never moves it", async (t) => {
  const { client } = await pairedClient(t);
  assert.deepEqual(await client.assistant("zone.get"), { zone: null });
  assert.equal(await offerZone(client), deviceZone());
  const other = deviceZone() === "America/New_York" ? "Asia/Tokyo" : "America/New_York";
  assert.deepEqual(await client.assistant("zone.set", { zone: other }), { zone: other }, "Settings changes it");
  assert.equal(await offerZone(client), other, "a device in another zone keeps the one set");
});

test("a typed name as the engine keeps it: one line, trimmed, at most 40 characters; nothing left is none", () => {
  assert.equal(cleanName("  Robin  "), "Robin");
  assert.equal(cleanName("Robin\n de  Vries"), "Robin de Vries");
  assert.equal(cleanName(" \n "), null);
  assert.equal(cleanName("a".repeat(39) + " b"), "a".repeat(39), "cut at 40, then trimmed again");
  assert.equal([...cleanName("😀".repeat(50))!].length, 40, "by characters, not halves of one");
});

test("the canvas greets by the part of the day, with the person's name when one is set", () => {
  const morning = new Date(2026, 11, 3, 9, 30).getTime();
  assert.equal(greetingLine("en", null, morning), "Good morning.");
  assert.equal(greetingLine("en", "Robin", morning), "Good morning, Robin.");
  assert.equal(greetingLine("nl", "Robin", morning), "Goedemorgen, Robin.");
  assert.equal(greetingLine("nl", undefined, morning), "Goedemorgen.");
  assert.equal(greetingLine("en", "Dr.", morning), "Good morning, Dr.", "no second full stop");
});
