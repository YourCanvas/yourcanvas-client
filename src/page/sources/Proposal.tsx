import { useEffect, useRef, useState } from "react";
import type { Client } from "../../lib/client.ts";
import type { Account, Catalogue } from "@yourcanvas/protocol/contracts/connection-engine";
import type { SourceProposal } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { NewAccount, SourceFacts } from "../../lib/types.ts";
import { useAnnounce } from "../components/Announcer.tsx";
import type { Lang } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { useLive } from "../live.tsx";
import { AddAccount, SignInLayer } from "../screens/Sources.tsx";
import { standingOf } from "../session.ts";
import { useMcpRecords } from "./Versions.tsx";
import { UI_ICON } from "../shell/icons.ts";
import { idWords, message, problemWords } from "../words.ts";
import { bringSource } from "./catalogue.ts";
import { ImportDialog } from "./Import.tsx";
import { SiteIcon, sourceLink } from "./List.tsx";
import { kindLine } from "./Sheet.tsx";
import { SOURCES_WORDS } from "./words.ts";

interface ShownSourceProposal {
  id: number;
  source: string;
  why: string;
  written?: true;
  state?: SourceProposal["state"];
  facts?: SourceFacts | null;
}

export interface CatalogueRead {
  data?: Catalogue;
  error?: string;
}

export const catalogueOf = (client: Client, lang: string): Promise<CatalogueRead> =>
  client.engine<Catalogue>("GET", `/catalogue?language=${encodeURIComponent(lang)}`).then((data) => ({ data }), (error) => ({ error: problemWords(error) }));

const answered = new Map<number, { state: "added" | "declined" }>();
const seenWaiting = new Set<number>();
const brought = new Set<number>();

export function SourceProposalCard({ lang, p, catalogue }: { lang: Lang; p: ShownSourceProposal; catalogue: CatalogueRead }) {
  const w = SOURCES_WORDS[lang];
  const { client, packages, accounts, signIns, home, refresh } = useLive();
  const mcp = useMcpRecords();
  const announce = useAnnounce();
  const [busy, setBusy] = useState<"add" | "no">();
  const [problem, setProblem] = useState<{ add?: string; no?: string }>({});
  const [, rerender] = useState(0);
  const [form, setForm] = useState(false);
  const [signingIn, setSigningIn] = useState<Account | NewAccount>();
  const [looking, setLooking] = useState<{ file: string }>();
  const card = useRef<HTMLElement>(null);
  const next = useRef<HTMLButtonElement>(null);
  const mine = answered.get(p.id);
  const state = p.state && p.state !== "waiting" ? p.state : mine?.state ?? p.state;
  useEffect(() => {
    if (state === "waiting") seenWaiting.add(p.id);
  }, [state, p.id]);
  const entry = catalogue.data?.sources.find((s) => s.id === p.source);
  const pkg = packages.find((x) => x.id === p.source);
  const focusOn = useRef(false);
  const mayFocus = () => !document.activeElement || document.activeElement === document.body || card.current?.contains(document.activeElement);
  useEffect(() => {
    if (!focusOn.current || state === "waiting") return;
    if (!mayFocus()) return void (focusOn.current = false);
    const target = next.current ?? (state === "added" && !pkg ? null : card.current);
    if (!target) return;
    focusOn.current = false;
    target.focus({ preventScroll: true });
  });
  if (!state) return null;

  const name = entry?.name ?? pkg?.name ?? p.facts?.name ?? idWords(p.source);
  const signsIn = (entry?.kind ?? pkg?.kind ?? p.facts?.kind ?? "signed-in") === "signed-in";
  const mineAccounts = accounts.filter((a) => a.source === p.source);
  const place = home?.thisMachine ? w.here.computer : w.here.home;
  const en = lang === "en" ? undefined : "en";

  const look = async () => {
    if (brought.has(p.id)) return imported();
    setBusy("add");
    setProblem({});
    try {
      setLooking(await client.assistant<{ file: string }>("source-proposal.file", { id: p.id }));
    } catch (error) {
      setProblem({ add: message(error) });
    } finally {
      setBusy(undefined);
    }
  };
  const imported = async () => {
    try {
      brought.add(p.id);
      const got = await client.assistant<SourceProposal>("source-proposal.added", { id: p.id });
      if (got.state !== "added") throw new Error(w.spFailed);
      answered.set(p.id, { state: "added" });
      focusOn.current = true;
    } catch (error) {
      setProblem({ add: message(error) });
    } finally {
      rerender((n) => n + 1);
      refresh();
    }
  };
  const add = async () => {
    if (p.written) return look();
    setBusy("add");
    setProblem({});
    try {
      await bringSource(client, p.source, lang);
      brought.add(p.id);
      refresh();
      const got = await client.assistant<SourceProposal>("source-proposal.added", { id: p.id });
      if (got.state !== "added") throw new Error(w.spFailed);
      answered.set(p.id, { state: "added" });
      announce(w.addedNamed(name));
      focusOn.current = true;
    } catch (error) {
      setProblem({ add: message(error) });
    } finally {
      setBusy(undefined);
      rerender((n) => n + 1);
      refresh();
    }
  };
  const no = async () => {
    setBusy("no");
    setProblem({});
    try {
      await client.assistant<SourceProposal>("source-proposal.no", { id: p.id });
      answered.set(p.id, { state: "declined" });
      announce(`${w.spDeclined}. ${w.spDeclinedText}`);
      focusOn.current = true;
    } catch (error) {
      setProblem({ no: message(error) });
    } finally {
      setBusy(undefined);
      rerender((n) => n + 1);
      refresh();
    }
  };

  const cannot = state === "waiting" && !p.written && (catalogue.data ? (entry ? undefined : w.spNotListed) : catalogue.error ? w.spUnread(catalogue.error) : undefined);
  const head = state === "declined" ? { text: w.spDeclined, sign: UI_ICON.declined, cls: "declined" }
    : state === "added" ? { text: !mine && !brought.has(p.id) && seenWaiting.has(p.id) ? w.spAddedMeanwhile : w.added, sign: UI_ICON.check, cls: "added" }
    : busy === "add" ? { text: w.adding, cls: "busy" }
    : problem.add ? { text: w.spFailed, sign: UI_ICON.failed, cls: "failed" }
    : cannot ? { text: w.spCannot, cls: "cannot" }
    : { text: w.spWaits, cls: "waits" };
  const reads: Array<{ id?: string; title: string; sends?: string; language?: string }> = (p.written ? p.facts?.operations : entry?.operations)?.filter((o) => o.effect === "read") ?? [];
  const sends = [...new Set(reads.map((o) => o.sends).filter((s): s is string => !!s))];
  const marked = (language?: string) => (language && language !== lang ? language : undefined);

  return (
    <div className="sp">
      <p className="sp-why"><span className="sp-who">{p.written ? w.spWrote : w.spAsks}</span> <span className="sp-said">{p.why}</span></p>
      <section className="sp-card yc-trusted" ref={card} tabIndex={-1} aria-label={w.spLabel(name)}>
        <div className="sp-hd">
          <SiteIcon source={p.source} name={name} />
          <div className="sp-t">
            <h3>{entry || pkg ? <a className="sp-name" href={sourceLink(p.source)}>{name}</a> : <span lang={en}>{name}</span>}</h3>
            {entry && <p className="sp-kind">{kindLine(w, lang, entry.kind, entry.countries)}</p>}
            {p.written && <p className="sp-kind">{w.imported.byAssistant} · {w.imported.notReviewed}</p>}
          </div>
          <span className={`sp-state ${head.cls}`}>{head.sign && <Mark svg={head.sign} />}{head.text}</span>
        </div>
        {state === "waiting" && (entry || (p.written && p.facts)) && (
          <div className="sp-facts">
            <h4>{w.canRead}</h4>
            <ul>{reads.map((o) => <li key={o.id ?? o.title} lang={marked(o.language)}>{o.title}</li>)}</ul>
            {sends.length > 0 && <>
              <h4>{w.goesWhere}</h4>
              <ul>{sends.map((s) => <li key={s}>{s}</li>)}</ul>
            </>}
          </div>
        )}
        {cannot && <p className="sp-line">{cannot}</p>}
        {state === "waiting" && problem.add && <p className="wrong" role="alert">{w.addFailed("")}<span lang={en}>{problem.add}</span></p>}
        {state === "waiting" && problem.no && <p className="wrong" role="alert">{w.spNoFailed("")}<span lang={en}>{problem.no}</span></p>}
        {state === "declined" && <p className="sp-line">{w.spDeclinedText}</p>}
        {state === "added" && (
          signsIn && pkg && !pkg.withdrawn && (mineAccounts.length === 0 || form)
            ? form
              ? <AddAccount w={w} source={p.source} lead={w.addAccountText(place)} submit={w.signInNext}
                onStart={(to) => (setForm(false), setSigningIn(to))} onCancel={() => (setForm(false), requestAnimationFrame(() => next.current?.focus()))} onAdded={() => setForm(false)} />
              : <>
                <p className="sp-line">{w.spAccountNext}</p>
                <div className="yc-actions"><button type="button" ref={next} className="yc-button yc-button--primary" onClick={() => setForm(true)}>{w.add}</button></div>
              </>
            : signsIn && mineAccounts.length > 0
              ? <ul className="sp-accounts">{mineAccounts.map((a) => {
                const s = standingOf(a, signIns[a.id], mcp, lang);
                return <li key={a.id}><b>{a.name}</b> <span className={s.wrong ? "wrong" : undefined}>{s.text}</span></li>;
              })}</ul>
              : <p className="sp-line">{w.spGoesOn}</p>
        )}
        {state === "waiting" && (
          <div className="yc-actions">
            <button type="button" className="yc-button" disabled={busy !== undefined} onClick={() => void no()}>{w.spNo}</button>
            {!cannot && (
              <button type="button" className="yc-button yc-button--primary" disabled={busy !== undefined || (!entry && !p.written)} aria-label={problem.add || p.written ? undefined : w.addNamed(name)}
                onClick={() => void add()}>{p.written ? (busy === "add" ? w.imported.looking : w.spLook) : busy === "add" ? w.adding : problem.add ? w.spTryAgain : w.addButtonShort}</button>
            )}
          </div>
        )}
      </section>
      {signingIn && <SignInLayer account={signingIn} onClose={() => setSigningIn(undefined)} />}
      {looking && <ImportDialog w={w} lang={lang} given={{ file: looking.file, why: p.why }} onImported={imported}
        onClose={() => (setLooking(undefined), requestAnimationFrame(() => mayFocus() && card.current?.focus({ preventScroll: true })))} />}
    </div>
  );
}
