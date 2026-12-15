import type { Place, TaskSetting } from "@yourcanvas/protocol/widget/settings";
import type { Lang } from "./intro/language.ts";

export type SettingChange = { name: string; label: string; kind: TaskSetting["kind"] | null } & (
  | { added: string[]; removed: string[] }
  | { value: string }
);

const WORDS = {
  en: { on: "On", off: "Off", empty: "Empty" },
  nl: { on: "Aan", off: "Uit", empty: "Leeg" },
};

export const placeWords = (p: Pick<Place, "name" | "region" | "country">) => [p.name, p.region === p.name ? null : p.region, p.country].filter(Boolean).join(", ");

const labelOf = (setting: TaskSetting | undefined, value: string) => setting?.options?.find((o) => o.value === value)?.label ?? value;

function valueWords(setting: TaskSetting | undefined, value: unknown, lang: Lang): string {
  const w = WORDS[lang];
  if (typeof value === "boolean") return value ? w.on : w.off;
  if (Array.isArray(value)) return value.length ? value.map((v) => labelOf(setting, String(v))).join(", ") : w.empty;
  if (typeof value === "number") return value.toLocaleString(lang === "nl" ? "nl-NL" : "en-US");
  if (typeof value === "string") return value.trim() === "" ? w.empty : labelOf(setting, value);
  if (typeof value === "object" && value !== null && typeof (value as { name?: unknown }).name === "string") return placeWords(value as Place);
  return value === null || value === undefined ? w.empty : JSON.stringify(value);
}

export function settingsChange(values: Record<string, unknown>, settings: Record<string, TaskSetting> | undefined, lang: Lang): SettingChange[] {
  return Object.entries(values).map(([name, value]) => {
    const setting = settings && Object.hasOwn(settings, name) ? settings[name] : undefined;
    const head = { name, label: setting?.label ?? name, kind: setting?.kind ?? null };
    if (setting?.kind === "list" && Array.isArray(value) && Array.isArray(setting.value)) {
      const was = setting.value.map(String);
      const now = value.map(String);
      const added = now.filter((v) => !was.includes(v)).map((v) => labelOf(setting, v));
      const removed = was.filter((v) => !now.includes(v)).map((v) => labelOf(setting, v));
      if (added.length || removed.length) return { ...head, added, removed };
    }
    return { ...head, value: valueWords(setting, value, lang) };
  });
}
