import { useEffect, useState } from "react";
import { canonical } from "@yourcanvas/protocol/canonical";
import type { ReadResult } from "@yourcanvas/protocol/contracts/connection-engine";
import { MAX_ITEM, type OptionsRead, type SettingOption } from "@yourcanvas/protocol/widget/settings";
import type { Client } from "../../lib/client.ts";

export type ReadOn = OptionsRead & { account?: string };

export type ReadOptions = { state: "no account" } | { state: "reading" } | { state: "ready"; options: SettingOption[] } | { state: "failed" };

const at = (from: unknown, path: string): unknown =>
  path.split(".").reduce<unknown>((o, k) => (o !== null && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, unknown>)[k] : undefined), from);
const word = (v: unknown, most: number) => {
  const text = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : typeof v === "number" && Number.isFinite(v) ? String(v) : "";
  return text.length <= most ? text : "";
};
const kept = (v: unknown) => {
  const text = typeof v === "string" ? v : typeof v === "number" && Number.isFinite(v) ? String(v) : "";
  return text.trim() !== "" && text.length <= MAX_ITEM && !/[\n\r\t]/.test(text) ? text : "";
};

export function optionsOf(output: unknown, from: OptionsRead): SettingOption[] {
  const items = at(output, from.items);
  const seen = new Set<string>();
  return (Array.isArray(items) ? items : []).flatMap((item) => {
    const value = kept(at(item, from.value));
    const label = word(at(item, from.label), 200) || value;
    const hint = from.hint ? word(at(item, from.hint), 200) : "";
    if (!value || seen.has(value)) return [];
    seen.add(value);
    return [{ value, label, ...(hint ? { hint } : {}) }];
  });
}

const read = new Map<string, Promise<SettingOption[]>>();

export function readOptions(client: Client, from: OptionsRead & { account: string }): Promise<SettingOption[]> {
  const key = canonical({ account: from.account, operation: from.operation, input: from.input ?? {}, items: from.items, value: from.value, label: from.label, hint: from.hint ?? null });
  const known = read.get(key);
  if (known) return known;
  const asked = client.engine<{ result: ReadResult }>("POST", "/tryouts", { account: from.account, operation: from.operation, input: from.input ?? {}, lookup: true })
    .then(({ result }) => {
      if (result.outcome !== "verified") throw new Error(result.reason ?? result.outcome);
      return optionsOf(result.output, from);
    });
  read.set(key, asked);
  asked.catch(() => read.delete(key));
  return asked;
}

export function useReadOptions(client: Client, from: ReadOn | undefined): ReadOptions {
  const key = from ? JSON.stringify(from) : "";
  const [now, setNow] = useState<{ key: string; got: ReadOptions }>();
  useEffect(() => {
    if (!from?.account) return;
    let gone = false;
    readOptions(client, from as OptionsRead & { account: string }).then(
      (options) => gone || setNow({ key, got: { state: "ready", options } }),
      () => gone || setNow({ key, got: { state: "failed" } }),
    );
    return () => void (gone = true);
  }, [client, key]);
  if (!from?.account) return { state: "no account" };
  return now?.key === key ? now.got : { state: "reading" };
}
