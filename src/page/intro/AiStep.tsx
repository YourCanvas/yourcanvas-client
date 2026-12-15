import { type MouseEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { Client } from "../../lib/client.ts";
import type { Harness } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { DefaultAssistant, HarnessSignInStatus, ModelList } from "../../lib/types.ts";
import { defaultIfNone, given } from "../assistant/assistant.ts";
import { KeyInput, ModelField, useKey } from "../assistant/OpenCode.tsx";
import { freeModel, KEY_PROVIDERS, type KeyProvider, PROVIDER_NAMES } from "../assistant/providers.ts";
import { Segments } from "../assistant/Rows.tsx";
import { ASSISTANT_WORDS } from "../assistant/words.ts";
import { message } from "../words.ts";
import { AskDemo, PROVIDER_MARK, type Provider } from "./illustrations.tsx";
import { at, reducedMotion } from "./motion.ts";
import { Arrow, Back, BtnLabel, Copy, leaveFirst, useScale } from "./parts.tsx";
import { useSignInFlow } from "../sign-in-flow.ts";
import { codeWords } from "../code-words.ts";
import type { Lang } from "./language.ts";
import { Mark } from "./placeholders.tsx";
import type { Words } from "./words.ts";

export const PROVIDERS: { harness: Harness; provider: Provider; name: string; path: string }[] = [
  { harness: "codex", provider: "chatgpt", name: "ChatGPT", path: "codex" },
  { harness: "claude code", provider: "claude", name: "Claude", path: "claude-code" },
];
const CHECK = <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8.5 6.5 12 13 4.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>;

const GO = <svg className="go" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h9M8.5 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const USE_ICONS = [
  <path key="0" d="M4 5h12M4 10h8M4 15h10" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />,
  <path key="1" d="M4 5h12v8H9l-4 3v-3H4z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />,
  <path key="2" d="M12.5 3.5a4 4 0 0 0-4.7 5.2L3.5 13a1.8 1.8 0 0 0 2.5 2.5l4.3-4.3a4 4 0 0 0 5.2-4.7l-2.4 2.4-2.3-.5-.5-2.3z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />,
  <g key="3"><circle cx="10" cy="10" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M10 3.5a6.5 6.5 0 0 0 0 13z" fill="currentColor" /></g>,
];

function Window({ className, labelledBy, close, onClosed, children }: {
  className: string; labelledBy: string; close: string; onClosed: () => void; children: (shut: () => void) => ReactNode;
}) {
  const box = useRef<HTMLDialogElement>(null);
  const [closing, setClosing] = useState(false);
  useEffect(() => {
    box.current!.showModal();
    box.current!.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, []);
  // Closed before it goes, so the page behind is no longer inert when the focus goes back.
  const done = () => {
    box.current?.close();
    onClosed();
  };
  const shut = () => {
    if (closing) return;
    if (reducedMotion()) return done();
    setClosing(true);
  };
  const beside = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target !== box.current) return false;
    const r = box.current.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  return (
    <dialog ref={box} className={`window solid-card ${className}${closing ? " closing" : ""}`} aria-labelledby={labelledBy}
      onCancel={(e) => (e.preventDefault(), shut())}
      onClick={(e) => beside(e) && shut()}
      onAnimationEnd={(e) => e.target === box.current && closing && done()}>
      <button type="button" className="x" onClick={shut}>
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        <span className="sr-only">{close}</span>
      </button>
      {children(shut)}
    </dialog>
  );
}

function About({ w, onClose }: { w: Words["ai"]; onClose: () => void }) {
  return (
    <Window className="about" labelledBy="about-title" close={w.close} onClosed={onClose}>
      {() => <>
        <h2 id="about-title">{w.aboutTitle}</h2>
        <p>{w.aboutLead}</p>
        <ul>
          {w.uses.map(([b, s], i) => (
            <li key={b}><i><svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">{USE_ICONS[i]}</svg></i><span><b>{b}</b>{s}</span></li>
          ))}
        </ul>
      </>}
    </Window>
  );
}

function AccountSignIn({ client, lang, onDone, onBack }: { client: Client; lang: Lang; onDone: () => void; onBack: () => void }) {
  const o = ASSISTANT_WORDS[lang];
  const s = useSignInFlow(client, "opencode", () => {});
  const leave = useRef(s.leave);
  leave.current = s.leave;
  useEffect(() => () => leave.current(), []);
  const state = s.flow?.state;
  useEffect(() => {
    if (state === "done") onDone();
  }, [state]);
  const link = state === "waiting for you" ? s.flow?.link : undefined;
  const ended = state === "refused" || state === "timed out" || state === "cancelled";
  const opener = useRef<HTMLAnchorElement>(null);
  const retry = useRef<HTMLButtonElement>(null);
  useEffect(() => void opener.current?.focus(), [link]);
  useEffect(() => void (ended && retry.current?.focus()), [ended]);
  return (
    <div className="oc-form oc-account">
      {(!s.flow || state === "starting") && !s.problem && <p className="hint" role="status">{o.oc.starting}</p>}
      {link && <>
        <div className="grp">
          <p className="step">{o.oc.openPage}</p>
          <div className="open-page">
            <a className="yc-btn yc-btn--light" href={link} target="_blank" rel="noopener noreferrer" ref={opener}><BtnLabel>{o.oc.open}<Arrow /></BtnLabel></a>
            <Copy text={link} label={o.oc.copyLink} copied={o.oc.copied} className="plain" />
          </div>
        </div>
        {s.flow?.code && (
          <div className="grp">
            <span className="lbl">{o.oc.typeCode}</span>
            <span className="otp"><span>{s.flow.code}</span><Copy text={s.flow.code} label={o.oc.copyCode} copied={o.oc.copied} /></span>
          </div>
        )}
        <p className="hint" role="status">{o.oc.byItself}</p>
      </>}
      {(ended || s.problem) && (
        <p className="oops" role="alert">{state === "cancelled" ? o.oc.cancelled : ended && s.flow?.reason ? codeWords(s.flow.reason, lang) : s.problem}</p>
      )}
      <div className="act">
        {ended && <button type="button" className="yc-btn yc-btn--light" ref={retry} onClick={s.again}><BtnLabel>{o.oc.tryAgain}</BtnLabel></button>}
        <button type="button" className="plain" onClick={onBack}>{o.oc.cancel}</button>
      </div>
    </div>
  );
}

function OpenCodeWindow({ w, lang, client, signIn, effort, model, onClosed }: {
  w: Words; lang: Lang; client: Client; signIn?: HarnessSignInStatus; effort: string | null; model: string | null;
  onClosed: (ready: boolean) => void;
}) {
  const o = ASSISTANT_WORDS[lang];
  const ids = useId();
  const had = signIn && signIn.state !== "none" && signIn.provider ? (signIn.provider as KeyProvider) : undefined;
  const [taken, setTaken] = useState(had);
  const [fresh, setFresh] = useState(false);
  const [keying, setKeying] = useState(false);
  const [picked, setPicked] = useState<KeyProvider>(had ?? "openrouter");
  const [isAccount, setIsAccount] = useState(signIn?.kind === "subscription");
  const [signing, setSigning] = useState(false);
  const signInButton = useRef<HTMLButtonElement>(null);
  const back = useRef(false);
  useEffect(() => {
    if (!signing && back.current) (back.current = false, signInButton.current?.focus());
  }, [signing]);
  const field = useRef<HTMLInputElement>(null);
  const k = useKey(client, (p) => (setList(undefined), setStanding(undefined), setTaken(p), setIsAccount(false), setFresh(true), setKeying(false)));
  const [list, setList] = useState<ModelList>();
  const [standing, setStanding] = useState(signIn?.state);
  const [chosen, setChosen] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const ready = useRef(false);
  const onward = useRef(false);
  useEffect(() => {
    if (keying) return;
    let gone = false;
    setList(undefined);
    setStanding(undefined);
    setChosen(undefined);
    onward.current = false;
    (async () => {
      const l = await client.assistant<ModelList>("models.list", { harness: "opencode" }).catch((): ModelList => ({ harness: "opencode", from: "the driver", note: null, models: [] }));
      if (!taken) return void (gone || (setStanding("none"), setList(l)));
      for (;;) {
        const s = await client.harnessSignIns().then((all) => all.find((x) => x.harness === "opencode")?.state, () => undefined);
        if (gone) return;
        if (s !== undefined) return void (setStanding(s), setList(l));
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    })();
    return () => {
      gone = true;
    };
  }, [client, taken, keying]);
  useEffect(() => {
    if (keying) document.getElementById(`${ids}-key`)?.focus();
  }, [keying]);
  const refused = standing === "refused";
  const unread = taken && !refused && list?.from === "the driver" ? o.oc.listUnread : null;
  const listed = (list?.models ?? []).flatMap((m) => (m.model === null ? [] : [m.model]));
  const shown = chosen ?? (model && (taken || listed.includes(model)) ? model : taken ? undefined : listed[0]);
  useEffect(() => {
    if (!fresh || keying || !list || standing !== "present" || onward.current) return;
    onward.current = true;
    field.current?.focus();
  }, [fresh, keying, list, standing]);

  return (
    <Window className="oc" labelledBy={`${ids}-title`} close={w.ai.close} onClosed={() => onClosed(ready.current)}>
      {(shut) => {
        const use = async (m: string) => {
          setBusy(true);
          setProblem(undefined);
          try {
            // A free model of OpenCode's own takes no effort: OpenCode sends none but a variant the model has.
            await client.assistant("harness.choose", given({ harness: "opencode", model: m, effort: taken ? effort : null, typed: true }));
            await defaultIfNone(client, "opencode");
            ready.current = true;
            shut();
          } catch (error) {
            setProblem(message(error));
          } finally {
            setBusy(false);
          }
        };
        const modelPart = (
          <>
            <div className="grp">
              <span className="lbl" id={`${ids}-model`}>{taken ? o.model : o.oc.freeModel}</span>
              <ModelField w={o} list={list} provider={taken} value={shown ?? null} busy={busy} field={field} keepTyped labelledBy={`${ids}-model`} onUse={setChosen} />
              {taken && <p className="hint">{shown ? o.oc.notChecked : o.oc.typeModel}</p>}
            </div>
            {shown && freeModel(taken, shown) && <p className="hint free">{o.oc.freeWarning}</p>}
            {problem && <p className="oops" role="alert">{problem}</p>}
            <div className="act">
              <button type="button" className="yc-btn yc-btn--light" disabled={busy || !shown} onClick={() => shown && void use(shown)}><BtnLabel>{o.oc.useModel}</BtnLabel></button>
              {!taken && <button type="button" className="plain" onClick={() => (setPicked("openrouter"), setKeying(true))}>{o.oc.ownKey}</button>}
            </div>
          </>
        );
        return <>
          <h2 id={`${ids}-title`}>{w.ai.opencode}</h2>
          <p>{w.ai.ocLead}</p>
          {keying && signing ? (
            <AccountSignIn client={client} lang={lang} onBack={() => ((back.current = true), setSigning(false))}
              onDone={() => (setList(undefined), setStanding(undefined), setSigning(false), setTaken("go"), setIsAccount(true), setFresh(true), setKeying(false))} />
          ) : keying ? (
            <form className="oc-form" onSubmit={(e) => (e.preventDefault(), void k.send(picked))} autoComplete="off">
              <div className="grp">
                <span className="lbl" id={`${ids}-provider`}>{o.oc.provider}</span>
                <Segments name={`${ids}-provider`} labelledBy={`${ids}-provider`} value={picked} disabled={k.busy}
                  options={KEY_PROVIDERS.map((p) => ({ value: p, label: PROVIDER_NAMES[p] }))} onPick={(v) => setPicked(v as KeyProvider)} />
              </div>
              {taken && (taken !== picked || isAccount) && <p className="replaces">{isAccount ? o.oc.replacesAccount : o.oc.replaces(PROVIDER_NAMES[taken])}</p>}
              {picked === "go" && (
                <div className="grp account">
                  <button type="button" className="yc-btn yc-btn--light" ref={signInButton} disabled={k.busy} onClick={() => setSigning(true)}><BtnLabel>{o.oc.signInWith}</BtnLabel></button>
                  <span className="or">{o.oc.orKey}</span>
                </div>
              )}
              <div className="grp">
                <label className="lbl" htmlFor={`${ids}-key`}>{o.oc.field}</label>
                <KeyInput id={`${ids}-key`} k={k} hint={picked === "go" ? `${ids}-go` : undefined} />
                {k.problem && <p className="oops" id={`${ids}-key-said`} role="alert">{k.problem}</p>}
                <p className="hint">{o.oc.paste}</p>
              </div>
              {picked === "go" && <p className="hint" id={`${ids}-go`}>{o.oc.goKey}</p>}
              <div className="act">
                <button className="yc-btn yc-btn--light" disabled={k.busy || !k.key.trim()}><BtnLabel>{k.busy ? o.oc.sending : taken ? o.oc.replaceKey : o.oc.add}</BtnLabel></button>
                <button type="button" className="plain" onClick={() => (k.setKey(""), setKeying(false))}>{o.oc.cancel}</button>
              </div>
            </form>
          ) : !taken ? (
            <div className="oc-form">
              {!list ? <p className="hint" role="status">{w.ai.reading}</p> : modelPart}
            </div>
          ) : (
            <div className="oc-form">
              <div className="keyline">
                <span className={refused || unread ? "wrong" : undefined} role={refused || unread ? "alert" : undefined}>
                  {!list || standing === undefined ? w.ai.reading : refused ? (isAccount ? o.oc.accountRefused : o.oc.keyRefused) : unread ?? (isAccount ? o.oc.signedIn : `${o.oc.keyAdded} · ${PROVIDER_NAMES[taken]}`)}
                </span>
                {isAccount
                  ? <button type="button" className="plain" onClick={() => (setPicked("go"), setKeying(true), setSigning(true))}>{o.oc.signInAgain}</button>
                  : <button type="button" className="plain" onClick={() => (setPicked(taken), setKeying(true))}>{o.oc.replace}</button>}
              </div>
              {list && standing === "present" && modelPart}
            </div>
          )}
        </>;
      }}
    </Window>
  );
}

interface Way {
  harness: Harness;
  name: string;
  mark: ReactNode;
}
const OC_MARK = <span className="logo"><Mark svg={PROVIDER_MARK.opencode} /></span>;
const OPENCODE: Way = { harness: "opencode", name: "OpenCode", mark: OC_MARK };

export function AiStep({ w, lang, client, go, next: after }: { w: Words; lang: Lang; client: Client; go: (hash: string) => void; next: string }) {
  const t = w.ai;
  const [status, setStatus] = useState<HarnessSignInStatus[]>();
  const [d, setD] = useState<DefaultAssistant | null>();
  const [round, setRound] = useState(0);
  const [about, setAbout] = useState(false);
  const [keying, setKeying] = useState(false);
  const peek = useRef<HTMLButtonElement>(null);
  const opencode = useRef<HTMLButtonElement>(null);
  const next = useRef<HTMLAnchorElement>(null);
  const [toNext, setToNext] = useState(false);
  const [changing, setChanging] = useState(false);
  const [problem, setProblem] = useState<string>();
  const { frame, scale } = useScale();
  useEffect(() => {
    let gone = false;
    client.harnessSignIns().then((s) => gone || setStatus(s), () => gone || setStatus([]));
    client.assistant<DefaultAssistant>("default.get").then((x) => gone || setD(x), () => gone || setD(null));
    return () => {
      gone = true;
    };
  }, [client, round]);
  const signIn = (h: Harness) => status?.find((s) => s.harness === h);
  const present = (h: Harness) => signIn(h)?.state === "present";
  const oc = d?.harnesses.opencode;
  const ocState = signIn("opencode")?.state ?? "none";
  const ocAccount = signIn("opencode")?.kind === "subscription";
  const ready: Way[] = [
    ...PROVIDERS.filter((p) => present(p.harness)).map((p) => ({ harness: p.harness, name: p.name, mark: <span className="logo"><Mark svg={PROVIDER_MARK[p.provider]} /></span> })),
    ...(ocState !== "refused" && oc?.model ? [OPENCODE] : []),
  ];
  const done = ready.length > 0 && !changing;
  const others = [...PROVIDERS, OPENCODE].filter((w) => !ready.some((r) => r.harness === w.harness));
  const [toOther, setToOther] = useState(false);
  useEffect(() => {
    if (!toOther || done) return;
    setToOther(false);
    document.querySelector<HTMLElement>(`.ai-list [data-harness="${others[0]?.harness}"]`)?.focus();
  }, [toOther, done]);
  useEffect(() => {
    if (toNext && done) (next.current?.focus({ preventScroll: true }), setToNext(false));
  }, [toNext, done]);
  const goOn = async (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
    e.preventDefault();
    setProblem(undefined);
    if (ready.length === 1) {
      try {
        await defaultIfNone(client, ready[0]!.harness);
      } catch (error) {
        return setProblem(message(error));
      }
    }
    go(after);
  };
  const ocLine = ocState === "present" ? (ocAccount ? t.signedIn : ASSISTANT_WORDS[lang].oc.keyAdded)
    : ocState === "refused" ? (ocAccount ? ASSISTANT_WORDS[lang].oc.accountRefusedShort : ASSISTANT_WORDS[lang].oc.refused) : t.lines.opencode;
  const yes = (on: boolean, line: string) => <small className={on ? "yes" : undefined}>{on && CHECK}{line}</small>;

  return (
    <>
      <main className="left ai-step m-stagger">
        <Back href="#/welcome/canvas" label={w.back} go={go} style={at(0)} />
        <h1 style={at(1)}>{t.title}</h1>
        <p className="lead" style={at(2)}>{t.lead}</p>
        <div style={at(3)}>
          <button type="button" className="peek" ref={peek} aria-haspopup="dialog" onClick={() => setAbout(true)}>
            <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5c.5 3.6 1.9 5 5.5 5.5-3.6.5-5 1.9-5.5 5.5-.5-3.6-1.9-5-5.5-5.5 3.6-.5 5-1.9 5.5-5.5zM15.5 13c.2 1.4.8 2 2.2 2.2-1.4.2-2 .8-2.2 2.2-.2-1.4-.8-2-2.2-2.2 1.4-.2 2-.8 2.2-2.2z" fill="currentColor" /></svg>
            <span>{t.peek}</span>
            <svg className="go" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h9M8.5 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
        </div>
        {status === undefined || d === undefined ? (
          <p className="reading" role="status" style={at(4)}>{t.reading}</p>
        ) : done ? (
          <div className="done" role="status" style={at(4)}>
            {ready.map((p) => (
              <div className="card" key={p.harness}>
                {p.mark}
                <span><b>{t.connected(p.name)}</b></span>
                <button type="button" onClick={() => setChanging(true)}>{t.change}</button>
              </div>
            ))}
            {others.length > 0 && (
              <button type="button" className="way later another" onClick={() => (setChanging(true), setToOther(true))}>
                <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 4v12M4 10h12" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
                <span className="label">{t.another}</span>
                <small>{others.map((w) => w.name).join(", ")}</small>
              </button>
            )}
            <a className="yc-btn yc-btn--light" href={after} ref={next} onClick={(e) => void goOn(e)}><BtnLabel>{t.next}<Arrow /></BtnLabel></a>
            {problem && <p className="oops" role="alert">{problem}</p>}
          </div>
        ) : (
          <div className="ai-list-box" style={at(4)}>
            <div className="ai-list">
              {PROVIDERS.map((p) => (
                <a key={p.harness} className="ai-row" data-harness={p.harness} href={`#/welcome/sign-in/${p.path}`} onClick={leaveFirst(go)}>
                  <span className="logo"><Mark svg={PROVIDER_MARK[p.provider]} /></span>
                  <span className="ai-t"><b>{p.name}</b>{yes(present(p.harness), present(p.harness) ? t.signedIn : t.lines[p.provider === "claude" ? "claude" : "chatgpt"])}</span>
                  {GO}
                </a>
              ))}
              <button type="button" className="ai-row" data-harness="opencode" ref={opencode} aria-haspopup="dialog" onClick={() => setKeying(true)}>
                {OC_MARK}
                <span className="ai-t"><b>{OPENCODE.name}</b>{ocState === "refused" ? <small className="wrong">{ocLine}</small> : yes(ocState === "present", ocLine)}</span>
                {GO}
              </button>
            </div>
            <p className="ai-skip">
              <a href={after} onClick={leaveFirst(go)}>{t.later}{GO}</a>
              <span>{t.laterWhy}</span>
            </p>
          </div>
        )}
        <p className="trust" style={at(5)}>
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>
          <span>{t.trust}</span>
        </p>
        <p className="ai-note" style={at(6)}>{t.advanced}</p>
      </main>
      <div className="frame m-frame" aria-hidden="true" ref={frame} style={{ "--scale": scale } as React.CSSProperties}>
        <AskDemo lang={lang} />
      </div>
      {about && <About w={t} onClose={() => (setAbout(false), peek.current?.focus())} />}
      {keying && (
        <OpenCodeWindow w={w} lang={lang} client={client} signIn={signIn("opencode")} model={oc?.model ?? null} effort={oc?.effort ?? null}
          onClosed={(isReady) => {
            setKeying(false);
            setRound((r) => r + 1);
            if (isReady || ready.length > 0) (setChanging(false), setToNext(true));
            else opencode.current?.focus();
          }} />
      )}
    </>
  );
}
