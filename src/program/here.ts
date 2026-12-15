import { X509Certificate } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { FrontDoorAddress } from "./pinned.ts";
import { supervisorState } from "./supervisor.ts";
import { inHome, wsl } from "./wsl.ts";

const DEFAULT_PORT = 7443;
const ASK_MS = 3_000;

const fingerprintOf = (pem: string) => new X509Certificate(pem).fingerprint256.replace(/:/g, "").toLowerCase();

const portOf = (address: string) => Number(new URL(address).port || 443);

export interface HomeOnThis {
  port: number;
  same: boolean;
}

type Read = (file: string) => Promise<string>;

const readHere: Read = async (file) => readFileSync(file, "utf8");

const readInLinux: Read = async (file) => {
  const r = await inHome(wsl, ["cat", file], { timeoutMs: 10_000 });
  if (r.code !== 0) throw new Error(`${file} could not be read`);
  return r.stdout.toString("utf8");
};

async function fromFolder(supervisorHome: string, door: FrontDoorAddress, read: Read): Promise<HomeOnThis | undefined> {
  const join = read === readInLinux ? path.posix.join : path.join;
  try {
    const config = JSON.parse(await read(join(supervisorHome, "supervisor.json"))) as { frontDoor?: { port?: unknown; cert?: unknown; names?: unknown } };
    const port = typeof config.frontDoor?.port === "number" ? config.frontDoor.port : DEFAULT_PORT;
    if (door.certificate === null) {
      const names = config.frontDoor?.names;
      const first = Array.isArray(names) && typeof names[0] === "string" ? names[0].toLowerCase() : undefined;
      return typeof config.frontDoor?.cert === "string" ? { port, same: first === new URL(door.address).hostname.toLowerCase() } : undefined;
    }
    return { port, same: fingerprintOf(await read(join(supervisorHome, "certificate.pem"))) === door.certificate };
  } catch {
    return undefined;
  }
}

export async function homeOnThis(supervisorHome: string, door: FrontDoorAddress, platform: NodeJS.Platform = process.platform): Promise<HomeOnThis | undefined> {
  const state = await supervisorState(supervisorHome, ASK_MS);
  const said = (state?.frontDoor ?? undefined) as { address?: unknown; addresses?: unknown; certificate?: unknown } | undefined;
  if (said && typeof said.address === "string") {
    const named = door.addresses ?? [door.address];
    const advertised = Array.isArray(said.addresses) ? said.addresses : [said.address];
    const same = door.certificate === null ? said.certificate === null && named.some((address) => advertised.includes(address)) : said.certificate === door.certificate;
    return { port: portOf(said.address), same };
  }
  return fromFolder(supervisorHome, door, platform === "win32" ? readInLinux : readHere);
}

export async function homeHere(supervisorHome: string, door: FrontDoorAddress, platform: NodeJS.Platform = process.platform): Promise<number | undefined> {
  const on = await homeOnThis(supervisorHome, door, platform);
  return on?.same ? on.port : undefined;
}
