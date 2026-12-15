import { type FormEvent, useEffect, useRef, useState } from "react";
import type { Client } from "../../lib/client.ts";
import type { Harness } from "@yourcanvas/protocol/contracts/assistant-engine";
import { defaultIfNone } from "../assistant/assistant.ts";
import { useSignInFlow } from "../sign-in-flow.ts";
import { message } from "../words.ts";
import { PROVIDERS } from "./AiStep.tsx";
import { BrowserPicture, PROVIDER_MARK, type ProviderPage } from "./illustrations.tsx";
import { at } from "./motion.ts";
import { Arrow, Back, BtnLabel, Copy, leaveFirst, useScale } from "./parts.tsx";
import { Mark } from "./placeholders.tsx";
import type { Words } from "./words.ts";
import { codeWords } from "../code-words.ts";
import { useLanguage } from "./language.ts";

export const HARNESS_OF: Record<string, Harness> = Object.fromEntries(PROVIDERS.map((p) => [p.path, p.harness]));

type Dot = "todo" | "now" | "done";

const addressOf = (link: string) => {
  try {
    const u = new URL(link);
    return u.host + u.pathname;
  } catch {
    return "";
  }
};

export function SignInStep({ w, client, harness, go, next: after, locking }: {
  w: Words; client: Client; harness: Harness; go: (hash: string) => void; next: string;
  locking?: () => boolean;
}) {
  const t = w.signIn;
  const [lang] = useLanguage();
  const p = PROVIDERS.find((x) => x.harness === harness)!;
  const claude = p.provider === "claude";
  const s = useSignInFlow(client, harness, () => {});
  const [opened, setOpened] = useState(false);
  const [code, setCode] = useState("");
  const [unset, setUnset] = useState<string>();
  const next = useRef<HTMLAnchorElement>(null);
  const { frame, scale } = useScale();
  const state = s.flow?.state;
  const link = state === "waiting for you" ? s.flow?.link : undefined;
  const ended = state === "refused" || state === "timed out" || state === "cancelled";
  const past = state === "signing in" || state === "done";
  const shown = useRef("");
  if (s.flow?.link) shown.current = addressOf(s.flow.link);

  const leave = useRef(s.leave);
  leave.current = s.leave;
  const locked = useRef(locking);
  locked.current = locking;
  useEffect(() => () => void (locked.current?.() || leave.current()), []);
  useEffect(() => {
    if (state !== "done") return;
    next.current?.focus({ preventScroll: true });
    defaultIfNone(client, harness).catch((error) => setUnset(message(error)));
  }, [state]);

  const dots: [Dot, Dot, Dot] = state === "done" ? ["done", "done", "done"]
    : state === "signing in" ? ["done", "done", "now"]
    : link && opened ? ["done", "now", "todo"]
    : link || ended ? [ended && opened ? "done" : "now", "todo", "todo"]
    : ["now", "todo", "todo"];
  const page: ProviderPage = state === "done" ? (claude ? "code" : "done") : state === "signing in" && claude ? "code" : "ask";
  const open = () => setOpened(true);
  const answer = async (e: FormEvent) => {
    e.preventDefault();
    if (await s.answer(code.trim())) setCode("");
  };

  return (
    <>
      <main className="left sign-in-step m-stagger">
        <Back href="#/welcome/ai" label={w.back} go={go} style={at(0)} onLeave={s.leave} />
        <div className="head" style={at(1)}><span className="plogo"><Mark svg={PROVIDER_MARK[p.provider]} /></span><h1>{t.title(p.name)}</h1></div>
        <ol className="steps" style={at(3)}>
          <li className={dots[0]}>
            <span className="dot" aria-hidden="true" />
            <div className="body">
              <b>{dots[0] === "done" ? t.s1Opened : link ? t.s1Open : t.s1Starting}</b>
              {link && !opened && (
                <div className="extra open-page">
                  <a className="yc-btn yc-btn--light" href={link} target="_blank" rel="noopener noreferrer" onClick={open}><BtnLabel>{t.open}<Arrow /></BtnLabel></a>
                  <Copy text={link} label={t.copyLink} copied={t.copied} className="plain" then={open} />
                </div>
              )}
            </div>
          </li>
          <li className={`${dots[1]}${ended ? " declined" : ""}`}>
            <span className="dot" aria-hidden="true" />
            <div className="body">
              <b>{claude ? t.s2Claude : t.s2Chatgpt}</b>
              <p>{claude ? t.s2SubClaude : t.s2SubChatgpt}</p>
              {dots[1] === "now" && (
                <div className="extra">
                  {claude ? (
                    <form className="paste" onSubmit={answer}>
                      <input value={code} onChange={(e) => setCode(e.target.value)} autoComplete="off" spellCheck={false} placeholder={t.paste} aria-label={t.paste} />
                      <button className="yc-btn yc-btn--light" disabled={s.busy || !code.trim()}><BtnLabel>{t.signIn}</BtnLabel></button>
                    </form>
                  ) : s.flow?.code && (
                    <span className="otp"><span>{s.flow.code}</span><Copy text={s.flow.code} label={t.copy} copied={t.copied} /></span>
                  )}
                  <p className="waitline">{t.waiting}</p>
                </div>
              )}
              {(ended || s.problem) && (
                <div className="oops" role="alert">
                  <p>{state === "cancelled" ? t.cancelled : ended ? (s.flow?.reason ? codeWords(s.flow.reason, lang) : t.tryAgain) : s.problem}</p>
                  {ended && <button type="button" className="plain" onClick={() => (setOpened(false), s.again())}>{t.tryAgain}</button>}
                </div>
              )}
            </div>
          </li>
          <li className={dots[2]}>
            <span className="dot" aria-hidden="true" />
            <div className="body" role="status">
              <b>{t.s3}</b>
              {past && <p>{state === "done" ? t.s3Done(p.name) : t.s3Now}</p>}
              {state === "done" && (
                <span className="badge"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.2l2.3 2.3 4.7-5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>{t.authorized}</span>
              )}
            </div>
          </li>
        </ol>
        {link && opened && (
          <p className="help" style={at(4)}>{t.help} <a href={link} target="_blank" rel="noopener noreferrer">{t.reopen}</a></p>
        )}
        {state === "done" && (
          <div className="after">
            <a className="yc-btn yc-btn--light" href={after} ref={next} onClick={(e) => {
              if (!unset) return leaveFirst(go)(e);
              e.preventDefault();
              defaultIfNone(client, harness).then(() => (setUnset(undefined), go(after)), (error) => setUnset(message(error)));
            }}><BtnLabel>{t.next}<Arrow /></BtnLabel></a>
            {unset && <p className="oops" role="alert">{unset}</p>}
          </div>
        )}
      </main>
      <div className="frame m-frame" aria-hidden="true" ref={frame} style={{ "--scale": scale } as React.CSSProperties}>
        <BrowserPicture provider={p.provider} page={page} address={shown.current} open={shown.current !== ""} words={t} />
      </div>
    </>
  );
}
