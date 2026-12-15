import { connectWay, type ConnectWay } from "./pairing.ts";
import type { Sender } from "./sender.ts";

export interface Routes {
  address: string;
  addresses?: string[];
  certificate: string | null;
  connect?: ConnectWay | null;
}

export interface LocalRoutes {
  status(): Promise<{ current?: string; saved: string[]; generation?: number }>;
  test(address: string): Promise<boolean>;
  onSwitch?(changed: () => void): () => void;
}

export const directOrigins = (door: Routes): string[] =>
  door.addresses ?? (door.address === door.connect?.address ? [] : [door.address]);

function validDirect(address: unknown, door: Routes): address is string {
  if (typeof address !== "string" || address.length > 275 || address === door.connect?.address) return false;
  try {
    const url = new URL(address);
    const original = address === door.address;
    const canonical = url.origin === address || (original && !url.port && url.origin + ":443" === address);
    if (url.protocol !== "https:" || !canonical || url.port === "0" || url.port !== new URL(door.address).port) return false;
    const host = url.hostname;
    if (door.certificate === null && (/^[\d.]+$/.test(host) || host.startsWith("["))) return false;
    if (original) return true;
    if (/(^|\.)(localhost|connect\.yourcanvas\.ai)$/.test(host) || host.startsWith("[")) return false;
    if (/^[\d.]+$/.test(host)) {
      const [a, b] = host.split(".").map(Number);
      return a === 10 || (a === 172 && b! >= 16 && b! <= 31) || (a === 192 && b === 168) || (a === 100 && b! >= 64 && b! <= 127);
    }
    return host.length <= 253 && host.split(".").every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part));
  } catch {
    return false;
  }
}

export function validRoutes(door: Routes): boolean {
  if (typeof door.address !== "string") return false;
  const values = door.addresses;
  if (door.connect != null && !connectWay(door.connect)) return false;
  if (door.address !== door.connect?.address && !validDirect(door.address, door)) return false;
  return (door.certificate === null || (typeof door.certificate === "string" && /^[0-9a-f]{64}$/.test(door.certificate)))
    && (values === undefined || (Array.isArray(values) && values.length <= 16 && new Set(values).size === values.length && values.every((address) => validDirect(address, door))));
}

export function connectSaid(door: Routes, said: unknown): ConnectWay | null | undefined {
  const connect = said === null ? null : connectWay(said);
  if (connect === undefined) return undefined;
  if (door.connect?.address === door.address && connect?.address !== door.address) return undefined;
  if (connect && door.address === connect.address && door.address !== door.connect?.address) return undefined;
  return JSON.stringify(connect) === JSON.stringify(door.connect ?? null) ? undefined : connect;
}

export function learned<T extends Routes>(door: T, said: unknown): T | undefined {
  if (!said || typeof said !== "object") return;
  const state = said as Partial<Routes>;
  if (state.certificate !== undefined && state.certificate !== door.certificate) return;
  if (state.connect != null && !connectWay(state.connect)) return;
  const next = { ...door };
  const connect = connectSaid(door, state.connect);
  if (connect !== undefined) next.connect = connect;
  if (state.addresses !== undefined) {
    if (state.certificate !== door.certificate) return;
    if (!Array.isArray(state.addresses) || (door.connect && state.addresses.includes(door.connect.address))) return;
    const [first, ...others] = state.addresses;
    // A configured primary can be public. Never learn it as an alternate when paired on a VPN.
    const operator = typeof first === "string" && (state.address === first || state.address === first + ":443")
      && /^https:\/\/(?:[\d.]+|\[[a-f\d:]+\])(?::\d+)?$/.test(first) && !validDirect(first, door);
    next.addresses = operator && state.addresses.length <= 16 && others.includes(door.address) ? others : state.addresses;
  }
  if (!validRoutes(next) || (connect === undefined && JSON.stringify(door.addresses) === JSON.stringify(next.addresses))) return;
  return next;
}

export function watchState(accept: (frontDoor: unknown) => void | Promise<void>) {
  let sequence = 0;
  let latest = 0;
  let pending = Promise.resolve();
  return (sender: Sender): Sender => ({
    ...sender,
    async send(method, path, body, init) {
      if (method !== "GET" || path !== "/supervisor/state") return sender.send(method, path, body, init);
      const request = ++sequence;
      const response = await sender.send(method, path, body, init);
      if (response.ok) {
        const state = await response.clone().json().catch(() => undefined);
        if (state?.frontDoor && request > latest && !init?.signal?.aborted) {
          latest = request;
          pending = pending.then(() => request === latest ? accept(state.frontDoor) : undefined).catch(() => {});
          await pending;
        }
      }
      return response;
    },
  });
}
