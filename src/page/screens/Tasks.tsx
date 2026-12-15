import { useEffect, useState } from "react";
import type { Action as RunAction, Assistant, Harness, Result } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { DefaultAssistant, Flow, Run, Task, TaskRead, TaskSummary } from "../../lib/types.ts";
import { notFound } from "../../lib/errors.ts";
import { answering, assistantLine, choiceOf, clock, defaultOf, given, HARNESSES, runNotes } from "../assistant/assistant.ts";
import { AssistantRows, Row, Segments } from "../assistant/Rows.tsx";
import { ASSISTANT_WORDS } from "../assistant/words.ts";
import { type Lang, useLanguage } from "../intro/language.ts";
import { SignInDialog } from "./Assistant.tsx";
import { ChatText } from "../components/ChatText.tsx";
import { Switch } from "../components/controls.tsx";
import { Dialog } from "../components/Dialog.tsx";
import { RunResult } from "../components/RunResult.tsx";
import { StepChain, useFlowConsent } from "../components/Steps.tsx";
import { Page, Sheet, SheetRow } from "../components/Page.tsx";
import { OpenRow, Rows, RowSwitch } from "../components/Setting.tsx";
import { Mark } from "../intro/placeholders.tsx";
import { outcomeShort, settingsWords } from "../settings/words.ts";
import { UI_ICON } from "../shell/icons.ts";
import { useLibrary } from "../library/useLibrary.ts";
import { LIBRARY_WORDS } from "../library/words.ts";
import { useLive, useRead } from "../live.tsx";
import { sameFlows, stepsOf, waitingApproval } from "../steps.ts";
import { ago, HARNESS_NAMES, message, outcomeWords, outcomeWrong, schedule, when } from "../words.ts";
import { runKind } from "../memory/memory.ts";
import { useInstructions } from "../memory/use.ts";
import { memoryWords } from "../memory/words.ts";
import type { Personal } from "@yourcanvas/protocol/memory";

const taskLink = (name: string) => `#/tasks/${encodeURIComponent(name)}`;
const QUIET: string[] = ["done", "nothing new", "first look"];

const newTask = (timeZone: string) => JSON.stringify({
  name: "",
  kind: "fixed run",
  what: { steps: [{ id: "first", account: "", operation: "" }] },
  accounts: [""],
  when: { rrule: "FREQ=DAILY;BYHOUR=7;BYMINUTE=30", timeZone },
}, null, 2);

function TaskText({ task, flows: before = [], onClose, onSaved }: { task?: Task; flows?: Flow[]; onClose: () => void; onSaved: (name: string) => void }) {
  const { client, refresh, zone } = useLive();
  const [lang] = useLanguage();
  const sw = settingsWords(lang), w = sw.task;
  const { ask, consent } = useFlowConsent(lang);
  const [text, setText] = useState(() => (task ? JSON.stringify(task, null, 2) : newTask(zone)));
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setProblem(undefined);
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return setProblem(w.notJson);
    }
    if (task && (parsed as { name?: unknown })?.name !== task.name) return setProblem(w.sameName(task.name));
    setBusy(true);
    try {
      const read = () => client.assistant<{ flows: Flow[] }>("task.flows", { task: parsed }).then((r) => r.flows);
      const flows = await read();
      const send = (shown: Flow[]) => client.assistant<{ name: string }>(task ? "task.edit" : "task.add", { task: parsed, ...(shown.length ? { flows: shown } : {}) });
      const done = (saved: unknown) => (refresh(), onSaved((saved as { name: string }).name));
      if (flows.length && task && sameFlows(flows, before)) done(await send(flows));
      else await ask({ flows, read, send, done, accept: "save" });
    } catch (error) {
      setProblem(message(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog title={task ? w.editTitle(task.name) : sw.tasks.add} className="wide" onClose={onClose} closeLabel={ASSISTANT_WORDS[lang].close}
      actions={<>
        <button type="button" className="yc-button" onClick={onClose}>{w.cancel}</button>
        <button type="button" className="yc-button yc-button--primary" disabled={busy} onClick={save}>{busy ? w.saving : w.save}</button>
      </>}>
      <p className="yc-fine">{w.textLead}</p>
      <textarea className="yc-input text" aria-label={w.text} spellCheck={false} rows={16} value={text} onChange={(e) => setText(e.target.value)} data-autofocus />
      {problem && <p className="yc-field-error" role="alert">{problem}</p>}
      {consent}
    </Dialog>
  );
}

const LookAtIt = ({ action, label }: { action: Pick<RunAction, "id">; label: string }) => <a className="yc-button yc-button--small" href={`#/approvals/${encodeURIComponent(action.id)}`}>{label}</a>;

const hasAiStep = (task: { what: unknown }) =>
  ((task.what as { steps?: unknown } | null)?.steps as Array<{ list?: { ai?: unknown } }> | undefined)?.some((s) => s?.list?.ai !== undefined) ?? false;

export function Tasks() {
  const { client, refresh } = useLive();
  const [lang] = useLanguage();
  const w = settingsWords(lang);
  const { data, error } = useRead((c) => c.assistant<{ tasks: TaskSummary[] }>("task.list"), [], ["tasks", "library", "actions", "queue", "assistant"]);
  const library = useLibrary();
  const [adding, setAdding] = useState(false);
  const [turned, setTurned] = useState<Record<string, boolean>>({});
  const [refused, setRefused] = useState<Record<string, string>>({});
  useEffect(() => setTurned({}), [data]);
  const turn = async (name: string, on: boolean) => {
    setRefused(({ [name]: _, ...rest }) => rest);
    setTurned((t) => ({ ...t, [name]: on }));
    try {
      await client.assistant(on ? "task.on" : "task.off", { name });
    } catch (e) {
      setTurned(({ [name]: _, ...rest }) => rest);
      setRefused((r) => ({ ...r, [name]: message(e) }));
    } finally {
      refresh();
      library.again();
    }
  };
  return (
    <Page title={w.parts.tasks} className="tasks-part" end={<button type="button" className="yc-button s-act" onClick={() => setAdding(true)}><Mark svg={UI_ICON.plus} />{w.tasks.add}</button>}>
      {error && <p className="wrong yc-pg-quiet" role="alert">{error}</p>}
      {data && data.tasks.length === 0 && <p className="yc-pg-quiet">{w.tasks.none}</p>}
      {data && data.tasks.length > 0 && (
        <Rows>
          {data.tasks.map((t, i) => {
            const waits = t.waiting?.for === "approval" ? { id: t.waiting.action } : undefined;
            const ai = t.ai ?? t.kind !== "fixed run";
            const shelf = t.paused === "on no canvas" ? (library.tiles?.filter((x) => x.task?.name === t.name) ?? []) : undefined;
            const on = turned[t.name] ?? t.on;
            const no = refused[t.name];
            const last = waits ? <b className="waits">{w.tasks.waits}</b>
              : shelf ? w.tasks.paused
              : t.running !== null ? <span>{w.tasks.running}</span>
              : t.last && !QUIET.includes(t.last.outcome.kind) && <span className={outcomeWrong(t.last.outcome) ? "wrong" : undefined}>{outcomeShort(t.last.outcome, lang)}</span>;
            return (
              <OpenRow key={t.name} href={taskLink(t.name)} name={t.name} nameId={`task-${i}`} dim={!on}
                chip={ai && <span className="s-chip" data-plain title={w.tasks.usesAi}><span aria-hidden="true">{w.tasks.ai}</span><span className="yc-sr-only">{w.tasks.usesAi}</span></span>}
                sub={no ? no : <>{schedule(t.when, lang)}{last && <> · {last}</>}</>} wrong={no !== undefined}
                end={<>
                  {waits && <LookAtIt action={waits} label={w.tasks.lookAtIt} />}
                  {shelf
                    ? <a className="s-chip" data-plain href={shelf.length === 1 ? `#/library/widget/${shelf[0]!.id}` : "#/library"}>{w.tasks.inLibrary}</a>
                    : <RowSwitch labelledBy={`task-${i}`} checked={on} disabled={turned[t.name] !== undefined} onChange={(next) => void turn(t.name, next)} />}
                </>} />
            );
          })}
        </Rows>
      )}
      {adding && <TaskText onClose={() => setAdding(false)} onSaved={(name) => (setAdding(false), (location.hash = taskLink(name)))} />}
    </Page>
  );
}

export function TaskScreen({ name }: { name: string }) {
  const { client, accounts, operations, actions, refresh } = useLive();
  const [lang] = useLanguage();
  const sw = settingsWords(lang), w = sw.task;
  const task = useRead((c) => c.assistant<TaskRead>("task.get", { name }), [name], [`task:${name}`, "library", "actions", "queue", "assistant"]);
  const runs = useRead((c) => c.assistant<{ runs: Run[]; more: boolean }>("run.list", { task: name, limit: 10 }), [name], [`task:${name}`, "actions"]);
  const none = (error: unknown) => (notFound(error) ? null : Promise.reject(error));
  const result = useRead((c) => c.assistant<Result>("result.get", { task: name }).catch(none), [name], [`task:${name}`]);
  const notes = useRead((c) => c.assistant<{ text: string }>("notes.get", { task: name }).catch(none), [name], [`task:${name}`]);
  const [open, setOpen] = useState<number>();
  const [editing, setEditing] = useState(false);
  const [running, setRunning] = useState(false);
  const [problem, setProblem] = useState<string>();
  const log = useRead((c) => (open === undefined ? Promise.resolve(null) : c.assistant<{ lines: string[] }>("run.get", { id: open })), [open], [`task:${name}`, "actions"]);

  const act = async (work: () => Promise<unknown>) => {
    setProblem(undefined);
    try {
      await work();
    } catch (error) {
      setProblem(message(error));
    } finally {
      refresh();
    }
  };
  const runNow = () => {
    setRunning(true);
    void act(() => client.assistant("task.run", { name })).finally(() => setRunning(false));
  };
  const t = task.data?.task;
  const goingOn = runs.data?.runs.find((r) => r.outcome === null);
  const kept = result.data?.run;
  const unlisted = kept !== undefined && (runs.data !== undefined || runs.error !== undefined) && !runs.data?.runs.some((r) => r.id === kept);
  const whose: { data?: { id: number; task: string | null } | null } = useRead((c) => (!unlisted ? Promise.resolve(null)
    : c.assistant<{ run: Run }>("run.get", { id: kept }).then(({ run }) => ({ id: kept, task: run.task }), () => (whose.data?.id === kept ? whose.data : { id: kept, task: null }))), [unlisted, kept], []);
  const from = kept === undefined || (!unlisted && !runs.data) ? undefined : !unlisted ? "run"
    : whose.data?.id !== kept ? undefined : whose.data.task === null || whose.data.task === name ? "run" : "try";
  const library = useLibrary();
  const inLibrary = task.data?.paused === "on no canvas" ? (library.tiles?.filter((x) => x.task?.name === name) ?? []) : undefined;
  const lw = LIBRARY_WORDS[lang];

  return (
    <Page title={name} lang={lang} lead={t ? `${schedule(t.when, lang)}.` : task.error}
      back={{ href: "#/tasks", label: sw.parts.tasks }}
      side={t && <>
        <Sheet title={w.side}>
          {inLibrary
            ? (
              <div className="yc-sheet-row in-library" lang={lang}>
                <span className="yc-sheet-text"><span className="yc-sheet-name">{lw.taskInLibrary}</span></span>
                <a className="yc-button yc-button--small" href={inLibrary.length === 1 ? `#/library/widget/${inLibrary[0]!.id}` : "#/library"}>{lw.taskToLibrary}</a>
              </div>
            )
            : <Switch label={w.onSchedule} description={t.when === "by hand" ? w.byHandOnly : schedule(t.when, lang)}
              checked={t.on !== false} onText={w.on} offText={w.off} onChange={(on) => void act(() => client.assistant(on ? "task.on" : "task.off", { name }))} />}
          <SheetRow name={w.accounts} sub={t.accounts.map((id) => accounts.find((a) => a.id === id)?.name ?? id).join(", ")} />
          <div className="yc-actions sheet-actions">
            <button type="button" className="yc-button yc-button--primary" disabled={running || goingOn !== undefined} onClick={runNow}>{running || goingOn ? w.running : w.runNow}</button>
            {goingOn && <button type="button" className="yc-button" onClick={() => void act(() => client.assistant("run.cancel", { id: goingOn.id }))}>{w.cancelRun}</button>}
            <button type="button" className="yc-button" onClick={() => setEditing(true)}>{w.edit}</button>
          </div>
          {problem && <p className="wrong sheet-note" role="alert">{problem}</p>}
        </Sheet>
      </>}>
      {t && stepsOf(t)?.length ? <Sheet title={w.does} className="steps-sheet"><StepChain task={t} pin={task.data?.pin} lang={lang} /></Sheet> : null}
      {t && runKind(t) && task.data && <PersonalBox lang={lang} task={t} flows={task.data.flows} onSaved={() => (refresh(), task.reload())} />}
      <Sheet title={w.latest}>
        {result.error && <p className="wrong sheet-note" role="alert">{result.error}</p>}
        {result.data
          ? <div className="result"><p className="yc-fine">{from === "try" ? w.fromTry(ago(result.data.at, undefined, lang)) : from === "run" ? w.from(result.data.run, ago(result.data.at, undefined, lang)) : "\u00a0"}</p><RunResult result={result.data} task={task.data?.task} accounts={accounts} operations={operations} lang={lang} /></div>
          : !result.error && <SheetRow name={w.noResult} sub={w.noResultSub} />}
      </Sheet>
      <Sheet title={w.runs}>
        {runs.data?.runs.length === 0 && <SheetRow name={w.noRun} />}
        {runs.data?.runs.map((r) => {
          const waits = waitingApproval(r, actions);
          return (
          <div key={r.id}>
            <div className="yc-sheet-row">
              <button type="button" className="yc-sheet-open" aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? undefined : r.id)}>
                <span className="yc-sheet-text">
                  <span className="yc-sheet-name">{w.run(r.id)}</span>
                  {waits ? <span className="yc-sheet-sub"><b className="waits">{sw.tasks.waits}</b></span>
                    : <span className={`yc-sheet-sub${outcomeWrong(r.outcome) ? " wrong" : ""}`}>{outcomeWords(r.outcome, lang)}</span>}
                  {runNotes(r, lang).map((note) => <span key={note} className="yc-sheet-sub run-note" lang={lang}>{note}</span>)}
                </span>
                <span className="yc-sheet-end">{r.trigger === "person" ? w.byYou : w.scheduled}, {when(r.startedAt, undefined, lang)}</span>
              </button>
              {waits && <span className="row-after"><LookAtIt action={waits} label={sw.tasks.lookAtIt} /></span>}
              {!waits && r.outcome?.kind === "no assistant" && <span className="row-after" lang={lang}><a className="yc-button yc-button--small" href="#/assistant">{ASSISTANT_WORDS[lang].toSettings}</a></span>}
            </div>
            {open === r.id && (
              <pre className="log" aria-label={w.log(r.id)}>{log.data ? log.data.lines.join("\n") : w.reading}</pre>
            )}
          </div>
          );
        })}
      </Sheet>
      <Sheet title={w.notes}>
        {notes.error && <p className="wrong sheet-note" role="alert">{notes.error}</p>}
        {notes.data?.text ? <div className="result"><ChatText text={notes.data.text} /></div> : !notes.error && <SheetRow name={w.noNotes} />}
      </Sheet>
      {t && (t.kind !== "fixed run" || hasAiStep(t)) && task.data && <Pin key={name} lang={lang} name={name} pin={task.data.pin} onPinned={() => (task.reload(), refresh())} />}
      {editing && t && <TaskText task={t} flows={task.data?.flows} onClose={() => setEditing(false)} onSaved={(saved) => (setEditing(false), saved !== name && (location.hash = taskLink(saved)))} />}
    </Page>
  );
}

function PersonalBox({ lang, task, flows: before, onSaved }: { lang: Lang; task: Task; flows: Flow[]; onSaved: () => Promise<void> }) {
  const { client } = useLive();
  const w = memoryWords(lang);
  const { ask, consent } = useFlowConsent(lang);
  const uses = useInstructions().data?.uses;
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string>();
  const kind = runKind(task) === "one question" ? "oneQuestion" : "agentRun";
  const save = async (key: keyof Personal, value: boolean | undefined) => {
    const { [key]: _, ...rest } = task.personal ?? {};
    const personal: Personal = value === undefined ? rest : { ...rest, [key]: value };
    const { personal: _old, ...plain } = task;
    const next = Object.keys(personal).length ? { ...plain, personal } : plain;
    let saved = false;
    setSending(true);
    setProblem(undefined);
    try {
      const read = () => client.assistant<{ flows: Flow[] }>("task.flows", { task: next }).then((r) => r.flows);
      const flows = await read();
      const send = (shown: Flow[]) => client.assistant("task.edit", { task: next, ...(shown.length ? { flows: shown } : {}) });
      const done = () => { saved = true; };
      if (sameFlows(flows, before)) (await send(flows), done());
      else await ask({ flows, read, send, done, accept: "save" });
      if (saved) await onSaved();
    } catch (error) {
      setProblem(message(error, lang));
    } finally {
      setSending(false);
    }
  };
  if (!uses) return null;
  const row = (key: keyof Personal, name: string) => {
    const own = task.personal?.[key];
    const id = `personal-${key}`;
    const sub = own !== undefined ? w.own(own) : uses ? w.follows(uses[key][kind]) : undefined;
    return (
      <Row name={name} sub={sub} id={id}>
        <Segments name={id} labelledBy={id} value={own === undefined ? "default" : own ? "on" : "off"} disabled={sending} problem={problem}
          options={[{ value: "default", label: w.default }, { value: "on", label: w.on }, { value: "off", label: w.off }]}
          onPick={(v) => void save(key, v === "default" ? undefined : v === "on")} />
      </Row>
    );
  };
  return (
    <Sheet title={w.taskBox} className="personal-sheet">
      {row("instructions", w.taskInstr)}
      {row("memory", w.taskMem)}
      {problem && <p className="wrong sheet-note" role="alert">{problem}</p>}
      {consent}
    </Sheet>
  );
}

function Pin({ lang, name, pin, onPinned }: { lang: Lang; name: string; pin: Assistant | null; onPinned: () => void }) {
  const { client } = useLive();
  const w = ASSISTANT_WORDS[lang];
  const d = useRead((c) => c.assistant<DefaultAssistant>("default.get"), [], ["assistant"]).data;
  const status = useRead((c) => c.harnessSignIns(), [], ["assistant"]);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [signingIn, setSigningIn] = useState<Harness>();
  const [pinned, setPinned] = useState(pin);
  useEffect(() => setPinned(pin), [pin]);
  // OpenCode picks no model itself: newly pinned to it, the task starts with the model OpenCode has in Settings.
  const withOpenCodeModel = (a: Assistant): Assistant => (a.harness === "opencode" && pinned?.harness !== "opencode" && a.model === null && d ? { ...choiceOf(d, "opencode"), typed: true } : a);
  const send = async (next: Assistant | null) => {
    setBusy(true);
    setProblem(undefined);
    try {
      setPinned((await client.assistant<{ pin: Assistant | null }>("task.pin", { name, pin: next && given(withOpenCodeModel(next)) })).pin);
    } catch (error) {
      setProblem(message(error));
    } finally {
      setBusy(false);
      onPinned();
    }
  };
  const chosen = d && defaultOf(d);
  const instead = d && chosen && answering(d)!.harness !== chosen.harness ? answering(d)! : undefined;
  const now = instead && w.instead(HARNESS_NAMES[instead.harness], HARNESS_NAMES[chosen!.harness], d!.until !== null ? clock(d!.until, lang) : null);
  const says = pinned ? w.pin.pinned(assistantLine(pinned)) : chosen ? [w.pin.follows(assistantLine(chosen)), now].filter(Boolean).join(" ") : w.pin.followsNone;
  const first = chosen ?? { harness: HARNESSES.find((h) => status.data?.some((s) => s.harness === h && s.state === "present")) ?? HARNESSES[0]!, model: null, effort: null, typed: false };
  return (
    <Sheet title={w.pin.title} className="pin" lang={lang}>
      <div className="pin-rows arows">
        <Row name={w.pin.name} sub={says} id={`pin-${name}`}>
          <Segments name={`pin-${name}`} labelledBy={`pin-${name}`} value={pinned ? "own" : "follow"} disabled={busy} problem={problem}
            options={[{ value: "follow", label: w.pin.follow }, { value: "own", label: w.pin.own }]}
            onPick={(v) => void send(v === "own" ? first : null)} />
        </Row>
        {pinned && (
          <div className="then" role="group" aria-label={w.pin.own}>
            <AssistantRows lang={lang} name={w.assistant} value={pinned} harnesses={HARNESSES} signIns={status.data} busy={busy} problem={problem}
              onChange={(next) => void send(next)} onSignIn={(h) => (h === "opencode" ? void (location.hash = "#/assistant") : setSigningIn(h))} />
          </div>
        )}
        {problem && <p className="wrong sheet-note" role="alert">{problem}</p>}
      </div>
      {signingIn && <SignInDialog key={signingIn} harness={signingIn} onClose={() => setSigningIn(undefined)} />}
    </Sheet>
  );
}
