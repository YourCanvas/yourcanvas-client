import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { FEEDBACK, MARK_PATTERN, scrub } from "@yourcanvas/protocol/diagnosis";
import { onPhoneApp } from "../../lib/connect.ts";
import { answer, FrontDoorError } from "../../lib/errors.ts";
import { PAGE_VERSION, pageLines } from "../../lib/page-log.ts";
import { localDate, saveFile } from "../canvas/canvas-file.ts";
import { Dialog } from "../components/Dialog.tsx";
import type { Lang } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import type { Client } from "../../lib/client.ts";
import { withinSender } from "../../lib/sender.ts";
import type { Live } from "../live.tsx";
import { FEEDBACK_WORDS, type HomeSays } from "./feedback-words.ts";
import { UI_ICON } from "./icons.ts";
import { message } from "../words.ts";
import { SHELL_WORDS } from "./words.ts";

interface Part {
  heading: string;
  lines: string[];
}

export interface Diagnosis {
  summary: string[];
  home: HomeSays;
  parts: Part[];
  text: string;
  system: string;
}

const SYSTEMS: Record<string, string> = { darwin: "macOS", win32: "Windows", linux: "Linux" };

const systemOf = (platform: string, arch: string) => `${SYSTEMS[platform] ?? platform} ${arch}`;

export function browserSystem(agent: string): string {
  const ios = /\b(?:iPhone|iPad|iPod)\b.*?\bOS (\d+)[_.](\d+)/.exec(agent);
  if (ios) return `iOS ${ios[1]}.${ios[2]}`;
  const android = /\bAndroid (\d+(?:\.\d+)?)/.exec(agent);
  if (android) return `Android ${android[1]}`;
  if (/Mac OS X|Macintosh/.test(agent)) return "macOS";
  if (/Windows/.test(agent)) return "Windows";
  if (/Linux|CrOS/.test(agent)) return "Linux";
  return "an unknown system";
}

export interface DiagnosisFrom {
  client: Client;
  where: "browser" | "program";
  names: string[];
  locked: boolean;
}

export const diagnosisFrom = (live: Live): DiagnosisFrom => ({ client: live.client, where: live.where, names: [live.device.name], locked: live.home?.lock === "locked" });

const HOME_LOG_MS = 8000;

export async function readDiagnosis(from: DiagnosisFrom, lang: Lang): Promise<Diagnosis> {
  const w = FEEDBACK_WORDS[lang].diagnosis;
  const names = { names: from.names };
  const own = from.where === "program"
    ? await from.client.sender.send("GET", "/program/log").then((r) => answer<{ lines: string[]; platform: string; arch: string }>(r)).then(
      (l) => ({ lines: l.lines, system: systemOf(l.platform, l.arch) }),
      () => ({ lines: [], system: browserSystem(navigator.userAgent) }))
    : { lines: pageLines(), system: browserSystem(navigator.userAgent) };
  let home: HomeSays = from.locked ? "locked" : "away";
  let homeLines: string[] = [];
  if (home !== "locked") {
    try {
      const got = await answer<{ lines: string[]; version: string }>(await withinSender(from.client.sender, HOME_LOG_MS).send("GET", "/supervisor/log"));
      home = { runs: got.version };
      homeLines = got.lines;
    } catch (error) {
      if (error instanceof FrontDoorError && error.status === 423) home = "locked";
    }
  }
  const parts: Part[] = [{ heading: w.appHeading(PAGE_VERSION, onPhoneApp() || /^(iOS|Android)\b/.test(own.system)), lines: own.lines.map((l) => scrub(l, names)) }];
  if (typeof home === "object") parts.push({ heading: w.homeHeading(home.runs), lines: homeLines.map((l) => scrub(l, names)) });
  const summary = [`Your Canvas ${PAGE_VERSION}`, w.home(home), own.system];
  const text = [summary.join(" · "), ...parts.map((p) => [p.heading, ...p.lines].join("\n"))].join("\n\n");
  return { summary, home, parts, text: `${text}\n`, system: own.system };
}

function Marked({ line }: { line: string }) {
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of line.matchAll(MARK_PATTERN)) {
    out.push(line.slice(at, m.index), <mark key={m.index} className="fb-x">{m[0]}</mark>);
    at = m.index + m[0].length;
  }
  out.push(line.slice(at));
  return <>{out}{"\n"}</>;
}

export function DiagnosisSheet({ lang, from, preview, onClose }: {
  lang: Lang; from: DiagnosisFrom; preview?: boolean; onClose: () => void;
}) {
  const w = FEEDBACK_WORDS[lang].diagnosis;
  const [read, setRead] = useState<Diagnosis>();
  const [copied, setCopied] = useState(false);
  const [notSaved, setNotSaved] = useState<string>();
  useEffect(() => {
    let gone = false;
    void readDiagnosis(from, lang).then((d) => gone || setRead(d));
    return () => void (gone = true);
  }, []);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = () => void navigator.clipboard?.writeText(read!.text).then(() => setCopied(true), () => {});
  const save = () => {
    setNotSaved(undefined);
    saveFile(`your-canvas-diagnosis-${localDate()}.txt`, read!.text, "text/plain").catch((error) => setNotSaved(`${w.notSaved} ${message(error)}`));
  };
  return (
    <Dialog title={preview ? w.previewTitle : w.title} closeLabel={SHELL_WORDS[lang].close} className="wide fb-diag" onClose={onClose} actions={preview
      ? <button type="button" className="yc-button yc-button--primary" data-autofocus onClick={onClose}>{w.done}</button>
      : <>
        <button type="button" className="yc-button" disabled={!read} onClick={copy}>{copied ? w.copied : w.copy}</button>
        <button type="button" className="yc-button yc-button--primary" disabled={!read} onClick={save}>{w.save}</button>
      </>}>
      <p className="fb-lead">{preview ? w.previewLead : w.lead}</p>
      {read && <p className="fb-sum">{read.summary.map((s, i) => <span key={i}>{i > 0 && " · "}<span>{s}</span></span>)}</p>}
      {read && typeof read.home !== "object" && (
        <p className="fb-note"><Mark svg={read.home === "locked" ? UI_ICON.lock : UI_ICON.away} /><span>{w.banner(read.home)}</span></p>
      )}
      <pre className="fb-log" tabIndex={0} role="region" aria-label={w.region} aria-busy={!read}>
        {read?.parts.map((p) => <span key={p.heading}><b>{p.heading}</b>{p.lines.map((l, i) => <Marked key={i} line={l} />)}</span>)}
      </pre>
      <p className="fb-safe"><Mark svg={UI_ICON.shield} /><span>{w.safe}</span></p>
      <p className="fb-said" role="status">{copied ? w.copied : notSaved ?? ""}</p>
    </Dialog>
  );
}

export function FeedbackSheet({ lang, live, onSent, onClose }: {
  lang: Lang; live: Live; onSent: () => void; onClose: () => void;
}) {
  const w = FEEDBACK_WORDS[lang].feedback;
  const id = useId();
  const [text, setText] = useState("");
  const [tick, setTick] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<"home" | "service">();
  const [again, setAgain] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [peeking, setPeeking] = useState(false);
  const gone = useRef(false);
  useEffect(() => {
    void live.client.sender.send("GET", "/supervisor/account").then((r) => answer<{ state: string }>(r)).then((a) => gone.current || setSignedIn(a.state === "signed in"), () => {});
    return () => void (gone.current = true);
  }, []);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    setFailed(undefined);
    try {
      const diagnosis = tick ? await readDiagnosis(diagnosisFrom(live), lang) : undefined;
      const body = { text: text.trim(), app: PAGE_VERSION, platform: (diagnosis?.system ?? browserSystem(navigator.userAgent)).slice(0, 48), ...(diagnosis ? { diagnosis: diagnosis.text.slice(-FEEDBACK.diagnosisChars) } : {}) };
      await answer(await live.client.sender.send("POST", "/supervisor/feedback", JSON.stringify(body)));
      if (!gone.current) onSent();
    } catch (error) {
      if (gone.current) return;
      setBusy(false);
      setAgain(true);
      if (error instanceof FrontDoorError && error.coded?.code === "account gone") return setSignedIn(false);
      const home = !(error instanceof FrontDoorError) || error.status === 0 || error.status === 423;
      setFailed(home ? "home" : "service");
    }
  };
  return (
    <>
      <Dialog title={w.title} closeLabel={SHELL_WORDS[lang].close} className="fb-sheet" onClose={onClose}>
        <form className="cv-form fb-form" onSubmit={(e) => void send(e)} noValidate>
          <p className="fb-lead">{w.lead}</p>
          <div className="grp">
            <label className="lbl" htmlFor={`${id}-text`}>{w.label}</label>
            <textarea className="in fb-text" id={`${id}-text`} rows={5} value={text} maxLength={FEEDBACK.textChars} placeholder={w.placeholder}
              data-autofocus disabled={busy} onChange={(e) => setText(e.target.value)} />
          </div>
          <div className="enc-check">
            <input id={`${id}-tick`} type="checkbox" checked={tick} disabled={busy} aria-describedby={`${id}-note`} onChange={(e) => setTick(e.target.checked)} />
            <label htmlFor={`${id}-tick`}>{w.tick}</label>
            <span id={`${id}-note`}>{w.tickNote}</span>
            <span><button type="button" className="fb-link" disabled={busy} onClick={() => setPeeking(true)}>{w.inspect}</button></span>
          </div>
          {failed
            ? <p className="oops" role="alert"><Mark svg={UI_ICON.away} /><span>{failed === "home" ? w.homeAway : w.serviceAway}</span></p>
            : <p className="fb-quiet">{signedIn ? w.signedIn : w.signedOut}</p>}
          <div className="yc-actions yc-dialog-actions">
            <button type="button" className="yc-button" disabled={busy} onClick={onClose}>{w.cancel}</button>
            <button type="submit" className="yc-button yc-button--primary" disabled={!text.trim() || busy}>{busy ? w.sending : again ? w.again : w.send}</button>
          </div>
        </form>
      </Dialog>
      {peeking && <DiagnosisSheet lang={lang} from={diagnosisFrom(live)} preview onClose={() => setPeeking(false)} />}
    </>
  );
}
