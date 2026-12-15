import { canonical } from "@yourcanvas/protocol/canonical";
import type { Client } from "../../lib/client.ts";
import { FrontDoorError } from "../../lib/errors.ts";
import type { Account, Catalogue, Operation, Package, ReadResult } from "@yourcanvas/protocol/contracts/connection-engine";
import type { WidgetDerived } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { Lang } from "../intro/language.ts";
import { bringSource as bring } from "../sources/catalogue.ts";
import { message } from "../words.ts";
import type { Answer, Place as FoundPlace } from "@yourcanvas/protocol/widget";
import { hostOf, inputOf, isRead, readsOf, settingsOf, type WidgetFile } from "./widgets.ts";
import type { SettingValue } from "@yourcanvas/protocol/widget/settings";

const defaultsOf = (file: WidgetFile): Record<string, SettingValue> =>
  Object.fromEntries(Object.entries(file.settings ?? {}).flatMap(([id, s]) => (s.default === undefined ? [] : [[id, s.default]])));
import type { ReadStep } from "@yourcanvas/protocol/widget";
import { IDEAS_WORDS } from "./words.ts";
import type { Outcome } from "@yourcanvas/protocol/codes";

export type StepKey = "source" | "connect" | "account" | "test" | "make" | "replace" | "run";
export type StepState = "waiting" | "doing" | "done" | "failed";
export interface Step {
  key: StepKey;
  source?: string;
  slot?: string;
  step?: number;
}
export interface Progress extends Step {
  state: StepState;
}

interface Known {
  packages: Package[];
  accounts: Account[];
  operations: Operation[];
  signedIn: (a: Account) => boolean;
}

export async function knownNow(client: Client, lang: string, signedIn: Known["signedIn"]): Promise<Known> {
  const q = `?language=${encodeURIComponent(lang)}`;
  const [packages, accounts, operations] = await Promise.all([
    client.engine<Package[]>("GET", `/packages${q}`), client.engine<Account[]>("GET", `/accounts${q}`), client.engine<Operation[]>("GET", `/operations${q}`),
  ]);
  return { packages, accounts, operations, signedIn };
}

export interface Made {
  task: string;
  tile: number;
  placement?: number;
}

export class Stopped extends Error {
  readonly kept: string[];
  readonly made: Made | undefined;
  constructor(why: string, kept: string[] = [], made?: Made) {
    super(why);
    this.kept = kept;
    this.made = made;
  }
}

function readWhy(result: ReadResult, lang: Lang): string {
  const w = IDEAS_WORDS[lang];
  const reason = result.reason ? w.reasons[result.reason] : undefined;
  if (result.reason === "moved" && result.detail) return `${reason} (${result.detail})`;
  return reason ?? (result.reason ? `${w.failedRead} (${result.reason})` : w.failedRead);
}

const connectionOf = (accounts: Account[], source: string, settings: Record<string, unknown>) =>
  accounts.find((a) => a.source === source && canonical(a.settings ?? {}) === canonical(settings));

async function connect(client: Client, source: string, settings: Record<string, unknown>): Promise<{ account: Account; made: boolean }> {
  const address = Object.values(settings).find((v): v is string => typeof v === "string" && v.startsWith("https://"));
  try {
    return { account: await client.engine<Account>("POST", "/accounts", { source, ...(address ? { name: hostOf(address) } : {}), settings }), made: true };
  } catch (error) {
    const named = error instanceof FrontDoorError && error.coded?.code === "account exists" ? (error.coded as { account?: unknown }).account : undefined;
    const listed = await client.engine<Account[]>("GET", "/accounts").catch(() => []);
    const there = typeof named === "string" ? listed.find((a) => a.id === named) : connectionOf(listed, source, settings);
    if (there) return { account: there, made: false };
    throw error;
  }
}

const isOn = (operations: Operation[], source: string, read: string, account: string) =>
  operations.some((o) => o.source === source && o.id === read && o.on?.includes(account));

const lastFailed = (operations: Operation[], source: string, read: string, account: string) =>
  operations.some((o) => o.source === source && o.id === read && o.test?.[account]?.outcome === "failed");

/**
 * `place.lookup`'s `language`: Photon offers English, German and French; in another the names come as each place
 * writes its own.
 */
const LOOKUP_LANGUAGES: string[] = ["en", "de", "fr"];

export async function lookUpPlace(client: Client, name: string, lang: Lang): Promise<{ places: FoundPlace[]; added?: string }> {
  const q = `?language=${encodeURIComponent(lang)}`;
  const added = (await client.engine<Package[]>("GET", `/packages${q}`)).some((p) => p.id === "places") ? undefined : await bring(client, "places", lang);
  try {
    const account = connectionOf(await client.engine<Account[]>("GET", "/accounts"), "places", {}) ?? (await connect(client, "places", {})).account;
    const { result } = await client.engine<{ result: ReadResult }>("POST", "/tryouts", { account: account.id, operation: "place.lookup", input: { name: name.trim(), ...(LOOKUP_LANGUAGES.includes(lang) ? { language: lang } : {}) }, lookup: true });
    if (result.outcome !== "verified") throw new Stopped(readWhy(result, lang), added ? [added] : []);
    const places = ((result.output as { places?: FoundPlace[] } | undefined)?.places ?? []).slice(0, 5);
    return { places: places.map(({ name, region, country, latitude, longitude }) => ({ name, region, country, latitude, longitude })), ...(added ? { added } : {}) };
  } catch (error) {
    throw error instanceof Stopped ? error : new Stopped(message(error), added ? [added] : []);
  }
}

const attempts = new Map<string, string>();
const newAttempt = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

export interface Plan {
  file: WidgetFile;
  derived: WidgetDerived;
  answers: Record<string, Answer>;
  settings?: Record<string, SettingValue>;
  lang: Lang;
  chosen: Record<string, string>;
  chosenSource?: Record<string, string>;
  canvas: { id: number; name: string };
  timeZone: string;
  replaces?: number;
  made?: Made;
}

const signsIn = (plan: Plan, source: string) => plan.derived.sources.find((s) => s.id === source)?.signIn === true;

const matchingSources = (plan: Plan, slot: string): string[] => {
  const entry = plan.derived.sources.find((s) => s.id === slot);
  return entry?.matching?.length ? entry.matching : [slot];
};

const accountSource = (a: Account): string => a.entry ?? a.source;

const entryAccount = (known: Known, source: string) => known.accounts.find((a) => a.entry === source);

function accountFor(plan: Plan, known: Known, source: string): Account | undefined {
  const allowed = matchingSources(plan, source);
  if (plan.chosen[source]) {
    const chosen = known.accounts.find((a) => allowed.includes(accountSource(a)) && a.id === plan.chosen[source]);
    if (chosen) {
      if (chosen.entry || !signsIn(plan, source)) return chosen;
      return known.signedIn(chosen) ? chosen : undefined;
    }
  }
  if (!signsIn(plan, source)) {
    for (const id of allowed) {
      const entry = entryAccount(known, id);
      if (entry) return entry;
    }
    return connectionOf(known.accounts, allowed[0]!, settingsOf(plan.file, plan.answers, source));
  }
  return known.accounts.find((a) => allowed.includes(accountSource(a)) && (a.entry !== undefined || known.signedIn(a)));
}

function pickedSource(plan: Plan, known: Known, slot: string): string {
  const existing = accountFor(plan, known, slot);
  if (existing) return accountSource(existing);
  const allowed = matchingSources(plan, slot);
  const picked = plan.chosenSource?.[slot];
  if (picked && allowed.includes(picked)) return picked;
  const anyAccount = known.accounts.find((a) => allowed.includes(accountSource(a)));
  if (anyAccount) return accountSource(anyAccount);
  const added = allowed.find((id) => known.packages.some((p) => p.id === id) || entryAccount(known, id) !== undefined);
  return added ?? allowed[0] ?? slot;
}

const readSources = (file: WidgetFile) => [...new Set(readsOf(file).map((s) => s.source))];

export function stepsOf(plan: Plan, known: Known): Step[] {
  const added = (id: string) => known.packages.some((p) => p.id === id) || entryAccount(known, id) !== undefined;
  const sourcesToBring: string[] = [];
  for (const s of plan.derived.sources) {
    const target = s.any ? pickedSource(plan, known, s.id) : s.id;
    if (!added(target) && !sourcesToBring.includes(target)) sourcesToBring.push(target);
  }
  return [
    ...sourcesToBring.map((source) => ({ key: "source" as const, source })),
    ...(plan.made ? [] : [
      ...readSources(plan.file).filter((s) => !accountFor(plan, known, s)).map((s) => ({
        key: signsIn(plan, s) ? "account" as const : "connect" as const,
        source: pickedSource(plan, known, s),
        slot: s,
      })),
      ...plan.file.steps.flatMap((s, i) => {
        if (!isRead(s)) return [];
        const account = accountFor(plan, known, s.source);
        const opSource = account ? (account.entry ?? account.source) : pickedSource(plan, known, s.source);
        return account && isOn(known.operations, opSource, s.operation, account.id) && !lastFailed(known.operations, opSource, s.operation, account.id) ? []
          : [{ key: "test" as const, source: opSource, step: i }];
      }),
      { key: plan.replaces === undefined ? "make" as const : "replace" as const },
    ]),
    { key: "run" as const },
  ];
}

export async function addWidget(client: Client, known: Known, plan: Plan, on: (progress: Progress[]) => void, signIn: (source: string) => Promise<Account>): Promise<Made> {
  const { file, lang } = plan;
  const w = IDEAS_WORDS[lang];
  const steps = stepsOf(plan, known);
  const progress: Progress[] = steps.map((s) => ({ ...s, state: "waiting" }));
  let at = 0;
  const set = (i: number, state: StepState) => {
    progress[i]!.state = state;
    on(progress.map((p) => ({ ...p })));
  };
  const kept: string[] = [];
  const brought = new Set<string>();
  let made = plan.made;
  let now = known;
  const outputs: Record<string, unknown> = {};
  const accounts: Record<string, Account> = {};

  try {
    for (at = 0; at < steps.length; at++) {
      const step = steps[at]!;
      set(at, "doing");
      if (step.key === "source") {
        const server = (await client.engine<Catalogue>("GET", `/catalogue?language=${encodeURIComponent(lang)}`).catch(() => undefined))?.mcpServers?.find((s) => s.id === step.source);
        if (server) throw new Stopped(w.addServerFirst(server.name));
        kept.push(await bring(client, step.source!, lang));
        brought.add(step.source!);
        if (steps[at + 1]?.key !== "source") now = await knownNow(client, lang, known.signedIn);
      } else if (step.key === "connect") {
        const slot = step.slot ?? step.source!;
        const connected = await connect(client, step.source!, settingsOf(file, plan.answers, slot));
        accounts[slot] = connected.account;
        const own = Object.keys(connected.account.settings ?? {}).length > 0;
        if (connected.made && (own || !brought.has(step.source!))) kept.push(w.switchedOn(own ? connected.account.name : now.packages.find((p) => p.id === step.source)?.name ?? connected.account.name));
      } else if (step.key === "account") {
        const slot = step.slot ?? step.source!;
        const account = await signIn(step.source!);
        accounts[slot] = account;
        kept.push(w.yourAccount(account.name));
      } else if (step.key === "test") {
        const s = file.steps[step.step!] as ReadStep;
        const account = accounts[s.source] ?? accountFor(plan, now, s.source);
        if (!account) throw new Error(w.failedRead);
        const operations = await client.engine<Operation[]>("GET", `/operations?language=${encodeURIComponent(lang)}`);
        const opSource = account.entry ?? account.source;
        if (!isOn(operations, opSource, s.operation, account.id)) {
          const title = operations.find((o) => o.source === opSource && o.id === s.operation)?.title ?? s.operation;
          throw new Stopped(w.readOff(title, account.name));
        }
        const values = { ...defaultsOf(file), ...plan.settings };
        const read = async (text?: string) => {
          const { result } = await client.engine<{ result: ReadResult }>("POST", "/tryouts", { account: account.id, operation: s.operation, input: inputOf(s, outputs, values, text), timeZone: plan.timeZone });
          if (result.outcome !== "verified") throw new Stopped(readWhy(result, lang));
          return result.output;
        };
        if (s.each) {
          const texts = values[s.each.$setting];
          const done: Array<{ item: string; output: unknown }> = [];
          for (const text of (Array.isArray(texts) ? texts : []).slice(0, s.each.limit)) done.push({ item: text, output: await read(text) });
          outputs[s.id] = done;
        } else outputs[s.id] = await read();
      } else if (step.key === "make" || step.key === "replace") {
        const chosen = Object.fromEntries(readSources(file).map((s) => [s, (accounts[s] ?? accountFor(plan, now, s))?.id]));
        const input = { widget: file, answers: plan.answers, ...(file.settings ? { settings: plan.settings ?? {} } : {}), lang, accounts: chosen,
          ...(plan.replaces === undefined ? { canvases: [plan.canvas.id] } : { canvases: [], replaces: plan.replaces }) };
        const of = canonical(JSON.parse(JSON.stringify(input)));
        const attempt = attempts.get(of) ?? newAttempt();
        attempts.set(of, attempt);
        const answer = await client.assistant<{ name: string; tile: number; placements: { id: number }[] }>("widget.make", { ...input, attempt });
        made = { task: answer.name, tile: answer.tile, ...(plan.replaces === undefined ? { placement: answer.placements[0]!.id } : {}) };
        attempts.delete(of);
      } else {
        const ran = await client.assistant<{ ok: boolean; outcome: Outcome }>("task.run", { name: made!.task, quiet: true });
        if (!ran.ok) throw new Stopped(w.firstRun(ran.outcome));
      }
      set(at, "done");
    }
    return made!;
  } catch (error) {
    if (at < steps.length) set(at, "failed");
    throw new Stopped(error instanceof Stopped ? error.message : message(error), [...kept, ...(error instanceof Stopped ? error.kept : [])], made);
  }
}
