import type { Client } from "../../lib/client.ts";
import { cleanName, nameIfNone } from "../../lib/name.ts";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

const KEY = "yourcanvas-name";

export function keptName(storage: Storage = localStorage): string | undefined {
  try {
    return cleanName(storage.getItem(KEY) ?? "") ?? undefined;
  } catch {
    return undefined;
  }
}

export function keepName(typed: string | null, storage: Storage = localStorage): void {
  const name = typed === null ? null : cleanName(typed);
  try {
    if (name === null) storage.removeItem(KEY);
    else storage.setItem(KEY, name);
  } catch {}
}

let sending: Promise<void> | undefined;

export function sendKeptName(client: Client, storage: Storage = localStorage): Promise<void> {
  const name = keptName(storage);
  if (name === undefined) return Promise.resolve();
  return (sending ??= nameIfNone(client, name).then(() => {
    if (keptName(storage) === name) keepName(null, storage);
  }, () => {}).finally(() => (sending = undefined)));
}
