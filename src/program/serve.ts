// Only the person's own page gets in: the Host must be the program's own address (against DNS rebinding), an Origin,
// when sent, its own origin, and every request but the files carries the session secret in a header. A cookie would go
// to every port of 127.0.0.1.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, existsSync, readFileSync, rmSync, statSync, writeFileSync, createReadStream } from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { pipeline, Readable } from "node:stream";
import type { Duplex } from "node:stream";
import { displayApproval, displayStandingGrant } from "@yourcanvas/protocol/approval";
import { canonical } from "@yourcanvas/protocol/canonical";
import { utf8 } from "@yourcanvas/protocol/signing";
import { answer, FrontDoorError, notLetIn } from "../lib/errors.ts";
import type { Action } from "@yourcanvas/protocol/contracts/connection-engine";
import { appLogLines } from "./app-log.ts";
import { keyKeptBy, keyLost, KeyShut, unlessShut } from "./file-keys.ts";
import { homePaths, prepareHome } from "./home.ts";
import { followNotices, noticesLang, noticesOn, setNoticesLang, setNoticesOn, type NoticeSender } from "./notices.ts";
import { forgetWays, lookHere, otherHomeHere, pairProgram, paired, supervisorHomeOf, type Paired } from "./paired.ts";
import { askPairingLink, computerName } from "./supervisor.ts";
import { rememberedSecret, type SystemStore } from "./remembered.ts";
import { SESSION_HEADER, UNREACHABLE_HEADER } from "../lib/sender.ts";
import type { ThisComputer } from "./this-computer.ts";
import type { AppUpdate } from "./app-update.ts";
import { compareVersions } from "@yourcanvas/protocol/release";

export const DEFAULT_PORT = 5199;
const MAX_BODY = 1 << 20;
const HOP_BY_HOP = new Set(["connection", "keep-alive", "transfer-encoding", "te", "trailer", "upgrade", "proxy-authenticate", "proxy-authorization", "set-cookie"]);
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".json": "application/json", ".map": "application/json", ".svg": "image/svg+xml", ".png": "image/png",
  ".woff2": "font/woff2", ".woff": "font/woff", ".txt": "text/plain; charset=utf-8", ".ico": "image/x-icon",
};
const MODE_TAG = '<meta name="yourcanvas-client" content="browser">';

class Refused extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const send = (res: ServerResponse, status: number, data: unknown) => {
  if (res.headersSent) return void res.end();
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(data));
};

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Refused(413, "The request body is too large.");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function sessionSecret(home: string): string {
  const file = homePaths(home).session;
  if (existsSync(file)) return readFileSync(file, "utf8").trim();
  prepareHome(home);
  const secret = randomBytes(24).toString("base64url");
  writeFileSync(file, `${secret}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
  return secret;
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));


const icon = (method: string, pathname: string) => method === "GET" && pathname.startsWith("/supervisor/gallery/icon/");
const unsigned = (method: string, pathname: string) => method === "GET" && (pathname === "/supervisor/health" || icon(method, pathname));

export async function serveClient({ home, port = DEFAULT_PORT, files, notices, localSupervisor, store, onPaired, thisMac, appUpdate, login, dock, supervisorHome, showLogs, log = () => {} }: {
  home: string; port?: number; files: string | null; notices?: NoticeSender;
  localSupervisor?: "paired" | "none";
  store?: SystemStore;
  onPaired?: (device: string) => void;
  thisMac?: ThisComputer;
  appUpdate?: AppUpdate;
  login?: { on(): boolean; set(on: boolean): void };
  dock?: { on(): boolean; set(on: boolean): void };
  supervisorHome?: string;
  showLogs?: () => void;
  log?: (line: string) => void;
}) {
  if (supervisorHome !== undefined) lookHere(home, supervisorHome);
  const remembered = store && rememberedSecret(home, store);
  const modeTag = `<meta name="yourcanvas-client" content="program"${localSupervisor ? ` data-local-supervisor="${localSupervisor}"` : ""}>`;
  const secret = sessionSecret(home);
  let hosts: Set<string> = new Set();
  let origins: Set<string> = new Set();
  let base = "";
  let supervisorStarted: string | undefined;
  let outOfReach = false;
  const reached = (now: boolean, why?: string) => {
    if (now === !outOfReach) return;
    outOfReach = !now;
    log(now ? "The home answers again." : `The home cannot be reached: ${why}`);
  };

  let following: { close(): void } | undefined;
  async function followAgain(): Promise<void> {
    following?.close();
    following = undefined;
    const door = notices && noticesOn(home) ? await paired(home).catch(unlessShut) : undefined;
    if (door && notices) following = followNotices(door.client, notices, base, () => noticesLang(home));
  }
  const noticeState = () => ({ system: notices !== undefined, on: notices !== undefined && noticesOn(home) });

  let pageOpen = false;
  function admit(req: IncomingMessage, needsSession: boolean): void {
    if (!hosts.has(String(req.headers.host ?? "").toLowerCase())) throw new Refused(421, "The client program does not answer at this address.");
    const origin = req.headers.origin;
    if (origin !== undefined && !origins.has(origin.toLowerCase())) throw new Refused(403, "The client program answers only its own page.");
    const given = req.headers[SESSION_HEADER];
    if (needsSession && (typeof given !== "string" || !same(given, secret))) {
      throw new Refused(401, "Open the client at the address the client program printed when it started.");
    }
    if (needsSession && !pageOpen) {
      pageOpen = true;
      log("The page is open.");
    }
  }

  function sendFile(res: ServerResponse, file: string): void {
    if (!files) {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      return void res.end("The client's files are not built. Run: pnpm build\n");
    }
    const root = path.resolve(files);
    const full = path.resolve(root, file);
    if (!full.startsWith(root + path.sep) || !existsSync(full) || !statSync(full).isFile()) return send(res, 404, { error: "There is no such file of the client." });
    const type = TYPES[path.extname(full).toLowerCase()] ?? "application/octet-stream";
    const common = { "content-type": type, "cache-control": "no-cache", "x-content-type-options": "nosniff" };
    if (file === "index.html") {
      res.writeHead(200, common);
      return void res.end(readFileSync(full, "utf8").replace(MODE_TAG, modeTag));
    }
    res.writeHead(200, common);
    createReadStream(full).pipe(res);
  }

  async function approvalBody(door: Paired, id: string, body: Buffer): Promise<string> {
    let fields: unknown;
    try {
      fields = JSON.parse(body.toString("utf8")).fields;
    } catch {}
    if (typeof fields !== "string") throw new Refused(400, "An approval names the fields it approves.");
    const action = await answer<Action>(await door.sender.send("GET", `/actions/${encodeURIComponent(id)}`));
    if (fields !== action.fields) throw new Refused(409, "These are not the fields of this action as it stands now. Look at it again before you approve.");
    const shown = await displayApproval(utf8(action.fields), utf8(action.input));
    if (!shown.ok) throw new Refused(409, shown.reason);
    return JSON.stringify(await door.sender.approval(action.fields));
  }

  async function grantBody(door: Paired, account: string, operation: string, body: Buffer): Promise<Buffer | string> {
    let asked: Record<string, unknown> | undefined;
    try {
      asked = JSON.parse(body.toString("utf8"));
    } catch {}
    if (asked?.mode !== "free") return body;
    const fields = asked.fields;
    if (typeof fields !== "string") throw new Refused(400, "Without asking names the grant's fields it signs.");
    const shown = displayStandingGrant(utf8(fields));
    if (!shown.ok) throw new Refused(409, shown.reason);
    if (shown.fields.account.id !== account || shown.fields.operation !== operation) throw new Refused(409, "These are not this action's fields.");
    const path = `/accounts/${encodeURIComponent(account)}/operations/${encodeURIComponent(operation)}/grant`;
    const now = await answer<{ fields: string }>(await door.sender.send("GET", path));
    if (canonical({ ...JSON.parse(now.fields), grantedAt: shown.fields.grantedAt }) !== fields) {
      throw new Refused(409, "These are not the fields of this action as it stands now. Look at it again before you let it run without asking.");
    }
    const { signature: _, ...rest } = asked;
    return JSON.stringify({ ...rest, ...await door.sender.approval(fields) });
  }

  async function passOn(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
    const door = await paired(home);
    if (!door) throw new Refused(409, "The client program is not paired with a front door yet.");
    let body: string | Buffer = await readBody(req);
    const approve = req.method === "POST" && /^\/actions\/[^/]+\/approve$/.exec(url.pathname);
    if (approve) body = await approvalBody(door, decodeURIComponent(url.pathname.split("/")[2]!), body);
    const switched = req.method === "PUT" && /^\/accounts\/([^/]+)\/operations\/([^/]+)$/.exec(url.pathname);
    if (switched) body = await grantBody(door, decodeURIComponent(switched[1]!), decodeURIComponent(switched[2]!), body as Buffer);
    const target = req.url ?? "/";
    const abort = new AbortController();
    res.on("close", () => abort.abort());
    const answer = unsigned(req.method!, url.pathname)
      ? await door.fetch(`${door.address}${url.pathname}${url.search}`, { method: req.method, signal: abort.signal })
      : await door.sender.send(req.method!, target, body.length ? body : undefined, { signal: abort.signal });
    reached(true);
    const headers: Record<string, string> = {};
    answer.headers.forEach((value, name) => {
      if (!HOP_BY_HOP.has(name)) headers[name] = value;
    });
    res.writeHead(answer.status, headers);
    if (req.method === "GET" && url.pathname === "/supervisor/state" && answer.ok) {
      const text = await answer.text();
      res.end(text);
      let state: { supervisor?: { startedAt?: unknown } } | undefined;
      try {
        state = JSON.parse(text);
      } catch {}
      const started = state?.supervisor?.startedAt;
      if (typeof started !== "string" || started === supervisorStarted) return;
      onPaired?.(door.device.id);
      supervisorStarted = started;
      return;
    }
    if (!answer.body) return void res.end();
    pipeline(Readable.fromWeb(answer.body as any), res, () => {});
  }

  const server = http.createServer(async (req, res) => {
    req.on("error", () => {});
    res.on("error", () => {});
    try {
      const url = new URL(req.url ?? "/", "http://program");
      const file = url.pathname === "/" ? "index.html" : url.pathname.startsWith("/client/") ? decodeURIComponent(url.pathname.slice("/client/".length)) : undefined;
      if (file !== undefined && req.method === "GET") {
        admit(req, false);
        return sendFile(res, file);
      }
      // A source's icon is loaded by an <img>, which sends no header, and holds nothing.
      admit(req, !icon(req.method!, url.pathname));
      if (url.pathname.startsWith("/view/")) throw new Refused(404, "The client program does not serve the engine's view: the client has its own.");
      if (url.pathname === "/program/status" && req.method === "GET") {
        const remember = remembered?.kind ?? null;
        const door = await paired(home).catch((error) => {
          if (error instanceof KeyShut) return "shut" as const;
          throw error;
        });
        if (door === "shut") return send(res, 200, { paired: false, keyShut: true, remember });
        const key = keyKeptBy();
        if (!door) return send(res, 200, { paired: false, ...(keyLost(home) ? { keyLost: true } : {}), remember });
        if (door.ownHome && (await thisMac?.homeGone())) {
          forgetWays(home);
          for (const file of [homePaths(home).device, homePaths(home).frontDoor, homePaths(home).remembered]) rmSync(file, { force: true });
          log("This device forgot its home on this computer, which is gone, so it can be set up again.");
          await followAgain();
          return send(res, 200, { paired: false, remember });
        }
        if (door.ownHome && (await thisMac?.notSetUp())) return send(res, 200, { paired: false, remember });
        const here = await door.here();
        const anew = !here && (await otherHomeHere(home)) !== undefined;
        return send(res, 200, {
          paired: true, device: door.device, frontDoor: door.address, key, ...(key === "file" ? { keyFile: homePaths(home).device } : {}), remember,
          here, restart: here && (thisMac?.canRestart() ?? false), logs: showLogs !== undefined, anew,
        });
      }
      if (url.pathname === "/program/way" && req.method === "GET") return send(res, 200, { way: (await paired(home))?.way() ?? null });
      if (url.pathname === "/program/routes" && req.method === "GET") {
        const door = await paired(home);
        return send(res, 200, door ? await door.routes.status() : { saved: [] });
      }
      if (url.pathname === "/program/routes/test" && req.method === "POST") {
        const { address } = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const door = await paired(home);
        return send(res, 200, { reached: typeof address === "string" && !!door && await door.routes.test(address) });
      }
      if (url.pathname === "/program/routes/reset" && req.method === "POST") {
        (await paired(home))?.reset();
        return send(res, 200, {});
      }
      const remembering = /^\/program\/(remember|unlock|forget)$/.exec(url.pathname);
      if (remembering && req.method === "POST") {
        if (!remembered) throw new Refused(409, "This device cannot remember the password: it has no protected store of the system.");
        const door = await paired(home);
        if (!door) throw new Refused(409, "The client program is not paired with a front door yet.");
        const input = (await readBody(req)).toString("utf8");
        let password: unknown;
        try {
          password = input ? JSON.parse(input).password : undefined;
        } catch {
          throw new Refused(400, "The request body is not valid JSON."); // never the parser's words: they quote the body
        }
        const how = remembering[1]!;
        if (how === "unlock") return send(res, 200, await remembered.unlock(door));
        await (how === "remember" ? remembered.remember(door, password) : remembered.forget(door));
        return send(res, 200, {});
      }
      if (url.pathname === "/program/unpaired" && req.method === "POST") {
        let asked: boolean;
        try {
          asked = JSON.parse((await readBody(req)).toString("utf8") || "{}").asked === true;
        } catch {
          throw new Refused(400, "The request body is not valid JSON.");
        }
        if (!asked) {
          const door = await paired(home);
          if (!door) return send(res, 200, {});
          const refused = await door.client.state().then(() => undefined, (error: unknown) => error);
          if (!notLetIn(refused)) {
            if (refused) throw refused;
            throw new Refused(409, "This device is still paired with your home.");
          }
        } else log("This device forgot its home, as the person asked, to pair with another one.");
        forgetWays(home);
        for (const file of [homePaths(home).device, homePaths(home).frontDoor, homePaths(home).remembered]) rmSync(file, { force: true });
        await followAgain();
        return send(res, 200, {});
      }
      if (url.pathname === "/program/pair" && req.method === "POST") {
        const { link, name } = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        if (typeof link !== "string" || typeof name !== "string" || !name.trim()) throw new Refused(400, "Give the pairing link and a name for this device.");
        const pairing = await pairProgram(home, link, name.trim());
        onPaired?.(pairing.device.id);
        await followAgain();
        return send(res, 201, pairing);
      }
      if (url.pathname === "/program/host" && req.method === "GET") {
        return send(res, 200, thisMac ? await thisMac.state() : { kind: "none", why: "elsewhere", removable: false });
      }
      if (url.pathname === "/program/install" && req.method === "POST") {
        if (!thisMac) throw new Refused(409, "This program does not set up the computer it runs on.");
        try {
          return send(res, 202, await thisMac.start());
        } catch (error) {
          throw new Refused(409, (error as Error).message);
        }
      }
      if (url.pathname === "/program/uninstall" && req.method === "POST") {
        if (!thisMac) throw new Refused(409, "This program does not set up the computer it runs on.");
        const { data } = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        if (typeof data !== "boolean") throw new Refused(400, "Say whether the home goes too: {\"data\": true} or false.");
        try {
          await thisMac.remove({ data });
        } catch (error) {
          throw new Refused(409, (error as Error).message);
        }
        await followAgain();
        return send(res, 200, {});
      }
      if (url.pathname === "/program/update" && req.method === "GET") {
        const pending = await thisMac?.pendingUpdate();
        return send(res, 200, {
          app: appUpdate ? { version: appUpdate.version, newest: appUpdate.newest(), download: appUpdate.download(), urgent: appUpdate.urgent(), ...(appUpdate.byHand ? { byHand: true } : {}), state: appUpdate.state() } : null,
          thisMac: thisMac && pending ? { version: pending, state: await thisMac.state() } : null,
        });
      }
      if (url.pathname === "/program/update" && req.method === "POST") {
        const { version } = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        if (typeof version !== "string") throw new Refused(400, "Name the release: {\"version\": \"<the newest>\"}.");
        try {
          if (appUpdate && compareVersions(version, appUpdate.version) > 0) return send(res, 202, { app: await appUpdate.start(version) });
          if (thisMac && (await thisMac.pendingUpdate()) === version) return send(res, 202, { thisMac: await thisMac.update() });
        } catch (error) {
          throw new Refused(409, (error as Error).message);
        }
        throw new Refused(409, "This program does not update to that release.");
      }
      if (url.pathname === "/program/update/check" && req.method === "POST") {
        return send(res, 200, { outcome: appUpdate ? await appUpdate.look() : "unavailable" });
      }
      if (url.pathname === "/program/update/finish" && req.method === "POST") {
        if (!appUpdate) throw new Refused(409, "This program does not update itself.");
        try {
          return send(res, 202, { app: await appUpdate.finish() });
        } catch (error) {
          throw new Refused(409, (error as Error).message);
        }
      }
      if (url.pathname === "/program/home/restart" && req.method === "POST") {
        const door = await paired(home);
        if (!thisMac?.canRestart() || !door || !(await door.here())) throw new Refused(409, "The app restarts only a home it set up on this computer, the one this device is paired with.");
        try {
          await thisMac.restart();
        } catch (error) {
          throw new Refused(409, (error as Error).message);
        }
        return send(res, 200, {});
      }
      if (url.pathname === "/program/home/pair-here" && req.method === "POST") {
        const port = await otherHomeHere(home);
        const supervisor = supervisorHomeOf(home);
        if (port === undefined || supervisor === undefined) throw new Refused(409, "No other home runs on this computer.");
        const before = await paired(home);
        const answers = before && await before.fetch(`${before.address}/supervisor/health`, { method: "GET", signal: AbortSignal.timeout(5_000) })
          .then(async (r) => (await r.arrayBuffer(), r.status === 200 || r.status === 423), () => false);
        if (answers) return send(res, 409, { code: "home answers" });
        const link = await askPairingLink(supervisor, 10_000);
        if (link === "first only") return send(res, 409, { code: "first device only" });
        if (link === undefined) throw new Refused(502, "Your Canvas on this computer gave no pairing link.");
        const local = `https://127.0.0.1:${port}/${link.slice(link.indexOf("#"))}`;
        const pairing = await pairProgram(home, local, computerName(), true);
        rmSync(homePaths(home).remembered, { force: true });
        log("Paired again with Your Canvas on this computer, which was set up anew, as the person asked.");
        onPaired?.(pairing.device.id);
        await followAgain();
        return send(res, 201, pairing);
      }
      if (url.pathname === "/program/log" && req.method === "GET") {
        const door = await paired(home).catch(() => undefined);
        return send(res, 200, { lines: appLogLines(home, [computerName(), ...(door ? [door.device.name] : [])]), platform: process.platform, arch: process.arch });
      }
      if (url.pathname === "/program/home/logs" && req.method === "POST") {
        if (!showLogs) throw new Refused(409, "This program does not show logs.");
        showLogs();
        return send(res, 200, {});
      }
      const [toggle, what, none] = url.pathname === "/program/login" ? [login, "starts at login", "does not start at login"]
        : url.pathname === "/program/dock" ? [dock, "stays in the Dock", "has no Dock"] : [null];
      if (toggle !== null && req.method === "GET") return send(res, 200, { offered: toggle !== undefined, on: toggle?.on() ?? false });
      if (toggle !== null && req.method === "PUT") {
        const { on } = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        if (typeof on !== "boolean") throw new Refused(400, `Say whether it ${what}: {"on": true} or false.`);
        if (!toggle) throw new Refused(409, `This program ${none}.`);
        toggle.set(on);
        return send(res, 200, { offered: true, on: toggle.on() });
      }
      if (url.pathname === "/program/notices" && req.method === "GET") return send(res, 200, noticeState());
      if (url.pathname === "/program/notices" && req.method === "PUT") {
        const { on, lang } = JSON.parse((await readBody(req)).toString("utf8") || "{}");
        const validLang = lang === "en" || lang === "nl" ? lang : undefined;
        if (lang !== undefined && !validLang) throw new Refused(400, "Give a known language: en or nl.");
        if (on === undefined && validLang) {
          setNoticesLang(home, validLang);
          return send(res, 200, noticeState());
        }
        if (typeof on !== "boolean") throw new Refused(400, "Say whether notices are on: {\"on\": true} or false.");
        if (!notices) throw new Refused(409, "This computer gets no notices from the client program. Switch on this page's own notifications instead.");
        if (on) await notices.ask();
        setNoticesOn(home, on, validLang);
        await followAgain();
        return send(res, 200, noticeState());
      }
      if (url.pathname === "/supervisor/pair") throw new Refused(404, "This page pairs through the client program: POST /program/pair.");
      if (url.pathname === "/supervisor/encryption/remember") throw new Refused(403, "This page remembers the password through the client program: POST /program/remember.");
      return await passOn(req, res, url);
    } catch (error) {
      if (error instanceof Refused) return send(res, error.status, { error: error.message });
      if (error instanceof FrontDoorError) {
        if (error.status === 0) reached(false, error.message);
        if (error.status === 0 && !res.headersSent) res.setHeader(UNREACHABLE_HEADER, "1");
        return send(res, error.status || 502, error.coded ? { ...error.coded, ...(error.kind ? { kind: error.kind } : {}) } : { error: error.message, ...(error.kind ? { kind: error.kind } : {}) });
      }
      if (error instanceof Error && error.name === "AbortError") return void res.end();
      if (error instanceof Error) return send(res, 400, { error: error.message });
      send(res, 500, { error: "Something went wrong inside the client program." });
    }
  });

  // The sign-in view's WebSocket: with its Host and no Origin, as the front door's contract says. Its socket is no longer
// the server's, so closing the program ends it itself.
  const sockets = new Set<Duplex>();
  server.on("upgrade", async (req: IncomingMessage, client: Duplex, head: Buffer) => {
    client.on("error", () => {});
    sockets.add(client);
    client.on("close", () => sockets.delete(client));
    const refuse = (status: number, words: string) => client.end(`HTTP/1.1 ${status} ${words}\r\ncontent-type: text/plain\r\nconnection: close\r\n\r\n${words}\n`);
    try {
      admit(req, false);
      if (req.headers.origin === undefined) throw new Refused(403, "The view opens from the client's own page.");
    } catch (error) {
      return refuse((error as Refused).status, "Forbidden");
    }
    const url = new URL(req.url ?? "/", "http://program");
    if (!url.pathname.startsWith("/view-socket/")) return refuse(404, "Not Found");
    const door = await paired(home).catch(() => undefined);
    if (!door) return refuse(409, "Conflict");
    let upstream: Duplex;
    let host: string;
    try {
      ({ socket: upstream, host } = await door.open());
    } catch {
      return refuse(502, "Bad Gateway");
    }
    const keep = new Set(["sec-websocket-key", "sec-websocket-version", "sec-websocket-protocol", "sec-websocket-extensions"]);
    const lines = [`GET ${req.url} HTTP/1.1`, `Host: ${host}`, "Upgrade: websocket", "Connection: Upgrade"];
    for (let i = 0; i < req.rawHeaders.length; i += 2) if (keep.has(req.rawHeaders[i]!.toLowerCase())) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
    upstream.write(`${lines.join("\r\n")}\r\n\r\n`);
    if (head.length) upstream.write(head);
    upstream.on("error", () => client.destroy());
    client.on("close", () => upstream.destroy());
    upstream.on("close", () => client.destroy());
    upstream.pipe(client);
    client.pipe(upstream);
  });
  server.on("clientError", (_e, socket) => socket.destroy());

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  const bound = (server.address() as AddressInfo).port;
  hosts = new Set([`127.0.0.1:${bound}`, `localhost:${bound}`]);
  origins = new Set([...hosts].map((h) => `http://${h}`));
  base = `http://127.0.0.1:${bound}`;
  await followAgain();
  return {
    port: bound,
    opening: `http://127.0.0.1:${bound}/#session=${secret}`,
    close: () => new Promise<void>((resolve) => {
      following?.close();
      forgetWays(home);
      server.close(() => resolve());
      server.closeAllConnections();
      for (const socket of sockets) socket.destroy();
    }),
  };
}

// The window keeps the page's choices in its origin's storage, so the port must stay the same between launches.
export async function serveOnKeptPort(options: Omit<Parameters<typeof serveClient>[0], "port">): Promise<Awaited<ReturnType<typeof serveClient>>> {
  const file = homePaths(options.home).port;
  let kept: number | undefined;
  try {
    const port = JSON.parse(readFileSync(file, "utf8")).port;
    if (Number.isInteger(port) && port > 0 && port <= 65535) kept = port;
  } catch {}
  let served: Awaited<ReturnType<typeof serveClient>>;
  try {
    served = await serveClient({ ...options, port: kept ?? 0 });
  } catch (error) {
    // Taken, or on Windows in a range the system keeps for itself.
    if (kept === undefined || !["EADDRINUSE", "EACCES"].includes((error as NodeJS.ErrnoException).code ?? "")) throw error;
    served = await serveClient({ ...options, port: 0 });
  }
  if (served.port !== kept) {
    prepareHome(options.home);
    writeFileSync(file, `${JSON.stringify({ port: served.port })}\n`, { mode: 0o600 });
  }
  return served;
}
