import { execFileSync, spawn } from "node:child_process";
import { createHash, X509Certificate } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import https from "node:https";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import tls from "node:tls";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { base64url, cryptoKeySigner } from "@yourcanvas/protocol/signing";
import { Client } from "../src/lib/client.ts";
import type { DeviceKey, DeviceKeys, PairedDevice } from "../src/lib/device-key.ts";
import { pair, parsePairingLink } from "../src/lib/pairing.ts";
import { signedSender } from "../src/lib/sender.ts";

const { values } = parseArgs({
  options: {
    run: { type: "string" }, supervisor: { type: "string" }, ref: { type: "string", default: "main" },
    port: { type: "string", default: "17443" }, address: { type: "string" }, ca: { type: "boolean", default: false },
    connect: { type: "boolean", default: false },
  },
});
if (!values.run) throw new Error("Give --run <folder>.");
const RUN = path.resolve(values.run);
const ADDRESS = values.address ?? execFileSync("ipconfig", ["getifaddr", "en0"], { encoding: "utf8" }).trim();
const PORT = Number(values.port);
if (PORT === 7443) throw new Error("Port 7443 is the real supervisor's.");
const SUPERVISOR = path.resolve(values.supervisor ?? path.join(process.env.HOME!, "Documents/random-dev/yourcanvas-supervisor"));
const ENGINE = fileURLToPath(new URL("../test/stand-ins/connection-engine-main.ts", import.meta.url));
const log = (line: string) => console.log(`[try] ${line}`);

rmSync(RUN, { recursive: true, force: true });
mkdirSync(RUN, { recursive: true });
const code = path.join(RUN, "supervisor");
mkdirSync(code);
execFileSync("sh", ["-c", `git -C "$0" archive "$1" | tar -x -C "$2"`, SUPERVISOR, values.ref!, code]);
symlinkSync(path.join(SUPERVISOR, "node_modules"), path.join(code, "node_modules"));

function standInMachine(dir: string) {
  let n = 0;
  return {
    kind: "stand-in",
    async start(_request: unknown, signal: AbortSignal) {
      const portFile = path.join(dir, `engine-port-${n++}`);
      const child = spawn(process.execPath, [ENGINE, "--port-file", portFile], { stdio: "inherit" });
      const exited = new Promise<string>((resolve) => child.once("exit", (c, sig) => resolve(sig ? `ended by ${sig}` : `exited with ${c}`)));
      while (!existsSync(portFile)) {
        if (signal.aborted) throw (child.kill("SIGKILL"), new Error("The stand-in machine gave up starting."));
        await sleep(20);
      }
      return {
        address: `http://127.0.0.1:${readFileSync(portFile, "utf8")}`, exited,
        async stop() {
          if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
          await exited;
        },
      };
    },
  };
}

const { parseConfiguration } = await import(path.join(code, "src/configuration.ts"));
const { startSupervisor } = await import(path.join(code, "src/supervisor.ts"));
const { makeCertificate } = await import(path.join(code, "src/certificate.ts"));
const { testAuthority } = await import(path.join(code, "test/support/test-authority.ts"));

const authority = values.ca || values.connect ? testAuthority(RUN) : null;
const issue = (label: string, name = "localhost") => {
  const files = { cert: path.join(RUN, `${label}.pem`), key: path.join(RUN, `${label}-key.pem`) };
  authority!.issue(name, files);
  return files;
};
if (authority) writeFileSync(path.join(RUN, "ca.pem"), authority.cert);
const own = values.ca ? issue("front-door") : null;

const home = path.join(RUN, "home");
const client = path.join(RUN, "client-dist");
execFileSync("pnpm", ["exec", "vite", "build", "--logLevel", "warn", "--outDir", client], { cwd: fileURLToPath(new URL("..", import.meta.url)), stdio: "inherit" });
const configuration = parseConfiguration({
  engineMachine: { kind: "stand-in" },
  connectionEngine: { gallery: "https://127.0.0.1:9/" },
  account: { address: "https://127.0.0.1:9/" },
  assistantEngine: { code: path.join(code, "test/stand-ins/assistant-engine"), home: path.join(RUN, "ae") },
  frontDoor: { port: PORT, network: !values.connect, names: own ? ["localhost", ADDRESS] : [ADDRESS], client, ...(own ?? {}) },
}, home);
const supervisor = await startSupervisor({ home, configuration, machine: standInMachine(RUN) });
const stop = async () => {
  await supervisor.stop();
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
const until = async (ok: () => Promise<boolean> | boolean, ms: number) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) if (await ok()) return;
  throw new Error("Timed out.");
};
await until(async () => (await supervisor.state()).assistantEngine.state === "running", 60_000);
await until(() => readFileSync(path.join(home, "supervisor.log"), "utf8").includes("The assistant engine's key is on the connection engine's key list."), 30_000);

const served = await new Promise<string>((resolve, reject) => {
  const socket = tls.connect({ host: "127.0.0.1", port: PORT, servername: "localhost", rejectUnauthorized: false }, () => {
    resolve(createHash("sha256").update(socket.getPeerX509Certificate()!.raw).digest("hex"));
    socket.destroy();
  });
  socket.on("error", reject);
});

const first = parsePairingLink(await supervisor.pairingLink());
const pinnedFetch = (url: string, init: RequestInit) => new Promise<Response>((resolve, reject) => {
  const u = new URL(url);
  const req = https.request({
    host: "127.0.0.1", port: PORT, method: init.method, path: u.pathname + u.search, headers: { ...(init.headers as Record<string, string>), host: first.host },
    rejectUnauthorized: false, checkServerIdentity: (_h, cert) => (cert.fingerprint256.replace(/:/g, "").toLowerCase() === served ? undefined : new Error("Not the pinned certificate.")),
  }, (res) => {
    const chunks: Buffer[] = [];
    res.on("data", (c) => chunks.push(c));
    res.on("end", () => resolve(new Response(res.statusCode === 204 ? null : Buffer.concat(chunks), { status: res.statusCode, headers: res.headers as Record<string, string> })));
  });
  req.on("error", reject);
  req.end(init.body as string | undefined);
});
class MemoryKey implements DeviceKey {
  readonly pair: CryptoKeyPair;
  constructor(pair: CryptoKeyPair) {
    this.pair = pair;
  }
  async publicKey() {
    return base64url(await crypto.subtle.exportKey("raw", this.pair.publicKey));
  }
  sign(bytes: Uint8Array) {
    return cryptoKeySigner(this.pair.privateKey).sign(bytes);
  }
}
const memory: DeviceKeys = { load: async () => undefined, create: async () => new MemoryKey((await crypto.subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"])) as CryptoKeyPair), keep: async () => {}, forget: async () => {} };
const harnessKey = await memory.create();
const harnessDevice: PairedDevice = await pair({ base: first.address, keys: memory, key: harnessKey, name: "Try harness", code: first.code, fetch: pinnedFetch });
const harness = new Client(signedSender({ base: first.address, key: harnessKey, device: harnessDevice.id, fetch: pinnedFetch }));

const fake = own ? (({ cert, key }) => ({ cert: readFileSync(cert, "utf8"), key: readFileSync(key, "utf8") }))(issue("impostor")) : makeCertificate([ADDRESS]);
const impostor = https.createServer({ cert: fake.cert, key: fake.key }, (req, res) => {
  res.writeHead(200, { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "content-type": req.url === "/events" ? "text/event-stream" : "application/json" });
  res.end(req.url === "/events" ? ": impostor\n\n" : JSON.stringify({ impostor: true }));
});
impostor.on("upgrade", (req, socket) => {
  const accept = createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: binary\r\n\r\n`);
});
impostor.listen(PORT + 2, "0.0.0.0");

const CONNECT_NAME = "bcdfghjkmnpq";
const CONNECT = `https://${CONNECT_NAME}.connect.localhost:${PORT + 3}`;
const connectCertificates = values.connect
  ? Object.fromEntries((["right", "other"] as const).map((label) => {
    const { cert, key } = issue(`connect-${label}`, `${CONNECT_NAME}.connect.localhost`);
    return [label, { cert: readFileSync(cert, "utf8"), key: readFileSync(key, "utf8") }];
  })) as Record<"right" | "other", { cert: string; key: string }>
  : null;
const keyHash = (pem: string) => createHash("sha256").update(new X509Certificate(pem).publicKey.export({ type: "spki", format: "der" })).digest("hex");
let connectShows: "right" | "other" = "right";
let swapConnect: (to: "right" | "other") => void = () => {};
if (connectCertificates) {
  const door = { host: "127.0.0.1", port: PORT, servername: own ? "localhost" : undefined, rejectUnauthorized: false };
  const relay = https.createServer(connectCertificates.right, (req, res) => {
    if (connectShows === "other") return impostor.emit("request", req, res);
    through.connect++;
    const up = https.request({ ...door, method: req.method, path: req.url, headers: { ...req.headers, host: first.host } }, (answer) => {
      res.writeHead(answer.statusCode!, answer.headers);
      answer.pipe(res);
    });
    up.on("error", () => res.destroy());
    req.pipe(up);
  });
  relay.on("upgrade", (req, socket, head) => {
    if (connectShows === "other") return impostor.emit("upgrade", req, socket, head);
    through.connect++;
    const up = tls.connect(door, () => {
      const lines = [`${req.method} ${req.url} HTTP/1.1`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i].toLowerCase() === "host" ? first.host : req.rawHeaders[i + 1]}`);
      up.write(`${lines.join("\r\n")}\r\n\r\n`);
      up.write(head);
      socket.pipe(up).pipe(socket);
    });
    up.on("error", () => socket.destroy());
    socket.on("error", () => up.destroy());
  });
  const open = new Set<import("node:net").Socket>();
  relay.on("connection", (socket) => (open.add(socket), socket.once("close", () => open.delete(socket))));
  relay.listen(PORT + 3, "127.0.0.1");
  swapConnect = (to) => {
    connectShows = to;
    relay.setSecureContext(connectCertificates[to]);
    for (const socket of open) socket.destroy();
  };
}

const through = { home: 0, connect: 0 };
let shutHome: (shut: boolean) => void = () => {};
if (connectCertificates) {
  const open = new Set<net.Socket>();
  const gate = net.createServer((socket) => {
    through.home++;
    const up = net.connect(PORT, "127.0.0.1");
    open.add(socket);
    socket.once("close", () => (open.delete(socket), up.destroy()));
    up.once("close", () => socket.destroy());
    socket.on("error", () => {});
    up.on("error", () => {});
    socket.pipe(up).pipe(socket);
  });
  let listening = false;
  shutHome = (shut) => {
    if (shut && listening) {
      gate.close();
      for (const socket of open) socket.destroy();
    } else if (!shut && !listening) gate.listen(PORT, ADDRESS);
    listening = !shut;
  };
  shutHome(false);
}

const control = http.createServer(async (req, res) => {
  const send = (status: number, data: unknown) => {
    res.writeHead(status, { "content-type": "application/json", "access-control-allow-origin": "*", "cache-control": "no-store" });
    res.end(JSON.stringify(data));
  };
  try {
    if (req.url === "/link") {
      const { code: made } = await harness.addDeviceCode();
      const connect = connectCertificates ? `&connect=${new URL(CONNECT).host}&connectKey=${keyHash(connectCertificates.right.cert)}` : "";
      return send(200, { link: `${first.address}/#code=${made}&${own ? "trust=ca" : `certificate=${served}`}${connect}` });
    }
    if (req.url === "/connect-link" && connectCertificates) {
      const { code: made } = await harness.addDeviceCode();
      const home = `home=${first.host}&${own ? "trust=ca" : `certificate=${served}`}`;
      return send(200, { link: `${CONNECT}/#code=${made}&connectKey=${keyHash(connectCertificates.right.cert)}&${home}` });
    }
    const gateTo = /^\/home\?to=(on|off)$/.exec(req.url ?? "");
    if (gateTo && connectCertificates) {
      shutHome(gateTo[1] === "off");
      return send(200, { home: gateTo[1] });
    }
    if (req.url === "/ways") {
      const seen = { ...through };
      Object.assign(through, { home: 0, connect: 0 });
      return send(200, seen);
    }
    const action = /^\/action\?after=(\d+)$/.exec(req.url ?? "");
    if (action) {
      setTimeout(() => void harness.engine("POST", "/actions", { account: "acc-1", operation: "send", input: { to: "bert@webmail.test", subject: "Try-out", body: "A test." } }).catch((e) => log(`action: ${e}`)), Number(action[1]) * 1000);
      return send(202, { after: Number(action[1]) });
    }
    const swap = /^\/connect-swap\?to=(right|other)$/.exec(req.url ?? "");
    if (swap && connectCertificates) {
      swapConnect(swap[1] as "right" | "other");
      return send(200, { shows: connectShows });
    }
    send(404, { error: "no such path" });
  } catch (error) {
    send(500, { error: String(error) });
  }
});
control.listen(PORT + 1, "127.0.0.1");
log(`ready: front door ${first.address} (${own ? "a certificate of its own, trust=ca" : "self-signed"}), impostor on ${PORT + 2}, control on loopback ${PORT + 1}${connectCertificates ? `, Connect at ${CONNECT}` : ""}`);
