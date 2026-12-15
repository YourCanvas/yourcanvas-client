import type { AssistantEngine, GalleryCheck, WidgetDerived } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { Block } from "@yourcanvas/protocol/widget/blocks";
import type { Detail } from "@yourcanvas/protocol/widget/tiles";
import type { Answer, Ask, AskKind, ReadStep, WidgetSetting, WidgetStep } from "@yourcanvas/protocol/widget";
import { resolveSettings, type SettingValue, type TaskSetting } from "@yourcanvas/protocol/widget/settings";
import { withSettings } from "@yourcanvas/protocol/widget/tiles";
import { listed } from "@yourcanvas/protocol/widget/lists";
import { FORMAT, textsOfTile } from "@yourcanvas/protocol/widget/format";
import { filesOf as galleryFiles } from "@yourcanvas/protocol/widget/gallery";
import type { DrawnTile, TileListed } from "../../lib/canvases.ts";
import { drawFrom, PHOTO_IDS } from "../../lib/canvases.ts";
import type { Maker } from "../components/MadeBy.tsx";

export const GROUPS = ["day", "work", "follow", "money", "travel", "health"] as const;
export type Group = (typeof GROUPS)[number];

export function groupsFor(purpose: "personal" | "business" | "both" | null | undefined): readonly Group[] {
  if (purpose === "personal") return ["day", "follow", "money", "travel", "health", "work"];
  if (purpose === "business") return ["work", "money", "day", "follow", "travel", "health"];
  return GROUPS;
}

interface Translation {
  name?: string;
  line?: string;
  taskName?: string;
  asks?: Record<string, { label?: string }>;
  settings?: Record<string, { label?: string; pick?: string; options?: Record<string, { label?: string; hint?: string }> }>;
  tile?: { texts?: Record<string, string>; label?: string; sub?: string; foot?: string };
  sample?: Record<string, unknown>;
}
export interface WidgetFile {
  format: number;
  id: string;
  version: number;
  any?: Record<string, string>;
  group: Group;
  wall: string;
  name: string;
  line: string;
  taskName: string;
  when: { rrule: string };
  asks?: Record<string, Ask>;
  settings?: Record<string, WidgetSetting>;
  steps: WidgetStep[];
  tile: { view: Block; detail?: Detail; label?: string; sub?: string; foot?: string; hidden?: string[] };
  sample: Record<string, unknown>;
  i18n?: Record<string, Translation>;
}

const CAP = { name: 60, label: 60, line: 200, text: 200, header: { label: 30, sub: 30, foot: 80 } };
const isObject = (v: unknown): v is Record<string, any> => typeof v === "object" && v !== null && !Array.isArray(v);
const capped = (text: unknown, max: number) => (typeof text === "string" ? text.slice(0, max) : "");

const formatOf = (file: unknown): number | undefined => (isObject(file) && Number.isInteger(file.format) ? (file.format as number) : undefined);

export function filesOf(index: unknown): { files: WidgetFile[]; newer: number; total: number } {
  const { files, newer, total } = galleryFiles<WidgetFile>(index);
  return { files: files.map((f) => f.file), newer, total };
}

function setAt(tile: unknown, path: string, value: string) {
  const keys = path.split(".");
  const last = keys.pop()!;
  const at = keys.reduce<unknown>((v, key) => (v !== null && typeof v === "object" ? (v as Record<string, unknown>)[key] : undefined), tile);
  if (at !== null && typeof at === "object" && Object.hasOwn(at, last)) (at as Record<string, unknown>)[last] = value;
}

export function filledTile(file: WidgetFile, words: ReturnType<typeof wordsOf>, fill: (text: string) => string): { view: Block; detail?: Detail; label?: string; sub?: string; foot?: string; hidden?: string[] } {
  const tile = structuredClone({ view: file.tile.view, ...(file.tile.detail ? { detail: file.tile.detail } : {}) });
  for (const [at] of textsOfTile(tile)) setAt(tile, at, fill(words.text(at)));
  const header = Object.fromEntries((["label", "sub", "foot"] as const).map((part) => [part, fill(words.header(part)).slice(0, CAP.header[part]).trim()]).filter(([, text]) => text !== ""));
  return { ...tile, ...header, ...(file.tile.hidden?.length ? { hidden: [...file.tile.hidden] } : {}) };
}

export const photoOf = (file: WidgetFile) => (PHOTO_IDS.includes(file.wall) ? file.wall : undefined);

export function wordsOf(file: WidgetFile, lang: string) {
  const tags = Object.keys(isObject(file.i18n) ? file.i18n : {});
  const chain: { tag: string; t: Translation }[] = [];
  for (let parts = lang.split("-"); parts.length; parts = parts.slice(0, -1)) {
    const tag = tags.find((t) => t.toLowerCase() === parts.join("-").toLowerCase());
    if (tag && isObject(file.i18n![tag])) chain.push({ tag, t: file.i18n![tag]! });
  }
  const pick = (get: (t: Translation) => unknown, english: unknown, max: number): { text: string; tag: string } => {
    const found = chain.find((c) => typeof get(c.t) === "string");
    return found ? { text: capped(get(found.t), max), tag: found.tag } : { text: capped(english, max), tag: "en" };
  };
  const english = new Map(textsOfTile(file.tile));
  const name = pick((t) => t.name, file.name, CAP.name);
  return {
    name: name.text,
    line: pick((t) => t.line, file.line, CAP.line).text,
    lang: name.tag,
    label: (ask: string) => pick((t) => t.asks?.[ask]?.label, file.asks?.[ask]?.label, CAP.label).text,
    text: (at: string) => pick((t) => t.tile?.texts?.[at], english.get(at), CAP.text).text,
    header: (part: "label" | "sub" | "foot") => pick((t) => t.tile?.[part], file.tile[part], CAP.header[part]).text,
    setting: (id: string) => pick((t) => t.settings?.[id]?.label, file.settings?.[id]?.label, CAP.label).text,
    pick: (id: string) => pick((t) => t.settings?.[id]?.pick, file.settings?.[id]?.pick, 40).text,
    option: (id: string, value: string) => pick((t) => t.settings?.[id]?.options?.[value]?.label, file.settings?.[id]?.options?.find((o) => o.value === value)?.label ?? value, CAP.label).text,
    hint: (id: string, value: string) => pick((t) => t.settings?.[id]?.options?.[value]?.hint, file.settings?.[id]?.options?.find((o) => o.value === value)?.hint, 80).text,
    sample: (chain.find((c) => isObject(c.t.sample))?.t.sample ?? file.sample) as Record<string, unknown>,
  };
}

export const hostOf = (address: string) => {
  try {
    return new URL(address).host.replace(/^www\./, "");
  } catch {
    return address;
  }
};

export const originOf = (address: string) => {
  try {
    return new URL(address).origin;
  } catch {
    return address;
  }
};

export function answerValue(kind: AskKind | undefined, answer: Answer | undefined, field: string | undefined): unknown {
  if (answer === undefined) return undefined;
  if (kind === "address" && field === "host") return hostOf(answer);
  if (kind === "address" && field === "origin") return originOf(answer);
  return answer;
}

const PLACEHOLDER = /\{([a-z][a-zA-Z0-9-]*)(?:\.([a-zA-Z0-9-]+))?\}/g;

function filled(text: string, file: WidgetFile, answers: Record<string, Answer | undefined>, account: (source: string) => string): string {
  return text.replace(PLACEHOLDER, (whole, name: string, field?: string) => {
    if (name === "account") return field ? account(field) : whole;
    if (file.settings && Object.hasOwn(file.settings, name) && !(file.asks && Object.hasOwn(file.asks, name))) return whole;
    const v = answerValue(file.asks?.[name]?.kind, answers[name], field);
    return v === undefined || v === null ? "" : String(v);
  });
}

const sampleAnswers = (file: WidgetFile): Record<string, Answer> =>
  Object.fromEntries(Object.entries(file.asks ?? {}).map(([id, ask]) => [id, capped(ask.sample?.value, 200)]));

export const SAMPLE_AT = Date.parse("2026-12-05T08:00:00Z");
export const sampleClock = () => ({ now: SAMPLE_AT, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone });

export function exampleOf(file: WidgetFile, lang: string, answers: Record<string, Answer | undefined>, sourceName: (id: string) => string, values: Record<string, SettingValue | undefined> = {}): Pick<DrawnTile, "view" | "hasDetail" | "label" | "sub" | "foot"> {
  const given = { ...sampleAnswers(file), ...Object.fromEntries(Object.entries(answers).filter(([, a]) => a !== undefined && a !== "")) };
  const words = wordsOf(file, lang);
  const settings = taskSettingsOf(file, lang, { ...exampleValues(file), ...Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined)) } as Record<string, SettingValue>, (source) => source);
  const tile = withSettings(filledTile(file, words, (text) => filled(text, file, given, sourceName)), settings);
  const drawn = drawFrom({ task: null, ...tile }, { run: 0, at: SAMPLE_AT, json: { steps: samplesOf(file, words.sample, settings) } }, { timeZone: sampleClock().timeZone });
  return { view: drawn.view, hasDetail: drawn.hasDetail, ...(tile.label ? { label: tile.label } : {}), ...(tile.sub ? { sub: tile.sub } : {}), ...(tile.foot ? { foot: tile.foot } : {}) };
}

function samplesOf(file: WidgetFile, sample: unknown, settings: Record<string, TaskSetting>): Record<string, unknown> {
  const outputs = new Map(Object.entries(isObject(sample) ? sample : {}));
  for (const step of resolveSettings(file.steps, settings)) {
    if (isRead(step) || outputs.has(step.id)) continue;
    try {
      outputs.set(step.id, listed(step, outputs, sampleClock()));
    } catch {
    }
  }
  return Object.fromEntries(outputs);
}

export const exampleValues = (file: WidgetFile): Record<string, SettingValue> =>
  Object.fromEntries(Object.entries(file.settings ?? {}).flatMap(([id, s]) => {
    const v = s.sample ?? s.default;
    return v === undefined ? [] : [[id, v]];
  }));

export function taskSettingsOf(file: WidgetFile, lang: string, values: Record<string, SettingValue | undefined>, account?: (source: string) => string): Record<string, TaskSetting> {
  const words = wordsOf(file, lang);
  return Object.fromEntries(Object.entries(file.settings ?? {}).flatMap(([id, s]) => {
    const value = values[id] ?? s.default;
    if (value === undefined) return [];
    const { source, ...read } = s.from ?? { source: "" };
    return [[id, {
      kind: s.kind, label: words.setting(id),
      ...(s.from && account ? { from: { account: account(source), ...structuredClone(read) } as NonNullable<TaskSetting["from"]> } : {}),
      ...(s.options ? { options: s.options.map((o) => ({ value: o.value, label: words.option(id, o.value), ...(words.hint(id, o.value) ? { hint: words.hint(id, o.value) } : {}) })) } : {}),
      ...(s.min !== undefined ? { min: s.min } : {}), ...(s.max !== undefined ? { max: s.max } : {}),
      value,
    } satisfies TaskSetting]];
  }));
}

export const askedSettings = (file: WidgetFile) => Object.entries(file.settings ?? {}).filter(([, s]) => s.default === undefined);

export const isRead = (step: WidgetStep): step is ReadStep => !Object.hasOwn(step, "list");
export const readsOf = (file: WidgetFile): ReadStep[] => file.steps.filter(isRead);

export function inputOf(step: ReadStep, outputs: Record<string, unknown>, settings: Record<string, SettingValue> = {}, text?: string): Record<string, unknown> {
  const at = (from: unknown, path: string) => path.split(".").reduce<unknown>((o, k) => (typeof o === "object" && o !== null ? (o as Record<string, unknown>)[k] : undefined), from);
  const [resolved] = resolveSettings([step], Object.fromEntries(Object.entries(settings).map(([id, value]) => [id, { value }])));
  return Object.fromEntries(Object.entries(resolved!.input ?? {}).map(([k, v]) => {
    if (isObject(v) && typeof v.$from === "string") return [k, at(outputs[v.$from], String(v.path))];
    if (isObject(v) && v.$item === "value") return [k, text];
    return [k, v];
  }));
}

export function settingsOf(file: WidgetFile, answers: Record<string, Answer>, source: string): Record<string, unknown> {
  const step = readsOf(file).find((s) => s.source === source && s.settings);
  return Object.fromEntries(Object.entries(step?.settings ?? {}).map(([k, ref]) => [k, answerValue(file.asks?.[ref.$ask]?.kind, answers[ref.$ask], ref.field)]));
}

export type Checked = { file: WidgetFile; derived: WidgetDerived } | { file: WidgetFile; refused: string } | { file: WidgetFile; newer: true } | { file: WidgetFile; waiting: true; clock?: true };

export type GalleryChecks = AssistantEngine["commands"]["gallery.checks"]["output"];

export const isShown = (c: Checked): c is { file: WidgetFile; derived: WidgetDerived } =>
  "derived" in c && c.derived.sources.every((s) => s.signIn !== null);

export function checkedOf(index: unknown, checks: Record<string, GalleryCheck>): Checked[] {
  const entries = new Map<string, unknown[]>((isObject(index) && Array.isArray(index.widgets) ? index.widgets : [])
    .filter((e: unknown) => isObject(e) && typeof e.id === "string" && Array.isArray(e.files)).map((e: Record<string, any>) => [e.id, e.files]));
  return galleryFiles<WidgetFile>(index).files.map(({ id, at, file }): Checked => {
    const c = checks[id];
    if (!c) return { file, waiting: true };
    let checked = file;
    if (c.file !== at) {
      const raw = entries.get(id)?.[c.file];
      const format = formatOf(raw);
      if (format === undefined || format > FORMAT) return { file, newer: true };
      checked = raw as WidgetFile;
    }
    if ("derived" in c) return { file: checked, derived: c.derived };
    if ("newer" in c) return { file: checked, newer: true };
    if ("waiting" in c) return { file: checked, waiting: true, ...(c.clock ? { clock: true as const } : {}) };
    return { file: checked, refused: c.refused };
  });
}

export function withdrawnOf(index: unknown): ReadonlyMap<string, string> {
  const list: unknown[] = isObject(index) && Array.isArray(index.withdrawnWidgets) ? index.withdrawnWidgets : [];
  return new Map(list.flatMap((w) => (isObject(w) && typeof w.widget === "string" && typeof w.reason === "string" ? [[w.widget, w.reason] as const] : [])));
}

export function newerVersion(tile: Pick<TileListed, "origin" | "customised"> | undefined, index: unknown, checks: GalleryChecks | undefined): { file: WidgetFile; derived: WidgetDerived } | undefined {
  const origin = tile?.origin;
  if (origin?.from !== "gallery" || tile?.customised || !checks || withdrawnOf(index).has(origin.widget)) return undefined;
  const c = checkedOf(index, checks.checks).find((x) => x.file.id === origin.widget);
  return c && isShown(c) && c.file.version > origin.version ? c : undefined;
}

/** A GitHub login, as the gallery's check takes one in owners.json. */
const LOGIN = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

interface About {
  makers?: Record<string, string>;
  added: Record<string, number>;
}

export function aboutOf(index: unknown): About {
  const list = isObject(index) ? index : {};
  const makers = isObject(list.makers) ? Object.fromEntries(Object.entries(list.makers).map(([id, login]) => [id, String(login)])) : undefined;
  const added = Object.fromEntries((isObject(list.added) ? Object.entries(list.added) : [])
    .map(([id, at]) => [id, typeof at === "string" ? Date.parse(at) : NaN] as const).filter(([, at]) => Number.isFinite(at)));
  return { ...(makers ? { makers } : {}), added };
}


export function makerOf(about: About, id: string): Maker | undefined {
  if (about.makers === undefined) return undefined;
  if (!Object.hasOwn(about.makers, id)) return { team: true };
  const login = about.makers[id]!;
  return LOGIN.test(login) ? { team: false, login } : undefined;
}

export type Order = "likes" | "new";

export function inOrder<T extends { file: WidgetFile }>(items: T[], order: Order, likes: (id: string) => number, about: About): T[] {
  const key = (i: T) => (order === "likes" ? likes(i.file.id) : about.added[i.file.id] ?? -Infinity);
  return items.map((i, n) => ({ i, n, k: key(i) })).sort((a, b) => (b.k === a.k ? a.n - b.n : b.k > a.k ? 1 : -1)).map((x) => x.i);
}

export const needsSignIn = (c: { file: WidgetFile; derived: WidgetDerived }) =>
  c.derived.sources.some((s) => s.signIn && readsOf(c.file).some((st) => st.source === s.id));

export type Whom = "team" | "makers";

export const isBy = (maker: Maker | undefined, chosen: ReadonlySet<Whom>) =>
  chosen.size === 0 || (!!maker && chosen.has(maker.team ? "team" : "makers"));
