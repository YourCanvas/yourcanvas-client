import type { Account, Action, Operation, Package } from "@yourcanvas/protocol/contracts/connection-engine";
import type { Harness, Result } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { Flow, ListStep, Run, Step, StepEach, Task } from "../lib/types.ts";
import { listStepWords } from "./list-words.ts";
import { fieldWords, isFlat, rowOf, shownRead, type How, type Shown } from "./run-result.ts";
import { capital, HARNESS_NAMES, idWords } from "./words.ts";
import type { Outcome } from "@yourcanvas/protocol/codes";
import { outcomeSentence, UNKNOWN } from "./code-words.ts";
import type { Lang } from "./intro/language.ts";
import { resolveSettings, type TaskSetting } from "@yourcanvas/protocol/widget/settings";

export interface StepLine {
  id: string;
  n: number;
  what: string;
  how: string;
  action: boolean;
}

const WORDS = {
  en: {
    and: "and", on: "on", yes: "yes", no: "no", none: "none", oneOfYours: "one of your accounts", anotherSite: "another site",
    values: (n: number) => `(${n} ${n === 1 ? "value" : "values"})`, fields: (n: number) => `(${n} fields)`,
    whose: (f: string, c: string) => ` whose ${f} ${c}`, is: (v: string) => `is ${v}`, has: (v: string) => `has ${v}`,
    above: (n: number) => `is above ${n}`, below: (n: number) => `is below ${n}`,
    byDate: (f: string, desc: boolean) => `, the ${desc ? "newest" : "oldest"} by ${f}`,
    by: (f: string, most: string) => ` with the ${most} ${f}`,
    most: { desc: "most", asc: "fewest", high: "highest", low: "lowest" },
    one: (item: string, plural: string, first: boolean) => `For the ${first ? "first " : ""}${item}`,
    each: (n: number, plural: string, first: boolean) => `For each of the ${first ? "first " : ""}${n} ${plural}`,
    eachOf: (label: string) => `Once for each in “${label}”`,
    ofStep: (n: number) => ` of step ${n}`,
    its: (path: string, field: string) => `its ${path} as ${field}`,
    from: (path: string, n: number, field: string) => `the ${path} from step ${n} as ${field}`,
    with: (inputs: string) => `With ${inputs}.`,
    quote: (s: string) => `“${s}”`,
    flowEach: (field: string, item: string, title: string) => `the ${field} of each ${item} in ${title}`,
    flowFrom: (field: string, title: string) => `the ${field} from ${title}`,
    into: (input: string, title: string) => `the ${input} for ${title}`,
    flow: (from: string, what: string, where: string, into: string) => `What your assistant reads on ${from} (${what}) is sent to ${where} as ${into}.`,
    question: (harness: string | undefined, prompt: string) => `Then ${harness ?? "your assistant"} answers over what the steps read: “${prompt}”`,
    done: "Approved and done.",
    item: (n: string) => `Item ${n}`,
    skipped: (n: number, of: number) => `${n} of ${of} skipped`,
    summary: (steps: number, woken: number | undefined) =>
      `A fixed run of ${steps} ${steps === 1 ? "step" : "steps"}${woken === undefined ? "" : `, woken by ${woken} ${woken === 1 ? "item" : "items"} of the check`}.`,
  },
  nl: {
    and: "en", on: "op", yes: "ja", no: "nee", none: "geen", oneOfYours: "een van je accounts", anotherSite: "een andere site",
    values: (n: number) => `(${n} ${n === 1 ? "waarde" : "waarden"})`, fields: (n: number) => `(${n} ${n === 1 ? "veld" : "velden"})`,
    whose: (f: string, c: string) => ` waarvan ${f} ${c}`, is: (v: string) => `${v} is`, has: (v: string) => `${v} bevat`,
    above: (n: number) => `boven ${n} is`, below: (n: number) => `onder ${n} is`,
    byDate: (f: string, desc: boolean) => `, de ${desc ? "nieuwste" : "oudste"} op ${f}`,
    by: (f: string, most: string) => ` met de ${most} ${f}`,
    most: { desc: "meeste", asc: "minste", high: "hoogste", low: "laagste" },
    one: (item: string, plural: string, first: boolean) => (first ? `Voor de eerste van de ${plural}` : `Voor 1 van de ${plural}`),
    each: (n: number, plural: string, first: boolean) => `Voor elk van de ${first ? "eerste " : ""}${n} ${plural}`,
    eachOf: (label: string) => `Eén keer voor elk in “${label}”`,
    ofStep: (n: number) => ` van stap ${n}`,
    its: (path: string, field: string) => `de ${path} ervan als ${field}`,
    from: (path: string, n: number, field: string) => `de ${path} uit stap ${n} als ${field}`,
    with: (inputs: string) => `Met ${inputs}.`,
    quote: (s: string) => `“${s}”`,
    flowEach: (field: string, item: string, title: string) => `de ${field} van ieder ${item} in ${title}`,
    flowFrom: (field: string, title: string) => `de ${field} uit ${title}`,
    into: (input: string, title: string) => `de ${input} voor ${title}`,
    flow: (from: string, what: string, where: string, into: string) => `Wat je assistent leest op ${from} (${what}) gaat naar ${where} als ${into}.`,
    question: (harness: string | undefined, prompt: string) => `Daarna beantwoordt ${harness ?? "je assistent"} met wat de stappen lazen: “${prompt}”`,
    done: "Goedgekeurd en gedaan.",
    item: (n: string) => `Item ${n}`,
    skipped: (n: number, of: number) => `${n} van ${of} overgeslagen`,
    summary: (steps: number, woken: number | undefined) =>
      `Een vaste reeks van ${steps} ${steps === 1 ? "stap" : "stappen"}${woken === undefined ? "" : `, gestart doordat de controle ${woken} ${woken === 1 ? "item" : "items"} vond`}.`,
  },
} satisfies Record<Lang, unknown>;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const listed = (parts: string[], and: string) => (parts.length < 2 ? parts.join("") : `${parts.slice(0, -1).join(", ")}, ${and} ${parts.at(-1)}`);
const single = (plural: string) => (/ies$/.test(plural) ? plural.replace(/ies$/, "y") : plural.replace(/s$/, ""));
const pathWords = (path: string) => path.split(".").map((p) => lower(fieldWords(p))).join(" ");
const isDateField = (field: string) => /(At|_at|date|Date|time|Time|^created|^updated|^posted|^sent|^received)$/.test(field.split(".").at(-1) ?? "");

export const stepsOf = (task: Task | undefined): Array<Step | ListStep> | undefined => {
  const steps = (task?.what as { steps?: unknown } | undefined)?.steps;
  return Array.isArray(steps) && task?.kind !== "agent run" ? resolveSettings(steps as Array<Step | ListStep>, (task as { settings?: Record<string, TaskSetting> }).settings) : undefined;
};
export const isListStep = (step: Step | ListStep): step is ListStep => Object.hasOwn(step, "list");

const accountOf = (accounts: Account[], id: string) => accounts.find((a) => a.id === id);
const operationOf = (accounts: Account[], operations: Operation[], account: string, id: string) =>
  operations.find((o) => o.source === accountOf(accounts, account)?.source && o.id === id);
const titleWords = (accounts: Account[], operations: Operation[], account: string, id: string) => operationOf(accounts, operations, account, id)?.title ?? idWords(id);
type Words = (typeof WORDS)[Lang];

function inputName(operation: Operation | undefined, key: string): string {
  const title = (operation?.input?.properties as Record<string, { title?: unknown }> | undefined)?.[key]?.title;
  return typeof title === "string" ? lower(title) : lower(fieldWords(key));
}

function literalWords(v: unknown, w: Words): string {
  if (typeof v === "string") return w.quote(v.length > 60 ? `${(/\s/.test(v[60]!) ? v.slice(0, 60) : v.slice(0, 60).replace(/\s+\S*$/, "")).trimEnd()}…` : v);
  if (typeof v === "boolean") return v ? w.yes : w.no;
  if (typeof v === "number") return String(v);
  if (v === null) return w.none;
  if (Array.isArray(v)) return w.values(v.length);
  return w.fields(Object.keys(v as object).length);
}

const isReference = (v: unknown): v is { $from: string; path: string } | { $item: string } =>
  isObject(v) && (("$from" in v && "path" in v && Object.keys(v).length === 2) || ("$item" in v && Object.keys(v).length === 1));

function inputEntries(input: Record<string, unknown>, at = ""): [string, unknown][] {
  return Object.entries(input).flatMap(([k, v]) => (isObject(v) && !isReference(v) && Object.keys(v).length ? inputEntries(v, `${at}${k}.`) : [[`${at}${k}`, v] as [string, unknown]]));
}

function eachWords(given: StepEach, steps: Array<Step | ListStep>, w: Words, settings?: Task["settings"]): string {
  if ("$setting" in given) return w.eachOf(settings?.[given.$setting]?.label ?? idWords(given.$setting));
  const each = given;
  const from = steps.findIndex((s) => s.id === each.$from) + 1;
  const plural = lower(fieldWords(each.items.split(".").at(-1) ?? "items"));
  const where = each.where ? w.whose(pathWords(each.where.field),
    "equals" in each.where ? w.is(literalWords(each.where.equals, w).replace(/^“|”$/g, ""))
      : each.where.contains !== undefined ? w.has(literalWords(each.where.contains, w))
        : each.where.above !== undefined ? w.above(each.where.above) : w.below(each.where.below!)) : "";
  let order = "";
  if (each.orderBy) {
    const field = pathWords(each.orderBy.field);
    const desc = each.orderBy.dir === "desc";
    order = isDateField(each.orderBy.field) ? w.byDate(field, desc)
      : `${where ? "," : ""}${w.by(field, /s$/.test(field) ? (desc ? w.most.desc : w.most.asc) : desc ? w.most.high : w.most.low)}`;
  }
  const first = !each.orderBy;
  const head = each.limit === 1 ? w.one(single(plural), plural, first) : w.each(each.limit, plural, first);
  return `${head}${w.ofStep(from)}${where}${order}`;
}

export function stepLines(task: Task, accounts: Account[], operations: Operation[], lang: Lang = "en"): StepLine[] {
  const steps = stepsOf(task) ?? [];
  const w = WORDS[lang];
  return steps.map((step, i) => {
    if (isListStep(step)) return { id: step.id, n: i + 1, ...listStepWords(step, steps, lang), action: false };
    const operation = operationOf(accounts, operations, step.account, step.operation);
    const name = accountOf(accounts, step.account)?.name ?? w.oneOfYours;
    const inputs = inputEntries(step.input ?? {}).map(([key, v]) => {
      const field = inputName(operation, key);
      if (isReference(v) && "$item" in v) return w.its(pathWords(v.$item), field);
      if (isReference(v) && "$from" in v) return w.from(pathWords(v.path), steps.findIndex((s) => s.id === v.$from) + 1, field);
      return `${field} ${literalWords(v, w)}`;
    });
    const how = [step.each ? `${eachWords(step.each, steps, w, task.settings)}.` : "", inputs.length ? w.with(listed(inputs, w.and)) : ""].filter(Boolean).join(" ");
    return { id: step.id, n: i + 1, what: `${titleWords(accounts, operations, step.account, step.operation)} ${w.on} ${name}`, how, action: operation?.effect === "action" };
  });
}

export function questionLine(task: Task, lang: Lang = "en", harness?: Harness | null): string | undefined {
  const what = task.what as { prompt?: unknown };
  if (task.kind !== "one question" || typeof what.prompt !== "string") return undefined;
  return WORDS[lang].question(harness ? HARNESS_NAMES[harness] : undefined, what.prompt);
}

export function flowWords(flow: Flow, accounts: Account[], operations: Operation[], packages: Package[], lang: Lang = "en"): string {
  const w = WORDS[lang];
  const from = accountOf(accounts, flow.from.account);
  const to = accountOf(accounts, flow.to.account);
  const site = packages.find((p) => p.id === to?.source)?.name;
  const [list, field] = flow.from.path.includes("[].") ? flow.from.path.split(/\[\]\.(?=[^[]*$)/) as [string, string] : [undefined, flow.from.path];
  const title = w.quote(titleWords(accounts, operations, flow.from.account, flow.from.operation));
  const what = list ? w.flowEach(pathWords(field), single(lower(fieldWords(list.split(/[.[\]]+/).filter(Boolean).at(-1)!))), title) : w.flowFrom(pathWords(field), title);
  const into = w.into(flow.to.input.split(".").map((k) => inputName(operationOf(accounts, operations, flow.to.account, flow.to.operation), k)).join(" "), w.quote(titleWords(accounts, operations, flow.to.account, flow.to.operation)));
  const where = site ? `${site}${to && to.name !== site ? ` (${to.name})` : ""}` : w.anotherSite;
  return w.flow(from?.name ?? w.oneOfYours, what, where, into);
}

const key = (f: Flow) => JSON.stringify([f.from.account, f.from.operation, f.from.path, f.to.account, f.to.operation, f.to.input]);
export const sameFlows = (a: Flow[], b: Flow[]) => JSON.stringify(a.map(key).sort()) === JSON.stringify(b.map(key).sort());

export function waitingApproval(run: Pick<Run, "outcome" | "approvals">, actions?: Pick<Action, "id" | "status">[], now = Date.now()) {
  if (run.outcome !== null) return undefined;
  return run.approvals.find((a) => {
    const s = actions?.find((x) => x.id === a.id)?.status ?? a.status;
    return s === "asking" || (s === "pending" && a.expiresAt > now);
  });
}

export interface ItemShown {
  label: string;
  output: Shown | null;
  done?: string;
}

export interface StepShown {
  line: StepLine;
  output?: Shown | null;
  done?: string;
  groups?: ItemShown[];
  skipped?: { words: string; items: { label: string; reason: string }[] };
}

function receiptShown(receipt: unknown, how: How): Shown | null {
  if (receipt === null || receipt === undefined) return null;
  const shown = shownRead(receipt, how);
  return shown.kind === "fields" && shown.fields.length === 0 ? null : shown;
}

const reasonWords = (reason: unknown, lang: Lang) => (isObject(reason) && typeof reason.kind === "string" ? outcomeSentence(reason as Outcome, lang) : UNKNOWN[lang]);

const at = (value: unknown, path: string): unknown =>
  path.split(".").reduce<unknown>((v, k) => (isObject(v) && Object.hasOwn(v, k) ? v[k] : undefined), value);

export function runSummary(result: Result, lang: Lang = "en"): string | undefined {
  const json = result.json as { steps?: unknown; woken?: unknown } | null | undefined;
  if (!isObject(json?.steps)) return undefined;
  return WORDS[lang].summary(Object.keys(json.steps).length, Array.isArray(json.woken) ? json.woken.length : undefined);
}

export function stepResults(result: Result, task: Task | undefined, accounts: Account[], operations: Operation[], how: How = {}): StepShown[] | undefined {
  const json = result.json as { steps?: unknown; skipped?: unknown } | null | undefined;
  if (task?.kind !== "fixed run" || !isObject(json?.steps)) return undefined;
  const outputs = json.steps;
  const skippedAll = isObject(json.skipped) ? json.skipped : {};
  const lang = how.lang ?? "en";
  const w = WORDS[lang];
  const lines = stepLines(task, accounts, operations, lang);
  const steps = stepsOf(task) ?? [];
  const ids = [...lines.map((l) => l.id).filter((id) => Object.hasOwn(outputs, id)), ...Object.keys(outputs).filter((id) => !lines.some((l) => l.id === id))];
  return ids.map((id) => {
    const line = lines.find((l) => l.id === id) ?? { id, n: 0, what: idWords(id), how: "", action: false };
    const found = steps.find((s) => s.id === id);
    const step = found && !isListStep(found) ? found : undefined;
    const output = outputs[id];
    if (!step?.each || !Array.isArray(output)) {
      return line.action ? { line, output: receiptShown(output, how), done: w.done } : { line, output: shownRead(output, how) };
    }
    const each = step.each;
    const list = "$from" in each ? at(outputs[each.$from], each.items) : undefined;
    const label = (item: unknown) => {
      if ("$setting" in each) return String(item);
      const items = Array.isArray(list) ? list : [];
      const found = items.find((x) => isObject(x) && x.id === item) ?? (typeof item === "number" ? items[item] : undefined);
      const lead = isFlat(found) ? rowOf(found, how).lead : "";
      return lead || w.item(typeof item === "number" ? String(item + 1) : String(item));
    };
    const groups = output.map((x: { item?: unknown; output?: unknown }) => line.action
      ? { label: label(x?.item), output: receiptShown(x?.output, how), done: w.done }
      : { label: label(x?.item), output: shownRead(x?.output, how) });
    const skipped = Array.isArray(skippedAll[id]) ? (skippedAll[id] as { item?: unknown; reason?: unknown }[]) : [];
    if (!skipped.length) return { line, groups };
    const of = w.skipped(skipped.length, skipped.length + output.length);
    const reasons = skipped.map((s) => reasonWords(s?.reason, lang));
    return { line, groups, skipped: skipped.length === 1
      ? { words: `${of}. ${reasons[0]}`, items: [] }
      : { words: `${of}:`, items: skipped.map((s, i) => ({ label: label(s?.item), reason: capital(reasons[i]!) })) } };
  });
}
