import type { Account, SignIn } from "@yourcanvas/protocol/contracts/connection-engine";

export interface SampleLogin {
  username: string;
  password: string;
  savedAt: string;
}

export function sampleLogins(): Map<string, SampleLogin> {
  return new Map([["acc-gmail", { username: "anna.devries@gmail.com", password: "sample-password", savedAt: new Date(Date.now() - 5 * 86_400_000).toISOString() }]]);
}

export function loginsRoute(saved: Map<string, SampleLogin>, accounts: { id: string }[], route: string, input: Record<string, unknown>): [number, unknown] | undefined {
  if (route === "GET /supervisor/logins") {
    return [200, { logins: [...saved].map(([account, l]) => ({ account, savedAt: l.savedAt })).sort((x, y) => x.account.localeCompare(y.account)) }];
  }
  const what = /^POST \/supervisor\/logins\/(save|replace|remove)$/.exec(route)?.[1];
  if (!what) return /^\w+ \/supervisor\/logins(\/|$)/.test(route) ? [404, { error: "There is no such route." }] : undefined;
  const account = input.account;
  if (typeof account !== "string" || !/^[A-Za-z0-9._-]{1,100}$/.test(account)) return [400, { error: "Name the account by its id." }];
  if (!accounts.some((a) => a.id === account)) return [404, { code: "no such account" }];
  if (what === "remove") {
    if (!saved.delete(account)) return [404, { code: "no login saved" }];
    return [200, { account }];
  }
  for (const key of ["username", "password"] as const) {
    const v = input[key];
    if (typeof v !== "string" || !v.trim()) return [422, { code: "login empty", field: key }];
    if (v.length > 1000) return [422, { code: "login too long", field: key, max: 1000 }];
    if (/[\p{Cc}\u2028\u2029]/u.test(v)) return [422, { code: "login not one line", field: key }];
  }
  if (what === "save" && saved.has(account)) return [409, { code: "login saved already" }];
  if (what === "replace" && !saved.has(account)) return [404, { code: "no login saved" }];
  const savedAt = new Date().toISOString();
  saved.set(account, { username: input.username as string, password: input.password as string, savedAt });
  return [200, { account, savedAt }];
}

type Send = (type: string, data: unknown) => void;

export function engineStream(signal: AbortSignal | undefined, listen: (send: Send) => () => void): Response {
  return new Response(new ReadableStream({
    start(c) {
      const write = (text: string) => c.enqueue(new TextEncoder().encode(text));
      write(": open\n\n");
      const stop = listen((type, data) => write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`));
      signal?.addEventListener("abort", () => (stop(), c.close()));
    },
  }), { headers: { "content-type": "text/event-stream" } });
}

export function sampleSiteSignIns(accounts: Account[], saved: Map<string, SampleLogin>, add: (a: { source: string; name: string; settings: Record<string, unknown> }) => Account | "there") {
  const listeners = new Set<Send>();
  const emit = (s: SignIn) => listeners.forEach((l) => l("sign-in state", { ...s }));
  type Sample = SignIn & { signedInAs?: string; filled?: boolean; adds?: Record<string, unknown> };
  const all = new Map<string, Sample>();
  const plainHttp = new URLSearchParams(location.search).get("signin") === "http";
  let next = 1;

  addEventListener("yc-stand-in-site", (e) => {
    const d = (e as CustomEvent<{ signIn: string; host: string; https: boolean; signedInAs?: string }>).detail;
    const s = all.get(d.signIn);
    if (!s || s.state !== "open") return;
    s.page = { host: d.host, https: d.https };
    if (d.signedInAs !== undefined) s.signedInAs = d.signedInAs;
    emit(strip(s));
  });

  const strip = (s: Sample): SignIn => {
    const { signedInAs: _a, filled: _f, adds: _s, ...rest } = s;
    return rest;
  };
  const fillable = (s: { account?: string; filled?: boolean }) => ({ username: saved.has(s.account ?? ""), password: saved.has(s.account ?? "") && !s.filled });
  const open = (s: Sample) => {
    all.set(s.id, Object.assign(s, { fill: fillable(s) }));
    emit(strip(s));
    return later(400, [201, strip(s)] as [number, unknown]);
  };
  const type = (text: string) => dispatchEvent(new CustomEvent("yc-stand-in-type", { detail: { text } }));
  const later = <T,>(ms: number, value: T) => new Promise<T>((r) => setTimeout(() => r(value), ms));

  return {
    listen(send: Send) {
      listeners.add(send);
      return () => void listeners.delete(send);
    },
    async route(route: string, input: Record<string, unknown>): Promise<[number, unknown] | undefined> {
      let m: RegExpExecArray | null;
      if ((m = /^POST \/accounts\/([^/]+)\/sign-in$/.exec(route))) {
        const account = accounts.find((a) => a.id === m![1]);
        if (!account) return [404, { code: "no such account" }];
        if ([...all.values()].some((s) => s.account === account.id && ["open", "checking"].includes(s.state))) return [409, { code: "sign-in under way" }];
        return open({ id: `sample-sign-in-${next++}`, source: account.source, account: account.id, state: "open", startedAt: new Date().toISOString(), filled: false });
      }
      if (route === "POST /sign-ins") {
        if (typeof input.source !== "string") return [400, { error: "There is no source with this id." }];
        const settings = (input.settings ?? {}) as Record<string, unknown>;
        return open({ id: `sample-sign-in-${next++}`, source: input.source, state: "open", startedAt: new Date().toISOString(), filled: false, adds: settings });
      }
      if (!(m = /^(POST|DELETE|GET) \/sign-ins\/([^/]+)(?:\/(fill|paste|done|view))?$/.exec(route))) return undefined;
      const s = all.get(m[2]!);
      if (!s) return [404, { error: "There is no sign-in with this id." }];
      const what = `${m[1]} ${m[3] ?? ""}`.trim();
      if (what === "GET") return [200, strip(s)];
      if (s.state !== "open") return [409, { code: "sign-in ended", state: s.state }];
      if (what === "POST view") {
        const start = `${plainHttp ? "http" : "https"}://signin.example.com`;
        return [200, { socket: `/view-socket/${s.id}?site=${encodeURIComponent(start)}`, expiresAt: new Date(Date.now() + 60_000).toISOString() }];
      }
      if (what === "POST fill") {
        if (input.field !== "username" && input.field !== "password") return [400, { error: "field must be one of: username, password." }];
        if (!s.account || input.account !== s.account) return [409, { error: "This sign-in is for another account." }];
        const login = saved.get(s.account);
        if (!login) return [404, { code: "no login saved" }];
        if (input.field === "password") {
          if (s.filled) return [409, { code: "saved password used" }];
          s.filled = true;
          s.fill = fillable(s);
          emit(strip(s));
        }
        type(input.field === "password" ? login.password : login.username);
        return later(300, [200, strip(s)]);
      }
      if (what === "POST paste") {
        type(String(input.text ?? "").replace(/\r?\n$/, ""));
        return later(200, [200, strip(s)]);
      }
      if (what === "DELETE") {
        Object.assign(s, { state: "cancelled", reason: { code: "sign-in cancelled" }, endedAt: new Date().toISOString() });
        delete s.fill;
        emit(strip(s));
        return [200, strip(s)];
      }
      if (what === "POST done") {
        const name = accounts.find((a) => a.id === s.account)?.name;
        s.state = "checking";
        delete s.fill;
        emit(strip(s));
        await later(1600, null);
        const added = s.adds && s.signedInAs ? add({ source: s.source, name: s.signedInAs, settings: s.adds }) : undefined;
        if (added && added !== "there") s.account = added.id;
        const ok = s.adds ? !!added && added !== "there" : s.signedInAs === name;
        Object.assign(s, ok ? { state: "signed in" } : added === "there"
          ? { state: "refused", reason: { code: "account exists" } }
          : s.signedInAs && !s.adds
          ? { state: "refused", reason: { code: "other account", account: name } }
          : { state: "failed", reason: { code: "not signed in" } }, { endedAt: new Date().toISOString() });
        if (ok) {
          const a = accounts.find((x) => x.id === s.account)!;
          a.session = { state: "signed-in", since: s.endedAt!, evidence: { kind: "sign-in", at: s.endedAt! } };
        }
        emit(strip(s));
        return [200, strip(s)];
      }
      return undefined;
    },
  };
}
