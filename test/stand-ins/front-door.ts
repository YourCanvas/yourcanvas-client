import type { GalleryCheck } from "@yourcanvas/protocol/contracts/assistant-engine";
import { execFileSync } from "node:child_process";
import { createHash, randomBytes, X509Certificate } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import https from "node:https";
import { gzipSync } from "node:zlib";
import net from "node:net";
import type { Duplex } from "node:stream";
import type { AddressInfo } from "node:net";
import path from "node:path";
import type { HarnessSignInStatus } from "../../src/lib/types.ts";
import type { Coded } from "@yourcanvas/protocol/codes";
import { protocolDiffers } from "@yourcanvas/protocol/signing";
import { Refusal, standInConnectionEngine } from "./connection-engine.ts";
import { commandAnswerDrift, commandEventDrift, commandRefusal, DEVICE_COMMANDS, Drift } from "./contract.ts";
import { memoryAccount } from "../../src/page/demo/account.ts";
import { memoryConnect } from "../../src/page/demo/connect.ts";
import { type AssistantEventStored, standInAssistantEngine } from "../../src/page/demo/assistant-engine.ts";
import { memoryLikes } from "../../src/page/demo/likes.ts";
import { galleryIndexOf, iconRoute } from "../../src/page/demo/widgets.ts";
import { standInEncryption } from "./encryption.ts";
import { loginsRoute, type SampleLogin } from "../../src/page/demo/sign-ins.ts";

export function certificate(dir: string) {
  const key = path.join(dir, "door-key.pem");
  const cert = path.join(dir, "door-cert.pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-subj", "/CN=localhost",
    "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1", "-days", "7", "-keyout", key, "-out", cert], { stdio: "ignore" });
  const pem = readFileSync(cert, "utf8");
  return { key: readFileSync(key, "utf8"), cert: pem, fingerprint: new X509Certificate(pem).fingerprint256.replace(/:/g, "").toLowerCase() };
}

export interface StandInConnect {
  name: string;
  cert: string;
  key: string;
}

export const publicKeyOf = (pem: string) => createHash("sha256").update(new X509Certificate(pem).publicKey.export({ type: "spki", format: "der" })).digest("hex");

export const PAIRING_CODE = "PAIRS-WITHA-CODEX-XXXX";

export interface StoredDevice {
  id: string; name: string; publicKey: string; fingerprint: string; pairedAt: string; addedBy: string; revokedAt: string | null; revokedBy: string | null;
}

const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".woff2": "font/woff2", ".svg": "image/svg+xml" };

export async function standInFrontDoor(dir: string, { client = null as string | null, names = [] as string[], own = null as { cert: string; key: string } | null, connect = null as StandInConnect | null } = {}) {
  const tls = own ? { ...own, fingerprint: new X509Certificate(own.cert).fingerprint256.replace(/:/g, "").toLowerCase() } : certificate(dir);
  const devices: StoredDevice[] = [];
  let code: { code: string; until: number; by: string } | undefined;
  const pairing = { lastsMs: 10 * 60_000 };
  const keys = { changed: null as { at: string; reason: string } | null };
  const engine = standInConnectionEngine({ keys: () => devices.filter((d) => d.revokedAt === null).map((d) => ({ id: d.id, publicKey: d.publicKey, role: "person" as const })) });
  const viewOf = ({ publicKey: _, ...d }: StoredDevice) => d;
  function revoke(id: string, by: string): StoredDevice | undefined {
    const d = devices.find((x) => x.id === id && x.revokedAt === null);
    if (!d) return undefined;
    Object.assign(d, { revokedAt: new Date().toISOString(), revokedBy: by });
    encryption.state.rememberers.delete(id);
    if (code?.by === id) code = undefined;
    return d;
  }
  const encryption = standInEncryption();
  const thisMachine = new Set<string>();
  const logins = new Map<string, SampleLogin>();
  const account = memoryAccount();
  const likes = memoryLikes(() => account.now().state === "signed in");
  const connectPart = memoryConnect();
  const assistantEvents: AssistantEventStored[] = [];
  const drift = new Drift();
  const assistantStreams = new Set<import("node:http").ServerResponse>();
  const flags = {
    directAddresses: undefined as string[] | undefined,
    connect: null as { address: string; keys: string[] } | null,
    homeSilent: false, connectSilent: false,
    homeRefuses: false,
    unreachable: false, silent: false, stuck: false, slowSignInStart: false, assistantRunning: false,
    hangs: false,
    assistantDown: false,
    supervisorStartedAt: "2026-11-22T08:00:00.000Z",
    newer: undefined as string | undefined,
    check: { outcome: "ok" as "ok" | "failed" | "unavailable" | "older", finds: undefined as string | undefined, checkMs: 0 },
    supervisor: {} as Record<string, unknown>,
    posted: [] as string[],
    loginsUnread: false, loginsEngineDown: false,
    older: false,
    newerHome: false,
    homeLog: [
      "2026-12-08T08:41:30.002Z The supervisor 0.0.41 starts, with an engine machine of the kind krun.",
      "2026-12-08T09:05:12.331Z The network changed: the front door is now reached as [address] and [address].",
      "2026-12-08T09:30:02.771Z A login for the account [name] was saved from the device [name] (3f9a0c1e5b7d2a4c6e8f0a1b2c3d4e5f).",
    ],
    feedbackFails: false,
    feedbackGone: false,
    feedback: [] as Record<string, string>[],
  };
  const dropped = (headers: Record<string, string | string[] | undefined>) => (flags.newerHome
    ? { ...protocolDiffers({})!, sent: Number(headers["yce-protocol"]), reads: Number(headers["yce-protocol"]) + 1, oldest: Number(headers["yce-protocol"]) + 1 }
    : undefined);
  let hosts = new Set<string>();
  const answers = { before: undefined as ((command: string) => Promise<void>) | undefined };
  const gallery = {
    answer: { fetchedAt: new Date().toISOString() as string | null, problem: null as Coded | null, index: galleryIndexOf() as unknown }, asked: 0,
    checks: undefined as { serial: number | null; checking: boolean; checks: Record<string, GalleryCheck> } | undefined,
    checked() {
      const serial = gallery.checks?.serial ?? (gallery.answer.index as { serial?: number } | null)?.serial ?? 0;
      assistantEvent({ id: `gallery checked:${++checkedEvents}`, type: "gallery checked", at: Date.now(), data: { serial } });
    },
  };
  let checkedEvents = 0;
  const signIns: HarnessSignInStatus[] = (["claude code", "codex", "opencode"] as const).map((harness) => ({ harness, state: "none", kind: null, provider: null, goodUntil: null, renewedAt: null, refusedAt: null }));
  const assistant = standInAssistantEngine({
    gallery: () => ({ index: gallery.answer.index, checks: gallery.checks }),
    connection: {
      accounts: () => engine.accounts as never, operations: () => engine.operations as never, packages: () => engine.packages,
      catalogue: () => engine.catalogue.sources, actionStatus: (id) => engine.actions.find((a) => a.id === id)?.status as never,
      imported: (id) => engine.imported.get(id)?.file,
    },
    emit: (e) => assistantEvent(e), signIns, signInLooks: {
      startMs: 100, answerMs: 200, claudeLink: "https://claude.stand-in.invalid/oauth/authorize?code=true&state=s1",
      codex: { link: "https://auth.stand-in.invalid/codex/device", code: "STND-4X7QK" }, takes: (code) => code === "stand-in-code#s1",
      opencode: { link: "https://console.stand-in.invalid/device?user_code=OCST-7KQ2", code: "OCST-7KQ2" },
    },
  });
  const { signIn } = assistant;
  const { tasks, conversations, sourceProposals, assistants, canvases, person } = assistant;

  function assistantEvent(e: AssistantEventStored, { newer = false } = {}) {
    if (!newer) drift.note(commandEventDrift(e));
    assistantEvents.push(e);
    for (const res of assistantStreams) res.write(`id: ${e.id}\nevent: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
  }

  const requests: string[] = [];
  const assistantCalls: Array<{ name: string; input: any }> = [];
  let address = "";
  const connectRequests: string[] = [];
  const connectHandshakes = { count: 0 };
  const handle = (way: "home" | "connect") => async (req: IncomingMessage, res: ServerResponse) => {
    (way === "home" ? requests : connectRequests).push(`${req.method} ${new URL(req.url ?? "/", "http://door").pathname}`);
    const allowed = way === "home" ? hosts : connectHosts;
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const json = (status: number, data: unknown) => {
      res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
      res.end(JSON.stringify(data));
    };
    try {
      if (!allowed.has(String(req.headers.host))) throw new Refusal(421, "The front door does not answer at this address.");
      if (flags.hangs) return;
      const url = new URL(req.url ?? "/", "http://door");
      const whileLocked = url.pathname === "/" || url.pathname.startsWith("/client/") || url.pathname === "/supervisor/state" || url.pathname === "/supervisor/unlock";
      if (encryption.lock() === "locked" && !whileLocked) throw new Refusal(423, { code: "home locked" });
      if (url.pathname === "/" || url.pathname.startsWith("/client/")) {
        if (!client) throw new Refusal(404, "No client is installed on this supervisor.");
        const full = path.join(client, url.pathname === "/" ? "index.html" : url.pathname.slice("/client/".length));
        if (!existsSync(full) || !statSync(full).isFile()) throw new Refusal(404, "There is no such file of the client.");
        res.writeHead(200, { "content-type": TYPES[path.extname(full)] ?? "application/octet-stream" });
        return void res.end(readFileSync(full));
      }
      if (url.pathname === "/supervisor/health") return json(200, { ok: true });
      // Unsigned: an <img> cannot sign.
      if (url.pathname.startsWith("/supervisor/gallery/icon/")) {
        if (req.method !== "GET") throw new Refusal(405, "An icon is read with GET /supervisor/gallery/icon/<source id>?v=<its sha256>.");
        const icon = iconRoute(gallery.answer.index, url);
        if (icon.status !== 200) throw new Refusal(icon.status, icon.error);
        const bytes = Buffer.from(icon.png, "base64");
        res.writeHead(200, { "content-type": "image/png", "content-length": String(bytes.length), "x-content-type-options": "nosniff", "cache-control": "public, max-age=31536000, immutable" });
        return void res.end(bytes);
      }
      if (url.pathname === "/supervisor/pair") {
        if (req.method !== "POST") throw new Refusal(405, "Pair with POST /supervisor/pair.");
        const differs = dropped(req.headers) ?? protocolDiffers(req.headers);
        if (differs) throw new Refusal(409, differs);
        const { name, publicKey, code: given } = JSON.parse(body.toString("utf8") || "{}");
        if (typeof name !== "string" || !name.trim() || name.length > 100 || typeof publicKey !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(publicKey)) {
          throw new Refusal(400, "Give a name of at most 100 characters and the device's raw Ed25519 key in base64url.");
        }
        if (!code || given !== code.code || Date.now() > code.until) throw new Refusal(403, { code: "pairing code wrong" });
        if (devices.some((d) => d.publicKey === publicKey)) throw new Refusal(409, "This key is on the list already. Pair with a new key.");
        const hex = createHash("sha256").update(Buffer.from(publicKey, "base64url")).digest("hex");
        const device: StoredDevice = {
          id: `dev-${randomBytes(4).toString("hex")}`, name: name.trim(), publicKey, fingerprint: hex.slice(0, 16).match(/.{4}/g)!.join("-"),
          pairedAt: new Date().toISOString(), addedBy: code.by, revokedAt: null, revokedBy: null,
        };
        code = undefined;
        devices.push(device);
        return json(201, viewOf(device));
      }
      const signer = req.headers["yce-device"];
      if (typeof signer === "string") {
        const differs = flags.older ? { ...protocolDiffers({})!, reads: Number(req.headers["yce-protocol"]) - 1 } : dropped(req.headers) ?? protocolDiffers(req.headers);
        if (differs) throw new Refusal(409, differs);
        const d = devices.find((x) => x.id === signer);
        if (!d) throw new Refusal(401, { code: "device not paired" });
        if (d.revokedAt !== null) throw new Refusal(401, { code: "device revoked", at: Date.parse(d.revokedAt) });
      }
      const listing = url.pathname === "/supervisor/devices" || url.pathname.startsWith("/supervisor/devices/");
      const encrypting = url.pathname === "/supervisor/unlock" || url.pathname.startsWith("/supervisor/encryption/");
      const saving = url.pathname === "/supervisor/logins" || url.pathname.startsWith("/supervisor/logins/");
      const signing = url.pathname === "/supervisor/account" || url.pathname.startsWith("/supervisor/account/");
      const connecting = url.pathname === "/supervisor/connect" || url.pathname.startsWith("/supervisor/connect/");
      const liking = /^\/supervisor\/gallery\/(likes|like|report)$/.test(url.pathname);
      const keeping = url.pathname === "/supervisor/mcp" || url.pathname.startsWith("/supervisor/mcp/");
      const updating = req.method === "POST" && (url.pathname === "/supervisor/update" || url.pathname === "/supervisor/update/check" || url.pathname === "/supervisor/restore" || url.pathname === "/supervisor/restart");
      const telling = url.pathname === "/supervisor/feedback" || url.pathname === "/supervisor/log";
      if (telling || listing || signing || connecting || liking || keeping || updating || url.pathname === "/supervisor/gallery/index" || url.pathname === "/supervisor/state" || url.pathname.startsWith("/assistant/") || encrypting || saving) {
        if (flags.unreachable) throw new Refusal(503, { code: "engine unreachable", engine: "connection engine" });
        if (flags.assistantDown && url.pathname.startsWith("/assistant/")) throw new Refusal(503, { code: "engine unreachable", engine: "assistant engine" });
        engine.seen.push({ method: req.method!, url: req.url!, headers: req.headers, device: engine.check(req, body).id });
      }
      if (listing) {
        const caller = engine.seen.at(-1)!.device!;
        const route = `${req.method} ${url.pathname}`;
        if (route === "GET /supervisor/devices") return json(200, { devices: devices.map(viewOf), resetAt: null, keysChanged: keys.changed });
        if (route === "POST /supervisor/devices/code") {
          code = { code: randomBytes(10).toString("hex").toUpperCase().match(/.{5}/g)!.join("-"), until: Date.now() + pairing.lastsMs, by: caller };
          return json(200, { code: code.code, expiresAt: new Date(code.until).toISOString() });
        }
        const m = /^DELETE \/supervisor\/devices\/([^/]+)$/.exec(route);
        if (m) {
          const d = revoke(decodeURIComponent(m[1]!), caller);
          if (!d) throw new Refusal(404, "There is no paired device with this id.");
          if (d.id === caller) engine.endStreams();
          return json(200, viewOf(d));
        }
        throw new Refusal(404, `There is no ${route}.`);
      }
      if (encrypting) {
        if (req.method !== "POST") throw new Refusal(405, `Send it as POST ${url.pathname}, with a JSON object as its body.`);
        const input = body.length ? JSON.parse(body.toString("utf8")) : {};
        const answered = await encryption.route(url.pathname.slice("/supervisor/".length), engine.seen.at(-1)!.device!, input, res);
        return answered && json(...answered);
      }
      if (saving) {
        if (flags.loginsUnread && req.method === "GET") throw new Refusal(500, { code: "internal", where: "supervisor" });
        if (flags.loginsEngineDown && req.method === "POST") throw new Refusal(503, { code: "engine unreachable", engine: "connection engine" });
        const input = body.length ? JSON.parse(body.toString("utf8")) : {};
        return json(...loginsRoute(logins, engine.accounts, `${req.method} ${url.pathname}`, input)!);
      }
      if (keeping) return json(...engine.mcp.hostRoute(`${req.method} ${url.pathname}`, body.length ? JSON.parse(body.toString("utf8")) : {})!);
      if (telling && url.pathname === "/supervisor/log") {
        return json(200, { lines: flags.homeLog, version: "0.0.41", platform: "darwin", arch: "arm64" });
      }
      if (telling) {
        if (req.method !== "POST") throw new Refusal(405, "Send it as POST /supervisor/feedback.");
        if (flags.feedbackFails) throw new Refusal(502, { code: "account service unreachable" });
        if (flags.feedbackGone && account.now().state === "signed in") {
          account.signedOut({ code: "account gone" });
          throw new Refusal(409, { code: "account gone" });
        }
        flags.feedback.push(JSON.parse(body.toString("utf8")));
        return void res.writeHead(204).end();
      }
      if (signing) return json(...account.route(`${req.method} ${url.pathname}`)!);
      if (connecting) return json(...connectPart.route(`${req.method} ${url.pathname}`)!);
      if (updating) {
        flags.posted.push(`${url.pathname} ${body.toString("utf8")}`);
        if (url.pathname === "/supervisor/update/check") {
          if (flags.check.outcome === "older") throw new Refusal(404, { code: "home older" });
          await new Promise((resolve) => setTimeout(resolve, flags.check.checkMs));
          if (flags.check.outcome === "ok" && flags.check.finds) flags.newer = flags.check.finds;
          return json(200, { outcome: flags.check.outcome });
        }
        if (url.pathname === "/supervisor/restart") return json(202, { restarting: true });
        if (url.pathname === "/supervisor/restore") return json(202, { version: (flags.supervisor.previous as { version: string } | undefined)?.version });
        if (!flags.newer) throw new Refusal(409, { code: "no newer release" });
        return json(202, { version: flags.newer, how: "home" });
      }
      if (liking) return json(...likes.route(`${req.method} ${url.pathname}`, body.length ? JSON.parse(body.toString("utf8")) : {})!);
      if (url.pathname === "/supervisor/state") {
        if (encryption.starting()) throw new Refusal(503, { code: "engine starting" });
        const engineState = (version: string) => ({ state: "running", since: "2026-11-22T08:00:02.000Z", restarts: 0, lastExit: null, health: { version } });
        return json(200, {
          supervisor: { version: "0.0.0", startedAt: flags.supervisorStartedAt, ...(flags.newer ? { newer: flags.newer } : {}), ...flags.supervisor }, frontDoor: { address, addresses: flags.directAddresses, certificate: own ? null : tls.fingerprint, connect: flags.connect ?? connectPart.frontDoor() },
          engineMachine: { kind: "stand-in" },
          connectionEngine: engineState("0.1.0"), assistantEngine: flags.assistantRunning ? engineState("0.2.0") : { ...engineState("0.2.0"), state: "waiting to restart", restarts: 2, lastExit: "It exited with code 1." },
          ...(encryption.lock() === "locked" ? { connectionEngine: { ...engineState("0.1.0"), state: "stopped", health: null }, assistantEngine: { ...engineState("0.2.0"), state: "stopped", health: null } } : {}),
          lock: encryption.lock(),
          remembered: encryption.remembered().filter((id) => devices.some((d) => d.id === id && d.revokedAt === null)),
          thisMachine: thisMachine.has(engine.seen.at(-1)!.device!),
        });
      }
      if (url.pathname === "/supervisor/gallery/index") {
        if (url.search) throw new Refusal(400, "This route takes no question.");
        gallery.asked++;
        if (!/\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""))) return json(200, gallery.answer);
        const zipped = gzipSync(JSON.stringify(gallery.answer));
        return void res.writeHead(200, { "content-type": "application/json", "cache-control": "private, no-cache", vary: "accept-encoding", "content-encoding": "gzip", "content-length": String(zipped.length) }).end(zipped);
      }
      if (url.pathname === "/assistant/events") {
        if (flags.stuck) return;
        const after = url.searchParams.get("after");
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
        if (flags.silent) res.flushHeaders();
        else res.write(": open\n\n");
        if (after !== null) for (const e of assistantEvents.filter((e) => e.at >= Number(after))) res.write(`id: ${e.id}\nevent: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
        assistantStreams.add(res);
        res.on("close", () => assistantStreams.delete(res));
        return;
      }
      if (url.pathname.startsWith("/assistant/")) {
        const name = url.pathname.slice("/assistant/".length);
        if (!DEVICE_COMMANDS.has(name)) throw new Refusal(404, `There is no ${req.method} ${url.pathname}.`);
        if (req.method !== "POST") throw new Refusal(405, `Send ${name} as POST /assistant/${name}, its input as the JSON body.`);
        let input: Record<string, any> = {};
        try {
          if (body.length) input = JSON.parse(body.toString("utf8"));
        } catch {
          throw new Refusal(400, "The request body is not valid JSON.");
        }
        const refused = commandRefusal(name, input);
        if (refused) return json(...refused);
        assistantCalls.push({ name, input });
        await answers.before?.(name);
        if (flags.slowSignInStart && name === "sign-in.start") await new Promise((resolve) => setTimeout(resolve, 600));
        const [status, data] = await assistant.command(name, input);
        drift.note(commandAnswerDrift(name, status, data));
        return json(status, data);
      }
      if (url.pathname.startsWith("/host/")) throw new Refusal(404, "There is no such path at the front door.");
      await engine.handle(req, res, body);
    } catch (error) {
      if (error instanceof Refusal) return json(error.status, error.body);
      json(500, { error: String(error) });
    }
  };
  const upgraded = new Set<Duplex>();
  const upgrade = (allowed: () => Set<string>) => (req: IncomingMessage, socket: Duplex) => {
    if (!allowed().has(String(req.headers.host))) return void socket.end("HTTP/1.1 421 Misdirected Request\r\n\r\n");
    // An upgraded socket is no longer the server's connection: kept here, so closing the door ends it too.
    upgraded.add(socket);
    socket.once("close", () => upgraded.delete(socket));
    engine.upgrade(req, socket);
  };
  const server = https.createServer({ key: tls.key, cert: tls.cert }, handle("home"));
  server.on("upgrade", upgrade(() => hosts));
  const held = new Set<net.Socket>();
  const homeListener = connect ? net.createServer((socket) => (flags.homeRefuses ? socket.destroy() : flags.homeSilent ? (held.add(socket), socket.on("error", () => {})) : server.emit("connection", socket))) : server;
  await new Promise<void>((resolve) => homeListener.listen(0, "127.0.0.1", resolve));
  const port = (homeListener.address() as AddressInfo).port;
  hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`, ...names.map((n) => `${n}:${port}`)]);
  address = `https://${own ? "localhost" : "127.0.0.1"}:${port}`;
  let connectHosts = new Set<string>();
  let connectAddress = "";
  const connectServer = connect ? https.createServer({ key: connect.key, cert: connect.cert }, handle("connect")) : undefined;
  const connectListeners: net.Server[] = [];
  if (connect && connectServer) {
    connectServer.on("upgrade", upgrade(() => connectHosts));
    connectServer.on("secureConnection", () => connectHandshakes.count++);
    // The name resolves to a loopback address, ::1 or 127.0.0.1 by the system: the same port on both.
    const on = (host: string, at: number) => new Promise<number>((resolve, reject) => {
      const listener = net.createServer((socket) => (flags.connectSilent ? (held.add(socket), socket.on("error", () => {})) : connectServer.emit("connection", socket)));
      connectListeners.push(listener);
      listener.once("error", reject);
      listener.listen(at, host, () => resolve((listener.address() as AddressInfo).port));
    });
    const connectPort = await on("::1", 0);
    await on("127.0.0.1", connectPort);
    connectHosts = new Set([`${connect.name}:${connectPort}`]);
    connectAddress = `https://${connect.name}:${connectPort}`;
    flags.connect = { address: connectAddress, keys: [publicKeyOf(connect.cert)] };
  }
  return {
    port,
    address,
    cert: tls.cert,
    fingerprint: tls.fingerprint,
    engine,
    flags,
    devices,
    pairing,
    keys,
    pairingLink(way: "home" | "connect" = "home") {
      code = { code: PAIRING_CODE, until: Infinity, by: "host" };
      const pin = own ? "trust=ca" : `certificate=${tls.fingerprint}`;
      if (!flags.connect) return `${address}/#code=${PAIRING_CODE}&${pin}`;
      const key = flags.connect.keys[0];
      return way === "home"
        ? `${address}/#code=${PAIRING_CODE}&${pin}&connect=${new URL(flags.connect.address).host}&connectKey=${key}`
        : `${flags.connect.address}/#code=${PAIRING_CODE}&connectKey=${key}&home=${new URL(address).host}&${pin}`;
    },
    get connectAddress() {
      return connectAddress;
    },
    connectRequests,
    connectHandshakes,
    renewConnect: (pair: { cert: string; key: string }) => connectServer?.setSecureContext(pair),
    renew: (pair: { cert: string; key: string }) => server.setSecureContext(pair),
    revoke(id: string) {
      revoke(id, "host");
      engine.endStreams();
    },
    assistantEvent,
    assistant,
    assistantCalls,
    conversations,
    sourceProposals,
    canvases,
    gallery,
    answers,
    tasks,
    reconnected: assistant.reconnected,
    triedSettings: assistant.triedSettings,
    assistants,
    person,
    city: assistant.city,
    imported: assistant.imported,
    memory: assistant.memory,
    signIns,
    signInFlows: signIn.flows,
    codexEntered: () => signIn.entered("codex"),
    openCodeEntered: () => signIn.entered("opencode"),
    requests,
    logins,
    account,
    connectPart,
    likes,
    encryption,
    thisMachine,
    restart() {
      if (encryption.lock() !== "off") encryption.state.locked = true;
      engine.endStreams();
      for (const res of assistantStreams) res.end();
      assistantStreams.clear();
    },
    endAssistantStreams() {
      for (const res of assistantStreams) res.end();
      assistantStreams.clear();
    },
    close: () => new Promise<void>((resolve) => {
      for (const socket of [...held, ...upgraded]) socket.destroy();
      for (const listener of connectListeners) listener.close();
      connectServer?.close();
      connectServer?.closeAllConnections();
      if (homeListener !== server) homeListener.close();
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  };
}

export type StandInFrontDoor = Awaited<ReturnType<typeof standInFrontDoor>>;
