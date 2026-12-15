import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import type tls from "node:tls";
import { Client } from "../lib/client.ts";
import type { PairedDevice } from "../lib/device-key.ts";
import { directOrigins, learned, watchState, type LocalRoutes } from "../lib/direct.ts";
import { pair, parsePairingLink } from "../lib/pairing.ts";
import { signedSender, type Fetch, type Sender } from "../lib/sender.ts";
import { fileKeys } from "./file-keys.ts";
import { homePaths, prepareHome } from "./home.ts";
import { homeHere, homeOnThis } from "./here.ts";
import { doorWays, type KeptDoor, type WayName, type Ways } from "./ways.ts";

export interface Paired extends KeptDoor {
  device: PairedDevice;
  fetch: Fetch;
  open(signal?: AbortSignal): Promise<{ socket: tls.TLSSocket; host: string }>;
  sender: Sender;
  client: Client;
  way(): WayName | undefined;
  here(): Promise<boolean>;
  reset(): void;
  routes: LocalRoutes;
}

interface Saved {
  text: string;
  door: KeptDoor;
  ways: Ways;
  observe: ReturnType<typeof watchState>;
}

const kept = new Map<string, Saved>();

const lookingIn = new Map<string, string>();

export function lookHere(home: string, supervisorHome: string): void {
  const key = path.resolve(home);
  lookingIn.set(key, supervisorHome);
  forgetWays(home);
}

export async function otherHomeHere(home: string): Promise<number | undefined> {
  const supervisor = lookingIn.get(path.resolve(home));
  const file = homePaths(home).frontDoor;
  if (supervisor === undefined || !existsSync(file)) return undefined;
  const on = await homeOnThis(supervisor, JSON.parse(readFileSync(file, "utf8")));
  return on && !on.same ? on.port : undefined;
}

export const supervisorHomeOf = (home: string): string | undefined => lookingIn.get(path.resolve(home));

function waysFor(home: string, door: KeptDoor, prefer?: string): Ways {
  const supervisor = lookingIn.get(path.resolve(home));
  return doorWays(door, { prefer }, supervisor === undefined ? undefined : () => homeHere(supervisor, door));
}

function waysOf(home: string, text: string) {
  const key = path.resolve(home);
  const known = kept.get(key);
  if (known?.text === text) return known;
  known?.ways.close();
  const door: KeptDoor = JSON.parse(text);
  const entry: Saved = {
    text, door, ways: waysFor(home, door),
    observe: watchState((frontDoor) => {
      if (kept.get(key) !== entry || readFileSync(homePaths(home).frontDoor, "utf8") !== entry.text) return;
      const next = learned(entry.door, frontDoor);
      if (!next) return;
      if (!next.connect) delete next.connect;
      const ways = waysFor(home, next, entry.ways.address());
      entry.text = write(home, next);
      const old = entry.ways;
      entry.door = next;
      entry.ways = ways;
      old.close();
    }),
  };
  kept.set(key, entry);
  return entry;
}

export function forgetWays(home: string): void {
  const key = path.resolve(home);
  kept.get(key)?.ways.close();
  kept.delete(key);
}

export async function paired(home: string): Promise<Paired | undefined> {
  const file = homePaths(home).frontDoor;
  const keys = await fileKeys(home).load();
  if (!keys || !existsSync(file)) return undefined;
  const entry = waysOf(home, readFileSync(file, "utf8"));
  const fetch: Fetch = (target, init) => entry.ways.fetch(target, init);
  const sender = entry.observe(signedSender({ base: entry.door.address, key: keys.key, device: keys.device.id, fetch }));
  const routes: LocalRoutes = {
    status: async () => ({ current: entry.ways.address(), saved: [...directOrigins(entry.door)], generation: entry.ways.generation() }),
    test: (address) => entry.ways.test(address),
  };
  return {
    ...entry.door, device: keys.device, fetch, open: (signal) => entry.ways.open(signal),
    sender, client: new Client(sender, { localRoutes: routes }), routes,
    way: () => entry.ways.now(), here: () => entry.ways.here(), reset: () => entry.ways.reset(),
  };
}

const write = (home: string, door: KeptDoor) => {
  prepareHome(home);
  const file = homePaths(home).frontDoor;
  const text = JSON.stringify(door, null, 2) + "\n";
  const temp = file + "." + randomUUID() + ".new";
  try {
    writeFileSync(temp, text, { flag: "wx", mode: 0o600, flush: true });
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
  return text;
};

export async function pairProgram(home: string, link: string, name: string, ownHome = false): Promise<{ device: PairedDevice; frontDoor: string }> {
  const { home: { address, certificate }, connect, code } = parsePairingLink(link);
  const door: KeptDoor = { address, certificate, ...(connect ? { connect } : {}), ...(ownHome ? { ownHome } : {}) };
  const keys = fileKeys(home);
  await keys.load();
  const ways = waysFor(home, door);
  try {
    const key = await keys.create();
    const device = await pair({ base: address, keys, key, name, code, fetch: ways.fetch });
    forgetWays(home);
    const original = write(home, door);
    const client = new Client(signedSender({ base: address, key, device: device.id, fetch: ways.fetch }));
    const state = await client.within(3_000).state().catch(() => undefined);
    const next = learned(door, state?.frontDoor);
    if (next && readFileSync(homePaths(home).frontDoor, "utf8") === original) {
      if (!next.connect) delete next.connect;
      write(home, next);
    }
    return { device, frontDoor: address };
  } finally {
    ways.close();
  }
}
