import { type ReactNode, useEffect, useState } from "react";
import type { Coded } from "@yourcanvas/protocol/codes";
import { FrontDoorError } from "../../lib/errors.ts";
import type { ConnectView } from "../../lib/types.ts";
import { codeWords } from "../code-words.ts";
import { Chip, Rows, RowSwitch, SRow } from "../components/Setting.tsx";
import type { Lang } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { useLive, useRead } from "../live.tsx";
import { UI_ICON } from "../shell/icons.ts";
import { message } from "../words.ts";
import { connectShown, type ConnectShown } from "./state.ts";
import { useWay } from "./way.ts";
import { type ConnectWords, connectWords, fullDay } from "./words.ts";

const SETUP_LOOK_MS = 2_000;

const SIGNED_OUT = ["account not signed in", "account gone"];

export interface ConnectRead {
  view?: ConnectView;
  readProblem?: string;
  refusedOn?: Coded;
  shown?: ConnectShown;
  reload(): void;
  took(view: ConnectView): void;
  refuse(coded: Coded | undefined): void;
}

export function useConnect(signedIn: boolean | undefined): ConnectRead {
  const read = useRead((c) => c.connect(), [], ["home"]);
  const [mine, setMine] = useState<ConnectView>();
  const [refusedOn, setRefusedOn] = useState<Coded>();
  useEffect(() => setMine(undefined), [read.data]);
  const view = mine ?? read.data;
  useEffect(() => {
    if (view && view.state !== "off") setRefusedOn(undefined);
  }, [view?.state]);
  useEffect(() => {
    if (signedIn) setRefusedOn((r) => (r && SIGNED_OUT.includes(r.code) ? undefined : r));
  }, [signedIn]);
  const shown = view && connectShown(view, {
    signedIn: refusedOn && SIGNED_OUT.includes(refusedOn.code) ? false : signedIn,
    notForAccount: refusedOn?.code === "connect off",
  });
  return { view, readProblem: read.error, refusedOn, shown, reload: read.reload, took: setMine, refuse: setRefusedOn };
}

function Note({ lines: given }: { lines: readonly string[] }) {
  const split = given.length === 1 ? /^(.+?[.!?])\s+(.+)$/.exec(given[0]!) : null;
  const lines = split ? [split[1]!, split[2]!] : given;
  return (
    <div className="cn-note" role="status">
      <Mark svg={UI_ICON.info} />
      <p><b>{lines[0]}</b>{lines[1] && <span>{lines[1]}</span>}</p>
    </div>
  );
}

const button = (label: string, onClick: () => void, { primary = false, busy = false } = {}) => (
  <button type="button" className={`yc-button yc-button--small${primary ? " yc-button--primary" : ""}`} onClick={onClick} disabled={busy} data-main>{label}</button>
);

export function ConnectSection({ lang, read }: { lang: Lang; read: ConnectRead }) {
  const w = connectWords(lang);
  const { client, refresh } = useLive();
  const way = useWay();
  const { view, shown } = read;
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState<"on" | "off">();
  const [problem, setProblem] = useState<string>();

  const settingUp = view?.state === "setting up";
  useEffect(() => {
    if (!settingUp) return;
    const look = setInterval(read.reload, SETUP_LOOK_MS);
    return () => clearInterval(look);
  }, [settingUp, read.reload]);

  async function act(what: "on" | "off") {
    if (busy) return;
    setBusy(what);
    setProblem(undefined);
    if (what === "on") read.refuse(undefined);
    try {
      read.took(await (what === "on" ? client.connectOn() : client.connectOff()));
      setAsking(false);
      refresh();
    } catch (error) {
      if (what === "on" && error instanceof FrontDoorError && error.coded) read.refuse(error.coded);
      else setProblem(message(error, lang));
      read.reload();
    } finally {
      setBusy(undefined);
    }
  }

  const day = (iso: string | null) => (iso ? fullDay(iso, lang) : "");
  const sealed = <p className="s-note">{w.sealed}</p>;
  const refusal = view && shown && read.refusedOn && shown.shown === "off" ? codeWords(read.refusedOn, lang) : undefined;
  const row = (end: ReactNode, { dim = false, sub = w.what as ReactNode } = {}) => (
    <Rows label={w.title}><SRow name={w.title} nameId="cn-state" subId="cn-state-sub" sub={sub} dim={dim} end={end} /></Rows>
  );

  let body;
  if (!view || !shown) {
    body = row(undefined, { sub: read.readProblem ? <span className="wrong">{read.readProblem}</span> : w.looking });
  } else if (asking && view.state !== "off") {
    body = <Ask w={w} away={way === "connect"} busy={busy === "off"} onKeep={() => setAsking(false)} onOff={() => void act("off")} />;
  } else if (shown.shown === "none") {
    body = row(<span className="s-value">{w.none}</span>, { dim: true });
  } else if (shown.shown === "signIn") {
    body = row(<span className="s-value">{w.needsAccount}</span>, { dim: true });
  } else if (shown.shown === "off") {
    body = <>
      {refusal && <Note lines={[refusal]} />}
      {row(<RowSwitch labelledBy="cn-state" describedBy="cn-state-sub" checked={busy === "on"} disabled={busy !== undefined} onChange={() => void act("on")} />)}
      {sealed}
    </>;
  } else if (shown.shown === "setup") {
    body = <>
      {shown.reason && <Note lines={[codeWords(shown.reason, lang)]} />}
      <Rows label={w.title}>
        <div className="s-row">
          <span className="s-ico" aria-hidden="true"><span className="cn-spin" /></span>
          <div className="s-txt"><span className="s-name">{w.title}</span><span className="s-sub">{w.setup}</span></div>
          <div className="s-end">{button(busy === "off" ? w.turningOff : w.cancel, () => void act("off"), { busy: busy !== undefined })}</div>
        </div>
      </Rows>
      {sealed}
    </>;
  } else {
    body = <On w={w} lang={lang} view={view} shown={shown} day={day} busy={busy !== undefined} onOff={() => setAsking(true)} />;
  }
  return (
    <section className="cn-part" aria-labelledby="cn-title">
      <h2 className="s-head" id="cn-title">{w.title}</h2>
      {body}
      {problem && <p className="wrong yc-pg-quiet cn-said" role="alert">{problem}</p>}
    </section>
  );
}

function On({ w, lang, view, shown, day, busy, onOff }: {
  w: ConnectWords; lang: Lang; view: ConnectView; shown: ConnectShown; day: (iso: string | null) => string; busy: boolean; onOff: () => void;
}) {
  const ends = day(view.certificateEnds);
  const note = shown.shown === "renew" ? w.notes.renew(ends)
    : shown.shown === "ended" ? w.notes.ended(ends)
    : shown.shown === "relay" ? w.notes.relay
    : shown.shown === "paused" ? w.notes.paused
    : shown.reason ? [codeWords(shown.reason, lang)] : undefined;
  const fine = shown.shown === "on" || shown.shown === "renew";
  const chip = { on: w.value.on, trying: w.value.trying, paused: w.value.paused, stopped: w.value.stopped, off: w.value.off, setup: w.value.setup }[shown.value ?? "on"];
  const under = shown.shown === "on" ? w.renewsBefore(ends) : shown.shown === "renew" ? w.goodUntil(ends) : shown.shown === "ended" ? w.endedOn(ends) : undefined;
  return <>
    {note && <Note lines={note} />}
    <Rows label={w.title} className="cn-on">
      <SRow name={w.title} nameId="cn-state" subId="cn-state-sub" sub={fine ? w.what : w.notAway}
        chip={<Chip tone={fine ? "ok" : "wait"}>{chip}</Chip>}
        end={<RowSwitch labelledBy="cn-state" describedBy="cn-state-sub" checked disabled={busy} onChange={onOff} />} />
      {view.address && <SRow name={w.address} sub={under} end={<code className="s-value cn-address">{new URL(view.address).hostname}</code>} />}
    </Rows>
    <p className="s-note">{w.sealed}</p>
  </>;
}

function Ask({ w, away, busy, onKeep, onOff }: { w: ConnectWords; away: boolean; busy: boolean; onKeep: () => void; onOff: () => void }) {
  return (
    <section className="cn-ask" aria-labelledby="cn-ask-title">
      <h2 id="cn-ask-title">{w.ask.title}</h2>
      <p>{w.ask.text}</p>
      {away && <p>{w.ask.away}</p>}
      <p className="cn-keep"><Mark svg={UI_ICON.info} />{w.ask.newAddress}</p>
      <div className="yc-actions">
        <button type="button" className="yc-button" onClick={onKeep} disabled={busy} data-main autoFocus>{w.ask.keep}</button>
        <button type="button" className="yc-button yc-button--primary" onClick={onOff} disabled={busy}>{busy ? w.turningOff : w.ask.off}</button>
      </div>
    </section>
  );
}
