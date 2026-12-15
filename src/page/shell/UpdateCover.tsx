import { useEffect, useRef } from "react";
import type { Lang } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { LOGO } from "./icons.ts";
import { stepName } from "./UpdateButton.tsx";
import { coverPercent, type View } from "./update-steps.ts";
import { megabytes, WORDS } from "./update-words.ts";
import type { Update } from "./use-update.ts";

export function UpdateCover({ lang, update }: { lang: Lang; update: Update }) {
  const v = update.view;
  if (v?.kind === "back") {
    const now = { id: "putBack" as const, at: "now" as const, blocks: true };
    const run = { what: "home" as const, version: v.version, steps: [now], now, blocking: true, have: 0, total: 0 };
    return <Cover lang={lang} v={v.failed ? { kind: "cover failed", run, version: v.version, stands: { kind: "failed" }, takeover: false } : { kind: "cover", run }} update={update} back={v.version} />;
  }
  if (v?.kind !== "cover" && v?.kind !== "cover failed") return null;
  return <Cover lang={lang} v={v} update={update} />;
}

function Cover({ lang, v, update, back }: { lang: Lang; v: Extract<View, { kind: "cover" | "cover failed" }>; update: Update; back?: string }) {
  const w = WORDS[lang];
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (node && !node.open) node.showModal?.();
    return () => {
      if (node?.open) node.close();
    };
  }, []);
  const failed = v.kind === "cover failed";
  const run = v.run;
  const home = run.what === "home";
  const p = coverPercent(run);
  return (
    <dialog ref={ref} className="update-cover yc-base" aria-labelledby="uc-t" onCancel={(e) => e.preventDefault()}>
      <span className="yc-logo uc-logo" role="img" aria-label="Your Canvas"><Mark svg={LOGO} /><span aria-hidden="true">Your <b>Canvas</b></span></span>
      <div className="uc-card">
        <h2 id="uc-t">{back ? w.backTitle.replace("{version}", back) : failed ? w.failedTitle : home ? w.homeFinishing : w.finishing}</h2>
        <p className="uc-lead">{back ? (failed ? w.backFailed : w.finishingLead) : failed ? w.switchFailed : home ? w.homeFinishingLead : w.finishingLead}</p>
        <div className={`uc-bar${failed ? " faded" : ""}`} role="progressbar" aria-label={w.bar} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p}>
          <span style={{ width: `${p}%` }} />
        </div>
        <ol className="uc-steps">
          {run.steps.map((s) => {
            const now = s.at === "now";
            const at = now && failed ? "stop" : s.at;
            return (
              <li key={s.id} className={at} aria-current={now ? "step" : undefined}>
                <span className="dot" aria-hidden="true">{at === "stop" ? "!" : null}</span>
                <div className="body">
                  <b>{stepName(w, s)}</b>
                  {now && (failed ? <p>{back ? w.backFailed : w.switchStopped}</p> : s.id === "switch" || s.id === "putBack" ? <p>{w.switchSub}</p> : null)}
                </div>
                {s.bytes ? <span className="z">{w.mb.replace("{n}", megabytes(s.bytes, lang))}</span> : null}
              </li>
            );
          })}
        </ol>
        <p className="yc-sr-only" role="status">{failed ? (back ? w.backFailed : w.switchStopped) : stepName(w, run.now)}</p>
        {failed && (
          <div className="uc-actions">
            <button type="button" className="uc-p" onClick={update.back}>{w.back}</button>
            {!back && <button type="button" className="uc-q" onClick={update.start}>{w.again}</button>}
          </div>
        )}
      </div>
    </dialog>
  );
}
