import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { canvasCommands } from "../src/lib/canvases.ts";
import { Client } from "../src/lib/client.ts";
import { FrontDoorError } from "../src/lib/errors.ts";
import { pair, parsePairingLink } from "../src/lib/pairing.ts";
import { signedSender } from "../src/lib/sender.ts";
import type { Account, Operation, Package } from "@yourcanvas/protocol/contracts/connection-engine";
import type { Proposal, Task } from "../src/lib/types.ts";
import { accept, acceptText, chipsFor, planOf, save, takeBack, withTile } from "../src/page/builder/build.ts";
import { pinnedFetch } from "../src/program/pinned.ts";
import { memoryKeys, testDir, until } from "./support/dir.ts";
import { withIdeas } from "./support/ideas.ts";
import { viewWords } from "./support/views.ts";
import type { DrawnTile } from "../src/lib/canvases.ts";
import { standInFrontDoor } from "./stand-ins/front-door.ts";

const TZ = "Europe/Amsterdam";
const inbox: Task = {
  name: "new mail", kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-gmail", operation: "inbox.list", input: {} }] },
  accounts: ["acc-gmail"], when: { rrule: "FREQ=MINUTELY;INTERVAL=15", timeZone: TZ },
};
const proposal = (id: number, more: Partial<Proposal> = {}): Proposal => ({
  id, change: "new", name: "new mail", from: { task: "conversation 3", run: 30 }, at: Date.now(), changedFields: null, flows: [], task: inbox,
  tile: { task: "new mail", view: { type: "repeat", items: { $from: "inbox", path: "items" }, limit: 3, item: { type: "col", children: [{ type: "text", role: "title", value: { $item: "from" } }, { type: "text", role: "meta", value: { $item: "subject" } }] } } },
  ...more,
});

async function ready(t: TestContext) {
  const door = await standInFrontDoor(testDir(t));
  t.after(() => door.close());
  const canvas = withIdeas(door);
  const link = parsePairingLink(door.pairingLink());
  const fetch = pinnedFetch({ address: link.address, certificate: link.certificate });
  const keys = memoryKeys();
  const device = await pair({ base: link.address, keys, key: await keys.create(), name: "Anna's laptop", code: link.code, fetch });
  const client = new Client(signedSender({ base: link.address, key: (await keys.load())!.key, device: device.id, fetch }));
  const names = {
    packages: await client.engine<Package[]>("GET", "/packages"),
    accounts: await client.engine<Account[]>("GET", "/accounts"),
    operations: await client.engine<Operation[]>("GET", "/operations"),
  };
  return { door, client, canvas, names };
}

test("a proposal with a tile: tried, the real tile drawn from that run; accepted at the first free spot, then in its look, showing the try", async (t) => {
  const { door, client, canvas } = await ready(t);
  door.conversations.proposal(proposal(1));
  const [p] = (await client.assistant<{ proposals: Proposal[] }>("proposal.list")).proposals.filter((x) => x.from.task === "conversation 3");
  assert.ok(p && withTile(p));

  const tried = await client.assistant<{ run: number; ok: boolean; tile: DrawnTile }>("proposal.run", { id: 1 });
  assert.equal(tried.ok, true);
  assert.equal(tried.tile.view.type, "repeat");
  assert.equal(viewWords(tried.tile.view)[0], "Jan de Vries", "the tile as it will be, from the run's own result");
  assert.equal(tried.tile.source[0]!.name, "anna@gmail.com");

  const made = await accept(client, p!, { canvases: [canvas], look: "paper", flows: [] });
  assert.deepEqual(door.conversations.decided.at(-1), { id: 1, how: "yes", canvases: [canvas] }, "the yes names the canvas only");
  const on = await canvasCommands(client).get(canvas);
  const placed = on.placements.find((x) => x.id === made.placement)!;
  assert.equal(placed.look, "paper", "then styled in the look chosen");
  assert.deepEqual(placed.places.wide, { x: 8, y: 0, w: 4, h: 4 }, "beside the greeting, square");
  assert.equal(placed.tile.task, "new mail");
  assert.equal(made.tried, tried.run);
  assert.equal(placed.tile.run, tried.run);
  assert.equal(viewWords(placed.tile.view)[0], "Jan de Vries");
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(door.tasks.ran, [], "not run again");
  assert.equal((await client.assistant<{ proposals: Proposal[] }>("proposal.list")).proposals.length, 0, "the proposal is settled");

  await takeBack(client, { tile: made.tile, task: made.name });
  assert.deepEqual((await canvasCommands(client).get(canvas)).placements.map((x) => x.tile.kind), ["text"], "the canvas has its greeting only again");
  assert.deepEqual((await canvasCommands(client).library()).map((x) => x.tile.kind), [], "not in the Library either; the greeting never is");
  assert.deepEqual(door.tasks.removed, ["new mail"]);
});

test("Save to library: the yes names no canvas, so the tile is in the Library on no canvas, made by the assistant, its task saved off, and nothing runs", async (t) => {
  const { door, client, canvas } = await ready(t);
  door.conversations.proposal(proposal(1));
  const [p] = (await client.assistant<{ proposals: Proposal[] }>("proposal.list")).proposals;
  const saved = await save(client, p!, []);
  assert.deepEqual(door.conversations.decided.at(-1), { id: 1, how: "yes", canvases: [] });
  assert.deepEqual((await canvasCommands(client).get(canvas)).placements.map((x) => x.tile.kind), ["text"], "on no canvas: the greeting only");
  const kept = (await canvasCommands(client).library()).find((x) => x.tile.kind !== "text");
  assert.deepEqual([kept!.id, kept!.origin, kept!.canvases, kept!.leftAt, kept!.task!.name, kept!.task!.on], [saved.tile, { from: "assistant" }, [], null, "new mail", false]);
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(door.tasks.ran, [], "nothing runs");
});

test("accepted with no try that went well, a fixed run runs once so its tile is not empty", async (t) => {
  const { door, client, canvas } = await ready(t);
  door.conversations.proposal(proposal(1));
  door.conversations.proposal(proposal(2, { name: "more mail", task: { ...inbox, name: "more mail" } }));
  const [first, second] = (await client.assistant<{ proposals: Proposal[] }>("proposal.list")).proposals;
  const untried = await accept(client, first!, { canvases: [canvas], look: "standard", flows: [] });
  assert.equal(untried.tried, null);
  await until(() => door.tasks.ran.includes("new mail"));
  door.tasks.failing.set("more mail", { kind: "site check", account: "acc-reddit" });
  assert.equal((await client.assistant<{ ok: boolean }>("proposal.run", { id: 2 })).ok, false);
  door.tasks.failing.delete("more mail");
  assert.equal((await accept(client, second!, { canvases: [canvas], look: "standard", flows: [] })).tried, null);
  await until(() => door.tasks.ran.includes("more mail"));
});

test("a change to a text widget accepted with no try: no canvas named, the widget changed where it stands, its fixed run read once", async (t) => {
  const { door, client, canvas } = await ready(t);
  const greeting = (await canvasCommands(client).get(canvas)).placements.find((p) => p.tile.kind === "text")!;
  const small = [{ count: { $from: "inbox", path: "items" } }, " mails"];
  door.conversations.proposal(proposal(1, { tile: { task: "new mail", kind: "text", view: { type: "col", children: [{ type: "text", role: "display", parts: [{ local: "greeting" }] }, { type: "text", role: "body", parts: small }] } }, widget: greeting.tile.id! } as Partial<Proposal>));
  const [p] = (await client.assistant<{ proposals: Proposal[] }>("proposal.list")).proposals;
  assert.equal(withTile(p!), false, "no canvases to choose");
  assert.equal((await acceptText(client, p!, [])).tried, null);
  assert.deepEqual(door.conversations.decided.at(-1), { id: 1, how: "yes" });
  await until(() => door.tasks.ran.includes("new mail"));
  assert.equal((await canvasCommands(client).get(canvas)).placements.find((x) => x.id === greeting.id)!.tile.task, "new mail");
});

test("a full canvas is refused with the engine's code, and nothing is made; a task with AI runs once on the yes, by the engine only", async (t) => {
  const { door, client, canvas } = await ready(t);
  const cv = canvasCommands(client);
  door.conversations.proposal(proposal(2, { task: { ...inbox, kind: "one question", what: { ...inbox.what, prompt: "Which matter?" } } }));
  const made = await accept(client, (await client.assistant<{ proposals: Proposal[] }>("proposal.list")).proposals[0]!, { canvases: [canvas], look: "standard", flows: [] });
  assert.ok(made.placement > 0);
  await until(() => door.tasks.ran.includes("new mail"));
  assert.deepEqual(door.tasks.ran, ["new mail"], "the engine runs a task with AI once on the yes too, the client does not run it again");

  for (let i = 0; i < 39; i++) door.canvases.place(canvas, door.canvases.addTile({ task: null, view: { type: "text", parts: ["x"] } }));
  door.conversations.proposal(proposal(3, { name: "more mail", task: { ...inbox, name: "more mail" } }));
  const p = (await client.assistant<{ proposals: Proposal[] }>("proposal.list")).proposals.find((x) => x.id === 3)!;
  const tiles = (await cv.tiles()).length;
  await assert.rejects(accept(client, p, { canvases: [canvas], look: "standard", flows: [] }), (e: any) => e.coded?.code === "canvas full" && e.coded.max === 40);
  assert.equal((await cv.tiles()).length, tiles, "no tile was made");
  assert.equal(door.tasks.tasks.has("more mail"), false, "no task was made");
  assert.ok((await client.assistant<{ proposals: Proposal[] }>("proposal.list")).proposals.some((x) => x.id === 3), "the proposal still waits");
});

test("what a proposal will do, in plain words in both languages: its steps, an action's approval, how often, with or without AI", async (t) => {
  const { names } = await ready(t);
  const en = planOf(inbox, names, "en");
  assert.deepEqual(en.steps.map((s) => s.text), ["List inbox, on anna@gmail.com"]);
  assert.equal(en.refresh, "Refreshes every 15 minutes, without AI.");
  assert.equal(en.sources, "Gmail");
  const nl = planOf({ ...inbox, kind: "one question", when: "by hand", what: { ...inbox.what, prompt: "?" } }, names, "nl");
  assert.deepEqual(nl.steps.map((s) => s.text), ["List inbox, op anna@gmail.com"]);
  assert.equal(nl.then, "Daarna antwoordt je AI met wat er gelezen is.");
  assert.equal(nl.refresh, "Ververst alleen als je erom vraagt, elke keer met je AI.");
  const weather = { ...inbox, what: { steps: [{ id: "now", account: "acc-w", operation: "forecast.now", input: {} }] }, accounts: ["acc-w"] };
  const withWeather = { ...names, accounts: [...names.accounts, { id: "acc-w", source: "weather", name: "Weather", settings: {}, addedAt: "" }] };
  assert.match(planOf(weather, withWeather, "en").steps[0]!.text, /, on Weather/);
});

test("the things to ask for follow the sources there are", async (t) => {
  const { names } = await ready(t);
  assert.deepEqual(chipsFor(names, "en"), ["New mail in my inbox", "The top posts of a subreddit", "The latest on my X timeline"]);
  assert.deepEqual(chipsFor({ ...names, accounts: [] }, "nl"), ["Het weer waar ik woon", "Het nieuws van een site die ik lees"], "without accounts only the open sources");
});

test("the things to ask for put what the canvas shown is for first", async (t) => {
  const { names } = await ready(t);
  assert.deepEqual(chipsFor(names, "en", "personal"), ["The weather where I live", "The news from a site I read", "New mail in my inbox"]);
  assert.deepEqual(chipsFor(names, "en", "business")[0], "New mail in my inbox", "exchange rates first once that source is there");
  assert.deepEqual(chipsFor(names, "en", "both"), chipsFor(names, "en"), "both, or none asked: as written");
});

test("an undo right after a yes waits for the run the engine started on it, then takes the widget back", async () => {
  let refusals = 2;
  const asked: string[] = [];
  const client = {
    assistant: async (command: string) => {
      asked.push(command);
      if (refusals-- > 0) throw new FrontDoorError("running", 409, "refused", { code: "task running", task: "new mail" } as never);
      return { id: 7, canvases: [], taskOff: null, taskRemoved: "new mail" };
    },
  } as unknown as Client;
  assert.deepEqual(await takeBack(client, { tile: 7, task: "new mail" }, 1), { id: 7, canvases: [], taskOff: null, taskRemoved: "new mail" });
  assert.deepEqual(asked, ["tile.remove", "tile.remove", "tile.remove"]);
  const other = { assistant: async () => { throw new FrontDoorError("gone", 404, "not found"); } } as unknown as Client;
  await assert.rejects(takeBack(other, { tile: 7, task: "new mail" }, 1), /gone/, "any other refusal at once");
});
