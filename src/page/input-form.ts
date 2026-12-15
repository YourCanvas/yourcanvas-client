interface Base { key: string; label: string; help?: string; required: boolean }
export type Field =
  | (Base & { kind: "integer"; minimum?: number; maximum?: number; default?: number })
  | (Base & { kind: "choice"; options: string[] })
  | (Base & { kind: "text"; pattern?: string; minLength?: number; maxLength?: number });

type Schema = Record<string, unknown>;
const isObject = (v: unknown): v is Schema => typeof v === "object" && v !== null && !Array.isArray(v);
const only = (s: Schema, keys: string[]) => Object.keys(s).every((k) => keys.includes(k));
const isNumber = (v: unknown) => v === undefined || (typeof v === "number" && Number.isFinite(v));
const isCount = (v: unknown) => v === undefined || (Number.isSafeInteger(v) && (v as number) >= 0);
const NOTES = ["title", "description", "$comment"];

const words = (key: string) => {
  const s = key.replace(/[_-]+/g, " ").replace(/([a-z0-9])([A-Z])/g, "$1 $2").trim().toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

const patternOf = (p: string) => {
  try {
    return new RegExp(p, "u");
  } catch {
    return undefined;
  }
};

function fieldOf(key: string, p: unknown, required: boolean): Field | undefined {
  if (!isObject(p)) return undefined;
  if ((p.title !== undefined && typeof p.title !== "string") || (p.description !== undefined && typeof p.description !== "string")) return undefined;
  const base: Base = { key, label: (p.title as string | undefined) ?? words(key), ...(p.description ? { help: p.description as string } : {}), required };
  if (p.enum !== undefined) {
    const options = p.enum;
    if (!only(p, [...NOTES, "enum", "type"]) || (p.type !== undefined && p.type !== "string")) return undefined;
    if (!Array.isArray(options) || !options.length || !options.every((o) => typeof o === "string" && o !== "")) return undefined;
    return { ...base, kind: "choice", options };
  }
  if (p.type === "integer") {
    if (!only(p, [...NOTES, "type", "minimum", "maximum", "default"]) || !isNumber(p.minimum) || !isNumber(p.maximum)) return undefined;
    if (p.default !== undefined && !Number.isSafeInteger(p.default)) return undefined;
    return { ...base, kind: "integer", ...(p.minimum !== undefined ? { minimum: p.minimum as number } : {}), ...(p.maximum !== undefined ? { maximum: p.maximum as number } : {}), ...(p.default !== undefined ? { default: p.default as number } : {}) };
  }
  if (p.type === "string") {
    if (!only(p, [...NOTES, "type", "pattern", "minLength", "maxLength"]) || !isCount(p.minLength) || !isCount(p.maxLength)) return undefined;
    if (p.pattern !== undefined && (typeof p.pattern !== "string" || !patternOf(p.pattern))) return undefined;
    const { pattern, minLength, maxLength } = p as { pattern?: string; minLength?: number; maxLength?: number };
    return { ...base, kind: "text", ...(pattern !== undefined ? { pattern } : {}), ...(minLength !== undefined ? { minLength } : {}), ...(maxLength !== undefined ? { maxLength } : {}) };
  }
  return undefined;
}

export function fieldTitle(schema: unknown, key: string): string {
  const title = (schema as { properties?: Record<string, { title?: unknown }> } | undefined)?.properties?.[key]?.title;
  return typeof title === "string" && title.trim() !== "" ? title : words(key);
}

export function formOf(schema: unknown): Field[] | undefined {
  if (!isObject(schema) || !only(schema, [...NOTES, "type", "properties", "required", "additionalProperties", "$schema", "$id"])) return undefined;
  if (schema.type !== undefined && schema.type !== "object") return undefined;
  if (schema.additionalProperties !== undefined && typeof schema.additionalProperties !== "boolean") return undefined;
  const properties = schema.properties ?? {};
  const required = schema.required ?? [];
  if (!isObject(properties) || !Array.isArray(required) || !required.every((k) => typeof k === "string" && Object.hasOwn(properties, k))) return undefined;
  const fields = Object.entries(properties).map(([key, p]) => fieldOf(key, p, required.includes(key)));
  return fields.every((f) => f !== undefined) ? fields : undefined;
}

const LIMIT = 10;
const startLimit = (min?: number, max?: number) => {
  const lo = Math.max(LIMIT, Math.ceil(min ?? LIMIT));
  return max === undefined ? lo : Math.min(lo, Math.floor(max));
};

export function startValues(fields: Field[]): Record<string, string> {
  return Object.fromEntries(fields.map((f) => [f.key, f.kind !== "integer" ? "" : f.default !== undefined ? String(f.default) : f.key === "limit" && f.required ? String(startLimit(f.minimum, f.maximum)) : ""]));
}

const length = (s: string) => [...s].length;

export function problemOf(f: Field, value: string): string | undefined {
  if (value === "") return f.required ? "Fill this in." : undefined;
  if (f.kind === "integer") {
    const n = /^-?\d+$/.test(value.trim()) ? Number(value) : NaN;
    if (!Number.isSafeInteger(n)) return "A whole number.";
    const { minimum: lo, maximum: hi } = f;
    if ((lo !== undefined && n < lo) || (hi !== undefined && n > hi)) return lo !== undefined && hi !== undefined ? `Between ${lo} and ${hi}.` : lo !== undefined ? `At least ${lo}.` : `At most ${hi}.`;
    return undefined;
  }
  if (f.kind === "choice") return f.options.includes(value) ? undefined : "One of the choices.";
  if (f.minLength !== undefined && length(value) < f.minLength) return `At least ${f.minLength} characters.`;
  if (f.maxLength !== undefined && length(value) > f.maxLength) return `At most ${f.maxLength} characters.`;
  if (f.pattern !== undefined && !patternOf(f.pattern)!.test(value)) return "That is not in the form this read takes.";
  return undefined;
}

export function inputOf(fields: Field[], values: Record<string, string>): Record<string, unknown> {
  return Object.fromEntries(fields.filter((f) => values[f.key] !== "").map((f) => [f.key, f.kind === "integer" ? Number(values[f.key]) : values[f.key]]));
}

export function jsonStart(schema: unknown): string {
  const properties = isObject(schema) && isObject(schema.properties) ? schema.properties : {};
  const required = isObject(schema) && Array.isArray(schema.required) ? schema.required.filter((k): k is string => typeof k === "string") : [];
  const start = Object.fromEntries(required.map((k) => {
    const p = isObject(properties[k]) ? properties[k] : {};
    if (k === "limit" && p.type === "integer") return [k, startLimit(isNumber(p.minimum) ? p.minimum as number : undefined, isNumber(p.maximum) ? p.maximum as number : undefined)];
    return [k, p.type === "string" ? "" : null];
  }));
  return JSON.stringify(start, null, 2);
}
