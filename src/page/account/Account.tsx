import { type ReactNode, useEffect, useRef, useState } from "react";
import { FrontDoorError } from "../../lib/errors.ts";
import type { YourcanvasAccount } from "../../lib/types.ts";
import { useAnnounce } from "../components/Announcer.tsx";
import { Page } from "../components/Page.tsx";
import { type ConnectRead, ConnectSection } from "../connect/Connect.tsx";
import { Chip, OpenRow, Rows, StatusCard } from "../components/Setting.tsx";
import type { Lang } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { useLive } from "../live.tsx";
import { UI_ICON } from "../shell/icons.ts";
import { type AccountWords, calmLine, codeLeft, safeLink } from "./words.ts";
import { codeWords } from "../code-words.ts";

type Said = { text: string; en: boolean };

interface AccountRead {
  account?: YourcanvasAccount;
  readProblem?: unknown;
  refused?: unknown;
  busy?: "start" | "sign out";
  start(): void;
  signOut(): void;
}

export function useAccount(open: boolean): AccountRead {
  const { client } = useLive();
  const [account, setAccount] = useState<YourcanvasAccount>();
  const [readProblem, setReadProblem] = useState<unknown>();
  const [refused, setRefused] = useState<unknown>();
  const [busy, setBusy] = useState<AccountRead["busy"]>();
  const [round, setRound] = useState(0);
  const latest = useRef(0);

  useEffect(() => {
    const mine = ++latest.current;
    client.account().then(
      (a) => mine === latest.current && (setAccount(a), setReadProblem(undefined)),
      (error) => mine === latest.current && setReadProblem(error),
    );
  }, [client, round]);

  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    if (open && !busy) setRound((n) => n + 1);
  }, [open]);

  const waiting = account?.state === "waiting for you";
  useEffect(() => {
    if (!open || !waiting || busy) return;
    const next = setTimeout(() => setRound((n) => n + 1), 1_000);
    return () => clearTimeout(next);
  }, [open, waiting, busy, account, readProblem]);

  async function act(what: "start" | "sign out") {
    if (busy) return;
    const mine = ++latest.current;
    setBusy(what);
    setRefused(undefined);
    try {
      const a = await (what === "start" ? client.accountStart() : client.accountSignOut());
      if (mine === latest.current) (setAccount(a), setReadProblem(undefined));
    } catch (error) {
      setRefused(error);
      if (error instanceof FrontDoorError && error.status === 409) setRound((n) => n + 1);
    } finally {
      setBusy(undefined);
    }
  }
  return { account, readProblem, refused, busy, start: () => void act("start"), signOut: () => void act("sign out") };
}

export function saidOf(w: AccountWords, error: unknown, lang: Lang): Said {
  if (error instanceof FrontDoorError) {
    if (error.status === 0) return { text: w.unreachable, en: false };
    if (error.status === 423) return { text: w.locked, en: false };
    if (error.status === 409) return { text: w.changed, en: false };
    return error.coded ? { text: codeWords(error.coded, lang), en: false } : { text: error.message, en: true };
  }
  return { text: error instanceof Error ? error.message : String(error), en: true };
}

const Text = ({ said }: { said: Said }) => (said.en ? <span lang="en">{said.text}</span> : <>{said.text}</>);

export function AccountPart({ w, lang, read, connect }: { w: AccountWords; lang: Lang; read: AccountRead; connect: ConnectRead }) {
  const { account, readProblem, refused, busy } = read;
  const announce = useAnnounce();
  const part = useRef<HTMLDivElement>(null);
  const focusInside = useRef(false);

  const state = account?.state;
  const seen = useRef(state);
  useEffect(() => {
    if (seen.current === state) return;
    const before = seen.current;
    seen.current = state;
    if (!account || before === undefined) return;
    announce(state === "waiting for you" ? w.told.waiting : state === "signed in" ? w.told.in(account.name) : calmLine(w, account, lang)?.title ?? w.told.out);
    const lost = document.activeElement === document.body || document.activeElement === null;
    if (lost && focusInside.current) part.current?.querySelector<HTMLElement>("[data-main]")?.focus();
  }, [state]);

  const line = account && calmLine(w, account, lang);
  const site = account && safeLink(account.site);
  const problem = refused !== undefined ? saidOf(w, refused, lang) : account && readProblem !== undefined ? saidOf(w, readProblem, lang) : undefined;
  const said = problem && <p className="wrong yc-pg-quiet acct-said" role="alert"><Text said={problem} /></p>;
  return (
    <div ref={part} onFocus={() => (focusInside.current = true)} onBlur={(e) => e.relatedTarget && (focusInside.current = part.current?.contains(e.relatedTarget as Node) ?? false)}>
      <Page title={w.title} className="acct-part">
        {line && (
          <div className="acct-line">
            <Mark svg={UI_ICON.warn} />
            <p><b lang={line.en ? "en" : undefined}>{line.title}</b>{line.sub && <span>{line.sub}</span>}</p>
          </div>
        )}
        {!account && (
          <StatusCard title={w.title} sub={readProblem === undefined ? w.looking : <span className="wrong"><Text said={saidOf(w, readProblem, lang)} /></span>} />
        )}
        {account && account.state !== "waiting for you" && account.state !== "signed in" && <>
          <StatusCard title={w.out} sub={w.optional}
            end={<button type="button" className="yc-button yc-button--primary" data-main onClick={read.start} disabled={busy !== undefined}>{busy === "start" ? w.oneMoment : w.signIn}</button>} />
          <p className="s-note">{w.promise}</p>
          {said}
        </>}
        {account?.state === "waiting for you" && <Waiting w={w} lang={lang} account={account} read={read} said={said} />}
        {account?.state === "signed in" && <>
          <StatusCard className="acct-who" tile={<span className="acct-mark" aria-hidden="true">{account.name ? [...account.name.trim()][0]?.toUpperCase() : "·"}</span>}
            title={account.name ?? w.signedIn} chip={account.name !== null && <Chip tone="ok">{w.signedIn}</Chip>}
            sub={account.name === null && account.email === null ? w.noName : account.email}
            end={<button type="button" className="yc-button" data-main onClick={read.signOut} disabled={busy !== undefined}>{busy === "sign out" ? w.oneMoment : w.signOut}</button>} />
          {site && (
            <Rows className="acct-manage">
              <OpenRow href={`${site.origin}/account`} newTab={w.newTab} name={w.manage} sub={w.manageText} end={<span className="s-value">{site.host}</span>} />
            </Rows>
          )}
          {said}
        </>}
        <ConnectSection lang={lang} read={connect} />
      </Page>
    </div>
  );
}

export function Waiting({ w, lang, account, read, said }: { w: AccountWords; lang: Lang; account: YourcanvasAccount; read: AccountRead; said: ReactNode }) {
  const link = safeLink(account.link);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(tick);
  }, []);
  const left = codeLeft(w, lang, account.endsAt, now);
  return <>
    <div className="s-rows acct-wait">
      <ol className="acct-steps">
        <li><span>{w.steps[0]}</span><small>{link ? w.where(link.host) : w.noLink}</small></li>
        <li>
          <span>{w.steps[1]}</span>
          <span className="acct-code">{account.code?.length === 8 ? `${account.code.slice(0, 4)}-${account.code.slice(4)}` : account.code}</span>
        </li>
        <li><span>{w.steps[2]}</span></li>
      </ol>
      <div className="acct-acts">
        {link && (
          <a className="yc-button yc-button--primary" href={link.href} target="_blank" rel="noopener noreferrer" data-main>
            {w.open}<Mark svg={UI_ICON.external} /><span className="yc-sr-only"> ({w.newTab})</span>
          </a>
        )}
        <button type="button" className="yc-button" onClick={read.signOut} disabled={read.busy !== undefined} data-main={link ? undefined : true}>
          {read.busy === "sign out" ? w.oneMoment : w.cancel}
        </button>
        {left && <span className="acct-left">{left}</span>}
      </div>
    </div>
    {said}
  </>;
}
