// Anyone may make the socket's folder in /tmp first, so it is asked only when it is this user's own and closed to
// others.
import { execFileSync } from "node:child_process";
import net from "node:net";
import { homedir, hostname, networkInterfaces } from "node:os";
import path from "node:path";
import { mayConnect, supervisorSocket } from "@yourcanvas/protocol/socket-folder";
import { parsePairingLink } from "../lib/pairing.ts";
import { unlessShut } from "./file-keys.ts";
import { pairProgram, paired } from "./paired.ts";
import { HOME_IN_LINUX, inHome, wsl, type Wsl } from "./wsl.ts";

export function supervisorHome(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string {
  if (platform === "darwin") return path.join(homedir(), "Library", "Application Support", "yourcanvas-supervisor");
  return path.join(env.XDG_DATA_HOME || path.join(homedir(), ".local", "share"), "yourcanvas-supervisor");
}


type Reply = { ok?: unknown; answer?: unknown; error?: unknown; coded?: { code?: unknown } };

async function askInLinux(home: string, line: Record<string, unknown>, timeoutMs: number, run: Wsl): Promise<Reply | undefined> {
  const r = await inHome(run, [`${HOME_IN_LINUX}/.local/bin/yourcanvas`, "ask", "--home", home], { input: `${JSON.stringify(line)}\n`, timeoutMs });
  try {
    return r.code === 0 ? JSON.parse(r.stdout.toString("utf8")) : undefined;
  } catch {
    return undefined;
  }
}

function ask(home: string, line: Record<string, unknown>, timeoutMs: number, platform: NodeJS.Platform = process.platform, run: Wsl = wsl): Promise<Reply | undefined> {
  if (platform === "win32") return askInLinux(home, line, timeoutMs, run);
  const socket = supervisorSocket(home);
  if (!mayConnect(socket)) return Promise.resolve(undefined);
  return new Promise((resolve) => {
    let text = "";
    const c = net.connect(socket);
    c.setEncoding("utf8");
    c.setTimeout(timeoutMs, () => (c.destroy(), resolve(undefined)));
    c.on("connect", () => c.write(`${JSON.stringify(line)}\n`));
    c.on("data", (d) => (text += d));
    c.on("end", () => {
      try {
        resolve(JSON.parse(text));
      } catch {
        resolve(undefined);
      }
    });
    c.on("error", () => resolve(undefined));
  });
}

export async function askRestore(home: string, timeoutMs = 30_000): Promise<{ version: string } | { error: string } | undefined> {
  const reply = await ask(home, { command: "restore" }, timeoutMs);
  if (!reply) return undefined;
  return reply.ok === true ? reply.answer as { version: string } : { error: typeof reply.error === "string" ? reply.error : "It did not say why." };
}

export async function supervisorState(home: string, timeoutMs = 5_000): Promise<Record<string, unknown> | undefined> {
  const reply = await ask(home, { command: "state" }, timeoutMs);
  return reply?.ok === true && typeof reply.answer === "object" && reply.answer !== null ? reply.answer as Record<string, unknown> : undefined;
}

export const supervisorAnswers = async (home: string, timeoutMs = 3_000) => (await ask(home, { command: "state" }, timeoutMs)) !== undefined;

export async function askPairingLink(home: string, timeoutMs: number, platform: NodeJS.Platform = process.platform): Promise<string | "first only" | undefined> {
  const reply = await ask(home, { command: "pairing-link" }, timeoutMs, platform);
  if (reply?.ok === false && reply.coded?.code === "first device only") return "first only";
  return reply?.ok === true && typeof reply.answer === "string" ? reply.answer : undefined;
}

export function windowsAddresses(interfaces = networkInterfaces()): string[] {
  const found = new Set<string>();
  for (const info of Object.values(interfaces).flat()) {
    if (!info || info.internal || info.family !== "IPv4" || !net.isIPv4(info.address)) continue;
    const [a, b = 0] = info.address.split(".").map(Number);
    if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127)) found.add(info.address);
  }
  return [...found].sort().slice(0, 128);
}

export function machineReporter(announce: (device: string) => Promise<boolean>) {
  let latest: string | undefined;
  const refresh = async () => {
    if (latest) await announce(latest);
  };
  return {
    refresh,
    paired(device: string) {
      latest = device;
      return refresh();
    },
  };
}

export async function sayThisMachine({ supervisorHome, device, log, timeoutMs = 10_000, platform = process.platform }: {
  supervisorHome: string; device: string; log: (line: string) => void; timeoutMs?: number; platform?: NodeJS.Platform;
}): Promise<boolean> {
  const reply = await ask(supervisorHome, { command: "this-machine", device, ...(platform === "win32" && { addresses: windowsAddresses() }) }, timeoutMs, platform);
  if (reply === undefined) return false;
  if (reply.ok === true) return true;
  log(`The supervisor on this computer did not take that this device runs here: ${typeof reply.error === "string" ? reply.error : "no reason given"}`);
  return false;
}

export function computerName(): string {
  if (process.platform === "darwin") {
    try {
      const name = execFileSync("scutil", ["--get", "ComputerName"], { encoding: "utf8", timeout: 2_000 }).trim();
      if (name) return name;
    } catch {}
  }
  return hostname().replace(/\.local$/, "");
}

export async function pairAtStart({ home, supervisorHome, name, log, timeoutMs = 10_000, platform = process.platform }: {
  home: string; supervisorHome: string; name: string; log: (line: string) => void; timeoutMs?: number; platform?: NodeJS.Platform;
}): Promise<"paired" | "none" | undefined> {
  if (await paired(home).then(Boolean, (error) => !unlessShut(error))) return undefined;
  const link = await askPairingLink(supervisorHome, timeoutMs, platform);
  if (link === "first only") {
    log("The supervisor on this computer pairs its first device only; this one pairs with a link from a paired device (Add a device).");
    return "none";
  }
  if (link === undefined) {
    log("No supervisor answered on this computer; the client asks for a pairing link.");
    return "none";
  }
  let code: string;
  try {
    ({ code } = parsePairingLink(link));
  } catch {
    log("The supervisor on this computer answered with something that is not a pairing link; the client asks for one.");
    return "none";
  }
  try {
    await pairProgram(home, link, name, true);
  } catch (error) {
    const words = error instanceof Error ? error.message : String(error);
    log(`The supervisor on this computer gave a pairing link, but pairing failed: ${words.replaceAll(code, "…")}`);
    return "none";
  }
  log("Paired with the supervisor on this computer.");
  return "paired";
}
