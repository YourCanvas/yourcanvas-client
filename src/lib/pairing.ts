import { connectNameIn, isConnectKey, isHomeAddress } from "@yourcanvas/protocol/connect";
import { PROTOCOL, PROTOCOL_HEADER } from "@yourcanvas/protocol/signing";
import { answer, FrontDoorError } from "./errors.ts";
import type { DeviceKey, DeviceKeys, PairedDevice } from "./device-key.ts";
import type { Fetch } from "./sender.ts";

interface PairingLink {
  address: string;
  host: string;
  code: string;
  certificate: string | null;
  home: { address: string; certificate: string | null };
  connect: ConnectWay | null;
}

export interface ConnectWay {
  address: string;
  keys: string[];
}

export type LinkFault = "not a link" | "connect not whole" | "address for a name" | "certificate not whole";

const FAULTS: Record<LinkFault, string> = {
  "not a link": "That is not a pairing link. It starts with https:// and has a code and a certificate in it.",
  "connect not whole": "The Connect part of this pairing link is not whole. Copy the link again.",
  "address for a name": "This front door is trusted by its name, and this link names an address. Ask for a link with its name.",
  "certificate not whole": "The certificate in this pairing link is not whole. Copy the link again.",
};

export class PairingLinkError extends Error {
  readonly fault: LinkFault;
  constructor(fault: LinkFault) {
    super(FAULTS[fault]);
    this.name = "PairingLinkError";
    this.fault = fault;
  }
}

export function connectWay(value: unknown): ConnectWay | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { address, keys } = value as Record<string, unknown>;
  if (typeof address !== "string" || !Array.isArray(keys) || keys.length === 0 || !keys.every(isConnectKey)) return undefined;
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || url.origin !== address || connectNameIn(url.host) === undefined) return undefined;
  return { address, keys: [...keys] };
}

export function pairingLinkFor(door: { address: string; certificate: string | null; connect?: unknown }, code: string, way: "home" | "connect" = "home"): string {
  const pin = door.certificate ? `certificate=${door.certificate}` : "trust=ca";
  const first = `code=${encodeURIComponent(code)}`;
  const connect = connectWay(door.connect);
  if (!connect) return `${door.address}/#${first}&${pin}`;
  const key = connect.keys[0];
  return way === "connect"
    ? `${connect.address}/#${first}&connectKey=${key}&home=${new URL(door.address).host}&${pin}`
    : `${door.address}/#${first}&${pin}&connect=${new URL(connect.address).host}&connectKey=${key}`;
}

export function parsePairingLink(link: string): PairingLink {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    throw new PairingLinkError("not a link");
  }
  const fragment = new URLSearchParams(url.hash.slice(1));
  const code = fragment.get("code");
  const certificate = fragment.get("certificate")?.toLowerCase();
  const byName = !certificate && fragment.get("trust") === "ca";
  if (url.protocol !== "https:" || !code || (!certificate && !byName)) throw new PairingLinkError("not a link");
  const connectKey = fragment.get("connectKey");
  const homeValue = fragment.get("home");
  const connectValue = fragment.get("connect");
  if (connectKey !== null || homeValue !== null || connectValue !== null) {
    if (!isConnectKey(connectKey) || (connectValue === null) === (homeValue === null)) throw new PairingLinkError("connect not whole");
  }
  const viaConnect = homeValue !== null;
  if (viaConnect && (!isHomeAddress(homeValue) || connectNameIn(url.host) === undefined)) throw new PairingLinkError("connect not whole");
  if (connectValue !== null && connectNameIn(connectValue) === undefined) throw new PairingLinkError("connect not whole");
  const home = new URL(viaConnect ? `https://${homeValue}` : url.origin);
  if (byName) {
    if (/^[\d.]+$|^\[/.test(home.hostname)) throw new PairingLinkError("address for a name");
  } else if (!/^[0-9a-f]{64}$/.test(certificate!)) {
    throw new PairingLinkError("certificate not whole");
  }
  const pin = byName ? null : certificate!;
  const connect = connectKey === null ? null : { address: viaConnect ? url.origin : `https://${connectValue}`, keys: [connectKey] };
  return { address: url.origin, host: url.host, code, certificate: viaConnect ? null : pin, home: { address: home.origin, certificate: pin }, connect };
}

export async function pair({ base, keys, key, name, code, fetch = globalThis.fetch.bind(globalThis) }: {
  base: string; keys: DeviceKeys; key: DeviceKey; name: string; code: string; fetch?: Fetch;
}): Promise<PairedDevice> {
  let res: Response;
  try {
    res = await fetch(`${base.replace(/\/$/, "")}/supervisor/pair`, {
      method: "POST",
      headers: { "content-type": "application/json", [PROTOCOL_HEADER]: String(PROTOCOL) },
      body: JSON.stringify({ name, publicKey: await key.publicKey(), code }),
    });
  } catch (error) {
    if (error instanceof FrontDoorError) throw error;
    throw new FrontDoorError("The front door cannot be reached.", 0);
  }
  const given = await answer<{ id: string; name: string; fingerprint: string }>(res);
  const device: PairedDevice = { id: given.id, name: given.name, fingerprint: given.fingerprint };
  await keys.keep(key, device);
  return device;
}
