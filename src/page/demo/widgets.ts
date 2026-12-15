import inbox from "../../../test/fixtures/widgets/inbox.json" with { type: "json" };
import news from "../../../test/fixtures/widgets/news.json" with { type: "json" };
import subreddit from "../../../test/fixtures/widgets/subreddit.json" with { type: "json" };
import timeline from "../../../test/fixtures/widgets/timeline.json" with { type: "json" };
import weather from "../../../test/fixtures/widgets/weather.json" with { type: "json" };
import schoolHolidays from "../../../test/fixtures/widgets/school-holidays.json" with { type: "json" };
import { canonical } from "@yourcanvas/protocol/canonical";
import type { Account, CatalogueEntry, Operation } from "@yourcanvas/protocol/contracts/connection-engine";
import type { GalleryCheck, WidgetDerived } from "@yourcanvas/protocol/contracts/assistant-engine";
import { filesOf } from "@yourcanvas/protocol/widget/gallery";
import type { Task } from "../../lib/types.ts";
import type { Answer } from "@yourcanvas/protocol/widget";
import { FORMAT, READ_FLOOR } from "@yourcanvas/protocol/widget/format";
import { answerValue, filledTile, isRead, settingsOf, taskSettingsOf, type WidgetFile, wordsOf } from "../ideas/widgets.ts";
import { isEmptySetting, settingValueWrong, type SettingValue } from "@yourcanvas/protocol/widget/settings";
import { STAND_IN_ICONS } from "./reads.ts";

export const WIDGET_FILES = [weather, inbox, news, subreddit, timeline] as unknown as WidgetFile[];
export const SCHOOL_HOLIDAYS = schoolHolidays as unknown as WidgetFile;

const SAMPLE_MAKERS = { subreddit: "jvdberg" };
const SAMPLE_ADDED = { weather: "2026-11-20T09:00:00.000Z", inbox: "2026-11-21T09:00:00.000Z", news: "2026-11-24T14:30:00.000Z", subreddit: "2026-11-28T08:15:00.000Z", timeline: "2026-11-22T11:00:00.000Z" };

export const galleryIndexOf = (widgets: unknown[] = WIDGET_FILES, serial = 1, withdrawnWidgets: { widget: string; reason: string }[] = []) =>
  ({ format: 2, serial, widgets: structuredClone(widgets).map((w) => ({ id: (w as { id?: unknown }).id, files: [w] })), makers: { ...SAMPLE_MAKERS }, added: { ...SAMPLE_ADDED }, sources: Object.entries(STAND_IN_ICONS).map(([id, { sha256 }]) => ({ id, icon: sha256 })),
    ...(withdrawnWidgets.length ? { withdrawnWidgets: structuredClone(withdrawnWidgets) } : {}) });

export function iconRoute(index: unknown, url: URL): { status: 200; png: string } | { status: 400 | 404 | 502; error: string } {
  const asked = [...url.searchParams];
  if (!(asked.length === 1 && asked[0]![0] === "v")) return { status: 400, error: "The one question this route takes is ?v=<the icon's sha256>, as the list of widgets names it." };
  let id: string | undefined;
  try {
    id = decodeURIComponent(url.pathname.slice("/supervisor/gallery/icon/".length));
  } catch {}
  const sources = (index as { sources?: { id?: unknown; icon?: unknown }[] } | null)?.sources;
  if (id === undefined || !Array.isArray(sources) || !sources.some((s) => s.id === id && s.icon === asked[0]![1])) return { status: 404, error: "The gallery's list names no such icon." };
  const png = Object.values(STAND_IN_ICONS).find((i) => i.sha256 === asked[0]![1])?.png;
  return png ? { status: 200, png } : { status: 502, error: "The gallery did not give this icon." };
}

type Answered = [number, unknown];
const invalid = (error: string): Answered => [422, { error, kind: "invalid" }];
const isObject = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);

function cadence(rrule: string): WidgetDerived["often"] {
  const parts = new Map(rrule.split(";").map((p) => p.split("=") as [string, string]));
  return { freq: (parts.get("FREQ") ?? "HOURLY").toLowerCase() as WidgetDerived["often"]["freq"], interval: Number(parts.get("INTERVAL") ?? 1) };
}

export function checkWidget(file: unknown, catalogue: CatalogueEntry[], operations: Operation[]): Answered {
  const no = (why: string) => invalid(`This widget file cannot be used. ${why}`);
  if (!isObject(file)) return no("It is not an object.");
  if (typeof file.format === "number" && file.format > FORMAT) return [422, { kind: "invalid", code: "widget newer", format: file.format, reads: FORMAT }];
  if (typeof file.format !== "number" || file.format < READ_FLOOR || typeof file.id !== "string" || !Array.isArray(file.steps) || !isObject(file.tile) || typeof file.name !== "string") return no("It does not have the form of a widget file.");
  const f = file as WidgetFile;
  for (const step of f.steps.filter(isRead)) {
    const name = `The step "${step.id}" reads ${step.operation} of ${step.source}`;
    const listed = operations.find((o) => o.source === step.source && o.id === step.operation);
    const entry = catalogue.find((e) => e.id === step.source)?.operations.find((o) => o.id === step.operation);
    if (!listed && !entry) return no(`${name}, which the connection engine does not have.`);
    if ((listed?.effect ?? entry?.effect) !== "read") return no(`${name}, which is an action: a widget only reads.`);
  }
  const places = Object.values(f.settings ?? {}).some((s) => s.kind === "place");
  const derived: WidgetDerived = {
    id: f.id, version: f.version,
    sources: [...new Set([...f.steps.filter(isRead).map((s) => s.source), ...(places ? ["places"] : [])])].map((id) => {
      const entry = catalogue.find((e) => e.id === id);
      const listed = operations.some((o) => o.source === id);
      return { id, added: entry?.added ?? listed, signIn: entry ? entry.kind === "signed-in" : null, checked: listed ? "in full" : "when added" };
    }),
    reads: f.steps.filter(isRead).map((s) => ({ source: s.source, operation: s.operation, title: operations.find((o) => o.source === s.source && o.id === s.operation)?.title ?? catalogue.find((e) => e.id === s.source)?.operations.find((o) => o.id === s.operation)?.title ?? null })),
    fixedInputs: f.steps.filter(isRead).flatMap((s) => Object.entries(s.input ?? {})
      .filter(([, v]) => !(isObject(v) && ("$setting" in v || "$query" in v || "$from" in v || "$item" in v)))
      .map(([field, value]) => ({ source: s.source, operation: s.operation, field, value }))),
    often: cadence(f.when.rrule),
    ai: false,
  };
  return [200, derived];
}

export function galleryChecksOf(index: unknown, catalogue: CatalogueEntry[], operations: Operation[]): { serial: number | null; checking: boolean; checks: Record<string, GalleryCheck> } {
  const serial = isObject(index) && Number.isSafeInteger(index.serial) ? index.serial as number : null;
  const checks = Object.fromEntries(filesOf(index).files.map(({ id, at, file }): [string, GalleryCheck] => {
    const [status, body] = checkWidget(file, catalogue, operations) as [number, Record<string, any>];
    if (status === 200) return [id, { file: at, derived: body as WidgetDerived }];
    if (body.code === "widget newer") return [id, { file: at, newer: true }];
    return [id, { file: at, refused: String(body.error ?? body.code), code: typeof body.code === "string" ? body.code : null }];
  }));
  return { serial, checking: false, checks };
}

export function widgetTask(input: Record<string, any>, catalogue: CatalogueEntry[], operations: Operation[], accounts: Account[], taken: string[]):
  { task: Task; tile: ReturnType<typeof filledTile> } | { refused: Answered } {
  const checked = checkWidget(input.widget, catalogue, operations);
  if (checked[0] !== 200) return { refused: checked };
  const file = input.widget as WidgetFile;
  const no = (why: string) => ({ refused: invalid(`This widget cannot be made. ${why}`) });
  for (const s of (checked[1] as WidgetDerived).sources) if (!operations.some((o) => o.source === s.id)) return no(`Add ${s.id} first: it is not added.`);
  const answers = (isObject(input.answers) ? input.answers : {}) as Record<string, Answer>;
  for (const [id, ask] of Object.entries(file.asks ?? {})) if (!Object.hasOwn(answers, id)) return no(`It needs an answer to "${ask.label}" (answers.${id}).`);
  const givenSettings = isObject(input.settings) ? input.settings : {};
  const values: Record<string, SettingValue> = {};
  for (const id of Object.keys(givenSettings)) if (!file.settings || !Object.hasOwn(file.settings, id)) return no(`It has no setting named "${id}".`);
  for (const [id, setting] of Object.entries(file.settings ?? {})) {
    const value = Object.hasOwn(givenSettings, id) ? givenSettings[id] : setting.default;
    if (value === undefined || (setting.default === undefined && isEmptySetting(value))) return no(`It needs a value for "${setting.label}" (settings.${id}).`);
    const wrong = settingValueWrong(setting, value);
    if (wrong) return no(`settings.${id} ${wrong}.`);
    values[id] = value as SettingValue;
  }
  const chosen: Record<string, Account> = {};
  for (const source of new Set(file.steps.filter(isRead).map((s) => s.source))) {
    const a = accounts.find((x) => x.id === input.accounts?.[source]);
    if (!a || a.source !== source) return no(`It reads ${source}: accounts.${source} names the account to read it with.`);
    if (canonical(a.settings ?? {}) !== canonical(settingsOf(file, answers, source))) return no(`accounts.${source}: the account's settings are not the ones the answers give; add a connection with those settings first.`);
    chosen[source] = a;
  }
  const words = wordsOf(file, typeof input.lang === "string" ? input.lang : "en");
  const fill = (text: string) => text.replace(/\{([a-z][a-zA-Z0-9-]*)(?:\.([a-zA-Z0-9-]+))?\}/g, (m, name: string, field?: string) =>
    name === "account" ? chosen[field!]?.name ?? ""
    : file.settings && Object.hasOwn(file.settings, name) ? m
    : String(answerValue(file.asks?.[name]?.kind, answers[name], field) ?? ""));
  const lang = typeof input.lang === "string" ? input.lang : "en";
  const translated = Object.entries(file.i18n ?? {}).find(([tag]) => lang.toLowerCase().startsWith(tag.toLowerCase()))?.[1];
  const taskName = fill(translated?.taskName ?? file.taskName).slice(0, 90).trim();
  let name = taskName;
  for (let n = 2; taken.includes(name); n++) name = `${taskName} ${n}`;
  const steps = file.steps.map((s) => (!isRead(s) ? s : {
    id: s.id, account: chosen[s.source]!.id, operation: s.operation,
    input: structuredClone(s.input ?? {}),
  }));
  return {
    task: { name, kind: "fixed run", what: { steps }, accounts: [...new Set(steps.flatMap((s) => ("account" in s ? [s.account] : [])))], when: { rrule: file.when.rrule, timeZone: String(input.timeZone) },
      ...(file.settings ? { settings: taskSettingsOf(file, lang, values, (source) => chosen[source]!.id) } : {}) } as Task,
    tile: filledTile(file, words, fill),
  };
}
