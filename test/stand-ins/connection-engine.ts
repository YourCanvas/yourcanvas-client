import { addressesOf, BundleRefused, readShared } from "@yourcanvas/protocol/bundle";
import { createHash, createPublicKey, randomBytes, verify } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import { canonical } from "@yourcanvas/protocol/canonical";
import type { Account, Catalogue, Operation, Package, Session } from "@yourcanvas/protocol/contracts/connection-engine";
import { galleryServersIn, memoryMcp, sampleGalleryServers, sampleRemotes } from "../../src/page/demo/mcp.ts";
import type { Coded, Reason } from "@yourcanvas/protocol/codes";
import { Drift, engineAnswerDrift, engineBodyRefusal, engineEventDrift } from "./contract.ts";
import { type Display, standInDisplay } from "./display.ts";
import { CATALOGUE, type CatalogueSource, catalogueIn, accountsIn, actionsIn, keepTest, operationsIn, packagesIn, sampleOutput, grantFields, grantMatches, setPacing, standardPacing, switchOnOwn, switchOperation, switchVersion, withHeld } from "../../src/page/demo/reads.ts";

export interface Key {
  id: string; publicKey: string; role: "person" | "engine";
}

export interface Seen {
  method: string;
  url: string;
  headers: IncomingMessage["headers"];
  device?: string;
}

const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const send = (res: ServerResponse, status: number, data: unknown) => {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(data));
};
export class Refusal extends Error {
  status: number;
  coded?: Coded;
  constructor(status: number, message: string | Coded) {
    super(typeof message === "string" ? message : message.code);
    this.status = status;
    if (typeof message !== "string") this.coded = message;
  }
  get body(): Record<string, unknown> {
    return this.coded ?? { error: this.message };
  }
}

type Shared = ReturnType<typeof readShared>;
const reachesOf = (read: Shared) => [...addressesOf(read.pkg.source as never), ...((read.pkg.source as { sockets?: { origin: string }[] }).sockets ?? []).map((s) => s.origin)];

function widensOf(before: Shared, after: Shared, reach: (a: string) => object) {
  const had = new Set(reachesOf(before).map((a) => JSON.stringify(reach(a))));
  const added = [...new Set(reachesOf(after).map((a) => JSON.stringify(reach(a))))].filter((a) => !had.has(a)).map((a) => JSON.parse(a));
  const acts = new Map(before.pkg.operations.filter((o) => o.manifest.effect === "action").map((o) => [o.id, o.digest]));
  const actions = after.pkg.operations.filter((o) => o.manifest.effect === "action" && acts.get(o.id) !== o.digest).map((o) => ({ id: o.id, title: o.manifest.title }));
  const requests = JSON.stringify((before.pkg.source as { requests?: unknown }).requests ?? []) !== JSON.stringify((after.pkg.source as { requests?: unknown }).requests ?? []);
  const widens = { ...(added.length ? { addresses: added } : {}), ...(requests ? { requests: true } : {}), ...(actions.length ? { actions } : {}) };
  return Object.keys(widens).length ? widens : undefined;
}

export function standInConnectionEngine({ keys = (): Key[] => [], hostKey = undefined as string | undefined, driftFile = undefined as string | undefined, onDisplay = (_text: string) => {} } = {}) {
  const drift = new Drift(driftFile);
  const imported = new Map<string, { file: string; read: ReturnType<typeof readShared> }>();
  const gallerySignIns = new Map<string, string>();
  const nonces = new Set<string>();
  const seen: Seen[] = [];
  const streams = new Set<ServerResponse>();
  const views = new Map<string, string>();
  let display: Display | undefined;
  const settings = { approvalExpiryMs: 15 * 60_000 };
  const pictures = new Map<string, { type: string; bytes: Uint8Array }>();
  const pacings: Array<{ account: string } & Record<string, unknown>> = [];
  const accounts: { id: string; source: string; name: string; settings: Record<string, unknown>; addedAt: string; session?: Session; pacing?: Account["pacing"]; version?: "browser" | "mcp" }[] = [
    { id: "acc-1", source: "webmail", name: "anna@webmail.test", settings: { server: "mail.webmail.test" }, addedAt: "2026-11-20T09:00:00.000Z", session: { state: "never-signed-in", since: "2026-11-20T09:00:00.000Z" }, pacing: standardPacing() },
  ];
  const setSession = (account: string, state: Session["state"], kind: "sign-in" | "read" | "try-out") => {
    const a = accounts.find((x) => x.id === account)!;
    const at = new Date().toISOString();
    a.session = { state, since: a.session?.state === state ? a.session.since : at, evidence: { kind, at } };
    emit("session state", { account, ...a.session });
  };
  const packages: Package[] = [{ id: "webmail", name: "Webmail", kind: "signed-in", category: "mail", settings: { type: "object", properties: { server: { type: "string" } } }, operations: ["inbox", "send"] }];
  const operations: { source: string; id: string; effect: string; input: Record<string, unknown>; [more: string]: unknown }[] = [
    { source: "webmail", id: "inbox", title: "Read the inbox", description: "The newest mails.", effect: "read", digest: "i".repeat(64), input: {}, output: {}, on: ["acc-1"], test: {} },
    { source: "webmail", id: "send", title: "Send an email", description: "Sends a mail from this account.", effect: "action", digest: "d".repeat(64), input: { type: "object", properties: { to: { type: "string" }, subject: { type: "string" }, body: { type: "string" } } }, output: {}, on: ["acc-1"], free: [], last: {}, sendsOut: true },
  ];
  const mcp = memoryMcp({ accounts: accounts as Account[], operations: operations as unknown as Operation[], emit: (type, data) => emit(type, data),
    remotes: sampleRemotes((h) => h.replace(/\.(app|com|dev)$/, ".test")) });
  const catalogue: { sources: CatalogueSource[]; servers: ReturnType<typeof sampleGalleryServers>; from: Catalogue["from"]; refreshedAt?: string; problem?: Coded } = {
    sources: [{ pkg: packages[0]!, reads: operations.filter((o) => o.source === "webmail") as never }, ...CATALOGUE],
    servers: sampleGalleryServers((h) => h.replace(/\.(app|com|dev)$/, ".test")),
    from: "gallery", refreshedAt: new Date().toISOString(),
  };
  const tryouts: { account: string; operation: string; input: unknown; timeZone?: string; lookup?: boolean }[] = [];
  const failing = new Map<string, { reason: string; detail?: string }>();
  const unlisted = new Map<string, string[]>();
  const partial = new Set<string>();
  const log: { id: number; at: string; who: string; event: string; detail: Record<string, unknown> | null }[] = [];
  type TestAllRead = { operation: string; state: string; reason?: string; needs?: string };
  type TestAllView = { account: string; state: string; stopping?: true; startedAt?: string; reads: TestAllRead[] };
  type TestAllJob = { view: TestAllView; stopped?: string; abort: AbortController };
  const testAll = {
    stepMs: 300,
    stopDelayMs: 0,
    outcomes: new Map<string, { state: "skipped" | "nothing-to-test-with" | "needs-a-value"; needs?: string }>(),
    jobs: new Map<string, TestAllJob>(),
  };
  const stopRest = (job: TestAllJob, reason: string) => {
    job.stopped ??= reason;
    for (const r of job.view.reads) if (r.state === "waiting") Object.assign(r, { state: "not-run", reason });
  };
  async function runTestAll(job: TestAllJob): Promise<void> {
    const tell = () => emit("test all", structuredClone(job.view));
    for (const read of job.view.reads) {
      if (read.state !== "waiting") continue;
      read.state = "running";
      tell();
      await new Promise<void>((r) => {
        const timer = setTimeout(r, testAll.stepMs);
        const onAbort = () => {
          clearTimeout(timer);
          if (testAll.stopDelayMs > 0) setTimeout(r, testAll.stopDelayMs);
          else r();
        };
        if (job.abort.signal.aborted) onAbort();
        else job.abort.signal.addEventListener("abort", onAbort, { once: true });
      });
      if (job.abort.signal.aborted) {
        Object.assign(read, { state: "not-run", reason: "stopped" });
        stopRest(job, "stopped");
        tell();
        continue;
      }
      const said = testAll.outcomes.get(read.operation);
      const operation = operations.find((o) => o.source === accounts.find((a) => a.id === job.view.account)?.source && o.id === read.operation);
      if (said) {
        Object.assign(read, said);
      } else if (operation) {
        const failed = failing.get(operation.id);
        const result = failed ? { outcome: "failed" as const, ...failed } : { outcome: "verified" as const };
        keepTest(operation as never, job.view.account, result);
        if (failed && ["signed-out", "other-account", "challenge"].includes(failed.reason)) setSession(job.view.account, failed.reason as Session["state"], "try-out");
        emit("run finished", { kind: "try-out", account: job.view.account, operation: operation.id, outcome: result.outcome });
        Object.assign(read, failed ? { state: "failed", reason: failed.reason } : { state: "verified" });
        if (failed && ["signed-out", "other-account", "challenge"].includes(failed.reason)) stopRest(job, failed.reason);
      }
      tell();
    }
    delete job.view.stopping;
    job.view.state = job.stopped ? "stopped" : "done";
    tell();
  }
  const switches: { account: string; operation: string; on: unknown; mode?: unknown }[] = [];
  const elicited: Record<string, unknown>[] = [];
  const questions = new Map<string, Record<string, unknown>[]>();
  const switching = { answerAfterMs: 0 };
  const asking = { answerAfterMs: 0 };
  let refuseAccounts: string | undefined;
  const secret = new Set<string>();
  const signInsAsked: { source: string; settings: Record<string, unknown> }[] = [];
  const input = canonical({ to: "bert@webmail.test", subject: "Tomorrow", body: "See you at ten." });
  const fieldsOf = (expiresAt: string, of = input) => canonical({
    account: { id: "acc-1", source: "webmail", name: "anna@webmail.test" }, digest: "d".repeat(64), engine: "stand-in",
    expiresAt, inputSha256: sha256(of), nonce: "n1", operation: "send",
  });
  const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
  const actions = [{
    id: "act-1", status: "pending", account: "acc-1", source: "webmail", operation: "send", digest: "d".repeat(64), askedBy: "token:t1",
    askedAt: new Date().toISOString(), expiresAt, fields: fieldsOf(expiresAt), input, approvedBy: null as string | null, deniedBy: null as string | null,
    reason: null as Reason | null, reasonInput: null as string | null, detail: null as string | null, receipt: null as Record<string, unknown> | null, after: null, settledBy: null, askedAgain: null,
  }];

  function signer(req: IncomingMessage, body: Buffer, { person = true, host = false } = {}): Key | { id: "host"; publicKey: string; role: "host" } {
    const h = req.headers;
    const [id, time, nonce, signature] = [h["yce-device"], h["yce-time"], h["yce-nonce"], h["yce-signature"]].map((v) => (typeof v === "string" ? v : undefined));
    if (!id || !time || !nonce || !signature) throw new Refusal(401, "This request is not signed by a paired device.");
    const device = id === "host" && hostKey ? { id: "host" as const, publicKey: hostKey, role: "host" as const } : keys().find((d) => d.id === id);
    if (!device) throw new Refusal(401, "This device is not on the engine's key list. It may have been revoked; pair it again.");
    const bytes = Buffer.from(canonical({ method: req.method, path: req.url, body: sha256(body), time: Number(time), nonce, device: id }));
    const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: device.publicKey }, format: "jwk" });
    if (!verify(null, bytes, key, Buffer.from(signature, "base64url"))) throw new Refusal(401, "The signature does not match this request.");
    if (Math.abs(Date.now() - Number(time)) > 120_000) throw new Refusal(401, "The request's time is too far from the engine's clock. Check the device's clock.");
    if (nonces.has(nonce)) throw new Refusal(401, "This request was sent before. Each request needs a new one-time number.");
    nonces.add(nonce);
    if (device.role === "host") {
      if (!host) throw new Refusal(403, "The host may not do this.");
      return device;
    }
    if (person && device.role !== "person") throw new Refusal(403, "An engine device may not do this.");
    return device;
  }

  function emit(type: string, data: unknown): void {
    drift.note(engineEventDrift(type, data));
    for (const res of streams) res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  async function handle(req: IncomingMessage, res: ServerResponse, body: Buffer): Promise<void> {
    const url = new URL(req.url ?? "/", "http://engine");
    const entry: Seen = { method: req.method!, url: req.url!, headers: req.headers };
    seen.push(entry);
    const json = (r: ServerResponse, status: number, data: unknown) => (drift.note(engineAnswerDrift(req.method!, req.url!, status, data)), send(r, status, data));
    const other = (status: number) => drift.note(engineAnswerDrift(req.method!, req.url!, status, undefined, false));
    try {
      const route = `${req.method} ${url.pathname}`;
      if (route === "GET /health") return json(res, 200, { version: "0.1.0", startedAt: "2026-11-22T08:00:00.000Z", store: "open" });
      const picture = req.method === "GET" && /^\/pictures\/([0-9a-f]{64})$/.exec(url.pathname);
      if (picture) {
        const got = pictures.get(picture[1]!);
        if (!got) return json(res, 404, { error: "There is no such picture." });
        other(200);
        return void res.writeHead(200, { "content-type": got.type, "x-content-type-options": "nosniff" }).end(got.bytes);
      }
      if (route === "GET /view/view.js") {
        other(200);
        res.writeHead(200, { "content-type": "text/javascript" });
        return void res.end("export function openView() { throw new Error(\"the engine's view ran in the client\"); }\n");
      }
      const caller = signer(req, body, { host: route === "GET /accounts" });
      entry.device = caller.id;
      const wrongBody = engineBodyRefusal(req.method!, req.url!, body);
      if (wrongBody) return json(res, 400, wrongBody);
      const mcpAnswer = mcp.engineRoute(route, JSON.parse(body.toString("utf8") || "{}"));
      if (mcpAnswer) return json(res, ...mcpAnswer);
      if (route === "GET /packages") return json(res, 200, packagesIn(packages, url.searchParams.get("language")));
      if (route === "GET /catalogue") {
        const withdrawn = packages.filter((p) => p.withdrawn).map((p) => p.id);
        const { from, refreshedAt, problem } = catalogue;
        return json(res, 200, { from, ...(refreshedAt ? { refreshedAt } : {}), ...(problem ? { problem } : {}), sources: catalogueIn(catalogue.sources, packages.map((p) => p.id), url.searchParams.get("language"), withdrawn),
          mcpServers: galleryServersIn(catalogue.servers, mcp.servers, url.searchParams.get("language")) });
      }
      if (route === "POST /packages") {
        const asked = JSON.parse(body.toString("utf8") || "{}");
        const entry = catalogue.sources.find((c) => c.pkg.id === asked.source);
        if (!entry) throw new Refusal(404, { code: "source not in catalogue" });
        if (packages.some((p) => p.id === entry.pkg.id)) throw new Refusal(409, { code: "source added already" });
        packages.push({ ...entry.pkg });
        operations.push(...entry.reads.filter((r) => !operations.some((o) => o.source === r.source && o.id === r.id)).map((r) => ({ ...r, ...(r.effect === "read" ? { on: [], test: {} } : {}) })) as never[]);
        emit("source added", { source: entry.pkg.id });
        return json(res, 201, packagesIn([entry.pkg], url.searchParams.get("language"))[0]);
      }
      if (route === "POST /packages/shared" || route === "POST /packages/import") {
        const asked = JSON.parse(body.toString("utf8") || "{}");
        if (typeof asked.file !== "string") throw new Refusal(422, { code: "shared source unreachable", detail: "The stand-in reads no address." });
        let read: ReturnType<typeof readShared>;
        try {
          read = readShared(Buffer.from(asked.file, "utf8"));
        } catch (error) {
          if (error instanceof BundleRefused) throw new Refusal(422, { code: "shared source refused", detail: error.message });
          throw error;
        }
        const reach = (a: string) => (a.startsWith("{settings.") ? { setting: /^\{settings\.([^}]+)\}/.exec(a)![1]! } : { origin: new URL(a).origin });
        const addresses = [...new Map(reachesOf(read).map((a) => [JSON.stringify(reach(a)), reach(a)])).values()];
        const pkg: Package = { id: read.id, name: read.pkg.source.name, kind: read.pkg.kind, category: read.pkg.source.category, settings: read.pkg.source.settings ?? {}, operations: read.pkg.operations.map((o) => o.id), imported: true, addresses };
        const had = packages.find((p) => p.id === read.id);
        const before = imported.get(read.id);
        const have = !had ? "no" : before === undefined || before.file === asked.file ? "same" : "other";
        if (route === "POST /packages/shared") {
          const widens = have === "other" && before ? widensOf(before.read, read, reach) : undefined;
          const like = read.pkg.kind === "signed-in" ? gallerySignIns.get(URL.parse(read.pkg.source.login.url)?.origin ?? "") : undefined;
          return json(res, 200, {
            id: read.id, name: pkg.name, kind: pkg.kind, addresses, have, ...(widens ? { widens } : {}),
            ...(read.pkg.kind === "signed-in" ? { signsInAt: reach(read.pkg.source.login.url) } : {}),
            ...(like ? { signsInLike: like } : {}),
            operations: read.pkg.operations.map((o) => ({ id: o.id, title: o.manifest.title, effect: o.manifest.effect })),
          });
        }
        if (have === "other") {
          packages.splice(packages.indexOf(had!), 1);
          for (let i = operations.length - 1; i >= 0; i--) if (operations[i]!.source === read.id) operations.splice(i, 1);
        }
        imported.set(read.id, { file: asked.file, read });
        if (have !== "same") {
          packages.push(pkg);
          operations.push(...read.pkg.operations.map((o) => ({
            source: read.id, id: o.id, title: o.manifest.title, description: o.manifest.description, effect: o.manifest.effect, digest: o.digest,
            input: o.manifest.input as Record<string, unknown>, output: {}, on: [], ...(o.manifest.effect === "read" ? { test: {} } : { free: [], last: {} }),
          })));
          emit(have === "other" ? "source updated" : "source added", { source: read.id });
        }
        return json(res, 201, pkg);
      }
      if (route === "GET /accounts") {
        const listed = accounts.map((a) => (secret.has(a.source) ? { ...a, settings: {}, secret: Object.keys(a.settings) } : a));
        return json(res, 200, accountsIn(listed, packages, url.searchParams.get("language")));
      }
      if (route === "GET /actions") return json(res, 200, actionsIn(actions, url.searchParams));
      if (route === "GET /operations") return json(res, 200, withHeld(operationsIn(operations, url.searchParams.get("language")) as never[], accounts));
      if (route === "POST /tryouts") {
        const asked = JSON.parse(body.toString("utf8") || "{}");
        tryouts.push(asked);
        const account = accounts.find((a) => a.id === asked.account);
        const operation = operations.find((o) => o.source === account?.source && o.id === asked.operation && o.effect === "read");
        if (!account || !operation) throw new Refusal(404, "There is no such read for this account.");
        const { properties = {}, required = [] } = operation.input as { properties?: Record<string, { enum?: unknown[] }>; required?: string[] };
        const given = asked.input && typeof asked.input === "object" && !Array.isArray(asked.input) ? asked.input : undefined;
        if (!given || required.some((k) => !(k in given)) || (operation.input.additionalProperties === false && Object.keys(given).some((k) => !(k in properties)))
          || Object.entries(given).some(([k, v]) => properties[k]?.enum && !properties[k]!.enum!.includes(v))) {
          throw new Refusal(400, "The input does not fit this operation.");
        }
        const kept = <R extends Parameters<typeof keepTest>[2]>(result: R) => (asked.lookup === true ? { result } : { result, test: keepTest(operation as never, account.id, result) });
        const failed = failing.get(operation.id);
        if (failed) {
          if (["signed-out", "other-account", "challenge"].includes(failed.reason)) setSession(account.id, failed.reason as Session["state"], "try-out");
          return json(res, 200, kept({ outcome: "failed" as const, ...failed, ...(unlisted.has(operation.id) ? { unlisted: unlisted.get(operation.id) } : {}) }));
        }
        setSession(account.id, "signed-in", "try-out");
        const output = sampleOutput(account.source, operation.id, given, account.settings) ?? { items: [{ title: "A post from the stand-in" }] };
        return json(res, 200, kept({ outcome: "verified" as const, output, ...(unlisted.has(operation.id) ? { unlisted: unlisted.get(operation.id) } : {}), ...(partial.has(operation.id) ? { partial: true as const } : {}) }));
      }
      if (route === "GET /log") return json(res, 200, log.slice(-Number(url.searchParams.get("limit") ?? 500)));
      if (route === "POST /accounts") {
        const asked = JSON.parse(body.toString("utf8") || "{}");
        const pkg = packages.find((p) => p.id === asked.source);
        if (!pkg) throw new Refusal(400, "There is no source with this id.");
        if (asked.version === "mcp") {
          if (!pkg.versions) throw new Refusal(400, "This source has one version.");
          const taken = new Set(accounts.filter((a) => a.source === pkg.id).map((a) => a.name));
          let n = 1;
          while (taken.has(n === 1 ? pkg.name : `${pkg.name} ${n}`)) n++;
          const account = { id: `acc-${pkg.id}-${accounts.length + 1}`, source: pkg.id, name: n === 1 ? pkg.name : `${pkg.name} ${n}`, settings: {}, addedAt: new Date().toISOString(),
            session: { state: "never-signed-in" as const, since: new Date().toISOString() }, pacing: standardPacing(), version: "mcp" as const };
          accounts.push(account);
          switchOnOwn(operations as never, account);
          return json(res, 201, account);
        }
        if (pkg.kind !== "open") throw new Refusal(400, `An account of ${pkg.name} is added by signing in to it: POST /sign-ins.`);
        const name = asked.name === undefined ? pkg.name : asked.name;
        if (typeof name !== "string" || !name.trim()) throw new Refusal(400, { code: "connection name missing" });
        const settings = asked.settings ?? {};
        if (refuseAccounts) throw new Refusal(400, refuseAccounts);
        const there = accounts.find((a) => a.source === pkg.id && a.name === name.trim() && canonical(a.settings) === canonical(settings));
        if (there) throw new Refusal(409, { code: "account exists", account: there.id } as never);
        const addedAt = new Date().toISOString();
        const account = { id: `acc-${pkg.id}-${accounts.length + 1}`, source: pkg.id, name: name.trim(), settings, addedAt };
        accounts.push(account);
        switchOnOwn(operations as never, account);
        return json(res, 201, account);
      }
      if (route === "GET /settings") return json(res, 200, settings);
      if (route === "PUT /settings") {
        const ms = JSON.parse(body.toString("utf8") || "{}").approvalExpiryMs;
        if (!Number.isInteger(ms) || ms < 1 || ms > 6 * 3_600_000) throw new Refusal(400, "approvalExpiryMs must be a whole number of milliseconds, at most 6 hours.");
        settings.approvalExpiryMs = ms;
        return json(res, 200, settings);
      }
      if (route === "GET /events") {
        other(200);
        res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
        res.write(": open\n\n");
        streams.add(res);
        res.on("close", () => streams.delete(res));
        return;
      }
      let m: RegExpExecArray | null;
      if ((m = /^GET \/actions\/([^/]+)$/.exec(route))) {
        const action = actions.find((a) => a.id === m![1]);
        return action ? json(res, 200, action) : json(res, 404, { code: "no such action" });
      }
      if ((m = /^POST \/actions\/([^/]+)\/(approve|deny)$/.exec(route))) {
        const action = actions.find((a) => a.id === m![1]);
        if (!action) throw new Refusal(404, { code: "no such action" });
        if (action.status !== "pending") throw new Refusal(409, { code: "action not waiting" });
        if (m[2] === "deny") return json(res, 200, Object.assign(action, { status: "denied", deniedBy: caller.id }));
        const { fields, signature } = JSON.parse(body.toString("utf8"));
        const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: caller.publicKey }, format: "jwk" });
        if (fields !== action.fields || typeof signature !== "string" || !verify(null, Buffer.from(fields), key, Buffer.from(signature, "base64url"))) {
          throw new Refusal(403, "The approval's signature does not match the fields of this action.");
        }
        Object.assign(action, { status: "running", approvedBy: caller.id });
        emit("run finished", { kind: "action", action: action.id, account: action.account, operation: action.operation, outcome: "done" });
        return json(res, 200, action);
      }
      if ((m = /^POST \/actions\/([^/]+)\/elicitation$/.exec(route))) {
        const action = actions.find((a) => a.id === m![1]) as (typeof actions)[number] & { elicitation?: { id: string; message: string } };
        if (!action) throw new Refusal(404, { code: "no such action" });
        const asked = JSON.parse(body.toString("utf8") || "{}");
        if (action.status !== "asking" || asked.question !== action.elicitation?.id) throw new Refusal(409, { code: "action not asking", status: action.status } as Coded);
        elicited.push({ id: action.id, ...asked });
        const answered = { message: action.elicitation!.message, answer: asked.action, ...(asked.content ? { content: asked.content } : {}), by: "person" };
        const before = ((action.receipt as { elicitations?: unknown[] } | null)?.elicitations ?? []);
        delete action.elicitation;
        const next = questions.get(action.id)?.shift();
        Object.assign(action, next ? { status: "asking", elicitation: next, receipt: { elicitations: [...before, answered] } }
          : asked.action === "accept" ? { status: "done", receipt: { elicitations: [...before, answered] } }
          : { status: "failed", reason: "mcp elicitation", receipt: { elicitations: [...before, answered] } });
        if (next) {
          emit("action asking", { id: action.id, account: action.account, operation: action.operation });
          return json(res, 200, action);
        }
        emit("run finished", { kind: "action", action: action.id, account: action.account, operation: action.operation, outcome: action.status });
        return json(res, 200, action);
      }
      if ((m = /^POST \/actions\/([^/]+)\/(done|again)$/.exec(route))) {
        const action = actions.find((a) => a.id === m![1]);
        if (!action) throw new Refusal(404, { code: "no such action" });
        if (action.status !== "uncertain" || action.settledBy) throw new Refusal(409, "This action is not uncertain, or it is settled already.");
        if (m[2] === "done") return json(res, 200, Object.assign(action, { status: "done", settledBy: caller.id }));
        const at = new Date(Date.now() + 15 * 60_000).toISOString();
        const again = { ...action, id: `${action.id}-again`, status: "pending", askedBy: caller.id, askedAt: new Date().toISOString(), expiresAt: at, fields: fieldsOf(at, action.input),
          approvedBy: null, reason: null, reasonInput: null, detail: null, after: null };
        actions.push(again);
        Object.assign(action, { settledBy: caller.id, askedAgain: again.id });
        return json(res, 201, again);
      }
      if ((m = /^DELETE \/packages\/([^/]+)$/.exec(route))) {
        const id = decodeURIComponent(m[1]!);
        if (!packages.some((p) => p.id === id)) throw new Refusal(404, "There is no such source.");
        const mine = accounts.filter((a) => a.source === id).map((a) => a.id);
        if (actions.some((a) => mine.includes(a.account) && a.status === "running")) throw new Refusal(409, { code: "account busy" });
        packages.splice(packages.findIndex((p) => p.id === id), 1);
        for (const a of mine) accounts.splice(accounts.findIndex((x) => x.id === a), 1);
        for (let i = operations.length - 1; i >= 0; i--) if (operations[i]!.source === id) operations.splice(i, 1);
        emit("source removed", { source: id, accounts: mine });
        return json(res, 200, { source: id, accounts: mine });
      }
      if ((m = /^PUT \/accounts\/([^/]+)\/version$/.exec(route))) {
        const id = decodeURIComponent(m[1]!);
        const answer = switchVersion(accounts, packages, operations as never, actions, id, JSON.parse(body.toString("utf8") || "{}"));
        if (answer.status >= 300) {
          const b = answer.body as { code?: string; error?: string };
          throw new Refusal(answer.status, b.code ? (b as Coded) : b.error!);
        }
        if (answer.changed) emit("account changed", { account: id });
        return json(res, 200, answer.body);
      }
      if ((m = /^PUT \/accounts\/([^/]+)\/pacing$/.exec(route))) {
        const asked = JSON.parse(body.toString("utf8") || "{}");
        pacings.push({ account: decodeURIComponent(m[1]!), ...asked });
        const answer = setPacing(accounts, packages, decodeURIComponent(m[1]!), asked);
        if (answer.status >= 300) {
          const b = answer.body as { code?: string; error?: string };
          throw new Refusal(answer.status, b.code ? (b as Coded) : b.error!);
        }
        return json(res, 200, answer.body);
      }
      if ((m = /^GET \/accounts\/([^/]+)\/operations\/([^/]+)\/grant$/.exec(route))) {
        const account = accounts.find((a) => a.id === decodeURIComponent(m![1]!));
        const o = operations.find((x) => x.source === account?.source && x.id === decodeURIComponent(m![2]!) && x.effect === "action");
        if (!account || !o) throw new Refusal(400, "Only an action of an account has Without asking.");
        return json(res, 200, { fields: grantFields(account, o as never, "stand-in") });
      }
      if (route === "POST /actions") {
        const asked = JSON.parse(body.toString("utf8") || "{}");
        const o = operations.find((x) => x.source === accounts.find((a) => a.id === asked.account)?.source && x.id === asked.operation && x.effect === "action");
        if (!o) throw new Refusal(404, "This account's source has no action with this id.");
        const text = canonical(asked.input ?? {});
        const at = new Date(Date.now() + 15 * 60_000).toISOString();
        const made = { ...actions[0]!, id: `act-${actions.length + 1}`, status: "pending", account: asked.account, operation: o.id, askedBy: caller.id, askedAt: new Date().toISOString(),
          expiresAt: at, fields: fieldsOf(at, text), input: text, approvedBy: null, deniedBy: null };
        actions.push(made);
        emit("action pending", { id: made.id, account: made.account, operation: made.operation });
        if (asking.answerAfterMs) await new Promise((r) => setTimeout(r, asking.answerAfterMs));
        return json(res, 201, made);
      }
      if ((m = /^PUT \/accounts\/([^/]+)\/operations\/([^/]+)$/.exec(route))) {
        const asked = JSON.parse(body.toString("utf8") || "{}");
        const account = accounts.find((a) => a.id === decodeURIComponent(m![1]!));
        const operation = decodeURIComponent(m[2]!);
        const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: caller.publicKey }, format: "jwk" });
        const o = operations.find((x) => x.source === account?.source && x.id === operation);
        const signed = (fields: unknown, signature: unknown) => account !== undefined && o !== undefined && grantMatches(fields, account, o as never, "stand-in")
          && typeof signature === "string" && verify(null, Buffer.from(fields as string), key, Buffer.from(signature, "base64url"));
        const answer = switchOperation(operations as never, account, operation, asked, signed);
        switches.push({ account: account?.id ?? "", operation, on: asked.on, ...(asked.mode !== undefined ? { mode: asked.mode } : {}) });
        if (answer.changed) emit("read switched", { account: account!.id, operation, on: (answer.body as { on: boolean }).on, ...((answer.body as { mode?: string }).mode ? { mode: (answer.body as { mode: string }).mode } : {}) });
        if (answer.status >= 300) {
          const b = answer.body as { code?: string; error?: string };
          throw new Refusal(answer.status, b.code ? (b as Coded) : b.error!);
        }
        if (switching.answerAfterMs) await new Promise((r) => setTimeout(r, switching.answerAfterMs));
        return json(res, answer.status, answer.body);
      }
      if ((m = /^(POST|GET|DELETE) \/accounts\/([^/]+)\/test-all$/.exec(route))) {
        const account = accounts.find((a) => a.id === decodeURIComponent(m![2]!));
        if (!account) throw new Refusal(404, { code: "no such account" });
        const job = testAll.jobs.get(account.id);
        if (m[1] === "GET") return json(res, 200, job ? job.view : { account: account.id, state: "none", reads: [] });
        if (m[1] === "DELETE") {
          if (!job) return json(res, 200, { account: account.id, state: "none", reads: [] });
          if (job.view.state === "running" && !job.stopped) {
            job.view.stopping = true;
            stopRest(job, "stopped");
            job.abort.abort();
            emit("test all", structuredClone(job.view));
          }
          return json(res, 200, job.view);
        }
        if (job?.view.state === "running") throw new Refusal(409, { code: "test all running" });
        const reads = operations.filter((o) => o.source === account.source && o.effect === "read").map((o): TestAllRead => {
          const said = testAll.outcomes.get(o.id);
          return said?.state === "needs-a-value" ? { operation: o.id, state: "needs-a-value" } : { operation: o.id, state: "waiting", ...(said?.needs ? { needs: said.needs } : {}) };
        });
        const started: TestAllJob = { view: { account: account.id, state: "running", startedAt: new Date().toISOString(), reads }, abort: new AbortController() };
        testAll.jobs.set(account.id, started);
        const plan = structuredClone(started.view);
        void runTestAll(started);
        return json(res, 202, plan);
      }
      if ((m = /^POST \/accounts\/([^/]+)\/sign-in$/.exec(route))) {
        const account = accounts.find((a) => a.id === m![1]);
        return json(res, 201, { id: "sign-1", source: account?.source ?? "", account: m[1], state: "open", startedAt: new Date().toISOString() });
      }
      if (route === "POST /sign-ins") {
        const asked = JSON.parse(body.toString("utf8") || "{}");
        const pkg = packages.find((p) => p.id === asked.source && p.kind !== "open");
        if (!pkg) throw new Refusal(400, "There is no source with this id.");
        signInsAsked.push({ source: pkg.id, settings: asked.settings ?? {} });
        return json(res, 201, { id: "sign-1", source: pkg.id, state: "open", startedAt: new Date().toISOString() });
      }
      if ((m = /^POST \/sign-ins\/([^/]+)\/view$/.exec(route))) {
        const link = randomBytes(9).toString("base64url");
        views.set(link, caller.id);
        return json(res, 200, { socket: `/view-socket/${link}`, expiresAt: new Date(Date.now() + 60_000).toISOString() });
      }
      if ((m = /^POST \/sign-ins\/([^/]+)\/paste$/.exec(route))) {
        display?.type(JSON.parse(body.toString("utf8")).text);
        return json(res, 200, { id: m[1], source: "webmail", state: "open", startedAt: new Date().toISOString() });
      }
      if (route === "DELETE /sign-ins/sign-1") return json(res, 200, { id: "sign-1", source: "webmail", state: "cancelled", startedAt: new Date().toISOString() });
      json(res, 404, { error: `There is no ${req.method} ${url.pathname}.` });
    } catch (error) {
      if (error instanceof Refusal) return json(res, error.status, error.body);
      json(res, 500, { error: String(error) });
    }
  }

  function upgrade(req: IncomingMessage, socket: Duplex): void {
    seen.push({ method: req.method!, url: req.url!, headers: req.headers });
    const origin = req.headers.origin;
    const link = /^\/view-socket\/([^/]+)$/.exec(req.url ?? "")?.[1];
    if ((origin !== undefined && new URL(origin).host !== req.headers.host) || !link || !views.delete(link)) {
      return void socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    }
    const accept = createHash("sha1").update(`${req.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    // A browser that asked for a subprotocol fails the handshake without it.
    const binary = String(req.headers["sec-websocket-protocol"] ?? "").split(",").map((p) => p.trim()).includes("binary") ? "Sec-WebSocket-Protocol: binary\r\n" : "";
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n${binary}\r\n`);
    display = standInDisplay(socket, onDisplay);
  }

  return {
    handle, upgrade, emit, seen, display: () => display, drift, mcp, actions, elicited, questions, settings, pictures, accounts, pacings, setSession, packages, operations, tryouts, switches, switching, asking, failing, unlisted, partial, log, catalogue, testAll, imported, gallerySignIns,
    refuseAccounts: (why: string | undefined) => void (refuseAccounts = why),
    secret,
    signInsAsked,
    addedBySignIn: (name: string) => {
      const { source, settings } = signInsAsked.at(-1)!;
      const at = new Date().toISOString();
      const account = { id: `acc-${source}-${accounts.length + 1}`, source, name, settings, addedAt: at, session: { state: "signed-in" as const, since: at, evidence: { kind: "sign-in" as const, at } } };
      accounts.push(account);
      switchOnOwn(operations as never, account);
      emit("sign-in state", { id: "sign-1", source, account: account.id, state: "signed in", startedAt: at, endedAt: at });
      return account;
    },
    check: (req: IncomingMessage, body: Buffer) => signer(req, body),
    endStreams: () => {
      for (const res of streams) res.end();
      streams.clear();
    },
  };
}

export type StandInConnectionEngine = ReturnType<typeof standInConnectionEngine>;
