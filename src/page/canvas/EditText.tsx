import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Tile as TileGiven } from "@yourcanvas/protocol/widget/tiles";
import { LOCALS, MAX_WORDS } from "@yourcanvas/protocol/widget/blocks";
import type { DrawnTile } from "../../lib/canvases.ts";
import { fieldsOf, givenLines, linesOf, partsOfText, withLines } from "../../lib/views.ts";
import { Dialog } from "../components/Dialog.tsx";
import type { Lang } from "../intro/language.ts";
import { SHELL_WORDS } from "../shell/words.ts";
import { message } from "../words.ts";
import { chipLabel, type Binding, fieldWords, type Local, lineText, type Other, ownWords, type Part, type TextContext, writeLine } from "./text.ts";
import { CANVAS_WORDS, type CanvasWords } from "./words.ts";

type Line = "big" | "small";
export interface DrawnPart {
  part: Binding;
  drawn?: Part;
}
const drawnOf = (p: DrawnPart): Part =>
  typeof p.part === "string" ? { text: p.part } : typeof p.part === "object" && "local" in p.part ? { local: p.part.local }
    : typeof p.part === "object" && "widget" in p.part ? { widget: { ...p.part.widget } } : p.drawn ?? { value: null };
/** A space the browser keeps as a non-breaking one is a space again. */
export function partsOf(root: Node, chips: Map<string, DrawnPart>): DrawnPart[] {
  const out: DrawnPart[] = [];
  const words = (text: string) => {
    const clean = text.replace(/\u00a0/g, " ").replace(/[\r\n\t]+/g, " ").replace(/\u200b/g, "");
    if (!clean) return;
    const last = out.at(-1);
    if (last && typeof last.part === "string") last.part = last.part + clean;
    else out.push({ part: clean });
  };
  const walk = (node: Node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) words(child.textContent ?? "");
      else if (child instanceof HTMLElement && child.dataset.chip) {
        const part = chips.get(child.dataset.chip);
        if (part) out.push(part);
      } else if (child instanceof HTMLElement && child.tagName !== "BR") walk(child);
    }
  };
  walk(root);
  return out;
}

let made = 0;

function LineField({ id, label, parts, onParts, w, others, field, autofocus }: {
  id: string; label: string; parts: DrawnPart[]; onParts: (parts: DrawnPart[]) => void; w: CanvasWords; others: Other[];
  field: React.MutableRefObject<{ insert: (part: DrawnPart) => void } | undefined>;
  autofocus?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const chips = useRef(new Map<string, DrawnPart>());
  const caret = useRef<Range>(undefined);
  const chipFor = (p: DrawnPart) => {
    const key = `c${++made}`;
    chips.current.set(key, p);
    const span = document.createElement("span");
    const from = typeof p.part === "object" && "widget" in p.part ? p.part.widget.placement : undefined;
    span.className = "chip" + (from !== undefined && !others.some((o) => o.id === from) ? " gone" : "");
    span.contentEditable = "false";
    span.dataset.chip = key;
    span.textContent = chipLabel(p.part, w, others);
    return span;
  };
  useLayoutEffect(() => {
    const el = box.current!;
    el.replaceChildren(...parts.map((p) => (typeof p.part === "string" ? document.createTextNode(p.part) : chipFor(p))));
  }, []);
  const read = () => onParts(partsOf(box.current!, chips.current));
  const keep = () => {
    const sel = getSelection();
    if (sel?.rangeCount && box.current?.contains(sel.getRangeAt(0).startContainer)) caret.current = sel.getRangeAt(0).cloneRange();
  };
  field.current = {
    insert(part) {
      const el = box.current!;
      // Where the caret stood before the button took the focus: focusing the field again moves it to the start.
      const saved = caret.current;
      el.focus();
      const range = saved && el.contains(saved.startContainer) ? saved : (() => {
        const r = document.createRange();
        r.selectNodeContents(el);
        r.collapse(false);
        return r;
      })();
      range.deleteContents();
      const chip = chipFor(part);
      range.insertNode(chip);
      range.setStartAfter(chip);
      range.collapse(true);
      const sel = getSelection();
      sel?.removeAllRanges();
      sel?.addRange(range);
      caret.current = range.cloneRange();
      read();
    },
  };
  return (
    <div className="grp">
      <label className="lbl" id={`${id}-l`} htmlFor={id}>{label}</label>
      <div id={id} ref={box} className="in tx-line" contentEditable suppressContentEditableWarning role="textbox" aria-multiline="false"
        aria-labelledby={`${id}-l`} data-autofocus={autofocus || undefined} spellCheck
        onInput={() => (read(), keep())} onKeyUp={keep} onMouseUp={keep} onBlur={keep}
        onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
        onPaste={(e) => {
          e.preventDefault();
          document.execCommand("insertText", false, e.clipboardData.getData("text/plain").replace(/[\r\n\t]+/g, " "));
        }} />
    </div>
  );
}

function Values({ w, line, onLocal, picking, onPick }: {
  w: CanvasWords; line: Line; onLocal: (local: Local) => void; picking: boolean; onPick: () => void;
}) {
  return (
    <div className="tx-adds" role="group" aria-label={w.text.dialog.values(line === "big" ? w.text.dialog.big : w.text.dialog.small)}>
      {LOCALS.map((local) => (
        <button key={local} type="button" className="tx-add" onClick={() => onLocal(local)} aria-label={w.text.dialog.add(w.text.locals[local])}>
          <span aria-hidden="true">+ </span>{w.text.locals[local]}
        </button>
      ))}
      <button type="button" className="tx-add pick" aria-expanded={picking} onClick={onPick}><span aria-hidden="true">+ </span>{w.text.dialog.fromWidget}</button>
    </div>
  );
}

function Picker({ w, c, others, onChoose }: { w: CanvasWords; c: TextContext; others: Other[]; onChoose: (part: DrawnPart) => void }) {
  const fields = (o: Other) => fieldsOf(o.tile.view).map(({ field, parts }) => ({ field, said: lineText(writeLine(parts, { ...c, at: o.tile.at }, 1)) })).filter(({ said }) => said.trim() !== "");
  const listed = others.map((o) => ({ o, fields: fields(o) })).filter((x) => x.fields.length);
  if (!listed.length) return <p className="tx-none">{w.text.dialog.nothing}</p>;
  return (
    <div className="tx-pick" role="listbox" aria-label={w.text.dialog.pick}>
      {listed.map(({ o, fields }) => (
        <div key={o.id} role="group" aria-label={o.name}>
          <p className="tx-from" aria-hidden="true">{o.name}</p>
          {fields.map(({ field, said }) => (
            <button key={field} type="button" role="option" aria-selected="false" className="tx-row" onClick={() => onChoose({ part: { widget: { placement: o.id, field } } })}>
              <span>{fieldWords(field, w)}</span><span className="v">{said}</span>
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

export function EditText({ lang, tile, given, placement, c, others, onSave, onClose }: {
  lang: Lang; tile: DrawnTile;
  given: TileGiven;
  placement: number; c: TextContext; others: Other[];
  onSave: (tile: TileGiven) => Promise<void>;
  onClose: () => void;
}) {
  const w = CANVAS_WORDS[lang];
  const d = w.text.dialog;
  const [lines, setLines] = useState<Record<Line, DrawnPart[]>>(() => {
    const own = givenLines(given.view), drawn = linesOf(tile.view);
    const line = (l: Line): DrawnPart[] => partsOfText(own[l]).map((part, i) => ({ part, drawn: drawn[l]?.parts[i] }));
    return { big: line("big"), small: line("small") };
  });
  const [picking, setPicking] = useState<Line>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const fields = { big: useRef<{ insert: (part: DrawnPart) => void }>(undefined), small: useRef<{ insert: (part: DrawnPart) => void }>(undefined) };
  useEffect(() => setProblem(undefined), [lines]);
  const context: TextContext = { ...c, widget: (id) => others.find((o) => o.id === id) };
  const preview = { big: writeLine(lines.big.map(drawnOf), context), small: writeLine(lines.small.map(drawnOf), context) };
  const over = (["big", "small"] as const).find((l) => ownWords(lines[l].map((p) => p.part)) > MAX_WORDS);
  const bigEmpty = lineText(preview.big).trim() === "" && !lines.big.some((p) => typeof p.part !== "string");

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (over) return setProblem(d.tooLong(over === "big" ? d.big : d.small, ownWords(lines[over].map((p) => p.part)), MAX_WORDS));
    if (bigEmpty) return setProblem(d.bigEmpty);
    setBusy(true);
    try {
      await onSave({ ...given, task: tile.task, kind: "text", view: withLines(given.view, lines.big.map((p) => p.part), lines.small.map((p) => p.part)) });
    } catch (error) {
      setProblem(message(error, lang));
      setBusy(false);
    }
  };

  return (
    <Dialog title={d.title} onClose={onClose} closeLabel={SHELL_WORDS[lang].close} className="cv-form-dialog cv-text-dialog">
      <form className="cv-form tx-form" onSubmit={(e) => void save(e)} noValidate data-placement={placement}>
        <div className="tx-preview" aria-live="polite">
          <span className="tx-on">{d.preview}</span>
          <b className="tx-big">{lineText(preview.big) || " "}</b>
          {preview.small.length > 0 && <span className="tx-small">{lineText(preview.small)}</span>}
        </div>
        {(["big", "small"] as const).map((line) => (
          <div key={line} className="tx-line-grp">
            <LineField id={`tx-${line}`} label={line === "big" ? d.big : d.small} parts={lines[line]} w={w} others={others} field={fields[line]}
              autofocus={line === "big"} onParts={(parts) => setLines((old) => ({ ...old, [line]: parts }))} />
            <Values w={w} line={line} picking={picking === line} onPick={() => setPicking((p) => (p === line ? undefined : line))}
              onLocal={(local) => fields[line].current?.insert({ part: { local } })} />
            {picking === line && (
              <Picker w={w} c={c} others={others} onChoose={(part) => {
                fields[line].current?.insert(part);
                setPicking(undefined);
              }} />
            )}
          </div>
        ))}
        <p className="tx-ask">{d.ask}</p>
        {problem && <p className="oops" role="alert">{problem}</p>}
        <div className="yc-actions yc-dialog-actions">
          <button type="button" className="yc-button" onClick={onClose}>{d.cancel}</button>
          <button type="submit" className="yc-button yc-button--primary" disabled={busy}>{d.save}</button>
        </div>
      </form>
    </Dialog>
  );
}
