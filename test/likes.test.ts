import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Client } from "../src/lib/client.ts";
import { FrontDoorError } from "../src/lib/errors.ts";
import { pair, parsePairingLink } from "../src/lib/pairing.ts";
import { signedSender } from "../src/lib/sender.ts";
import { afterLike, heartOf, heartsShown, signedOut, type Tapped, throughAccount } from "../src/page/ideas/likes.ts";
import { IDEAS_WORDS } from "../src/page/ideas/words.ts";
import { pinnedFetch } from "../src/program/pinned.ts";
import { memoryKeys, testDir } from "./support/dir.ts";
import { standInFrontDoor } from "./stand-ins/front-door.ts";

async function ready(t: TestContext) {
  const door = await standInFrontDoor(testDir(t));
  t.after(() => door.close());
  const link = parsePairingLink(door.pairingLink());
  const fetch = pinnedFetch({ address: link.address, certificate: link.certificate });
  const keys = memoryKeys();
  const device = await pair({ base: link.address, keys, key: await keys.create(), name: "Anna's laptop", code: link.code, fetch });
  return { door, client: new Client(signedSender({ base: link.address, key: (await keys.load())!.key, device: device.id, fetch })) };
}

const refused = async (p: Promise<unknown>, status: number) => {
  const error = await p.then(() => undefined, (e: unknown) => e);
  assert.ok(error instanceof FrontDoorError, `refused with ${status}`);
  assert.equal(error.status, status);
  return error;
};

test("signed out: the counts and no likes of the account; a like or a report is 409 and changes nothing", async (t) => {
  const { door, client } = await ready(t);
  assert.deepEqual(await client.galleryLikes(), { likes: { weather: 12, inbox: 4, subreddit: 2 }, mine: null, problem: null });
  const error = await refused(client.like("inbox", true), 409);
  assert.equal(error.coded?.code, "gallery needs sign-in");
  await refused(client.report("inbox", "spam-or-misleading"), 409);
  assert.equal(door.likes.counts.inbox, 4);
  assert.equal(door.likes.reports.size, 0);
});

test("signed in: the account's likes; a like and an unlike say the count, again the same; a report takes one of four reasons", async (t) => {
  const { door, client } = await ready(t);
  door.account.approve();
  assert.deepEqual((await client.galleryLikes()).mine, ["weather"]);
  assert.deepEqual(await client.like("inbox", true), { widget: "inbox", liked: true, count: 5 });
  assert.deepEqual(await client.like("inbox", true), { widget: "inbox", liked: true, count: 5 }, "again: the same");
  assert.deepEqual(await client.like("weather", false), { widget: "weather", liked: false, count: 11 });
  assert.deepEqual(await client.galleryLikes(), { likes: { weather: 11, inbox: 5, subreddit: 2 }, mine: ["inbox"], problem: null });
  assert.deepEqual(await client.like("news", true), { widget: "news", liked: true, count: 1 }, "a widget nobody liked yet");
  assert.deepEqual(await client.report("news", "reads-too-much"), { reported: true });
  assert.deepEqual(await client.report("news", "not-what-it-says"), { reported: true });
  assert.equal(door.likes.reports.get("news"), "not-what-it-says", "again: the reason replaces the one before");
  await refused(client.report("news", "because" as never), 400);
  await refused(client.like("Not An Id", true), 400);
});

test("the gallery out of reach: the counts as last kept with the problem, or none; a like or a report is 502", async (t) => {
  const { door, client } = await ready(t);
  door.account.approve();
  door.likes.unreachable = { code: "gallery unreachable" };
  assert.deepEqual(await client.galleryLikes(), { likes: { weather: 12, inbox: 4, subreddit: 2 }, mine: null, problem: { code: "gallery unreachable" } });
  await refused(client.like("inbox", true), 502);
  await refused(client.report("inbox", "spam-or-misleading"), 502);
  door.likes.noneKept = true;
  assert.deepEqual(await client.galleryLikes(), { likes: {}, mine: null, problem: { code: "gallery unreachable" } });
});

test("hearts are shown unless the gallery could not be asked and no counts were kept; signed out only without a problem", () => {
  assert.equal(heartsShown(undefined), false);
  assert.equal(heartsShown({ likes: {}, mine: null, problem: null }), true, "nobody liked anything yet: empty hearts");
  assert.equal(heartsShown({ likes: {}, mine: null, problem: { code: "gallery unreachable" } }), false);
  assert.equal(heartsShown({ likes: { inbox: 4 }, mine: null, problem: { code: "gallery unreachable" } }), true, "the counts kept");
  assert.equal(signedOut({ likes: {}, mine: null, problem: null }), true);
  assert.equal(signedOut({ likes: { inbox: 4 }, mine: null, problem: { code: "gallery error" } }), false, "not read: a tap asks");
  assert.equal(signedOut({ likes: {}, mine: [], problem: null }), false);
});

test("a heart: the count read, or a like on its way; a like the gallery took sets its count and the account's likes", () => {
  const read = { likes: { weather: 12, inbox: 4 }, mine: ["weather"], problem: null };
  assert.deepEqual(heartOf(read, "weather"), { count: 12, mine: true });
  assert.deepEqual(heartOf(read, "news"), { count: 0, mine: false });
  assert.deepEqual(heartOf(read, "inbox", { count: 5, mine: true }), { count: 5, mine: true });
  assert.deepEqual(afterLike(read, { widget: "inbox", liked: true, count: 5 }), { likes: { weather: 12, inbox: 5 }, mine: ["weather", "inbox"], problem: null });
  assert.deepEqual(afterLike(read, { widget: "weather", liked: false, count: 11 }), { likes: { weather: 11, inbox: 4 }, mine: [], problem: null });
  assert.deepEqual(afterLike({ ...read, mine: null }, { widget: "inbox", liked: true, count: 5 }).mine, ["inbox"]);
});

test("the heart's name says the widget and its count, in both languages; the reasons in the gallery's order", () => {
  const en = IDEAS_WORDS.en.likes.label;
  const nl = IDEAS_WORDS.nl.likes.label;
  assert.equal(en("Weather", 0, "0"), "Like Weather, no likes yet");
  assert.equal(en("Weather", 1, "1"), "Like Weather, 1 like");
  assert.equal(en("Weather", 1200, "1,200"), "Like Weather, 1,200 likes");
  assert.equal(nl("Weer", 0, "0"), "Weer liken, nog geen likes");
  assert.equal(nl("Weer", 12, "12"), "Weer liken, 12 likes");
  assert.deepEqual(Object.keys(IDEAS_WORDS.nl.report.reasons), ["shows-what-it-should-not", "not-what-it-says", "spam-or-misleading", "reads-too-much"]);
  assert.deepEqual(Object.values(IDEAS_WORDS.en.report.reasons), ["It shows something it shouldn't", "It doesn't do what it says", "It's spam or misleading", "It reads more than it needs"]);
});

test("the account window: a like or a report not signed in waits for it and, once signed in, goes through once; Not now does nothing", async () => {
  const gate = () => {
    const log: string[] = [];
    let signedIn = false;
    let open: ((ok: boolean) => void) | undefined;
    const first = async (): Promise<Tapped> => (log.push("first"), signedIn ? "done" : "sign in");
    const again = async (): Promise<Tapped> => (log.push("again"), signedIn ? "done" : "sign in");
    const ask = () => (log.push("window"), new Promise<boolean>((resolve) => (open = resolve)));
    return { log, first, again, ask, answer: (ok: boolean, now = ok) => ((signedIn = now), open!(ok)) };
  };

  const like = gate();
  const going = throughAccount(like.first, like.ask, like.again);
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(like.log, ["first", "window"], "waits: nothing sent while the window is open");
  like.answer(true);
  assert.equal(await going, "done");
  assert.deepEqual(like.log, ["first", "window", "again"], "signed in: through, once");

  const report = gate();
  const notNow = throughAccount(report.first, report.ask, report.again);
  await new Promise((r) => setImmediate(r));
  report.answer(false);
  assert.equal(await notNow, "not now");
  assert.deepEqual(report.log, ["first", "window"], "Not now: nothing sent");

  const meanwhile = gate();
  const out = throughAccount(meanwhile.first, meanwhile.ask, meanwhile.again);
  await new Promise((r) => setImmediate(r));
  meanwhile.answer(true, false);
  assert.equal(await out, "refused", "signed out again meanwhile: it did not go through, no second window");
  assert.deepEqual(meanwhile.log, ["first", "window", "again"]);

  const direct = gate();
  const asked: string[] = [];
  assert.equal(await throughAccount(async () => "done", async () => (asked.push("window"), true), direct.again), "done");
  assert.equal(await throughAccount(async () => "refused", async () => (asked.push("window"), true), direct.again), "refused");
  assert.deepEqual([asked, direct.log], [[], []], "signed in: no window, no second try");
});
