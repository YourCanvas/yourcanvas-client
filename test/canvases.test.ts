import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import type { Place } from "@yourcanvas/protocol/contracts/assistant-engine";
import { canvasCommands, drawFrom, formOf, givenText, putBack, type TileListed } from "../src/lib/canvases.ts";
import { resolveTile } from "@yourcanvas/protocol/widget/tiles";
import type { Block } from "@yourcanvas/protocol/widget/blocks";
import { linesOf } from "../src/lib/views.ts";
import { touched } from "../src/lib/reads.ts";
import { Client } from "../src/lib/client.ts";
import { FrontDoorError } from "../src/lib/errors.ts";
import { pair, parsePairingLink } from "../src/lib/pairing.ts";
import { signedSender } from "../src/lib/sender.ts";
import type { StreamEvent } from "../src/lib/streams.ts";
import { pinnedFetch } from "../src/program/pinned.ts";
import { memoryKeys, testDir, until } from "./support/dir.ts";
import { standInFrontDoor } from "./stand-ins/front-door.ts";

async function bare<C extends { id: number }>(cv: ReturnType<typeof canvasCommands>, made: Promise<C>): Promise<C> {
  const c = await made;
  for (const p of (await cv.get(c.id)).placements) if (p.tile.kind === "text") await cv.removeTile(p.tile.id!);
  return c;
}

const MAIL: Block = { type: "text", role: "figure", key: "value", value: { $result: "json.unread", as: "number" } };
const head = (words: string): Block => ({ type: "text", role: "head", key: "text", parts: [words] });
const textView = (big: unknown[], small?: unknown[]): Block => (small
  ? { type: "col", gap: "xs", children: [{ type: "text", role: "display", key: "big", parts: big }, { type: "text", role: "body", key: "small", parts: small }] }
  : { type: "text", role: "display", key: "big", parts: big }) as Block;
const linesNow = (tile: { view: Parameters<typeof linesOf>[0] }) => ({ big: linesOf(tile.view).big?.parts, small: linesOf(tile.view).small?.parts });

async function pairedClient(t: TestContext) {
  const door = await standInFrontDoor(testDir(t));
  t.after(() => door.close());
  const link = parsePairingLink(door.pairingLink());
  const fetch = pinnedFetch({ address: link.address, certificate: link.certificate });
  const keys = memoryKeys();
  const device = await pair({ base: link.address, keys, key: await keys.create(), name: "Anna's laptop", code: link.code, fetch });
  const client = new Client(signedSender({ base: link.address, key: (await keys.load())!.key, device: device.id, fetch }));
  return { door, client, cv: canvasCommands(client) };
}

test("the canvas commands: make, name, style, order and read canvases, each change told as `canvas changed`", async (t) => {
  const { door, client, cv } = await pairedClient(t);
  const events: StreamEvent[] = [];
  const stream = client.assistantEvents({ onEvent: (e) => events.push(e) });
  t.after(() => stream.close());
  await until(() => door.assistantEvent !== undefined);

  assert.deepEqual(await cv.list(), []);
  const morning = await cv.add({ name: "Morning", wall: { photo: "denali" } });
  assert.deepEqual([morning.name, morning.wall, morning.text, morning.position], ["Morning", { photo: "denali" }, "#ffffff", 0]);
  const work = await cv.add({ name: "Work", wall: { colour: "#1f2c44" }, text: "#1a2030" });
  assert.equal((await cv.rename(work.id, "Werk")).name, "Werk");
  assert.deepEqual((await cv.style(morning.id, { wall: { colour: "#2b423c" } })).wall, { colour: "#2b423c" });
  await cv.move(work.id, 0);
  assert.deepEqual((await cv.list()).map((c) => c.name), ["Werk", "Morning"]);
  await until(() => events.filter((e) => e.type === "canvas changed").length === 5);
  assert.deepEqual(events.filter((e) => e.type === "canvas changed").map((e) => e.data.data.canvas), [morning.id, work.id, work.id, morning.id, work.id]);
  const [greeting] = (await cv.get(morning.id)).placements;
  assert.deepEqual([greeting!.tile.kind, greeting!.tile.task, greeting!.look, greeting!.places.wide], ["text", null, "clear", { x: 0, y: 0, w: 8, h: 2 }]);
  assert.deepEqual(linesNow(greeting!.tile).big, [{ local: "greeting" }, { text: ", " }, { local: "name" }, { text: "." }]);

  await assert.rejects(cv.add({ name: " Morning" }), (e: unknown) => e instanceof FrontDoorError && e.status === 400 && e.kind === "bad request" && /\/name must match pattern/.test(e.message));
  await assert.rejects(cv.get(99), (e: unknown) => e instanceof FrontDoorError && e.status === 404);
});

const at = (x: number, y: number, w: number, h: number): Place => ({ x, y, w, h });

test("placements on the free grid: added naming canvases only, at the first free spot of each form; placed in one form with push-down; restyled; taken from its last canvas the tile stays, in the Library, and its task is switched off", async (t) => {
  const { door, cv } = await pairedClient(t);
  door.tasks.add({ name: "mail", kind: "fixed run", what: { steps: [] }, accounts: ["acc-gmail"], when: "by hand" });
  const canvas = await bare(cv, cv.add({ name: "Morning" }));
  const other = await bare(cv, cv.add({ name: "Work" }));
  const mail = await cv.addTile({ task: "mail", view: MAIL });
  const news = await cv.addTile({ task: null, view: head("Night trains") });
  const { placements: [p, q] } = await cv.addPlacement(mail.id, [canvas.id, other.id]);
  assert.deepEqual([p!.canvas, q!.canvas, p!.look], [canvas.id, other.id, "standard"]);
  assert.deepEqual(p!.places, { wide: at(0, 0, 4, 4), medium: at(0, 0, 6, 6), narrow: at(0, 0, 8, 8) }, "a new widget comes square");
  const { placements: [n] } = await cv.addPlacement(news.id, [canvas.id]);
  assert.deepEqual(n!.places, { wide: at(4, 0, 4, 4), medium: at(6, 0, 6, 6), narrow: at(0, 8, 8, 8) });

  const answer = await cv.place(n!.id, "wide", at(0, 1, 4, 2));
  assert.deepEqual(answer, { canvas: canvas.id, form: "wide", layout: [{ id: n!.id, ...at(0, 1, 4, 2) }, { id: p!.id, ...at(0, 3, 4, 4) }] });
  await cv.place(p!.id, "wide", at(8, 0, 2, 2));
  const read = await cv.get(canvas.id);
  assert.deepEqual(read.placements.map((x) => x.places.wide), [at(8, 0, 2, 2), at(0, 1, 4, 2)]);
  assert.deepEqual(read.placements.map((x) => x.places.medium), [at(0, 0, 6, 6), at(6, 0, 6, 6)]);
  await cv.place(p!.id, "wide", at(0, 3, 3, 5));
  await assert.rejects(cv.place(p!.id, "medium", at(0, 0, 2, 2)), /at least 3 by 3/);
  await assert.rejects(cv.place(p!.id, "wide", at(0, 0, 9, 2)), /at most 8 columns wide/);
  await cv.place(p!.id, "wide", at(12, 9, 4, 4));
  const tidied = await cv.tidy(canvas.id, "wide");
  assert.deepEqual(tidied, { canvas: canvas.id, form: "wide", layout: [{ id: p!.id, ...at(4, 0, 4, 4) }, { id: n!.id, ...at(0, 0, 4, 2) }] });
  assert.deepEqual((await cv.get(canvas.id)).placements.map((x) => x.places.medium), [at(0, 0, 6, 6), at(6, 0, 6, 6)]);
  await assert.rejects(cv.place(p!.id, "narrow", at(6, 0, 4, 4)), /x \+ w is at most 8/);
  await cv.stylePlacement(p!.id, "clear");
  assert.equal((await cv.get(canvas.id)).placements[0]!.look, "clear");
  assert.deepEqual((await cv.get(canvas.id)).placements[0]!.tile.problem, { kind: "never ran", outcome: null }, "a tile is never empty: it says it never ran");

  assert.deepEqual(await cv.removePlacement(q!.id), { id: q!.id, taskOff: null, thrownAway: false });
  assert.equal(door.tasks.tasks.get("mail")!.on, true, "switched on as it was placed");
  assert.deepEqual(await cv.removePlacement(p!.id), { id: p!.id, taskOff: "mail", thrownAway: false });
  assert.equal(door.tasks.tasks.get("mail")!.on, false);
  assert.deepEqual((await cv.tiles()).map((x) => [x.id, x.canvases]), [[mail.id, []], [news.id, [canvas.id]]]);
  assert.deepEqual((await cv.addPlacement(mail.id, [other.id])).taskOn, "mail");
  assert.equal(door.tasks.tasks.get("mail")!.on, true);
});

test("Remove all and Undo: canvas.clear takes every widget off in one write, the tiles stay; putting them back places the same tiles where they stood in all three forms, and the engine switches their task on", async (t) => {
  const { door, client, cv } = await pairedClient(t);
  door.tasks.add({ name: "mail", kind: "fixed run", what: { steps: [] }, accounts: ["acc-gmail"], when: "by hand", on: true });
  const canvas = await bare(cv, cv.add({ name: "Morning" }));
  const other = await bare(cv, cv.add({ name: "Work" }));
  const mail = await cv.addTile({ task: "mail", view: MAIL });
  const news = await cv.addTile({ task: null, view: head("Night trains") });
  await cv.addPlacement(mail.id, [canvas.id]);
  await cv.addPlacement(news.id, [canvas.id, other.id], { look: "paper" });
  await cv.place((await cv.get(canvas.id)).placements[1]!.id, "narrow", at(4, 9, 4, 4));
  const before = (await cv.get(canvas.id)).placements;
  const taken = before.map((p) => ({ placement: p.id, places: p.places, look: p.look, tile: p.tile.id! }));

  assert.deepEqual(await cv.clear(canvas.id, true), { id: canvas.id, tasksOff: ["mail"], thrownAway: [] }, "a dry run says what it would switch off");
  assert.deepEqual([(await cv.get(canvas.id)).placements.length, door.tasks.tasks.get("mail")!.on], [2, true], "and changes nothing");
  const left = await cv.clear(canvas.id);
  assert.deepEqual(left, { id: canvas.id, tasksOff: ["mail"], thrownAway: [] }, "the headline stays on Work");
  assert.deepEqual((await cv.get(canvas.id)).placements, []);
  assert.deepEqual((await cv.list()).map((c) => c.name), ["Morning", "Work"], "the canvas stays");
  assert.deepEqual((await cv.tiles()).map((x) => x.id), [mail.id, news.id], "the tiles stay");

  const sent = door.canvases.sent.length;
  await putBack(client, canvas.id, taken);
  assert.deepEqual(door.canvases.sent.slice(sent).map((s) => s.command), ["placement.add", "placement.add", "tile.list"], "nothing is made again; the text widgets are read for values from the widgets put back");
  const after = (await cv.get(canvas.id)).placements;
  assert.deepEqual(after.map((p) => [p.tile.id, p.places, p.look]), before.map((p) => [p.tile.id, p.places, p.look]), "the same tiles, where they stood");
  assert.equal(door.tasks.tasks.get("mail")!.on, true, "its task is on again");

  await cv.clear(canvas.id);
  await client.assistant("task.off", { name: "mail" });
  await putBack(client, canvas.id, taken);
  assert.equal(door.tasks.tasks.get("mail")!.on, false);
});

test("a greeting, a text widget with no task, stays out of the Library: thrown away from its last canvas; Undo makes it again where it stood, a value from another widget back from that widget's new placement", async (t) => {
  const { door, client, cv } = await pairedClient(t);
  const canvas = await cv.add({ name: "Morning" });
  const news = await cv.addTile({ task: null, view: head("Night trains") });
  const [headline] = (await cv.addPlacement(news.id, [canvas.id])).placements;
  const [greeting] = (await cv.get(canvas.id)).placements;
  await cv.editTile(greeting!.tile.id!, { task: null, kind: "text", view: textView([{ local: "greeting" }, ", ", { local: "name" }, "."], [{ widget: { placement: headline!.id, field: "text" } }]) });
  const before = (await cv.get(canvas.id)).placements;
  assert.deepEqual((await cv.library()).map((x) => x.id), [news.id], "placed, it is not listed");

  const one = before.find((p) => p.tile.kind === "text")!;
  let listedNow = await cv.tiles();
  assert.deepEqual(await cv.removePlacement(one.id), { id: one.id, taskOff: null, thrownAway: true });
  assert.deepEqual((await cv.tiles()).map((x) => x.id), [news.id]);
  await putBack(client, canvas.id, [{ placement: one.id, places: one.places, look: one.look, tile: one.tile.id!, given: givenText(one.tile, listedNow) }], [one.tile.id!]);
  const back = (await cv.get(canvas.id)).placements.find((p) => p.tile.kind === "text")!;
  assert.deepEqual([back.places, back.look, linesNow(back.tile)], [one.places, one.look, linesNow(one.tile)], "as it was, the headline's value too");

  const all = (await cv.get(canvas.id)).placements;
  listedNow = await cv.tiles();
  const left = await cv.clear(canvas.id);
  assert.deepEqual(left, { id: canvas.id, tasksOff: [], thrownAway: [back.tile.id] });
  assert.deepEqual((await cv.library()).map((x) => x.id), [news.id]);
  await putBack(client, canvas.id, all.map((p) => ({ placement: p.id, places: p.places, look: p.look, tile: p.tile.id!, given: givenText(p.tile, listedNow) })), left.thrownAway);
  const after = (await cv.get(canvas.id)).placements;
  const newHeadline = after.find((p) => p.tile.id === news.id)!;
  assert.deepEqual(linesNow(after.find((p) => p.tile.kind === "text")!.tile).small, [{ widget: { placement: newHeadline.id, field: "text" } }]);
  assert.equal(givenText(newHeadline.tile, await cv.tiles()), undefined, "only a text widget with no task is made again");

  const standing = (await cv.get(canvas.id)).placements.find((p) => p.tile.id === news.id)!;
  await cv.removePlacement(standing.id);
  await putBack(client, canvas.id, [{ placement: standing.id, places: standing.places, look: standing.look, tile: news.id }]);
  const again = (await cv.get(canvas.id)).placements;
  const headlineNow = again.find((p) => p.tile.id === news.id)!;
  assert.notEqual(headlineNow.id, standing.id);
  assert.deepEqual(linesNow(again.find((p) => p.tile.kind === "text")!.tile).small, [{ widget: { placement: headlineNow.id, field: "text" } }]);

  const now = (await cv.get(canvas.id)).placements.find((p) => p.tile.kind === "text")!;
  await cv.editTile(now.tile.id!, { task: null, kind: "text", view: textView(["Hi ", { widget: { placement: headlineNow.id, field: "text" } }]) });
  await cv.removePlacement(headlineNow.id);
  const stale = (await cv.get(canvas.id)).placements.find((p) => p.tile.kind === "text")!;
  listedNow = await cv.tiles();
  await cv.removePlacement(stale.id);
  await putBack(client, canvas.id, [{ placement: stale.id, places: stale.places, look: stale.look, tile: stale.tile.id!, given: givenText(stale.tile, listedNow) }], [stale.tile.id!]);
  assert.deepEqual(linesNow((await cv.get(canvas.id)).placements.find((p) => p.tile.kind === "text")!.tile).big, [{ text: "Hi " }]);

  const news2 = await cv.addTile({ task: null, view: head("Rain") });
  const [rain] = (await cv.addPlacement(news2.id, [canvas.id])).placements;
  const both = (await cv.get(canvas.id)).placements.find((p) => p.tile.kind === "text")!;
  const keptHeadline = (await cv.addPlacement(news.id, [canvas.id])).placements[0]!;
  await cv.editTile(both.tile.id!, { task: null, kind: "text", view: textView([{ widget: { placement: rain!.id, field: "text" } }], [{ widget: { placement: keptHeadline.id, field: "text" } }]) });
  await cv.removePlacement(rain!.id);
  const goneBig = (await cv.get(canvas.id)).placements.find((p) => p.tile.kind === "text")!;
  listedNow = await cv.tiles();
  await cv.removePlacement(goneBig.id);
  await putBack(client, canvas.id, [{ placement: goneBig.id, places: goneBig.places, look: goneBig.look, tile: goneBig.tile.id!, given: givenText(goneBig.tile, listedNow) }], [goneBig.tile.id!]);
  const back2 = linesNow((await cv.get(canvas.id)).placements.find((p) => p.tile.kind === "text")!.tile);
  assert.deepEqual([back2.big, back2.small], [[{ local: "greeting" }], [{ widget: { placement: keptHeadline.id, field: "text" } }]]);
  const grid: Block = { type: "grid", columns: 2, children: [{ type: "text", role: "display", key: "big", parts: ["Hi"] }, { type: "badge", value: "new" }] };
  const g = (await cv.get(canvas.id)).placements.find((p) => p.tile.kind === "text")!;
  await cv.editTile(g.tile.id!, { task: null, kind: "text", view: grid });
  listedNow = await cv.tiles();
  await cv.removePlacement(g.id);
  await putBack(client, canvas.id, [{ placement: g.id, places: g.places, look: g.look, tile: g.tile.id!, given: givenText(g.tile, listedNow) }], [g.tile.id!]);
  assert.deepEqual((await cv.tiles()).find((t) => t.kind === "text")!.view, grid);
  assert.ok(door.canvases.sent.some((s) => s.command === "tile.add"));

  const sun = await cv.addTile({ task: null, view: head("Sun") });
  const moon = await cv.addTile({ task: null, view: head("Moon") });
  const sunAt = (await cv.addPlacement(sun.id, [canvas.id])).placements[0]!;
  const moonAt = (await cv.addPlacement(moon.id, [canvas.id])).placements[0]!;
  const greet = (await cv.get(canvas.id)).placements.find((p) => p.tile.kind === "text")!;
  await cv.editTile(greet.tile.id!, { task: null, kind: "text", view: textView(["Hi ", { widget: { placement: sunAt.id, field: "text" } }], [{ widget: { placement: moonAt.id, field: "text" } }]) });
  await cv.removePlacement(moonAt.id);
  await cv.removePlacement(sunAt.id);
  await putBack(client, canvas.id, [{ placement: sunAt.id, places: sunAt.places, look: sunAt.look, tile: sun.id }]);
  const after2 = (await cv.get(canvas.id)).placements;
  const sunNow = after2.find((p) => p.tile.id === sun.id)!;
  assert.deepEqual(linesNow(after2.find((p) => p.tile.kind === "text")!.tile), { big: [{ text: "Hi " }, { widget: { placement: sunNow.id, field: "text" } }], small: [{ local: "greeting" }] });

  const evening = await cv.add({ name: "Evening" });
  for (const p of (await cv.get(evening.id)).placements) if (p.tile.kind === "text") await cv.removeTile(p.tile.id!);
  const greetTile = after2.find((p) => p.tile.kind === "text")!.tile.id!;
  await cv.addPlacement(greetTile, [evening.id]);
  const moonThere = (await cv.addPlacement(moon.id, [evening.id])).placements[0]!;
  await cv.editTile(greetTile, { task: null, kind: "text", view: textView(["Hi ", { widget: { placement: sunNow.id, field: "text" } }], [{ widget: { placement: moonThere.id, field: "text" } }]) });
  await cv.removePlacement(sunNow.id);
  await putBack(client, canvas.id, [{ placement: sunNow.id, places: sunNow.places, look: sunNow.look, tile: sun.id }]);
  const sunBack = (await cv.get(canvas.id)).placements.find((p) => p.tile.id === sun.id)!;
  assert.deepEqual(linesNow((await cv.get(canvas.id)).placements.find((p) => p.tile.kind === "text")!.tile), { big: [{ text: "Hi " }, { widget: { placement: sunBack.id, field: "text" } }], small: [{ widget: { placement: moonThere.id, field: "text" } }] });
});

test("the Library: every tile with where it came from, when it was made and left its last canvas, the canvases it stands on, what it draws and its task; on no canvas its task is off and cannot be switched on; throwing away takes the task along with its last tile; `library changed` after each change", async (t) => {
  const { door, client, cv } = await pairedClient(t);
  const events: StreamEvent[] = [];
  const stream = client.assistantEvents({ onEvent: (e) => events.push(e) });
  t.after(() => stream.close());
  await until(() => door.assistantEvent !== undefined);
  door.tasks.add({ name: "mail", kind: "fixed run", what: { steps: [] }, accounts: ["acc-gmail"], when: "by hand", on: true });
  door.tasks.add({ name: "digest", kind: "one question", what: { question: "What matters?" }, accounts: ["acc-gmail"], when: { rrule: "FREQ=DAILY", timeZone: "Europe/Amsterdam" }, on: true });
  const canvas = await bare(cv, cv.add({ name: "Morning" }));
  const mail = await cv.addTile({ task: "mail", view: MAIL });
  const digest = await cv.addTile({ task: "digest", view: { type: "text", role: "head", value: { $result: "markdown" } } });
  const photo = await cv.addTile({ task: null, label: "Denali", view: { type: "image", photo: "denali", fit: "fill" } });
  const { placements: [p] } = await cv.addPlacement(mail.id, [canvas.id]);
  await cv.addPlacement(digest.id, [canvas.id]);

  const listed = await cv.library();
  assert.deepEqual(listed.map((x) => [x.id, x.origin, x.canvases, x.leftAt, x.label]), [
    [mail.id, null, [canvas.id], null, "mail"], [digest.id, null, [canvas.id], null, "digest"], [photo.id, null, [], null, "Denali"],
  ]);
  assert.ok(listed.every((x) => typeof x.madeAt === "number"));
  assert.deepEqual(listed[1]!.task, { name: "digest", kind: "one question", when: { rrule: "FREQ=DAILY", timeZone: "Europe/Amsterdam" }, on: true, ai: true });
  assert.equal(listed[0]!.task!.ai, false, "a fixed run uses no AI");
  assert.equal(listed[2]!.task, null);
  assert.deepEqual(listed[0]!.tile.view, { type: "text", role: "figure", key: "value", parts: [{ value: null }] }, "drawn as canvas.get draws it");

  await cv.removePlacement(p!.id);
  const left = (await cv.library()).find((x) => x.id === mail.id)!;
  assert.deepEqual([left.canvases, typeof left.leftAt, left.task!.on], [[], "number", false]);
  await assert.rejects(client.assistant("task.on", { name: "mail" }), (e: unknown) => e instanceof FrontDoorError && e.status === 409 && e.coded?.code === "task only in library");
  await until(() => events.some((e) => e.type === "library changed"));
  assert.deepEqual(touched("assistant", events.find((e) => e.type === "library changed")!.data), ["library"]);

  assert.deepEqual(await cv.removeTile(mail.id), { id: mail.id, canvases: [], taskOff: null, taskRemoved: "mail" });
  assert.equal(door.tasks.tasks.has("mail"), false);
  assert.deepEqual(await cv.removeTile(photo.id), { id: photo.id, canvases: [], taskOff: null, taskRemoved: null });
  door.tasks.add({ name: "digest", kind: "one question", what: { question: "What matters?" }, accounts: ["acc-gmail"], when: { rrule: "FREQ=DAILY", timeZone: "Europe/Amsterdam" }, on: true }, { runs: [{ id: 77 }] });
  await assert.rejects(cv.removeTile(digest.id), (e: unknown) => e instanceof FrontDoorError && e.status === 409 && e.coded?.code === "task running");
  assert.deepEqual((await cv.library()).map((x) => x.id), [digest.id]);
});

test("the form by the window's width", () => {
  assert.deepEqual([formOf(390), formOf(560), formOf(561), formOf(1100), formOf(1101), formOf(2560)], ["narrow", "narrow", "medium", "medium", "wide", "wide"]);
});

test("a tile is drawn by the protocol's resolveTile, as the engine's canvas.get draws it, with the run and when it began", () => {
  const result = { run: 7, at: 1795334400000, json: { steps: { inbox: { unread: 3, open: true } } } };
  const tile = { task: "mail", view: { type: "col", children: [{ type: "text", role: "figure", value: { $from: "inbox", path: "unread", as: "number" } }, { type: "text", role: "meta", value: { $from: "inbox", path: "open", as: "number" } }] } as Block };
  const engine = resolveTile(tile, { task: "mail", markdown: "", ...result }, { timeZone: "UTC" });
  assert.deepEqual(drawFrom(tile, result), { view: engine.view, hasDetail: engine.hasDetail, run: 7, at: 1795334400000 });
  assert.deepEqual(linesOf(drawFrom(tile, result).view).big?.parts, [{ value: { as: "number", value: 3 } }]);
  assert.deepEqual(linesOf(drawFrom(tile, result).view).small?.parts, [{ value: null }], "a yes or no is no number");
  assert.deepEqual(drawFrom(tile, undefined), { view: resolveTile(tile, undefined, { timeZone: "UTC" }).view, hasDetail: false, run: null, at: null });
});

test("an answer to canvas.list without canvases reads as none, so a phone paired to such a home gets past Connecting", async () => {
  const cv = canvasCommands({ assistant: async () => ({}) } as unknown as Client);
  assert.deepEqual(await cv.list(), []);
});
