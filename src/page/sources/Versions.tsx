import { useEffect, useId, useState } from "react";
import type { Account, Package, Versions } from "@yourcanvas/protocol/contracts/connection-engine";
import { canvasCommands } from "../../lib/canvases.ts";
import type { McpDiscovered, McpHostRecord, TaskRead } from "../../lib/types.ts";
import { Dialog } from "../components/Dialog.tsx";
import { type Lang, useLanguage } from "../intro/language.ts";
import { SignInWindow } from "../sign-in/SignInWindow.tsx";
import { Mark } from "../intro/placeholders.tsx";
import { useLive, useRead } from "../live.tsx";
import { hostOf, keepOwnApp, NO_APP, type OwnApp, ownAppReady, SignInDialog, SignInFacts } from "../mcp/Servers.tsx";
import { MCP_WORDS } from "../mcp/words.ts";
import { UI_ICON } from "../shell/icons.ts";
import { message } from "../words.ts";
import { readersOf } from "./catalogue.ts";
import { accountLink } from "./List.tsx";
import { changeOf, countsOf, other, runsIn, stepsOf, unnamed, type Version, type VersionedOp, VERSIONS } from "./versions.ts";
import { ImapPasswordDialog } from "./ImapAccount.tsx";
import { SOURCES_WORDS, type SourcesWords } from "./words.ts";

type Op = VersionedOp & { language?: string };

const markOf = (o: Op, lang: Lang) => (o.language && o.language !== lang ? o.language : undefined);

export function countLine(w: SourcesWords, ops: VersionedOp[], version: Version): string {
  const c = countsOf(ops, version);
  return `${w.versions.reads(c.reads)} · ${w.versions.actions(c.actions)}`;
}

export function doesLine(w: SourcesWords, versions: Versions, ops: VersionedOp[], version: Version): string {
  const c = countsOf(ops, version);
  const reads = w.versions.reads(c.reads);
  return `${versions[version].about} ${c.actions ? w.versions.does(reads, w.versions.actions(c.actions)) : w.versions.doesReads(reads)}`;
}

function Way({ w, source, version, versions, ops }: { w: SourcesWords; source: string; version: Version; versions: Versions; ops: VersionedOp[] }) {
  const v = versions[version];
  const ownApp = version === "mcp" && versions.mcp.needs === "own-app";
  return (
    <div className="tv-way">
      <div><b className="tv-name">{w.versions.name[version]}</b><p className="tv-about">{v.about}</p></div>
      <dl>
        <dt>{w.versions.needs}</dt>
        <dd>{ownApp ? w.versions.needsOwnApp : w.versions.needsSignIn(source)}
          {ownApp && versions.mcp.help && <>{" "}<a className="yc-link" href={versions.mcp.help} target="_blank" rel="noopener noreferrer">{w.versions.howToMake}<Mark svg={UI_ICON.external} /><span className="yc-sr-only"> ({w.versions.newTab})</span></a></>}
        </dd>
        {v.limits && <><dt>{w.versions.limits}</dt><dd>{v.limits}</dd></>}
      </dl>
      <p className="tv-count">{countLine(w, ops, version)}</p>
    </div>
  );
}

export function WaysBox({ w, lang, source, versions, ops }: { w: SourcesWords; lang: Lang; source: string; versions: Versions; ops: Op[] }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const reads = ops.filter((o) => o.effect === "read");
  const acts = ops.filter((o) => o.effect === "action");
  const row = (o: Op) => (
    <tr key={o.id} className={VERSIONS.every((v) => runsIn(o, v)) ? undefined : "tv-one"}>
      <th scope="row" lang={markOf(o, lang)}>{o.title}</th>
      {VERSIONS.map((v) => <td key={v}>{runsIn(o, v)
        ? <><Mark svg={UI_ICON.check} /><span className="yc-sr-only">{w.versions.yes}</span></>
        : <><span aria-hidden="true">–</span><span className="yc-sr-only">{w.versions.no}</span></>}</td>)}
    </tr>
  );
  return (
    <div className="box tv-ways">
      <h2>{w.versions.title(source)}</h2>
      <p className="tv-lead">{w.versions.lead}</p>
      <div className="tv-cols">{VERSIONS.map((v) => <Way key={v} w={w} source={source} version={v} versions={versions} ops={ops} />)}</div>
      <div className="tv-foot">
        <button type="button" className="tv-compare" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>{w.versions.compare}<Mark svg={UI_ICON.down} /></button>
      </div>
      {open && (
        <table className="tv-table" id={id}>
          <thead><tr><th scope="col">{w.versions.canRead}</th>{VERSIONS.map((v) => <th scope="col" key={v}>{w.versions.name[v]}</th>)}</tr></thead>
          <tbody>
            {reads.map(row)}
            {acts.length > 0 && <tr className="tv-group"><th scope="col" colSpan={3}>{w.versions.canDo}</th></tr>}
            {acts.map(row)}
          </tbody>
        </table>
      )}
    </div>
  );
}

export function ChooseVersion({ w, source, versions, ops, onNext, onCancel }: {
  w: SourcesWords; source: string; versions: Versions; ops: VersionedOp[]; onNext: (v: Version) => void; onCancel: () => void;
}) {
  const [pick, setPick] = useState<Version>("browser");
  const name = useId();
  return (
    <Dialog title={w.add} className="wide tv-choose" closeLabel={w.close} onClose={onCancel}
      actions={<>
        <button type="button" className="yc-button" onClick={onCancel}>{w.cancel}</button>
        <button type="button" className="yc-button yc-button--primary" data-autofocus onClick={() => onNext(pick)}>{w.versions.next}</button>
      </>}>
      <p className="yc-fine">{w.versions.choose(source)}</p>
      <fieldset className="tv-pick" aria-label={w.versions.version}>
        {VERSIONS.map((v) => (
          <label className="tv-opt" key={v}>
            <input type="radio" name={name} value={v} checked={pick === v} onChange={() => setPick(v)} />
            <Way w={w} source={source} version={v} versions={versions} ops={ops} />
          </label>
        ))}
      </fieldset>
    </Dialog>
  );
}

export function useMcpRecords(): McpHostRecord[] | undefined {
  const { accounts } = useLive();
  const asks = accounts.some((a) => a.version !== undefined);
  return useRead((c) => (asks ? c.mcpHost() : Promise.resolve(undefined)), [asks], ["mcp", "home", "accounts"]).data?.servers;
}

export function useMcpRecord(account: string | undefined): McpHostRecord | undefined {
  return useMcpRecords()?.find((r) => r.account === account);
}

export function AccountSignIn({ account, onClose, onSignedIn }: { account: Account; onClose: (endedWith?: string) => void; onSignedIn?: (a: Account) => void }) {
  const { packages } = useLive();
  const [lang] = useLanguage();
  const pkg = packages.find((p) => p.id === account.source);
  if (account.kind === "imap" || pkg?.kind === "imap") {
    return <ImapPasswordDialog account={account} pkg={pkg} lang={lang} onClose={() => onClose()} onDone={onSignedIn} />;
  }
  if (account.version === "mcp" && pkg?.versions) {
    return <McpSignIn w={SOURCES_WORDS[lang]} lang={lang} pkg={pkg} versions={pkg.versions} account={account} onClose={() => onClose()} onAdded={onSignedIn} />;
  }
  return <SignInWindow account={account} onClose={onClose} />;
}

export function McpSignIn({ w, lang, pkg, versions, account, onBack, onClose, onAdded }: {
  w: SourcesWords; lang: Lang; pkg: Package; versions: Versions; account?: Account;
  onBack?: () => void; onClose: () => void; onAdded?: (a: Account) => void;
}) {
  const mw = MCP_WORDS[lang];
  const { client, refresh } = useLive();
  const url = versions.mcp.url;
  const [found, setFound] = useState<McpDiscovered | { error: string }>();
  const [own, setOwn] = useState<OwnApp>(NO_APP);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [made, setMade] = useState<Account | undefined>(account);
  const [started, setStarted] = useState<{ share: boolean }>();
  useEffect(() => {
    let gone = false;
    client.mcpDiscover(url, account?.id).then((d) => gone || setFound(d), (error) => gone || setFound({ error: message(error, lang) }));
    return () => void (gone = true);
  }, [client, url, account?.id, lang]);
  const claim = versions.mcp.claim === "email";
  if (started && made) {
    return <SignInDialog lang={lang} account={made.id} url={url} name={pkg.name} shareClient={started.share} own
      landing={onAdded || account ? undefined : accountLink(made.id)} onDone={onAdded && (() => onAdded(made))}
      more={{ claim, ...(claim && !unnamed(made, pkg.name) ? { name: made.name } : {}), scopes: versions.mcp.scopes, authorize: versions.mcp.authorize }}
      onClose={onClose} />;
  }
  const ready = found && !("error" in found) ? found : undefined;
  const site = ready ? hostOf(ready.issuer) : hostOf(url);
  const scopes = [...new Set([...(versions.mcp.scopes ?? ready?.scopes ?? []), ...(claim ? ["email"] : [])])];
  const start = async (e: { preventDefault(): void }) => {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const a = made ?? await client.engine<Account>("POST", "/accounts", { source: pkg.id, version: "mcp" });
      setMade(a);
      refresh();
      setStarted({ share: await keepOwnApp(client, a.id, ready, own) });
    } catch (error) {
      setProblem(message(error, lang));
      setBusy(false);
    }
  };
  return (
    <Dialog title={account ? mw.signInTitle(pkg.name) : w.add} className="yc-trusted mcp-dialog mcp-add" closeLabel={w.close} onClose={onClose}>
      <form className="mcp-form" onSubmit={(e) => void start(e)}>
        <div className="yc-field"><span className="yc-field-label">{w.versions.version}</span>
          <div className="mcp-found"><span>{w.versions.name.mcp}</span><small>{hostOf(url)}</small></div></div>
        <p className="yc-fine">{mw.signInHint(site)}</p>
        {!found && <p className="yc-fine" role="status">…</p>}
        {found && "error" in found && <p className="wrong" role="alert">{found.error}</p>}
        {ready && <SignInFacts found={ready} account={made?.id} own={own} setOwn={setOwn} lang={lang} scopes={scopes}
          help={versions.mcp.needs === "own-app" ? versions.mcp.help : undefined}
          again={async () => setFound(await client.mcpDiscover(url, made?.id))} />}
        {problem && <p className="wrong" role="alert">{problem}</p>}
        <div className="yc-actions yc-dialog-actions">
          <button type="button" className="yc-button" onClick={onBack ?? onClose}>{onBack ? w.versions.back : w.cancel}</button>
          <button className="yc-button yc-button--primary" disabled={busy || !ready || !ownAppReady(ready, own)}><Mark svg={UI_ICON.external} /><span className="yc-clip">{mw.signInAt(site)}</span></button>
        </div>
      </form>
    </Dialog>
  );
}

type Named = { task: string; canvases: string[] };

function useWidgetsOf(account: string, held: Set<string>): { pause: Named[]; keep: Named[] } | undefined {
  const { client } = useLive();
  const [found, setFound] = useState<{ pause: Named[]; keep: Named[] }>();
  const key = [...held].sort().join("\n");
  useEffect(() => {
    let gone = false;
    const cv = canvasCommands(client);
    void (async () => {
      const [tiles, list] = await Promise.all([cv.library(), cv.list()]);
      const named = readersOf(tiles, list, "", [account]);
      const steps = await Promise.all(named.map((n) => client.assistant<TaskRead>("task.get", { name: n.task }).then((t) => stepsOf(t.task.what), () => [])));
      const pauses = (i: number) => steps[i]!.some((s) => s.account === account && held.has(s.operation));
      return { pause: named.filter((_, i) => pauses(i)), keep: named.filter((_, i) => !pauses(i)) };
    })().then((f) => gone || setFound(f), () => gone || setFound({ pause: [], keep: [] }));
    return () => void (gone = true);
  }, [client, account, key]);
  return found;
}

export function ChangeVersion({ w, lang, account, versions, ops, signedIn, site, onClose, onChanged }: {
  w: SourcesWords; lang: Lang; account: Account & { version: Version }; versions: Versions; ops: Op[];
  signedIn: Record<Version, boolean>; site: string; onClose: () => void; onChanged: (to: Version) => void;
}) {
  const { client, actions, refresh } = useLive();
  const from = account.version;
  const to = other(from);
  const { pause, keep } = changeOf(ops, to);
  const widgets = useWidgetsOf(account.id, new Set(pause.map((o) => o.id)));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const waiting = (actions ?? []).filter((a) => a.account === account.id && a.status === "pending").length;
  const and = new Intl.ListFormat(lang, { type: "conjunction" });
  const named = (list: Named[]) => and.format(list.map((n) => w.versions.onCanvas(n.task, and.format(n.canvases))));
  const keptReads = keep.filter((o) => o.effect === "read");
  const allReads = ops.filter((o) => o.effect === "read");
  const goes = [
    ...(keptReads.length && keptReads.length === allReads.length ? [w.versions.allReads(keptReads.length)] : keptReads.map((o) => o.title)),
    ...keep.filter((o) => o.effect === "action").map((o) => o.title),
  ];
  const change = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      await client.engine<Account>("PUT", `/accounts/${encodeURIComponent(account.id)}/version`, { version: to });
      refresh();
      onChanged(to);
    } catch (error) {
      setProblem(message(error, lang));
      setBusy(false);
    }
  };
  const fine = [waiting ? w.versions.cancelled(waiting) : "", w.versions.stays, signedIn[from] ? (from === "browser" ? w.versions.keptBrowser : w.versions.keptMcp(site)) : ""].filter(Boolean).join(" ");
  return (
    <Dialog title={w.versions.changeTitle(w.versions.name[to])} className="tv-switch" closeLabel={w.close} onClose={onClose}
      actions={<>
        <button type="button" className="yc-button" data-autofocus onClick={onClose}>{w.versions.keep(w.versions.name[from])}</button>
        <button type="button" className="yc-button yc-button--primary" disabled={busy} onClick={() => void change()}>
          {busy ? w.versions.changing : signedIn[to] ? w.versions.change : w.versions.changeAndSignIn}
        </button>
      </>}>
      <p>{w.versions.changeLead(account.name, w.versions.name[to], versions[to].about)}</p>
      {pause.length > 0 && (
        <div className="tv-sec">
          <h3 className="tv-h">{w.versions.pause(pause.filter((o) => o.effect === "read").length, pause.filter((o) => o.effect === "action").length)}</h3>
          <ul className="tv-paused">{pause.map((o) => <li key={o.id} lang={markOf(o, lang)}>{o.title}</li>)}</ul>
        </div>
      )}
      {widgets === undefined && <p className="yc-fine" role="status">{w.versions.reading}</p>}
      {widgets && widgets.pause.length > 0 && (
        <div className="tv-sec">
          <h3 className="tv-h">{w.versions.widgetsPause(widgets.pause.length)}</h3>
          <p>{w.versions.widgetsPauseText(named(widgets.pause), widgets.pause.length > 1)}</p>
        </div>
      )}
      <div className="tv-sec">
        <h3 className="tv-h">{w.versions.goOn}</h3>
        <p>{goes.length ? `${and.format(goes)}.` : w.versions.nothingGoesOn}{widgets && widgets.keep.length > 0 ? ` ${w.versions.keepsWorking(named(widgets.keep), widgets.keep.length > 1)}` : ""}</p>
      </div>
      <p className="yc-fine">{fine}</p>
      {problem && <p className="wrong" role="alert">{problem}</p>}
    </Dialog>
  );
}
