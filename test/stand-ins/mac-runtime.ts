import { createHash, generateKeyPairSync } from "node:crypto";
import { publicKeyOf, RELEASE_LIST, signReleaseList } from "@yourcanvas/protocol/release";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { standInSupervisorSocket } from "./supervisor-socket.ts";

export const VERSION = "0.0.99";
const RELEASE_KEY = generateKeyPairSync("ed25519").privateKey;
export const KEYS = [publicKeyOf(RELEASE_KEY)];
const MAIN = fileURLToPath(new URL("./mac-runtime-main.ts", import.meta.url));

export interface StandInImage {
  name: string;
  bytes: Buffer;
}

export const standInImages = (): StandInImage[] => [
  { name: `engine-root-${VERSION}-arm64.img.zst`, bytes: Buffer.alloc(300_000, "e") },
  { name: `agent-root-${VERSION}-arm64.img.zst`, bytes: Buffer.alloc(200_000, "a") },
];

const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

export function standInRuntime(dir: string, listed: StandInImage[] = standInImages(), version = VERSION, addresses: [string, string?] = ["http://127.0.0.1:9/nothing-here"]): string {
  mkdirSync(path.join(dir, "node", "bin"), { recursive: true });
  const list = Buffer.from(JSON.stringify({
    version, releases: addresses[0], ...(addresses[1] ? { fallback: addresses[1] } : {}),
    files: listed.map((i) => ({ name: i.name.replace(VERSION, version), size: i.bytes.length, sha256: sha256(i.bytes) })),
  }));
  writeFileSync(path.join(dir, "manifest.json"), list);
  writeFileSync(path.join(dir, "manifest.json.sig"), signReleaseList(list, RELEASE_KEY));
  writeFileSync(path.join(dir, "yourcanvas"), `#!/bin/sh\nhere=$(cd "$(dirname "$0")" && pwd -P)\nYCT_RUNTIME="$here" exec "${process.execPath}" "${MAIN}" "$@"\n`);
  chmodSync(path.join(dir, "yourcanvas"), 0o755);
  return dir;
}

export function standInRelease(dir: string, { version = VERSION, images = standInImages(), os = "mac", arch = "arm64", addresses = ["http://127.0.0.1:9/nothing-here"] as [string, string?], damage = false }: { version?: string; images?: StandInImage[]; os?: "mac" | "linux"; arch?: string; addresses?: [string, string?]; damage?: boolean } = {}): StandInImage[] {
  const packed = path.join(dir, `packed-${version}`);
  standInRuntime(path.join(packed, "yourcanvas-server"), images, version, addresses);
  const name = `yourcanvas-server-${version}-${os}-${arch}.tar.xz`;
  execFileSync("tar", ["-cJf", path.join(dir, name), "-C", packed, "yourcanvas-server"]);
  const tar = readFileSync(path.join(dir, name));
  const renamed = images.map((i) => ({ ...i, name: i.name.replace(VERSION, version) }));
  const list = Buffer.from(JSON.stringify({
    version, releases: addresses[0], ...(addresses[1] ? { fallback: addresses[1] } : {}),
    files: [...renamed, { name, bytes: tar }].map((f) => ({ name: f.name, size: f.bytes.length, sha256: sha256(f.bytes) })),
  }));
  return [
    { name: RELEASE_LIST, bytes: list }, { name: `${RELEASE_LIST}.sig`, bytes: Buffer.from(signReleaseList(list, RELEASE_KEY)) },
    { name, bytes: damage ? Buffer.alloc(tar.length, "x") : tar }, ...renamed,
  ];
}

export async function standInImageSource(images: StandInImage[] = standInImages(), { cut, held }: { cut?: { name: string; after: number }; held?: Promise<void> } = {}) {
  const asked: { name: string; range?: string }[] = [];
  let cutDone = false;
  const server = http.createServer((req, res) => {
    const name = decodeURIComponent((req.url ?? "/").slice(1));
    const image = images.find((i) => i.name === name);
    asked.push({ name, range: req.headers.range });
    if (!image) return void res.writeHead(404).end();
    const range = /^bytes=(\d+)-$/.exec(req.headers.range ?? "");
    const from = range ? Number(range[1]) : 0;
    if (from >= image.bytes.length) return void res.writeHead(416).end();
    const body = image.bytes.subarray(from);
    const cutting = cut && cut.name === name && !cutDone;
    res.writeHead(range ? 206 : 200, { ...(cutting ? {} : { "content-length": body.length }), ...(range ? { "content-range": `bytes ${from}-${image.bytes.length - 1}/${image.bytes.length}` } : {}) });
    if (cutting) {
      cutDone = true;
      res.write(body.subarray(0, cut.after));
      return void setTimeout(() => res.destroy(), 50);
    }
    if (!held || name === RELEASE_LIST || name === `${RELEASE_LIST}.sig`) return void res.end(body);
    const part = Math.ceil(body.length / 20);
    res.write(body.subarray(0, part));
    void held.then(() => void (res.destroyed || res.end(body.subarray(part))));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    address: `http://127.0.0.1:${(server.address() as AddressInfo).port}/`,
    asked,
    close: () => new Promise<void>((resolve) => (server.closeAllConnections(), server.close(() => resolve()))),
  };
}

export function standInJob(supervisorHome: string, link: () => string, supervisor: () => Record<string, unknown> = () => ({})) {
  let socket: Awaited<ReturnType<typeof standInSupervisorSocket>> | undefined;
  let busy = false;
  const running = () => {
    const { lock = "off", ...said } = supervisor();
    const engine = { state: lock === "locked" ? "stopped" : "running", restarts: 0, lastExit: null };
    return { ok: true, answer: { lock, supervisor: said, connectionEngine: engine, assistantEngine: engine } };
  };
  const watch = setInterval(async () => {
    if (busy) return;
    busy = true;
    const installed = existsSync(path.join(supervisorHome, "installed"));
    if (installed && !socket) socket = await standInSupervisorSocket(supervisorHome, () => ({ ok: true, answer: link() }), () => ({ ok: true, answer: "runs here" }), running);
    if (!installed && socket) await socket.close().then(() => void (socket = undefined));
    busy = false;
  }, 20);
  return { close: async () => (clearInterval(watch), await socket?.close()) };
}
