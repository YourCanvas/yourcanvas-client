import { type CSSProperties, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Form, Place } from "@yourcanvas/protocol/contracts/assistant-engine";
import { BOUNDS, CELLS, canvasCommands, type DrawnTile, GRID, SIZES, sizeOf, type TileGiven, type TileListed } from "../../lib/canvases.ts";
import type { Task, TaskRead } from "../../lib/types.ts";
import type { Lang } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { serialOf, useLive } from "../live.tsx";
import { RowSwitch } from "../components/Setting.tsx";
import { UI_ICON } from "../shell/icons.ts";
import { capital, message, outcomeWords } from "../words.ts";
import { titleFrom } from "../conversation.ts";
import { everyWords } from "../ideas/words.ts";
import { newerVersion } from "../ideas/widgets.ts";
import { CANVAS_WORDS, LOOKS } from "./words.ts";
import { OPEN_WORDS } from "./open-words.ts";
import { drawnWith, mayTurnOff, showsWith, slotsIn } from "./slots.ts";
import { notFound } from "../../lib/errors.ts";
import type { Resolved } from "@yourcanvas/protocol/widget/resolve";
import { withSettings, type Result } from "@yourcanvas/protocol/widget/tiles";
import type { Outcome } from "@yourcanvas/protocol/codes";
import type { SettingValue, TaskSetting } from "@yourcanvas/protocol/widget/settings";
import { canonical } from "@yourcanvas/protocol/canonical";
import { SettingRows } from "./SettingRows.tsx";



const writing = new Map<number, Promise<unknown>>();

export interface Draft {
  size?: Place;
  look?: string;
  hidden?: string[];
  drawn?: { view: Resolved; hasDetail: boolean; sub?: string; foot?: string; running?: boolean; problem?: DrawnTile["problem"] };
  retry?: () => void;
  label?: string;
}

const EVERY: Record<number, string> = { 5: "FREQ=MINUTELY;INTERVAL=5", 15: "FREQ=MINUTELY;INTERVAL=15", 60: "FREQ=HOURLY;INTERVAL=1" };
function minutesOf(rrule: string): number | undefined {
  const parts = new Map(rrule.split(";").map((p) => p.split("=") as [string, string]).map(([k, v]) => [k.toUpperCase(), v]));
  if ([...parts.keys()].some((k) => !["FREQ", "INTERVAL"].includes(k))) return undefined;
  const n = Number(parts.get("INTERVAL") ?? 1);
  const freq = parts.get("FREQ")?.toUpperCase();
  return freq === "MINUTELY" ? n : freq === "HOURLY" ? n * 60 : undefined;
}

export function Customise({ lang, tile, look, at, form, canvas, draft, onDraft, onPlace, onStyle, again, onClose }: {
  lang: Lang;
  tile: DrawnTile;
  look: string;
  at: Place;
  form: Form;
  canvas: { id: number; name: string };
  draft: Draft;
  onDraft: (d: Draft) => void;
  onPlace: (to: Place) => Promise<void>;
  onStyle: (look: string) => Promise<void>;
  again: () => void;
  onClose: (saved?: string) => void;
}) {
  const w = OPEN_WORDS[lang].customise;
  const cw = CANVAS_WORDS[lang];
  const aw = cw.arranging;
  const { client, zone: person, gallery, checks } = useLive();
  const id = useId();
  const panel = useRef<HTMLElement>(null);
  const open = useRef(true);
  useEffect(() => () => void (open.current = false), []);
  const [given, setGiven] = useState<TileGiven>();
  const [listed, setListed] = useState<Pick<TileListed, "origin" | "customised">>();
  const [task, setTask] = useState<TaskRead | null>();
  const [result, setResult] = useState<Result | undefined | "reading">("reading");
  const [every, setEvery] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [ask, setAsk] = useState("");
  const [values, setValues] = useState<Record<string, SettingValue>>();
  const [unfit, setUnfit] = useState<string[]>([]);
  const [trial, setTrial] = useState<{ key: string; result?: Result; failed?: string; outcome?: Outcome }>();
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let gone = false;
    void (writing.get(tile.id!) ?? Promise.resolve()).then(() => canvasCommands(client).tiles()).then((list) => {
      const t = list.find((x) => x.id === tile.id);
      if (!gone && t) setListed(t);
      if (!gone && t) setGiven({ task: t.task, view: t.view, ...(t.detail ? { detail: t.detail } : {}), ...(t.aside ? { aside: t.aside } : {}), ...(t.label ? { label: t.label } : {}), ...(t.sub ? { sub: t.sub } : {}), ...(t.foot ? { foot: t.foot } : {}), ...(t.hidden?.length ? { hidden: t.hidden } : {}) });
    }, (error) => gone || setProblem(message(error, lang)));
    if (tile.task) void client.assistant<TaskRead>("task.get", { name: tile.task }).then((r) => gone || setTask(r), (error) => gone || (notFound(error) ? setTask(null) : setProblem(message(error, lang))));
    return () => void (gone = true);
  }, [tile.id, tile.task]);
  useEffect(() => {
    let gone = false;
    setResult("reading");
    if (!tile.task) setResult(undefined);
    else void client.assistant<Result>("result.get", { task: tile.task }).then((r) => gone || setResult(r), (error) => gone || (notFound(error) ? setResult(undefined) : setProblem(message(error, lang))));
    return () => void (gone = true);
  }, [tile.id, tile.task, tile.run]);
  useEffect(() => {
    requestAnimationFrame(() => panel.current?.querySelector<HTMLElement>("h2")?.focus({ preventScroll: true }));
  }, []);
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || busy || document.querySelector("dialog[open], .pop")) return;
      e.preventDefault();
      onClose();
    };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  });

  const size = draft.size ?? at;
  const named = sizeOf(form, size);
  const cols = GRID.columns[form];
  const { least, wide, high } = BOUNDS(form);
  const resize = (to: { w: number; h: number }) => {
    const next = { x: Math.max(0, Math.min(at.x, cols - to.w)), y: at.y, w: to.w, h: to.h };
    onDraft({ ...draft, size: next.w === at.w && next.h === at.h && next.x === at.x ? undefined : next });
  };
  const saved = given?.hidden ?? [];
  const off = draft.hidden ?? saved;
  const partsChanged = off.length !== saved.length || saved.some((s) => !off.includes(s));
  const when = task?.task.when;
  const zone = when && when !== "by hand" ? when.timeZone : undefined;
  const timeZone = every === "hand" ? person : zone ?? person;
  const savedSettings = (task?.task as { settings?: Record<string, TaskSetting> } | undefined)?.settings;
  const settings = savedSettings && values ? Object.fromEntries(Object.entries(savedSettings).map(([k, s]) => [k, { ...s, value: values[k] ?? s.value }])) : savedSettings;
  const changedValues = savedSettings && values ? Object.fromEntries(Object.entries(values).filter(([k, v]) => savedSettings[k] && canonical(v) !== canonical(savedSettings[k]!.value))) : {};
  const settingsChanged = Object.keys(changedValues).length > 0;
  const tryKey = settingsChanged ? canonical(changedValues) : "";
  const drawing = { timeZone, approval: !!tile.approval, ...(settings ? { settings } : {}) };
  const ready = given !== undefined && result !== "reading" && (!tile.task || task !== undefined) ? { tile: given, result: result as Result | undefined } : undefined;
  const allowed = (s: string, others: readonly string[]) => !!ready && mayTurnOff(ready.tile, others, s, ready.result, drawing);
  const setOff = (next: string[]) => onDraft({ ...draft, hidden: next });
  const offKey = off.join("\u0000");
  const redraw = partsChanged || timeZone !== (zone ?? person) || settingsChanged;
  const trying = settingsChanged && unfit.length === 0 && trial?.key === tryKey && !trial.result && !trial.failed;
  const failed = settingsChanged && trial?.key === tryKey && trial.failed !== undefined;
  const from = settingsChanged && trial?.key === tryKey && trial.result ? trial.result : ready?.result;
  useEffect(() => {
    if (!ready || !redraw) {
      if (draft.drawn !== undefined || draft.retry !== undefined) onDraft({ ...draft, drawn: undefined, retry: undefined });
      return;
    }
    const words = withSettings(ready.tile, settings);
    const problem = failed ? { problem: { kind: "did not finish" as const, outcome: (trial?.outcome ?? null) as NonNullable<DrawnTile["problem"]>["outcome"] } } : {};
    const drawn = { ...drawnWith(ready.tile, off, from, drawing), ...(settingsChanged ? { ...(words.sub ? { sub: words.sub } : {}), ...(words.foot ? { foot: words.foot } : {}), running: trying, ...problem } : {}) };
    onDraft({ ...draft, drawn, retry: failed ? () => (setTrial(undefined), setTries((n) => n + 1)) : undefined });
  }, [ready?.tile, ready?.result, offKey, redraw, timeZone, drawing.approval, tryKey, from, trying, failed]);
  useEffect(() => {
    if (!settingsChanged || unfit.length > 0 || !tile.task) return;
    if (trial?.key === tryKey && (trial.result || trial.failed)) return;
    let gone = false;
    const wait = setTimeout(() => {
      setTrial({ key: tryKey });
      void client.assistant<{ ok: boolean; outcome: Outcome; result: Result | null }>("task.try", { name: tile.task, values: changedValues }).then(
        (r) => gone || setTrial({ key: tryKey, ...(r.ok && r.result ? { result: r.result } : { failed: outcomeWords(r.outcome, lang), outcome: r.outcome }) }),
        (error) => gone || setTrial({ key: tryKey, failed: message(error, lang) }));
    }, 350);
    return () => (gone = true, clearTimeout(wait));
  }, [tryKey, unfit.length, tries]);
  const showing = !redraw || (!!ready && showsWith(ready.tile, off, ready.result, drawing));
  const slots = slotsIn(given?.view ?? tile.view, given?.detail?.view, given?.detail?.open?.view).filter((s) => !ready || off.includes(s) || allowed(s, []));
  const label = draft.label ?? given?.label ?? tile.label ?? "";
  const now = when && when !== "by hand" ? minutesOf(when.rrule) : undefined;
  const chosen = every ?? (when === "by hand" ? "hand" : now !== undefined && EVERY[now] ? String(now) : "own");
  const tileChanged = partsChanged || (draft.label !== undefined && draft.label !== (given?.label ?? ""));
  const changed = draft.size !== undefined || (draft.look !== undefined && draft.look !== look) || tileChanged || every !== undefined || settingsChanged;

  const save = async () => {
    if (busy || !changed || (tileChanged && !given) || !showing || unfit.length > 0) return;
    setBusy(true);
    setProblem(undefined);
    let ended!: () => void;
    const saving = Promise.all([writing.get(tile.id!), new Promise<void>((r) => (ended = r))]);
    writing.set(tile.id!, saving);
    let left = draft;
    const done = (part: Partial<Draft>) => open.current && onDraft((left = { ...left, ...part }));
    try {
      if (draft.size) (await onPlace(draft.size), done({ size: undefined }));
      if (draft.look !== undefined && draft.look !== look) (await onStyle(draft.look), done({ look: undefined }));
      const labelNow = draft.label?.trim();
      if (given && (partsChanged || (labelNow !== undefined && labelNow !== (given.label ?? "")))) {
        const { label: _l, hidden: _h, ...rest } = given;
        const next: TileGiven = { ...rest, ...(off.length ? { hidden: off } : {}), ...((labelNow ?? given.label) ? { label: (labelNow ?? given.label)! } : {}) };
        await canvasCommands(client).editTile(tile.id!, next);
        if (open.current) setGiven(next);
        done({ hidden: undefined, drawn: undefined, label: undefined });
      }
      if (every !== undefined && task) {
        const tz = task.task.when !== "by hand" ? task.task.when.timeZone : person;
        const next: Task = { ...task.task, when: every === "hand" ? "by hand" : { rrule: EVERY[Number(every)]!, timeZone: tz } };
        await client.assistant("task.edit", { task: next, ...(task.flows.length ? { flows: task.flows } : {}) });
        setEvery(undefined);
      }
      if (settingsChanged && task) {
        await client.assistant("task.settings", { name: task.task.name, values: changedValues, ...(task.flows.length ? { flows: task.flows } : {}) });
        if (open.current) (setValues(undefined), setTrial(undefined));
      }
      again();
      if (open.current) onClose(labelNow || given?.label || tile.label || "");
    } catch (error) {
      setProblem(w.failed(message(error, lang)));
      again();
    } finally {
      ended();
      if (writing.get(tile.id!) === saving) writing.delete(tile.id!);
      setBusy(false);
    }
  };
  const askAssistant = async () => {
    const words = ask.trim();
    if (!words || busy) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const text = w.askAbout(label || tile.label || "", tile.id!, canvas.name, words);
      const started = (await client.assistant<{ conversation: { id: number } }>("conversation.start", { title: titleFrom(text) })).conversation.id;
      await client.assistant("conversation.send", { id: started, text, canvas: canvas.id, timeZone: person });
      onClose();
      location.hash = `#/chat/${started}`;
    } catch (error) {
      setProblem(message(error, lang));
    } finally {
      setBusy(false);
    }
  };

  const chip = (on: boolean, text: string, run: () => void, key?: string) => (
    <button key={key ?? text} type="button" className="cust-chip" aria-pressed={on} onClick={run}>{text}</button>
  );
  const stepper = (name: string, less: string, more: string, value: number, min: number, max: number, set: (n: number) => void) => (
    <span className="cust-step" role="group" aria-label={name}>
      <span className="cust-step-n" aria-hidden="true">{name}</span>
      <button type="button" aria-label={less} title={less} disabled={value <= min} onClick={() => set(value - 1)}>−</button>
      <output>{value}</output>
      <button type="button" aria-label={more} title={more} disabled={value >= max} onClick={() => set(value + 1)}>+</button>
    </span>
  );
  const answer = gallery.answer;
  const newer = answer && checks.now && checks.now.serial === serialOf(answer) ? newerVersion(listed, answer.index, checks.now) : undefined;
  const cv = document.getElementById("cv");
  if (!cv) return null;
  return createPortal(
    <section className="cust yc-base" ref={panel} role="dialog" aria-modal="false" aria-labelledby={`${id}-title`} style={{ "--i": 0 } as CSSProperties}>
      <div className="cust-head">
        <h2 id={`${id}-title`} tabIndex={-1}>{w.title}</h2>
        <button type="button" className="cust-x" aria-label={OPEN_WORDS[lang].close} title={OPEN_WORDS[lang].close} disabled={busy} onClick={() => onClose()}><Mark svg={UI_ICON.close} /></button>
      </div>
      <div className="cust-body">
        {newer && (
          <p className="cust-newer">
            <span>{w.newer}</span>
            <a className="yc-link" href={`#/ideas/${encodeURIComponent(newer.file.id)}/replaces/${tile.id}`} onClick={() => onClose()}>{w.seeIt}</a>
          </p>
        )}
        {settings && Object.keys(settings).length > 0 && (
          <>
            <h3>{w.settings}</h3>
            <SettingRows lang={lang} settings={settings} values={Object.fromEntries(Object.entries(settings).map(([k, s]) => [k, s.value]))} disabled={busy}
              onChange={(key, v, fits) => {
                setValues((was) => ({ ...was, [key]: v }));
                setUnfit((was) => (fits ? was.filter((x) => x !== key) : was.includes(key) ? was : [...was, key]));
              }} />
            {settingsChanged && trial?.key === tryKey && trial.failed && <p className="cust-wrong" role="alert">{w.tryFailed(trial.failed)}</p>}
          </>
        )}
        <h3 id={`${id}-size`}>{w.size}</h3>
        <div className="cust-chips" role="group" aria-labelledby={`${id}-size`}>
          {SIZES.map((s) => chip(named === s, aw.sizes[s], () => resize(CELLS[s][form]), s))}
        </div>
        <div className="cust-free">
          {stepper(w.width, w.narrower, w.wider, size.w, least, Math.min(wide, cols), (n) => resize({ w: n, h: size.h }))}
          {stepper(w.height, w.lower, w.higher, size.h, least, high, (n) => resize({ w: size.w, h: n }))}
          <span className="cust-cells" aria-live="polite">{aw.cells(size.w, size.h)}</span>
        </div>

        <h3 id={`${id}-look`}>{w.look}</h3>
        <div className="cust-chips" role="group" aria-labelledby={`${id}-look`}>
          {LOOKS.map((l) => chip((draft.look ?? look) === l, aw.looks[l], () => onDraft({ ...draft, look: l === look ? undefined : l }), l))}
        </div>

        {slots.length > 0 && (
          <>
            <h3>{w.show}</h3>
            <ul className="cust-parts">
              {slots.map((s, i) => (
                <li key={s}>
                  <span id={`${id}-part-${i}`}>{s}</span>
                  <RowSwitch labelledBy={`${id}-part-${i}`} checked={!off.includes(s)}
                    disabled={!ready || (!off.includes(s) && !allowed(s, off))}
                    onChange={(on) => setOff(on ? off.filter((x) => x !== s) : [...off, s])} />
                </li>
              ))}
            </ul>
            {ready && !showing && <p className="cust-note" role="status">{w.nothingLeft}</p>}
          </>
        )}

        <h3><label htmlFor={`${id}-label`}>{w.header}</label></h3>
        <input id={`${id}-label`} className="cust-field" maxLength={30} value={label} aria-describedby={`${id}-label-hint`}
          onChange={(e) => onDraft({ ...draft, label: e.target.value })} />
        <p className="cust-hint" id={`${id}-label-hint`}>{w.headerHint}</p>

        {task && (
          <>
            <h3 id={`${id}-reads`}>{w.reads}</h3>
            <div className="cust-chips" role="group" aria-labelledby={`${id}-reads`}>
              {[5, 15, 60].map((m) => chip(chosen === String(m), w.every[m]!, () => setEvery(now === m ? undefined : String(m)), String(m)))}
              {chip(chosen === "hand", w.byHand, () => setEvery(when === "by hand" ? undefined : "hand"), "hand")}
              {chosen === "own" && when && when !== "by hand" && chip(true, capital(everyWords(when.rrule, lang)), () => setEvery(undefined), "own")}
            </div>
            {slots.length === 0 && ready && !showing && <p className="cust-note" role="status">{w.nothingLeft}</p>}
          </>
        )}

        <form className="cust-ask" onSubmit={(e) => (e.preventDefault(), void askAssistant())}>
          <i className="spark" aria-hidden="true"><Mark svg={UI_ICON.spark} /></i>
          <input className="cust-ask-in" aria-label={w.askLabel} placeholder={w.ask} value={ask} onChange={(e) => setAsk(e.target.value)} />
          {ask.trim() && <button type="submit" className="cust-ask-go" disabled={busy}>{w.askSend}</button>}
        </form>
        {problem && <p className="cust-wrong" role="alert">{problem}</p>}
      </div>
      <div className="cust-foot">
        <button type="button" disabled={busy} onClick={() => onClose()}>{w.cancel}</button>
        <button type="button" className="save" disabled={!changed || busy || (tileChanged && !given) || !showing || unfit.length > 0} onClick={() => void save()}>{busy ? w.saving : w.save}</button>
      </div>
    </section>,
    cv,
  );
}

