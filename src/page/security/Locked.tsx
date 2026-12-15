import { type CSSProperties, type FormEvent, type ReactNode, useEffect, useRef, useState } from "react";
import type { Client } from "../../lib/client.ts";
import { FrontDoorError, notLetIn } from "../../lib/errors.ts";
import { useLanguage } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { LOGO } from "../shell/icons.ts";
import { solidOf, tonesOf, useLook, usePhoneBars, useSurface } from "../shell/look.ts";
import { type Brake, FieldSaid, program, refusalWords, RememberTick, type StoreKind, useBrake, useRemembering } from "./parts.tsx";
import LIST from "./recovery-words/english.txt?raw";
import { securityWords, type SecurityWords } from "./words.ts";
import { message } from "../words.ts";
import { DiagnosisSheet } from "../shell/Feedback.tsx";
import { DIAGNOSIS_EVENT } from "../../lib/diagnosis-event.ts";

const WORDS = new Set(LIST.trim().split("\n"));

const LOOK_MS = 5_000;
const STARTING_MS = 1_000;

const LOCK_ICON = '<svg viewBox="0 0 20 20" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="9" width="13" height="8.5" rx="2.5"/><path d="M6.5 9V6.5a3.5 3.5 0 0 1 7 0V9"/></g></svg>';

type Step = "password" | "phrase" | "new";

type AfterUnlock = (close: () => void) => ReactNode;

export function Locked({ client, where, onUnlocked, onLost }: {
  client: Client; where: "browser" | "program"; onUnlocked: (note?: AfterUnlock) => void; onLost: (why: string) => void;
}) {
  const [lang] = useLanguage();
  const w = securityWords(lang);
  const look = solidOf(useSurface());
  usePhoneBars(2, look === "paper");
  const tones = tonesOf(useLook()[0].tint, undefined);
  const layer = useRef<HTMLDialogElement>(null);
  const brake = useBrake();
  const [step, setStep] = useState<Step>("password");
  const [password, setPassword] = useState("");
  const [words, setWords] = useState<string[]>(() => Array(12).fill(""));
  const [chosen, setChosen] = useState("");
  const [repeat, setRepeat] = useState("");
  const [problem, setProblem] = useState<{ said: string; word?: number; field?: number }>();
  const [busy, setBusy] = useState<"unlocking" | "starting">();
  const [diagnosing, setDiagnosing] = useState(false);
  useEffect(() => {
    const open = () => setDiagnosing(true);
    addEventListener(DIAGNOSIS_EVENT, open);
    return () => removeEventListener(DIAGNOSIS_EVENT, open);
  }, []);
  const kind = useRemembering(client, where);
  const [keep, setKeep] = useState(true);
  const toRemember = useRef<string>(undefined);
  const after = useRef<{ bySelf?: boolean; failed?: boolean }>({});
  const said = useRef({ onUnlocked, onLost });
  said.current = { onUnlocked, onLost };

  useEffect(() => {
    const d = layer.current;
    if (d && !d.open) d.showModal();
    return () => d?.close();
  }, []);
  useEffect(() => {
    if (busy === undefined) layer.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, [step, busy]);

  const starting = busy === "starting";
  const looking = useRef(false);
  const [urgent, setUrgent] = useState(false);
  useEffect(() => {
    let gone = false;
    const look = async () => {
      if (looking.current) return;
      looking.current = true;
      try {
        const now = await client.state();
        const sv = now.supervisor;
        if (!gone) setUrgent(sv?.urgent === true && sv.newer !== undefined && sv.newer !== sv.restoredFrom);
        if (now.lock === "locked" || gone) return;
        const typed = toRemember.current;
        toRemember.current = undefined;
        if (typed !== undefined) await program(client, "remember", typed).catch(() => (after.current.failed = true));
        if (gone) return;
        const { bySelf, failed } = after.current;
        said.current.onUnlocked(bySelf || failed ? (close) => <UnlockedNote w={w} kind={kind ?? "keychain"} failed={!!failed} onClose={close} /> : undefined);
      } catch (error) {
        if (!gone && notLetIn(error)) said.current.onLost(message(error));
      } finally {
        looking.current = false;
      }
    };
    void look();
    const every = setInterval(() => void look(), starting ? STARTING_MS : LOOK_MS);
    return () => {
      gone = true;
      clearInterval(every);
    };
  }, [client, starting]);

  const tried = useRef(false);
  useEffect(() => {
    if (!kind || tried.current) return;
    tried.current = true;
    setBusy("unlocking");
    program(client, "unlock").then(
      () => {
        after.current = { bySelf: true };
        setBusy("starting");
      },
      (error) => {
        if (error instanceof FrontDoorError && error.coded?.code === "already unlocked") return setBusy("starting");
        setBusy(undefined);
        if (error instanceof FrontDoorError && error.status === 404) return;
        if (!brake.hit(error)) setProblem({ said: refusalWords(w, error).said });
      },
    );
  }, [kind]);

  async function unlock(input: { password: string } | { phrase: string; newPassword: string }) {
    setProblem(undefined);
    setBusy("unlocking");
    try {
      await client.unlock(input);
      toRemember.current = kind && keep ? ("password" in input ? input.password : input.newPassword) : undefined;
      after.current = {};
      setPassword("");
      setWords(Array(12).fill(""));
      setChosen("");
      setRepeat("");
      setBusy("starting");
    } catch (error) {
      if (error instanceof FrontDoorError && error.coded?.code === "already unlocked") return setBusy("starting");
      setBusy(undefined);
      if (brake.hit(error)) return;
      const r = refusalWords(w, error);
      if ("phrase" in input && error instanceof FrontDoorError && error.status === 403) {
        setStep("phrase");
        return setProblem({ said: r.said, word: r.word });
      }
      setProblem({ said: r.said });
    }
  }

  function submitPassword(e: FormEvent) {
    e.preventDefault();
    if (!password) return setProblem({ said: w.typePassword });
    void unlock({ password });
  }

  function submitWords(e: FormEvent) {
    e.preventDefault();
    const typed = words.map((x) => x.trim().toLowerCase());
    const empty = typed.findIndex((x) => !x);
    if (empty >= 0) return setProblem({ said: w.allTwelve, word: empty + 1 });
    const unknown = typed.findIndex((x) => !WORDS.has(x));
    if (unknown >= 0) return setProblem({ said: w.notInList(unknown + 1), word: unknown + 1 });
    setProblem(undefined);
    setStep("new");
  }

  function submitNew(e: FormEvent) {
    e.preventDefault();
    if (!chosen.trim()) return setProblem({ said: w.empty, field: 0 });
    if (chosen !== repeat) return setProblem({ said: w.differ, field: 1 });
    void unlock({ phrase: words.map((x) => x.trim().toLowerCase()).join(" "), newPassword: chosen });
  }

  function typeWord(i: number, value: string) {
    const several = value.trim().split(/\s+/);
    setWords((all) => {
      const next = [...all];
      if (several.length > 1) several.slice(0, 12 - i).forEach((x, k) => (next[i + k] = x));
      else next[i] = value;
      return next;
    });
  }

  const waiting = brake.left > 0;
  const go = (to: Step) => () => {
    setProblem(undefined);
    setStep(to);
  };
  return (
    <>
    <dialog ref={layer} className="yc-locked yc-trusted" data-look={look} aria-labelledby="lock-title" onCancel={(e) => e.preventDefault()}
      style={{ "--yc-tint-top": tones.top, "--yc-tint-bottom": tones.bottom, "--yc-tint-raised": tones.raised } as CSSProperties}>
      <div className="lock-mark" aria-hidden="true"><Mark svg={LOGO} /><span>Your <b>Canvas</b></span></div>
      {step === "password" && (
        <form className="lock-card" onSubmit={submitPassword}>
          <span className="lock-icon" aria-hidden="true"><Mark svg={LOCK_ICON} /></span>
          <h2 id="lock-title">{w.locked}</h2>
          <p>{w.lockedText}</p>
          {urgent && <p className="lock-urgent">{w.urgentWaits}</p>}
          <div className="yc-field">
            <label className="yc-field-label" htmlFor="lock-password">{w.password}</label>
            <input id="lock-password" className="yc-input" type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)}
              disabled={waiting || busy !== undefined} aria-invalid={problem ? true : undefined} aria-describedby="lock-said" data-autofocus />
            <Said id="lock-said" w={w} problem={problem?.said} brake={brake} starting={starting} />
          </div>
          {kind && <RememberTick w={w} kind={kind} on={keep} onChange={setKeep} disabled={busy !== undefined} />}
          <div className="lock-acts">
            <button type="button" className="yc-link" onClick={go("phrase")} disabled={busy !== undefined}>{w.usePhrase}</button>
            <button type="submit" className="yc-button yc-button--primary" disabled={waiting || busy !== undefined}>{busy ? w.unlocking : w.unlock}</button>
          </div>
        </form>
      )}
      {step === "phrase" && (
        <form className="lock-card wide" onSubmit={submitWords}>
          <h2 id="lock-title">{w.typeTwelve}</h2>
          <div className="lock-words">
            {words.map((x, i) => (
              <label key={i}>{w.word(i + 1)}
                <input className="yc-input" value={x} autoComplete="off" spellCheck={false} autoCapitalize="off" autoCorrect="off"
                  aria-invalid={problem?.word === i + 1 || undefined} data-autofocus={i === 0 || undefined} onChange={(e) => typeWord(i, e.target.value)} />
              </label>
            ))}
          </div>
          {problem && <span className="yc-field-error" role="alert">{problem.said}</span>}
          <div className="lock-acts">
            <button type="button" className="yc-link" onClick={go("password")}>{w.usePassword}</button>
            <button type="submit" className="yc-button yc-button--primary">{w.continue}</button>
          </div>
        </form>
      )}
      {step === "new" && (
        <form className="lock-card" onSubmit={submitNew}>
          <h2 id="lock-title">{w.newPasswordTitle}</h2>
          <label className="yc-field">
            <span className="yc-field-label">{w.password}</span>
            <input className="yc-input" type="password" autoComplete="off" value={chosen} onChange={(e) => setChosen(e.target.value)}
              disabled={waiting || busy !== undefined} aria-invalid={problem?.field === 0 || undefined} data-autofocus />
          </label>
          <label className="yc-field">
            <span className="yc-field-label">{w.repeat}</span>
            <input className="yc-input" type="password" autoComplete="off" value={repeat} onChange={(e) => setRepeat(e.target.value)}
              disabled={waiting || busy !== undefined} aria-invalid={problem?.field === 1 || undefined} />
          </label>
          <Said w={w} problem={problem?.said} brake={brake} starting={starting} />
          <p className="yc-fine">{w.advice}</p>
          {kind && <RememberTick w={w} kind={kind} on={keep} onChange={setKeep} disabled={busy !== undefined} />}
          <div className="lock-acts">
            <button type="button" className="yc-link" onClick={go("phrase")} disabled={busy !== undefined}>{w.backToWords}</button>
            <button type="submit" className="yc-button yc-button--primary" disabled={waiting || busy !== undefined}>{busy ? w.unlocking : w.unlock}</button>
          </div>
        </form>
      )}
    </dialog>
    {diagnosing && <div data-look={look}><DiagnosisSheet lang={lang} from={{ client, where, names: [], locked: true }} onClose={() => setDiagnosing(false)} /></div>}
    </>
  );
}

function Said({ id, w, problem, brake, starting }: { id?: string; w: SecurityWords; problem?: string; brake: Brake; starting: boolean }) {
  if (starting) return <span id={id} className="yc-fine" role="status">{w.starting}</span>;
  return <FieldSaid id={id} w={w} brake={brake} problem={problem} />;
}

const UNLOCK_ICON = '<svg viewBox="0 0 20 20" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3.5" y="9" width="13" height="8.5" rx="2.5"/><path d="M6.5 9V6.5a3.5 3.5 0 0 1 6.8-1.2"/></g></svg>';
const CLOSE_ICON = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5l10 10M15 5 5 15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';

function UnlockedNote({ w, kind, failed, onClose }: { w: SecurityWords; kind: StoreKind; failed: boolean; onClose: () => void }) {
  const [lang] = useLanguage();
  const [at] = useState(() => new Date().toLocaleTimeString(lang === "nl" ? "nl-NL" : "en-GB", { hour: "2-digit", minute: "2-digit" }));
  return (
    <SolidNote icon={UNLOCK_ICON} end={<button type="button" className="yc-icon-button" aria-label={w.close} onClick={onClose}><Mark svg={CLOSE_ICON} /></button>}>
      {failed ? <span>{w.rememberFailed}</span> : <span>{w.unlockedBySelf[kind]}<small>{w.unlockedWhen(at)}</small></span>}
    </SolidNote>
  );
}

export function SolidNote({ icon, end, children, lang }: { icon: string; end: ReactNode; children: ReactNode; lang?: string }) {
  return (
    <div className="yc-unlocked-note yc-trusted" data-look="paper" role="status" lang={lang}>
      <span className="lock-icon" aria-hidden="true"><Mark svg={icon} /></span>
      {children}
      {end}
    </div>
  );
}
