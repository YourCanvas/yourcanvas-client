import { type FormEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { ConversionLost, ConversionStopped, FrontDoorError } from "../../lib/errors.ts";
import type { Conversion } from "../../lib/types.ts";
import { Dialog } from "../components/Dialog.tsx";
import { Page } from "../components/Page.tsx";
import { Chip, Rows, RowSwitch, SRow, StatusCard } from "../components/Setting.tsx";
import { useLanguage } from "../intro/language.ts";
import { type Live, useLive } from "../live.tsx";
import { FieldSaid, PhraseWords, program, refusalWords, RememberTick, type StoreKind, useBrake, useRemembering } from "./parts.tsx";
import { securityWords, type SecurityWords } from "./words.ts";
import { message } from "../words.ts";

type Open = "on" | "off" | "password" | "phrase" | "remember";

export function Security() {
  const live = useLive();
  const { home, homeProblem } = live;
  const [lang] = useLanguage();
  const w = securityWords(lang);
  const [open, setOpen] = useState<Open>();
  const [said, setSaid] = useState<string>();
  const lock = home?.lock;
  const close = (done?: string) => {
    setOpen(undefined);
    setSaid(done);
  };
  const kind = useRemembering(live.client, live.where);
  const remembers = home?.remembered?.includes(live.device.id) ?? false;
  const [turned, setTurned] = useState<boolean>();
  useEffect(() => setTurned(undefined), [home]);
  const [forgetting, setForgetting] = useState(false);
  const [problem, setProblem] = useState<string>();
  async function stopRemembering() {
    if (forgetting) return;
    setProblem(undefined);
    setSaid(undefined);
    setForgetting(true);
    try {
      await program(live.client, "forget");
      setTurned(false);
    } catch (error) {
      setProblem(refusalWords(w, error).said);
    } finally {
      setForgetting(false);
      live.refresh();
    }
  }

  return (
    <Page title={w.title} className="security-part">
      {!home && <StatusCard title={w.name} sub={homeProblem ? <span className="wrong">{homeProblem}</span> : w.looking} />}
      {lock === "off" && (
        <StatusCard title={w.name} chip={<Chip>{w.value.off}</Chip>}
          end={<button type="button" className="yc-button yc-button--primary" onClick={() => setOpen("on")}>{w.turnOn}</button>} />
      )}
      {lock !== undefined && lock !== "off" && <>
        <StatusCard title={w.onTitle} chip={<Chip tone="ok">{w.value.on}</Chip>} sub={w.onSub} />
        <Rows>
          <SRow name={w.password} end={<button type="button" className="yc-button yc-button--small" aria-label={w.changePassword} onClick={() => setOpen("password")}>{w.change}</button>} />
          <SRow name={w.phraseRow} end={<button type="button" className="yc-button yc-button--small" aria-label={w.newPhrase} onClick={() => setOpen("phrase")}>{w.newPhraseShort}</button>} />
          {kind && (
            <SRow name={w.remember} nameId="sec-remember" subId="sec-remember-sub" sub={(turned ?? remembers) ? w.rememberRow[kind] : undefined}
              end={<RowSwitch labelledBy="sec-remember" describedBy={(turned ?? remembers) ? "sec-remember-sub" : undefined} checked={turned ?? remembers} disabled={forgetting}
                onChange={(on) => (on ? (setProblem(undefined), setSaid(undefined), setOpen("remember")) : void stopRemembering())} />} />
          )}
          <SRow name={w.turnOffRow} end={<button type="button" className="yc-button yc-button--small" onClick={() => setOpen("off")}>{w.turnOff}</button>} />
        </Rows>
        <p className="s-note">{w.notYet}</p>
      </>}
      {problem && <p className="wrong yc-pg-quiet" role="alert">{problem}</p>}
      {said && <p className="yc-pg-quiet" role="status">{said}</p>}
      {open === "on" && <TurnOn w={w} live={live} onClose={() => close()} />}
      {open === "off" && <TurnOff w={w} onClose={() => close()} />}
      {open === "password" && <ChangePassword w={w} onClose={close} />}
      {open === "phrase" && <NewPhrase w={w} onClose={() => close()} />}
      {open === "remember" && kind && <Remember w={w} kind={kind} onClose={(done) => (done && setTurned(true), close())} />}
    </Page>
  );
}

function Surface({ w, title, onClose, actions, wide, children }: { w: SecurityWords; title: string; onClose: () => void; actions?: ReactNode; wide?: boolean; children: ReactNode }) {
  useEffect(() => {
    document.querySelector<HTMLElement>("dialog[open].enc [data-autofocus]")?.focus();
  }, [title]);
  return (
    <Dialog title={title} closeLabel={w.close} onClose={onClose} actions={actions} className={`yc-trusted enc${wide ? " wide" : ""}`}>
      {children}
    </Dialog>
  );
}

function PasswordField({ label, value, onChange, invalid, said, autoFocus, disabled }: {
  label: string; value: string; onChange: (v: string) => void; invalid?: boolean; said?: ReactNode; autoFocus?: boolean; disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="yc-field">
      <label className="yc-field-label" htmlFor={id}>{label}</label>
      <input id={id} className="yc-input" type="password" autoComplete="off" value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}
        aria-invalid={invalid || undefined} aria-describedby={said ? `${id}-said` : undefined} data-autofocus={autoFocus || undefined} />
      {said && <div id={`${id}-said`}>{said}</div>}
    </div>
  );
}

function newPasswordProblem(w: SecurityWords, password: string, repeat: string): string | undefined {
  if (!password.trim()) return w.empty;
  if (password !== repeat) return w.differ;
  return undefined;
}

function Progress({ w, step, labelledBy }: { w: SecurityWords; step?: Conversion; labelledBy?: string }) {
  const converting = step?.type === "converting" ? step : undefined;
  const pct = converting ? Math.round(((converting.number - 1) / converting.total) * 100) : 0;
  return <>
    <div className="enc-prog" role="progressbar" aria-label={labelledBy} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><i style={{ transform: `scaleX(${pct / 100})` }} /></div>
    <p className="enc-prog-line"><span>{converting ? w.files : w.preparing}</span>{converting && <span>{w.of(converting.number, converting.total)}</span>}</p>
  </>;
}

function conversionEnd(w: SecurityWords, error: unknown): { said: string; detail?: string } | undefined {
  if (error instanceof ConversionStopped) return { said: w.stopped, detail: message(error) };
  if (error instanceof ConversionLost) return { said: w.lost };
  return undefined;
}

type OnStep =
  | { step: "password" }
  | { step: "phrase" | "check"; phrase: string[]; ask: [number, number] }
  | { step: "busy"; conversion?: Conversion }
  | { step: "done" }
  | { step: "ended"; said: string; detail?: string };

function TurnOn({ w, live, onClose }: { w: SecurityWords; live: Pick<Live, "client" | "where" | "refresh" | "home">; onClose: () => void }) {
  const { client, where, refresh, home } = live;
  const kind = useRemembering(client, where);
  const [keep, setKeep] = useState(true);
  const toRemember = useRef<string>(undefined);
  const [rememberProblem, setRememberProblem] = useState(false);
  const [s, setS] = useState<OnStep>({ step: "password" });
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [typed, setTyped] = useState<[string, string]>(["", ""]);
  const [problem, setProblem] = useState<{ said: string; field?: number }>();
  const [busy, setBusy] = useState(false);

  async function choose(e: FormEvent) {
    e.preventDefault();
    const wrong = newPasswordProblem(w, password, repeat);
    if (wrong) return setProblem({ said: wrong, field: password.trim() ? 1 : 0 });
    setProblem(undefined);
    setBusy(true);
    try {
      const { phrase, ask } = await client.encryptionOn(password);
      toRemember.current = kind && keep ? password : undefined;
      setPassword("");
      setRepeat("");
      setS({ step: "phrase", phrase, ask });
    } catch (error) {
      setProblem({ said: refusalWords(w, error).said });
    } finally {
      setBusy(false);
    }
  }

  async function confirm(e: FormEvent) {
    e.preventDefault();
    if (s.step !== "check") return;
    const wrong = s.ask.findIndex((n, i) => typed[i]!.trim().toLowerCase() !== s.phrase[n - 1]);
    if (wrong >= 0) return setProblem({ said: w.wordWrong(s.ask[wrong]!), field: wrong });
    setProblem(undefined);
    const words: [string, string] = [typed[0].trim().toLowerCase(), typed[1].trim().toLowerCase()];
    setTyped(["", ""]);
    setS({ step: "busy" });
    try {
      await client.encryptionConfirm(words, (conversion) => setS({ step: "busy", conversion }));
      const typed = toRemember.current;
      toRemember.current = undefined;
      if (typed !== undefined) await program(client, "remember", typed).catch(() => setRememberProblem(true));
      setS({ step: "done" });
    } catch (error) {
      const ended = conversionEnd(w, error);
      if (ended) setS({ step: "ended", ...ended });
      else if (error instanceof FrontDoorError && (error.status === 409 || error.status === 422)) {
        toRemember.current = undefined;
        setS({ step: "password" });
        setProblem({ said: w.phraseGone });
      } else {
        setS(s);
        setProblem({ said: refusalWords(w, error).said });
      }
    } finally {
      refresh();
    }
  }

  if (s.step === "password") {
    return (
      <Surface w={w} title={w.choose} onClose={onClose} wide actions={<>
        <button type="button" className="yc-button" onClick={onClose}>{w.cancel}</button>
        <button type="submit" form="enc-choose" className="yc-button yc-button--primary" disabled={busy}>{busy ? w.oneMoment : w.continue}</button>
      </>}>
        <form id="enc-choose" className="enc-form" onSubmit={(e) => void choose(e)}>
          <p>{w.chooseText}</p>
          <div className="enc-two">
            <PasswordField label={w.password} value={password} onChange={setPassword} invalid={problem?.field === 0} autoFocus />
            <PasswordField label={w.repeat} value={repeat} onChange={setRepeat} invalid={problem?.field === 1} />
          </div>
          {problem && <p className="yc-field-error" role="alert">{problem.said}</p>}
          <p className="yc-fine">{w.advice}</p>
          {kind && (
            <RememberTick w={w} kind={kind} on={keep} onChange={setKeep} disabled={busy}>
              {keep && home?.thisMachine === false && <span className="enc-note">{w.elsewhereRemembers}</span>}
            </RememberTick>
          )}
          {!(kind && keep) && home?.thisMachine === false && <p className="enc-note">{w.elsewhere}</p>}
          <p className="soft">{w.notYet}</p>
        </form>
      </Surface>
    );
  }
  if (s.step === "phrase") {
    return (
      <Surface w={w} title={w.phrase} onClose={onClose} wide actions={<>
        <button type="button" className="yc-button" onClick={onClose}>{w.cancel}</button>
        {/* Its own key: else React turns this very button into the next step's submit while it is clicked, and the click
            submits the words before any is typed. */}
        <button key="wrote" type="button" className="yc-button yc-button--primary" data-autofocus onClick={() => setS({ ...s, step: "check" })}>{w.wroteDown}</button>
      </>}>
        <PhraseWords w={w} phrase={s.phrase} />
        <p>{w.phraseText}</p>
      </Surface>
    );
  }
  if (s.step === "check") {
    return (
      <Surface w={w} title={w.check(s.ask[0], s.ask[1])} onClose={onClose} actions={<>
        <button type="button" className="yc-button" onClick={() => (setProblem(undefined), setS({ ...s, step: "phrase" }))}>{w.backToWords}</button>
        <button key="encrypt" type="submit" form="enc-check" className="yc-button yc-button--primary">{w.encryptNow}</button>
      </>}>
        <form id="enc-check" className="enc-form" onSubmit={(e) => void confirm(e)}>
          <div className="enc-two">
            {s.ask.map((n, i) => (
              <label key={n} className="yc-field">
                <span className="yc-field-label">{w.word(n)}</span>
                <input className="yc-input enc-word" value={typed[i]} autoComplete="off" spellCheck={false} autoCapitalize="off" autoCorrect="off"
                  aria-invalid={problem?.field === i || undefined} data-autofocus={i === 0 || undefined}
                  onChange={(e) => setTyped((t) => (i === 0 ? [e.target.value, t[1]] : [t[0], e.target.value]))} />
              </label>
            ))}
          </div>
          {problem && <p className="yc-field-error" role="alert">{problem.said}</p>}
        </form>
      </Surface>
    );
  }
  if (s.step === "busy") {
    return (
      <Surface w={w} title={w.encrypting} onClose={onClose}>
        <p>{w.busyText}</p>
        <Progress w={w} step={s.conversion} labelledBy={w.encrypting} />
      </Surface>
    );
  }
  if (s.step === "ended") return <Ended w={w} title={w.encrypting} said={s.said} detail={s.detail} onClose={onClose} />;
  return (
    <Surface w={w} title={w.isOn} onClose={onClose} actions={<button type="button" className="yc-button yc-button--primary" data-autofocus onClick={onClose}>{w.done}</button>}>
      <p className="soft" role="status">{w.notYet}</p>
      {rememberProblem && <p className="enc-note" role="alert">{w.rememberFailed}</p>}
    </Surface>
  );
}

function Ended({ w, title, said, detail, onClose }: { w: SecurityWords; title: string; said: string; detail?: string; onClose: () => void }) {
  return (
    <Surface w={w} title={title} onClose={onClose} actions={<button type="button" className="yc-button yc-button--primary" data-autofocus onClick={onClose}>{w.close}</button>}>
      <p role="alert">{said}</p>
      {detail && <p className="yc-fine">{detail}</p>}
    </Surface>
  );
}

function TurnOff({ w, onClose }: { w: SecurityWords; onClose: () => void }) {
  const { client, refresh } = useLive();
  const brake = useBrake();
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState<{ conversion?: Conversion }>();
  const [ended, setEnded] = useState<{ said: string; detail?: string }>();

  async function off(e: FormEvent) {
    e.preventDefault();
    if (!password) return setProblem(w.typePassword);
    setProblem(undefined);
    const typed = password;
    setPassword("");
    setBusy({});
    try {
      await client.encryptionOff(typed, (conversion) => setBusy({ conversion }));
      onClose();
    } catch (error) {
      setBusy(undefined);
      const end = conversionEnd(w, error);
      if (end) setEnded(end);
      else if (!brake.hit(error)) setProblem(refusalWords(w, error).said);
    } finally {
      refresh();
    }
  }

  if (ended) return <Ended w={w} title={w.turningOff} said={ended.said} detail={ended.detail} onClose={onClose} />;
  if (busy) {
    return (
      <Surface w={w} title={w.turningOff} onClose={onClose}>
        <p>{w.busyText}</p>
        <Progress w={w} step={busy.conversion} labelledBy={w.turningOff} />
      </Surface>
    );
  }
  return (
    <Surface w={w} title={w.offTitle} onClose={onClose} actions={<>
      <button type="button" className="yc-button" onClick={onClose}>{w.cancel}</button>
      <button type="submit" form="enc-off" className="yc-button yc-button--danger" disabled={brake.left > 0}>{w.turnOff}</button>
    </>}>
      <form id="enc-off" className="enc-form" onSubmit={(e) => void off(e)}>
        <p>{w.offText}</p>
        <PasswordField label={w.password} value={password} onChange={setPassword} autoFocus disabled={brake.left > 0}
          invalid={!!problem} said={<FieldSaid w={w} brake={brake} problem={problem} />} />
      </form>
    </Surface>
  );
}

function ChangePassword({ w, onClose }: { w: SecurityWords; onClose: (said?: string) => void }) {
  const { client } = useLive();
  const brake = useBrake();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [problem, setProblem] = useState<{ said: string; field: number }>();
  const [busy, setBusy] = useState(false);

  async function change(e: FormEvent) {
    e.preventDefault();
    if (!current) return setProblem({ said: w.typePassword, field: 0 });
    const wrong = newPasswordProblem(w, password, repeat);
    if (wrong) return setProblem({ said: wrong, field: password.trim() ? 2 : 1 });
    setProblem(undefined);
    setBusy(true);
    try {
      await client.changePassword(current, password);
      onClose(w.changed);
    } catch (error) {
      setCurrent("");
      if (!brake.hit(error)) setProblem({ said: refusalWords(w, error).said, field: 0 });
    } finally {
      setBusy(false);
    }
  }

  const waiting = brake.left > 0;
  return (
    <Surface w={w} title={w.changeTitle} onClose={() => onClose()} actions={<>
      <button type="button" className="yc-button" onClick={() => onClose()}>{w.cancel}</button>
      <button type="submit" form="enc-password" className="yc-button yc-button--primary" disabled={busy || waiting}>{busy ? w.oneMoment : w.changePassword}</button>
    </>}>
      <form id="enc-password" className="enc-form" onSubmit={(e) => void change(e)}>
        <p>{w.changeText}</p>
        <PasswordField label={w.current} value={current} onChange={setCurrent} autoFocus disabled={waiting} invalid={problem?.field === 0}
          said={<FieldSaid w={w} brake={brake} problem={problem?.field === 0 ? problem.said : undefined} />} />
        <div className="enc-two">
          <PasswordField label={w.newPassword} value={password} onChange={setPassword} invalid={problem?.field === 1} />
          <PasswordField label={w.repeatNew} value={repeat} onChange={setRepeat} invalid={problem?.field === 2} />
        </div>
        {problem && problem.field > 0 && <p className="yc-field-error" role="alert">{problem.said}</p>}
        <p className="yc-fine">{w.advice}</p>
      </form>
    </Surface>
  );
}

function NewPhrase({ w, onClose }: { w: SecurityWords; onClose: () => void }) {
  const { client } = useLive();
  const brake = useBrake();
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [phrase, setPhrase] = useState<string[]>();

  async function make(e: FormEvent) {
    e.preventDefault();
    if (!password) return setProblem(w.typePassword);
    setProblem(undefined);
    setBusy(true);
    try {
      setPhrase((await client.newRecoveryPhrase(password)).phrase);
    } catch (error) {
      if (!brake.hit(error)) setProblem(refusalWords(w, error).said);
    } finally {
      setPassword("");
      setBusy(false);
    }
  }

  if (phrase) {
    return (
      <Surface w={w} title={w.newPhraseTitle} onClose={onClose} wide
        actions={<button type="button" className="yc-button yc-button--primary" data-autofocus onClick={onClose}>{w.wroteDown}</button>}>
        <PhraseWords w={w} phrase={phrase} />
        <p>{w.phraseText}</p>
        <p className="soft">{w.oldPhraseGone}</p>
      </Surface>
    );
  }
  const waiting = brake.left > 0;
  return (
    <Surface w={w} title={w.phraseAsk} onClose={onClose} actions={<>
      <button type="button" className="yc-button" onClick={onClose}>{w.cancel}</button>
      <button type="submit" form="enc-phrase" className="yc-button yc-button--primary" disabled={busy || waiting}>{busy ? w.oneMoment : w.makePhrase}</button>
    </>}>
      <form id="enc-phrase" className="enc-form" onSubmit={(e) => void make(e)}>
        <p>{w.phraseAskText}</p>
        <PasswordField label={w.password} value={password} onChange={setPassword} autoFocus disabled={waiting} invalid={!!problem}
          said={<FieldSaid w={w} brake={brake} problem={problem} />} />
      </form>
    </Surface>
  );
}

function Remember({ w, kind, onClose }: { w: SecurityWords; kind: StoreKind; onClose: (done?: boolean) => void }) {
  const { client, refresh } = useLive();
  const brake = useBrake();
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function remember(e: FormEvent) {
    e.preventDefault();
    if (!password) return setProblem(w.typePassword);
    setProblem(undefined);
    setBusy(true);
    try {
      await program(client, "remember", password);
      onClose(true);
    } catch (error) {
      if (!brake.hit(error)) setProblem(refusalWords(w, error).said);
    } finally {
      setPassword("");
      setBusy(false);
      refresh();
    }
  }

  const waiting = brake.left > 0;
  return (
    <Surface w={w} title={w.remember} onClose={() => onClose()} actions={<>
      <button type="button" className="yc-button" onClick={() => onClose()}>{w.cancel}</button>
      <button type="submit" form="enc-remember" className="yc-button yc-button--primary" disabled={busy || waiting}>{busy ? w.oneMoment : w.rememberNow}</button>
    </>}>
      <form id="enc-remember" className="enc-form" onSubmit={(e) => void remember(e)}>
        <p>{w.rememberAsk[kind]}</p>
        <PasswordField label={w.password} value={password} onChange={setPassword} autoFocus disabled={waiting} invalid={!!problem}
          said={<FieldSaid w={w} brake={brake} problem={problem} />} />
      </form>
    </Surface>
  );
}
