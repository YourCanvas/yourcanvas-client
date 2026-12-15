import type { Assistant, Last, Paused, Result, Running, Waiting } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { Outcome } from "@yourcanvas/protocol/codes";
import type { Flow, Run, Step, Task } from "../../lib/types.ts";
import { resolveSettings, settingValueWrong, type TaskSetting } from "@yourcanvas/protocol/widget/settings";
import { listed } from "@yourcanvas/protocol/widget/lists";
import type { ListStep } from "@yourcanvas/protocol/widget/tasks";

const stepsOf = (task: Task): Step[] => resolveSettings((task.what as { steps?: Step[] }).steps ?? [], (task as { settings?: Record<string, TaskSetting> }).settings);

function outputsOf(task: Task, read: ((account: string, operation: string, input: Record<string, unknown>) => Record<string, unknown> | undefined) | undefined): Record<string, unknown> {
  const outputs = new Map<string, unknown>();
  for (const s of stepsOf(task)) {
    if ("list" in s) {
      try {
        outputs.set(s.id, listed(s as unknown as ListStep, outputs, { now: Date.now(), timeZone: "UTC" }));
      } catch {
        outputs.set(s.id, null);
      }
    } else outputs.set(s.id, read?.(s.account, s.operation, s.input ?? {}) ?? null);
  }
  return Object.fromEntries(outputs);
}

type Answer = [number, unknown];
const refused = (detail: string): Answer => [409, { error: detail, kind: "refused" }];
const noTask = (task: string): Answer => [404, { code: "no such task", task, kind: "not found" }];
const WELL: Outcome["kind"][] = ["done", "nothing new", "first look", "waiting for you", "cancelled"];

const isReference = (v: unknown): v is { $from: string; path: string } | { $item: string } =>
  typeof v === "object" && v !== null && !Array.isArray(v) && ("$from" in v || "$item" in v);
function references(input: unknown, at = ""): { at: string; ref: { $from: string; path: string } | { $item: string } }[] {
  if (isReference(input)) return [{ at, ref: input }];
  if (typeof input !== "object" || input === null) return [];
  return Object.entries(input).flatMap(([k, v]) => references(v, at ? `${at}.${k}` : k));
}

export function flowsOf(task: Task): Flow[] {
  const steps = (task.what as { steps?: Step[] }).steps;
  if (task.kind === "agent run" || !Array.isArray(steps)) return [];
  const flows = new Map<string, Flow>();
  for (const step of steps) {
    for (const { at, ref } of references(step.input ?? {})) {
      if ("$item" in ref && step.each && !("$from" in step.each)) continue;
      const each = step.each as { $from: string; items: string } | undefined;
      const from = steps.find((s) => s.id === ("$item" in ref ? each!.$from : ref.$from));
      if (!from || from.account === step.account) continue;
      const path = "$item" in ref ? `${each!.items}[].${ref.$item}` : ref.path;
      const flow = { from: { account: from.account, operation: from.operation, path }, to: { account: step.account, operation: step.operation, input: at } };
      flows.set(JSON.stringify(flow), flow);
    }
  }
  return [...flows.values()];
}

const same = (a: Flow[], b: Flow[]) => JSON.stringify(a.map((f) => JSON.stringify(f)).sort()) === JSON.stringify(b.map((f) => JSON.stringify(f)).sort());

export function unaccepted(task: Task, given: Flow[] | undefined, before?: Task): Answer | undefined {
  const flows = flowsOf(task);
  if (given !== undefined) return same(given, flows) ? undefined : refused(`The flows you accepted are not this task's. ${flows.length ? "Its flows differ." : "It has none."}`);
  if (flows.length && !(before && same(flows, flowsOf(before)))) return refused("This task takes what it reads on one account to another. It is saved or run only with these flows accepted.");
  return undefined;
}

export const logged = (): Omit<Run, "id" | "task" | "kind"> => ({
  trigger: "schedule", startedAt: Date.now() - 60_000, endedAt: null, outcome: null, operations: [], approvals: [], lessShielded: [], turns: null, queuedAt: null,
  harnessAt: null, notesChanged: false, resultSet: false, addresses: [], toolsLeft: [], check: null, dueAt: null, missed: 0, dueTimes: 0, harness: null,
  switchedFrom: null, model: null, effort: null, answeredBy: null, effortSent: null, queued: null, limitNearly: null,
});

export function standInTasks({ read, pinOf = () => null, linesOf = (run) => [`run ${run.id}`] }: {
  read?: (account: string, operation: string, input: Record<string, unknown>) => Record<string, unknown> | undefined;
  pinOf?: (name: string) => Assistant | null;
  linesOf?: (run: Run) => string[];
} = {}) {
  const tasks = new Map<string, Task>();
  const nexts = new Map<string, number | null>();
  const notes = new Map<string, string>();
  const runs: Run[] = [];
  const results = new Map<string, Result>();
  const saved: { command: string; task: Task; flows?: Flow[] }[] = [];

  const stateOf = (t: Task): { last: Last; running: Running; waiting: Waiting; paused: Paused } => {
    const mine = runs.filter((r) => r.task === t.name).sort((a, b) => b.id - a.id);
    const ended = mine.find((r) => r.outcome !== null);
    const going = mine.find((r) => r.outcome === null);
    const pending = going?.approvals.find((a) => a.status === "pending");
    return {
      last: ended ? { run: ended.id, at: ended.endedAt ?? ended.startedAt, outcome: ended.outcome!, ok: WELL.includes(ended.outcome!.kind) } : null,
      running: going ? going.id : null,
      waiting: going && pending ? { for: "approval", run: going.id, action: pending.id } : null,
      paused: t.on === false ? "by hand" : null,
    };
  };
  const save = (command: string, input: { task: Task; flows?: Flow[] }): Answer => {
    const task = input.task;
    if (!task || typeof task.name !== "string" || !task.name) return [422, { error: "The task has no name.", kind: "invalid" }];
    const before = tasks.get(task.name);
    if (command === "task.add" && before) return [409, { code: "task exists", task: task.name, kind: "refused" }];
    if (command === "task.edit" && !before) return noTask(task.name);
    const no = unaccepted(task, input.flows, before);
    if (no) return no;
    tasks.set(task.name, task);
    saved.push({ command, task, ...(input.flows ? { flows: input.flows } : {}) });
    return [200, { name: task.name, next: null }];
  };

  const withValues = (name: string, values: unknown): { task: Task } | { refused: Answer } => {
    const t = tasks.get(name);
    if (!t) return { refused: noTask(name) };
    const settings = (t as { settings?: Record<string, TaskSetting> }).settings ?? {};
    if (typeof values !== "object" || values === null || Array.isArray(values)) return { refused: [422, { error: "values is an object of settings by their names.", kind: "invalid" }] };
    const next = structuredClone(settings);
    for (const [id, value] of Object.entries(values)) {
      if (!Object.hasOwn(settings, id)) return { refused: [422, { error: `The task ${JSON.stringify(name)} has no setting ${JSON.stringify(id)}.`, kind: "invalid" }] };
      const wrong = settingValueWrong(settings[id]!, value);
      if (wrong) return { refused: [422, { error: `values.${id} ${wrong}.`, kind: "invalid" }] };
      next[id] = { ...settings[id]!, value: value as TaskSetting["value"] };
    }
    return { task: { ...t, settings: next } as Task };
  };
  const settingsSaved: { name: string; values: Record<string, unknown> }[] = [];
  const ran: string[] = [];
  const removed: string[] = [];
  const failing = new Map<string, Outcome>();
  let runIds = 900;
  const runNow = (task: Task, trigger: Run["trigger"]): { run: Run; ok: boolean } => {
    const id = ++runIds;
    const outcome: Outcome = failing.get(task.name) ?? { kind: "done" };
    const ok = !failing.has(task.name);
    const steps = stepsOf(task);
    const json = { steps: outputsOf(task, read) };
    const run: Run = { ...logged(), id, task: task.name, trigger, kind: task.kind, startedAt: Date.now(), endedAt: Date.now() + 1200, outcome,
      operations: steps.filter((s) => !Object.hasOwn(s, "list")).map((s) => ({ account: s.account, operation: s.operation, outcome: ok ? "verified" : "failed" })), approvals: [],
      lessShielded: [], turns: null, queuedAt: null, harnessAt: null, notesChanged: false, resultSet: ok };
    runs.push(run);
    if (ok) results.set(task.name, { task: task.name, run: id, at: run.startedAt, markdown: `A fixed run of ${steps.length} step${steps.length === 1 ? "" : "s"}`, json });
    return { run, ok };
  };
  return {
    outputs: (task: Task) => ({ steps: outputsOf(task, read) }),
    withValues,
    settingsSaved,
    saved,
    ran,
    removed,
    failing,
    tasks,
    resultOf: (name: string) => results.get(name),
    running: (name: string) => runs.some((r) => r.task === name && r.outcome === null),
    off(name: string): boolean {
      const t = tasks.get(name);
      if (!t || t.on === false) return false;
      t.on = false;
      return true;
    },
    add(task: Task, more: { runs?: Partial<Run>[]; result?: Omit<Result, "task">; next?: number | null; notes?: string } = {}) {
      tasks.set(task.name, task);
      if (more.next !== undefined) nexts.set(task.name, more.next);
      if (more.notes !== undefined) notes.set(task.name, more.notes);
      for (const r of more.runs ?? []) {
        runs.push({ ...logged(), id: 0, task: task.name, kind: task.kind, ...r } as Run);
      }
      if (more.result) results.set(task.name, { task: task.name, ...more.result });
    },
    log(run: Partial<Run> & Pick<Run, "id" | "task">) {
      runs.push({ ...logged(), kind: "fixed run", ...run } as Run);
    },
    handle(command: string, input: Record<string, any>): Answer | undefined {
      switch (command) {
        case "task.list": return [200, { tasks: [...tasks.values()].map((t) => ({ name: t.name, kind: t.kind, when: t.when, on: t.on ?? true, pin: pinOf(t.name), next: nexts.get(t.name) ?? null, ...stateOf(t) })) }];
        case "task.get": {
          const t = tasks.get(input.name);
          const next = t && nexts.has(t.name) ? nexts.get(t.name)! : t && t.when !== "by hand" && t.on !== false ? Date.now() + 3_600_000 : null;
          return t ? [200, { task: t, pin: pinOf(t.name), flows: flowsOf(t), next, ...stateOf(t) }] : noTask(input.name);
        }
        case "task.on": case "task.off": {
          const t = tasks.get(input.name);
          if (!t) return noTask(input.name);
          const already = (t.on ?? true) === (command === "task.on");
          t.on = command === "task.on";
          return [200, command === "task.on" ? { name: t.name, already, next: null } : { name: t.name }];
        }
        case "task.flows": return input.task && typeof input.task === "object" ? [200, { flows: flowsOf(input.task) }] : [422, { error: "This is no task.", kind: "invalid" }];
        case "task.add": case "task.edit": return save(command, input as { task: Task; flows?: Flow[] });
        case "run.list": return [200, { runs: runs.filter((r) => r.task === input.task).sort((a, b) => b.id - a.id).slice(0, input.limit ?? 20), more: false }];
        case "run.get": {
          const run = runs.find((r) => r.id === input.id);
          return run ? [200, { run, lines: linesOf(run), result: null }] : undefined;
        }
        case "result.get": {
          const r = results.get(input.task);
          return r ? [200, r] : [404, { error: "This task has no result yet.", kind: "not found" }];
        }
        case "notes.get": return [200, { task: input.task, text: notes.get(input.task) ?? "" }];
        case "task.settings": {
          const t = tasks.get(input.name);
          if (!t) return noTask(input.name);
          if (runs.some((r) => r.task === t.name && r.outcome === null)) return [409, { code: "task running", task: t.name, kind: "refused" }];
          const made = withValues(input.name, input.values);
          if ("refused" in made) return made.refused;
          tasks.set(t.name, made.task);
          settingsSaved.push({ name: t.name, values: input.values });
          runNow(made.task, "person");
          return [200, { name: t.name, next: null }];
        }
        case "task.run": {
          const task = tasks.get(input.name);
          if (!task) return noTask(input.name);
          ran.push(input.name);
          const { run, ok } = runNow(task, "person");
          return [200, input.started ? { run: run.id } : { run: run.id, task: input.name, outcome: run.outcome, ok, resultSet: ok }];
        }
        case "run.cancel": {
          const run = runs.find((r) => r.id === input.id);
          if (!run) return [404, { error: `There is no run ${input.id}.`, kind: "not found" }];
          if (run.outcome !== null) return refused(`Run ${run.id} has ended already.`);
          Object.assign(run, { outcome: { kind: "cancelled" }, endedAt: Date.now() });
          return [200, { run: run.id, outcome: { kind: "cancelled" } }];
        }
        case "task.remove": {
          if (!tasks.has(input.name)) return noTask(input.name);
          tasks.delete(input.name);
          results.delete(input.name);
          removed.push(input.name);
          return [200, { name: input.name }];
        }
        case "queue": {
          const going = runs.filter((r) => r.outcome === null);
          return going.length ? [200, { running: going.map((r) => ({ run: r.id, task: r.task, kind: r.kind, harness: r.harness ?? null, startedAt: r.startedAt, queuedAt: null })), waiting: [] }] : undefined;
        }
      }
      return undefined;
    },
  };
}
