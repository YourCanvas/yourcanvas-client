import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Client } from "../src/lib/client.ts";
import { pair, parsePairingLink } from "../src/lib/pairing.ts";
import { signedSender } from "../src/lib/sender.ts";
import { keepName, keptName, sendKeptName } from "../src/page/intro/kept-name.ts";
import { nextStep, type Standing, type Step, STEPS } from "../src/page/intro/order.ts";
import { pinnedFetch } from "../src/program/pinned.ts";
import { memoryKeys, testDir } from "./support/dir.ts";
import { standInFrontDoor } from "./stand-ins/front-door.ts";

function walk(start: Step, standing: (at: Step) => Standing): string[] {
  const seen: string[] = [];
  let at: string = start === "" ? "#/welcome" : `#/welcome/${start}`;
  while (at !== "#/" && seen.length < 12) {
    seen.push(at);
    const step = (at.replace(/^#\/welcome\/?/, "") || "") as Step;
    at = nextStep(step, standing(step));
  }
  return [...seen, at];
}

test("a new home, this device not paired: welcome, name, first canvas, pairing, the AI, then the canvas; never Encrypt your sign-ins", () => {
  let paired = false;
  const steps = walk("", (at) => {
    const s = { paired, firstCanvas: at !== "" && at !== "name" };
    if (at === "pair") paired = true;
    return s;
  });
  assert.deepEqual(steps, ["#/welcome", "#/welcome/name", "#/welcome/canvas", "#/welcome/pair", "#/welcome/ai", "#/"]);
});

test("paired by itself (the desktop app with the supervisor on this computer, or a pairing link that paired meanwhile): never the pairing step", () => {
  const steps = walk("", (at) => ({ paired: true, firstCanvas: at === "canvas" }));
  assert.deepEqual(steps, ["#/welcome", "#/welcome/name", "#/welcome/canvas", "#/welcome/ai", "#/"]);
  assert.equal(nextStep("canvas", { paired: false, firstCanvas: true }), "#/welcome/pair");
  assert.equal(nextStep("pair", { paired: true, firstCanvas: true }), "#/welcome/ai");
});

test("the desktop app setting this Mac up: after the first canvas, how far it is unless it is done, then the AI; never the pairing step", () => {
  assert.deepEqual(walk("", (at) => ({ paired: at !== "" && at !== "name", firstCanvas: at === "canvas", settingUp: true })),
    ["#/welcome", "#/welcome/name", "#/welcome/canvas", "#/welcome/ai", "#/"]);
  const steps = walk("", (at) => ({ paired: at === "setup", firstCanvas: at === "canvas" || at === "setup", settingUp: true }));
  assert.deepEqual(steps, ["#/welcome", "#/welcome/name", "#/welcome/canvas", "#/welcome/setup", "#/welcome/ai", "#/"]);
  assert.equal(nextStep("setup", { paired: false, firstCanvas: true }), "#/welcome/pair");
});

test("Connect to your home: a home with a canvas opens it; an empty one goes on with the name", () => {
  assert.equal(nextStep("pair", { paired: true, firstCanvas: false, homeHasCanvas: true }), "#/");
  assert.equal(nextStep("pair", { paired: true, firstCanvas: false, homeHasCanvas: false }), "#/welcome/name");
  assert.equal(nextStep("canvas", { paired: true, firstCanvas: true }), "#/welcome/ai");
});

test("the AI, its sign-in and Start without AI end on the canvas: \"Encrypt your sign-ins?\" is in Settings › Security only", () => {
  assert.equal(nextStep("ai", { paired: true, firstCanvas: true }), "#/");
  assert.equal(nextStep("sign-in", { paired: true, firstCanvas: true }), "#/");
  assert.equal((STEPS as readonly string[]).includes("encrypt"), false);
});

const storage = () => {
  const kept: Record<string, string> = {};
  return { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => void (kept[k] = v), removeItem: (k: string) => void delete kept[k], kept };
};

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

test("the name is kept on the device, one line and trimmed; skipped keeps none", () => {
  const s = storage();
  keepName("  Robin \n de Vries ", s);
  assert.equal(keptName(s), "Robin de Vries");
  keepName("   ", s);
  assert.equal(keptName(s), undefined, "nothing typed keeps none");
  keepName("Robin", s);
  keepName(null, s);
  assert.equal(keptName(s), undefined, "skipped");
  keepName("x".repeat(60), s);
  assert.equal(keptName(s), "x".repeat(40), "at most 40 characters");
});

test("once paired, the kept name goes to a home without one and is forgotten; a home with a name keeps its own", async (t) => {
  const { door, client } = await pairedClient(t);
  const s = storage();
  await sendKeptName(client, s);
  assert.equal(door.person.name, null, "nothing kept, nothing sent");

  keepName("Robin", s);
  await sendKeptName(client, s);
  assert.equal(door.person.name, "Robin");
  assert.equal(keptName(s), undefined, "forgotten here once sent");

  keepName("Sam", s);
  await sendKeptName(client, s);
  assert.equal(door.person.name, "Robin");
  assert.equal(keptName(s), undefined, "forgotten here too");
});

test("a name that could not be sent stays kept, to go at the next step", async (t) => {
  const { door, client } = await pairedClient(t);
  const s = storage();
  keepName("Robin", s);
  door.flags.unreachable = true;
  await sendKeptName(client, s);
  assert.equal(keptName(s), "Robin");
  door.flags.unreachable = false;
  await sendKeptName(client, s);
  assert.equal(door.person.name, "Robin");
  assert.equal(keptName(s), undefined);
});
