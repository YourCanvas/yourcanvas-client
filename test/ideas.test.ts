import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { canvasCommands } from "../src/lib/canvases.ts";
import { Client } from "../src/lib/client.ts";
import { pair, parsePairingLink } from "../src/lib/pairing.ts";
import { createHash } from "node:crypto";
import { programSender, signedSender } from "../src/lib/sender.ts";
import { setPersonZone } from "../src/lib/zone.ts";
import type { Account, Operation, Package } from "@yourcanvas/protocol/contracts/connection-engine";
import type { WidgetDerived } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { GalleryAnswer } from "../src/lib/types.ts";
import { IDEA_READS, STAND_IN_ICONS } from "../src/page/demo/reads.ts";
import { SCHOOL_HOLIDAYS, WIDGET_FILES } from "../src/page/demo/widgets.ts";
import { FORMAT } from "@yourcanvas/protocol/widget/format";
import { viewWords } from "./support/views.ts";
import { addWidget, knownNow, lookUpPlace, type Plan, type Progress, Stopped, stepsOf } from "../src/page/ideas/add.ts";
import { aboutOf, checkedOf, exampleOf, filesOf, type GalleryChecks, inOrder, isBy, isShown, makerOf, needsSignIn, SAMPLE_AT, sampleClock, type WidgetFile, wordsOf } from "../src/page/ideas/widgets.ts";
import { formatValue } from "@yourcanvas/protocol/view";
import { everyWords, oftenWords } from "../src/page/ideas/words.ts";
import { pinnedFetch } from "../src/program/pinned.ts";
import { memoryKeys, testDir } from "./support/dir.ts";
import { withIdeas } from "./support/ideas.ts";
import { Refusal } from "./stand-ins/connection-engine.ts";
import { standInFrontDoor } from "./stand-ins/front-door.ts";

const file = (id: string) => structuredClone(WIDGET_FILES.find((f) => f.id === id)!);
const raw = (id: string) => structuredClone(WIDGET_FILES.find((f) => f.id === id)!) as unknown as Record<string, any>;
const signedIn = (a: Account) => a.session?.state === "signed-in";

async function ready(t: TestContext, o?: Parameters<typeof withIdeas>[1]) {
  const door = await standInFrontDoor(testDir(t));
  t.after(() => door.close());
  const canvas = withIdeas(door, o);
  const link = parsePairingLink(door.pairingLink());
  const fetch = pinnedFetch({ address: link.address, certificate: link.certificate });
  const keys = memoryKeys();
  const device = await pair({ base: link.address, keys, key: await keys.create(), name: "Anna's laptop", code: link.code, fetch });
  const client = new Client(signedSender({ base: link.address, key: (await keys.load())!.key, device: device.id, fetch }));
  const known = () => knownNow(client, "en", signedIn);
  const check = async (id: string) => client.assistant<WidgetDerived>("widget.check", { widget: file(id) });
  const plan = async (id: string, answers: Plan["answers"] = {}, more: Partial<Plan> = {}): Promise<Plan> =>
    ({ file: file(id), derived: await check(id), answers, lang: "en", chosen: {}, canvas: { id: canvas, name: "Morning" }, timeZone: "Europe/Amsterdam", ...more });
  return { door, client, fetch, known, check, plan, canvas: { id: canvas, name: "Morning" } };
}

const noSignIn = () => Promise.reject(new Error("no sign-in was expected"));

test("a source's icon: its address only for an id the list names with a sha256, loaded unsigned from the front door or the program", async (t) => {
  const { door, client, fetch } = await ready(t);
  for (const [id, icon] of Object.entries(STAND_IN_ICONS)) assert.equal(createHash("sha256").update(Buffer.from(icon.png, "base64")).digest("hex"), icon.sha256, id);
  const { index } = await client.galleryIndex();
  const gmail = client.galleryIcon(index, "gmail")!;
  assert.equal(gmail, `${door.address}/supervisor/gallery/icon/gmail?v=${STAND_IN_ICONS.gmail!.sha256}`);
  assert.equal(new Client(programSender("s")).galleryIcon(index, "gmail"), `/supervisor/gallery/icon/gmail?v=${STAND_IN_ICONS.gmail!.sha256}`, "through the program: its own origin");
  const odd = { sources: [{ id: "a/../b", icon: "a".repeat(64) }, { id: "short", icon: "abc" }, { id: "upper", icon: "A".repeat(64) }, { id: "none" }, null, "x"] };
  assert.equal(client.galleryIcon(odd, "a/../b"), `${door.address}/supervisor/gallery/icon/a%2F..%2Fb?v=${"a".repeat(64)}`);
  for (const id of ["short", "upper", "none", "x", "webmail"]) assert.equal(client.galleryIcon(odd, id), undefined, id);
  for (const list of [null, undefined, {}, { sources: "x" }]) assert.equal(client.galleryIcon(list, "gmail"), undefined);

  const got = await fetch(gmail, { method: "GET" });
  assert.equal(got.status, 200);
  assert.equal(got.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await got.arrayBuffer()), Buffer.from(STAND_IN_ICONS.gmail!.png, "base64"));
  assert.equal((await fetch(`${door.address}/supervisor/gallery/icon/gmail?v=${STAND_IN_ICONS.reddit!.sha256}`, { method: "GET" })).status, 404);
  assert.equal((await fetch(`${door.address}/supervisor/gallery/icon/webmail?v=${STAND_IN_ICONS.gmail!.sha256}`, { method: "GET" })).status, 404);
  assert.equal((await fetch(`${door.address}/supervisor/gallery/icon/gmail`, { method: "GET" })).status, 400);
});

test("the list as the supervisor keeps it, each widget as the home checked it (gallery.checks): what it derives, and what is not shown", async (t) => {
  const { door, client } = await ready(t, { added: ["gmail", "reddit", "x", "feeds"] });
  const answer = await client.galleryIndex();
  assert.equal(answer.problem, null);
  const { files, newer: none, total } = filesOf(answer.index);
  assert.deepEqual(files.map((f) => f.id), ["weather", "inbox", "news", "subreddit", "timeline"]);
  assert.deepEqual([total, none], [5, 0]);
  const homeChecks = async () => client.assistant<GalleryChecks>("gallery.checks", {});
  const got = await homeChecks();
  assert.deepEqual([got.serial, got.checking], [(answer.index as { serial?: number }).serial ?? null, false]);

  const checked = checkedOf(answer.index, got.checks);
  assert.ok(checked.every(isShown));
  const weather = checked.find((c) => c.file.id === "weather") as { derived: WidgetDerived };
  assert.deepEqual(weather.derived.sources, [
    { id: "weather", added: false, signIn: false, checked: "when added" },
    { id: "places", added: false, signIn: false, checked: "when added" },
  ], "places comes too when it asks for a place; neither is added yet");
  const sub = checked.find((c) => c.file.id === "subreddit") as { derived: WidgetDerived };
  assert.deepEqual(sub.derived.fixedInputs, [{ source: "reddit", operation: "feed.list", field: "sort", value: "hot" }, { source: "reddit", operation: "feed.list", field: "limit", value: 10 }]);
  assert.deepEqual(sub.derived.often, { freq: "hourly", interval: 1 });
  assert.equal(oftenWords({ freq: "minutely", interval: 15 }, "nl"), "elk kwartier");

  const action: WidgetFile = { ...file("inbox"), id: "reply", steps: [{ id: "inbox", source: "gmail", operation: "send-reply" }] };
  const unknown: WidgetFile = { ...file("inbox"), id: "mine", steps: [{ id: "inbox", source: "webmail", operation: "inbox" }] };
  door.engine.catalogue.sources = door.engine.catalogue.sources.filter((c) => c.pkg.id !== "webmail");
  const newer = { ...file("news"), id: "newer", format: FORMAT + 1 };
  const one = (f: { id: string }) => ({ id: f.id, files: [f] });
  door.gallery.answer = { ...door.gallery.answer, index: { format: 2, widgets: [...[...files, action, unknown].map(one), one(newer), "not a file", { id: "bare" }, { id: "other", files: [file("news")] }, one(files[0]!)], sources: [] } };
  const index = (await client.galleryIndex()).index;
  const again = filesOf(index);
  assert.deepEqual([again.files.length, again.newer, again.total], [7, 1, 12], "only entries of an id with files, each id once, each file of its entry's id; the newer counted");
  const all = checkedOf(index, (await homeChecks()).checks);
  assert.deepEqual(all.filter(isShown).map((c) => c.file.id), ["weather", "inbox", "news", "subreddit", "timeline"]);
  assert.match((all[5] as { refused: string }).refused, /which is an action: a widget only reads/);
  assert.equal((all[6] as { derived: WidgetDerived }).derived.sources[0]!.signIn, null, "the engine lists its reads, the signed catalogue does not hold it");
});

test("each widget by the file the home checked: an older one where this Your Canvas reads a newer format, newer where the home read one this Your Canvas does not; no check yet, or the engines not ready, waits; a clock off says so", () => {
  const at = (format: number, line: string) => ({ ...file("news"), format, line });
  const index = { format: 2, serial: 3, widgets: [
    { id: "news", files: [at(FORMAT, "now"), at(FORMAT - 1, "older")] },
    { id: "weather", files: [{ ...raw("weather"), format: FORMAT + 1 }, raw("weather")] },
    { id: "inbox", files: [raw("inbox")] },
    { id: "subreddit", files: [raw("subreddit")] },
    { id: "timeline", files: [raw("timeline")] },
  ] };
  const derived = { id: "x", version: 1, sources: [], reads: [], fixedInputs: [], often: { freq: "hourly", interval: 1 }, ai: false } as WidgetDerived;
  const checked = checkedOf(index, {
    news: { file: 1, derived },
    weather: { file: 0, derived },
    inbox: { file: 0, waiting: true, clock: false },
    subreddit: { file: 0, waiting: true, clock: true },
  });
  assert.deepEqual(checked.map((c) => [c.file.id, Object.keys(c).filter((k) => k !== "file")]), [
    ["news", ["derived"]], ["weather", ["newer"]], ["inbox", ["waiting"]], ["subreddit", ["waiting", "clock"]], ["timeline", ["waiting"]],
  ]);
  assert.equal((checked[0]!.file as WidgetFile & { line: string }).line, "older", "the home's file, not this Your Canvas's own choice");
  assert.equal(checked.filter(isShown).length, 1);
});

test("of each widget of the list, the first file of a format this Your Canvas reads; one with only newer files needs a newer Your Canvas", () => {
  const at = (format: number, line: string) => ({ ...file("news"), format, line });
  const list = { format: 2, widgets: [{ id: "news", files: [at(FORMAT + 1, "newest"), at(FORMAT - 1, "older")] }, { id: "later", files: [{ ...at(FORMAT + 1, "only"), id: "later" }] }] };
  const { files, newer, total } = filesOf(list);
  assert.deepEqual(files.map((f) => [f.id, f.line]), [["news", "older"]]);
  assert.deepEqual([newer, total], [1, 2]);
  assert.equal(filesOf({ widgets: [{ id: "news", files: [at(FORMAT, "now"), at(FORMAT - 1, "older")] }] }).files[0]!.line, "now");
});

test("a file's own words in a language: the exact tag, a shorter one, then English; its example drawn from its sample", () => {
  const weather = file("weather");
  assert.deepEqual([wordsOf(weather, "nl").name, wordsOf(weather, "nl").lang], ["Het weer", "nl"]);
  assert.equal(wordsOf(weather, "nl-BE").line, "De temperatuur waar je bent, elk uur vers.", "nl-BE falls back to nl");
  assert.deepEqual([wordsOf(weather, "de").name, wordsOf(weather, "de").lang], ["Weather", "en"]);
  assert.equal(wordsOf(weather, "nl").setting("place"), "Plaats");
  assert.equal(wordsOf({ ...weather, name: "x".repeat(500) }, "en").name.length, 60, "capped as the schema caps a name");
  const example = exampleOf(weather, "en", {}, (id) => id);
  assert.deepEqual([viewWords(example.view), example.label, example.sub], [["11°C"], "Weather", "Utrecht"]);
  const given = exampleOf(weather, "nl", {}, (id) => id, { place: { name: "Zwolle", region: null, country: null, latitude: 1, longitude: 2 } });
  assert.deepEqual([given.label, given.sub, "foot" in given], ["Weer", "Zwolle", false]);
  const inbox = exampleOf(file("inbox"), "nl", {}, (id) => id);
  assert.deepEqual(viewWords(inbox.view), ["3", "ongelezen", "in je inbox"]);
  const off = structuredClone(file("inbox"));
  (off.tile.view as any).children[2].slot = "Where";
  off.tile.hidden = ["Where"];
  assert.deepEqual(viewWords(exampleOf(off, "nl", {}, (id) => id).view), ["3", "ongelezen"]);
  const timeline = exampleOf(file("timeline"), "en", {}, (id) => id).view;
  assert.equal(timeline.type === "repeat" && timeline.items.length, 2);
});

test("an example is drawn at the time its sample is written at, never now: a list step's \"after now\" keeps the sample's coming hours", () => {
  const rain = {
    format: FORMAT, id: "rain", version: 1, group: "day", wall: "sea-of-cloud", name: "Rain", line: "Rain.", taskName: "Rain", when: { rrule: "FREQ=HOURLY" },
    steps: [{ id: "f", source: "weather", operation: "forecast.hours" }, { id: "next", list: { from: [{ $from: "f", items: "hours" }], where: [{ field: "at", after: "now" }], limit: 3 } }],
    tile: { view: { type: "repeat", items: { $from: "next", path: "items" }, item: { type: "text", role: "title", value: { $item: "at", as: "time" } } } },
    sample: { f: { hours: ["2026-12-05T07:00:00Z", "2026-12-05T09:00:00Z", "2026-12-05T10:00:00Z", "2026-12-05T11:00:00Z"].map((at) => ({ at })) } },
  } as unknown as WidgetFile;
  assert.equal(new Date(SAMPLE_AT).toISOString(), "2026-12-05T08:00:00.000Z", "the morning the gallery's samples are written at");
  const view = exampleOf(rain, "en", {}, (id) => id).view;
  assert.deepEqual(view.type === "repeat" && view.items.map((i) => JSON.stringify(i.block).match(/2026-12-05T\d\d/)?.[0]), ["2026-12-05T09", "2026-12-05T10", "2026-12-05T11"]);
});

test("an example's days are drawn in the person's own zone: a holiday that starts at local midnight is that day, never the one before", (t) => {
  const was = process.env.TZ;
  process.env.TZ = "Europe/Amsterdam";
  t.after(() => void (was === undefined ? delete process.env.TZ : (process.env.TZ = was)));
  assert.deepEqual(sampleClock(), { now: SAMPLE_AT, timeZone: "Europe/Amsterdam" });
  const view = exampleOf(SCHOOL_HOLIDAYS, "en", {}, (id) => id, { region: "zuid" }).view;
  const start = JSON.stringify(view).match(/\{"as":"time","value":"2027-07-24T00:00:00\+02:00"\}/)?.[0];
  assert.ok(start, "South's summer holiday starts on 24 July at local midnight");
  assert.equal(formatValue(JSON.parse(start), { lang: "en", ...sampleClock() }), "Jul 24");
  assert.equal(formatValue(JSON.parse(start), { lang: "en", now: SAMPLE_AT, timeZone: "UTC" }), "Jul 23", "in UTC it was the day before");
});

test("a field with cases: its example shows the first case that holds, in the language's words, and empty words show nothing", () => {
  const withCases = file("timeline");
  const end = { cases: { on: { $item: "text" }, when: [{ is: { contains: "a" }, value: "with an a" }, { is: { matches: "^\\d" }, value: "" }], otherwise: "other" } };
  (withCases.tile.view as any).item.children.push({ type: "text", role: "meta", value: end, key: "end" });
  withCases.sample = { timeline: { items: [{ text: "a post", name: "x" }, { text: "1 post", name: "y" }, { text: "post", name: "z" }] } };
  withCases.i18n = { nl: { tile: { texts: { "view.item.children.1.value.cases.when.0.value": "met een a" } } } };
  const ends = (lang: string) => viewWords(exampleOf(withCases, lang, {}, (id) => id).view).filter((w) => !/post|^[xyz]$/.test(w));
  assert.deepEqual(ends("en"), ["with an a", "", "other"]);
  assert.deepEqual(ends("nl"), ["met een a", "", "other"]);
});

test("the list's makers and dates: a maker's login, the team's for every other widget, nothing said by a list without them; most liked or newest first", () => {
  const about = aboutOf({ widgets: [], makers: { news: "jan-maker", inbox: "not a login" }, added: { news: "2026-11-05T10:00:00.000Z", weather: "2026-11-01T10:00:00Z", inbox: "no date", x: 5 } });
  assert.deepEqual(makerOf(about, "news"), { team: false, login: "jan-maker" });
  assert.deepEqual(makerOf(about, "weather"), { team: true }, "a widget the list does not name is the team's");
  assert.equal(makerOf(about, "inbox"), undefined, "not a login: no maker shown, and not taken for the team's");
  for (const old of [{ widgets: [] }, null, { makers: ["news"] }]) assert.equal(makerOf(aboutOf(old), "weather"), undefined, "a list from before makers: nothing said");
  assert.deepEqual(about.added, { news: Date.parse("2026-11-05T10:00:00Z"), weather: Date.parse("2026-11-01T10:00:00Z") });
  const items = ["weather", "inbox", "news", "subreddit"].map((id) => ({ file: file(id) }));
  const likes: Record<string, number> = { inbox: 4, subreddit: 4, news: 9 };
  const ids = (list: { file: WidgetFile }[]) => list.map((i) => i.file.id);
  assert.deepEqual(ids(inOrder(items, "likes", (id) => likes[id] ?? 0, about)), ["news", "inbox", "subreddit", "weather"], "ties in the list's order");
  assert.deepEqual(ids(inOrder(items, "new", () => 0, about)), ["news", "weather", "inbox", "subreddit"], "the undated last, in the list's order");
  assert.deepEqual(ids(items), ["weather", "inbox", "news", "subreddit"], "the list itself is left as it was");
});

test("By Your Canvas and By makers: the team's widgets, the makers'; both or neither is every widget whose maker is known; an unknown maker is of neither", () => {
  const team = { team: true } as const, maker = { team: false, login: "jan-maker" } as const;
  const of = (...k: ("team" | "makers")[]) => new Set(k);
  assert.deepEqual([team, maker, undefined].map((m) => isBy(m, of())), [true, true, true], "none chosen: every widget");
  assert.deepEqual([team, maker, undefined].map((m) => isBy(m, of("team"))), [true, false, false]);
  assert.deepEqual([team, maker, undefined].map((m) => isBy(m, of("makers"))), [false, true, false]);
  assert.deepEqual([team, maker, undefined].map((m) => isBy(m, of("team", "makers"))), [true, true, false]);
});

test("a widget needs a sign-in when a source its steps read is one you sign in to; not for a lookup's", () => {
  const source = (id: string, signIn: boolean) => ({ id, signIn }) as WidgetDerived["sources"][number];
  const weather = { file: file("weather"), derived: { sources: [source("weather", false), source("places", false)] } as WidgetDerived };
  const inbox = { file: file("inbox"), derived: { sources: [source("gmail", true)] } as WidgetDerived };
  assert.equal(needsSignIn(weather), false);
  assert.equal(needsSignIn(inbox), true);
  assert.equal(needsSignIn({ ...weather, derived: { sources: [source("weather", false), source("places", true)] } as WidgetDerived }), false, "a source no step reads");
});

test("the weather with neither of its sources added: the lookup brings places, adding brings the weather, then its connection, a test, the widget and a refresh", async (t) => {
  const { door, client, known, plan, canvas } = await ready(t, { added: ["gmail"] });
  const found = await lookUpPlace(client, " Utrecht ", "nl");
  assert.equal(found.added, "Plaatsen", "it said it added places, by its name in the person's language");
  assert.deepEqual(found.places.map((p) => p.country), ["Netherlands", "South Africa"]);
  assert.deepEqual(door.engine.tryouts.at(-1)!.input, { name: "Utrecht" }, "trimmed; Dutch is no language the lookup offers");
  assert.equal((door.engine.tryouts.at(-1) as { lookup?: unknown }).lookup, true);
  const places = door.engine.accounts.find((a) => a.source === "places")!.id;
  assert.equal((door.engine.operations.find((o) => o.id === "place.lookup")!.test as Record<string, unknown> | undefined)?.[places], undefined);
  assert.equal((await lookUpPlace(client, "Nowhere", "en")).added, undefined, "added once");
  assert.equal(door.engine.accounts.filter((a) => a.source === "places").length, 1);

  const p = await plan("weather", {}, { settings: { place: found.places[0]! } });
  await setPersonZone(client, p.timeZone);
  assert.deepEqual(stepsOf(p, await known()).map((s) => s.key), ["source", "connect", "test", "make", "run"]);
  const seen: Progress[][] = [];
  const made = await addWidget(client, await known(), p, (x) => seen.push(x), noSignIn);
  assert.deepEqual(seen.at(-1)!.map((x) => [x.key, x.source ?? null, x.state]), [["source", "weather", "done"], ["connect", "weather", "done"], ["test", "weather", "done"], ["make", null, "done"], ["run", null, "done"]]);
  assert.ok(door.engine.packages.some((x) => x.id === "weather"));
  const weather = door.engine.accounts.find((a) => a.source === "weather")!;
  assert.deepEqual(door.engine.tryouts.at(-1), { account: weather.id, operation: "forecast.now", input: { lat: 52.0907, lon: 5.1214 }, timeZone: "Europe/Amsterdam" }, "its days counted in the person's zone");
  assert.equal(made.task, "Weather", "a setting never goes into the task's name");
  assert.deepEqual(door.tasks.tasks.get(made.task), { name: "Weather", kind: "fixed run", accounts: [weather.id], when: { rrule: "FREQ=HOURLY", timeZone: "Europe/Amsterdam" },
    what: { steps: [{ id: "now", account: weather.id, operation: "forecast.now", input: { lat: { $setting: "place", field: "latitude" }, lon: { $setting: "place", field: "longitude" } } }] },
    settings: { place: { kind: "place", label: "Place", value: found.places[0] } } });
  assert.deepEqual(door.tasks.ran, ["Weather"], "refreshed once, so it shows its result at once");
  assert.deepEqual(door.assistantCalls.filter((c) => c.name === "task.run").map((c) => c.input), [{ name: "Weather", quiet: true }], "quiet: this flow shows a failed first run itself");
  const drawn = (await canvasCommands(client).get(canvas.id)).placements.find((x) => x.id === made.placement)!;
  assert.deepEqual(drawn.places.wide, { x: 8, y: 0, w: 4, h: 4 }, "the engine's first free spot, square");
  assert.deepEqual([drawn.tile.label, drawn.tile.sub], ["Weather", "Utrecht"], "its header with the place filled in");
  assert.match(viewWords(drawn.tile.view).join(" "), /°C/);

  const second = await plan("weather", {}, { settings: { place: found.places[0]! }, lang: "nl" });
  assert.deepEqual(stepsOf(second, await known()).map((s) => s.key), ["make", "run"]);
  assert.equal((await addWidget(client, await known(), second, () => {}, noSignIn)).task, "Weer");
});

test("the widget's answer lost: trying again sends the same attempt and the engine gives back the widget it made; once made, Add again is a new attempt", async (t) => {
  const { door, client, known, plan } = await ready(t, { added: ["weather", "places"] });
  const p = await plan("weather", {}, { settings: { place: { name: "Utrecht", region: null, country: null, latitude: 52.09, longitude: 5.12 } } });
  const sent: string[] = [];
  const real = client.assistant.bind(client);
  let lose = true;
  client.assistant = async (command: string, input?: any) => {
    if (command === "widget.make") sent.push(input.attempt);
    const answer = await real(command, input);
    if (command === "widget.make" && lose) {
      lose = false;
      throw new Error("the connection was lost");
    }
    return answer;
  };
  const lost = await addWidget(client, await known(), p, () => {}, noSignIn).catch((e) => e);
  assert.ok(lost instanceof Stopped);
  assert.equal(lost.made, undefined, "the client does not know it was made");
  const again = await addWidget(client, await known(), p, () => {}, noSignIn);
  assert.equal(again.task, "Weather");
  assert.deepEqual([...door.tasks.tasks.keys()], ["Weather"], "no second task");
  assert.equal((await addWidget(client, await known(), p, () => {}, noSignIn)).task, "Weather 2", "a new press after it was made adds one more");
  assert.equal(sent.length, 3);
  assert.match(sent[0]!, /^[a-f0-9]{32}$/);
  assert.equal(sent[1], sent[0]);
  assert.notEqual(sent[2], sent[0]);
});

test("a secret address (a calendar's): the same one again reuses the connection the engine names, though it is listed without its value", async (t) => {
  const { door, client, known, plan } = await ready(t);
  door.engine.secret.add("feeds");
  const feed = "https://outlook.live.com/owa/calendar/a1b2/c3d4/calendar.ics";
  await addWidget(client, await known(), await plan("news", { feed }), () => {}, noSignIn);
  const again = await addWidget(client, await known(), await plan("news", { feed }), () => {}, noSignIn);
  const connections = door.engine.accounts.filter((a) => a.source === "feeds");
  assert.equal(connections.length, 1);
  assert.equal(door.engine.tryouts.at(-1)!.account, connections[0]!.id);
  assert.ok(again.task);
});

test("news from a feed: the address is a connection of its own, named after its site; the same address again is not", async (t) => {
  const { door, client, known, plan } = await ready(t);
  const feed = "https://www.nos.nl/feeds/nieuws.xml";
  const made = await addWidget(client, await known(), await plan("news", { feed }), () => {}, noSignIn);
  const connection = door.engine.accounts.find((a) => a.source === "feeds")!;
  assert.deepEqual([connection.name, connection.settings], ["nos.nl", { feed }]);
  assert.equal(made.task, "News from nos.nl");
  assert.deepEqual(door.engine.tryouts.at(-1), { account: connection.id, operation: "items.list", input: { limit: 10 }, timeZone: "Europe/Amsterdam" });
  await addWidget(client, await known(), await plan("news", { feed }), () => {}, noSignIn);
  assert.equal(door.engine.accounts.filter((a) => a.source === "feeds").length, 1);
});

test("a source you sign in to: the account chosen; none signed in asks the page, which adds one and signs it in", async (t) => {
  const { door, client, known, plan } = await ready(t, { added: ["reddit", "x"] });
  const sub = await addWidget(client, await known(), await plan("subreddit", {}, { settings: { subreddit: "Utrecht" }, chosen: { reddit: "acc-reddit" } }), () => {}, noSignIn);
  assert.equal(sub.task, "A subreddit");
  assert.deepEqual(door.engine.tryouts, []);
  door.engine.operations.find((o) => o.id === "feed.list")!.test = { "acc-reddit": { at: new Date().toISOString(), outcome: "failed", reason: "incomplete" } };
  await addWidget(client, await known(), await plan("subreddit", {}, { settings: { subreddit: "Utrecht" }, chosen: { reddit: "acc-reddit" } }), () => {}, noSignIn);
  assert.deepEqual(door.engine.tryouts.at(-1), { account: "acc-reddit", operation: "feed.list", input: { subreddit: "Utrecht", sort: "hot", limit: 10 }, timeZone: "Europe/Amsterdam" });
  door.engine.operations.find((o) => o.id === "feed.list")!.on = [];
  door.engine.operations.find((o) => o.id === "feed.list")!.test = {};
  const before = door.tasks.tasks.size;
  const off = await addWidget(client, await known(), await plan("subreddit", {}, { settings: { subreddit: "Amsterdam" }, chosen: { reddit: "acc-reddit" } }), () => {}, noSignIn).catch((e) => e);
  assert.ok(off instanceof Stopped);
  assert.equal(off.message, "“List a feed” is switched off for u/annadv. Switch it on under Sources, then add the widget again.");
  assert.equal(door.tasks.tasks.size, before, "no widget was made");
  assert.equal(door.engine.switches.length, 0, "nothing was switched");
  door.engine.operations.find((o) => o.id === "feed.list")!.on = ["acc-reddit"];
  assert.equal((await addWidget(client, await known(), await plan("timeline"), () => {}, noSignIn)).task, "X timeline of @annadv");
  door.engine.accounts.push({ id: "acc-reddit-2", source: "reddit", name: "u/bert", settings: {}, addedAt: "2026-11-20T09:00:00.000Z", session: { state: "signed-out", since: "2026-11-21T09:00:00.000Z" } });
  const other = await plan("subreddit", {}, { settings: { subreddit: "Utrecht" }, chosen: { reddit: "acc-reddit-2" } });
  assert.deepEqual(stepsOf(other, await known()).map((s) => [s.key, s.source ?? null])[0], ["account", "reddit"]);

  const p = await plan("inbox");
  assert.deepEqual(stepsOf(p, await known()).map((s) => s.key), ["source", "account", "test", "make", "run"]);
  const asked: string[] = [];
  const made = await addWidget(client, await known(), p, () => {}, async (source) => {
    asked.push(source);
    await client.engine("POST", "/sign-ins", { source, settings: {} });
    return door.engine.addedBySignIn("anna@gmail.com") as Account;
  });
  assert.deepEqual(asked, ["gmail"]);
  assert.equal(made.task, "Inbox of anna@gmail.com");
  assert.deepEqual(stepsOf(await plan("inbox"), await known()).map((s) => s.key), ["make", "run"], "the account signed in is used, its read is on");
});

test("stopped half-way: what was added stays and is said, the widget is not made; trying again skips what is there", async (t) => {
  const { door, client, known, plan, canvas } = await ready(t, { added: [] });
  const inbox = await plan("inbox");
  let progress: Progress[] = [];
  const signIn = await addWidget(client, await known(), inbox, (p) => (progress = p), () => Promise.reject(new Stopped("you didn't finish signing in to Gmail.", ["your account anna@gmail.com"]))).catch((e) => e);
  assert.ok(signIn instanceof Stopped);
  assert.equal(signIn.message, "you didn't finish signing in to Gmail.");
  assert.deepEqual(signIn.kept, ["Gmail", "your account anna@gmail.com"]);
  assert.equal(signIn.made, undefined);
  assert.deepEqual(progress.map((p) => [p.key, p.state]), [["source", "done"], ["account", "failed"], ["test", "waiting"], ["make", "waiting"], ["run", "waiting"]]);
  assert.ok(door.engine.packages.some((p) => p.id === "gmail"), "nothing is taken back");
  assert.deepEqual(stepsOf(inbox, await known()).map((s) => s.key), ["account", "test", "make", "run"], "trying again skips the source");

  door.engine.packages.push({ id: "weather", name: "Weather", kind: "open", category: "weather", settings: {}, operations: ["forecast.now"] });
  door.engine.operations.push({ ...IDEA_READS.find((o) => o.id === "forecast.now")!, on: [], test: {} } as never);
  door.engine.failing.set("forecast.now", { reason: "unreachable" });
  const place = { name: "Utrecht", region: null, country: null, latitude: 52.09, longitude: 5.12 };
  const weather = await addWidget(client, await known(), await plan("weather", {}, { settings: { place } }), () => {}, noSignIn).catch((e) => e);
  assert.deepEqual([weather.message, weather.kept], ["the service could not be reached.", ["Places", "Weather switched on"]]);
  door.engine.failing.delete("forecast.now");

  door.engine.failing.set("items.list", { reason: "not-data" });
  const feed = "https://example.org/rss";
  const read = await addWidget(client, await known(), await plan("news", { feed }), (p) => (progress = p), noSignIn).catch((e) => e);
  assert.ok(read instanceof Stopped);
  assert.equal(read.message, "there's no readable feed or data at that address.");
  assert.deepEqual(read.kept, ["Feeds", "example.org switched on"]);
  assert.deepEqual(progress.map((p) => [p.key, p.state]), [["source", "done"], ["connect", "done"], ["test", "failed"], ["make", "waiting"], ["run", "waiting"]]);
  assert.equal(door.tasks.tasks.size, 0);
  door.engine.failing.delete("items.list");
  assert.deepEqual(stepsOf(await plan("news", { feed }), await known()).map((s) => s.key), ["test", "make", "run"]);

  const full = door.canvases.canvas({ name: "Full" });
  for (let i = 0; i < 40; i++) door.canvases.place(full, door.canvases.addTile({ task: null, view: { type: "image", photo: "denali", fit: "fill" } }));
  const room = await addWidget(client, await known(), await plan("news", { feed }, { canvas: { id: full, name: "Full" } }), () => {}, noSignIn).catch((e) => e);
  assert.ok(room instanceof Stopped);
  assert.match(room.message, /holds at most 40 widgets/);
  assert.equal(door.tasks.tasks.size, 0, "the engine made none of it");

  door.tasks.failing.set("News from example.org", { kind: "at limit" });
  const p = await plan("news", { feed });
  const run = await addWidget(client, await known(), p, () => {}, noSignIn).catch((e) => e);
  assert.ok(run instanceof Stopped);
  assert.match(run.message, /the first refresh didn't work\. It stopped at its limit of turns or time\./);
  assert.equal(run.made!.task, "News from example.org");
  assert.ok((await canvasCommands(client).get(canvas.id)).placements.some((x) => x.id === run.made!.placement), "the widget is on the canvas");
  door.tasks.failing.clear();
  const retry = { ...p, made: run.made };
  assert.deepEqual(stepsOf(retry, await known()).map((s) => s.key), ["run"]);
  assert.deepEqual(await addWidget(client, await known(), retry, () => {}, noSignIn), run.made);
  assert.equal(door.tasks.tasks.size, 1, "no second widget");
});

test("the list could not be fetched: the supervisor's code, with the list kept from before or none", async (t) => {
  const { door, client } = await ready(t);
  door.gallery.answer = { fetchedAt: "2026-11-26T08:00:00.000Z", problem: { code: "gallery unreachable" }, index: door.gallery.answer.index };
  const kept: GalleryAnswer = await client.galleryIndex();
  assert.deepEqual([kept.problem, filesOf(kept.index).files.length], [{ code: "gallery unreachable" }, 5]);
  door.gallery.answer = { fetchedAt: null, problem: { code: "gallery unreachable" }, index: null };
  assert.deepEqual(filesOf((await client.galleryIndex()).index), { files: [], newer: 0, total: 0 });
});

test("a schedule in words in both languages", () => {
  assert.equal(everyWords("FREQ=HOURLY", "en"), "every hour");
  assert.equal(everyWords("FREQ=HOURLY", "nl"), "elk uur");
  assert.equal(everyWords("FREQ=MINUTELY;INTERVAL=30", "en"), "every 30 minutes");
  assert.equal(everyWords("FREQ=MINUTELY;INTERVAL=30", "nl"), "elk halfuur");
  assert.equal(everyWords("FREQ=MINUTELY;INTERVAL=15", "nl"), "elk kwartier");
  assert.equal(everyWords("FREQ=HOURLY;INTERVAL=2", "nl"), "elke 2 uur");
  assert.equal(everyWords("FREQ=DAILY;BYHOUR=7;BYMINUTE=30", "en"), "every day at 07:30");
  assert.equal(everyWords("FREQ=WEEKLY;BYDAY=MO", "en"), "on its schedule");
});

test("a widget on a gallery MCP entry's typed reads runs on the person's server that is that entry, and stops in words while it is not added", () => {
  const account = { id: "srv-1", source: "mcp:srv-1", name: "Trello", settings: { url: "https://mcp.trello.com/v1" }, addedAt: "2026-12-09T20:00:00.000Z", kind: "mcp", entry: "trello" } as Account;
  const widget = { ...file("weather"), id: "trello-due", steps: [{ id: "cards", source: "trello", operation: "cards.board", input: {} }] } as unknown as WidgetFile;
  const plan = { file: widget, derived: { sources: [{ id: "trello", added: true, signIn: null, checked: "in full" }] }, answers: {}, lang: "en", chosen: {}, canvas: { id: 1, name: "Home" }, timeZone: "Europe/Amsterdam" } as unknown as Plan;
  const on = { source: "trello", id: "cards.board", title: "A board's cards", description: "", effect: "read", digest: "d", input: {}, output: {}, on: [account.id] } as unknown as Operation;
  assert.deepEqual(stepsOf(plan, { packages: [], accounts: [account], operations: [on], signedIn }).map((s) => s.key), ["make", "run"], "no source to bring, no connection to make, its read on");
  assert.deepEqual(stepsOf(plan, { packages: [], accounts: [], operations: [], signedIn }).map((s) => [s.key, s.source ?? null]), [["source", "trello"], ["connect", "trello"], ["test", "trello"], ["make", null], ["run", null]]);
});

test("an any-slot mail widget matches a signed-in IMAP or Gmail account and respects chosenSource when none is connected", () => {
  const imapAccount = { id: "acc-imap", source: "imap", name: "me@fastmail.com", settings: { imapHost: "imap.fastmail.com", imapPort: 993, smtpHost: "smtp.fastmail.com", smtpPort: 465 }, addedAt: "2026-12-10T10:00:00Z", kind: "imap", session: { state: "signed-in", since: "2026-12-10T10:00:00Z", evidence: { kind: "sign-in", at: "2026-12-10T10:00:00Z" } } } as Account;
  const widget = { ...file("weather"), format: 12, id: "inbox", any: { mail: "mail" }, steps: [{ id: "inbox", source: "mail", operation: "inbox.list", input: {} }] } as unknown as WidgetFile;
  const derived = { sources: [{ id: "mail", any: "mail", matching: ["gmail", "imap"], added: true, signIn: true, checked: "in full" }] };
  const imapPkg = { id: "imap", name: "Mail (IMAP)", kind: "imap", category: "mail", settings: {}, operations: ["inbox.list"] } as unknown as Package;
  const on = { source: "imap", id: "inbox.list", title: "List inbox", description: "", effect: "read", digest: "d", input: {}, output: {}, on: [imapAccount.id] } as unknown as Operation;

  const withImap = { file: widget, derived, answers: {}, lang: "en", chosen: {}, canvas: { id: 1, name: "Home" }, timeZone: "UTC" } as unknown as Plan;
  assert.deepEqual(stepsOf(withImap, { packages: [imapPkg], accounts: [imapAccount], operations: [on], signedIn }).map((s) => s.key), ["make", "run"]);

  const nonePickedImap = { file: widget, derived, answers: {}, lang: "en", chosen: {}, chosenSource: { mail: "imap" }, canvas: { id: 1, name: "Home" }, timeZone: "UTC" } as unknown as Plan;
  assert.deepEqual(
    stepsOf(nonePickedImap, { packages: [], accounts: [], operations: [], signedIn }).map((s) => [s.key, s.source ?? null]),
    [["source", "imap"], ["account", "imap"], ["test", "imap"], ["make", null], ["run", null]],
  );

  const gmailEntry = { id: "srv-g", source: "mcp:srv-g", name: "Gmail MCP", settings: { url: "https://gmail.example/mcp" }, addedAt: "2026-12-10T10:00:00Z", kind: "mcp", entry: "gmail" } as Account;
  const chosenImap = { file: widget, derived, answers: {}, lang: "en", chosen: { mail: imapAccount.id }, canvas: { id: 1, name: "Home" }, timeZone: "UTC" } as unknown as Plan;
  assert.deepEqual(
    stepsOf(chosenImap, { packages: [imapPkg], accounts: [gmailEntry, imapAccount], operations: [on], signedIn }).map((s) => [s.key, s.source ?? null]),
    [["make", null], ["run", null]],
  );

  const defaultImapFirst = { file: widget, derived, answers: {}, lang: "en", chosen: {}, canvas: { id: 1, name: "Home" }, timeZone: "UTC" } as unknown as Plan;
  assert.deepEqual(
    stepsOf(defaultImapFirst, { packages: [imapPkg], accounts: [imapAccount, gmailEntry], operations: [on], signedIn }).map((s) => [s.key, s.source ?? null]),
    [["make", null], ["run", null]],
  );
});
