import type { Account, CatalogueEntry, Operation, Package, Session } from "@yourcanvas/protocol/contracts/connection-engine";
import type { Action as RunAction, Harness } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { SourceProposal } from "@yourcanvas/protocol/contracts/assistant-engine";
import { drawFrom, type Size, type TileGiven } from "../../lib/canvases.ts";
import type { TaskSetting } from "@yourcanvas/protocol/widget/settings";
import { withSettings } from "@yourcanvas/protocol/widget/tiles";

const header = (t: TileGiven) => Object.fromEntries((["label", "sub", "foot", "kind"] as const).filter((k) => t[k] !== undefined).map((k) => [k, t[k]]));
import type { HarnessSignInStatus, Run, Task } from "../../lib/types.ts";
import { memoryAssistants } from "./assistants.ts";
import { memoryCanvases } from "./canvases.ts";
import { standInConversations } from "./conversations.ts";
import { catalogueIn, type CatalogueSource, sampleOutput } from "./reads.ts";
import { harnessSignIns, type SignInLooks } from "./harness-sign-ins.ts";
import { memorySourceProposals } from "./source-proposals.ts";
import { memoryStore } from "./memory.ts";
import { standInTasks, unaccepted } from "./tasks.ts";
import { moved, readsOn } from "../canvas/reconnect.ts";
import { checkWidget, galleryChecksOf, widgetTask } from "./widgets.ts";

type Answer = [number, unknown];

export interface AssistantEventStored {
  id: string;
  type: string;
  at: number;
  data: Record<string, unknown>;
}

interface ConnectionView {
  accounts: () => (Account & { session?: Session })[];
  operations: () => Operation[];
  packages: () => (Package & { withdrawn?: string })[];
  catalogue: () => CatalogueSource[];
  actionStatus: (id: string) => RunAction["status"] | undefined;
  imported?: (source: string) => string | undefined;
}

export function standInAssistantEngine({ connection, emit, signIns, signInLooks, sourceProposals: proposed = [], linesOf, gallery = () => ({ index: null }) }: {
  connection: ConnectionView;
  gallery?: () => { index: unknown; checks?: ReturnType<typeof galleryChecksOf> };
  emit: (e: AssistantEventStored) => void;
  signIns: HarnessSignInStatus[];
  signInLooks: SignInLooks;
  sourceProposals?: Omit<SourceProposal, "facts">[];
  linesOf?: (run: Run) => string[];
}) {
  const signIn = harnessSignIns(signIns, signInLooks);
  let eventId = 0;
  const event = (type: string, data: Record<string, unknown>) => emit({ id: `${type}:${++eventId}`, type, at: Date.now(), data });
  const catalogueNow = (): CatalogueEntry[] => {
    const packages = connection.packages();
    return catalogueIn(connection.catalogue(), packages.map((p) => p.id), null, packages.filter((p) => p.withdrawn).map((p) => p.id));
  };
  const sourceOf = (accounts: string[]) => accounts.map((id) => {
    const a = connection.accounts().find((x) => x.id === id);
    return { account: id, source: a?.source ?? seenSources.get(id) ?? null, name: a?.name ?? null };
  });
  const tasks = standInTasks({ read: (account, operation, input) => {
    const a = connection.accounts().find((x) => x.id === account);
    return a && sampleOutput(a.source, operation, input as Record<string, any>, a.settings);
  }, pinOf: (name) => assistants.pinOf(name), linesOf });
  let tried = 600;
  const tries = new Map<number, { run: number; at: number; markdown: string; json: unknown } | null>();
  const conversations = standInConversations(emit, {
    run(p) {
      const run = ++tried;
      const signedOut = p.task!.accounts.some((id) => connection.accounts().find((a) => a.id === id)?.session?.state === "signed-out");
      const failing = tasks.failing.get(p.task!.name) ?? (signedOut ? { kind: "sign in again" as const } : undefined);
      tries.set(p.id, null);
      tasks.log({ id: run, task: `task proposal ${p.id}`, trigger: "person", startedAt: Date.now(), endedAt: Date.now(), outcome: failing ?? { kind: "done" }, resultSet: !failing });
      if (failing) return { run, task: `task proposal ${p.id}`, outcome: failing, ok: false, resultSet: false, result: null, tile: null, options: null };
      const json = tasks.outputs(p.task!);
      const at = Date.now();
      tries.set(p.id, { run, at, markdown: "A fixed run of 1 step", json });
      const drawn = (t: TileGiven) => ({ task: null, ...header(t), ...drawFrom(t, { run, at, json }), problem: null, running: false, last: null, waiting: null, paused: null, source: sourceOf(p.task!.accounts) });
      return { run, task: `task proposal ${p.id}`, outcome: { kind: "done" }, ok: true, resultSet: true, result: { task: `task proposal ${p.id}`, run, at, markdown: "A fixed run of 1 step", json },
        tile: p.tile ? drawn(p.tile) : null, options: p.options?.length ? p.options.map((o) => drawn(o.tile)) : null };
    },
    yes(p, on, option) {
      const firstRun = (name: string, tried: unknown) => {
        const task = tasks.tasks.get(name);
        if (!tried && task && (task.on ?? true)) tasks.handle("task.run", { name });
      };
      if (p.change === "settings") {
        const saved = tasks.handle("task.settings", { name: p.name, values: p.settings ?? {} })!;
        return saved[0] === 200 ? [200, { id: p.id, change: "settings", name: p.name, next: null, tile: null, placements: [], tried: null }] : saved;
      }
      const tried = tries.get(p.id) ?? null;
      if (p.widget != null) {
        if (p.change === "new") tasks.add({ ...p.task!, on: true }, tried ? { result: tried } : {});
        else tasks.handle("task.edit", { task: p.task });
        const edited = canvases.handle("tile.edit", { id: p.widget, tile: { ...p.tile!, task: p.task!.name } });
        if (edited?.[0] !== 200) return edited as Answer;
        firstRun(p.task!.name, p.change === "new" && tried);
        return [200, { id: p.id, change: p.change, name: p.task!.name, next: null, tile: p.widget, placements: [], tried: p.change === "new" ? tried?.run ?? null : null }];
      }
      if (!p.tile && !p.options?.length) {
        if (p.change === "new" && tasks.tasks.has(p.name)) return [409, { code: "task exists", task: p.name, kind: "refused" }];
        if (p.change === "remove") tasks.handle("task.remove", { name: p.name });
        else if (p.change === "off") tasks.off(p.name);
        else {
          tasks.add({ ...p.task!, on: p.task!.on ?? true }, tried ? { result: tried } : {});
          firstRun(p.name, tried);
        }
        return [200, { id: p.id, change: p.change, name: p.name, next: null, tile: null, placements: [], tried: tried?.run ?? null }];
      }
      tasks.add({ ...p.task!, on: on.length > 0 }, tried ? { result: tried } : {});
      const { size, ...chosen } = (option === undefined ? p.tile! : p.options![option]!.tile) as TileGiven & { size?: Size };
      const tile = canvases.addTile({ ...chosen, task: p.task!.name }, {}, { origin: { from: "assistant" } });
      const placed = on.length ? canvases.handle("placement.add", { tile, canvases: on }, { size }) : [200, { placements: [] }];
      if (placed?.[0] !== 200) {
        canvases.handle("tile.remove", { id: tile });
        return placed as Answer;
      }
      firstRun(p.task!.name, tried);
      return [200, { id: p.id, change: "new", name: p.task!.name, next: null, tile, placements: (placed[1] as { placements: unknown[] }).placements, tried: tried?.run ?? null }];
    },
    example(p, option) {
      const tried = tries.get(p.id);
      const t = option === undefined ? p.tile! : p.options![option]!.tile;
      const last = tried ? { run: tried.run, at: tried.at, outcome: { kind: "done" }, ok: true } : null;
      return { task: null, ...header(t), ...drawFrom(t, tried ?? undefined), problem: tried ? null : { kind: "never ran", outcome: null }, running: false, last, waiting: null, paused: null, source: sourceOf(p.task!.accounts) } as never;
    },
    canvases: () => (canvases.handle("canvas.list", {}) as [number, { canvases: { id: number }[] }])[1].canvases.map((c) => c.id),
    asked(tile) {
      const p = canvases.placements().find((x) => x.tile === tile);
      const t = canvases.tiles().find((x) => x.id === tile);
      if (!p || !t) return undefined;
      const accounts = t.task ? tasks.tasks.get(t.task)?.accounts ?? [] : [];
      const sources = sourceOf(accounts).map((s) => [connection.packages().find((x) => x.id === s.source)?.name ?? s.source, s.name].filter(Boolean).join(", "));
      const line = sourceOf(accounts)[0];
      const name = t.label ?? (t.kind === "text" ? "" : line ? [connection.packages().find((x) => x.id === line.source)?.name ?? line.source, line.name].filter(Boolean).join(" · ") : "");
      return { tile, placement: p.id, name, ...(t.kind === "text" ? { kind: "text" as const } : {}), canvas: canvases.canvases().find((c) => c.id === p.canvas)?.name ?? null, sources };
    },
  }, connection.actionStatus, (id) => sourceProposals.now(id), { now: (part) => memory.now(part), dropConversation: (id) => memory.dropConversation(id) });
  const memory = memoryStore({
    emit, accounts: () => connection.accounts(),
    titleOf: (id) => (conversations.handle("conversation.list", {}) as [number, { conversations: { id: number; title: string | null }[] }])[1].conversations.find((c) => c.id === id)?.title,
  });
  const sourceProposals = memorySourceProposals({ catalogue: catalogueNow, emit: event, start: proposed, ...(connection.imported ? { imported: connection.imported } : {}) });
  const assistants = memoryAssistants({
    emit: event,
    tasks: () => [...tasks.tasks.values()],
    conversations: () => (conversations.handle("conversation.list", {}) as [number, { conversations: { harness: Harness }[] }])[1].conversations.map((c) => c.harness),
    signIns: () => signIns,
  });
  const canvases = memoryCanvases({
    emit: event, taskOff: (name) => tasks.off(name),
    taskOn: (name) => {
      const t = tasks.tasks.get(name);
      return t ? ((t.on = true), true) : false;
    },
    taskOf: (name) => {
      const t = tasks.tasks.get(name);
      return t && { kind: t.kind, when: t.when, on: t.on ?? true };
    },
    taskRemove: (name) => void tasks.handle("task.remove", { name }),
    running: (name) => tasks.running(name),
    resultOf: (name) => tasks.resultOf(name),
    sourceOf: (name) => sourceOf(tasks.tasks.get(name)?.accounts ?? []),
    settingsOf: (name) => (tasks.tasks.get(name) as { settings?: Record<string, TaskSetting> } | undefined)?.settings,
  });
  const attempts = new Map<string, Answer>();
  const makeWidget = (input: Record<string, any>): Answer => {
    const before = attempts.get(input.attempt);
    if (before) return structuredClone(before);
    const answer = makeOnce(input);
    if (typeof input.attempt === "string" && answer[0] === 200) attempts.set(input.attempt, structuredClone(answer));
    return answer;
  };
  const makeOnce = (input: Record<string, any>): Answer => {
    const origin = { from: "gallery" as const, widget: String(input.widget?.id), version: Number(input.widget?.version) };
    if (input.replaces !== undefined) {
      const old = canvases.tiles().find((t) => t.id === input.replaces);
      if (!old) return [404, { error: `There is no widget ${input.replaces}.`, kind: "not found" }];
      if (!(old.origin?.from === "gallery" && old.origin.widget === origin.widget && old.origin.version < origin.version)) {
        const detail = `Widget ${old.id} was not made from an older version of the widget ${JSON.stringify(origin.widget)} of the gallery, so this one cannot take its place.`;
        return [422, { kind: "invalid", code: "widget cannot make", detail }];
      }
      if (old.task !== null && tasks.running(old.task)) return [409, { code: "task running", task: old.task, kind: "refused" }];
      const goes = old.task !== null && canvases.tiles().every((t) => t.task !== old.task || t.id === old.id) ? old.task : undefined;
      const made = widgetTask(input, catalogueNow(), connection.operations() as never, connection.accounts() as never, [...tasks.tasks.keys()].filter((n) => n !== goes));
      if ("refused" in made) return made.refused;
      const task = { ...made.task, name: goes ?? made.task.name } as Task;
      if (goes) tasks.handle("task.remove", { name: goes });
      const saved = tasks.handle("task.add", { task, flows: [] })!;
      if (saved[0] !== 200) return saved;
      canvases.replaceTile(old.id, { task: task.name, ...made.tile }, origin);
      return [200, { name: task.name, next: null, tile: old.id, placements: canvases.placements().filter((p) => p.tile === old.id) }];
    }
    const made = widgetTask(input, catalogueNow(), connection.operations() as never, connection.accounts() as never, [...tasks.tasks.keys()]);
    if ("refused" in made) return made.refused;
    const saved = tasks.handle("task.add", { task: made.task as Task, flows: [] })!;
    if (saved[0] !== 200) return saved;
    const tile = canvases.addTile({ task: made.task.name, ...made.tile }, {}, { origin });
    const placed = canvases.handle("placement.add", { tile, canvases: input.canvases }) as [number, { placements: { id: number }[] }];
    if (placed[0] !== 200) {
      canvases.handle("tile.remove", { id: tile });
      return placed;
    }
    return [200, { name: made.task.name, next: null, tile, placements: placed[1].placements }];
  };

  const triedSettings: { name: string; values: Record<string, unknown> }[] = [];
  const tryTask = (input: Record<string, any>): Answer => {
    const t = tasks.tasks.get(input.name);
    if (t && tasks.running(t.name)) return [409, { code: "task running", task: t.name, kind: "refused" }];
    const made = tasks.withValues(input.name, input.values);
    if ("refused" in made) return made.refused;
    triedSettings.push({ name: input.name, values: input.values });
    const failing = tasks.failing.get(input.name);
    const at = Date.now();
    const run = ++tried;
    tasks.log({ id: run, task: `try of ${JSON.stringify(input.name)}`, trigger: "person", startedAt: at, endedAt: at, outcome: failing ?? { kind: "done" }, resultSet: !failing });
    if (failing) return [200, { outcome: failing, ok: false, result: null, tile: null }];
    const json = tasks.outputs(made.task);
    const kept = typeof input.tile === "number" ? canvases.tiles().find((x) => x.id === input.tile && x.task === input.name) : undefined;
    const settings = (made.task as { settings?: Record<string, TaskSetting> }).settings;
    const tile = kept ? (() => {
      const words = withSettings({ task: kept.task, view: kept.view, ...(kept.detail ? { detail: kept.detail } : {}), ...header(kept), ...(kept.hidden?.length ? { hidden: kept.hidden } : {}) } as TileGiven, settings);
      return { id: kept.id, task: kept.task, ...header(words), ...drawFrom(words, { run, at, json }), problem: null, running: false, last: null, waiting: null, paused: null, source: sourceOf(made.task.accounts) };
    })() : null;
    return [200, { outcome: { kind: "done" }, ok: true, result: { task: input.name, run, at, markdown: "", json }, tile }];
  };

  const person = { name: null as string | null, set: (name: string | null) => setName({ name }) };
  function setName(input: Record<string, any>): Answer {
    const name = input.name === null ? null : typeof input.name === "string" ? input.name.trim() : undefined;
    if (name === undefined || (name !== null && (!name || [...name].length > 40 || /[\r\n]/.test(name)))) {
      return [422, { error: "The name must be one line of 1 to 40 characters, or null.", kind: "invalid" }];
    }
    person.name = name;
    event("name changed", { name });
    return [200, { name }];
  }

  const seenSources = new Map<string, string>();
  let city: string | null = null;
  let zone: string | null = null;
  const setCity = (given: unknown): Answer => {
    const now = given === null ? null : typeof given === "string" ? given.trim() : undefined;
    if (now === undefined || (now !== null && (!now || [...now].length > 100 || /[\r\n]/.test(now)))) return [422, { code: "city invalid", max: 100, kind: "invalid" }];
    city = now;
    return [200, { city }];
  };

  const exportCanvas = (input: Record<string, any>): Answer => {
    const c = canvases.canvases().find((x) => x.id === input.id);
    if (!c) return [404, { error: `There is no canvas ${input.id}.`, kind: "not found" }];
    const sourceOfAccount = (id: string) => connection.accounts().find((a) => a.id === id)?.source ?? seenSources.get(id);
    const on = canvases.placements().filter((p) => p.canvas === c.id).sort((a, b) => a.id - b.id);
    const listed = canvases.tiles();
    const taskOf = (tile: number) => {
      const t = listed.find((x) => x.id === tile)!;
      return t.task ? tasks.tasks.get(t.task) : undefined;
    };
    const kept = on.filter((p) => (taskOf(p.tile)?.accounts ?? []).every((a) => { const s = sourceOfAccount(a); return s !== undefined && !s.startsWith("mcp:"); }));
    const ids = new Map(kept.map((p, i) => [p.id, i + 1]));
    const slots = new Map<string, string>();
    const slot = (a: string) => slots.get(a) ?? (slots.set(a, `a${slots.size + 1}`), slots.get(a)!);
    const fileTasks: Record<string, unknown>[] = [];
    const index = new Map<string, number>();
    const widgets = kept.map((p) => {
      const { id: _i, canvases: _c, task: _t, origin: _o, ...tile } = listed.find((x) => x.id === p.tile)!;
      const t = taskOf(p.tile);
      if (t && !index.has(t.name)) {
        const { on: _on, ...rest } = t as Task & { on?: boolean };
        index.set(t.name, fileTasks.length);
        fileTasks.push({ ...rest, accounts: t.accounts.map(slot), what: Array.isArray(t.what.steps) ? { ...t.what, steps: (t.what.steps as { account?: string }[]).map((s) => (s.account ? { ...s, account: slot(s.account) } : s)) } : t.what });
      }
      const view = JSON.parse(JSON.stringify(tile.view), (k, v) => (v && typeof v === "object" && v.widget && typeof v.widget.placement === "number" ? { ...v, widget: { ...v.widget, placement: ids.get(v.widget.placement) } } : v));
      return { id: ids.get(p.id)!, look: p.look, places: p.places, tile: { ...tile, view, task: t ? index.get(t.name)! : null } };
    });
    const wall = "own" in c.wall ? { own: canvases.photo(c.wall.own)! } : c.wall;
    const file = { yourcanvas: "canvas", version: 1, canvas: { name: c.name, purpose: c.purpose, wall, text: c.text }, accounts: Object.fromEntries([...slots].map(([a, s]) => [s, { source: sourceOfAccount(a)! }])), tasks: fileTasks, widgets };
    return [200, { file, left: on.length - kept.length }];
  };
  const imported: unknown[] = [];
  const importCanvas = (input: Record<string, any>): Answer => {
    const file = input.file as Record<string, any>;
    if (file?.yourcanvas !== "canvas" || !Array.isArray(file.widgets) || !Array.isArray(file.tasks)) return [422, { code: "canvas file invalid", detail: "the file", kind: "invalid" }];
    if (file.version > 1) return [422, { code: "canvas file newer", version: file.version, kind: "invalid" }];
    imported.push(file);
    const usable = (a: Account & { session?: Session }) => !a.session || ["signed-in", "challenge"].includes(a.session.state);
    const ids = new Map<string, string>();
    const missing = new Set<string>();
    for (const [slot, { source }] of Object.entries(file.accounts as Record<string, { source: string }>)) {
      const reads = file.tasks.flatMap((t: any) => (Array.isArray(t.what?.steps) ? t.what.steps.filter((s: any) => s.account === slot).map((s: any) => s.operation) : []));
      const fit = connection.accounts().filter((a) => a.source === source && usable(a) && reads.every((op: string) => connection.operations().some((o) => o.source === source && o.id === op)));
      if (fit.length === 1) ids.set(slot, fit[0]!.id);
      else {
        const id = `00000000-0000-4000-8000-${String(seenSources.size).padStart(12, "0")}`;
        ids.set(slot, id);
        seenSources.set(id, source);
        missing.add(slot);
      }
    }
    const made = (file.tasks as any[]).map((t) => {
      let name = t.name as string;
      for (let n = 2; tasks.tasks.has(name); n++) name = `${t.name} ${n}`;
      const swap = (s: string) => ids.get(s)!;
      const steps = Array.isArray(t.what?.steps) ? t.what.steps : [];
      const readsOnly = t.kind === "fixed run" && !t.accounts.some((s: string) => missing.has(s))
        && steps.every((s: any) => !s.account || connection.operations().some((o) => o.id === s.operation && o.effect !== "action" && !o.source.startsWith("mcp:")));
      const task = { ...t, name, accounts: t.accounts.map(swap), what: steps.length ? { ...t.what, steps: steps.map((s: any) => (s.account ? { ...s, account: swap(s.account) } : s)) } : t.what, on: readsOnly } as Task;
      tasks.add(task);
      if (!readsOnly) canvases.byHand(name, true);
      return { name, on: readsOnly, needs: [...new Set((t.accounts as string[]).filter((s) => missing.has(s)).map((s) => file.accounts[s].source as string))] };
    });
    const id = canvases.canvas({ name: file.canvas.name, wall: "own" in file.canvas.wall ? { upload: file.canvas.wall.own } : file.canvas.wall, text: file.canvas.text, purpose: file.canvas.purpose, greeting: false });
    const placed = new Map<number, number>();
    for (const w of [...file.widgets].sort((a: any, b: any) => Number(a.tile.kind === "text") - Number(b.tile.kind === "text"))) {
      const view = JSON.parse(JSON.stringify(w.tile.view), (k, v) => (v && typeof v === "object" && v.widget && typeof v.widget.placement === "number" ? { ...v, widget: { ...v.widget, placement: placed.get(v.widget.placement) } } : v));
      const its = w.tile.task === null ? undefined : made[w.tile.task]!;
      const tile = canvases.addTile({ ...w.tile, view, task: its?.name ?? null }, its && !its.on ? { paused: "by hand" } : {});
      placed.set(w.id, canvases.place(id, tile, w.places, w.look));
    }
    event("canvas changed", { canvas: id, removed: false });
    return [200, { canvas: canvases.canvases().find((c) => c.id === id), tasks: made }];
  };
  const reconnected: { name: string; from: string; to: string; flows?: unknown[] }[] = [];
  const reconnect = (input: Record<string, any>): Answer => {
    const t = tasks.tasks.get(input.name);
    if (!t) return [404, { code: "no such task", task: input.name, kind: "not found" }];
    const { from, to } = input as { from: string; to: string };
    if (from === to || !t.accounts.includes(from)) return [422, { error: `The task ${JSON.stringify(t.name)} does not read the account ${from}, or reads ${to} already.`, kind: "invalid" }];
    const target = connection.accounts().find((a) => a.id === to);
    if (!target) return [404, { code: "no such account", kind: "not found" }];
    const source = connection.accounts().find((a) => a.id === from)?.source ?? seenSources.get(from);
    if (source === undefined) return [409, { code: "source unknown", kind: "refused" }];
    if (source !== target.source) return [409, { code: "other source", kind: "refused" }];
    const lacks = readsOn(t, from).filter((op) => !connection.operations().some((o) => o.source === target.source && o.id === op));
    if (lacks.length) return [409, { code: "account lacks operations", operations: lacks, kind: "refused" }];
    const next = { ...moved(t, from, to) };
    const all = next.accounts.every((id) => connection.accounts().some((a) => a.id === id));
    const readsOnlyNow = all && next.kind === "fixed run" && readsOn(next, to).every((op) => connection.operations().some((o) => o.id === op && o.effect !== "action"));
    next.on = readsOnlyNow || t.on !== false;
    const no = unaccepted(next, input.flows, t);
    if (no) return no;
    if (tasks.running(t.name)) return [409, { code: "task running", task: t.name, kind: "refused" }];
    tasks.tasks.set(t.name, next);
    reconnected.push({ name: t.name, from, to, ...(input.flows ? { flows: input.flows } : {}) });
    if (readsOnlyNow) tasks.handle("task.run", { name: t.name });
    return [200, { name: t.name, next: null }];
  };

  return {
    tasks, conversations, sourceProposals, assistants, canvases, signIn, event, person, reconnected, triedSettings, imported, memory,
    city: () => city,
    async command(name: string, input: Record<string, any>): Promise<Answer> {
      if (name === "health") return [200, { version: "0.2.0", startedAt: 1795334400000 }];
      for (const a of connection.accounts()) seenSources.set(a.id, a.source);
      if (name === "task.reconnect") return reconnect(input);
      if (name === "city.get") return [200, { city }];
      if (name === "city.set") return setCity(input.city);
      if (name === "zone.get") return [200, { zone }];
      if (name === "zone.set") {
        try {
          new Intl.DateTimeFormat("en", { timeZone: input.zone });
        } catch {
          return [400, { error: "A time zone is an IANA name, such as Europe/Amsterdam.", kind: "invalid", code: "zone invalid" }];
        }
        if (zone === null || input.ifUnset !== true) zone = input.zone;
        return [200, { zone }];
      }
      if (name === "canvas.export") return exportCanvas(input);
      if (name === "canvas.import") return importCanvas(input);
      if (name === "sign-in.status") return [200, { signIns }];
      if (name === "conversation.start") {
        if ("harness" in input) return [400, { error: "conversation.start takes no harness: it goes to the default assistant.", kind: "bad request" }];
        if ("for" in input) return [400, { error: "conversation.start takes no purpose: every conversation may propose a widget.", kind: "bad request" }];
        if (!assistants.state.harness) return [409, { code: "no assistant", kind: "refused" }];
        input = { ...input, harness: assistants.startsOn() };
      }
      if (name === "name.get") return [200, { name: person.name }];
      if (name === "name.set") return setName(input);
      if (name === "widget.check") return checkWidget(input.widget, catalogueNow(), connection.operations() as never);
      if (name === "gallery.checks") {
        const { index, checks } = gallery();
        return [200, checks ?? galleryChecksOf(index, catalogueNow(), connection.operations() as never)];
      }
      if (name === "widget.make") return makeWidget({ ...input, timeZone: input.timeZone ?? zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone });
      if (name === "tile.open") return canvases.open(input);
      if (name === "tile.aside") return canvases.aside(input);
      if (name === "tile.again") return canvases.again(input);
      if (name === "task.try") return tryTask(input);
      if (name === "result.get" && !tasks.resultOf(input.task)) {
        const drawn = canvases.resultOf(input.task);
        if (drawn) return [200, drawn];
      }
      if (name === "task.on" && canvases.onlyInLibrary(input.name)) return [409, { code: "task only in library", task: input.name, kind: "refused" }];
      if (name === "task.on" || name === "task.off") canvases.byHand(input.name, name === "task.off");
      const answered = (await (signIn.command(name, input) ?? assistants.handle(name, input) ?? tasks.handle(name, input) ?? canvases.handle(name, input) ?? conversations.handle(name, input) ?? sourceProposals.handle(name, input) ?? memory.handle(name, input)))
        ?? [400, { error: "There is no such command.", kind: "bad request" }];
      const pause = <T extends { name?: string; paused?: unknown }>(t: T): T => (t.paused === "by hand" && t.name && canvases.onlyInLibrary(t.name) ? { ...t, paused: "on no canvas" } : t);
      if (name === "task.list" && answered[0] === 200) return [200, { tasks: (answered[1] as { tasks: { name: string }[] }).tasks.map(pause) }];
      if (name === "task.get" && answered[0] === 200) {
        const got = answered[1] as { task: { name: string }; paused: unknown };
        return [200, { ...got, paused: pause({ name: got.task.name, paused: got.paused }).paused }];
      }
      return answered;
    },
  };
}

export type StandInAssistantEngine = ReturnType<typeof standInAssistantEngine>;
