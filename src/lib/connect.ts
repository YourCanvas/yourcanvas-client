import { Client } from "./client.ts";
import { browserKeys, type DeviceKey, type DeviceKeys, type PairedDevice } from "./device-key.ts";
import { answer, FrontDoorError } from "./errors.ts";
import { directOrigins, learned, validRoutes, watchState, type Routes } from "./direct.ts";
import { pair, parsePairingLink } from "./pairing.ts";
import { endOpenRequests, type Fetch, linked, programSender, signedSender } from "./sender.ts";
import { chooser, waitForRoute, type Way, type WaysTimes } from "./ways.ts";
import { setHomePlace } from "./home-place.ts";
import { pageLog } from "./page-log.ts";
import type { SetupState } from "../program/this-computer.ts";

export type { SetupState };

export interface Place {
  where: "browser" | "program";
  localSupervisor?: "paired" | "none";
  load(): Promise<{ device: PairedDevice; client: Client } | undefined>;
  pair(link: string, name: string): Promise<{ device: PairedDevice; client: Client }>;
  forget(asked?: boolean): Promise<void>;
  phone?: true;
  tooOld?(): Promise<boolean>;
  download?(): Promise<string>;
  thisMac?: {
    state(): Promise<SetupState>;
    start(): Promise<SetupState>;
    remove(data: boolean): Promise<void>;
  };
}

export class KeyShut extends Error {
  constructor() {
    super("This computer's protected store does not open the app's key now. Unlock it, then open Your Canvas again.");
  }
}

export class KeyLost extends Error {
  constructor() {
    super("This computer could no longer open the app's key. Pair this device again.");
  }
}

export const downloadOf = (app: { download?: string } | null | undefined): string => app?.download ?? "https://yourcanvas.ai";

const where = (doc: Document = document): Place["where"] =>
  doc.querySelector('meta[name="yourcanvas-client"]')?.getAttribute("content") === "program" ? "program" : "browser";

export const onPhoneApp = (doc: Document = document) =>
  doc.querySelector('meta[name="yourcanvas-client"]')?.getAttribute("content") === "phone";

export const warnedOnce = (place: Place): boolean => place.where === "browser" && !place.phone;

type Here = { Element?: { prototype: object }; AbortSignal?: object; crypto?: { subtle?: SubtleCrypto } };

/**
 * Whether this browser is older than the floor vite.config.ts builds for (Safari 17.4, Chrome 137, Firefox 129): it
 * lacks checkVisibility or AbortSignal.timeout and .any, or cannot make an Ed25519 key (Android System WebView before 137).
 */
export async function belowFloor(here: Here = globalThis as Here): Promise<boolean> {
  if (here.Element && !("checkVisibility" in here.Element.prototype)) return true;
  if (!here.AbortSignal || !("timeout" in here.AbortSignal) || !("any" in here.AbortSignal)) return true;
  const subtle = here.crypto?.subtle;
  if (!subtle) return true;
  return subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"]).then(() => false, () => true);
}

const localSupervisor = (doc: Document = document): Place["localSupervisor"] => {
  const said = doc.querySelector('meta[name="yourcanvas-client"]')?.getAttribute("data-local-supervisor");
  return said === "paired" || said === "none" ? said : undefined;
};

function takeFromAddress(read: (fragment: URLSearchParams) => string | undefined): string | undefined {
  const value = read(new URLSearchParams(location.hash.slice(1)));
  if (value !== undefined) history.replaceState(null, "", location.pathname + location.search);
  return value;
}

export const linkInAddress = (): string | undefined =>
  takeFromAddress((f) => (f.get("code") && (f.get("certificate") || f.get("trust")) ? location.href : undefined));

function inBrowser(): Place {
  const keys = browserKeys();
  const clientFor = (device: PairedDevice, key: Parameters<typeof signedSender>[0]["key"]) => new Client(signedSender({ base: "", key, device: device.id }));
  return {
    where: "browser",
    tooOld: () => belowFloor(),
    async load() {
      const kept = await keys.load();
      setHomePlace(location.origin);
      return kept && { device: kept.device, client: clientFor(kept.device, kept.key) };
    },
    async pair(link, name) {
      const parsed = parsePairingLink(link);
      if (parsed.host !== location.host) {
        location.assign(link);
        return new Promise(() => {});
      }
      const key = await keys.create();
      const device = await pair({ base: "", keys, key, name, code: parsed.code });
      setHomePlace(location.origin);
      return { device, client: clientFor(device, key) };
    },
    forget: () => keys.forget(),
  };
}

const SESSION = "yourcanvas-client-session";

function throughProgram(): Place {
  const fromAddress = takeFromAddress((f) => f.get("session") ?? undefined);
  if (fromAddress) localStorage.setItem(SESSION, fromAddress);
  const session = () => {
    const s = localStorage.getItem(SESSION);
    if (!s) throw new Error("Open the client at the address the client program printed when it started.");
    return s;
  };
  const ask = async (method: string, path: string, body?: unknown) =>
    answer(await programSender(session()).send(method, path, body ? JSON.stringify(body) : undefined));
  const clientFor = () => new Client(programSender(session()), {
    localRoutes: {
      status: () => ask("GET", "/program/routes"),
      test: async (address) => (await ask("POST", "/program/routes/test", { address })).reached === true,
    },
  });
  const refresh = () => void ask("POST", "/program/routes/reset").catch(() => {});
  globalThis.addEventListener?.("online", refresh);
  globalThis.addEventListener?.("pageshow", refresh);
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && refresh());
  const placeOf = (status: { frontDoor?: string; here?: boolean; restart?: boolean; logs?: boolean; anew?: boolean }) => setHomePlace(status.frontDoor, {
    here: status.here === true,
    anew: status.anew ? async () => (endOpenRequests(), void (await ask("POST", "/program/home/pair-here", {}))) : undefined,
    restart: status.restart ? async () => (endOpenRequests(), void (await ask("POST", "/program/home/restart", {}))) : undefined,
    logs: status.logs ? async () => (endOpenRequests(), void (await ask("POST", "/program/home/logs", {}))) : undefined,
  });
  return {
    where: "program",
    localSupervisor: localSupervisor(),
    async load() {
      const status = await ask("GET", "/program/status");
      if (status.keyLost) throw new KeyLost();
      if (status.keyShut) throw new KeyShut();
      if (status.paired) placeOf(status);
      return status.paired ? { device: status.device, client: clientFor() } : undefined;
    },
    async pair(link, name) {
      parsePairingLink(link);
      const { device } = await ask("POST", "/program/pair", { link, name });
      await ask("GET", "/program/status").then(placeOf, () => setHomePlace(parsePairingLink(link).home.address));
      return { device, client: clientFor() };
    },
    async forget(asked) {
      await ask("POST", "/program/unpaired", asked ? { asked } : undefined);
    },
    download: async () => downloadOf((await ask("GET", "/program/update").catch(() => undefined))?.app),
    thisMac: {
      state: () => ask("GET", "/program/host"),
      start: () => ask("POST", "/program/install", {}),
      remove: async (data) => void (await ask("POST", "/program/uninstall", { data })),
    },
  };
}

interface Door extends Routes {
  host: string;
}

export { connectSaid } from "./direct.ts";

export interface DoorPlugin {
  use(door: Door): Promise<{ base: string }>;
  /** iOS only: the device key kept natively, as WKWebView cannot keep a CryptoKey in IndexedDB. */
  keyLoad?(): Promise<{ publicKey?: string; device?: PairedDevice }>;
  keyCreate?(): Promise<{ publicKey: string }>;
  keySign?(o: { bytes: string }): Promise<{ signature: string }>;
  keyKeep?(o: { device: PairedDevice }): Promise<void>;
  keyForget?(): Promise<void>;
}

interface DoorNetwork {
  addListener?(event: "network", listener: () => void): unknown;
}

export function phoneWays(door: Door, { fetch: send = globalThis.fetch.bind(globalThis), ...times }: WaysTimes & { fetch?: Fetch } = {}, switched = () => {}) {
  if (!validRoutes(door)) throw new TypeError("Invalid home routes.");
  const connect = door.connect;
  const origins = directOrigins(door);
  const streams = new Set<AbortController>();
  const homes: Way[] = origins.map((address) => ({ name: "home", address, fetch: send }));
  const through: Way | undefined = connect ? { name: "connect", address: connect.address, fetch: send } : undefined;
  const lifetime = new AbortController();
  const endStreams = () => {
    for (const stream of streams) stream.abort();
    streams.clear();
  };
  const rule = chooser(homes, through, () => { endStreams(); switched(); }, times);
  const current = () => rule.current()?.address;
  const base = () => current() ?? homes[0]?.address ?? through?.address ?? "";
  return {
    async fetch(target: string, init: RequestInit) {
      if (!target.startsWith(door.address + "/")) throw new TypeError("The front door's fetch reaches its front door only.");
      init.signal?.throwIfAborted();
      const picked = rule.pick();
      const way = await waitForRoute(picked, init.signal);
      const generation = rule.generation();
      init.signal?.throwIfAborted();
      const ended = new AbortController();
      const signal = linked(ended, init.signal);
      const cancel = () => ended.abort();
      if (lifetime.signal.aborted || !rule.owns(picked)) throw new FrontDoorError("The home connection has changed.", 0);
      lifetime.signal.addEventListener("abort", cancel, { once: true });
      try {
        const res = await send(way.address + target.slice(door.address.length), { ...init, signal, redirect: "error", credentials: "omit" });
        if (res.status === 421) rule.lost(picked);
        if (res.headers.get("content-type")?.startsWith("text/event-stream")) {
          if (lifetime.signal.aborted || generation !== rule.generation() || current() !== way.address) ended.abort();
          else {
            streams.add(ended);
            signal.addEventListener("abort", () => streams.delete(ended), { once: true });
          }
        }
        return res;
      } catch (error) {
        if (!signal.aborted) {
          rule.lost(picked);
          pageLog("The home gave no answer. Checking the connection again.");
        }
        throw error;
      } finally {
        lifetime.signal.removeEventListener("abort", cancel);
      }
    },
    current,
    generation: rule.generation,
    base,
    test: rule.test,
    refresh() {
      rule.reset();
      void rule.pick().catch(endStreams);
    },
    close() {
      lifetime.abort();
      rule.close();
      endStreams();
    },
  };
}

function nativeKeys(native: Required<DoorPlugin>): DeviceKeys {
  const key = (publicKey: string): DeviceKey => ({
    publicKey: async () => publicKey,
    sign: async (bytes) => (await native.keySign({ bytes: btoa(String.fromCharCode(...bytes)) })).signature,
  });
  return {
    async load() {
      const { publicKey, device } = await native.keyLoad();
      return publicKey && device ? { key: key(publicKey), device } : undefined;
    },
    create: async () => key((await native.keyCreate()).publicKey),
    keep: (_key, device) => native.keyKeep({ device }),
    forget: () => native.keyForget(),
  };
}

const DOOR = "yourcanvas-phone-door";

export function onPhone(): Place {
  const native = (globalThis as { Capacitor?: { Plugins?: { Door?: DoorPlugin & DoorNetwork } } }).Capacitor?.Plugins?.Door;
  const keys = native?.keyCreate ? nativeKeys(native as Required<DoorPlugin>) : browserKeys();
  const use = async (door: Door) => {
    if (!native) throw new Error("The app's connection to your host is missing.");
    if (!validRoutes(door)) throw new Error("Invalid home routes.");
    await native.use(door);
  };
  let active: ReturnType<typeof phoneWays> | undefined;
  const refresh = () => active?.refresh();
  native?.addListener?.("network", refresh);
  globalThis.addEventListener?.("online", refresh);
  globalThis.addEventListener?.("pageshow", refresh);
  globalThis.document?.addEventListener("visibilitychange", () => document.visibilityState === "visible" && refresh());
  (globalThis.navigator as { connection?: EventTarget } | undefined)?.connection?.addEventListener("change", refresh);
  const listeners = new Set<() => void>();
  const switched = () => listeners.forEach((f) => f());
  const clientFor = (door: Door, device: PairedDevice, key: DeviceKey, ways: ReturnType<typeof phoneWays>) => {
    active = ways;
    setHomePlace(door.address, { phone: true });
    const observe = watchState(async (frontDoor) => {
      if (active !== ways) return;
      const next = learned(door, frontDoor);
      if (!next) return;
      const before = ways.base();
      ways.close();
      let changed = false;
      try {
        await use(next);
        changed = true;
      } finally {
        if (active === ways) {
          if (changed) door = next;
          active = ways = phoneWays(door, { prefer: before }, switched);
          if (changed) {
            localStorage.setItem(DOOR, JSON.stringify(door));
            switched();
          }
        }
      }
    });
    const sender = signedSender({ base: door.address, key, device: device.id, fetch: (target, init) => ways.fetch(target, init) });
    return new Client(observe({ ...sender, address: (path) => ways.base() + path }), {
      localRoutes: {
        status: async () => ({ current: ways.current(), saved: [...directOrigins(door)], generation: ways.generation() }),
        test: (address) => ways.test(address),
        onSwitch: (changed) => (listeners.add(changed), () => void listeners.delete(changed)),
      },
    });
  };
  return {
    where: "browser",
    phone: true,
    tooOld: async () => !native?.keyCreate && (await belowFloor()),
    async load() {
      const saved = localStorage.getItem(DOOR);
      const kept = saved && (await keys.load());
      if (!kept) return undefined;
      active?.close();
      active = undefined;
      const door: Door = JSON.parse(saved);
      await use(door);
      const client = clientFor(door, kept.device, kept.key, phoneWays(door, {}, switched));
      void client.state().catch(() => {});
      return { device: kept.device, client };
    },
    async pair(link, name) {
      const { home, code, connect } = parsePairingLink(link);
      const door: Door = { address: home.address, host: new URL(home.address).host, certificate: home.certificate, connect };
      active?.close();
      active = undefined;
      await use(door);
      const ways = phoneWays(door, {}, switched);
      const key = await keys.create();
      const device = await pair({ base: door.address, keys, key, name, code, fetch: ways.fetch }).catch((error) => {
        ways.close();
        throw error;
      });
      localStorage.setItem(DOOR, JSON.stringify(door));
      const client = clientFor(door, device, key, ways);
      await client.within(3_000).state().catch(() => {});
      return { device, client };
    },
    async forget() {
      active?.close();
      active = undefined;
      listeners.clear();
      const saved = localStorage.getItem(DOOR);
      localStorage.removeItem(DOOR);
      try {
        if (saved) await use({ ...JSON.parse(saved), addresses: [], connect: null });
      } finally {
        await keys.forget();
      }
    },
  };
}

export const here = (): Place => (onPhoneApp() ? onPhone() : where() === "program" ? throughProgram() : inBrowser());
