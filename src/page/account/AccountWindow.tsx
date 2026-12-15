import { type MouseEvent, useEffect, useRef, useState } from "react";
import type { Lang } from "../intro/language.ts";
import { reducedMotion } from "../intro/motion.ts";
import { Mark } from "../intro/placeholders.tsx";
import type { Asked } from "../ideas/likes.ts";
import { UI_ICON } from "../shell/icons.ts";
import { saidOf, useAccount, Waiting } from "./Account.tsx";
import { accountWords, calmLine } from "./words.ts";

const OUT_MS = 180;

export function AccountWindow({ lang, asked, onDone }: { lang: Lang; asked: Asked; onDone: (signedIn: boolean) => void }) {
  const w = accountWords(lang);
  const ww = w.window;
  const read = useAccount(true);
  const { account, readProblem, refused, busy } = read;
  const box = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [leaving, setLeaving] = useState(false);
  const ended = useRef(false);
  // Told to a screen reader: the shell's live region is outside this modal, so inert while it shows; its own instead.
  const [told, setTold] = useState("");

  useEffect(() => {
    if (box.current && !box.current.open) box.current.showModal();
    heading.current?.focus({ preventScroll: true });
    return () => void (box.current?.open && box.current.close());
  }, []);

  const close = (signedIn: boolean) => {
    if (ended.current) return;
    ended.current = true;
    const done = () => (box.current?.close(), onDone(signedIn));
    if (reducedMotion()) return done();
    setLeaving(true);
    setTimeout(done, OUT_MS);
  };

  const state = account?.state;
  useEffect(() => {
    if (state === "signed in") close(true);
  }, [state]);

  const seen = useRef(state);
  useEffect(() => {
    if (seen.current === state) return;
    const before = seen.current;
    seen.current = state;
    if (!account || before === undefined || state === "signed in") return;
    setTold(state === "waiting for you" ? w.told.waiting : calmLine(w, account, lang)?.title ?? w.told.out);
    const lost = document.activeElement === document.body || document.activeElement === null;
    if (lost) box.current?.querySelector<HTMLElement>("[data-main]")?.focus();
  }, [state]);

  const beside = (e: MouseEvent<HTMLDialogElement>) => {
    if (e.target !== box.current) return false;
    const r = box.current.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  const line = account && calmLine(w, account, lang);
  const problem = refused !== undefined ? saidOf(w, refused, lang) : readProblem !== undefined ? saidOf(w, readProblem, lang) : undefined;
  const said = problem && <p className="acc-said" role="alert"><span lang={problem.en ? "en" : undefined}>{problem.text}</span></p>;
  const waiting = account?.state === "waiting for you";
  return (
    <dialog ref={box} className={`acc${leaving ? " out" : ""}`} data-look="dark" aria-labelledby="acc-h"
      onCancel={(e) => (e.preventDefault(), close(false))} onClick={(e) => beside(e) && close(false)}>
      <button type="button" className="x" onClick={() => close(false)}>
        <Mark svg={UI_ICON.close} /><span className="yc-sr-only">{ww.close}</span>
      </button>
      <p className="why">
        <span className={asked.kind === "like" ? "mark heart" : "mark"}><Mark svg={asked.kind === "like" ? UI_ICON.heartFull : UI_ICON.flag} /></span>
        <span>{ww.did[asked.kind](asked.name)}</span>
      </p>
      <h2 id="acc-h" ref={heading} tabIndex={-1}>{ww.head[asked.kind]}</h2>
      <p className="lead">{ww.lead[asked.kind]}</p>
      {line && (
        <div className="acc-line">
          <Mark svg={UI_ICON.warn} />
          <p><b lang={line.en ? "en" : undefined}>{line.title}</b>{line.sub && <span>{line.sub}</span>}</p>
        </div>
      )}
      {waiting
        ? <Waiting w={w} lang={lang} account={account} read={read} said={said} />
        : <>
          {!account && readProblem === undefined && <p className="road">{w.looking}</p>}
          {said}
          <div className="acts">
            <button type="button" className="later" onClick={() => close(false)}>{ww.later}</button>
            <button type="button" className="yc-btn yc-btn--light" data-main onClick={read.start} disabled={busy !== undefined || !account && readProblem === undefined}>
              <span className="yc-btn__label"><span>{busy === "start" ? w.oneMoment : w.signIn}</span><span aria-hidden="true">{busy === "start" ? w.oneMoment : w.signIn}</span></span>
            </button>
          </div>
        </>}
      <div className="yc-sr-only" role="status" aria-live="polite" aria-atomic="true">{told}</div>
    </dialog>
  );
}
