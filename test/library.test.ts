import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { canonical } from "@yourcanvas/protocol/canonical";
import { Client } from "../src/lib/client.ts";
import { ConversionStopped, FrontDoorError, isLocked } from "../src/lib/errors.ts";
import { pair, parsePairingLink } from "../src/lib/pairing.ts";
import { signedSender } from "../src/lib/sender.ts";
import type { StreamEvent } from "../src/lib/streams.ts";
import type { Conversion } from "../src/lib/types.ts";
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
  const kept = (await keys.load())!;
  const client = new Client(signedSender({ base: link.address, key: kept.key, device: device.id, fetch }));
  return { door, link, fetch, keys, device, client };
}

test("a pairing link gives the front door's address, the code and the certificate; anything else gets a sentence", () => {
  const fingerprint = "ab".repeat(32);
  assert.deepEqual(parsePairingLink(`https://pi4.local:7443/#code=ABCDE-FGHJK&certificate=${fingerprint.toUpperCase()}`), {
    address: "https://pi4.local:7443", host: "pi4.local:7443", code: "ABCDE-FGHJK", certificate: fingerprint,
    home: { address: "https://pi4.local:7443", certificate: fingerprint }, connect: null,
  });
  assert.throws(() => parsePairingLink("pi4.local"), /not a pairing link/);
  assert.throws(() => parsePairingLink(`http://pi4.local:7443/#code=A&certificate=${fingerprint}`), /not a pairing link/);
  assert.throws(() => parsePairingLink("https://pi4.local:7443/#code=A"), /not a pairing link/);
  assert.throws(() => parsePairingLink("https://pi4.local:7443/#code=A&certificate=abcd"), /not whole/);
});

test("a device pairs with the link's code at the supervisor, added on the host; the code works once", async (t) => {
  const { door, link, fetch, device } = await pairedClient(t);
  assert.deepEqual(door.devices.map((d) => [d.id, d.name, d.fingerprint, d.addedBy, d.revokedAt]), [[device.id, "Anna's laptop", device.fingerprint, "host", null]]);
  assert.ok(door.requests.includes("POST /supervisor/pair"));
  const keys = memoryKeys();
  await assert.rejects(pair({ base: link.address, keys, key: await keys.create(), name: "again", code: link.code, fetch }),
    (e: FrontDoorError) => e.status === 403 && e.coded?.code === "pairing code wrong");
  assert.equal(await keys.load(), undefined, "a refused pairing keeps nothing");
});

test("every request is signed over its path as sent; the supervisor's state, the engines' lists and a command", async (t) => {
  const { door, client, device } = await pairedClient(t);
  const state = await client.state();
  assert.equal(state.connectionEngine.state, "running");
  assert.equal(state.assistantEngine.lastExit, "It exited with code 1.");
  assert.equal((await client.engine("GET", "/accounts"))[0].name, "anna@webmail.test");
  assert.deepEqual(await client.assistant("task.list"), { tasks: [] });
  await assert.rejects(client.assistant("nonsense"), (e: FrontDoorError) => e.status === 404);
  const signed = door.engine.seen.filter((s) => s.device === device.id).map((s) => `${s.method} ${s.url}`);
  assert.deepEqual(signed, ["GET /supervisor/state", "GET /accounts", "POST /assistant/task.list", "POST /assistant/nonsense"]);
});

test("an approval shows the fields and input from the bytes it signs, and signs exactly those bytes", async (t) => {
  const { door, client } = await pairedClient(t);
  const shown = await client.approval("act-1");
  assert.ok(shown.ok);
  assert.equal(shown.fields.operation, "send");
  assert.equal(shown.fields.account.name, "anna@webmail.test");
  assert.deepEqual(shown.input, { body: "See you at ten.", subject: "Tomorrow", to: "bert@webmail.test" });
  shown.action.fields = shown.action.fields.replace(/"expiresAt":"[^"]+"/, '"expiresAt":"2026-11-22T00:00:00.000Z"');
  assert.equal((await shown.approve()).status, "running");

  door.engine.actions.push({ ...door.engine.actions[0]!, id: "act-2", status: "pending", input: canonical({ to: "eve@elsewhere.test" }) });
  const tampered = await client.approval("act-2");
  assert.equal(tampered.ok, false);
  assert.match(!tampered.ok ? tampered.reason : "", /does not match the digest/);
  assert.equal("approve" in tampered, false);
});

test("the connection engine's events come through a signed stream that opens again after it ends", async (t) => {
  const { door, client } = await pairedClient(t);
  const events: StreamEvent[] = [];
  const opens: boolean[] = [];
  const stream = client.connectionEvents({ onEvent: (e) => events.push(e), onOpen: (again) => opens.push(again) }, { pauseMs: [20, 50] });
  t.after(() => stream.close());
  await until(() => opens.length === 1);
  door.engine.emit("action pending", { id: "act-1", account: "acc-1", operation: "send" });
  await until(() => events.length === 1);
  assert.deepEqual(events[0], { type: "action pending", id: undefined, data: { id: "act-1", account: "acc-1", operation: "send" } });
  door.engine.endStreams();
  await until(() => opens.length === 2);
  assert.deepEqual(opens, [false, true], "after a reopen the screens read their lists again");
});

test("the assistant engine's stream replays what came while it was away, each event once", async (t) => {
  const { door, client } = await pairedClient(t);
  const got: string[] = [];
  const opens: boolean[] = [];
  const stream = client.assistantEvents({ onEvent: (e) => got.push(e.id!), onOpen: (again) => opens.push(again) }, { pauseMs: [20, 50] });
  t.after(() => stream.close());
  await until(() => opens.length === 1);
  door.assistantEvent({ id: "run started:4", type: "run started", at: 1000, data: { run: 4, task: "morning", kind: "fixed run", trigger: "schedule" } });
  await until(() => got.length === 1);
  door.endAssistantStreams();
  door.assistantEvent({ id: "run queued:4", type: "run queued", at: 1000, data: { run: 4, task: "morning" } });
  door.assistantEvent({ id: "run finished:4", type: "run finished", at: 1005, data: { run: 4, task: "morning", outcome: { kind: "done" } } });
  await until(() => got.length === 3);
  assert.deepEqual(got, ["run started:4", "run queued:4", "run finished:4"]);
  const reopened = door.engine.seen.filter((s) => s.url.startsWith("/assistant/events")).map((s) => s.url);
  assert.deepEqual(reopened, ["/assistant/events", "/assistant/events?after=1000"]);
});

test("a stream that goes silent, or a computer that wakes from sleep, opens the stream again", async (t) => {
  const { door, client } = await pairedClient(t);
  door.flags.silent = true;
  const opens: boolean[] = [];
  const silent = client.assistantEvents({ onEvent() {}, onOpen: (again) => opens.push(again) }, { silenceMs: 150, tickMs: 25, pauseMs: [20, 50] });
  t.after(() => silent.close());
  await until(() => opens.length >= 2, 3_000);

  silent.close();
  door.flags.stuck = true;
  const tries = () => door.engine.seen.filter((x) => x.url.startsWith("/assistant/events")).length;
  const before = tries();
  const stuck = client.assistantEvents({ onEvent() {} }, { silenceMs: 150, tickMs: 25, pauseMs: [20, 50] });
  t.after(() => stuck.close());
  await until(() => tries() >= before + 2, 3_000);

  let skew = 0;
  const woke: boolean[] = [];
  const asleep = client.connectionEvents({ onEvent() {}, onOpen: (again) => woke.push(again) }, { tickMs: 25, wakeMs: 1_000, pauseMs: [20, 50], now: () => Date.now() + skew });
  t.after(() => asleep.close());
  await until(() => woke.length === 1);
  skew = 60_000;
  await until(() => woke.length === 2);
});

test("a device that was revoked ends its streams for good, with the engine's code", async (t) => {
  const { door, client, device } = await pairedClient(t);
  let ended: FrontDoorError | undefined;
  const opens: boolean[] = [];
  const stream = client.connectionEvents({ onEvent() {}, onOpen: (again) => opens.push(again), onEnd: (e) => (ended = e) }, { pauseMs: [20, 50] });
  t.after(() => stream.close());
  await until(() => opens.length === 1);
  door.revoke(device.id);
  await until(() => ended !== undefined);
  assert.equal(ended!.coded?.code, "device revoked");
  assert.equal(opens.length, 1);
});

test("a harness signs in through the assistant engine (sign-in.list, .start, .answer, .cancel): started, followed, answered, then it has it; one at a time; its times in ms", async (t) => {
  const { door, client, device } = await pairedClient(t);
  assert.deepEqual(await client.signInFlows(), []);
  const started = await client.startSignIn("claude code");
  assert.equal(started.state, "starting");
  assert.ok(typeof started.startedAt === "number" && started.endsAt === started.startedAt + 600_000);
  await assert.rejects(client.startSignIn("claude code"), (e: FrontDoorError) => e.status === 409 && e.coded?.code === "harness sign-in under way");
  await until(async () => (await client.signInFlows())[0]!.state === "waiting for you");
  const [waiting] = await client.signInFlows();
  assert.equal(waiting!.asksForCode, true);
  assert.match(waiting!.link!, /^https:\/\//);
  await assert.rejects(client.answerSignIn("claude code", "123456"), (e: FrontDoorError) => e.status === 422 && e.coded?.code === "harness code wrong");
  assert.equal((await client.answerSignIn("claude code", "stand-in-code#s1")).state, "signing in");
  await until(async () => (await client.signInFlows())[0]!.state === "done");
  const status = await client.harnessSignIns();
  assert.equal(status.find((s) => s.harness === "claude code")!.state, "present");
  assert.equal(status.find((s) => s.harness === "codex")!.state, "none");
  assert.ok(door.engine.seen.filter((s) => s.device === device.id).some((s) => s.url === "/assistant/sign-in.answer"));

  await client.startSignIn("codex");
  assert.equal((await client.cancelSignIn("codex")).state, "cancelled");
  await assert.rejects(client.cancelSignIn("codex"), (e: FrontDoorError) => e.status === 409);
});

test("encrypt everything: on gives the phrase once and changes nothing; confirm with the two words seals it, step by step; a wrong word encrypts nothing", async (t) => {
  const { door, client, device } = await pairedClient(t);
  assert.equal((await client.state()).lock, "off");
  await assert.rejects(client.encryptionOn("   "), (e: FrontDoorError) => e.status === 422 && e.coded?.code === "password empty");
  const { phrase } = await client.encryptionOn("a long sentence I remember");
  assert.equal(phrase.length, 12);
  assert.equal((await client.state()).lock, "off", "nothing changed yet");
  await assert.rejects(client.encryptionConfirm(["wrong", "words"], () => {}), (e: FrontDoorError) => e.status === 422 && e.coded?.code === "phrase words wrong");
  assert.equal((await client.state()).lock, "off");

  const again = await client.encryptionOn("a long sentence I remember");
  const steps: Conversion[] = [];
  await client.encryptionConfirm([again.phrase[again.ask[0] - 1]!, again.phrase[again.ask[1] - 1]!], (s) => steps.push(s));
  assert.deepEqual(steps.map((s) => s.type), ["preparing", "converting", "converting", "converting"]);
  assert.deepEqual(steps.filter((s) => s.type === "converting").map((s) => "number" in s && `${s.number}/${s.total}`), ["1/3", "2/3", "3/3"]);
  assert.equal((await client.state()).lock, "unlocked");
  assert.ok(door.engine.seen.filter((s) => s.device === device.id).some((s) => s.url === "/supervisor/encryption/confirm"), "signed by this device");
});

test("encrypt everything: locked after a restart, every other route 423; the password unlocks; the brake after five wrong tries says how long", async (t) => {
  const { door, client } = await pairedClient(t);
  door.encryption.turnOn("my password");
  door.encryption.state.startingMs = 0;
  door.restart();
  assert.equal((await client.state()).lock, "locked");
  await assert.rejects(client.engine("GET", "/accounts"), (e) => isLocked(e) && e.coded?.code === "home locked");
  await assert.rejects(client.assistant("task.list"), isLocked);
  for (let i = 0; i < 5; i++) await assert.rejects(client.unlock({ password: "not it" }), (e: FrontDoorError) => e.status === 403 && e.coded?.code === "password wrong" && e.retryAfter === undefined);
  await assert.rejects(client.unlock({ password: "my password" }), (e: FrontDoorError) => e.status === 429 && e.retryAfter === 30);
  door.encryption.state.until = 0;
  assert.deepEqual(await client.unlock({ password: "my password" }), { lock: "unlocked" });
  assert.equal((await client.state()).lock, "unlocked");
  assert.equal((await client.engine("GET", "/accounts"))[0].name, "anna@webmail.test");
});

test("encrypt everything: the recovery phrase unlocks with a new password; a word not in the list is named; off, a new password and a new phrase", async (t) => {
  const { door, client } = await pairedClient(t);
  const phrase = door.encryption.turnOn("old password");
  door.encryption.state.startingMs = 0;
  door.restart();
  const typo = [...phrase];
  typo[6] = "medow";
  await assert.rejects(client.unlock({ phrase: typo.join(" "), newPassword: "new one" }), (e: FrontDoorError) => e.status === 403 && e.coded?.code === "phrase word unknown" && (e.coded as { word: number }).word === 7);
  await assert.rejects(client.unlock({ phrase: phrase.join(" "), newPassword: " " }), (e: FrontDoorError) => e.status === 422);
  await client.unlock({ phrase: phrase.join("  ").toUpperCase(), newPassword: "new one" });
  await assert.rejects(client.changePassword("old password", "third"), (e: FrontDoorError) => e.status === 403);
  await client.changePassword("new one", "third");
  const fresh = await client.newRecoveryPhrase("third");
  assert.equal(fresh.phrase.length, 12);
  assert.notDeepEqual(fresh.phrase, phrase);

  door.encryption.state.stopWith = { code: "conversion stopped", turning: "off" };
  await assert.rejects(client.encryptionOff("third", () => {}), (e) => e instanceof ConversionStopped && e.coded.code === "conversion stopped" && e.coded.turning === "off");
  const steps: string[] = [];
  await client.encryptionOff("third", (s) => steps.push(s.type));
  assert.deepEqual(steps, ["turning off", "converting", "converting", "converting"]);
  assert.equal((await client.state()).lock, "off");
});

test("a run of a task that goes is cancelled through the assistant engine (run.cancel), and has ended", async (t) => {
  const { door, client } = await pairedClient(t);
  door.tasks.add({ name: "morning mail", kind: "agent run", what: { prompt: "Which mails need me?" }, accounts: [], when: "by hand" }, { runs: [{ id: 45, outcome: null }] });
  assert.deepEqual(await client.assistant("run.cancel", { id: 45 }), { run: 45, outcome: { kind: "cancelled" } });
  assert.deepEqual((await client.assistant("run.get", { id: 45 })).run.outcome, { kind: "cancelled" });
});
