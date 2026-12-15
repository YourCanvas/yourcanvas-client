import type { Block } from "@yourcanvas/protocol/widget/blocks";

export const steps = (r: unknown, step = "r") => ({ json: { steps: { [step]: r } } });

export const figureView = (words: string, o: { as?: "number" | "amount"; currency?: string; unit?: string; step?: string } = {}): Block => ({ type: "col", gap: "xs", children: [
  { type: "text", role: "figure", key: "value", value: { $from: o.step ?? "r", path: "n", as: o.as ?? "number", ...(o.currency ? { currency: o.currency } : {}), ...(o.unit ? { unit: o.unit } : {}) } },
  { type: "text", role: "meta", key: "label", lines: 2, parts: [words] }] });

export const headView = (o: { words?: string; step?: string } = {}): Block =>
  ({ type: "text", role: "head", key: "text", lines: 3, ...(o.words !== undefined ? { parts: [o.words] } : { value: { $from: o.step ?? "r", path: "title" } }) });

export const itemsView = (o: { step?: string; path?: string; text?: string; small?: string; limit?: number } = {}): Block => ({
  type: "repeat", items: { $from: o.step ?? "r", path: o.path ?? "items" }, divide: true, fill: true, ...(o.limit ? { limit: o.limit } : {}),
  item: { type: "col", gap: "none", children: [
    { type: "text", role: "title", key: "text", lines: 2, value: { $item: o.text ?? "text" } },
    ...(o.small ? [{ type: "text", role: "meta", key: "small", lines: 1, value: { $item: o.small } } as Block] : [])] },
});

export const textView = (big: unknown[], small?: unknown[]): Block => (small?.length
  ? { type: "col", gap: "xs", children: [{ type: "text", role: "display", key: "big", parts: big }, { type: "text", role: "body", key: "small", parts: small }] }
  : { type: "text", role: "display", key: "big", parts: big }) as Block;
