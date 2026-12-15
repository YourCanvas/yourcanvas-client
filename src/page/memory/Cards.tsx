import { useState } from "react";
import type { InstructionsLine, MemoryChange } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { MemoryCardNow, RememberedNow } from "../../lib/types.ts";
import { useLanguage } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { useLive } from "../live.tsx";
import { UI_ICON } from "../shell/icons.ts";
import { message } from "../words.ts";
import { cardScope } from "./memory.ts";
import { type MemoryWords, memoryWords } from "./words.ts";

type LineMark = InstructionsLine["mark"];

function Diff({ w, lines, label, dim }: { w: MemoryWords; lines: { mark: LineMark; line: string; gone?: boolean }[]; label: string; dim?: boolean }) {
  return (
    <ol className={`mem-diff${dim ? " mem-dim" : ""}`} aria-label={label}>
      {lines.map((l, i) => (
        <li key={i} className={l.mark === "-" ? "mem-out" : l.mark === "+" ? "mem-in" : undefined}>
          {l.mark !== " " && <span className="mem-m" aria-hidden="true">{l.mark === "-" ? "−" : "+"}</span>}
          <span className={`mem-l${l.gone ? " mem-gone" : ""}`}>
            {l.mark !== " " && <span className="yc-sr-only">{l.mark === "-" ? w.removedLine : w.addedLine}, </span>}{l.line}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Changes({ w, changes, dim }: { w: MemoryWords; changes: MemoryChange[]; dim: boolean }) {
  const names = useLive();
  return <>{changes.map((c, i) => {
    if ("add" in c) {
      return [<p key={`s${i}`} className="mem-scope">{cardScope(w, c.scope, names, c.account)}</p>,
        <Diff key={i} w={w} label={w.memory} dim={dim} lines={[{ mark: "+", line: c.add }]} />];
    }
    const was = { mark: "-" as const, line: c.was ?? w.goneFact, gone: c.was === null };
    return <Diff key={i} w={w} label={w.memory} dim={dim} lines={"change" in c ? [was, { mark: "+", line: c.text }] : [was]} />;
  })}</>;
}

export function MemoryCard({ id, of, now, from }: { id: number; of: "instructions" | "memory"; now: MemoryCardNow; from?: string }) {
  const [lang] = useLanguage();
  const w = memoryWords(lang);
  const { client, refresh } = useLive();
  const [busy, setBusy] = useState<"yes" | "no">();
  const [problem, setProblem] = useState<string>();
  if (now.state !== "waiting") {
    const said = now.state === "accepted" ? (of === "instructions" ? w.acceptedInstr : w.acceptedMem) : now.state === "declined" ? w.declined : w.replaced;
    return <p className="end mem-settled">{said}</p>;
  }
  const title = of === "instructions" ? w.cardInstr : now.changes?.every((c) => "add" in c) ? w.cardAdd : w.cardMem;
  const answer = (how: "yes" | "no") => {
    setBusy(how);
    setProblem(undefined);
    client.assistant(how === "yes" ? "memory.accept" : "memory.decline", { id })
      .catch((error) => setProblem(message(error, lang)))
      .finally(() => (setBusy(undefined), refresh()));
  };
  return (
    <section className="asked-card yc-trusted mem-card" role="group" aria-label={title}>
      <h3>{title}</h3>
      {from && <p className="mem-from">{from}</p>}
      {now.lines && <Diff w={w} label={w.instructions} dim={now.stale} lines={now.lines} />}
      {now.changes && <Changes w={w} changes={now.changes} dim={now.stale} />}
      {problem && <p className="wrong" role="alert">{problem}</p>}
      {now.stale
        ? <>
          <p className="mem-stale" role="status">{of === "instructions" ? w.staleInstr : w.staleMem}</p>
          <div className="yc-actions"><button type="button" className="yc-button" disabled={busy !== undefined} onClick={() => answer("no")}>{w.dismiss}</button></div>
        </>
        : <>
          <p className="yc-fine">{w.fine}</p>
          <div className="yc-actions">
            <button type="button" className="yc-button" disabled={busy !== undefined} onClick={() => answer("no")}>{busy === "no" ? w.declining : w.decline}</button>
            <button type="button" className="yc-button yc-button--primary" disabled={busy !== undefined} onClick={() => answer("yes")}>{busy === "yes" ? w.accepting : w.accept}</button>
          </div>
        </>}
    </section>
  );
}

export function RememberedLine({ fact, now }: { fact: number; now?: RememberedNow }) {
  const [lang] = useLanguage();
  const w = memoryWords(lang);
  const { client, refresh } = useLive();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  if (!now) return null;
  if (now.remembered === "gone") return <p className="end mem-settled">{w.notKept}</p>;
  const undo = () => {
    setBusy(true);
    setProblem(undefined);
    client.assistant("memory.undo", { id: fact }).catch((error) => setProblem(message(error, lang))).finally(() => (setBusy(false), refresh()));
  };
  return (
    <div className="mem-kept" role="group" aria-label={now.remembered === "kept" ? w.kept : w.changedSince}>
      <span className="mem-ok"><Mark svg={UI_ICON.saved} /></span>
      <span className="mem-kept-text">
        {now.remembered === "kept" ? w.kept : w.changedSince}<br /><q>{now.text}</q>
        {problem && <span className="wrong" role="alert"><br />{problem}</span>}
      </span>
      {now.remembered === "kept" && <button type="button" className="yc-button yc-button--small" disabled={busy} onClick={undo}>{busy ? w.undoing : w.undo}</button>}
    </div>
  );
}
