import { createHash, X509Certificate } from "node:crypto";
import http from "node:http";
import { isIP } from "node:net";
import { Readable } from "node:stream";
import tls from "node:tls";
import { FrontDoorError } from "../lib/errors.ts";
import type { ConnectWay } from "../lib/pairing.ts";
import type { Fetch } from "../lib/sender.ts";

export interface FrontDoorAddress {
  address: string;
  addresses?: string[];
  certificate: string | null;
}

let system: string[] | undefined;
const authorities = () => [...tls.getCACertificates("default"), ...(system ??= tls.getCACertificates("system"))];

export class OtherCertificate extends FrontDoorError {
  constructor(message: string) {
    super(message, 0);
    this.name = "OtherCertificate";
  }
}

export const CONNECT_MS = 10_000;

function checkedSocket(address: string, options: tls.ConnectionOptions, refused: (socket: tls.TLSSocket, host: string) => string | Error | undefined, signal?: AbortSignal, { withinMs = CONNECT_MS, port: here }: { withinMs?: number; port?: number } = {}): Promise<tls.TLSSocket> {
  const url = new URL(address);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const at = here === undefined ? url.host : `127.0.0.1:${here}`;
  return new Promise((resolve, reject) => {
    const socket = tls.connect({
      host: here === undefined ? host : "127.0.0.1", port: here ?? Number(url.port || 443), servername: isIP(host) ? undefined : host,
      rejectUnauthorized: false, ALPNProtocols: ["http/1.1"], ...options,
    });
    const late = setTimeout(() => fail(new FrontDoorError(`The front door at ${at} did not answer within ${withinMs / 1000} seconds.`, 0)), withinMs);
    const fail = (error: Error) => (clearTimeout(late), socket.destroy(), reject(error));
    const onAbort = () => fail(new DOMException("The request was aborted.", "AbortError"));
    signal?.addEventListener("abort", onAbort, { once: true });
    socket.once("error", () => fail(new FrontDoorError(`The front door at ${at} cannot be reached.`, 0)));
    socket.once("secureConnect", () => {
      clearTimeout(late);
      signal?.removeEventListener("abort", onAbort);
      const why = refused(socket, host);
      if (why !== undefined) return fail(typeof why === "string" ? new FrontDoorError(why, 0) : why);
      socket.removeAllListeners("error");
      resolve(socket);
    });
  });
}

export function pinnedSocket({ address, certificate }: FrontDoorAddress, signal?: AbortSignal, o: { withinMs?: number; port?: number } = {}): Promise<tls.TLSSocket> {
  const { host: at } = new URL(address);
  return checkedSocket(address, certificate === null ? { ca: authorities() } : {}, (socket, host) => {
    if (certificate === null) {
      return !socket.authorized || tls.checkServerIdentity(host, socket.getPeerCertificate()) !== undefined
        ? `The front door at ${at} shows a certificate this computer does not trust for ${host}, so nothing was sent.`
        : undefined;
    }
    const got = socket.getPeerX509Certificate()?.fingerprint256.replace(/:/g, "").toLowerCase();
    if (got === certificate) return undefined;
    if (o.port !== undefined) return `The front door on this computer shows another certificate than the one in the pairing link, so nothing was sent.`;
    return new OtherCertificate(`The front door at ${at} shows another certificate than the one in the pairing link, so nothing was sent. Pair again with a new link if its certificate changed.`);
  }, signal, o);
}

const publicKeyHash = (cert: X509Certificate): string => createHash("sha256").update(cert.publicKey.export({ type: "spki", format: "der" })).digest("hex");

export function connectSocket({ address, keys }: ConnectWay, signal?: AbortSignal): Promise<tls.TLSSocket> {
  const { host: at } = new URL(address);
  return checkedSocket(address, { ca: authorities() }, (socket, host) => {
    const cert = socket.getPeerX509Certificate();
    if (!socket.authorized || !cert || tls.checkServerIdentity(host, socket.getPeerCertificate()) !== undefined) {
      return `Connect at ${at} shows a certificate this computer does not trust for ${host}, so nothing was sent.`;
    }
    return keys.includes(publicKeyHash(cert)) ? undefined : `Connect at ${at} shows a certificate with another key than your home's, so nothing was sent.`;
  }, signal);
}

const NO_BODY = new Set([101, 204, 205, 304]);

export function pinnedFetch(door: FrontDoorAddress): Fetch {
  const fetch = fetchOver({ address: door.address, open: (signal) => pinnedSocket(door, signal) });
  return (target, init) => {
    if (new URL(target, door.address).origin !== new URL(door.address).origin) throw new TypeError("The pinned fetch reaches its front door only.");
    return fetch(target, init);
  };
}

export interface DoorWay {
  address: string;
  open(signal?: AbortSignal): Promise<tls.TLSSocket>;
  agent?: http.Agent;
  generation?: () => number;
  onStream?: (end: () => void, ended: Promise<void>, generation?: number) => void;
}

export function keptAgent(open: (signal?: AbortSignal) => Promise<tls.TLSSocket>): http.Agent {
  const agent = new http.Agent({ keepAlive: true, maxFreeSockets: 1 });
  const opening = new Set<AbortController>();
  (agent as unknown as { createConnection: unknown }).createConnection = (options: { doorSignal?: AbortSignal }, done: (error: Error | null, socket?: tls.TLSSocket) => void) => {
    const ends = new AbortController();
    opening.add(ends);
    open(options.doorSignal ? AbortSignal.any([ends.signal, options.doorSignal]) : ends.signal)
      .then((socket) => done(null, socket), (error: Error) => done(error))
      .finally(() => opening.delete(ends));
  };
  const destroy = agent.destroy.bind(agent);
  agent.destroy = () => {
    for (const ends of opening) ends.abort();
    destroy();
  };
  return agent;
}

export function fetchOver(way: DoorWay): Fetch {
  const { host } = new URL(way.address);
  return async (target, init) => {
    const url = new URL(target, way.address);
    const generation = way.generation?.();
    const socket = way.agent ? undefined : await way.open(init.signal ?? undefined);
    init.signal?.throwIfAborted();
    return new Promise<Response>((resolve, reject) => {
      const headers: Record<string, string> = { ...(init.headers as Record<string, string> | undefined), host };
      const req = http.request({ ...(socket ? { createConnection: () => socket } : { agent: way.agent, doorSignal: init.signal ?? undefined }), method: init.method ?? "GET", path: url.pathname + url.search, headers });
      const onAbort = () => {
        req.destroy();
        socket?.destroy();
        reject(new DOMException("The request was aborted.", "AbortError"));
      };
      init.signal?.addEventListener("abort", onAbort, { once: true });
      req.on("error", (error) => reject(error instanceof FrontDoorError ? error : new FrontDoorError(`The front door at ${host} stopped answering.`, 0)));
      req.on("response", (res) => {
        const out = new Headers();
        for (const [name, value] of Object.entries(res.headers)) {
          if (value === undefined) continue;
          for (const v of Array.isArray(value) ? value : [value]) out.append(name, v);
        }
        const ended = new Promise<void>((done) => res.on("close", () => (init.signal?.removeEventListener("abort", onAbort), done())));
        const status = res.statusCode ?? 502;
        const body = NO_BODY.has(status) || init.method === "HEAD" ? null : (Readable.toWeb(res) as ReadableStream<Uint8Array>);
        if (!body) res.resume();
        if (body && String(res.headers["content-type"] ?? "").startsWith("text/event-stream")) way.onStream?.(() => req.destroy(), ended, generation);
        resolve(new Response(body, { status, headers: out }));
      });
      req.end(init.body === undefined || init.body === null ? undefined : (init.body as string | Uint8Array));
    });
  };
}
