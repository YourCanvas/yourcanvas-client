import type { AssistantEventStored } from "./assistant-engine.ts";
import type { DrawnTile } from "../../lib/canvases.ts";
import { afterwards } from "./afterwards.ts";
import type { Action as RunAction, AskedWidget, Conversation, Harness } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { Outcome } from "@yourcanvas/protocol/codes";
import type { Flow, Message, Part, Proposal } from "../../lib/types.ts";
import { logged, unaccepted } from "./tasks.ts";

type Answer = [number, unknown];
const refused = (error: string): Answer => [409, { error, kind: "refused" }];
const coded = (code: "conversation busy" | "conversation idle" | "widget gone" | "message waiting" | "nothing waiting"): Answer => [409, { code, kind: "refused" }];
export const GREY_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAADklEQVR4nGOIQgIMODkA9vMMqQb4eRAAAAAASUVORK5CYII=";
const notFound = (id: unknown): Answer => [404, { error: `There is no conversation ${id}.`, kind: "not found" }];

interface TileHooks {
  run(p: Proposal): Record<string, unknown>;
  yes(p: Proposal, canvases: number[], option?: number): Answer;
  example(p: Proposal, option?: number): DrawnTile;
  canvases(): number[];
  asked?(tile: number): Omit<AskedWidget, "shows" | "picture" | "removed"> | undefined;
}

export function standInConversations(emit: (e: AssistantEventStored) => void, tiles?: TileHooks,
  actionStatus: (id: string) => RunAction["status"] | undefined = () => undefined,
  sourceNow: (id: number) => Record<string, unknown> = () => ({}),
  memory?: { now(part: Part): Record<string, unknown> | undefined; dropConversation(id: number): void }) {
  type Kept = Omit<Conversation, "lastAt" | "messages" | "running" | "waiting"> & { list: Message[]; waits?: { input: Record<string, any>; sentAt: number } };
  const conversations: Kept[] = [];
  const approvals = new Map<number, RunAction[]>();
  const proposals: Proposal[] = [];
  const waiting: number[] = [];
  let runs = 20;
  let messages = 0;
  const sent: { conversation: number; text: string; canvas?: number; look?: "glass" | "paper"; widgets?: { tile: number; width?: number; height?: number; written?: string[] }[]; narrow?: boolean; lang?: string; timeZone?: string }[] = [];
  const cancelled: number[] = [];
  const decided: { id: number; how: "yes" | "no" | "run"; flows?: Flow[]; canvases?: number[]; option?: number }[] = [];

  const running = (c: (typeof conversations)[number]) => c.list.findLast((m) => m.outcome === null)?.run ?? null;
  const shown = (c: (typeof conversations)[number]): Conversation => ({
    id: c.id, harness: c.harness, title: c.title, startedAt: c.startedAt, lastAt: c.list.at(-1)?.sentAt ?? null, messages: c.list.length, running: running(c),
    ...(c.waits ? { waiting: { text: c.waits.input.text, sentAt: c.waits.sentAt, widgets: ((c.waits.input.widgets ?? []) as { tile: number }[]).map((x) => x.tile) } } : {}),
  });
  const waitingEvent = (c: Kept, state: "waiting" | "started" | "taken back", m?: Message) =>
    emit({ id: `message waiting:${c.id}:${++changes}`, type: "message waiting", at: Date.now(), data: { conversation: c.id, state, message: m?.id ?? null, run: m?.run ?? null } });
  let changes = 0;
  const begin = (c: Kept, input: Record<string, any>, widgets: AskedWidget[], sentAt = Date.now()): Message => {
    const m: Message = { id: ++messages, run: ++runs, text: input.text, suggests: null, continues: null, widgets, sentAt, answer: null, outcome: null, queuedAt: Date.now(), harnessAt: null, endedAt: null, parts: [] };
    c.list.push(m);
    emit({ id: `run started:${m.run}`, type: "run started", at: Date.now(), data: { run: m.run, task: `conversation ${c.id}`, kind: "agent run", trigger: "person" } });
    return m;
  };
  const find = (id: unknown) => conversations.find((c) => c.id === id);
  const end = (m: Message, outcome: Outcome, answer: string | null = null) => {
    Object.assign(m, { outcome, answer, endedAt: Date.now() });
    const c = conversations.find((x) => x.list.includes(m))!;
    emit({ id: `run finished:${m.run}`, type: "run finished", at: Date.now(), data: { run: m.run, task: `conversation ${c.id}`, outcome } });
    const w = c.waits;
    if (!w) return;
    c.waits = undefined;
    waitingEvent(c, "started", begin(c, w.input, asking(w.input)!, w.sentAt));
  };
  const asking = (input: Record<string, any>): AskedWidget[] | undefined => {
    const asked = ((input.widgets ?? []) as { tile: number }[]).map((x) => tiles?.asked?.(x.tile));
    if (asked.some((x) => !x)) return undefined;
    return asked.map((x) => ({ ...x!, shows: api.shows(x!.tile), picture: true, removed: false }));
  };

  const now = (part: Part) => {
    const kept = memory?.now(part);
    if (kept) return kept;
    if (part.kind === "action") {
      const status = actionStatus(part.action) ?? [...approvals.values()].flat().find((a) => a.id === part.action)?.status ?? "gone";
      return { now: { status, outcome: afterwards(status) } };
    }
    if (part.kind === "source proposal") return sourceNow(part.proposal);
    if (part.kind !== "proposal") return {};
    const p = proposals.find((x) => x.id === part.proposal);
    if (!p) return { now: { waiting: false } };
    const tile = p.tile && p.task && tiles ? tiles.example(p) : null;
    const options = p.options && p.task && tiles ? p.options.map((o, i) => ({ tile: tiles.example(p, i), why: o.why, size: o.tile.size ?? "square" })) : null;
    return { now: { waiting: true, change: p.change, name: p.name, tile, options, suggestion: p.suggestion ?? null, canvases: (tile || options) && p.widget == null ? tiles!.canvases() : [] } };
  };

  const api = {
    sent,
    cancelled,
    decided,
    holding: undefined as Promise<void> | undefined,
    picture: (_tile: number): string => GREY_PNG,
    shows: (_tile: number): string => "",
    handle(command: string, input: Record<string, any>): Answer | Promise<Answer> | undefined {
      switch (command) {
        case "conversation.start": {
          const c = { id: Math.max(0, ...conversations.map((x) => x.id)) + 1, harness: input.harness as Harness, title: input.title ?? null, startedAt: Date.now(), list: [] };
          conversations.push(c);
          return [200, { conversation: shown(c) }];
        }
        case "conversation.list": return [200, { conversations: conversations.map(shown) }];
        case "conversation.get": {
          const c = find(input.id);
          return c ? [200, { conversation: shown(c), messages: c.list.map((m) => ({ ...m, widgets: (m.widgets ?? []).map((x) => ({ ...x, removed: !tiles?.asked?.(x.tile) })), parts: m.parts.map((p) => ({ ...p, ...now(p.part) })) })) }] : notFound(input.id);
        }
        case "conversation.send": {
          const c = find(input.id);
          if (!c) return notFound(input.id);
          if (c.waits) return coded("message waiting");
          const widgets = asking(input);
          if (!widgets) return coded("widget gone");
          const screen = Object.fromEntries((["widgets", "narrow", "lang", "timeZone"] as const).filter((k) => input[k] !== undefined).map((k) => [k, input[k]]));
          sent.push({ conversation: c.id, text: input.text, ...(input.canvas === undefined ? {} : { canvas: input.canvas }), ...(input.look === undefined ? {} : { look: input.look }), ...screen });
          if (running(c) !== null) {
            c.waits = { input, sentAt: Date.now() };
            waitingEvent(c, "waiting");
            return [200, { conversation: c.id, waiting: true }];
          }
          const m = begin(c, input, widgets);
          return [200, { conversation: c.id, message: m.id, run: m.run }];
        }
        case "conversation.take-back": {
          const c = find(input.id);
          if (!c) return notFound(input.id);
          const w = c.waits;
          if (!w) return coded("nothing waiting");
          c.waits = undefined;
          waitingEvent(c, "taken back");
          return [200, { conversation: c.id, text: w.input.text, widgets: ((w.input.widgets ?? []) as { tile: number }[]).map((x) => x.tile) }];
        }
        case "conversation.picture": {
          const m = conversations.flatMap((c) => c.list).find((x) => x.id === input.message);
          const x = m?.widgets?.[input.index];
          return x?.picture ? [200, { picture: this.picture(x.tile), width: 416, height: 388 }] : [404, { error: `Message ${input.message} has no picture of a widget at ${input.index}.`, kind: "not found" }];
        }
        case "conversation.cancel": {
          const m = find(input.id)?.list.findLast((x) => x.outcome === null);
          if (!m) return coded("conversation idle");
          cancelled.push(m.run);
          end(m, { kind: "cancelled" });
          return [200, { run: m.run, outcome: { kind: "cancelled" } }];
        }
        case "conversation.delete": {
          const c = find(input.id);
          if (!c) return notFound(input.id);
          if (running(c) !== null) return coded("conversation busy");
          conversations.splice(conversations.indexOf(c), 1);
          memory?.dropConversation(c.id);
          return [200, { id: c.id }];
        }
        case "queue": {
          const queued = (run: number) => ({ run, task: "conversation", kind: "agent run", harness: "claude code", startedAt: Date.now(), queuedAt: Date.now() });
          return [200, { running: [], waiting: waiting.map(queued) }];
        }
        case "run.get": return [200, { run: { ...logged(), id: input.id, task: "conversation", kind: "agent run", approvals: approvals.get(input.id) ?? [] }, lines: [], result: null }];
        case "proposal.list": return [200, { proposals: proposals.map((p) => ({ ...p, options: p.options ?? null, suggestion: p.suggestion ?? null, widget: p.widget ?? null, settings: p.settings ?? null })) }];
        case "proposal.yes": case "proposal.no": case "proposal.run": {
          const i = proposals.findIndex((p) => p.id === input.id);
          if (i < 0) return [404, { error: `There is no proposal ${input.id}.`, kind: "not found" }];
          const p = proposals[i]!;
          const no = command !== "proposal.no" && p.task ? unaccepted(p.task, input.flows) : undefined;
          if (no) return no;
          if (command === "proposal.yes" && p.widget != null && input.canvases) return refused(`Task proposal ${p.id} changes a text widget: it names no canvases.`);
          const tiled = !!p.tile || !!p.options?.length;
          if (command === "proposal.yes" && tiled && p.widget == null && !Array.isArray(input.canvases)) return refused(`Task proposal ${p.id} comes with a tile: say on which canvases it goes ("canvases").`);
          if (command === "proposal.yes" && !tiled && input.canvases) return refused(`Task proposal ${p.id} comes with no tile to put on a canvas.`);
          if (command === "proposal.yes" && p.options?.length && (input.option === undefined || !p.options[input.option])) return refused(`Task proposal ${p.id} offers ${p.options.length} options: say which one the person chose ("option", from 0 to ${p.options.length - 1}).`);
          if (command === "proposal.yes" && !p.options?.length && input.option !== undefined) return refused(`Task proposal ${p.id} offers no options.`);
          decided.push({ id: input.id, how: command === "proposal.yes" ? "yes" : command === "proposal.no" ? "no" : "run", ...(input.flows ? { flows: input.flows } : {}), ...(input.canvases ? { canvases: input.canvases } : {}), ...(input.option === undefined ? {} : { option: input.option }) });
          if (command === "proposal.yes" && tiles) {
            const made = tiles.yes(p, input.canvases, input.option);
            if (made[0] === 200) proposals.splice(i, 1);
            return made;
          }
          if (command === "proposal.run") {
            const ran: Answer = [200, tiled && tiles ? tiles.run(p)
              : { run: ++runs, task: `task proposal ${p.id}`, outcome: { kind: "done" }, ok: true, resultSet: true, result: { task: p.name, run: runs, at: Date.now(), markdown: "It ran as proposed." }, tile: null, options: null }];
            return this.holding ? this.holding.then(() => ran) : ran;
          }
          proposals.splice(i, 1);
          return [200, { id: input.id }];
        }
      }
      return undefined;
    },
    seed(start: { conversations?: (Omit<Conversation, "lastAt" | "messages" | "running"> & { list: Message[] })[]; proposals?: Proposal[]; approvals?: Record<number, RunAction[]> }) {
      conversations.push(...(start.conversations ?? []));
      proposals.push(...(start.proposals ?? []));
      for (const [run, list] of Object.entries(start.approvals ?? {})) approvals.set(Number(run), list);
      const all = conversations.flatMap((c) => c.list);
      messages = Math.max(messages, ...all.map((m) => m.id));
      runs = Math.max(runs, ...all.map((m) => m.run));
    },
    answering(conversation: number) {
      return find(conversation)?.list.findLast((m) => m.outcome === null)!;
    },
    part(conversation: number, part: Part) {
      const m = this.answering(conversation);
      const at = Date.now();
      m.harnessAt ??= at;
      m.parts.push({ at, part });
      emit({ id: `message part:${m.id}:${m.parts.length - 1}`, type: "message part", at, data: { conversation, message: m.id, run: m.run, part } });
    },
    grow(conversation: number, more: string) {
      const m = this.answering(conversation);
      const last = m.parts.at(-1);
      if (last?.part.kind !== "text") return this.part(conversation, { kind: "text", text: more });
      const at = Math.max(Date.now(), last.at + 1);
      Object.assign(last, { at, part: { kind: "text", text: last.part.text + more } });
      emit({ id: `message part:${m.id}:${m.parts.length - 1}`, type: "message part", at, data: { conversation, message: m.id, run: m.run, part: last.part } });
    },
    finish(conversation: number, outcome: Outcome = { kind: "done" }) {
      const m = this.answering(conversation);
      const last = m.parts.findLast((p) => p.part.kind === "text")?.part;
      end(m, outcome, outcome.kind === "done" && last?.kind === "text" ? last.text : null);
    },
    suggest(conversation: number, widget: number, text = "The person said yes: the widget you proposed stands on their canvas now.") {
      const c = find(conversation)!;
      const m: Message = { id: ++messages, run: ++runs, text, suggests: widget, continues: null, sentAt: Date.now(), answer: null, outcome: null, queuedAt: Date.now(), harnessAt: null, endedAt: null, parts: [] };
      c.list.push(m);
      emit({ id: `run started:${m.run}`, type: "run started", at: Date.now(), data: { run: m.run, task: `conversation ${c.id}`, kind: "agent run", trigger: "person" } });
      return m;
    },
    continueAfter(conversation: number, action: string, text = "The action you asked for settled. Read what came of it with get_action, and go on.") {
      const c = find(conversation)!;
      const m: Message = { id: ++messages, run: ++runs, text, suggests: null, continues: action, sentAt: Date.now(), answer: null, outcome: null, queuedAt: Date.now(), harnessAt: null, endedAt: null, parts: [] };
      c.list.push(m);
      emit({ id: `run started:${m.run}`, type: "run started", at: Date.now(), data: { run: m.run, task: `conversation ${c.id}`, kind: "agent run", trigger: "person" } });
      return m;
    },
    queued(run: number, yes = true) {
      if (yes) waiting.push(run);
      else waiting.splice(waiting.indexOf(run), 1);
    },
    approval(a: RunAction) {
      approvals.set(a.run, [...(approvals.get(a.run) ?? []), a]);
      emit({ id: `action waiting:${a.id}`, type: "action waiting", at: Date.now(), data: { action: a.id, run: a.run, account: a.account, operation: a.operation, expiresAt: a.expiresAt } });
    },
    proposal(p: Proposal) {
      proposals.push(p);
      emit({ id: `task proposal made:${p.id}`, type: "task proposal made", at: Date.now(), data: { proposal: p.id, change: p.change, name: p.name, from: p.from } });
    },
  };
  return api;
}
