import { type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import type { Catalogue, CatalogueServer, McpServer, McpTool, ReadResult } from "@yourcanvas/protocol/contracts/connection-engine";
import type { McpDiscovered, McpHostRecord, McpSignInMore } from "../../lib/types.ts";
import { Dialog } from "../components/Dialog.tsx";
import { Back, Page } from "../components/Page.tsx";
import { Chip, OpenRow, Rows, SRow } from "../components/Setting.tsx";
import { Choice } from "../assistant/Rows.tsx";
import { Mark } from "../intro/placeholders.tsx";
import { type Lang, useLanguage } from "../intro/language.ts";
import { useLive, useRead } from "../live.tsx";
import { UI_ICON } from "../shell/icons.ts";
import type { Coded } from "@yourcanvas/protocol/codes";
import { codeWords } from "../code-words.ts";
import { message } from "../words.ts";
import { secretInAddress } from "@yourcanvas/protocol/format/origins";
import { finished, follow, followed, inApp, listed, onAppLink, useSignInOutcome } from "./app-link.ts";
import { needsWorkspace, serverLabel, showsWorkspace } from "./context.ts";
import { sameServer, useGalleryServer, useGalleryServerLookup, useGalleryServers } from "./gallery.ts";
import { gallerySignIn, permsOf, signInReady } from "./sign-in.ts";
import { isMailLink } from "../sources/mail-sign-in.ts";
import { ChangedTool, groupsOf, ToolList, ToolPage } from "./Tools.tsx";
import { MCP_WORDS, type McpWords } from "./words.ts";
import { ReadQuestionsRow } from "../sources/ReadQuestions.tsx";
import { toolLink } from "./links.ts";
import { NO_FILL, NO_FILL_CODE, NO_FILL_SECRET } from "../../lib/no-fill.ts";

export const hostOf = (url: string) => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

export const RETURN_ADDRESS = "https://yourcanvas.ai/oauth/return";

function copyFallback(text: string, within: HTMLElement | null): boolean {
  const host = within?.parentElement ?? document.body;
  const prev = document.activeElement as HTMLElement | null;
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;pointer-events:none;";
  host.appendChild(ta);
  ta.focus({ preventScroll: true });
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  ta.remove();
  prev?.focus({ preventScroll: true });
  return ok;
}

export function ReturnAddress({ lang }: { lang: Lang }) {
  const w = MCP_WORDS[lang];
  const [copied, setCopied] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => {
    if (timer.current !== undefined) clearTimeout(timer.current);
  }, []);
  const copy = async () => {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(RETURN_ADDRESS);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) ok = copyFallback(RETURN_ADDRESS, btn.current);
    if (!ok) return;
    setCopied(true);
    if (timer.current !== undefined) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = undefined;
      setCopied(false);
    }, 2000);
  };
  return (
    <div className="mcp-copy-wrap">
      <button type="button" ref={btn} className={`mcp-found mcp-copy${copied ? " copied" : ""}`}
        aria-label={`${w.copyReturnAddress} ${RETURN_ADDRESS}`} title={w.copyReturnAddress} onClick={() => void copy()}>
        <span className="mcp-copy-val">{RETURN_ADDRESS}</span>
        <small aria-hidden="true"><Mark svg={copied ? UI_ICON.check : UI_ICON.copy} />{copied ? w.copied : w.copy}</small>
      </button>
      <span className="yc-sr-only" role="status" aria-live="polite">{copied ? w.copiedReturnAddress : ""}</span>
    </div>
  );
}

const SIGN_IN_PROBLEMS = new Set(["mcp needs sign-in", "mcp needs key"]);

const KEPT_OFF = "yourcanvas-mcp-kept-off";
const keptWatchers = new Set<() => void>();
const keptKey = (account: string, t: McpTool) => `${account} ${t.name} ${t.listed?.digest ?? ""}`;
function keptOff(): string {
  try {
    return localStorage.getItem(KEPT_OFF) ?? "[]";
  } catch {
    return "[]";
  }
}
function keepOff(account: string, t: McpTool): void {
  const now = new Set<string>(JSON.parse(keptOff()));
  now.add(keptKey(account, t));
  localStorage.setItem(KEPT_OFF, JSON.stringify([...now].slice(-200)));
  for (const w of keptWatchers) w();
}
function useKeptOff(): Set<string> {
  const text = useSyncExternalStore((w) => (keptWatchers.add(w), () => void keptWatchers.delete(w)), keptOff);
  return new Set(JSON.parse(text));
}

const changedOf = (s: McpServer, kept: Set<string>) => s.tools.filter((t) => t.state === "changed" && !kept.has(keptKey(s.account, t)));

export function mcpNeeds(servers: McpServer[] | undefined, kept: Set<string>): boolean {
  return (servers ?? []).some((s) => changedOf(s, kept).length > 0 || (s.problem !== null && SIGN_IN_PROBLEMS.has(s.problem.code)) || needsWorkspace(s));
}

export function useMcpNeeds(): boolean {
  const servers = useRead((c) => c.mcpServers(), [], ["mcp"]).data;
  return mcpNeeds(servers, useKeptOff());
}

function Letter({ name }: { name: string }) {
  let h = 0;
  for (const c of name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return <span className="s-ico mcp-letter" data-hue={h % 6} aria-hidden="true">{(name.trim()[0] ?? "?").toUpperCase()}</span>;
}


export function McpRow({ lang }: { lang: Lang }) {
  const w = MCP_WORDS[lang];
  const servers = useRead((c) => c.mcpServers(), [], ["mcp"]).data;
  return (
    <Rows title={w.moreTools}>
      <OpenRow name={w.row} sub={w.rowSub} href="#/assistant/mcp" end={servers && servers.length > 0 ? <span className="mcp-count">{servers.length}</span> : undefined} />
    </Rows>
  );
}



export function McpPart({ route }: { route: string[] }) {
  const account = route[2] ? decodeURIComponent(route[2]) : undefined;
  return account ? <ServerPage key={account} account={account} tool={route[3] === "tool" ? route[4] : undefined} /> : <ServerList />;
}

function standing(s: McpServer, record: McpHostRecord | undefined, w: McpWords, lang: Lang, email?: string): { text: ReactNode; wrong: boolean } {
  const parts: ReactNode[] = [...(email ? [email] : []), hostOf(s.url)];
  if (s.problem) {
    const text = s.problem.code === "mcp needs sign-in" || (s.problem.code === "mcp needs key" && record?.signIn) ? w.signInAgain
      : s.problem.code === "mcp needs key" ? w.needsKey : codeWords(s.problem as Coded, lang);
    return { text: [...parts, text].join(" · "), wrong: true };
  }
  if (needsWorkspace(s)) return { text: [...parts, s.context!.choices.length === 0 ? w.noWorkspace : w.chooseWorkspace].join(" · "), wrong: true };
  return { text: parts.join(" · "), wrong: false };
}

const dotted = (parts: ReactNode[]) => parts.flatMap((p, i) => (i ? [" · ", p] : [p]));

function ServerList() {
  const [lang] = useLanguage();
  const w = MCP_WORDS[lang];
  const read = useRead((c) => c.mcpServers(), [], ["mcp"]);
  const host = useRead((c) => c.mcpHost(), [], ["mcp", "home"]);
  const galleryServers = useGalleryServers();
  const kept = useKeptOff();
  const [adding, setAdding] = useState(false);
  const [signingIn, setSigningIn] = useState<McpServer>();
  const servers = read.data;
  const recordOf = (s: McpServer) => host.data?.servers.find((r) => r.account === s.account);
  const changed = (servers ?? []).flatMap((s) => changedOf(s, kept).map((t) => ({ s, t })));
  const add = <button type="button" className="yc-button yc-button--small" onClick={() => setAdding(true)}><Mark svg={UI_ICON.plus} />{w.add}</button>;
  const outcome = useSignInOutcome();
  const [shownAt] = useState(() => Date.now());
  const failed = outcome && "error" in outcome && outcome.at > shownAt - 60_000 && !signingIn && !adding ? message(outcome.error, lang) : undefined;
  return (
    <Page title={w.title} className="mcp-part" crumb={<Back href="#/assistant" label={w.crumb} />} end={servers?.length ? <span className="mcp-add-top">{add}</span> : undefined}>
      {read.error && <p className="wrong" role="alert">{read.error}</p>}
      {failed && <p className="wrong" role="alert">{failed}</p>}
      {changed.length > 0 && (
        <Rows className="s-needs" label={w.aToolChanged(changed[0]!.s.name)}>
          <SRow
            name={changed.length === 1 ? w.aToolChanged(changed[0]!.s.name) : w.toolsChanged(changed[0]!.s.name, changed.length)}
            sub={changed.every((c) => c.t.on)
              ? changed.length === 1 ? w.changedOn(changed[0]!.t.title || changed[0]!.t.name) : w.changedOnMany
              : changed.some((c) => c.t.on) ? w.changedMixed
              : changed.length === 1 ? w.offUntil(changed[0]!.t.title || changed[0]!.t.name) : w.offUntilMany}
            end={<a className="yc-button yc-button--small yc-button--primary" href={`#/assistant/mcp/${encodeURIComponent(changed[0]!.s.account)}`}>{w.lookAtIt}</a>} />
        </Rows>
      )}
      {servers && servers.length === 0 && (
        <Rows label={w.title}>
          <SRow name={w.none} sub={w.noneSub}
            end={<button type="button" className="yc-button yc-button--small yc-button--primary" onClick={() => setAdding(true)}><Mark svg={UI_ICON.plus} />{w.add}</button>} />
        </Rows>
      )}
      {servers && servers.length > 0 && (
        <>
          <Rows label={w.title}>
            {servers.map((s) => {
              const record = recordOf(s);
              const on = s.tools.filter((t) => t.on).length;
              const listed = s.tools.filter((t) => t.state !== "removed").length;
              const n = changedOf(s, kept).length;
              const gallery = galleryServers?.find((g) => sameServer(g.address, s.url));
              const { title, email } = serverLabel(s, record, gallery);
              const stand = standing(s, record, w, lang, email);
              const needsSignIn = stand.wrong && s.problem && SIGN_IN_PROBLEMS.has(s.problem.code);
              const sub = stand.wrong ? <span className="wrong">{stand.text}</span>
                : <>{dotted([...(email ? [email] : []), hostOf(s.url), s.listedAt ? w.toolsOn(on, listed) : w.notListed, ...(n ? [<b key="n" className="mcp-waits">{w.changedCount(n)}</b>] : [])])}</>;
              return (
                <OpenRow key={s.account} name={title} sub={sub} href={`#/assistant/mcp/${encodeURIComponent(s.account)}`}
                  end={needsSignIn
                    ? <button type="button" className="yc-button yc-button--small" onClick={() => setSigningIn(s)}>{w.signIn}</button>
                    : record?.signIn?.signedIn ? <span className="mcp-hide-phone"><Chip tone="ok">{w.signedIn}</Chip></span> : undefined}
                  tile={<Letter name={title} />} />
              );
            })}
          </Rows>
          <span className="mcp-add-under">{add}</span>
        </>
      )}
      <p className="s-note mcp-note"><b>{w.notReviewed}.</b> {w.listNote}</p>
      {adding && <AddServer lang={lang} onClose={() => setAdding(false)} />}
      {signingIn && <SignInAgain lang={lang} server={signingIn} record={recordOf(signingIn)} onClose={() => setSigningIn(undefined)} />}
    </Page>
  );
}


function ServerPage({ account, tool }: { account: string; tool?: string }) {
  const [lang] = useLanguage();
  const w = MCP_WORDS[lang];
  const { client, accounts } = useLive();
  const read = useRead((c) => c.mcpServer(account), [account], ["mcp"]);
  const host = useRead((c) => c.mcpHost(), [], ["mcp", "home"]);
  const kept = useKeptOff();
  const outcome = useSignInOutcome();
  const [busy, setBusy] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [dialog, setDialog] = useState<"sign-in" | "key" | "remove">();
  const s = read.data;
  const gallery = useGalleryServer(s?.url);
  const record = host.data?.servers.find((r) => r.account === account);
  const mine = accounts.find((a) => a.id === account);
  const reload = () => (read.reload(), host.reload());
  const act = async (what: string, run: () => Promise<unknown>) => {
    setBusy(what);
    setProblem(undefined);
    try {
      await run();
      if (what === "check") listed(account);
    } catch (error) {
      setProblem(message(error, lang));
    } finally {
      setBusy(undefined);
      reload();
    }
  };
  if (!s) {
    return (
      <Page title={w.title} className="mcp-part" crumb={<Back href="#/assistant/mcp" label={w.title} />}>
        {read.error ? <p className="wrong" role="alert">{read.error}</p> : <p className="yc-pg-quiet">…</p>}
      </Page>
    );
  }
  const { title, email } = serverLabel(s, record, gallery);
  const stand = standing(s, record, w, lang, email);
  const signedIn = record?.signIn?.signedIn === true;
  const asksAgain = s.problem !== null && SIGN_IN_PROBLEMS.has(s.problem.code);
  const how = signedIn ? w.signedInAt(hostOf(record!.signIn!.issuer)) : record?.key ? w.withKey : undefined;
  const sub = stand.wrong ? <span className="wrong">{stand.text}</span> : dotted([...(email ? [email] : []), hostOf(s.url), ...(how ? [how] : []), ...(record?.home ? [w.homeAllowed] : [])]);
  const changed = changedOf(s, kept);
  const turnOn = (t: McpTool) => act(`on ${t.name}`, () => client.mcpTool(account, t.name, { on: true, digest: t.listed!.digest }));
  const actions = {
    onSwitch: async (t: McpTool, on: boolean) => {
      await client.mcpTool(account, t.name, on && t.listed && (t.state === "new" || t.state === "changed") ? { on, digest: t.listed.digest } : { on });
      read.reload();
    },
    onMode: async (t: McpTool, mode: "ask" | "free") => {
      await client.mcpTool(account, t.name, { mode });
      read.reload();
    },
    onTest: async (t: McpTool) => (await client.engine<{ result: ReadResult }>("POST", "/tryouts", { account, operation: t.name, input: {} })).result,
  };
  const justSignedIn = outcome && "account" in outcome && outcome.account === account && Date.now() - outcome.at < 60_000;
  const open = tool === undefined ? undefined : s.tools.find((t) => t.name === tool);
  if (tool !== undefined) {
    const back = <Back href={`#/assistant/mcp/${encodeURIComponent(account)}`} label={s.name} />;
    return open ? <ToolPage key={open.name} tool={open} server={s.name} lang={lang} actions={actions} back={back} />
      : <Page title={tool} className="mcp-part" crumb={back}><p className="yc-pg-quiet">{w.noSuchTool}</p></Page>;
  }
  return (
    <Page title={title} className="mcp-part mcp-server" crumb={<Back href="#/assistant/mcp" label={w.title} />}>
      <Rows label={title} className="mcp-head">
        <SRow name={title} chip={<Chip plain>{gallery?.operations?.length ? w.checkedChip : gallery ? w.toolsNotReviewed : w.notReviewed}</Chip>} sub={sub}
          tile={<Letter name={title} />}
          end={<>
            <button type="button" className="yc-icon-button mcp-check" aria-label={busy === "check" ? w.checking : w.checkAgain} title={w.checkAgain}
              disabled={busy !== undefined} data-busy={busy === "check" || undefined} onClick={() => void act("check", () => client.mcpRefresh(account))}>
              <Mark svg={UI_ICON.refresh} />
            </button>
            {asksAgain && !record?.key
              ? <button type="button" className="yc-button yc-button--small yc-button--primary" onClick={() => setDialog("sign-in")}>{w.signIn}</button>
              : signedIn ? <button type="button" className="yc-button yc-button--small" disabled={busy !== undefined} onClick={() => void act("out", async () => {
                await client.mcpSignOut(account);
                await client.mcpRefresh(account);
              })}>{w.signOut}</button>
              : <button type="button" className={`yc-button yc-button--small${asksAgain ? " yc-button--primary" : ""}`} onClick={() => setDialog("key")}>{record?.key ? w.changeKey : w.addKey}</button>}
            <button type="button" className="yc-button yc-button--small" onClick={() => setDialog("remove")}>{w.remove}</button>
          </>}
          className="mcp-head-row" />
      </Rows>
      {justSignedIn && <p className="s-note" role="status">{w.signedInDone(s.name)}</p>}
      {justSignedIn && outcome.listing !== undefined && <p className="wrong" role="alert">{message(outcome.listing, lang)}</p>}
      {problem && <p className="wrong" role="alert">{problem}</p>}
      {!asksAgain && showsWorkspace(s) && (() => {
        const ctx = s.context!;
        const needs = needsWorkspace(s);
        const picked = ctx.choices.find((c) => c.id === ctx.chosen);
        return (
          <Rows className={needs ? "s-needs" : undefined} label={w.workspace}>
            {ctx.choices.length === 0
              ? <SRow name={w.workspace} sub={w.noWorkspaceSub} />
              : <SRow name={w.workspace} sub={needs ? w.chooseWorkspaceSub : w.workspaceSub}
                end={<Choice label={w.workspace} disabled={busy !== undefined}
                  value={picked ? picked.name : <span className="achoice-none">{w.choose}</span>}
                  options={ctx.choices.map((c) => ({
                    key: c.id, selected: c.id === ctx.chosen, name: c.name, sub: c.detail,
                    pick: () => c.id !== ctx.chosen && void act("workspace", () => client.mcpContext(account, c.id)),
                  }))} />} />}
          </Rows>
        );
      })()}
      {mine?.readQuestions?.allowed && <Rows label={title}><ReadQuestionsRow lang={lang} account={mine} /></Rows>}
      <p className="s-note mcp-mark">{gallery?.operations?.length ? w.markChecked(gallery.name) : gallery ? w.markListed(gallery.name) : w.mark}</p>
      {gallery?.note && <p className="s-note mcp-gallery">{gallery.note}</p>}
      {changed.map((t) => (
        <ChangedTool key={t.name} box tool={t} server={s.name} lang={lang} busy={busy !== undefined}
          onKeepOff={() => (t.on ? void act(`off ${t.name}`, async () => (await client.mcpTool(account, t.name, { on: false }), keepOff(account, t))) : keepOff(account, t))} onTurnOn={() => void turnOn(t)} />
      ))}
      <ToolList groups={groupsOf(s.tools, w)} lang={lang} linkOf={(t) => toolLink(account, t.name)} />
      {dialog === "sign-in" && <SignInAgain lang={lang} server={s} record={record} onClose={() => (setDialog(undefined), reload())} />}
      {dialog === "key" && <KeyDialog lang={lang} server={s} onClose={() => (setDialog(undefined), reload())} />}
      {dialog === "remove" && <RemoveDialog lang={lang} server={s} onClose={() => setDialog(undefined)} />}
    </Page>
  );
}

function RemoveDialog({ lang, server, onClose }: { lang: Lang; server: McpServer; onClose: () => void }) {
  const w = MCP_WORDS[lang];
  const { client, refresh } = useLive();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const remove = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      await client.mcpRemove(server.account);
      refresh();
      location.hash = "#/assistant/mcp";
    } catch (error) {
      setProblem(message(error, lang));
      setBusy(false);
    }
  };
  return (
    <Dialog title={w.removeTitle(server.name)} onClose={onClose} closeLabel={w.close} className="mcp-dialog"
      actions={<>
        <button type="button" className="yc-button" onClick={onClose} data-autofocus>{w.cancel}</button>
        <button type="button" className="yc-button yc-button--danger" disabled={busy} onClick={() => void remove()}>{busy ? w.removing : w.remove}</button>
      </>}>
      <p>{w.removeText}</p>
      {problem && <p className="wrong" role="alert">{problem}</p>}
    </Dialog>
  );
}

function KeyDialog({ lang, server, onClose }: { lang: Lang; server: McpServer; onClose: () => void }) {
  const w = MCP_WORDS[lang];
  const { client } = useLive();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const save = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    setBusy(true);
    setProblem(undefined);
    try {
      await client.mcpHostSet({ account: server.account, url: server.url, key: key.trim() });
      const now = await client.mcpRefresh(server.account);
      if (now.problem) {
        setProblem(codeWords(now.problem as Coded, lang));
        setBusy(false);
        return;
      }
      onClose();
    } catch (error) {
      setProblem(message(error, lang));
      setBusy(false);
    }
  };
  return (
    <Dialog title={w.keyTitle(server.name)} onClose={onClose} closeLabel={w.close} className="yc-trusted mcp-dialog">
      <form className="mcp-form" onSubmit={(e) => void save(e)}>
        <label className="yc-field"><span className="yc-field-label">{w.key}</span>
          <input className="yc-input" type="password" value={key} onChange={(e) => setKey(e.target.value)} {...NO_FILL_SECRET} spellCheck={false} data-autofocus required /></label>
        <p className="yc-fine">{w.keyHint}</p>
        {problem && <p className="wrong" role="alert">{problem}</p>}
        <div className="yc-actions yc-dialog-actions">
          <button type="button" className="yc-button" onClick={onClose}>{w.cancel}</button>
          <button className="yc-button yc-button--primary" disabled={busy || !key.trim()}>{busy ? w.saving : w.save}</button>
        </div>
      </form>
    </Dialog>
  );
}

export interface OwnApp { id: string; secret: string; share: boolean; replacing?: true }

export const NO_APP: OwnApp = { id: "", secret: "", share: false };
const givesApp = (found: McpDiscovered | undefined, own: OwnApp) => found?.client === "needed" || (own.replacing === true && (found?.client === "own" || found?.client === "own elsewhere"));

export const ownAppReady = (found: McpDiscovered | undefined, own: OwnApp) =>
  found === undefined || (givesApp(found, own) ? own.id.trim() !== "" : found.client === "own elsewhere" ? own.share : true);

export async function keepOwnApp(client: ReturnType<typeof useLive>["client"], account: string, found: McpDiscovered | undefined, own: OwnApp): Promise<boolean> {
  if (found && givesApp(found, own)) {
    await client.mcpOwnClient({ account, issuer: found.issuer, clientId: own.id.trim(), ...(own.secret.trim() ? { clientSecret: own.secret.trim() } : {}) });
    return false;
  }
  return found?.client === "own elsewhere" && own.share;
}

export function SignInFacts({ found, account, own, setOwn, again, lang, scopes = found.scopes, help, note }: {
  found: McpDiscovered; account?: string; own: OwnApp; setOwn: (own: OwnApp) => void; again: () => Promise<void>; lang: Lang;
  scopes?: string[]; help?: string; note?: ReactNode;
}) {
  const w = MCP_WORDS[lang];
  const ids = useId();
  const { client, accounts, packages } = useLive();
  const servers = useRead((c) => c.mcpServers(), [], ["mcp"]).data;
  const host = useRead((c) => c.mcpHost(), [], ["mcp"]);
  const gallery = useGalleryServers();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const site = hostOf(found.issuer);
  const [removed, setRemoved] = useState<string>();
  const kept = removed !== found.issuer && (found.client === "own" || found.client === "own elsewhere") ? host.data?.clients.find((c) => c.issuer === found.issuer) : undefined;
  const nameOf = (a: string) => {
    const server = servers?.find((s) => s.account === a);
    if (server) return serverLabel(server, host.data?.servers.find((r) => r.account === a), gallery?.find((g) => sameServer(g.address, server.url))).title;
    const own = accounts.find((x) => x.id === a);
    return own && (packages.find((p) => p.id === own.source)?.name ?? own.name);
  };
  const others = [...new Set((found.servers ?? kept?.servers ?? []).filter((a) => a !== account).map(nameOf).filter((n): n is string => !!n))];
  const elsewhere = found.client === "own elsewhere";
  const perms = permsOf(scopes, w);
  const remove = async () => {
    setBusy(true);
    setProblem(undefined);
    setOwn({ ...NO_APP, replacing: true });
    try {
      await client.mcpRemoveClient(found.issuer);
      setRemoved(found.issuer);
    } catch (error) {
      setOwn(NO_APP);
      setProblem(message(error, lang));
      setBusy(false);
      return;
    }
    host.reload();
    await again().catch((error: unknown) => setProblem(message(error, lang)));
    setBusy(false);
  };
  return (
    <>
      <p className="yc-fine mcp-scopes">{perms ? w.asksFor(site, perms) : w.asksForNothing(site)}</p>
      {kept && !own.replacing && !elsewhere && <p className="yc-fine mcp-own-kept">{w.ownAppKept}{others.length ? ` ${w.ownAppAlso(others)}` : ""}</p>}
      {elsewhere && !own.replacing && (
        <div className="mcp-own-kept">
          <label className="mcp-opt mcp-share" htmlFor={`${ids}-share`}>
            <input id={`${ids}-share`} type="checkbox" checked={own.share} disabled={busy} onChange={(e) => setOwn({ ...own, share: e.target.checked })} />
            <span>{w.shareOwn}</span>
          </label>
          <button type="button" className="yc-link mcp-another" disabled={busy} onClick={() => setOwn({ ...NO_APP, replacing: true })}>{w.anotherApp}</button>
        </div>
      )}
      {problem && <p className="wrong" role="alert">{problem}</p>}
      {givesApp(found, own) && (
        <fieldset className="mcp-own" disabled={busy}>
          <legend className="yc-field-label">{w.ownApp}</legend>
          <ol className="mcp-own-steps">
            <li className="mcp-own-step">
              <span className="mcp-step-n" aria-hidden="true">1</span>
              <div className="mcp-step-body">
                <p className="yc-fine">{w.ownAppStep1(site)}{help && <>{" "}<a className="yc-link mcp-help" href={help} target="_blank" rel="noopener noreferrer">{w.howToMake}<Mark svg={UI_ICON.external} /></a></>}</p>
                <ReturnAddress lang={lang} />
              </div>
            </li>
            <li className="mcp-own-step">
              <span className="mcp-step-n" aria-hidden="true">2</span>
              <div className="mcp-step-body">
                <p className="yc-fine">{w.ownAppStep2}</p>
                <label className="yc-field"><span className="yc-field-label">{w.clientId}</span>
                  <input className="yc-input" value={own.id} onChange={(e) => setOwn({ ...own, id: e.target.value })} {...NO_FILL} spellCheck={false} maxLength={512} required /></label>
                <label className="yc-field"><span className="yc-field-label">{w.clientSecret}</span>
                  <input className="yc-input" type="password" value={own.secret} onChange={(e) => setOwn({ ...own, secret: e.target.value })} {...NO_FILL_SECRET} spellCheck={false} maxLength={4096} /></label>
                {own.replacing && kept?.secret && <p className="yc-fine">{w.secretAgain}</p>}
              </div>
            </li>
          </ol>
          {own.replacing && kept && <div className="yc-actions"><button type="button" className="yc-button yc-button--small" onClick={() => setOwn({ ...NO_APP, share: own.share })}>{w.keepApp}</button></div>}
        </fieldset>
      )}
      {note}
      {(kept || scopes.length > 0) && (
        <details className="mcp-details">
          <summary>{w.details}</summary>
          {kept && elsewhere && others.length > 0 && <p className="yc-fine">{w.ownAppAlso(others)}</p>}
          <dl>
            {kept && <><dt>{w.clientId}</dt><dd className="mcp-mono">{kept.clientId}</dd></>}
            {scopes.length > 0 && <><dt>{w.scopes}</dt>{scopes.map((s) => <dd key={s} className="mcp-mono">{s}</dd>)}</>}
          </dl>
          {kept && !own.replacing && (
            <div className="yc-actions">
              {!elsewhere && <button type="button" className="yc-button yc-button--small" disabled={busy} onClick={() => setOwn({ ...own, replacing: true, id: kept.clientId, secret: "" })}>{w.changeApp}</button>}
              <button type="button" className="yc-button yc-button--small" disabled={busy} onClick={() => void remove()}>{busy ? w.removing : w.remove}</button>
            </div>
          )}
        </details>
      )}
    </>
  );
}

function SignInAgain({ lang, server, record, onClose }: { lang: Lang; server: McpServer; record?: McpHostRecord; onClose: () => void }) {
  const w = MCP_WORDS[lang];
  const { client } = useLive();
  const [found, setFound] = useState<McpDiscovered | "key">();
  const [own, setOwn] = useState<OwnApp>(NO_APP);
  const [started, setStarted] = useState<{ share: boolean; more?: McpSignInMore }>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const { server: gallery, ready: galleryReady } = useGalleryServerLookup(server.url);
  const extra = gallerySignIn(gallery);
  useEffect(() => {
    let gone = false;
    client.mcpDiscover(server.url, server.account).then((d) => gone || setFound(d), () => gone || setFound("key"));
    return () => void (gone = true);
  }, [client, server, record]);
  if (found === "key") return <KeyDialog lang={lang} server={server} onClose={onClose} />;
  if (started) return <SignInDialog lang={lang} account={server.account} url={server.url} name={server.name} shareClient={started.share} more={started.more} onClose={onClose} />;
  if (!signInReady(found, galleryReady)) return null;
  const discovered = found as McpDiscovered;
  const site = hostOf(discovered.issuer);
  const start = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    setBusy(true);
    setProblem(undefined);
    try {
      setStarted({ share: await keepOwnApp(client, server.account, discovered, own), more: extra.more });
    } catch (error) {
      setProblem(message(error, lang));
      setBusy(false);
    }
  };
  return (
    <Dialog title={w.signInTitle(server.name)} onClose={onClose} closeLabel={w.close} className="yc-trusted mcp-dialog">
      <form className="mcp-form" onSubmit={(e) => void start(e)}>
        <SignInFacts found={discovered} account={server.account} own={own} setOwn={setOwn} scopes={extra.scopes ?? discovered.scopes} help={extra.help}
          again={async () => setFound(await client.mcpDiscover(server.url, server.account))} lang={lang} />
        {problem && <p className="wrong" role="alert">{problem}</p>}
        <div className="yc-actions yc-dialog-actions">
          <button type="button" className="yc-button" onClick={onClose}>{w.cancel}</button>
          <button className="yc-button yc-button--primary" disabled={busy || !ownAppReady(discovered, own)}><Mark svg={UI_ICON.external} /><span className="yc-clip">{w.signInAt(site)}</span></button>
        </div>
      </form>
    </Dialog>
  );
}

export function SignInDialog({ lang, account, url, name, shareClient = false, more, own = false, landing, onClose, onSignedIn, onDone }: {
  lang: Lang; account: string; url: string; name: string; onClose: () => void; onSignedIn?: () => void; onDone?: () => void;
  shareClient?: boolean; more?: McpSignInMore; own?: boolean; landing?: string;
}) {
  const w = MCP_WORDS[lang];
  const { client, refresh } = useLive();
  const outcome = useSignInOutcome();
  const [opened] = useState(() => Date.now());
  const [start, setStart] = useState<{ authorize: string; issuer: string }>();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [named, setNamed] = useState(name);
  const [signed, setSigned] = useState(account);
  const app = inApp();
  const [paste, setPaste] = useState(!app);
  useEffect(() => follow(account), [account]);
  const doneNow = useRef(onDone);
  doneNow.current = onDone;
  useEffect(() => {
    if (done) doneNow.current?.();
  }, [done]);
  useEffect(() => {
    let gone = false;
    client.mcpSignIn(account, url, app, shareClient, more).then((s) => {
      if (gone) return;
      setStart(s);
      window.open(s.authorize, "_blank", "noopener,noreferrer");
    }, (error) => gone || setProblem(message(error, lang)));
    return () => void (gone = true);
  }, [client, account, url, app, lang, shareClient]);
  useEffect(() => {
    if (!outcome || outcome.at < opened) return;
    if ("account" in outcome && outcome.account === account) {
      setDone(true);
      if (outcome.listing !== undefined) setProblem(message(outcome.listing, lang));
      if (!own) client.mcpServer(account).then((s) => setNamed(s.name), () => {});
    }
    else if ("error" in outcome) setProblem(message(outcome.error, lang));
  }, [outcome, opened, account, lang, client, own]);
  const finish = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    setBusy(true);
    setProblem(undefined);
    try {
      const record = await client.mcpSignInFinish(code.trim());
      setSigned(record.account);
      if (record.account !== account) setNamed(hostOf(record.url));
      setDone(true);
      if (!own) await client.mcpRefresh(record.account).then((s) => setNamed(s.name), (error) => setProblem(message(error, lang)));
      refresh();
    } catch (error) {
      setProblem(message(error, lang));
    } finally {
      setBusy(false);
    }
  };
  const close = () => {
    if (done && (!own || landing)) location.hash = own ? landing! : `#/assistant/mcp/${encodeURIComponent(signed)}`;
    if (done) onSignedIn?.();
    onClose();
  };
  const site = start ? hostOf(start.issuer) : hostOf(url);
  return (
    <Dialog title={done ? w.signedInDone(named) : w.signInTitle(name)} onClose={close} closeLabel={w.close} className="yc-trusted mcp-dialog mcp-sign-in"
      actions={done ? <button type="button" className="yc-button yc-button--primary" data-autofocus onClick={close}>{w.close}</button> : undefined}>
      {!done && start && (
        <>
          <p>{w.opened(site)} <a className="yc-link" href={start.authorize} target="_blank" rel="noopener noreferrer">{w.openAgain}</a></p>
          {app && <p className="yc-fine">{w.appComesBack}</p>}
          {paste ? (
            <form className="mcp-form" onSubmit={(e) => void finish(e)}>
              <p>{w.pasteSteps}</p>
              <div className="mcp-paste">
                <label className="yc-field"><span className="yc-field-label">{w.pasteCode}</span>
                  <input className="yc-input yc-input--code" value={code} onChange={(e) => setCode(e.target.value)} {...NO_FILL_CODE} spellCheck={false} autoFocus={app} data-autofocus required /></label>
                <button className="yc-button yc-button--primary" disabled={busy || !code.trim()}>{busy ? w.finishing : w.finish}</button>
              </div>
            </form>
          ) : <p><button type="button" className="yc-link mcp-paste-instead" onClick={() => setPaste(true)}>{w.pasteInstead}</button></p>}
        </>
      )}
      {!done && !start && !problem && <p className="yc-fine" role="status">…</p>}
      {problem && <p className="wrong" role="alert">{problem}</p>}
    </Dialog>
  );
}

const isVersionedAccount = (accounts: readonly { id: string; version?: unknown }[], id: string) =>
  accounts.some((a) => a.id === id && a.version !== undefined);

export function useMcpAppLinks(): void {
  const { client, refresh, accounts } = useLive();
  const latest = useRef(accounts);
  latest.current = accounts;
  useEffect(() => onAppLink("oauth", ({ link }) => {
    if (isMailLink(link)) return;
    void client.mcpSignInFinish(link).then(async (record) => {
      const versioned = isVersionedAccount(latest.current, record.account);
      const listing = versioned ? undefined : await client.mcpRefresh(record.account).then(() => undefined, (error: unknown) => error ?? new Error());
      refresh();
      finished({ account: record.account, ...(listing === undefined ? {} : { listing }) });
      if (!followed(record.account)) location.hash = versioned ? `#/sources/${encodeURIComponent(record.account)}` : `#/assistant/mcp/${encodeURIComponent(record.account)}`;
    }, (error) => {
      finished({ error });
      if (!document.querySelector(".mcp-sign-in")) location.hash = "#/assistant/mcp";
    });
  }), [client, refresh]);
}

type Step = { at: "address" } | { at: "found"; url: string; home: boolean; name?: string; tools?: number; asks: "sign-in" | "key" | "nothing" | undefined; found?: McpDiscovered; gallery?: CatalogueServer; problem?: string };

export function looksHome(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const h = u.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (u.protocol === "http:") return true;
  if (!h.includes(".") && !h.includes(":")) return true;
  if (/\.(local|lan|home|internal|home\.arpa)$/.test(h)) return true;
  const v4 = h.split(".").map(Number);
  if (v4.length === 4 && v4.every((n) => Number.isInteger(n) && n >= 0 && n < 256)) {
    const [a, b] = v4 as [number, number];
    return a === 10 || (a === 172 && b >= 16 && b < 32) || (a === 192 && b === 168) || (a === 169 && b === 254) || (a === 100 && b >= 64 && b < 128);
  }
  return /^f[cd]|^fe[89ab]/.test(h);
}

function typedAddress(text: string): string | undefined {
  try {
    const u = new URL(text.trim());
    return (u.protocol === "https:" || u.protocol === "http:") && u.hostname ? u.href : undefined;
  } catch {
    return undefined;
  }
}

export function AddServer({ lang, onClose, given, locked = false }: { lang: Lang; onClose: () => void; given?: { address: string; why?: string }; locked?: boolean }) {
  const w = MCP_WORDS[lang];
  const { client, refresh } = useLive();
  const ids = useId();
  const [typed, setTyped] = useState(given?.address ?? "");
  const [allowHome, setAllowHome] = useState(false);
  const [askedHome, setAskedHome] = useState(false);
  const [step, setStep] = useState<Step>({ at: "address" });
  const [name, setName] = useState("");
  const [how, setHow] = useState<"sign-in" | "key" | "nothing">("nothing");
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [own, setOwn] = useState<OwnApp>(NO_APP);
  const [signIn, setSignIn] = useState<{ account: string; url: string; name: string; share: boolean; more?: McpSignInMore }>();
  const [homeSignIn, setHomeSignIn] = useState<McpServer>();
  const [made, setMade] = useState<McpServer>();
  const url = typedAddress(typed);
  const home = url !== undefined && (askedHome || looksHome(url));
  const place = url ? new URL(url).host : "";
  const { server: liveGallery, ready: galleryReady } = useGalleryServerLookup(url);
  const gallery = (step.at === "found" ? step.gallery : undefined) ?? liveGallery;
  const extra = gallerySignIn(gallery);
  const galleryLines = gallery && (gallery.note || gallery.costs) && (
    <div className="mcp-gallery">
      {gallery.note && <p className="yc-fine">{gallery.note}</p>}
      {gallery.costs && <p className="yc-fine">{gallery.costs}</p>}
    </div>
  );

  const read = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (!url) return setProblem(w.addressWrong);
    if (secretInAddress(url)) return setProblem(w.addressSecret);
    setBusy(true);
    setProblem(undefined);
    try {
      if (home) {
        setName("");
        setHow("nothing");
        setStep({ at: "found", url, home: true, asks: undefined });
        return;
      }
      const [probe, discovered, catalogue] = await Promise.all([
        client.mcpProbe(url),
        client.mcpDiscover(url).catch(() => undefined),
        galleryReady ? Promise.resolve(undefined) : client.engine<Catalogue>("GET", `/catalogue?language=${encodeURIComponent(lang)}`).catch(() => undefined),
      ]);
      if (probe.problem?.code === "mcp home network" || probe.problem?.code === "mcp not https") {
        setAskedHome(true);
        return;
      }
      const listedGallery = liveGallery ?? catalogue?.mcpServers?.find((s) => sameServer(s.address, url));
      const asks = discovered ? "sign-in" : probe.problem?.code === "mcp needs key" ? "key" : probe.problem ? undefined : "nothing";
      setName(listedGallery?.name ?? probe.name ?? "");
      setHow(asks ?? "nothing");
      setOwn({ id: "", secret: "", share: false });
      setStep({ at: "found", url, home: false, name: probe.name, tools: probe.tools, asks, found: discovered, gallery: listedGallery,
        problem: probe.problem && probe.problem.code !== "mcp needs key" ? codeWords(probe.problem as Coded, lang) : undefined });
    } catch (error) {
      setProblem(message(error, lang));
    } finally {
      setBusy(false);
    }
  };

  const add = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (step.at !== "found") return;
    setBusy(true);
    setProblem(undefined);
    let added = made?.url === step.url ? made : undefined;
    try {
      added ??= await client.mcpAdd(step.url, name.trim() && name.trim() !== step.name && name.trim() !== step.gallery?.name ? name.trim() : undefined);
      setMade(added);
      if (step.home || how === "key") await client.mcpHostSet({ account: added.account, url: step.url, ...(step.home ? { home: true } : {}), ...(how === "key" ? { key: key.trim() } : {}) });
      if (step.home || how === "key") added = await client.mcpRefresh(added.account);
      refresh();
      if (added.problem && how !== "sign-in") {
        setProblem(codeWords(added.problem as Coded, lang));
        return;
      }
      if (how === "sign-in" && step.found === undefined) {
        setHomeSignIn(added);
        return;
      }
      if (how === "sign-in") {
        setSignIn({ account: added.account, url: step.url, name: added.name, share: await keepOwnApp(client, added.account, step.found, own), more: extra.more });
        return;
      }
      location.hash = `#/assistant/mcp/${encodeURIComponent(added.account)}`;
      onClose();
    } catch (error) {
      setProblem(message(error, lang));
      if (added) refresh();
    } finally {
      setBusy(false);
    }
  };

  if (homeSignIn) {
    return <SignInAgain lang={lang} server={homeSignIn} onClose={() => (location.hash = `#/assistant/mcp/${encodeURIComponent(homeSignIn.account)}`, onClose())} />;
  }
  if (signIn) {
    return <SignInDialog lang={lang} account={signIn.account} url={signIn.url} name={signIn.name} shareClient={signIn.share} more={signIn.more}
      onClose={() => (location.hash = `#/assistant/mcp/${encodeURIComponent(signIn.account)}`, onClose())} />;
  }
  const tucked = step.at === "found" && !!gallery && step.asks === "sign-in" && step.found !== undefined;
  const option = (h: "sign-in" | "key" | "nothing") => step.at === "found" && (
    <label key={h} className="mcp-opt">
      <input type="radio" name={`${ids}-how`} value={h} checked={how === h} onChange={() => setHow(h)} />
      <span>{h === "sign-in" ? w.signInAt(step.found ? hostOf(step.found.issuer) : hostOf(step.url)) : h === "key" ? w.aKey : w.nothing}</span>
      {step.asks === h && <small>{w.whatItAsks}</small>}
    </label>
  );
  const note = gallery ? (
    <div className="mcp-listed">
      <Mark svg={UI_ICON.where} />
      {gallery.operations?.length
        ? <span><b>{w.checked}</b>{w.markChecked(gallery.name)}</span>
        : <span><b>{w.listed}</b>{w.listedText(gallery.name)}</span>}
    </div>
  ) : (
    <div className="mcp-callout">
      <Mark svg={UI_ICON.info} />
      <span><b>{w.notReviewed}</b>{w.notReviewedText}</span>
    </div>
  );
  return (
    <Dialog title={w.addTitle} onClose={onClose} closeLabel={w.close} className="mcp-dialog mcp-add">
      {step.at === "address" ? (
        <form className="mcp-form" onSubmit={(e) => void read(e)}>
          {given?.why && <p className="src-marks"><Chip plain>{w.byAssistant}</Chip></p>}
          {given?.why && (
            <section className="src-said" aria-labelledby={`${ids}-said`}>
              <h3 id={`${ids}-said`}>{w.assistantSays}</h3>
              <p>{given.why}</p>
            </section>
          )}
          <label className="yc-field"><span className="yc-field-label">{w.address}</span>
            <input className="yc-input" type="url" inputMode="url" value={typed} onChange={(e) => (setTyped(e.target.value), setProblem(undefined), setAllowHome(false), setAskedHome(false), setKey(""))}
              readOnly={busy || locked} placeholder="https://"
              {...NO_FILL} spellCheck={false} data-autofocus required aria-describedby={`${ids}-hint`} /></label>
          <p className="yc-fine" id={`${ids}-hint`}>{gallery && locked ? w.addressOwn(gallery.name) : w.addressHint}</p>
          {galleryLines}
          {home && (
            <div className="mcp-callout mcp-home">
              <Mark svg={UI_ICON.lock} />
              <span id={`${ids}-home`}><b>{w.homeTitle}</b>{w.homeText(place)}</span>
              <button type="button" role="switch" className="yc-switch s-switch" aria-checked={allowHome} aria-label={w.homeAllow(place)} aria-describedby={`${ids}-home`}
                onClick={() => setAllowHome(!allowHome)}>
                <span className="yc-switch-track" aria-hidden="true"><span className="yc-switch-thumb" /></span>
              </button>
            </div>
          )}
          {note}
          {problem && <p className="wrong" role="alert">{problem}</p>}
          <div className="yc-actions yc-dialog-actions">
            <button type="button" className="yc-button" onClick={onClose}>{w.cancel}</button>
            <button className="yc-button yc-button--primary" disabled={busy || !typed.trim() || (home && !allowHome)}>{busy ? w.reading : w.continue}</button>
          </div>
        </form>
      ) : (
        <form className="mcp-form" onSubmit={(e) => void add(e)}>
          <div className="yc-field"><span className="yc-field-label">{w.address}</span>
            <div className="mcp-found"><span>{step.url}</span><small>{step.tools !== undefined ? w.found(step.tools) : step.asks === "sign-in" || step.asks === "key" ? w.asksSignIn : step.home ? w.homeAllowed : w.notRead}</small></div></div>
          {step.problem && <p className="wrong" role="alert">{step.problem}</p>}
          <label className="yc-field"><span className="yc-field-label">{w.name}</span>
            <input className="yc-input" value={name} onChange={(e) => setName(e.target.value)} placeholder={step.name ?? hostOf(step.url)} maxLength={100} {...NO_FILL} spellCheck={false} /></label>
          <fieldset className="mcp-opts">
            <legend className="yc-field-label">{w.signingIn}</legend>
            {tucked ? <>{option("sign-in")}<details className="mcp-other-ways" open={how !== "sign-in" || undefined}><summary>{w.otherWays}</summary>{option("key")}{option("nothing")}</details></>
              : (["sign-in", "key", "nothing"] as const).filter((h) => h !== "sign-in" || step.asks === "sign-in" || step.home).map(option)}
          </fieldset>
          {how === "key" && (
            <label className="yc-field"><span className="yc-field-label">{w.key}</span>
              <input className="yc-input" type="password" value={key} onChange={(e) => setKey(e.target.value)} {...NO_FILL_SECRET} spellCheck={false} required /></label>
          )}
          <p className="yc-fine">{how === "sign-in" ? w.signInHint(step.found ? hostOf(step.found.issuer) : name || hostOf(step.url)) : how === "key" ? w.keyHint : w.nothingHint}</p>
          {!(how === "sign-in" && step.found) && galleryLines}
          {how === "sign-in" && step.found && <SignInFacts found={step.found} own={own} setOwn={setOwn} lang={lang}
            scopes={extra.scopes ?? step.found.scopes} help={extra.help} note={galleryLines}
            again={async () => {
              const found = await client.mcpDiscover(step.url);
              setStep((now) => (now.at === "found" && now.url === step.url ? { ...now, found } : now));
            }} />}
          {problem && <p className="wrong" role="alert">{problem}</p>}
          <div className="yc-actions yc-dialog-actions">
            <button type="button" className="yc-button" onClick={() => (setStep({ at: "address" }), setProblem(undefined))}>{w.back}</button>
            <button className="yc-button yc-button--primary" disabled={busy || (how === "key" && !key.trim()) || (how === "sign-in" && !ownAppReady(step.found, own))}>
              {how === "sign-in" && <Mark svg={UI_ICON.external} />}<span className="yc-clip">{busy ? w.adding : how === "sign-in" ? w.signInAt(step.found ? hostOf(step.found.issuer) : hostOf(step.url)) : w.addIt}</span>
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
