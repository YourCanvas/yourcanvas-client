import { type CSSProperties, type KeyboardEvent, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { SRow } from "../components/Setting.tsx";
import type { Lang } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { percent, type UpdateStep, type View } from "./update-steps.ts";
import { failureWords, megabytes, type UpdateWords, WORDS } from "./update-words.ts";
import type { Update } from "./use-update.ts";

const FOLD_MS = 6_000;

const icon = (d: string, width = 2) => `<svg viewBox="0 0 20 20" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
export const UPDATE_ICON = {
  down: icon('<path d="M10 3.5v9M6 9l4 4 4-4M4 16.2h12"/>'),
  ok: icon('<path d="M4.5 10.5l3.5 3.5 7.5-8"/>', 2.2),
  warn: icon('<path d="M10 5.5v5.5M10 14.3h.01"/>', 2.4),
  fold: icon('<path d="M5 8l5 5 5-5"/>'),
};

function Ring({ p }: { p: number | undefined }) {
  const known = p !== undefined;
  return (
    <svg className={`upd-ring${known ? "" : " turning"}`} viewBox="0 0 20 20" aria-hidden="true" fill="none" strokeWidth="2.6">
      <circle cx="10" cy="10" r="7" stroke="currentColor" opacity=".3" />
      <circle cx="10" cy="10" r="7" stroke="currentColor" strokeLinecap="round" pathLength={100} strokeDasharray={`${known ? Math.max(p, 2) : 28} 100`} transform="rotate(-90 10 10)" />
    </svg>
  );
}

function buttonWords(w: UpdateWords, v: View): string {
  switch (v.kind) {
    case "offer": return w.offer;
    case "down": {
      const p = percent(v.run);
      return p === undefined ? w.down : `${w.down} · ${p}%`;
    }
    case "ready": return w.finish;
    case "failed": return w.stopped;
    case "done": return w.done.replace("{version}", v.version);
    case "checking": return w.checking;
    default: return "";
  }
}

export const stepName = (w: UpdateWords, s: UpdateStep) => w[s.id];

const offerWords = (w: UpdateWords, v: Extract<View, { kind: "offer" }>): { title: string; lead: string; button: boolean } => ({
  title: v.behind ? w.behind : v.urgent ? w.urgent : w.ready, lead: v.behind ? w.behindLead : v.urgent ? w.urgentLead : w.readyLead, button: true,
});

export function UpdateButton({ lang, update, hidden }: { lang: Lang; update: Update; hidden: boolean }) {
  const w = WORDS[lang];
  const v = update.view;
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [byApp, setByApp] = useState(false);
  const asks = v?.kind === "offer" || v?.kind === "ready" || v?.kind === "failed";
  const quiet = asks && v.quiet;
  const which = v === undefined ? "" : v.kind === "down" ? "down" : "version" in v ? `${v.kind} ${v.version}` : v.kind;
  useEffect(() => (setOpen(asks && !quiet), setByApp(asks && !quiet)), [which, quiet]);
  useEffect(() => {
    if (!open || !byApp || hidden) return;
    const fold = setTimeout(() => setOpen(false), FOLD_MS);
    return () => clearTimeout(fold);
  }, [open, byApp, hidden]);
  const [lineHeight, setLineHeight] = useState<number>();
  useLayoutEffect(() => {
    if (!open) return;
    const h = document.querySelector<HTMLElement>(".yc-shell > .home-line")?.offsetHeight;
    if (h !== lineHeight) setLineHeight(h);
  });
  useEffect(() => {
    if (!open) return;
    const on = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
      setOpen(false);
    };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  }, [open]);
  if (!v || hidden || v.kind === "cover" || v.kind === "cover failed" || v.kind === "back") return null;
  const tone = v.kind === "failed" ? "bad" : (v.kind === "offer" || v.kind === "ready") && !v.quiet ? "hot" : v.kind === "offer" || v.kind === "ready" ? "quiet" : "plain";
  const words = buttonWords(w, v);
  const mark = v.kind === "down" ? <Ring p={percent(v.run)} /> : v.kind === "checking" ? <Ring p={undefined} />
    : <Mark svg={v.kind === "offer" ? UPDATE_ICON.down : v.kind === "failed" ? UPDATE_ICON.warn : UPDATE_ICON.ok} />;
  const fold = () => (setOpen(false), button.current?.focus({ preventScroll: true }));
  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape" && open) (e.stopPropagation(), fold());
  };
  return (
    <div className="upd-e yc-base" data-tone={tone} onKeyDown={onKey}>
      {open && v.kind !== "done" && <UpdateCard lang={lang} update={update} id={`${id}-card`} onFold={fold} onAnswer={() => setOpen(false)} onTouch={() => setByApp(false)}
        style={lineHeight ? { "--line-h": `${lineHeight}px` } as CSSProperties : undefined} />}
      {v.kind === "checking" && <p className="yc-sr-only" role="status">{words}</p>}
      {v.kind === "done"
        ? <p className="upd-b" role="status">{mark}<span className="upd-w">{words}</span></p>
        : (
          <button type="button" ref={button} className="upd-b" aria-expanded={open} aria-controls={open ? `${id}-card` : undefined}
            onClick={() => (setOpen(!open), setByApp(false))}>
            {mark}<span className="upd-w">{words}</span>
          </button>
        )}
    </div>
  );
}

function UpdateCard({ lang, update, id, onFold, onAnswer, onTouch, style }: { lang: Lang; update: Update; id: string; onFold: () => void; onAnswer: () => void; onTouch: () => void; style?: CSSProperties }) {
  const w = WORDS[lang];
  const v = update.view!;
  const title = `${id}-t`;
  const later = "urgent" in v && v.urgent ? null : <button type="button" className="upd-t" onClick={() => (update.later(), onAnswer())}>{w.later}</button>;
  const head = (mark: string | undefined, tone: string, name: string, lead?: string) => (
    <div className="upd-hd">
      {mark && <span className="upd-ic" data-tone={tone}><Mark svg={mark} /></span>}
      <div><h2 id={title}>{name}</h2>{lead && <p>{lead}</p>}</div>
    </div>
  );
  let body;
  if (v.kind === "offer" && v.byHand) {
    body = <>
      {head(UPDATE_ICON.down, "sun", w.byHand.replace("{version}", v.version), w.byHandLead)}
      <div className="upd-bt"><a className="upd-p" href={update.download} target="_blank" rel="noreferrer" onClick={onAnswer}>{w.download}</a>{later}</div>
    </>;
  } else if (v.kind === "offer") {
    const o = offerWords(w, v);
    body = <>
      {head(UPDATE_ICON.down, "sun", o.title, o.lead)}
      <p className="upd-fine">{w.readyFine}</p>
      <div className="upd-bt">
        {o.button && <button type="button" className="upd-p" onClick={() => (update.start(), onAnswer())}>{w.update}</button>}
        {later}
      </div>
    </>;
  } else if (v.kind === "ready") {
    body = <>
      {head(UPDATE_ICON.ok, "sun", w.toFinish, w.toFinishLead)}
      <div className="upd-bt"><button type="button" className="upd-p" onClick={update.finish}>{w.finishNow}</button>{later}</div>
    </>;
  } else if (v.kind === "failed") {
    const f = failureWords(w, v.stands, v.takeover);
    const byHand = update.download && !v.takeover && (v.stands.code === "place" || v.stands.code === "other");
    body = <>
      {head(UPDATE_ICON.warn, "bad", f.title, f.why)}
      {update.lastPercent !== undefined && <div className="upd-bar faded" aria-hidden="true"><span style={{ width: `${update.lastPercent}%` }} /></div>}
      <div className="upd-bt">
        {byHand ? <a className="upd-p" href={update.download} target="_blank" rel="noreferrer">{w.download}</a> : <button type="button" className="upd-p" onClick={() => (update.start(), onAnswer())}>{w.again}</button>}
        {later}
      </div>
    </>;
  } else if (v.kind === "checking") {
    body = (
      <div className="upd-hd">
        <div><h2 id={title}>{w.checking}</h2><p>{w.checkingLead.replace("{version}", v.version)}</p></div>
        <button type="button" className="upd-fold" aria-label={w.fold} title={w.fold} onClick={onFold}><Mark svg={UPDATE_ICON.fold} /></button>
      </div>
    );
  } else if (v.kind === "down") {
    const run = v.run;
    const p = percent(run);
    body = <>
      <div className="upd-hd">
        <div><h2 id={title}>{run.what === "home" ? w.homeUpdating : w.updating}</h2><p>{w.updatingLead}</p></div>
        <button type="button" className="upd-fold" aria-label={w.fold} title={w.fold} onClick={onFold}><Mark svg={UPDATE_ICON.fold} /></button>
      </div>
      {run.total > 0 && (
        <p className="upd-num">
          {w.of.split("{have}")[0]}<b>{megabytes(run.have, lang)}</b>{w.of.split("{have}")[1]!.replace("{total}", megabytes(run.total, lang))}
        </p>
      )}
      <div className={`upd-bar${p === undefined ? " unknown" : ""}`} role="progressbar" aria-labelledby={title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p}><span style={p === undefined ? undefined : { width: `${p}%` }} /></div>
      <ol className="upd-steps">
        {run.steps.filter((s) => !s.blocks).map((s) => (
          <li key={s.id} className={s.at} aria-current={s.at === "now" ? "step" : undefined}>
            <span className="dot" aria-hidden="true" /><span className="nm">{stepName(w, s)}</span>
            {s.bytes ? <span className="z">{w.mb.replace("{n}", megabytes(s.bytes, lang))}</span> : null}
          </li>
        ))}
      </ol>
      <p className="upd-ft">{run.what === "home" ? w.thenHome : w.then}</p>
    </>;
  }
  return <section className="upd-card" id={id} role="region" aria-labelledby={title} style={style} onPointerEnter={onTouch} onFocus={onTouch}>{body}</section>;
}

export const updateInSettings = (update: Update): boolean => {
  const v = update.view;
  return v !== undefined && v !== null && v.kind !== "cover" && v.kind !== "cover failed" && v.kind !== "done" && v.kind !== "checking" && v.kind !== "back";
};

export function UpdateRow({ lang, update }: { lang: Lang; update: Update }) {
  const w = WORDS[lang];
  const v = update.view;
  if (!v || v.kind === "cover" || v.kind === "cover failed" || v.kind === "done" || v.kind === "checking" || v.kind === "back") return null;
  const action = (label: string, run: () => void) => <button type="button" className="yc-button yc-button--small yc-button--primary" onClick={run}>{label}</button>;
  let row: { name: string; sub?: string; end?: ReactNode; wrong?: boolean };
  if (v.kind === "down") row = { name: buttonWords(w, v), sub: v.run.what === "home" ? w.thenHome : w.then };
  else if (v.kind === "ready") row = { name: w.rowReady.replace("{version}", v.version), sub: w.rowFinish, end: action(w.finish, update.finish) };
  else if (v.kind === "failed") {
    const f = failureWords(w, v.stands, v.takeover);
    row = { name: f.title, sub: f.why, wrong: true, end: action(w.again, update.start) };
  } else if (v.byHand) {
    const download = <a className="yc-button yc-button--small yc-button--primary" href={update.download} target="_blank" rel="noreferrer">{w.download}</a>;
    row = { name: w.byHand.replace("{version}", v.version), sub: w.byHandLead, end: download };
  } else {
    const o = offerWords(w, v);
    row = { name: w.rowReady.replace("{version}", v.version), sub: o.lead, end: o.button ? action(w.update, update.start) : undefined };
  }
  return (
    <section className="s-box upd-row" aria-label={w.update}>
      <div className="s-rows"><SRow name={row.name} sub={row.sub} wrong={row.wrong} end={row.end} /></div>
    </section>
  );
}

const day = (at: string, lang: Lang) => new Intl.DateTimeFormat(lang, { day: "numeric", month: "long" }).format(new Date(at));

export function GoBackRow({ lang, update, previous }: { lang: Lang; update: Update; previous: { version: string; madeAt: string; until: string } | undefined }) {
  const w = WORDS[lang];
  const [asking, setAsking] = useState(false);
  useEffect(() => setAsking(false), [previous?.version]);
  if (!previous || update.view?.kind === "back") return null;
  const button = (label: string, run: () => void, primary = false) => (
    <button type="button" className={`yc-button yc-button--small${primary ? " yc-button--primary" : ""}`} onClick={run}>{label}</button>
  );
  const name = w.backName.replace("{version}", previous.version);
  const sub = asking
    ? w.backAsk.replace("{version}", previous.version).replace("{date}", day(previous.madeAt, lang))
    : w.backSub.replace("{date}", day(previous.until, lang));
  const end = asking
    ? <>{button(w.cancel, () => setAsking(false))}{button(w.backButton, () => (setAsking(false), update.goBack()), true)}</>
    : button(w.backButton, () => setAsking(true));
  return (
    <section className="s-box go-back" aria-label={name}>
      <div className="s-rows"><SRow name={name} sub={sub} end={end} /></div>
    </section>
  );
}

const canLook = (update: Update) => update.view === undefined || update.view.kind === "done";

export function LookButton({ lang, update }: { lang: Lang; update: Update }) {
  if (!canLook(update)) return null;
  const w = WORDS[lang];
  const busy = update.looked === "looking";
  return <button type="button" className="yc-button yc-button--small upd-look" aria-disabled={busy || undefined} onClick={update.look}>{busy ? w.looking : w.look}</button>;
}

export function LookLine({ lang, update }: { lang: Lang; update: Update }) {
  const w = WORDS[lang];
  const said = canLook(update) && update.looked === "latest" ? w.latest : canLook(update) && update.looked === "failed" ? w.lookFailed : undefined;
  return <span className="upd-looked" role="status">{said}</span>;
}
