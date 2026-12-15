import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import type { Assistant, Harness } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { HarnessSignInStatus, ModelList } from "../../lib/types.ts";
import { Dialog } from "../components/Dialog.tsx";
import { IconTile } from "../components/Setting.tsx";
import type { Lang } from "../intro/language.ts";
import { useRead } from "../live.tsx";
import { capital, HARNESS_NAMES } from "../words.ts";
import { entryOf, MARKS, whoWords, withModel } from "./assistant.ts";
import { OpenCodeModelRows } from "./OpenCode.tsx";
import { type KeyProvider } from "./providers.ts";
import { ASSISTANT_WORDS, type AssistantWords } from "./words.ts";

interface ChoiceOption {
  key: string;
  name: ReactNode;
  sub?: ReactNode;
  text?: string;
  mark?: string;
  selected: boolean;
  pick: () => void;
}

export function Choice({ label, value, options, disabled, note, search }: {
  label: string; value: ReactNode; options: ChoiceOption[]; disabled?: boolean;
  note?: string; search?: { label: string; none: string };
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const id = useId();
  const items = () => [...(list.current?.querySelectorAll<HTMLElement>("[role=option]") ?? [])];
  const typed = useRef({ text: "", at: 0 });
  const plain = (t: string) => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const words = (o: ChoiceOption) => o.text ?? [o.name, o.sub].filter((x) => typeof x === "string").join(" ");
  const shown = search && query.trim() ? options.filter((o) => plain(words(o)).includes(plain(query.trim()))) : options;
  useEffect(() => {
    if (!open) return setQuery("");
    const into = () => list.current?.scrollIntoView({ block: "nearest" });
    into();
    list.current?.addEventListener("animationend", into, { once: true });
    if (search) box.current?.focus({ preventScroll: true });
    else (items().find((o) => o.getAttribute("aria-selected") === "true") ?? items()[0])?.focus({ preventScroll: true });
    const away = (e: PointerEvent) => {
      if (!list.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) button.current?.focus({ preventScroll: true });
  };
  return (
    <span className="achoice">
      <button ref={button} type="button" className="achoice-value" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined}
        disabled={disabled} onClick={() => setOpen(!open)}>
        <span className="yc-sr-only">{label}: </span><span className="achoice-shown">{value}</span>
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg>
      </button>
      {open && (
        <div className={`achoice-list${options.length > 8 ? " achoice-long" : ""}`} ref={list}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            const all = items();
            const i = all.indexOf(document.activeElement as HTMLElement);
            const inBox = e.target === box.current;
            if (inBox && e.key === "Enter") (e.preventDefault(), shown.length === 1 && (close(true), shown[0]!.pick()));
            else if (inBox && e.key !== "ArrowDown" && e.key !== "Escape" && e.key !== "Tab") return;
            if (e.key === "ArrowDown") (e.preventDefault(), all[Math.min(all.length - 1, i + 1)]?.focus());
            else if (e.key === "ArrowUp") (e.preventDefault(), i <= 0 && search ? box.current?.focus() : all[Math.max(0, i - 1)]?.focus());
            else if (e.key === "Home") (e.preventDefault(), all[0]?.focus());
            else if (e.key === "End") (e.preventDefault(), all.at(-1)?.focus());
            else if (e.key === "Escape") (e.preventDefault(), e.stopPropagation(), close(true));
            else if (e.key === "Tab") close(false);
            else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && e.key !== " ") {
              const now = Date.now();
              typed.current = { text: (now - typed.current.at < 800 ? typed.current.text : "") + plain(e.key), at: now };
              const found = all.find((o) => plain(o.querySelector(".achoice-name")?.textContent ?? "").startsWith(typed.current.text));
              if (found) (e.preventDefault(), found.focus());
            }
          }}>
          {search && (
            <input ref={box} className="achoice-search" type="search" value={query} placeholder={search.label} aria-label={search.label} aria-controls={id}
              autoComplete="off" spellCheck={false} onChange={(e) => setQuery(e.target.value)} />
          )}
          <div role="listbox" id={id} aria-label={label} aria-describedby={note ? `${id}-note` : undefined}>
          {search && shown.length === 0 && <p className="achoice-empty" role="status">{search.none}</p>}
          {shown.map((o) => (
            <button key={o.key} type="button" role="option" aria-selected={o.selected} className="achoice-option" tabIndex={-1}
              onClick={() => (close(true), o.pick())}>
              {o.mark !== undefined && <span className="achoice-mark" aria-hidden="true">{o.mark}</span>}
              <span className="achoice-text"><span className="achoice-name">{o.name}</span>{o.sub && <span className="achoice-sub">{o.sub}</span>}</span>
              <svg className="achoice-check" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
          ))}
          </div>
          {note && <p className="ocm-note" id={`${id}-note`}>{note}</p>}
        </div>
      )}
    </span>
  );
}

export function Row({ name, sub, wrong, children, id, icon }: { name: string; sub?: ReactNode; wrong?: boolean; children: ReactNode; id?: string; icon?: string }) {
  return (
    <div className="yc-sheet-row arow">
      {icon && <IconTile svg={icon} />}
      <div className="yc-sheet-text">
        <span className="yc-sheet-name" id={id}>{name}</span>
        {sub ? <span className={`yc-sheet-sub${wrong ? " wrong" : ""}`}>{sub}</span> : null}
      </div>
      <div className="arow-end">{children}</div>
    </div>
  );
}

export function Segments({ name, labelledBy, value, options, onPick, disabled, problem }: {
  name: string; labelledBy: string; value: string | null; options: { value: string; label: string; title?: string }[];
  onPick: (v: string) => void | false; disabled?: boolean;
  problem?: string;
}) {
  const [picked, setPicked] = useState<string>();
  useEffect(() => setPicked(undefined), [value, problem]);
  const shown = picked ?? value;
  return (
    <div className="yc-segmented" role="radiogroup" aria-labelledby={labelledBy}>
      {options.map((o) => (
        <label key={o.value} className="yc-segment">
          <input type="radio" name={name} checked={shown === o.value} disabled={disabled} onChange={() => onPick(o.value) !== false && setPicked(o.value)} aria-label={o.title} /><span title={o.title}>{o.label}</span>
        </label>
      ))}
    </div>
  );
}

const stateOf = (signIns: HarnessSignInStatus[] | undefined, h: Harness) => signIns?.find((s) => s.harness === h)?.state ?? "none";

export function AssistantRows({ lang, name, value, harnesses, signIns, sub, wrong, onChange, onSignIn, busy, effortSub = true, problem }: {
  lang: Lang;
  name: string;
  value: Assistant | null;
  harnesses: Harness[];
  signIns?: HarnessSignInStatus[];
  sub?: ReactNode;
  wrong?: boolean;
  onChange: (next: Assistant) => void;
  onSignIn: (harness: Harness) => void;
  busy?: boolean;
  effortSub?: boolean;
  problem?: string;
}) {
  const w = ASSISTANT_WORDS[lang];
  const ids = useId();
  const harness = value?.harness ?? harnesses[0]!;
  const list = useRead((c) => c.assistant<ModelList>("models.list", { harness }), [harness], ["assistant"]);
  const shown = list.data?.harness === harness ? list.data : undefined;
  return (
    <>
      <Row name={name} sub={sub} wrong={wrong}>
        {harnesses.length === 1 && value
          ? <span className="arow-value">{whoWords(harness, signIns, lang)}</span>
          : <Choice label={name} disabled={busy} value={value ? whoWords(value.harness, signIns, lang) : <span className="achoice-none">{w.choose}</span>}
            options={harnesses.map((h) => {
              const state = stateOf(signIns, h);
              return {
                key: h, mark: MARKS[h], selected: value?.harness === h, name: whoWords(h, signIns, lang),
                sub: <><i className={`adot${state === "present" ? " on" : ""}`} aria-hidden="true" />{w.state[state]}</>,
                pick: () => (state === "present" ? value?.harness !== h && onChange({ harness: h, model: null, effort: null, typed: false }) : onSignIn(h)),
              };
            })} />}
      </Row>
      {value && (value.harness === "opencode"
        ? <OpenCodeModelRows w={w} list={shown} provider={(signIns?.find((s) => s.harness === "opencode")?.provider ?? undefined) as KeyProvider | undefined} value={value} busy={busy === true}
          problem={problem} ids={ids} onChange={(next) => onChange({ ...value, ...next, typed: true })} />
        : <ModelRows w={w} list={shown} value={value} listProblem={list.error} problem={problem} busy={busy} onChange={onChange} ids={ids} effortSub={effortSub} />)}
    </>
  );
}

const OWN = "";
const MOST_SEGMENTS = 6;

export function ModelRows({ w, list, value, listProblem, problem, busy, onChange, ids, effortSub }: {
  w: AssistantWords; list?: ModelList; value: Assistant; listProblem?: string; problem?: string; busy?: boolean; onChange: (next: Assistant) => void; ids: string; effortSub: boolean;
}) {
  const entry = entryOf(list, value);
  const name = HARNESS_NAMES[value.harness];
  const label = (m: { model: string | null; label: string }) => (m.model === null ? w.own(name) : m.label);
  const shownValue = value.typed
    ? <>{value.model}<small> · {w.typed}</small></>
    : entry ? <>{label(entry)}{entry.newest && <small> · {w.newest}</small>}</>
    : value.model ?? w.own(name);
  return (
    <>
      <Row name={w.model} sub={listProblem} wrong={listProblem !== undefined}>
        <Choice label={w.model} disabled={busy || !list} value={shownValue} note={list?.from === "the driver" && list.note ? w.driverNote : undefined}
          options={(list?.models ?? []).map((m) => ({
            key: m.model ?? "", mark: m.model === null ? "·" : m.label[0]!.toUpperCase(), selected: !value.typed && m.model === value.model, name: label(m),
            sub: m.newest ? capital(w.newest) : undefined,
            pick: () => (value.typed || m.model !== value.model) && onChange(withModel(value, m)),
          }))} />
      </Row>
      {entry && entry.efforts.length > 0 && (
        <Row name={w.effort} sub={effortSub ? w.effortSub : undefined} id={`${ids}-effort`}>
          {(() => {
            const own = entry.defaultEffort === null;
            const shown = value.effort ?? entry.defaultEffort ?? OWN;
            const pick = (effort: string) => onChange({ ...value, effort: effort === OWN ? null : effort });
            if (entry.efforts.length + (own ? 1 : 0) > MOST_SEGMENTS) return (
              <Choice label={w.effort} disabled={busy} value={shown === OWN ? w.own(name) : shown}
                options={[...(own ? [OWN] : []), ...entry.efforts].map((e) => ({
                  key: e, mark: e === OWN ? "·" : e[0]!.toUpperCase(), selected: shown === e, name: e === OWN ? w.own(name) : e, pick: () => shown !== e && pick(e),
                }))} />
            );
            return (
              <Segments name={`${ids}-effort`} labelledBy={`${ids}-effort`} value={shown} disabled={busy} problem={problem}
                options={[...(own ? [{ value: OWN, label: w.auto, title: w.own(name) }] : []), ...entry.efforts.map((e) => ({ value: e, label: e }))]}
                onPick={pick} />
            );
          })()}
        </Row>
      )}
      {value.typed && value.effort && <Row name={w.effort}><span className="arow-value">{value.effort}</span></Row>}
    </>
  );
}

export function ChangeDialog({ lang, from, to, toWho, vendors, following, onKeep, onChange, busy, problem }: {
  lang: Lang;
  from: Harness | undefined;
  to: Harness;
  toWho: string;
  vendors: (h: Harness) => string | null;
  following: { tasks: number; conversations: Partial<Record<Harness, number>> };
  onKeep: () => void;
  onChange: () => void;
  busy: boolean;
  problem?: string;
}) {
  const w = ASSISTANT_WORDS[lang].ask;
  const stay = from ? following.conversations[from] ?? 0 : 0;
  return (
    <Dialog title={w.title} closeLabel={ASSISTANT_WORDS[lang].close} onClose={onKeep} className="change-assistant"
      actions={<>
        <button type="button" className="yc-button" data-autofocus onClick={onKeep}>{from ? w.keep(HARNESS_NAMES[from]) : w.keepNone}</button>
        <button type="button" className="yc-button yc-button--primary" disabled={busy} onClick={onChange}>{w.change}</button>
      </>}>
      <p>{following.tasks > 0 ? w.tasks(following.tasks, toWho) : w.none(toWho)}</p>
      {stay > 0 && <p>{w.stay(stay, HARNESS_NAMES[from!])}</p>}
      {from && vendors(to) && vendors(from) && vendors(to) !== vendors(from) && <p>{w.vendor(vendors(to)!, vendors(from)!)}</p>}
      {problem && <p className="wrong" role="alert">{problem}</p>}
    </Dialog>
  );
}
