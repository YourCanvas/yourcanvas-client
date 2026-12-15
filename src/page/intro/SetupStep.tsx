import { useEffect } from "react";
import { STAGES } from "../../lib/setup-stages.ts";
import type { SetupState } from "../../lib/connect.ts";
import type { Lang } from "./language.ts";
import { at } from "./motion.ts";
import { BtnLabel } from "./parts.tsx";
import { megabytes, setupWords } from "./setup-words.ts";

const SHOWN_MS = 1200;

export function SetupStep({ lang, setup, paired, onAgain, go, next }: {
  lang: Lang; setup: SetupState | undefined; paired: boolean; onAgain: () => void;
  go: (hash: string, o?: { replace?: boolean }) => void;
  next: string;
}) {
  const w = setupWords(lang, setup?.linux === true);
  const under = setup && setup.kind !== "none" && setup.kind !== "possible" ? setup : undefined;
  useEffect(() => {
    if (paired) {
      const shown = setTimeout(() => go(next, { replace: true }), SHOWN_MS);
      return () => clearTimeout(shown);
    }
    if (setup && !under) go(next, { replace: true });
  }, [paired, setup?.kind]);

  const stage = under?.stage;
  const percent = Math.round((paired ? 1 : under?.progress ?? 0) * 100);
  return (
    <main className="pair-step setup-step">
      <section className="pairing solid-card yc-trusted m-stagger" aria-labelledby="setup-title">
        <h1 id="setup-title" style={at(0)}>{w.title}</h1>
        <p className="pair-lead" style={at(1)}>{paired ? w.done : w.lead}</p>
        {setup?.windows && !paired && <p className="pair-lead" style={at(1)}>{w.permission}</p>}
        <div className="setup-bar" role="progressbar" aria-label={w.bar} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} style={at(2)}>
          <span style={{ transform: `translateX(${percent - 100}%)` }} />
        </div>
        <ol className="steps" style={at(3)}>
          {STAGES.map((s, i) => {
            const now = stage === s && !paired && under?.kind !== "done";
            const done = paired || under?.kind === "done" || (stage !== undefined && i < STAGES.indexOf(stage));
            const name = s === "fetch" ? w.stages.fetch(megabytes(under?.download ?? 0, lang)) : w.stages[s];
            return (
              <li key={s} className={done ? "done" : now ? (under?.kind === "failed" ? "stopped" : "now") : "todo"} aria-current={now ? "step" : undefined}>
                <span className="dot" aria-hidden="true" />
                <div className="body">
                  <b>{name}</b>
                  {now && s === "fetch" && under && under.kind === "running" && <p>{w.of(megabytes(under.fetched, lang), megabytes(under.download, lang))}</p>}
                  {now && under?.kind === "failed" && <p className="oops" role="alert">{under.need === "root" ? w.root : under.need === "restart" ? w.restart : under.need === "otherLinux" ? w.otherLinux : w.failed[s]}</p>}
                  {now && under?.kind === "failed" && under.need === "root" && <pre className="setup-root">{under.commands?.join("\n")}</pre>}
                </div>
              </li>
            );
          })}
        </ol>
        {under?.kind === "failed" && !paired && (
          <button type="button" className="yc-btn yc-btn--light" onClick={onAgain} style={at(4)}><BtnLabel>{w.again}</BtnLabel></button>
        )}
      </section>
    </main>
  );
}
