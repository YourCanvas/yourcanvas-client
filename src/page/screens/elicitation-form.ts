export const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export interface AskedField {
  key: string; label: string; help?: string; required: boolean;
  kind: "text" | "number" | "integer" | "boolean" | "choice";
  format?: string; options?: { value: string; label: string }[]; minimum?: number; maximum?: number; minLength?: number; maxLength?: number;
}

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v : undefined);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

export function askedFields(schema: unknown): AskedField[] | undefined {
  if (!isObject(schema)) return undefined;
  const properties = isObject(schema.properties) ? schema.properties : {};
  const required = Array.isArray(schema.required) ? schema.required.filter((k): k is string => typeof k === "string") : [];
  const fields = Object.entries(properties).map(([key, p]): AskedField | undefined => {
    if (!isObject(p)) return undefined;
    const base = { key, label: text(p.title) ?? key, help: text(p.description), required: required.includes(key) };
    if (Array.isArray(p.oneOf) && p.oneOf.length && p.oneOf.every((o) => isObject(o) && typeof o.const === "string")) {
      return { ...base, kind: "choice", options: (p.oneOf as { const: string; title?: unknown }[]).map((o) => ({ value: o.const, label: text(o.title) ?? o.const })) };
    }
    if (Array.isArray(p.enum) && p.enum.every((v) => typeof v === "string")) {
      const names = Array.isArray(p.enumNames) ? p.enumNames : [];
      return { ...base, kind: "choice", options: (p.enum as string[]).map((value, i) => ({ value, label: text(names[i]) ?? value })) };
    }
    if (p.type === "boolean") return { ...base, kind: "boolean" };
    if (p.type === "number" || p.type === "integer") return { ...base, kind: p.type, minimum: num(p.minimum), maximum: num(p.maximum) };
    if (p.type === "string") return { ...base, kind: "text", format: text(p.format), minLength: num(p.minLength), maxLength: num(p.maxLength) };
    return undefined;
  });
  return fields.every((f) => f !== undefined) ? fields : undefined;
}

export function answerOf(fields: AskedField[], values: Record<string, string | boolean>): { content: Record<string, unknown> } | { wrong: string } {
  const content: Record<string, unknown> = {};
  for (const f of fields) {
    const v = values[f.key];
    if (f.kind === "boolean") {
      content[f.key] = v === true;
      continue;
    }
    if (f.kind === "choice") {
      const picked = typeof v === "string" && v !== "" ? f.options![Number(v)] : undefined;
      if (picked) content[f.key] = picked.value;
      else if (f.required) return { wrong: f.key };
      continue;
    }
    const typed = typeof v === "string" ? v.trim() : "";
    if (!typed) {
      if (f.required) return { wrong: f.key };
      continue;
    }
    if (f.kind === "number" || f.kind === "integer") {
      const n = Number(typed.replace(",", "."));
      if (!Number.isFinite(n) || (f.kind === "integer" && !Number.isInteger(n)) || (f.minimum !== undefined && n < f.minimum) || (f.maximum !== undefined && n > f.maximum)) return { wrong: f.key };
      content[f.key] = n;
    } else {
      if ((f.minLength !== undefined && [...typed].length < f.minLength) || (f.maxLength !== undefined && [...typed].length > f.maxLength)) return { wrong: f.key };
      content[f.key] = typed;
    }
  }
  return { content };
}

