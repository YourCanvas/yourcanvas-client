import type { Account, CatalogueServer, McpProbe, McpServer, McpTool, Operation } from "@yourcanvas/protocol/contracts/connection-engine";
import type { Coded } from "@yourcanvas/protocol/codes";
import type { McpDiscovered, McpHost, McpHostRecord } from "../../lib/types.ts";

export interface RemoteTool {
  name: string;
  title: string;
  description: string;
  input: Record<string, unknown>;
  hints?: { readOnly?: boolean; destructive?: boolean };
}

export interface SampleRemote {
  url: string;
  name: string;
  tools: RemoteTool[];
  asks: "nothing" | "key" | "sign-in";
  key?: string;
  issuer?: string;
  needsClient?: boolean;
  home?: boolean;
  email?: string;
  contextChoices?: Array<{ id: string; name: string; detail?: string }>;
}

interface Words { title: string; description: string; input: Record<string, unknown> }
interface Kept {
  name: string; recorded: Words | null; digest: string | null; listed: Words | null; listedDigest: string | null;
  hints: Record<string, unknown>; on: boolean; mode: "ask" | "free";
}
interface Server {
  account: string; url: string; addedAt: string; listedAt: string | null; problem: Coded | null; keyed: boolean; named: boolean; tools: Kept[];
  contextChoices?: Array<{ id: string; name: string; detail?: string }>;
  contextChosen?: string;
}

export function sampleDigest(name: string, w: Words): string {
  const text = JSON.stringify([name, w.title, w.description, w.input]);
  let out = "";
  for (let seed = 0; out.length < 64; seed++) {
    let h = 2166136261 ^ seed;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    out += (h >>> 0).toString(16).padStart(8, "0");
  }
  return out.slice(0, 64);
}

type Answer = [number, unknown];
const coded = (status: number, c: Coded): Answer => [status, c];
const plain = (status: number, error: string): Answer => [status, { error }];

function address(typed: unknown): string | undefined {
  if (typeof typed !== "string") return undefined;
  try {
    const u = new URL(typed.trim());
    if ((u.protocol !== "https:" && u.protocol !== "http:") || !u.hostname || u.username || u.password || u.hash) return undefined;
    return u.href;
  } catch {
    return undefined;
  }
}

export function memoryMcp({ accounts, operations, emit = () => {}, remotes = [] }: {
  accounts: Account[];
  operations: Operation[];
  emit?: (type: string, data: unknown) => void;
  remotes?: SampleRemote[];
}) {
  const servers: Server[] = [];
  const host = new Map<string, { url: string; key: string | null; home: boolean; signIn?: { issuer: string; signedIn: boolean; signedInAt: string; email?: string }; savedAt: string }>();
  const pending = new Map<string, { account: string; url: string; issuer: string; code: string; at: number; error?: string; claim?: { name?: string } }>();
  const signIns: Record<string, unknown>[] = [];
  const clients = new Map<string, { id: string; secret: boolean; servers: string[]; savedAt: string }>();
  let next = 1;

  const accountOf = (id: string) => accounts.find((a) => a.id === id && a.kind === "mcp");
  const signsIn = (id: string) => accountOf(id) ?? accounts.find((a) => a.id === id && a.version !== undefined);
  const serverOf = (id: string) => servers.find((s) => s.account === id);
  const remoteAt = (url: string) => remotes.find((r) => r.url === url);

  function reach(account: string | undefined, url: string): { remote: SampleRemote; keyed: boolean } | Coded {
    const remote = remoteAt(url);
    if (!remote) return { code: "mcp unreachable" };
    const record = account ? host.get(account) : undefined;
    if (remote.home && !(record?.home && record.url === url)) return { code: "mcp home network" };
    if (!remote.home && url.startsWith("http:")) return { code: "mcp not https" };
    const keyed = !!record && record.url === url && (record.key !== null || record.signIn?.signedIn === true);
    if (remote.asks === "key" && !(keyed && record!.key === remote.key)) return { code: "mcp needs key" };
    if (remote.asks === "sign-in" && !(keyed && record!.signIn?.signedIn)) return { code: "mcp needs key" };
    return { remote, keyed };
  }

  const words = (t: RemoteTool): Words => ({ title: t.title, description: t.description, input: t.input });
  const toolView = (k: Kept): McpTool => {
    const state = k.listed === null ? "removed" : k.recorded === null ? "new" : k.digest !== k.listedDigest ? "changed" : "active";
    const shown = k.recorded ?? k.listed!;
    return {
      name: k.name, ...shown, ...(k.digest ? { digest: k.digest } : {}), state, on: k.on, mode: k.mode, hints: { ...k.hints },
      ...(state === "new" || state === "changed" ? { listed: { ...k.listed!, digest: k.listedDigest! } } : {}),
    };
  };
  const view = (s: Server): McpServer => {
    const context = s.contextChoices !== undefined ? (() => {
      const chosen = s.contextChosen !== undefined
        ? (s.contextChoices.some((c) => c.id === s.contextChosen) ? s.contextChosen : undefined)
        : (s.contextChoices.length === 1 ? s.contextChoices[0]!.id : undefined);
      return { choices: s.contextChoices.map((c) => ({ ...c })), ...(chosen !== undefined ? { chosen } : {}) };
    })() : undefined;
    return {
      account: s.account, url: s.url, name: accountOf(s.account)?.name ?? new URL(s.url).hostname, addedAt: s.addedAt,
      listedAt: s.listedAt, problem: s.problem, keyed: s.keyed, tools: s.tools.map(toolView),
      ...(context ? { context } : {}),
    };
  };

  function relist(): void {
    for (let i = operations.length - 1; i >= 0; i--) if (operations[i]!.source.startsWith("mcp:")) operations.splice(i, 1);
    for (const s of servers) {
      for (const k of s.tools) {
        if (!k.recorded) continue;
        const usable = k.on && k.digest === k.listedDigest;
        const effect = k.mode === "free" ? "read" : "action";
        operations.push({
          source: `mcp:${s.account}`, id: k.name, title: k.recorded.title, description: k.recorded.description, effect, digest: k.digest!,
          input: { type: "object" }, output: { type: "object" }, ...(effect === "read" ? { on: usable ? [s.account] : [] } : {}),
        } as Operation);
      }
    }
  }
  const changed = (account: string) => (relist(), emit("mcp server changed", { account }));

  function refresh(s: Server): void {
    const got = reach(s.account, s.url);
    if ("code" in got) {
      s.problem = got;
      if (got.code === "mcp needs key" || got.code === "mcp needs sign-in") s.contextChoices = undefined;
      return changed(s.account);
    }
    const first = s.listedAt === null;
    const seen = new Set<string>();
    for (const t of got.remote.tools) {
      seen.add(t.name);
      const w = words(t);
      const digest = sampleDigest(t.name, w);
      const k = s.tools.find((x) => x.name === t.name);
      if (!k) {
        s.tools.push({ name: t.name, recorded: first ? w : null, digest: first ? digest : null, listed: w, listedDigest: digest, hints: { ...t.hints }, on: first, mode: "ask" });
        continue;
      }
      if (k.digest !== null && digest !== k.digest && k.listedDigest !== digest) Object.assign(k, { on: false, mode: "ask" });
      Object.assign(k, { listed: w, listedDigest: digest, hints: { ...t.hints } });
    }
    s.tools = s.tools.flatMap((k) => (seen.has(k.name) ? [k] : k.recorded === null ? [] : [Object.assign(k, { listed: null, listedDigest: null, on: false, mode: "ask" as const })]));
    const account = accountOf(s.account);
    if (account && first && !s.named) account.name = got.remote.name;
    Object.assign(s, {
      listedAt: new Date().toISOString(), problem: null, keyed: got.keyed,
      ...(got.remote.contextChoices !== undefined ? { contextChoices: got.remote.contextChoices.map((c) => ({ ...c })) } : {}),
    });
    changed(s.account);
  }

  function add(url: string, name?: string): Server {
    const id = `mcp-${next++}`;
    accounts.push({ id, source: `mcp:${id}`, name: name ?? new URL(url).hostname, settings: { url }, addedAt: new Date().toISOString(), kind: "mcp" });
    const s: Server = { account: id, url, addedAt: new Date().toISOString(), listedAt: null, problem: null, keyed: false, named: name !== undefined, tools: [] };
    servers.push(s);
    refresh(s);
    return s;
  }

  const record = (account: string): McpHostRecord => {
    const r = host.get(account)!;
    return {
      account, url: r.url, key: r.key !== null, home: r.home, savedAt: r.savedAt,
      ...(r.signIn ? { signIn: { issuer: r.signIn.issuer, client: "document" as const, signedIn: r.signIn.signedIn, signedInAt: r.signIn.signedInAt, ...(r.signIn.email ? { email: r.signIn.email } : {}) } } : {}),
    };
  };

  const codeFor = (authorize: string) => {
    const state = new URL(authorize).searchParams.get("state")!;
    return `yc-oauth-1:${state}.${pending.get(state)?.code ?? "gone"}`;
  };
  const appLinkFor = (authorize: string, error?: string) => {
    const state = new URL(authorize).searchParams.get("state")!;
    return error ? `yourcanvas://oauth/return#error=${error}&state=${state}` : `yourcanvas://oauth/return#code=${pending.get(state)?.code ?? "gone"}&state=${state}`;
  };

  function returned(text: string): { state: string; code?: string; error?: string } | undefined {
    const t = text.trim();
    const copy = /^yc-oauth-1:([\w-]+)\.([\w-]+)$/.exec(t);
    if (copy) return { state: copy[1]!, code: copy[2]! };
    const at = /^(?:yourcanvas:\/\/oauth\/return|https:\/\/yourcanvas\.ai\/oauth\/return)[?#](.*)$/.exec(t);
    if (!at) return undefined;
    const q = new URLSearchParams(at[1]);
    const state = q.get("state");
    if (!state) return undefined;
    return { state, ...(q.get("code") ? { code: q.get("code")! } : {}), ...(q.get("error") ? { error: q.get("error")! } : {}) };
  }

  function engineRoute(route: string, input: Record<string, unknown>): Answer | undefined {
    let m: RegExpExecArray | null;
    if (route === "GET /mcp-servers") return [200, servers.map(view)];
    if (route === "POST /mcp-servers/probe") {
      const url = address(input.url);
      if (!url) return coded(422, { code: "mcp address invalid" });
      const got = reach(undefined, url);
      const probe: McpProbe = "code" in got ? { url, problem: got } : { url, name: got.remote.name, tools: got.remote.tools.length, problem: null };
      return [200, probe];
    }
    if (route === "POST /mcp-servers") {
      const url = address(input.url);
      if (!url) return coded(422, { code: "mcp address invalid" });
      if (input.name !== undefined && (typeof input.name !== "string" || !input.name.trim() || input.name.length > 100)) return plain(400, "Give the server a name of at most 100 characters, or none.");
      if (servers.some((s) => s.url === url)) return coded(409, { code: "account exists" });
      return [201, view(add(url, typeof input.name === "string" ? input.name.trim() : undefined))];
    }
    if ((m = /^(GET|POST) \/mcp-servers\/([^/]+)(\/refresh)?$/.exec(route))) {
      const s = serverOf(decodeURIComponent(m[2]!));
      if (!s) return coded(404, { code: "no such account" });
      if (m[1] === "POST" && m[3]) refresh(s);
      else if (m[1] === "POST" || m[3]) return undefined;
      return [200, view(s)];
    }
    if ((m = /^PUT \/mcp-servers\/([^/]+)\/context$/.exec(route))) {
      const s = serverOf(decodeURIComponent(m[1]!));
      if (!s) return coded(404, { code: "no such account" });
      if (!s.contextChoices) return plain(400, "This server has no workspace to choose.");
      if (typeof input.choice !== "string" || !s.contextChoices.some((c) => c.id === input.choice)) return plain(400, "This server has no such workspace.");
      s.contextChosen = input.choice;
      changed(s.account);
      return [200, view(s)];
    }
    if ((m = /^PUT \/mcp-servers\/([^/]+)\/tools\/([^/]+)$/.exec(route))) {
      const s = serverOf(decodeURIComponent(m[1]!));
      if (!s) return coded(404, { code: "no such account" });
      const k = s.tools.find((x) => x.name === decodeURIComponent(m![2]!));
      if (!k) return coded(404, { code: "no such mcp tool" });
      const on = typeof input.on === "boolean" ? input.on : k.on;
      const mode = input.mode === "ask" || input.mode === "free" ? input.mode : k.mode;
      if (on && k.listed === null) return coded(409, { code: "no such mcp tool" });
      const takes = on && k.listedDigest !== k.digest;
      if ((takes || (on && input.digest !== undefined)) && input.digest !== k.listedDigest) return coded(409, { code: "mcp tool changed", digest: k.listedDigest! });
      const was = JSON.stringify([k.on, k.mode, k.digest]);
      Object.assign(k, { on, mode }, takes ? { recorded: k.listed, digest: k.listedDigest } : {});
      if (JSON.stringify([k.on, k.mode, k.digest]) !== was) changed(s.account);
      return [200, toolView(k)];
    }
    if (route === "POST /tryouts" && typeof input.account === "string" && accountOf(input.account)) {
      const s = serverOf(input.account)!;
      const k = s.tools.find((x) => x.name === input.operation);
      if (!k?.recorded || !k.on || k.mode !== "free" || k.digest !== k.listedDigest) return plain(404, "This account's source has no operation with this id.");
      const got = reach(s.account, s.url);
      const at = new Date().toISOString();
      if ("code" in got) return [200, { result: { outcome: "failed", reason: got.code }, test: { at, outcome: "failed", reason: got.code } }];
      return [200, { result: { outcome: "verified", output: { text: `${k.recorded.title}: 3 found.\nFix the login page\nPlan the Nordhaven offer\nReview the March invoices` } }, test: { at, outcome: "verified" } }];
    }
    if ((m = /^DELETE \/accounts\/([^/]+)$/.exec(route))) {
      const id = decodeURIComponent(m[1]!);
      const a = accountOf(id);
      if (!a) return undefined;
      accounts.splice(accounts.indexOf(a), 1);
      servers.splice(servers.findIndex((s) => s.account === id), 1);
      host.delete(id);
      relist();
      emit("account removed", { account: id, source: a.source });
      return [200, { account: id, source: a.source }];
    }
    return undefined;
  }

  function hostRoute(route: string, input: Record<string, unknown>): Answer | undefined {
    if (!/^\w+ \/supervisor\/mcp(\/|$)/.test(route)) return undefined;
    if (route === "GET /supervisor/mcp") return [200, { servers: [...host.keys()].map(record), clients: [...clients].map(([issuer, c]) => ({ issuer, clientId: c.id, secret: c.secret, servers: c.servers, savedAt: c.savedAt })) } satisfies McpHost];
    const account = typeof input.account === "string" ? input.account : undefined;
    if (route === "POST /supervisor/mcp/set") {
      if (!account || !accountOf(account)) return coded(404, { code: "no such account" });
      const url = address(input.url);
      if (!url) return coded(422, { code: "mcp address invalid" });
      if (typeof input.key === "string" && !input.key.trim()) return coded(422, { code: "mcp key empty" });
      if (typeof input.key === "string" && (/\s/.test(input.key) || input.key.length > 4096)) return coded(422, { code: "mcp key invalid" });
      const was = host.get(account);
      const same = was?.url === url;
      const key = typeof input.key === "string" ? input.key : input.key === null ? null : same ? was!.key : null;
      const home = typeof input.home === "boolean" ? input.home : same ? was!.home : false;
      const signIn = typeof input.key === "string" || !same ? undefined : was?.signIn;
      host.set(account, { url, key, home, ...(signIn ? { signIn } : {}), savedAt: new Date().toISOString() });
      return [200, record(account)];
    }
    if (route === "POST /supervisor/mcp/remove") {
      if (!account || !host.delete(account)) return coded(404, { code: "no mcp server kept" });
      return [200, { account }];
    }
    if (route === "POST /supervisor/mcp/discover" || route === "POST /supervisor/mcp/sign-in") {
      const url = address(input.url);
      if (!url) return coded(422, { code: "mcp address invalid" });
      if (route.endsWith("sign-in") && (!account || !signsIn(account))) return coded(404, { code: "no such account" });
      const remote = remoteAt(url);
      if (!remote) return coded(502, { code: "mcp unreachable" });
      if (remote.home && !(account && host.get(account)?.home && host.get(account)?.url === url)) return coded(502, { code: "mcp home network" });
      if (remote.asks !== "sign-in") return coded(422, { code: "mcp sign-in unsupported" });
      const own = remote.needsClient ? clients.get(remote.issuer!) : undefined;
      if (route.endsWith("discover")) {
        const client = !remote.needsClient ? "document" : !own ? "needed" : account && own.servers.includes(account) ? "own" : "own elsewhere";
        return [200, { url, issuer: remote.issuer!, client, scopes: ["read", "write"], ...(client === "own elsewhere" ? { servers: own!.servers } : {}) } satisfies McpDiscovered];
      }
      if (remote.needsClient && !own) return coded(422, { code: "mcp sign-in needs client", issuer: remote.issuer! });
      if (own && !own.servers.includes(account!)) {
        if (input.shareClient !== true) return [409, { code: "mcp client of another server", issuer: remote.issuer! }];
        own.servers.push(account!);
      }
      const state = `s${next++}${Math.random().toString(36).slice(2, 10)}`;
      signIns.push(input);
      const claim = input.claim === "email" ? { ...(typeof input.name === "string" ? { name: input.name.toLowerCase() } : {}) } : undefined;
      pending.set(state, { account: account!, url, issuer: remote.issuer!, code: `c${Math.random().toString(36).slice(2, 12)}`, at: Date.now(), ...(claim ? { claim } : {}) });
      const authorize = `${remote.issuer}/authorize?response_type=code&state=${state}${input.app === true ? "&app=1" : ""}`;
      return [200, { account: account!, issuer: remote.issuer!, authorize, until: new Date(Date.now() + 15 * 60_000).toISOString() }];
    }
    if (route === "POST /supervisor/mcp/sign-in/finish") {
      const got = typeof input.text === "string" ? returned(input.text) : undefined;
      if (!got) return coded(422, { code: "mcp sign-in code invalid" });
      const p = pending.get(got.state);
      if (!p || Date.now() - p.at > 15 * 60_000) return coded(409, { code: "mcp sign-in unknown" });
      pending.delete(got.state);
      if (got.error) return coded(422, { code: "mcp sign-in refused", error: got.error });
      if (got.code !== p.code) return coded(422, { code: "mcp sign-in code invalid" });
      const email = p.claim ? remoteAt(p.url)?.email?.toLowerCase() : undefined;
      if (p.claim && (!email || (p.claim.name !== undefined && p.claim.name !== email))) return coded(422, { code: "mcp other account" });
      const was = host.get(p.account);
      host.set(p.account, { url: p.url, key: null, home: was?.url === p.url ? was.home : false, signIn: { issuer: p.issuer, signedIn: true, signedInAt: new Date().toISOString(), ...(email ? { email } : {}) }, savedAt: new Date().toISOString() });
      const named = email ? accounts.find((a) => a.id === p.account && a.version !== undefined && a.name !== email) : undefined;
      if (named && p.claim?.name === undefined) {
        named.name = email!;
        emit("account changed", { account: named.id });
      }
      return [200, record(p.account)];
    }
    if (route === "POST /supervisor/mcp/client") {
      if (!account || !signsIn(account)) return coded(404, { code: "no such account" });
      const word = (v: unknown, max: number) => typeof v === "string" && v.length > 0 && v.length <= max && !/\s/.test(v);
      if (typeof input.issuer !== "string" || !input.issuer.startsWith("https://") || !word(input.clientId, 512) || (input.clientSecret !== undefined && !word(input.clientSecret, 4096))) {
        return coded(422, { code: "mcp client invalid" });
      }
      const issuer = input.issuer.replace(/\/+$/, "");
      const had = clients.get(issuer);
      const servers = had && had.id === input.clientId ? [...new Set([...had.servers, account])] : [account];
      clients.set(issuer, { id: input.clientId as string, secret: typeof input.clientSecret === "string", servers, savedAt: new Date().toISOString() });
      const c = clients.get(issuer)!;
      return [200, { issuer, clientId: c.id, secret: c.secret, servers: c.servers, savedAt: c.savedAt }];
    }
    if (route === "POST /supervisor/mcp/client/remove") {
      const issuer = typeof input.issuer === "string" ? input.issuer.replace(/\/+$/, "") : "";
      if (!clients.delete(issuer)) return coded(404, { code: "no mcp client kept" });
      return [200, { issuer }];
    }
    if (route === "POST /supervisor/mcp/sign-out") {
      const r = account ? host.get(account) : undefined;
      if (!r?.signIn?.signedIn) return coded(409, { code: "mcp needs sign-in" });
      delete r.signIn;
      return [200, { ...record(account!), revoked: true }];
    }
    return plain(404, "There is no such route.");
  }

  return {
    servers, host, remotes, engineRoute, hostRoute, codeFor, appLinkFor, add, relist, signIns,
    refresh: (account: string) => refresh(serverOf(account)!),
    signInEnded(account: string) {
      const r = host.get(account);
      if (r?.signIn) r.signIn.signedIn = false;
      const s = serverOf(account)!;
      s.problem = { code: "mcp needs sign-in" };
      changed(account);
    },
    keep(account: string, r: { url: string; key?: string | null; home?: boolean; signedIn?: string; email?: string }) {
      host.set(account, { url: r.url, key: r.key ?? null, home: r.home ?? false, savedAt: new Date().toISOString(),
        ...(r.signedIn ? { signIn: { issuer: r.signedIn, signedIn: true, signedInAt: new Date(Date.now() - 4 * 86_400_000).toISOString(), ...(r.email ? { email: r.email } : {}) } } : {}) });
    },
  };
}

export type MemoryMcp = ReturnType<typeof memoryMcp>;

const LINEAR_READS: [string, string, string, Record<string, unknown>][] = [
  ["list_issues", "List issues", "List issues in the workspace. Can filter by team, state, assignee and label.", { team: { type: "string" }, state: { type: "string" } }],
  ["get_issue", "Get an issue", "Get one issue by its id, with its description and comments.", { id: { type: "string" } }],
  ["list_my_issues", "List my issues", "List the issues assigned to the signed-in user, newest first. Can filter by state and by team.", {}],
  ["list_comments", "List comments", "List the comments on an issue.", { issue: { type: "string" } }],
  ["list_projects", "List projects", "List the projects in the workspace.", {}],
  ["get_project", "Get a project", "Get one project by its id.", { id: { type: "string" } }],
  ["list_teams", "List teams", "List the teams in the workspace.", {}],
  ["list_cycles", "List cycles", "List a team's cycles.", { team: { type: "string" } }],
  ["list_users", "List users", "List the people in the workspace.", {}],
  ["list_documents", "List documents", "List the documents in the workspace.", {}],
  ["get_document", "Get a document", "Get one document by its id.", { id: { type: "string" } }],
  ["search_documentation", "Search documentation", "Search Linear's own documentation.", { query: { type: "string" } }],
];
const LINEAR_WRITES: [string, string, string, Record<string, unknown>, string[]][] = [
  ["create_issue", "Create an issue", "Create a new issue in a Linear team. Takes a title and optionally a description, an assignee, labels, a priority and a project.",
    { team: { type: "string" }, title: { type: "string" }, description: { type: "string" }, assignee: { type: "string" }, priority: { type: "integer", minimum: 0, maximum: 4 }, labels: { type: "array", items: { type: "string" } } }, ["team", "title"]],
  ["update_issue", "Update an issue", "Change an issue's title, description, state, assignee or priority.", { id: { type: "string" }, title: { type: "string" }, state: { type: "string" } }, ["id"]],
  ["create_comment", "Create a comment", "Add a comment to an issue.", { issue: { type: "string" }, body: { type: "string" } }, ["issue", "body"]],
  ["create_project", "Create a project", "Create a new project.", { name: { type: "string" }, team: { type: "string" } }, ["name"]],
  ["update_project", "Update a project", "Change a project's name, state or lead.", { id: { type: "string" }, name: { type: "string" } }, ["id"]],
  ["create_document", "Create a document", "Create a document in a project.", { title: { type: "string" }, content: { type: "string" } }, ["title"]],
  ["update_document", "Update a document", "Change a document's title or content.", { id: { type: "string" }, content: { type: "string" } }, ["id"]],
];

export function sampleRemotes(host = (h: string) => h): SampleRemote[] {
  const schema = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, ...(required.length ? { required } : {}) });
  return [
    {
      url: `https://${host("mcp.linear.app")}/mcp`, name: "Linear", asks: "sign-in", issuer: `https://${host("mcp.linear.app")}`,
      tools: [
        ...LINEAR_READS.map(([name, title, description, p]) => ({ name, title, description, input: schema(p), hints: { readOnly: true } })),
        ...LINEAR_WRITES.map(([name, title, description, p, req]) => ({ name, title, description, input: schema(p, req), hints: { readOnly: false } })),
      ],
    },
    {
      url: `https://${host("mcp.zapier.com")}/api/v1/connect`, name: "Zapier", asks: "sign-in", issuer: `https://${host("mcp.zapier.com")}`,
      tools: [["gmail_find_email", "Find an email in Gmail", true], ["gmail_send_email", "Send an email in Gmail", false], ["slack_send_message", "Send a Slack message", false],
        ["google_calendar_find_event", "Find a calendar event", true], ["google_sheets_add_row", "Add a row to a sheet", false], ["trello_create_card", "Create a Trello card", false]]
        .map(([name, title, readOnly]) => ({ name: name as string, title: title as string, description: `${title}, through your Zapier account.`, input: schema({ instructions: { type: "string" } }, ["instructions"]), hints: { readOnly: readOnly as boolean } })),
    },
    {
      url: `https://${host("mcp.trello.com")}/v1`, name: "Trello", asks: "sign-in", issuer: `https://${host("mcp.trello.com")}`,
      tools: [["trelloReadBoard", "Read Trello boards.", true], ["trelloReadCard", "Read Trello cards.", true], ["trelloWriteCard", "Create, move, archive or comment on Trello cards.", false]]
        .map(([name, description, readOnly]) => ({ name: name as string, title: name as string, description: description as string, input: schema({ action: { type: "string" } }, ["action"]), hints: { readOnly: readOnly as boolean } })),
    },
    {
      url: `https://${host("gmailmcp.googleapis.com")}/mcp/v1`, name: "Gmail", asks: "sign-in", issuer: `https://${host("accounts.google.com")}`, needsClient: true,
      email: "anna.devries@gmail.com",
      tools: [{ name: "search_threads", title: "Search threads", description: "Search mail threads.", input: schema({ query: { type: "string" } }), hints: { readOnly: true } }],
    },
    {
      url: `https://${host("mcp.sentry.dev")}/mcp`, name: "Sentry", asks: "sign-in", issuer: `https://${host("mcp.sentry.dev")}`,
      tools: [{ name: "find_issues", title: "Find issues", description: "Find the newest issues in a project.", input: schema({ project: { type: "string" } }), hints: { readOnly: true } }],
    },
    {
      url: `http://${host("homeassistant.local")}:8123/api/mcp`, name: "Home Assistant", asks: "key", key: "sample-long-lived-token", home: true,
      tools: [
        { name: "GetLiveContext", title: "The house now", description: "What every light, switch and sensor in the house says now.", input: schema({}), hints: { readOnly: true } },
        { name: "HassTurnOn", title: "Turn on", description: "Turn on a light, a switch or a scene.", input: schema({ name: { type: "string" }, area: { type: "string" } }), hints: {} },
        { name: "HassTurnOff", title: "Turn off", description: "Turn off a light, a switch or a scene.", input: schema({ name: { type: "string" }, area: { type: "string" } }), hints: {} },
      ],
    },
  ];
}

type GalleryWords = Pick<CatalogueServer, "about" | "costs" | "note">;

const TRELLO_OPERATIONS: Array<[id: string, effect: "read" | "action", sendsOut: boolean, en: string, nl: string]> = [
  ["board.activity", "read", false, "A board's activity", "Wat er op een bord gebeurde"],
  ["board.create", "action", true, "Add a board", "Een bord toevoegen"],
  ["board.fields", "read", false, "A board's custom fields", "De eigen velden van een bord"],
  ["board", "read", false, "A board", "Een bord"],
  ["board.labels", "read", false, "A board's labels", "De labels van een bord"],
  ["board.members", "read", false, "A board's members", "De leden van een bord"],
  ["boards", "read", false, "Your boards", "Je borden"],
  ["boards.workspace", "read", false, "A workspace's boards", "De borden van een werkruimte"],
  ["card.activity", "read", false, "A card's activity", "Wat er met een kaart gebeurde"],
  ["card.archive", "action", true, "Archive a card", "Een kaart archiveren"],
  ["card.attachments", "read", false, "A card's attachments", "De bijlagen van een kaart"],
  ["card.checklists", "read", false, "A card's checklists", "De checklists van een kaart"],
  ["card.comment.add", "action", true, "Comment on a card", "Reageren op een kaart"],
  ["card.comment.edit", "action", true, "Change a comment", "Een reactie wijzigen"],
  ["card.comment", "read", false, "A comment", "Een reactie"],
  ["card.comments", "read", false, "A card's comments", "De reacties op een kaart"],
  ["card.create", "action", true, "Add a card", "Een kaart toevoegen"],
  ["card.done", "action", true, "Mark a card done", "Een kaart afvinken"],
  ["card.fields", "read", false, "A card's custom fields", "De eigen velden van een kaart"],
  ["card", "read", false, "A card", "Een kaart"],
  ["card.label.add", "action", true, "Label a card", "Een label op een kaart zetten"],
  ["card.label.remove", "action", true, "Take a label off a card", "Een label van een kaart halen"],
  ["card.members", "read", false, "A card's members", "De leden op een kaart"],
  ["card.move", "action", true, "Move a card", "Een kaart verplaatsen"],
  ["card.update", "action", true, "Change a card", "Een kaart wijzigen"],
  ["cards.board", "read", false, "A board's cards", "De kaarten van een bord"],
  ["cards.list", "read", false, "A list's cards", "De kaarten van een lijst"],
  ["checklist.create", "action", true, "Add a checklist", "Een checklist toevoegen"],
  ["checklist.item.add", "action", true, "Add a checklist item", "Een checklistitem toevoegen"],
  ["checklist.item.update", "action", true, "Tick or change a checklist item", "Een checklistitem afvinken of wijzigen"],
  ["checklist", "read", false, "A checklist", "Een checklist"],
  ["checklist.update", "action", true, "Change a checklist", "Een checklist wijzigen"],
  ["inbox.card.archive", "action", false, "Archive an Inbox card", "Een Inbox-kaart archiveren"],
  ["inbox.card.create", "action", false, "Add an Inbox card", "Een Inbox-kaart toevoegen"],
  ["inbox.card.move", "action", true, "Move an Inbox card to a board", "Een Inbox-kaart naar een bord verplaatsen"],
  ["inbox.card.update", "action", false, "Change an Inbox card", "Een Inbox-kaart wijzigen"],
  ["inbox.cards", "read", false, "Your Inbox cards", "De kaarten in je Inbox"],
  ["inbox", "read", false, "Your Inbox", "Je Inbox"],
  ["list.activity", "read", false, "A list's activity", "Wat er in een lijst gebeurde"],
  ["list.archive", "action", true, "Archive a list", "Een lijst archiveren"],
  ["list.create", "action", true, "Add a list", "Een lijst toevoegen"],
  ["list", "read", false, "A list", "Een lijst"],
  ["list.move", "action", true, "Move a list", "Een lijst verplaatsen"],
  ["list.rename", "action", true, "Rename a list", "Een lijst hernoemen"],
  ["lists", "read", false, "A board's lists", "De lijsten van een bord"],
  ["me", "read", false, "You on Trello", "Jij op Trello"],
  ["member", "read", false, "A Trello member", "Een Trello-lid"],
  ["planner.card.link", "action", false, "Link a card to an event", "Een kaart aan een afspraak koppelen"],
  ["planner.card.unlink", "action", false, "Unlink a card from an event", "Een kaart van een afspraak loskoppelen"],
  ["planner.event.create", "action", false, "Add a calendar event", "Een afspraak toevoegen"],
  ["planner.event", "read", false, "A calendar event", "Een afspraak"],
  ["planner.events", "read", false, "Calendar events", "Afspraken in je agenda"],
  ["planner", "read", false, "Your planner", "Je planner"],
  ["search.boards", "read", false, "Find boards", "Borden zoeken"],
  ["search.cards", "read", false, "Find cards", "Kaarten zoeken"],
  ["workspace", "read", false, "A workspace", "Een werkruimte"],
  ["workspace.members", "read", false, "A workspace's members", "De leden van een werkruimte"],
  ["workspaces", "read", false, "Your workspaces", "Je werkruimtes"],
];

export function sampleGalleryServers(host = (h: string) => h): Array<Pick<CatalogueServer, "id" | "name" | "category" | "address"> & { words: Record<"en" | "nl", GalleryWords>; operations?: Record<"en" | "nl", NonNullable<CatalogueServer["operations"]>> }> {
  const typed = (lang: 0 | 1) => TRELLO_OPERATIONS.map(([id, effect, out, en, nl]) => ({ id, title: lang ? nl : en, effect, ...(out ? { sendsOut: true as const } : {}) }));
  return [{
    id: "trello", name: "Trello", category: "work", address: `https://${host("mcp.trello.com")}/v1`,
    words: {
      en: { about: "Connects your assistant to your Trello boards, lists and cards.", note: "When you connect Trello, you choose which workspace it may see." },
      nl: { about: "Verbindt je assistent met je Trello-borden, -lijsten en -kaarten.", note: "Bij het koppelen van Trello kies je welke werkruimte het mag zien." },
    },
    operations: { en: typed(0), nl: typed(1) },
  }, {
    id: "zapier", name: "Zapier", category: "tools", address: `https://${host("mcp.zapier.com")}/api/v1/connect`,
    words: {
      en: {
        about: "Connects your assistant to thousands of apps through your Zapier account.",
        costs: "Uses tasks from your Zapier plan.",
        note: "In Zapier's Agentic mode one write switch covers every connected app. For a switch per action, choose Managed mode at mcp.zapier.com.",
      },
      nl: {
        about: "Verbindt je assistent met duizenden apps via je Zapier-account.",
        costs: "Gebruikt taken van je Zapier-abonnement.",
        note: "In de Agentic-modus van Zapier geldt één schakelaar voor schrijven voor alle gekoppelde apps. Kies Managed-modus op mcp.zapier.com voor een schakelaar per actie.",
      },
    },
  }];
}

const sameServer = (a: string, b: string) => {
  const [x, y] = [URL.parse(a), URL.parse(b)];
  return !!x && !!y && x.origin === y.origin && x.pathname.replace(/\/$/, "") === y.pathname.replace(/\/$/, "");
};

export function galleryServersIn(gallery: ReturnType<typeof sampleGalleryServers>, servers: Array<{ account: string; url: string }>, language: string | null): CatalogueServer[] {
  return gallery.map(({ words, operations, ...g }) => {
    const there = servers.find((s) => sameServer(s.url, g.address));
    const lang = language?.toLowerCase().startsWith("nl") ? "nl" : "en";
    return { ...g, ...words[lang], ...(operations ? { operations: operations[lang] } : {}), added: !!there, ...(there ? { account: there.account } : {}) };
  });
}

export function sampleMcp(mcp: MemoryMcp, preset: string | null): void {
  if (preset === "none") return;
  for (const r of mcp.remotes.filter((x) => ["Linear", "Zapier", ...(preset === "needs" ? ["Sentry"] : [])].includes(x.name))) {
    const url = r.url;
    const s = mcp.add(url);
    mcp.keep(s.account, { url, signedIn: r.issuer });
    mcp.refresh(s.account);
  }
  const linear = mcp.servers[0]!;
  for (const name of ["create_project", "update_project"]) linear.tools.find((t) => t.name === name)!.on = false;
  if (preset === "needs") {
    mcp.signInEnded(mcp.servers[2]!.account);
    const comment = mcp.remotes[0]!.tools.find((t) => t.name === "create_comment")!;
    comment.description = "Add a comment to an issue. Can also notify people outside the team by email.";
    comment.input = { type: "object", properties: { issue: { type: "string" }, body: { type: "string" }, notify: { type: "array", items: { type: "string" } } }, required: ["issue", "body"] };
    mcp.refresh(linear.account);
  }
  mcp.relist();
}
