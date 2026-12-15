import type { Device, DeviceList } from "../../lib/types.ts";

export interface Seen {
  known: Record<string, string>;
  gone: string[];
  keys: string | null;
}

export type Change =
  | { kind: "new"; device: Device; at: string; by: "host" | { name: string } }
  | { kind: "gone"; id: string; name: string; at: string | null }
  | { kind: "keys"; at: string };

const NONE: Seen = { known: {}, gone: [], keys: null };

const byDevice = (list: Device[], d: Device) => d.revokedBy !== null && list.some((x) => x.id === d.revokedBy);

export function changes(answer: DeviceList, me: string, seen: Seen = NONE): Change[] {
  const list = answer.devices;
  const mine = list.find((d) => d.id === me && d.revokedAt === null);
  if (!mine) return [];
  const before = (t: string) => t <= mine.pairedAt;
  const knew = (d: Device) => d.id in seen.known || d.id === me || d.addedBy === me || before(d.pairedAt);
  const out: Change[] = [];
  for (const d of list) {
    if (d.revokedAt === null && !knew(d)) out.push({ kind: "new", device: d, at: d.pairedAt, by: d.addedBy === "host" ? "host" : { name: list.find((x) => x.id === d.addedBy)?.name ?? d.addedBy } });
  }
  const told = new Set(seen.gone);
  for (const d of list) {
    if (d.revokedAt !== null && !told.has(d.id) && !before(d.revokedAt) && knew(d) && !byDevice(list, d)) {
      out.push({ kind: "gone", id: d.id, name: d.name, at: d.revokedAt });
    }
  }
  for (const [id, name] of Object.entries(seen.known)) {
    if (!told.has(id) && !list.some((d) => d.id === id)) out.push({ kind: "gone", id, name, at: null });
  }
  const k = answer.keysChanged;
  if (k && k.at !== seen.keys && !before(k.at)) out.push({ kind: "keys", at: k.at });
  return out.sort((a, b) => (a.at ?? "￿").localeCompare(b.at ?? "￿"));
}

export function remember(answer: DeviceList, me: string, seen: Seen = NONE): Seen {
  const mine = answer.devices.find((d) => d.id === me && d.revokedAt === null);
  if (!mine) return seen;
  const known = { ...seen.known };
  for (const d of answer.devices) {
    const goneBefore = d.revokedAt !== null && d.revokedAt <= mine.pairedAt;
    if (!goneBefore && (d.id === me || d.addedBy === me || d.pairedAt <= mine.pairedAt)) known[d.id] = d.name;
  }
  return { ...seen, known };
}

export function answered(seen: Seen = NONE, c: Change): Seen {
  if (c.kind === "new") return { ...seen, known: { ...seen.known, [c.device.id]: c.device.name } };
  if (c.kind === "gone") return { ...seen, gone: [...seen.gone, c.id] };
  return { ...seen, keys: c.at };
}

const keyOf = (me: string) => `yourcanvas-seen-devices-${me}`;

export function loadSeen(me: string): Seen | undefined {
  try {
    const raw = localStorage.getItem(keyOf(me));
    return raw ? (JSON.parse(raw) as Seen) : undefined;
  } catch {
    return undefined;
  }
}

export function keepSeen(me: string, seen: Seen): void {
  localStorage.setItem(keyOf(me), JSON.stringify(seen));
}
