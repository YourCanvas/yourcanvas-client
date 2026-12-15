import { type FormEvent, useId, useState } from "react";
import type { Fact, FactScope, MemoryUses } from "@yourcanvas/protocol/contracts/assistant-engine";
import { chars, COUNT_FROM, FACT_CHARS, INSTRUCTIONS_CHARS } from "@yourcanvas/protocol/memory";
import { localDate, saveFile } from "../canvas/canvas-file.ts";
import { Dialog } from "../components/Dialog.tsx";
import { Page } from "../components/Page.tsx";
import { RowSwitch } from "../components/Setting.tsx";
import { useLanguage } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { useLive } from "../live.tsx";
import { UI_ICON } from "../shell/icons.ts";
import { FrontDoorError } from "../../lib/errors.ts";
import { ago, capital, message } from "../words.ts";
import { settingsWords } from "../settings/words.ts";
import { MemoryCard } from "./Cards.tsx";
import { accountLabel, factLine } from "./memory.ts";
import { useInstructions, useMemory } from "./use.ts";
import { type MemoryWords, memoryWords } from "./words.ts";

export function MemoryPart() {
  const [lang] = useLanguage();
  const w = memoryWords(lang);
  const list = useMemory();
  const waiting = list.data?.waiting ?? [];
  return (
    <Page title={settingsWords(lang).parts.memory} className="memory-part">
      {list.error && <p className="wrong yc-pg-quiet" role="alert">{list.error}</p>}
      {waiting.length > 0 && (
        <section className="hcards" aria-labelledby="mem-pending">
          <div className="mem-headrow"><h2 className="hcards-head" id="mem-pending">{w.pending}</h2><small>{waiting.length}</small></div>
          <div className="mem-pending">
            {waiting.map((p) => (
              <MemoryCard key={p.id} id={p.id} of={p.kind} now={{ state: "waiting", stale: p.stale, lines: p.lines, changes: p.changes }}
                from={w.fromChat(p.conversation.title ?? w.newChat, capital(ago(p.at, undefined, lang)))} />
            ))}
          </div>
        </section>
      )}
      <InstructionsBox w={w} already={list.error} />
      {list.data && <Uses w={w} uses={list.data.uses} />}
      {list.data && <Facts w={w} facts={list.data.facts} />}
    </Page>
  );
}

function InstructionsBox({ w, already }: { w: MemoryWords; already?: string }) {
  const { client, refresh } = useLive();
  const read = useInstructions();
  const [draft, setDraft] = useState<{ text: string; base: string }>();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<{ text: string; wrong: boolean }>();
  const now = read.data?.text ?? "";
  const shown = draft?.text ?? now;
  const left = INSTRUCTIONS_CHARS - chars(shown);
  const save = async () => {
    if (!draft) return;
    setBusy(true);
    setSaid(undefined);
    try {
      await client.assistant("instructions.set", draft);
      setDraft(undefined);
      setSaid({ text: w.saved, wrong: false });
    } catch (error) {
      if (error instanceof FrontDoorError && error.coded?.code === "instructions changed") setDraft(undefined);
      setSaid({ text: message(error), wrong: true });
    } finally {
      setBusy(false);
      read.reload();
      refresh();
    }
  };
  return (
    <section className="hcards" aria-labelledby="mem-instructions">
      <h2 className="hcards-head" id="mem-instructions">{w.instructions}</h2>
      <div className="hcards-list mem-box">
        <textarea className="yc-input mem-text" rows={5} spellCheck aria-labelledby="mem-instructions" aria-describedby="mem-note" placeholder={w.placeholder}
          value={shown} disabled={!read.data || busy} onChange={(e) => (setDraft({ text: e.target.value, base: draft?.base ?? now }), setSaid(undefined))} />
        <div className="mem-foot">
          <p className="s-note" id="mem-note">{left <= COUNT_FROM ? <span className={left < 0 ? "wrong" : undefined}>{w.left(left)} </span> : null}{w.note}</p>
          <button type="button" className="yc-button yc-button--primary yc-button--small" disabled={busy || !draft || draft.text === draft.base || left < 0} onClick={() => void save()}>
            {busy ? w.saving : w.save}
          </button>
        </div>
        {read.error && read.error !== already && <p className="wrong" role="alert">{read.error}</p>}
        {said && <p className={`s-note mem-said${said.wrong ? " wrong" : ""}`} role={said.wrong ? "alert" : "status"}>{said.text}</p>}
      </div>
    </section>
  );
}

function Uses({ w, uses }: { w: MemoryWords; uses: MemoryUses }) {
  const { client, refresh } = useLive();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const flip = (what: keyof MemoryUses, kind: "oneQuestion" | "agentRun", on: boolean) => {
    setBusy(true);
    setProblem(undefined);
    client.assistant("memory.uses", { [what]: { [kind]: on } }).catch((error) => setProblem(message(error))).finally(() => (setBusy(false), refresh()));
  };
  const row = (kind: "oneQuestion" | "agentRun", name: string, sub: string) => (
    <div className="yc-sheet-row arow mem-uses-row">
      <div className="yc-sheet-text"><span className="yc-sheet-name" id={`mem-${kind}`}>{name}</span><span className="yc-sheet-sub">{sub}</span></div>
      <div className="mem-pair" role="group" aria-labelledby={`mem-${kind}`}>
        {(["instructions", "memory"] as const).map((what) => (
          <span key={what} className="mem-sw">
            <RowSwitch label={`${what === "instructions" ? w.instr : w.mem}, ${name}`} checked={uses[what][kind]} disabled={busy} onChange={(on) => flip(what, kind, on)} />
            <span aria-hidden="true">{what === "instructions" ? w.instr : w.mem}</span>
          </span>
        ))}
      </div>
    </div>
  );
  return (
    <section className="hcards mem-uses" aria-labelledby="mem-uses">
      <h2 className="hcards-head" id="mem-uses">{w.uses}</h2>
      <div className="yc-sheet arows">
        {row("oneQuestion", w.once, w.onceSub)}
        {row("agentRun", w.steps, w.stepsSub)}
      </div>
      {problem && <p className="wrong sheet-note" role="alert">{problem}</p>}
      <p className="mem-uses-note">{w.usesNote}</p>
    </section>
  );
}

function Facts({ w, facts }: { w: MemoryWords; facts: Fact[] }) {
  const live = useLive();
  const { client, refresh } = live;
  const [lang] = useLanguage();
  const [editing, setEditing] = useState<number | "new">();
  const [clearing, setClearing] = useState(false);
  const [busy, setBusy] = useState<number>();
  const [problem, setProblem] = useState<string>();
  const act = (fact: number, work: () => Promise<unknown>) => {
    setBusy(fact);
    setProblem(undefined);
    work().catch((error) => setProblem(message(error))).finally(() => (setBusy(undefined), refresh()));
  };
  const exportAll = () => act(-1, async () => {
    const { file } = await client.assistant<{ file: unknown }>("memory.export");
    await saveFile(w.fileName(localDate()), file);
  });
  return (
    <section className="hcards" aria-labelledby="mem-facts">
      <div className="mem-headrow"><h2 className="hcards-head" id="mem-facts">{w.memory}</h2>{facts.length > 0 && <small>{w.facts(facts.length)}</small>}</div>
      <div className="hcards-list">
        {facts.length === 0 && editing !== "new" && <p className="mem-none">{w.noFacts}</p>}
        {(facts.length > 0 || editing === "new") && (
          <ul className="mem-facts">
            {facts.map((f) => editing === f.id
              ? <li key={f.id} className="mem-fact mem-editing"><FactForm w={w} fact={f} onDone={() => setEditing(undefined)} /></li>
              : (
                <li key={f.id} className="mem-fact">
                  <div className="mem-fact-text"><b>{f.text}</b><span>{factLine(w, f, live)}</span></div>
                  <button type="button" className="mem-icon" aria-pressed={f.pinned} aria-label={f.pinned ? w.unpin : w.pin} title={f.pinned ? w.unpin : w.pin} disabled={busy === f.id}
                    onClick={() => act(f.id, () => client.assistant("memory.edit", { id: f.id, pinned: !f.pinned }))}><Mark svg={UI_ICON.pin} /></button>
                  <button type="button" className="mem-icon" aria-label={w.edit} title={w.edit} onClick={() => setEditing(f.id)}><Mark svg={UI_ICON.change} /></button>
                  <button type="button" className="mem-icon" aria-label={w.forget} title={w.forget} disabled={busy === f.id}
                    onClick={() => act(f.id, () => client.assistant("memory.remove", { id: f.id }))}><Mark svg={UI_ICON.remove} /></button>
                </li>
              ))}
            {editing === "new" && <li className="mem-fact mem-editing"><FactForm w={w} onDone={() => setEditing(undefined)} /></li>}
          </ul>
        )}
      </div>
      {problem && <p className="wrong sheet-note" role="alert">{problem}</p>}
      <div className="mem-memfoot">
        <button type="button" className="yc-button yc-button--small" disabled={editing === "new"} onClick={() => setEditing("new")}>{w.add}</button>
        <button type="button" className="yc-link" disabled={busy === -1} onClick={exportAll}>{w.export}</button>
        {facts.length > 0 && <button type="button" className="yc-link mem-danger" onClick={() => setClearing(true)}>{w.clear}</button>}
      </div>
      {clearing && <ClearDialog w={w} count={facts.length} lang={lang} onClose={() => setClearing(false)} />}
    </section>
  );
}

function FactForm({ w, fact, onDone }: { w: MemoryWords; fact?: Fact; onDone: () => void }) {
  const { client, refresh, accounts, packages } = useLive();
  const ids = useId();
  const [text, setText] = useState(fact?.text ?? "");
  const [scope, setScope] = useState(fact && fact.scope !== "everywhere" ? fact.scope.account : "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const listed = accounts.map((a) => ({ id: a.id, label: accountLabel(a.id, accounts, packages)! }));
  if (scope && !listed.some((a) => a.id === scope)) listed.push({ id: scope, label: fact?.account ? accountLabel(scope, accounts, packages, fact.account)! : w.removedAccount });
  const left = FACT_CHARS - chars(text);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setProblem(undefined);
    const beforeScope = fact ? (fact.scope === "everywhere" ? "" : fact.scope.account) : "";
    const where: FactScope = scope ? { account: scope } : "everywhere";
    try {
      if (fact) await client.assistant("memory.edit", { id: fact.id, text: text.trim(), ...(scope !== beforeScope ? { scope: where } : {}) });
      else await client.assistant("memory.add", { text: text.trim(), scope: where });
      onDone();
    } catch (error) {
      setProblem(message(error));
    } finally {
      setBusy(false);
      refresh();
    }
  };
  return (
    <form className="mem-form" onSubmit={(e) => void save(e)}>
      <label className="yc-field"><span className="yc-field-label">{w.fact}</span>
        <input className="yc-input" value={text} onChange={(e) => setText(e.target.value)} autoFocus spellCheck aria-describedby={left <= COUNT_FROM ? `${ids}-left` : undefined} /></label>
      {left <= COUNT_FROM && <p className={`s-note${left < 0 ? " wrong" : ""}`} id={`${ids}-left`}>{w.left(left)}</p>}
      <label className="yc-field"><span className="yc-field-label">{w.whereUsed}</span>
        <select className="yc-select" value={scope} onChange={(e) => setScope(e.target.value)}>
          <option value="">{w.anywhere}</option>
          {listed.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
        </select></label>
      {problem && <p className="wrong" role="alert">{problem}</p>}
      <div className="yc-actions">
        <button type="button" className="yc-button" onClick={onDone}>{w.cancel}</button>
        <button className="yc-button yc-button--primary" disabled={busy || !text.trim() || left < 0 || (fact && text.trim() === fact.text && scope === (fact.scope === "everywhere" ? "" : fact.scope.account))}>
          {busy ? w.saving : w.save}
        </button>
      </div>
    </form>
  );
}

function ClearDialog({ w, count, lang, onClose }: { w: MemoryWords; count: number; lang: string; onClose: () => void }) {
  const { client, refresh } = useLive();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const clear = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      await client.assistant("memory.clear");
      onClose();
    } catch (error) {
      setProblem(message(error));
      setBusy(false);
    } finally {
      refresh();
    }
  };
  return (
    <Dialog title={w.clearTitle} onClose={onClose} actions={<>
      <button type="button" className="yc-button" data-autofocus onClick={onClose}>{w.keep}</button>
      <button type="button" className="yc-button yc-button--primary" disabled={busy} onClick={() => void clear()}>{busy ? w.clearing : w.clear}</button>
    </>}>
      <p lang={lang}>{w.clearText(count)}</p>
      {problem && <p className="wrong" role="alert">{problem}</p>}
    </Dialog>
  );
}
