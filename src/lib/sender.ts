import { signatureHeaders, utf8 } from "@yourcanvas/protocol/signing";
import type { DeviceKey } from "./device-key.ts";
import { FrontDoorError } from "./errors.ts";

export type Fetch = (url: string, init: RequestInit) => Promise<Response>;

export interface Sender {
  send(method: string, path: string, body?: string | Uint8Array, init?: { signal?: AbortSignal }): Promise<Response>;
  approval(fields: string): Promise<{ fields: string; signature?: string }>;
  address(path: string): string;
}

// Not through the browser's cache: there a GET waits behind an earlier GET of the same address still unanswered, so
// one read held by a silent home would hold every later one.
const NO_CACHE: RequestCache = "no-store";

export function signedSender({ base, key, device, fetch = globalThis.fetch.bind(globalThis) }: {
  base: string; key: DeviceKey; device: string; fetch?: Fetch;
}): Sender {
  const root = base.replace(/\/$/, "");
  return {
    async send(method, path, body, init = {}) {
      const bytes = body ?? "";
      const all = await signatureHeaders(key, device, method, path, bytes);
      if (bytes.length) all["content-type"] = "application/json";
      return fetch(`${root}${path}`, { method, headers: all, body: bytes.length ? (bytes as BodyInit) : undefined, signal: init.signal, cache: NO_CACHE });
    },
    async approval(fields) {
      return { fields, signature: await key.sign(utf8(fields)) };
    },
    address: (path) => `${root}${path}`,
  };
}

export const SESSION_HEADER = "yc-session";

export const UNREACHABLE_HEADER = "yc-unreachable";

export function linked(own: AbortController, outer?: AbortSignal | null): AbortSignal {
  if (outer?.aborted) own.abort();
  else outer?.addEventListener("abort", () => own.abort(), { once: true });
  return own.signal;
}

const openRequests = new Set<AbortController>();

// A home that takes requests and answers none holds the browser's few connections to the program.
export function endOpenRequests(): void {
  for (const open of openRequests) open.abort();
  openRequests.clear();
}

export function programSender(session: string, fetch: Fetch = globalThis.fetch.bind(globalThis)): Sender {
  return {
    async send(method, path, body, init = {}) {
      const headers: Record<string, string> = { [SESSION_HEADER]: session };
      if (body?.length) headers["content-type"] = "application/json";
      const open = path.startsWith("/program/") ? undefined : new AbortController();
      if (open) openRequests.add(open);
      const signal = open ? linked(open, init.signal) : init.signal;
      const res = await fetch(path, { method, headers, body: body?.length ? (body as BodyInit) : undefined, signal, cache: NO_CACHE }).finally(() => open && openRequests.delete(open));
      if (res.headers.has(UNREACHABLE_HEADER)) {
        const said = await res.json().then((data) => data?.error, () => undefined);
        throw new FrontDoorError(typeof said === "string" ? said : "The front door cannot be reached.", 0);
      }
      return res;
    },
    async approval(fields) {
      return { fields };
    },
    address: (path) => path,
  };
}

export function withinSender(sender: Sender, ms: number): Sender {
  return {
    ...sender,
    async send(method, path, body, init = {}) {
      const own = new AbortController();
      let late = false;
      const timer = setTimeout(() => ((late = true), own.abort()), ms);
      try {
        const res = await sender.send(method, path, body, { signal: linked(own, init.signal) });
        const bytes = await res.arrayBuffer();
        return new Response(res.status === 204 || res.status === 304 ? null : bytes, { status: res.status, headers: res.headers });
      } catch (error) {
        if (late && !init.signal?.aborted) throw new FrontDoorError(`Your home did not answer within ${ms / 1000} seconds.`, 0);
        throw error;
      } finally {
        clearTimeout(timer);
      }
    },
  };
}
