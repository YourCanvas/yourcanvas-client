import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { Account, Catalogue, Operation, Package } from "@yourcanvas/protocol/contracts/connection-engine";
import { useAnnounce } from "../components/Announcer.tsx";
import { Chip, type Tone } from "../components/Setting.tsx";
import type { Lang } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { useLive, useRead } from "../live.tsx";
import { UI_ICON } from "../shell/icons.ts";
import { PopMenu } from "../shell/PopMenu.tsx";
import { ago } from "../words.ts";
import { rowOf, type RowLabel, type RowState } from "./catalogue.ts";
import { useMcpRecords } from "./Versions.tsx";
import { NotReviewed } from "./Import.tsx";
import { PasswordDialog, RemoveDialog } from "./PasswordDialog.tsx";
import type { SourcesWords } from "./words.ts";

export const accountLink = (id: string) => `#/sources/${encodeURIComponent(id)}`;
export const sourceLink = (id: string) => `#/sources/source/${encodeURIComponent(id)}`;

const SAID_MS = 4000;

export function SiteIcon({ source, name }: { source?: string; name: string }) {
  const { client, gallery } = useLive();
  const icon = source === undefined ? undefined : client.galleryIcon(gallery.answer?.index, source);
  const [broken, setBroken] = useState<string>();
  if (icon && broken !== icon) {
    return <span className="src-ico" aria-hidden="true"><img src={icon} alt="" width={20} height={20} decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(icon)} /></span>;
  }
  return <span className="src-ico letter" aria-hidden="true">{[...name.trim()][0]?.toLocaleUpperCase() ?? "?"}</span>;
}

const TONE: Partial<Record<RowLabel, Tone>> = {
  works: "ok", "signed-out": "wait", "other-account": "wait", challenge: "wait", "test-failed": "bad",
};

export function SourceList({ w, lang, only, onSignIn, onTest }: {
  w: SourcesWords; lang: Lang;
  only?: (a: Account) => boolean;
  onSignIn: (a: Account) => void; onTest: (o: Operation, a: Account) => void;
}) {
  const live = useLive();
  const { packages, accounts } = live;
  const mcp = useMcpRecords();
  const catalogue = useRead((c) => (only ? Promise.resolve(undefined) : c.engine<Catalogue>("GET", `/catalogue?language=${encodeURIComponent(lang)}`)), [lang, !only], ["catalogue"]);
  const about = (id: string) => catalogue.data?.sources.find((s) => s.id === id)?.about;
  const rows = (p: Package) => {
    const mine = accounts.filter((a) => a.source === p.id && (!only || only(a)));
    if (!mine.length) {
      if (only) return [];
      return [
        <li className="src-row" key={`site:${p.id}`}>
          <a className="src-main src-open" href={sourceLink(p.id)} title={p.name}>
            <SiteIcon source={p.id} name={p.name} />
            <span className="src-text"><span className="src-who">{p.name}</span>{p.imported && <>{" "}<NotReviewed w={w} /></>}
              <span className="src-sub">{about(p.id) ?? (p.kind === "open" ? w.noAccountNeeded : w.noAccountYet)}</span></span>
          </a>
          <span className="src-chevron" aria-hidden="true"><Mark svg={UI_ICON.next} size={16} /></span>
        </li>,
      ];
    }
    return mine.map((a) => (
      <AccountRow key={a.id} w={w} lang={lang} pkg={p} account={a} state={rowOf(a, p, { ...live, mcp })} acts={only !== undefined}
        onSignIn={() => onSignIn(a)} onTest={(o) => onTest(o, a)} />
    ));
  };
  const groups = [
    { id: "sign-in", title: w.groupSignIn, sub: w.groupSignInSub, items: packages.filter((p) => p.kind !== "open").flatMap(rows) },
    { id: "open", title: w.groupOpen, sub: w.groupOpenSub, items: packages.filter((p) => p.kind === "open").flatMap(rows) },
  ].filter((g) => g.items.length);
  return <>{groups.map((g) => <Group key={g.id} title={g.title} sub={g.sub}>{g.items}</Group>)}</>;
}

function Group({ title, sub, children }: { title: string; sub: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="src-group" aria-labelledby={id}>
      <h2 className="src-group-head"><span id={id}>{title}</span> <small>{sub}</small></h2>
      <ul className="yc-sheet src-list" aria-labelledby={id}>{children}</ul>
    </section>
  );
}

function AccountRow({ w, lang, pkg, account, state, acts, onSignIn, onTest }: {
  w: SourcesWords; lang: Lang; pkg: Package; account: Account; state: RowState; acts: boolean; onSignIn: () => void; onTest: (o: Operation) => void;
}) {
  const id = useId();
  const act = acts ? state.act : undefined;
  const sub = account.name !== pkg.name ? account.name : state.readAt ? w.readAgo(ago(state.readAt, Date.now(), lang)) : undefined;
  const button = { className: "yc-button yc-button--small src-act", "aria-describedby": `${id}-name` };
  return (
    <li className="src-row">
      <a className="src-main src-open" href={accountLink(account.id)} title={account.name}>
        <SiteIcon source={pkg.id} name={pkg.name} />
        <span className="src-text" id={`${id}-name`}>
          <span className="src-who">{pkg.name}</span>
          {pkg.imported && <>{" "}<NotReviewed w={w} /></>}
          {sub && <>{" "}<span className="src-sub">{sub}</span></>}
        </span>
      </a>
      <span className="src-state"><Chip tone={TONE[state.label]} plain={!TONE[state.label]}>{w.row[state.label]}</Chip></span>
      {act && (
        <button type="button" {...button} onClick={act.kind === "test" ? () => onTest(act.op) : onSignIn}>
          {act.kind === "test" ? w.testAgain : act.kind === "sign-in" ? w.signInNext : w.signInAgain}
        </button>)}
      <span className="src-chevron" aria-hidden="true"><Mark svg={UI_ICON.next} size={16} /></span>
    </li>
  );
}

export function PasswordControl({ w, pkg, account, saved, onChanged }: { w: SourcesWords; pkg: Package; account: Account; saved: boolean; onChanged: () => void }) {
  const announce = useAnnounce();
  const button = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState<"save" | "replace" | "remove">();
  const [said, setSaid] = useState<string>();
  useEffect(() => {
    if (!said) return;
    const gone = setTimeout(() => setSaid(undefined), SAID_MS);
    return () => clearTimeout(gone);
  }, [said]);
  const done = (text: string) => {
    setOpen(undefined);
    setSaid(text);
    announce(text);
    onChanged();
  };
  const shell = button.current?.closest<HTMLElement>(".yc-shell") ?? document.body;
  return (
    <div className="src-pw">
      {said && <span className="src-said">{said}</span>}
      <button ref={button} type="button" className={`src-pwc${saved ? "" : " none"}`} aria-haspopup={saved ? "menu" : undefined}
        aria-expanded={saved ? menu : undefined} onClick={() => (saved ? setMenu(!menu) : setOpen("save"))}>
        {saved && <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><circle cx="5.5" cy="10.5" r="3" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M7.7 8.3 13 3m-2 2 1.6 1.6M9.6 6.4l1.4 1.4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>}
        {saved ? w.passwordSaved : w.savePassword}
        {saved && <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>}
      </button>
      {menu && button.current && createPortal(
        <PopMenu label={w.savedMenu(account.name)} from={button.current} onClose={(refocus) => {
          if (refocus) button.current?.focus({ preventScroll: true });
          setMenu(false);
        }} items={[
          { label: w.replace, icon: UI_ICON.change, run: () => setOpen("replace") },
          { label: w.remove, icon: UI_ICON.remove, danger: true, run: () => setOpen("remove") },
        ]} />, shell)}
      {(open === "save" || open === "replace") && (
        <PasswordDialog w={w} how={open} site={pkg.name} account={account} onClose={() => setOpen(undefined)}
          onDone={() => done(open === "save" ? w.saidSaved : w.saidReplaced)} />
      )}
      {open === "remove" && <RemoveDialog w={w} site={pkg.name} account={account} onClose={() => setOpen(undefined)} onDone={() => done(w.saidRemoved)} />}
    </div>
  );
}

export function Missing({ back, label, said }: { back: string; label: string; said: string }) {
  return (
    <div className="src-page">
      <a className="back" href={back}><Mark svg={UI_ICON.back} />{label}</a>
      <p className="quiet" role="status">{said}</p>
    </div>
  );
}
