import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLanguage } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { UI_ICON } from "../shell/icons.ts";
import { connectWords } from "./words.ts";

export function AwayMark({ at }: { at: "bar" | "rail" }) {
  const [lang] = useLanguage();
  const w = connectWords(lang).mark;
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>();
  const id = useId();

  useLayoutEffect(() => {
    if (!open) return setPos(undefined);
    const r = button.current!.getBoundingClientRect(), cw = card.current!.offsetWidth, ch = card.current!.offsetHeight;
    setPos(at === "rail"
      ? { left: r.right + 10, top: Math.max(16, Math.min(innerHeight - ch - 16, r.top)) }
      : { left: Math.max(12, Math.min(innerWidth - cw - 12, r.left + r.width / 2 - cw / 2)), top: r.bottom + 8 });
  }, [open, at]);

  useEffect(() => {
    if (pos) card.current?.querySelector("a")?.focus({ preventScroll: true });
  }, [pos !== undefined]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!card.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  return (
    <>
      <button type="button" ref={button} className={`away-mark${at === "bar" ? " icon" : " sub"}`} id={`${at}-away`} aria-expanded={open} aria-controls={open ? id : undefined}
        aria-label={w.label} title={open ? undefined : w.label} onClick={() => setOpen(!open)}>
        <Mark svg={UI_ICON.away} />{at === "rail" && <span className="word">{w.label}</span>}
      </button>
      {open && createPortal(
        <div ref={card} id={id} className="away-card yc-base" role="region" aria-labelledby={`${id}-t`}
          style={pos ? { left: pos.left, top: pos.top } : { visibility: "hidden" }}
          onKeyDown={(e) => {
            if (e.key === "Escape") (e.stopPropagation(), e.preventDefault(), setOpen(false), button.current?.focus());
            else if (e.key === "Tab") (e.preventDefault(), setOpen(false), button.current?.focus());
          }}>
          <b id={`${id}-t`}><Mark svg={UI_ICON.away} />{w.label}</b>
          <p>{w.text}</p>
          <a href="#/settings/connect" onClick={() => setOpen(false)}>{w.settings}<Mark svg={UI_ICON.after} /></a>
        </div>,
        button.current?.closest(".yc-shell") ?? document.body,
      )}
    </>
  );
}
