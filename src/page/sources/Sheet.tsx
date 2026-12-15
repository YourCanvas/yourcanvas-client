import { type CSSProperties, useEffect, useRef, useState } from "react";
import { canvasCommands } from "../../lib/canvases.ts";
import type { Account, Catalogue, CatalogueEntry, CatalogueServer, Package } from "@yourcanvas/protocol/contracts/connection-engine";
import type { NewAccount } from "../../lib/types.ts";
import { useAnnounce } from "../components/Announcer.tsx";
import { BigSheet } from "../components/BigSheet.tsx";
import { Dialog } from "../components/Dialog.tsx";
import { MadeByYC } from "../components/MadeBy.tsx";
import type { Lang } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { useLive, useRead } from "../live.tsx";
import { AccountPage, AddAccount, NeedsYou, SignInLayer, SourceNotes, Yours } from "../screens/Sources.tsx";
import { mcpSessionOf, sessionOf } from "../session.ts";
import { useMcpRecords, WaysBox } from "./Versions.tsx";
import { versionsOf } from "./versions.ts";
import { UI_ICON } from "../shell/icons.ts";
import { message, sendsOut } from "../words.ts";
import { addSource, categoriesIn, countriesOf, found, foundServer, isCategory, lastReadOf, needsYou, readersOf, roadsOf, signInOf, type SignInMark } from "./catalogue.ts";
import { AddServer, hostOf, ReturnAddress } from "../mcp/Servers.tsx";
import { ImportShared, NotReviewed, Reaches } from "./Import.tsx";
import { accountLink, Missing, SiteIcon, sourceLink } from "./List.tsx";
import { SOURCES_WORDS, type SourcesWords } from "./words.ts";
import { codeWords } from "../code-words.ts";

type SourcesPart =
  | { view: "yours" } | { view: "needs" } | { view: "all" } | { view: "kind"; kind: string }
  | { view: "source"; id: string } | { view: "server"; id: string }
  | { view: "account"; id: string; at?: { view: "read" | "action" | "pace"; op?: string } };

function partOf([, detail, more, op]: string[]): SourcesPart {
  if (detail === undefined) return { view: "yours" };
  if (detail === "needs") return { view: "needs" };
  if (detail === "all") return { view: "all" };
  if (detail === "kind" && more !== undefined) return { view: "kind", kind: more };
  if (detail === "source" && more !== undefined) return { view: "source", id: more };
  if (detail === "server" && more !== undefined) return { view: "server", id: more };
  if (more === "read" || more === "action") return { view: "account", id: detail, at: { view: more, op } };
  if (more === "pace") return { view: "account", id: detail, at: { view: "pace" } };
  return { view: "account", id: detail };
}

const languageOf = (lang: Lang) => `?language=${encodeURIComponent(lang)}`;

export function SourcesSheet({ lang, route, onClose }: { lang: Lang; route: string[]; onClose: () => void }) {
  const w = SOURCES_WORDS[lang];
  const live = useLive();
  const part = partOf(route);
  const [query, setQuery] = useState("");
  const q = query.trim();
  const catalogue = useRead((c) => c.engine<Catalogue>("GET", `/catalogue${languageOf(lang)}`), [lang], ["catalogue", "mcp"]);
  const english = useRead((c) => (lang !== "en" && q ? c.engine<Catalogue>("GET", "/catalogue?language=en") : Promise.resolve(undefined)), [lang, q !== ""], ["catalogue"]);
  const sources = catalogue.data?.sources ?? [];
  const servers = catalogue.data?.mcpServers ?? [];
  const mcp = useMcpRecords();
  const needs = needsYou({ ...live, mcp });
  const [said, setSaid] = useState<string>();

  const main = useRef<HTMLDivElement>(null);
  const key = q ? "search" : `${part.view}/${"id" in part ? part.id : "kind" in part ? part.kind : ""}/${part.view === "account" && part.at ? `${part.at.view}/${part.at.op ?? ""}` : ""}`;
  useEffect(() => {
    main.current?.scrollTo({ top: 0 });
    const raf = requestAnimationFrame(() => {
      const at = document.activeElement;
      if (at && at !== document.body && at.checkVisibility()) return;
      main.current?.querySelector<HTMLElement>(".view h1")?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(raf);
  }, [key]);
  useEffect(() => {
    if (part.view !== "yours") setSaid(undefined);
  }, [part.view]);
  const address = route.join("/");
  useEffect(() => setQuery(""), [address]);

  const clear = () => setQuery("");
  const current = (on: boolean) => (on && !q ? "page" as const : undefined);
  const sourceAdded = part.view === "source" && live.packages.some((p) => p.id === part.id);
  const kinds = categoriesIn([...sources, ...servers]);
  const view = (() => {
    if (q) {
      const hits = sources.filter((s) => found(s, q, english.data?.sources.find((e) => e.id === s.id)));
      const serverHits = servers.filter((s) => foundServer(s, q));
      return (
        <section className="src-cat" aria-labelledby="src-view-title">
          <h1 className="src-title" id="src-view-title" tabIndex={-1}>{w.found(q)}</h1>
          <CatalogueProblem w={w} lang={lang} catalogue={catalogue.data} error={catalogue.error} />
          {hits.length || serverHits.length ? <Cards w={w} lang={lang} entries={hits} servers={serverHits} made={catalogue.data?.from === "gallery"} onAdded={catalogue.reload} onOpen={clear} /> : <p className="quiet" role="status">{w.noneFound(q)}</p>}
        </section>
      );
    }
    switch (part.view) {
      case "yours": return <Yours lang={lang} choose={sources.filter((s) => !s.added).length} said={said} />;
      case "needs": return <NeedsYou lang={lang} />;
      case "all":
      case "kind": {
        const title = part.view === "all" ? w.all : isCategory(part.kind) ? w.categories[part.kind] : w.all;
        const shown = part.view === "all" ? sources : sources.filter((s) => s.category === part.kind);
        const shownServers = part.view === "all" ? servers : servers.filter((s) => s.category === part.kind);
        return (
          <section className="src-cat" aria-labelledby="src-view-title">
            <h1 className="src-title" id="src-view-title" tabIndex={-1}>{title}<span aria-hidden="true">.</span></h1>
            <p className="src-lead">{w.allLead}</p>
            {kinds.length > 0 && (
              <nav className="src-kinds" aria-label={w.categoriesHead}>
                {kinds.map((k) => <a key={k.id} href={`#/sources/kind/${k.id}`} aria-current={part.view === "kind" && part.kind === k.id ? "page" : undefined}>{w.categories[k.id]}</a>)}
              </nav>
            )}
            <CatalogueProblem w={w} lang={lang} catalogue={catalogue.data} error={catalogue.error} />
            {shown.length || shownServers.length ? <Cards w={w} lang={lang} entries={shown} servers={shownServers} made={catalogue.data?.from === "gallery"} onAdded={catalogue.reload} />
              : catalogue.data && !catalogue.data.problem && <p className="quiet">{w.noneHere}</p>}
            {catalogue.data?.refreshedAt && <p className="src-fetched">{w.fetched(when(catalogue.data.refreshedAt, lang))}</p>}
            {part.view === "all" && <ImportShared w={w} lang={lang} />}
          </section>
        );
      }
      case "source": return <SourcePage key={part.id} w={w} lang={lang} id={part.id} catalogue={catalogue.data} onAdded={catalogue.reload}
        onRemoved={(text) => (setSaid(text), catalogue.reload())} />;
      case "server": return <ServerEntryPage key={part.id} w={w} lang={lang} id={part.id} catalogue={catalogue.data} />;
      case "account": {
        const source = live.accounts.find((a) => a.id === part.id)?.source;
        return <AccountPage key={part.id} w={w} lang={lang} id={part.id} at={part.at} made={catalogue.data?.from === "gallery" && sources.some((s) => s.id === source)} />;
      }
    }
  })();

  return (
    <BigSheet className={`sheet-sources flat${!q && (part.view === "account" || part.view === "source" || part.view === "server") ? " at-detail" : ""}`} labelledBy="sources-title" onClose={onClose}>
      <aside className="srail">
        <h2 id="sources-title">{w.title}</h2>
        <label className="find">
          <Mark svg={UI_ICON.search} />
          <input type="search" placeholder={w.find} aria-label={w.find} value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <nav aria-label={w.title}>
          <a href="#/sources" onClick={clear} aria-current={current(part.view === "yours" || part.view === "account" || sourceAdded)}>
            <span>{w.yours}</span><small>{live.packages.length}</small>
          </a>
          <a href="#/sources/needs" onClick={clear} aria-current={current(part.view === "needs")} className={needs.count ? "needs" : undefined}>
            <span>{w.needs}</span>{needs.count > 0 && <small>{needs.count}</small>}
          </a>
          <a href="#/sources/all" onClick={clear} aria-current={current(part.view === "all" || part.view === "server" || (part.view === "source" && !sourceAdded))}>
            <span>{w.all}</span>{catalogue.data && <small>{sources.length + servers.length}</small>}
          </a>
          {kinds.length > 0 && <p className="s-ghead" aria-hidden="true">{w.categoriesHead}</p>}
          {kinds.map((k) => (
            <a key={k.id} className="src-kind" href={`#/sources/kind/${k.id}`} onClick={clear} aria-current={current(part.view === "kind" && part.kind === k.id)}>
              <span>{w.categories[k.id]}</span><small>{k.n}</small>
            </a>
          ))}
        </nav>
      </aside>
      <div className="smain" ref={main}>
        <button type="button" className="sx" onClick={onClose}><Mark svg={UI_ICON.close} /><span className="yc-sr-only">{w.close}</span></button>
        <div className="view" key={key}>{view}</div>
      </div>
    </BigSheet>
  );
}

function when(t: string, lang: Lang): string {
  const d = new Date(t);
  const today = new Date().toDateString() === d.toDateString();
  const time = d.toLocaleTimeString(lang, { hour: "2-digit", minute: "2-digit" });
  if (today) return lang === "nl" ? `vandaag om ${time}` : `today at ${time}`;
  return `${d.toLocaleDateString(lang, { day: "numeric", month: "long" })} ${lang === "nl" ? "om" : "at"} ${time}`;
}

function CatalogueProblem({ w, lang, catalogue, error }: { w: SourcesWords; lang: Lang; catalogue?: Catalogue; error?: string }) {
  const why = catalogue?.problem ? codeWords(catalogue.problem, lang) : catalogue ? undefined : error;
  if (!why) return null;
  return (
    <div className="src-note wrong-note" role="status">
      <p>{why} {w.stillWorks}</p>
    </div>
  );
}

const readsLine = (e: CatalogueEntry) => e.operations.filter((o) => o.effect === "read").map((o) => o.title).join(" · ");

export function kindLine(w: SourcesWords, lang: Lang, kind: CatalogueEntry["kind"], countries?: string[]) {
  return [kind === "open" ? w.noSignIn : w.signsIn, ...countriesOf(countries, lang)].join(" · ");
}

function useAdd(lang: Lang, onAdded: () => void) {
  const { client, refresh } = useLive();
  const announce = useAnnounce();
  const [state, setState] = useState<Record<string, { busy?: boolean; added?: boolean; problem?: string }>>({});
  const add = async (e: Pick<CatalogueEntry, "id" | "name">, w: SourcesWords) => {
    setState((s) => ({ ...s, [e.id]: { busy: true } }));
    try {
      await addSource(client, e.id, lang);
      setState((s) => ({ ...s, [e.id]: { added: true } }));
      announce(w.addedNamed(e.name));
      refresh();
      onAdded();
      return true;
    } catch (error) {
      setState((s) => ({ ...s, [e.id]: { problem: message(error) } }));
      return false;
    }
  };
  return { state, add };
}

function Cards({ w, lang, entries, servers = [], made, onAdded, onOpen }: {
  w: SourcesWords; lang: Lang; entries: CatalogueEntry[]; servers?: CatalogueServer[]; made?: boolean; onAdded: () => void;
  onOpen?: () => void;
}) {
  const live = useLive();
  const { state, add } = useAdd(lang, onAdded);
  const links = useRef<Record<string, HTMLAnchorElement | null>>({});
  const [signingIn, setSigningIn] = useState<{ id: string; mark: SignInMark }>();
  return (
    <div className="src-cards">
      {entries.map((e, i) => {
        const st = state[e.id] ?? {};
        const added = e.added || st.added === true;
        const mark = signInOf(e, added, live);
        const countries = countriesOf(e.countries, lang);
        return (
          <article className="src-card" key={e.id} style={{ "--i": Math.min(i, 8) } as CSSProperties}>
            <div className="hd">
              <SiteIcon source={e.id} name={e.name} />
              <a className="open" href={sourceLink(e.id)} onClick={onOpen} ref={(el) => void (links.current[e.id] = el)}>{e.name}</a>
              {made && <MadeByYC lang={lang} short />}
            </div>
            <p className={e.about ? "l about" : "l"}>{e.about ?? readsLine(e)}</p>
            <div className="ft">
              {mark.state === "you-sign-in" && <YouSignIn w={w} />}
              {roadsOf(e).map((road) => <span key={road} className="tag via">{w.road[road]}</span>)}
              {countries.length === 1 && <span className="tag">{countries[0]}</span>}
              {countries.length > 1 && <span className="tag" title={countries.join(" · ")}>{w.countries(countries.length)}</span>}
              {!added
                ? <button type="button" className="yc-btn yc-btn--light small add" disabled={st.busy} aria-label={w.addNamed(e.name)}
                  onClick={() => void add(e, w).then((ok) => ok && links.current[e.id]?.focus({ preventScroll: true }))}>
                  {st.busy ? w.adding : w.addButtonShort}
                </button>
                : mark.state === "signed-in"
                  ? <span className="did ok"><Mark svg={UI_ICON.check} />{w.signedIn}</span>
                  : mark.state === "sign-in" || mark.state === "sign-in-again"
                    ? <SignInButton w={w} name={e.name} mark={mark} small onClick={() => setSigningIn({ id: e.id, mark })} />
                    : <span className="did"><Mark svg={UI_ICON.check} />{w.added}</span>}
            </div>
            {st.problem && <p className="stop" role="alert">{w.addFailed(st.problem)}</p>}
          </article>
        );
      })}
      {servers.map((e, i) => <ServerCard key={`mcp ${e.id}`} w={w} lang={lang} entry={e} at={entries.length + i} made={made} onOpen={onOpen} />)}
      {signingIn && <StartSignIn w={w} source={signingIn.id} mark={signingIn.mark} onClose={() => {
        setSigningIn(undefined);
        requestAnimationFrame(() => (!document.activeElement || document.activeElement === document.body) && links.current[signingIn.id]?.focus({ preventScroll: true }));
      }} />}
    </div>
  );
}

const serverLink = (id: string) => `#/sources/server/${encodeURIComponent(id)}`;
const settingsLink = (account: string) => `#/assistant/mcp/${encodeURIComponent(account)}`;

const focusBack = (to: { current: HTMLElement | null }) =>
  requestAnimationFrame(() => (!document.activeElement || document.activeElement === document.body) && to.current?.focus({ preventScroll: true }));

function ServerCard({ w, lang, entry, at, made, onOpen }: { w: SourcesWords; lang: Lang; entry: CatalogueServer; at: number; made?: boolean; onOpen?: () => void }) {
  const [adding, setAdding] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  return (
    <article className="src-card src-card--mcp" style={{ "--i": Math.min(at, 8) } as CSSProperties}>
      <div className="hd">
        <SiteIcon source={entry.id} name={entry.name} />
        <a className="open" href={serverLink(entry.id)} onClick={onOpen}>{entry.name}</a>
        {made && <MadeByYC lang={lang} short />}
      </div>
      <p className="l">{entry.about}</p>
      {entry.costs && <p className="l">{entry.costs}</p>}
      <div className="ft">
        <span className="tag via" title={w.viaMcpTitle}>{w.road.mcp}</span>
        {entry.added
          ? <span className="did"><Mark svg={UI_ICON.check} />{w.added}</span>
          : <button type="button" ref={button} className="yc-btn yc-btn--light small add" aria-label={w.addNamed(entry.name)} onClick={() => setAdding(true)}>{w.addButtonShort}</button>}
      </div>
      {adding && <AddServer lang={lang} given={{ address: entry.address }} locked onClose={() => (setAdding(false), focusBack(button))} />}
    </article>
  );
}

function OwnAppBox({ w, lang, note, help, viaMcp }: { w: SourcesWords; lang: Lang; note?: string; help?: string; viaMcp?: boolean }) {
  const b = w.ownAppBox;
  return (
    <div className="own-app-box">
      <b>{viaMcp ? b.viaMcpTitle : b.title}</b>
      <p>{note ?? (viaMcp ? b.viaMcpLead : b.lead)}</p>
      <p>{b.returnLine}</p>
      <ReturnAddress lang={lang} />
      {help && (
        <p className="own-app-link">
          <a className="yc-link own-app-help" href={help} target="_blank" rel="noopener noreferrer">
            {w.versions.howToMake}<Mark svg={UI_ICON.external} /><span className="yc-sr-only"> ({w.versions.newTab})</span>
          </a>
        </p>
      )}
    </div>
  );
}

function ServerEntryPage({ w, lang, id, catalogue }: { w: SourcesWords; lang: Lang; id: string; catalogue?: Catalogue }) {
  const entry = catalogue?.mcpServers?.find((s) => s.id === id);
  const [adding, setAdding] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  if (!entry) return catalogue ? <Missing back="#/sources/all" label={w.back} said={w.noSuch} /> : <p className="quiet" role="status">…</p>;
  const ops = entry.operations ?? [];
  const reads = ops.filter((o) => o.effect === "read");
  const acts = ops.filter((o) => o.effect === "action");
  const out = acts.filter((o) => o.sendsOut === true);
  const inside = acts.filter((o) => o.sendsOut !== true);
  const marked = (language?: string) => (language && language !== lang ? language : undefined);
  return (
    <div className="src-page">
      <a className="back" href="#/sources/all"><Mark svg={UI_ICON.back} />{w.back}</a>
      <div className="dh">
        <SiteIcon source={entry.id} name={entry.name} />
        <div className="dt">
          <div className="src-tl">
            <h1 className="src-title" id="src-view-title" tabIndex={-1}>{entry.name}</h1>
            {catalogue?.from === "gallery" && <MadeByYC lang={lang} />}
          </div>
          <p><span className="tag via" title={w.viaMcpTitle}>{w.road.mcp}</span></p>
        </div>
        {entry.added && entry.account
          ? <a className="yc-btn yc-btn--light add-big" href={settingsLink(entry.account)}>{w.openInSettings}</a>
          : <button type="button" ref={button} className="yc-btn yc-btn--light add-big" onClick={() => setAdding(true)}><Mark svg={UI_ICON.plus} />{w.addButtonShort}</button>}
      </div>
      <div className="two">
        <div className="box">
          <h2>{w.connects}</h2>
          <ul>{[entry.about, ...(entry.needs === "own-app" ? [] : [entry.note]), entry.costs].filter(Boolean).map((line) => <li key={line}>{line}</li>)}</ul>
          {entry.needs === "own-app" && <OwnAppBox w={w} lang={lang} note={entry.note} help={entry.help} />}
        </div>
        <div className="box">
          <ul className="facts">
            <li><b>{w.runBy(entry.name)}</b><span>{w.connectsAt(hostOf(entry.address))}</span></li>
            <li><b>{w.serverSignIn}</b><span>{w.serverSignInText}</span></li>
            {ops.length
              ? <li><b>{w.checkedByUs}</b><span>{w.checkedByUsText}</span></li>
              : <li><b>{w.toolsNotReviewed}</b><span>{w.toolsFrom(entry.name)}</span></li>}
          </ul>
        </div>
      </div>
      {ops.length > 0 && (
        <div className="stack">
          <div className="box">
            <h2>{w.canRead}</h2>
            <Chips ops={reads} marked={marked} />
            {acts.length > 0 && <>
              <h2>{w.canDo}</h2>
              {out.length > 0 && inside.length > 0
                ? <>
                  <h3>{w.reachesOthers}</h3>
                  <Chips ops={out} marked={marked} />
                  <h3>{w.inYourAccount}</h3>
                  <Chips ops={inside} marked={marked} />
                </>
                : <Chips ops={acts} marked={marked} />}
            </>}
          </div>
        </div>
      )}
      {adding && <AddServer lang={lang} given={{ address: entry.address }} locked onClose={() => (setAdding(false), focusBack(button))} />}
    </div>
  );
}

function YouSignIn({ w }: { w: SourcesWords }) {
  return <span className="src-pill"><Mark svg={UI_ICON.key} />{w.signsIn}</span>;
}

function SignInButton({ w, name, mark, small, onClick }: {
  w: SourcesWords; name: string; mark: SignInMark & { state: "sign-in" | "sign-in-again" }; small?: boolean; onClick: () => void;
}) {
  const again = mark.state === "sign-in-again";
  return (
    <button type="button" className={`yc-btn yc-btn--light ${small ? "small src-sign" : "add-big"}`} aria-label={again ? w.signInAgainNamed(name) : w.signInNamed(name)} onClick={onClick}>
      <Mark svg={again ? UI_ICON.refresh : UI_ICON.key} />{again ? w.signInAgain : w.signInNext}
    </button>
  );
}

function StartSignIn({ w, source, mark, onClose }: { w: SourcesWords; source: string; mark: SignInMark; onClose: () => void }) {
  const { packages, home } = useLive();
  const [to, setTo] = useState<Account | NewAccount | undefined>("account" in mark ? mark.account : undefined);
  if (to) return <SignInLayer account={to} onClose={onClose} />;
  const pkg = packages.find((p) => p.id === source);
  const asks = pkg?.kind === "imap" || Object.keys((pkg?.settings as { properties?: object } | undefined)?.properties ?? {}).length > 0;
  const form = <AddAccount w={w} source={source} lead={w.addAccountText(home?.thisMachine ? w.here.computer : w.here.home)} submit={w.signInNext} onStart={setTo} onCancel={onClose} onAdded={() => onClose()} />;
  return asks ? <Dialog title={w.add} closeLabel={w.close} onClose={onClose}>{form}</Dialog> : form;
}

function SourcePage({ w, lang, id, catalogue, onAdded, onRemoved }: {
  w: SourcesWords; lang: Lang; id: string; catalogue?: Catalogue; onAdded: () => void; onRemoved: (said: string) => void;
}) {
  const live = useLive();
  const { packages, accounts, operations, signIns, home } = live;
  const pkg = packages.find((p) => p.id === id);
  const entry = catalogue?.sources.find((s) => s.id === id);
  const { state, add } = useAdd(lang, onAdded);
  const [adding, setAdding] = useState(false);
  const [signingIn, setSigningIn] = useState<Account | NewAccount>();
  const [removing, setRemoving] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const host = useRead((c) => (accounts.some((a) => a.source === id && a.version === "mcp") ? c.mcpHost() : Promise.resolve(undefined)),
    [accounts.some((a) => a.source === id && a.version === "mcp")], ["mcp", "home", "accounts"]).data;
  if (!pkg && !entry) {
    return catalogue ? <Missing back="#/sources/all" label={w.back} said={w.noSuch} /> : <p className="quiet" role="status">…</p>;
  }
  const name = entry?.name ?? pkg!.name;
  const kind = entry?.kind ?? pkg?.kind ?? "signed-in";
  const ops = entry?.operations ?? operations.filter((o) => o.source === id).map((o) => ({ id: o.id, title: o.title, effect: o.effect, sends: o.sends, sendsOut: o.sendsOut, language: o.language, versions: o.versions }));
  const versions = kind === "signed-in" ? versionsOf(entry, pkg) : undefined;
  const reads = ops.filter((o) => o.effect === "read");
  const acts = ops.filter((o) => o.effect === "action");
  const out = acts.filter((o) => sendsOut(o, !pkg?.imported));
  const inside = acts.filter((o) => !sendsOut(o, !pkg?.imported));
  const sends = reads.filter((o) => o.sends);
  const credit = entry?.credit ?? pkg?.credit;
  const mine = accounts.filter((a) => a.source === id);
  const st = state[id] ?? {};
  const added = pkg !== undefined;
  const marked = (language?: string) => (language && language !== lang ? language : undefined);
  const place = home?.thisMachine ? w.here.computer : w.here.home;
  const mark = signInOf({ id, kind }, added, live);
  const countries = countriesOf(entry?.countries ?? pkg?.countries, lang).join(" · ");
  const roads = roadsOf({ kind, versions });
  return (
    <div className="src-page">
      <a className="back" href={added ? "#/sources" : "#/sources/all"}><Mark svg={UI_ICON.back} />{added ? w.backYours : w.back}</a>
      <div className="dh">
        <SiteIcon source={id} name={name} />
        <div className="dt">
          <div className="src-tl">
            <h1 className="src-title" id="src-view-title" ref={title} tabIndex={-1}>{name}</h1>
            {catalogue?.from === "gallery" && entry && <MadeByYC lang={lang} />}
            {pkg?.imported && <NotReviewed w={w} />}
          </div>
          {entry?.about && <p className="about">{entry.about}</p>}
          <p>{mark.state === "you-sign-in" && <YouSignIn w={w} />}{roads.map((road) => <span key={road} className="tag via">{w.road[road]}</span>)}{countries && <span>{countries}</span>}</p>
        </div>
        {!added
          ? <button type="button" className="yc-btn yc-btn--light add-big" disabled={st.busy || !entry} onClick={() => void add({ id, name }, w).then((ok) => ok && title.current?.focus())}>
            <Mark svg={UI_ICON.plus} />{st.busy ? w.adding : w.addButtonShort}
          </button>
          : mark.state === "sign-in-again"
            ? <SignInButton w={w} name={name} mark={mark} onClick={() => setSigningIn(mark.account)} />
            : <span className="did"><Mark svg={UI_ICON.check} />{w.added}</span>}
      </div>
      {st.problem && <p className="wrong" role="alert">{w.addFailed(st.problem)}</p>}
      {added && <SourceNotes w={w} lang={lang} only={id} />}
      {versions?.mcp.needs === "own-app" && <OwnAppBox w={w} lang={lang} viaMcp help={versions.mcp.help} />}
      <div className="stack">
        <div className="box">
          <h2>{w.canRead}</h2>
          <Chips ops={reads} marked={marked} />
          {sends.length > 0 && <>
            <h2>{w.goesWhere}</h2>
            <ul>{sends.map((o) => <li key={o.id} lang={marked(o.language)}><span>{o.sends}</span></li>)}</ul>
          </>}
          {acts.length > 0 && <>
            <h2>{w.canDo}</h2>
            {out.length > 0 && inside.length > 0
              ? <>
                <h3>{w.reachesOthers}</h3>
                <Chips ops={out} marked={marked} />
                <h3>{w.inYourAccount}</h3>
                <Chips ops={inside} marked={marked} />
              </>
              : <Chips ops={acts} marked={marked} />}
          </>}
        </div>
        <div className="box">
          <ul className="facts">
            <li><b>{kind === "open" ? w.kindOpen : w.kindSignIn}</b>{kind !== "open" && <span>{w.addAccountText(place)}</span>}</li>
            {acts.length === 0 && <li><b>{w.onlyReads}</b></li>}
            {pkg?.imported && pkg.addresses && <li><b>{w.imported.canReach}</b><Reaches w={w} reaches={pkg.addresses} /></li>}
            {credit && (
              <li><b>{w.credit}</b><span lang="en">{credit.text}</span>
                <a className="yc-link" href={credit.licence} target="_blank" rel="noopener noreferrer">{w.licence}</a></li>
            )}
          </ul>
        </div>
        {versions && <WaysBox w={w} lang={lang} source={name} versions={versions} ops={ops} />}
      </div>
      {added && kind !== "open" && !pkg.withdrawn && (
        <section className="accounts" aria-labelledby="src-accounts">
          <h2 id="src-accounts">{w.yourAccounts}</h2>
          {mine.length > 0 && (
            <ul className="yc-sheet src-list">
              {mine.map((a) => {
                const s = versions && a.version === "mcp" ? mcpSessionOf(host?.servers.find((r) => r.account === a.id), lastReadOf(operations, a.id), lang) : sessionOf(a, signIns[a.id], lang);
                return (
                  <li className="src-row" key={a.id}>
                    <a className="src-main src-open" href={accountLink(a.id)}>
                      <SiteIcon source={pkg.id} name={pkg.name} />
                      <span className="src-text"><span className="src-name"><span className="src-who">{a.name}</span></span>
                        <span className={`src-sub${s.wrong ? " wrong" : ""}`}>{s.text}</span></span>
                    </a>
                    {versions && a.version && <span className="tag via tv-tag">{w.versions.name[a.version]}</span>}
                  </li>
                );
              })}
            </ul>
          )}
          {adding
            ? <div className="add-account">
              <AddAccount w={w} source={id} lead={w.addAccountText(place)} submit={w.signInNext}
                onStart={(to) => (setAdding(false), setSigningIn(to))} onCancel={() => setAdding(false)}
                onAdded={(a) => (setAdding(false), location.hash = accountLink(a.id))} />
            </div>
            : <button type="button" className="yc-button" onClick={() => setAdding(true)}>{w.add}</button>}
        </section>
      )}
      {added && (
        <div className="end">
          <button type="button" className="yc-button yc-button--danger" onClick={() => setRemoving(true)}>{w.removeSource}</button>
        </div>
      )}
      {signingIn && <SignInLayer account={signingIn} onClose={() => {
        setSigningIn(undefined);
        requestAnimationFrame(() => (!document.activeElement || document.activeElement === document.body) && title.current?.focus({ preventScroll: true }));
      }} />}
      {removing && pkg && <RemoveSource w={w} lang={lang} pkg={pkg} name={name} accounts={mine} onClose={() => setRemoving(false)}
        onRemoved={(more) => (setRemoving(false), onRemoved([w.removed(name), more].filter(Boolean).join(" ")), location.hash = "#/sources")} />}
    </div>
  );
}

function Chips({ ops, marked }: { ops: { id: string; title: string; language?: string }[]; marked: (language?: string) => string | undefined }) {
  return <ul className="chips">{ops.map((o) => <li key={o.id} lang={marked(o.language)}>{o.title}</li>)}</ul>;
}

function RemoveSource({ w, lang, pkg, name, accounts, onClose, onRemoved }: {
  w: SourcesWords; lang: Lang; pkg: Package; name: string; accounts: Account[]; onClose: () => void;
  onRemoved: (more?: string) => void;
}) {
  const { client, refresh } = useLive();
  const logins = useRead((c) => c.logins(), [], ["home", "accounts"]);
  const [readers, setReaders] = useState<{ task: string; canvases: string[] }[]>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  useEffect(() => {
    let gone = false;
    const cv = canvasCommands(client);
    void Promise.all([cv.library(), cv.list()])
      .then(([tiles, list]) => gone || setReaders(readersOf(tiles, list, pkg.id, accounts.map((a) => a.id))), (error) => gone || setProblem(message(error)));
    return () => void (gone = true);
  }, []);
  const saved = (logins.data ?? []).filter((l) => accounts.some((a) => a.id === l.account)).length;
  const known = readers !== undefined && (accounts.length === 0 || logins.data !== undefined || logins.error !== undefined);
  const remove = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      await client.engine("DELETE", `/packages/${encodeURIComponent(pkg.id)}`);
    } catch (error) {
      setBusy(false);
      return setProblem(message(error));
    }
    const failed: string[] = [];
    for (const r of readers ?? []) await client.assistant("task.off", { name: r.task }).catch((error) => failed.push(message(error)));
    refresh();
    onRemoved(failed.length ? w.offFailed(failed[0]!) : undefined);
  };
  const and = new Intl.ListFormat(lang, { type: "conjunction" });
  const list = readers && and.format(readers.map((r) => (r.canvases.length ? w.onCanvases(r.task, and.format(r.canvases)) : w.inLibrary(r.task))));
  return (
    <Dialog title={w.removeSourceTitle(name)} closeLabel={w.close} onClose={onClose} actions={<>
      <button type="button" className="yc-button" data-autofocus onClick={onClose}>{w.keep}</button>
      <button type="button" className="yc-button yc-button--danger" disabled={busy || !known} onClick={() => void remove()}>{busy ? w.removing : w.removeYes}</button>
    </>}>
      {accounts.length > 0 && <p>{w.removeAccounts(accounts.length, saved)}{logins.error && !logins.data ? ` ${w.unread(logins.error)}` : ""}</p>}
      <p>{readers === undefined ? (problem ? "" : w.reading) : readers.length ? w.removeWidgets(list!) : w.removeNoWidgets}</p>
      {problem && <p className="wrong" role="alert" lang={lang === "en" ? undefined : "en"}>{problem}</p>}
    </Dialog>
  );
}
