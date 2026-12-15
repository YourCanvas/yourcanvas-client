import { useEffect, useId, useRef, useState } from "react";
import type { Place, SettingValue, TaskSetting } from "@yourcanvas/protocol/widget/settings";
import { MAX_ITEM, MAX_LIST } from "@yourcanvas/protocol/widget/settings";
import type { Lang } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { RowSwitch } from "../components/Setting.tsx";
import { UI_ICON } from "../shell/icons.ts";
import { OPEN_WORDS } from "./open-words.ts";
import { Choice } from "../assistant/Rows.tsx";
import { useLive } from "../live.tsx";
import { PlaceField } from "./PlaceField.tsx";
import { useReadOptions, type ReadOn } from "./read-options.ts";

export const LONG_CHOICE = 8;

export type SettingShape = Omit<TaskSetting, "value" | "from"> & { from?: ReadOn };

const KIND_ICON: Record<TaskSetting["kind"], string> = {
  text: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5 5.5h10M5 10h10M5 14.5h6" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  list: '<svg viewBox="0 0 20 20" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M8 5.5h8M8 10h8M8 14.5h8"/><circle cx="4.5" cy="5.5" r=".6"/><circle cx="4.5" cy="10" r=".6"/><circle cx="4.5" cy="14.5" r=".6"/></g></svg>',
  number: '<svg viewBox="0 0 20 20" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M7.5 4 6 16M14 4l-1.5 12M4 8h12.5M3.5 12.5H16"/></g></svg>',
  choice: '<svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="6.5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="10" cy="10" r="2.6" fill="currentColor"/></svg>',
  toggle: '<svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="6" width="15" height="8" rx="4" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="13.5" cy="10" r="2.2" fill="currentColor"/></svg>',
  place: '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 17.5s5.5-5 5.5-9.3a5.5 5.5 0 0 0-11 0c0 4.3 5.5 9.3 5.5 9.3z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="10" cy="8.2" r="2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
};

const inRange = (s: SettingShape, n: number) => Number.isFinite(n) && (s.min === undefined || n >= s.min) && (s.max === undefined || n <= s.max);
const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

function withDraft(committed: readonly string[], typed: string, most: number): { value: string[]; live?: string } {
  const draft = typed.trim();
  if (!draft || committed.length >= most || committed.includes(draft)) return { value: [...committed] };
  return { value: [...committed, draft], live: draft };
}

function ListField({ lang, shape, value, onChange, labelledBy, disabled, variant }: {
  lang: Lang; shape: SettingShape; value: SettingValue | undefined; onChange: (v: SettingValue, fits: boolean) => void;
  labelledBy: string; disabled?: boolean; variant: "customise" | "ideas";
}) {
  const w = OPEN_WORDS[lang].customise;
  const most = Math.min(shape.max ?? MAX_LIST, MAX_LIST);
  const external = Array.isArray(value) ? value : [];
  const [typed, setTyped] = useState("");
  const [live, setLive] = useState<string>();
  const boxRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const outsideDown = useRef(false);
  const blurPending = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const hasLive = live !== undefined && external.length > 0 && external[external.length - 1] === live;
  const items = hasLive ? external.slice(0, -1) : external;
  const full = items.length >= most;

  const report = (next: string[]) => {
    if (!sameList(external, next)) onChange(next, true);
  };

  const type = (nextTyped: string) => {
    setTyped(nextTyped);
    const merged = withDraft(items, nextTyped, most);
    setLive(merged.live);
    report(merged.value);
  };

  const commit = (refocus = false) => {
    if (timer.current !== undefined) (clearTimeout(timer.current), (timer.current = undefined));
    blurPending.current = false;
    const draft = typed.trim();
    if (!draft || full) {
      if (typed) setTyped("");
      if (live !== undefined) setLive(undefined);
      return;
    }
    const next = items.includes(draft) ? [...items] : [...items, draft];
    setTyped("");
    setLive(undefined);
    report(next);
    if (refocus && next.length < most) inputRef.current?.focus();
  };

  const commitRef = useRef(commit);
  commitRef.current = commit;

  const hasDraft = typed.trim() !== "";
  // Defer a blur-promotion caused by a pointer press outside the list until after click, so an added chip never shifts a button out from under the pointer.
  useEffect(() => {
    if (!hasDraft) return;
    let detach: (() => void) | undefined;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (target && boxRef.current?.contains(target)) return;
      detach?.();
      outsideDown.current = true;
      const finish = () => {
        detach?.();
        detach = undefined;
        outsideDown.current = false;
        if (blurPending.current) {
          blurPending.current = false;
          timer.current = setTimeout(() => {
            timer.current = undefined;
            commitRef.current();
          }, 0);
        }
      };
      detach = () => {
        window.removeEventListener("pointerup", finish, true);
        window.removeEventListener("pointercancel", finish, true);
        window.removeEventListener("blur", finish);
      };
      window.addEventListener("pointerup", finish, true);
      window.addEventListener("pointercancel", finish, true);
      window.addEventListener("blur", finish);
    };
    window.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      detach?.();
      outsideDown.current = false;
    };
  }, [hasDraft]);

  useEffect(() => () => {
    if (timer.current !== undefined) clearTimeout(timer.current);
  }, []);

  const remove = (t: string) => {
    const nextItems = items.filter((x) => x !== t);
    const merged = withDraft(nextItems, typed, most);
    setLive(merged.live);
    onChange(merged.value, true);
  };

  const onRowBlur = (e: React.FocusEvent<HTMLDivElement>) => {
    if (e.relatedTarget && rowRef.current?.contains(e.relatedTarget as Node)) return;
    if (outsideDown.current) {
      blurPending.current = true;
      return;
    }
    commit();
  };

  const onRowFocus = () => {
    blurPending.current = false;
    if (timer.current !== undefined) (clearTimeout(timer.current), (timer.current = undefined));
  };

  const addLabel = w.add(shape.label);
  return (
    <>
      {variant === "customise" && full && <span className="wi-count">{w.full(items.length, most)}</span>}
      <div className="wi-under">
        <div className="wi-chips" ref={boxRef}>
          {items.map((t) => (
            <span className="wi-chip" key={t}><span className="wi-chip-t" title={t}>{t}</span>
              <button type="button" className="wi-x" aria-label={w.remove(t)} title={w.remove(t)} disabled={disabled} onClick={() => remove(t)}><Mark svg={UI_ICON.close} /></button>
            </span>
          ))}
          {!full && (
            <div className="wi-add-row" ref={rowRef} onBlur={onRowBlur} onFocus={onRowFocus}>
              <input ref={inputRef} className="wi-add" aria-labelledby={labelledBy} placeholder={w.addOne} value={typed} maxLength={MAX_ITEM} enterKeyHint="done" disabled={disabled}
                onChange={(e) => type(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && (e.preventDefault(), commit())} />
              <button type="button" className="wi-add-go" aria-label={addLabel} title={addLabel} disabled={disabled || full || !hasDraft}
                onMouseDown={(e) => e.preventDefault()} onClick={() => commit(true)}>
                <Mark svg={UI_ICON.add} />
              </button>
            </div>
          )}
        </div>
        {full && <p className="cust-note">{w.fullNote(most)}</p>}
      </div>
    </>
  );
}

function ReadField({ lang, shape, from, value, onChange, labelledBy, disabled, variant }: {
  lang: Lang; shape: SettingShape; from: ReadOn; value: SettingValue | undefined; onChange: (v: SettingValue, fits: boolean) => void;
  labelledBy: string; disabled?: boolean; variant: "customise" | "ideas";
}) {
  const w = OPEN_WORDS[lang].customise;
  const live = useLive();
  const read = useReadOptions(live.client, from);
  const own = shape.options ?? [];
  const listed = read.state === "ready" ? read.options.filter((o) => !own.some((x) => x.value === o.value)) : [];
  const options = [...own, ...listed];
  const search = { label: w.find(shape.label), none: w.noneFound };
  const typed = (read.state === "no account" || read.state === "failed") && own.length === 0;
  const say = read.state === "no account" ? (typed ? w.typeUntilSignIn : w.moreAfterSignIn) : read.state === "failed" ? (typed ? w.readFailed : w.readFailedOwn) : undefined;
  const note = say && <p className="cust-note wi-under" role={read.state === "failed" ? "status" : undefined}>{say}</p>;
  if (read.state === "reading") {
    return (
      <div className="wi-under">
        <Choice label={shape.label} disabled value={<span className="achoice-none" role="status">{w.reading}</span>} options={[]} />
      </div>
    );
  }
  if (shape.kind === "list") {
    const items = Array.isArray(value) ? value : [];
    const most = Math.min(shape.max ?? MAX_LIST, MAX_LIST);
    if (typed) return (<>{note}<ListField lang={lang} shape={shape} value={value} labelledBy={labelledBy} disabled={disabled} variant={variant} onChange={onChange} /></>);
    const labelOf = (v: string) => options.find((o) => o.value === v)?.label ?? v;
    const left = options.filter((o) => !items.includes(o.value));
    const full = items.length >= most;
    return (
      <>
        {variant === "customise" && full && <span className="wi-count">{w.full(items.length, most)}</span>}
        <div className="wi-under">
          <div className="wi-chips" role="group" aria-labelledby={labelledBy}>
            {items.map((t) => (
              <span className="wi-chip" key={t}><span className="wi-chip-t" title={labelOf(t)}>{labelOf(t)}</span>
                <button type="button" className="wi-x" aria-label={w.remove(labelOf(t))} title={w.remove(labelOf(t))} disabled={disabled} onClick={() => onChange(items.filter((x) => x !== t), true)}><Mark svg={UI_ICON.close} /></button>
              </span>
            ))}
            {!full && (
              <Choice label={w.add(shape.label)} disabled={disabled || left.length === 0} value={<span className="achoice-none">{w.addOne}</span>}
                search={left.length > LONG_CHOICE ? search : undefined}
                options={left.map((o) => ({ key: o.value, name: o.label, ...(o.hint ? { sub: o.hint } : {}), selected: false, pick: () => onChange([...items, o.value], true) }))} />
            )}
          </div>
          {full && <p className="cust-note">{w.fullNote(most)}</p>}
        </div>
        {note}
      </>
    );
  }
  if (typed) {
    return (
      <>
        <input className="cust-field wi-text wi-under" aria-labelledby={labelledBy} value={typeof value === "string" ? value : ""} maxLength={MAX_ITEM} disabled={disabled}
          onChange={(e) => onChange(e.target.value, e.target.value.trim() !== "" && !/[\n\r\t]/.test(e.target.value))} />
        {note}
      </>
    );
  }
  const current = typeof value === "string" && value !== "" ? value : undefined;
  const shown = current !== undefined && !options.some((o) => o.value === current) ? [{ value: current, label: current }, ...options] : options;
  const picked = shown.find((o) => o.value === current);
  return (
    <>
      <div className="wi-under">
        <Choice label={shape.label} disabled={disabled} search={shown.length > LONG_CHOICE ? search : undefined}
          value={picked ? picked.label : <span className="achoice-none">{w.pickOne}</span>}
          options={shown.map((o) => ({ key: o.value, name: o.label, ...("hint" in o && o.hint ? { sub: o.hint } : {}), selected: o.value === current, pick: () => onChange(o.value, true) }))} />
      </div>
      {note}
    </>
  );
}

export function SettingControl({ lang, shape, value, onChange, labelledBy, disabled, variant = "customise" }: {
  lang: Lang; shape: SettingShape; value: SettingValue | undefined; onChange: (v: SettingValue, fits: boolean) => void;
  labelledBy: string; disabled?: boolean; variant?: "customise" | "ideas";
}) {
  const w = OPEN_WORDS[lang].customise;
  const id = useId();
  const [draft, setDraft] = useState<string>();
  if (shape.from && (shape.kind === "choice" || shape.kind === "list")) {
    return <ReadField lang={lang} shape={shape} from={shape.from} value={value} labelledBy={labelledBy} disabled={disabled} variant={variant} onChange={onChange} />;
  }
  switch (shape.kind) {
    case "place":
      return <PlaceField lang={lang} value={typeof value === "object" && !Array.isArray(value) ? value as Place : undefined} labelledBy={labelledBy} disabled={disabled} variant={variant} onChange={onChange} />;
    case "toggle":
      return <RowSwitch labelledBy={labelledBy} checked={value === true} disabled={disabled} onChange={(on) => onChange(on, true)} />;
    case "text":
      return (
        <input className="cust-field wi-text wi-under" aria-labelledby={labelledBy} value={typeof value === "string" ? value : ""} maxLength={200} disabled={disabled}
          onChange={(e) => onChange(e.target.value, !/[\n\r\t]/.test(e.target.value))} />
      );
    case "number": {
      const n = typeof value === "number" ? value : shape.min ?? 0;
      const shown = draft ?? String(n);
      const typedN = Number(shown);
      const wrong = shown.trim() === "" || !Number.isFinite(typedN) || !inRange(shape, typedN);
      const set = (next: number) => (setDraft(undefined), onChange(next, inRange(shape, next)));
      return (
        <>
          <span className="cust-step wi-step" role="group" aria-labelledby={labelledBy}>
            <button type="button" aria-label={w.less} title={w.less} disabled={disabled || (shape.min !== undefined && n <= shape.min)} onClick={() => set(Math.max(shape.min ?? -Infinity, (wrong ? n : typedN) - 1))}>−</button>
            <input className="wi-num" inputMode="numeric" value={shown} aria-labelledby={labelledBy} disabled={disabled}
              aria-invalid={wrong || undefined} aria-describedby={wrong ? `${id}-w` : undefined}
              onChange={(e) => {
                setDraft(e.target.value);
                const next = Number(e.target.value);
                const finite = e.target.value.trim() !== "" && Number.isFinite(next);
                onChange(finite ? next : n, finite && inRange(shape, next));
              }}
              onBlur={() => !wrong && setDraft(undefined)} />
            <button type="button" aria-label={w.more} title={w.more} disabled={disabled || (shape.max !== undefined && n >= shape.max)} onClick={() => set(Math.min(shape.max ?? Infinity, (wrong ? n : typedN) + 1))}>+</button>
          </span>
          {wrong && <p className="cust-wrong wi-under" id={`${id}-w`} role="alert">{w.range(shape.min, shape.max)}</p>}
        </>
      );
    }
    case "choice": {
      const options = shape.options ?? [];
      const at = options.findIndex((o) => o.value === value);
      if (options.length > LONG_CHOICE) {
        return (
          <div className="wi-under">
            <Choice label={shape.label} disabled={disabled}
              value={at < 0 ? <span className="achoice-none">{w.pickOne}</span> : options[at]!.label}
              options={options.map((o) => ({ key: o.value, name: o.label, ...(o.hint ? { sub: o.hint } : {}), selected: o.value === value, pick: () => onChange(o.value, true) }))} />
          </div>
        );
      }
      return (
        <div className={variant === "ideas" ? "choices wi-hints" : "wi-under wi-choices"} role="radiogroup" aria-labelledby={labelledBy}>
          {options.map((o, i) => (
            <button key={o.value} type="button" role="radio" aria-checked={i === at} tabIndex={i === (at < 0 ? 0 : at) ? 0 : -1} disabled={disabled}
              onClick={() => onChange(o.value, true)}
              onKeyDown={(e) => {
                const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
                if (!step) return;
                e.preventDefault();
                const next = (Math.max(0, at) + step + options.length) % options.length;
                onChange(options[next]!.value, true);
                ((e.currentTarget.parentElement!.querySelectorAll("[role=radio]")[next]) as HTMLElement).focus();
              }}>
              {o.label}{o.hint && <small>{o.hint}</small>}
            </button>
          ))}
        </div>
      );
    }
    case "list": {
      if (shape.options?.length) {
        const items = Array.isArray(value) ? value : [];
        const most = Math.min(shape.max ?? MAX_LIST, MAX_LIST);
        return (
          <div className="wi-under cust-chips" role="group" aria-labelledby={labelledBy}>
            {shape.options.map((o) => {
              const on = items.includes(o.value);
              return (
                <button key={o.value} type="button" className="cust-chip" aria-pressed={on} disabled={disabled || (!on && items.length >= most)}
                  onClick={() => onChange(on ? items.filter((x) => x !== o.value) : [...items, o.value], true)}>{o.label}</button>
              );
            })}
          </div>
        );
      }
      return <ListField lang={lang} shape={shape} value={value} labelledBy={labelledBy} disabled={disabled} variant={variant} onChange={onChange} />;
    }
  }
}

export function SettingRows({ lang, settings, values, onChange, disabled }: {
  lang: Lang; settings: Record<string, SettingShape>; values: Record<string, SettingValue>; onChange: (id: string, v: SettingValue, fits: boolean) => void; disabled?: boolean;
}) {
  const w = OPEN_WORDS[lang].customise;
  const base = useId();
  return (
    <ul className="wi-set" aria-label={w.settings}>
      {Object.entries(settings).map(([key, s]) => {
        const id = `${base}-${key}`;
        const v = values[key];
        return (
          <li key={key} data-kind={s.kind}>
            <span className="s-ico" aria-hidden="true"><Mark svg={KIND_ICON[s.kind]} /></span>
            <span className="wi-n" id={id}>{s.label}</span>
            <SettingControl lang={lang} shape={s} value={v} labelledBy={id} disabled={disabled} onChange={(next, fits) => onChange(key, next, fits)} />
          </li>
        );
      })}
    </ul>
  );
}
