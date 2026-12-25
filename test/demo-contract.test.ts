import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import type { Sender } from "../src/lib/sender.ts";
import { readEvents } from "../src/lib/streams.ts";
import { commandAnswerDrift, commandEventDrift, commandRefusal, compileEvery, DEVICE_COMMANDS, engineAnswerDrift, engineEventDrift } from "./stand-ins/contract.ts";
import inbox from "./fixtures/widgets/inbox.json" with { type: "json" };

const DEMO = new URL("../src/page/demo/", import.meta.url);
const FAMILIES = new Set([...DEVICE_COMMANDS].filter((name) => name.includes(".")).map((name) => name.split(".")[0]!));
const handled = new Set<string>();
for (const file of readdirSync(DEMO).filter((f) => f.endsWith(".ts"))) {
  const text = readFileSync(new URL(file, DEMO), "utf8");
  for (const [name, family] of text.matchAll(/(?<="|')([a-z-]+)\.[a-z-]+(?="|')/g)) if (FAMILIES.has(family!)) handled.add(name);
  for (const [, name] of text.matchAll(/(?:case|(?:name|command) ===) "([a-z-]+\.[a-z-]+|health|queue)"/g)) handled.add(name!);
}

test("every schema of the engines' contracts compiles", () => {
  assert.ok(compileEvery() > 100);
});

test("every command the sample data handles is one of the assistant engine's contract", () => {
  assert.ok(handled.size > 40, "the handlers are found");
  assert.deepEqual([...handled].filter((name) => !DEVICE_COMMANDS.has(name)), []);
});

test("the sample data answers each command, the connection engine's routes and its events as the contracts say", async (t) => {
  Object.assign(globalThis, { location: new URL("https://sample/client/demo.html"), addEventListener: () => {} });
  t.after(() => void Object.assign(globalThis, { location: undefined, addEventListener: undefined }));
  const wait = globalThis.setTimeout;
  globalThis.setTimeout = ((step: () => void, ms = 0, ...rest: unknown[]) => wait(step, ms / 20, ...rest)) as typeof setTimeout;
  t.after(() => void (globalThis.setTimeout = wait));
  const { samplePlace } = await import("../src/page/demo/sample.ts");
  const sender: Sender = (await samplePlace().load())!.client.sender;
  const drift: string[] = [];

  const stop = new AbortController();
  t.after(() => stop.abort());
  const events = { assistant: 0, connection: 0 };
  const follow = async (path: string, check: (type: string, data: unknown) => string | undefined, count: () => void) => {
    const stream = await sender.send("GET", path, undefined, { signal: stop.signal });
    return { ended: (async () => {
      for await (const event of readEvents(stream.body!, stop.signal)) {
        if (!event) continue;
        count();
        const wrong = check(event.type, event.data);
        if (wrong) drift.push(wrong);
      }
    })().catch((e) => void drift.push(`${path} could not be read: ${e}`)) };
  };
  const readers = [
    await follow("/assistant/events", (_, data) => commandEventDrift(data as { type: string; data: unknown }), () => events.assistant++),
    await follow("/events", (type, data) => engineEventDrift(type, data), () => events.connection++),
  ];

  const asked = new Set<string>();
  const command = async (name: string, input: Record<string, unknown> = {}, status = 200): Promise<any> => {
    assert.equal(commandRefusal(name, input)?.[1], undefined, `the test's input of ${name} is one its contract takes`);
    asked.add(name);
    const answer = await sender.send("POST", `/assistant/${name}`, JSON.stringify(input));
    const body = await answer.json();
    const wrong = commandAnswerDrift(name, answer.status, body);
    if (wrong) drift.push(wrong);
    assert.equal(answer.status, status, `${name}: ${JSON.stringify(body).slice(0, 200)}`);
    return body;
  };
  const route = async (method: string, path: string, input?: unknown, status = 200): Promise<any> => {
    const answer = await sender.send(method, path, input === undefined ? undefined : JSON.stringify(input));
    const body = await answer.json();
    const wrong = engineAnswerDrift(method, path, answer.status, body);
    if (wrong) drift.push(wrong);
    assert.equal(answer.status, status, `${method} ${path}: ${JSON.stringify(body).slice(0, 200)}`);
    return body;
  };

  for (const path of ["/accounts", "/packages", "/catalogue", "/operations", "/actions", "/log?limit=50", "/settings"]) await route("GET", path);
  const actions = await route("GET", "/actions");
  await route("GET", `/actions/${actions[0].id}`);
  await route("PUT", "/settings", { approvalExpiryMs: 15 * 60_000 });
  const reads = (await route("GET", "/operations")).filter((o: { effect: string; source: string }) => o.effect === "read" && o.source === "gmail");
  await route("POST", "/tryouts", { account: "acc-gmail", operation: reads[0].id, input: {} });
  await route("PUT", `/accounts/acc-gmail/operations/${reads[0].id}`, { on: true });
  await route("POST", "/packages", { source: "parliament" }, 201);
  await route("POST", "/accounts", { source: "parliament" }, 201);
  await route("DELETE", "/packages/parliament");
  const servers = await route("GET", "/mcp-servers");
  await route("GET", `/mcp-servers/${servers[0].account}`);
  await route("POST", "/mcp-servers/probe", { url: "https://mcp.sentry.dev/mcp" });
  await route("POST", "/mcp-servers/probe", { url: "https://nothing.example/mcp" });
  const server = await route("POST", "/mcp-servers", { url: "https://mcp.sentry.dev/mcp", name: "Sentry" }, 201);
  await route("PUT", `/mcp-servers/${servers[0].account}/tools/list_issues`, { mode: "free" });
  await route("PUT", `/mcp-servers/${servers[0].account}/tools/list_issues`, { on: true, digest: "0".repeat(64) }, 409);
  await route("POST", `/mcp-servers/${server.account}/refresh`);
  await route("DELETE", `/accounts/${server.account}`);

  for (const name of ["health", "task.list", "default.get", "proposal.list", "source-proposal.list", "queue", "sign-in.status", "sign-in.list",
    "conversation.list", "canvas.list", "library.list", "tile.list", "name.get", "run.list"]) await command(name);
  const tasks: { name: string }[] = (await command("task.list")).tasks;
  const task = tasks[0]!.name;
  const { task: full } = await command("task.get", { name: task });
  await command("task.flows", { task: full });
  await command("result.get", { task });
  await command("notes.get", { task });
  await command("run.list", { task, limit: 5 });
  const runs: { id: number }[] = (await command("run.list", { task })).runs;
  if (runs[0]) await command("run.get", { id: runs[0].id });
  await command("models.list", { harness: "claude code" });
  await command("default.set", { harness: "claude code" });
  await command("harness.choose", { harness: "codex", model: "gpt-6.2-codex", effort: "medium" });
  await command("task.pin", { name: task, pin: null });
  await command("task.off", { name: task });
  await command("task.on", { name: task });
  await command("task.add", { task: { ...full, name: "a task of the test" } });
  await command("task.edit", { task: { ...full, name: "a task of the test", on: false } });
  await command("task.run", { name: task });
  await command("run.cancel", { id: 1 }, 404);

  const proposals: { id: number; state?: string }[] = (await command("proposal.list")).proposals.filter((p: { options: unknown; suggestion: unknown }) => p.options === null && p.suggestion === null);
  for (const p of proposals.slice(0, 2)) await command("proposal.run", { id: p.id });
  const canvases: { id: number }[] = (await command("canvas.list")).canvases;
  if (proposals[0]) await command("proposal.yes", { id: proposals[0].id, canvases: [canvases[0]!.id] });
  if (proposals[1]) await command("proposal.no", { id: proposals[1].id });
  const plain = (await command("proposal.list")).proposals.find((p: { tile: unknown; options: unknown; change: string }) => p.tile === null && p.options === null && p.change === "new");
  await command("proposal.yes", { id: plain.id });
  await command("task.get", { name: plain.name });
  await command("conversation.get", { id: 12 });
  await command("conversation.get", { id: 13 });
  const now: { id: number; options: unknown[] | null; suggestion: unknown }[] = (await command("proposal.list")).proposals;
  const offered = now.find((p) => p.options !== null)!;
  assert.equal((await command("proposal.run", { id: offered.id })).options.length, 3);
  await command("proposal.yes", { id: offered.id, canvases: [canvases[0]!.id], option: 1 });
  const ideas = now.filter((p) => p.suggestion !== null);
  assert.equal(ideas.length, 3);
  await command("proposal.run", { id: ideas[0]!.id });
  await command("proposal.yes", { id: ideas[0]!.id });
  await command("proposal.no", { id: ideas[1]!.id });
  const sourceProposals: { id: number; state: string; source: string }[] = (await command("source-proposal.list")).proposals;
  const waiting = sourceProposals.filter((p) => p.state === "waiting");
  await route("POST", "/packages", { source: waiting[0]!.source }, 201);
  await command("source-proposal.added", { id: waiting[0]!.id });
  await command("source-proposal.no", { id: waiting[0]!.id }, 409);
  await command("source-proposal.file", { id: waiting[0]!.id }, 409);

  const { conversation: { id: conversation } } = await command("conversation.start", { title: "A question of the test" });
  await command("conversation.get", { id: conversation });
  await command("conversation.send", { id: conversation, text: "Will it rain on Saturday?" });
  await command("conversation.cancel", { id: conversation });
  await command("conversation.delete", { id: conversation });
  const { conversation: { id: two } } = await command("conversation.start", { title: "Two at once" });
  await command("conversation.send", { id: two, text: "First this." });
  assert.equal((await command("conversation.send", { id: two, text: "Then this." })).waiting, true);
  await command("conversation.send", { id: two, text: "And this." }, 409);
  assert.equal((await command("conversation.get", { id: two })).conversation.waiting.text, "Then this.");
  assert.equal((await command("conversation.take-back", { id: two })).text, "Then this.");
  await command("conversation.take-back", { id: two }, 409);
  await command("conversation.send", { id: two, text: "Then this." });
  await command("conversation.cancel", { id: two });
  assert.equal((await command("conversation.get", { id: two })).messages.at(-1).text, "Then this.");
  await command("conversation.cancel", { id: two });

  const canvas = canvases[0]!.id;
  await command("canvas.get", { id: canvas });
  const { canvas: { id: made } } = await command("canvas.add", { name: "Test", wall: { photo: "denali" } });
  await command("canvas.rename", { id: made, name: "Tested" });
  await command("canvas.style", { id: made, text: "#ffffff" });
  await command("canvas.move", { id: made, position: 0 });
  const { canvas: { wall: own } } = await command("canvas.style", { id: made, wall: { upload: "/9j/4AAQSkZJRgABAQ" } });
  await command("wall.get", { id: own.own });
  const { file } = await command("canvas.export", { id: made });
  await command("canvas.import", { file });
  await command("city.set", { city: "Utrecht" });
  await command("city.get");
  await command("zone.set", { zone: "Europe/Amsterdam", ifUnset: true });
  await command("zone.get");
  await command("canvas.tidy", { id: canvas, form: "wide" });
  const tiles: { id: number; task: string | null; view: unknown }[] = (await command("tile.list")).tiles;
  const placed = (tiles as unknown as { id: number; canvases: number[] }[]).find((t) => t.canvases.length)!;
  const { conversation: { id: about } } = await command("conversation.start", { title: "About a widget" });
  const aboutSent = await command("conversation.send", { id: about, text: "Can it show the time?", widgets: [{ tile: placed.id }], narrow: false, lang: "en", timeZone: "Europe/Amsterdam" });
  await command("conversation.get", { id: about });
  await command("conversation.picture", { message: aboutSent.message, index: 0 });
  await command("conversation.cancel", { id: about });
  const { placements } = await command("placement.add", { tile: tiles[0]!.id, canvases: [made] });
  if (placements?.[0]) {
    await command("placement.place", { id: placements[0].id, form: "wide", x: 0, y: 0, w: 4, h: 2 });
    await command("placement.style", { id: placements[0].id, look: "clear" });
    await command("placement.remove", { id: placements[0].id });
  }
  const opens = (tiles as { id: number; detail?: { open?: unknown } }[]).find((t) => t.detail?.open)!;
  const whole = await command("tile.open", { tile: opens.id });
  const key = JSON.stringify(whole.view).match(/"key":"([0-9a-f]{16})"/)![1];
  await command("tile.open", { tile: opens.id, item: key });
  const { id: _i, canvases: _c, origin: _o, ...asTile } = opens as unknown as { id: number; canvases: number[]; origin: unknown; detail: { open: { read: { account: string } } } };
  await command("tile.edit", { id: opens.id, tile: { ...asTile, aside: { verb: "Archive", act: { account: asTile.detail.open.read.account, operation: "mail.archive", input: { id: { $item: "id" } } }, back: ["id"] } } });
  await command("tile.aside", { tile: opens.id, item: key });
  await command("tile.again", { tile: opens.id, item: key, text: "shorter" }, 409);
  const { tile: added } = await command("tile.add", { tile: { task: tiles[0]!.task, view: tiles[0]!.view } });
  const greeting = (await command("canvas.get", { id: made })).placements.find((p: { tile: { kind?: string } }) => p.tile.kind === "text");
  await command("tile.edit", { id: greeting.tile.id, tile: { task: null, kind: "text", view: { type: "col", gap: "xs", children: [{ type: "text", role: "display", key: "big", parts: [{ local: "greeting" }, "."] }, { type: "text", role: "body", key: "small", parts: [{ local: "date" }] }] } } });
  await command("tile.remove", { id: added.id });
  await command("widget.check", { widget: inbox });
  await command("gallery.checks", {});
  const gallery = await command("widget.make", { widget: inbox, answers: {}, accounts: { gmail: "acc-gmail" }, timeZone: "Europe/Amsterdam", canvases: [made], attempt: "0123456789abcdef0123" });
  await command("tile.list", {});
  await command("widget.make", { widget: { ...inbox, version: inbox.version + 1 }, answers: {}, accounts: { gmail: "acc-gmail" }, timeZone: "Europe/Amsterdam", canvases: [], replaces: gallery.tile });
  await command("widget.make", { widget: inbox, answers: {}, accounts: { gmail: "acc-gmail" }, timeZone: "Europe/Amsterdam", canvases: [], replaces: opens.id }, 422);
  await command("canvas.clear", { id: made });
  await command("canvas.remove", { id: made });
  await command("task.remove", { name: "a task of the test" });

  await command("task.reconnect", { name: "new mail", from: "acc-gmail", to: "acc-reddit" }, 409);
  await command("task.reconnect", { name: "new mail", from: "acc-gmail", to: "acc-gmail-work" });
  await command("task.try", { name: "new mail", values: { region: "noord" } }, 422);
  await command("task.settings", { name: "new mail", values: { region: "noord" } }, 422);

  await command("sign-in.start", { harness: "claude code" });
  for (let i = 0, state = ""; state !== "waiting for you"; i++) {
    assert.ok(i < 100, `Claude Code's sign-in waits for the person within 5 s, not ${state}`);
    await new Promise((r) => wait(r, 50));
    state = (await command("sign-in.list")).signIns.find((f: { harness: string }) => f.harness === "claude code").state;
  }
  await command("sign-in.answer", { harness: "claude code", code: "code-of-the#test" });
  await command("sign-in.start", { harness: "codex" });
  await command("sign-in.cancel", { harness: "codex" });
  await command("sign-in.take", { harness: "opencode", signIn: { provider: "openrouter", key: "sk-or-v1-of-the-test" } });
  await command("sign-in.remove", { harness: "opencode" });
  await command("settings.take", { harness: "claude code", settings: { env: { ANTHROPIC_BASE_URL: "https://models.example.org/v1" } } });
  await command("settings.take", { harness: "codex", settings: { "features.web_search_request": "maybe", openai_base_url: "ftp://nowhere" } }, 422);
  await command("sign-in.take", { harness: "claude code", signIn: { primaryApiKey: "sk-ant-api03-of-the-test" } });
  assert.deepEqual((await command("settings.get")).settings.find((s: { harness: string }) => s.harness === "claude code"),
    { harness: "claude code", settings: { env: { ANTHROPIC_BASE_URL: "https://models.example.org/v1" } }, model: "https://models.example.org/v1", shielding: ["env.ANTHROPIC_BASE_URL"] });
  await command("sign-in.remove", { harness: "claude code" });
  await command("name.set", { name: "Anna" });

  const told = await command("instructions.get");
  await command("instructions.set", { text: "Answer in Dutch.", base: "an older text" }, 409);
  await command("instructions.set", { text: "My password is hunter2", base: told.text }, 422);
  await command("instructions.set", { text: `${told.text}\nKeep it short.`, base: told.text });
  await command("memory.uses", { memory: { agentRun: false } });
  const kept = await command("memory.list");
  assert.ok(kept.facts.length > 0, "the sample keeps a few facts");
  const fact = (await command("memory.add", { text: "Joris works at Nordhaven.", scope: { account: "acc-gmail" } })).fact;
  await command("memory.add", { text: "PIN: 4821", scope: "everywhere" }, 422);
  await command("memory.edit", { id: fact.id, pinned: true });
  await command("memory.remove", { id: fact.id });
  await command("memory.export");
  await command("memory.accept", { id: 999 }, 404);
  await command("memory.decline", { id: 999 }, 404);
  await command("memory.undo", { id: kept.facts[0].id }, 409);
  await command("memory.clear");

  await route("PUT", "/accounts/acc-gmail/pacing", { minIntervalMs: 2000 });
  await route("PUT", "/accounts/acc-gmail/pacing", { minIntervalMs: null });
  const signIn = await route("POST", "/sign-ins", { source: "gmail" }, 201);
  await route("DELETE", `/sign-ins/${signIn.id}`);

  const nonsense = await sender.send("POST", "/assistant/nonsense", "{}");
  assert.ok(nonsense.status >= 400);

  await new Promise((r) => wait(r, 50));
  stop.abort();
  await Promise.all(readers.map((r) => r.ended));
  assert.ok(events.assistant > 0 && events.connection > 0, `events came on both streams: ${JSON.stringify(events)}`);
  assert.deepEqual(drift, []);
  assert.deepEqual([...handled].filter((name) => !asked.has(name)), [], "each command it handles was run");
});
