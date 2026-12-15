import { useEffect, useId, useRef, useState } from "react";
import { type Lang, LANGUAGES } from "./language.ts";

const FLAGS: Record<Lang, string> = {
  en: '<svg viewBox="0 0 60 60" aria-hidden="true"><rect width="60" height="60" fill="#012169"/><path d="M0 0l60 60M60 0L0 60" stroke="#fff" stroke-width="12"/><path d="M0 0l60 60M60 0L0 60" stroke="#c8102e" stroke-width="4"/><path d="M30 0v60M0 30h60" stroke="#fff" stroke-width="18"/><path d="M30 0v60M0 30h60" stroke="#c8102e" stroke-width="10"/></svg>',
  nl: '<svg viewBox="0 0 60 60" aria-hidden="true"><rect width="60" height="20" fill="#ae1c28"/><rect y="20" width="60" height="20" fill="#fff"/><rect y="40" width="60" height="20" fill="#21468b"/></svg>',
};

const Flag = ({ lang }: { lang: Lang }) => <span className="flag" dangerouslySetInnerHTML={{ __html: FLAGS[lang] }} />;

export function LanguagePicker({ lang, label, onChoose }: { lang: Lang; label: string; onChoose: (lang: Lang) => void }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const field = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const current = LANGUAGES.find((l) => l.id === lang)!;

  const show = () => {
    setActive(LANGUAGES.findIndex((l) => l.id === lang));
    setOpen(true);
  };
  const close = (focusField = true) => {
    setOpen(false);
    if (focusField) field.current?.focus();
  };
  const choose = (next: Lang) => {
    onChoose(next);
    close();
  };
  useEffect(() => {
    if (open) list.current?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && close(false);
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);

  return (
    <div className="lang" ref={box}>
      <button type="button" ref={field} className="lang-field" aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${current.name}`}
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            show();
          }
        }}>
        <Flag lang={lang} /><span>{current.name}</span>
        <svg className="chev" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && (
        <ul className="lang-list" ref={list} role="listbox" aria-label={label} tabIndex={-1} aria-activedescendant={`${id}-${LANGUAGES[active]!.id}`}
          onKeyDown={(e) => {
            const last = LANGUAGES.length - 1;
            if (e.key === "ArrowDown") setActive((a) => Math.min(last, a + 1));
            else if (e.key === "ArrowUp") setActive((a) => Math.max(0, a - 1));
            else if (e.key === "Home") setActive(0);
            else if (e.key === "End") setActive(last);
            else if (e.key === "Enter" || e.key === " ") choose(LANGUAGES[active]!.id);
            else if (e.key === "Escape") close();
            else if (e.key === "Tab") return close(false);
            else return;
            e.preventDefault();
          }}>
          {LANGUAGES.map((l, i) => (
            <li key={l.id} id={`${id}-${l.id}`} role="option" lang={l.id} aria-selected={l.id === lang} className={i === active ? "active" : undefined}
              onPointerEnter={() => setActive(i)} onClick={() => choose(l.id)}>
              <Flag lang={l.id} />{l.name}
              <svg className="tick" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
