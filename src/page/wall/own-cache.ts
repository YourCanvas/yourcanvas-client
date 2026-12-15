import type { Client } from "../../lib/client.ts";

let home: Client | undefined;
let urls = new Map<number, string>();
let reading = new Set<number>();
const listeners = new Set<() => void>();
let version = 0;
const told = () => (version++, listeners.forEach((l) => l()));

export const photos = { listen: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)), now: () => version };

export const ownUrl = (id: number): string | undefined => urls.get(id);

export function forHome(client: Client): void {
  if (client === home) return;
  for (const url of urls.values()) URL.revokeObjectURL(url);
  [home, urls, reading] = [client, new Map(), new Set()];
}

export function readWall(client: Client, id: number): void {
  forHome(client);
  if (urls.has(id) || reading.has(id)) return;
  const kept = urls, pending = reading;
  pending.add(id);
  client.assistant<{ type: string; photo: string }>("wall.get", { id }).then(({ type, photo }) => {
    if (kept !== urls) return;
    const bytes = Uint8Array.from(atob(photo), (c) => c.charCodeAt(0));
    urls.set(id, URL.createObjectURL(new Blob([bytes], { type })));
    told();
  }).catch(() => {}).finally(() => pending.delete(id));
}

