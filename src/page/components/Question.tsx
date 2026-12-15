import { useEffect, useId, useRef, useState } from "react";
import type { Line } from "../conversation.ts";
import { CHAT_WORDS } from "../chat-words.ts";
import type { Lang } from "../intro/language.ts";
import { useAnnounce } from "./Announcer.tsx";
import { Mark } from "../intro/placeholders.tsx";
import { UI_ICON } from "../shell/icons.ts";

const said = new Set<number>();

export function QuestionCard({ line, message, lang, ready, onAnswer }: {
  line: Extract<Line, { kind: "question" }>;
  message: number;
  lang: Lang;
  ready: boolean;
  onAnswer: (text: string) => void;
}) {
  const w = CHAT_WORDS[lang];
  const id = useId();
  const announce = useAnnounce();
  const card = useRef<HTMLElement>(null);
  const [own, setOwn] = useState("");
  const open = line.answer === undefined;
  const n = line.choices.length;

  useEffect(() => {
    if (!open || said.has(message)) return;
    said.add(message);
    announce(w.asks(line.question));
  }, [open, message]);
  const came = useRef(!ready || !said.has(message));
  useEffect(() => {
    if (!open || !ready || !came.current) return;
    came.current = false;
    const at = document.activeElement as HTMLElement | null;
    const free = !at || at === document.body || ((at.matches(".field-text")) && !(at as HTMLInputElement).value);
    if (free) card.current?.querySelector<HTMLElement>(".qo button")?.focus({ preventScroll: true });
  }, [open, ready]);

  if (!open) {
    return (
      <section className="qa answered" aria-labelledby={id}>
        <p className="qh" id={id}>{line.question}</p>
        <p className="qa-ans">
          <span className="yc-sr-only">{w.you}</span>
          {line.answer!.choice !== undefined ? <kbd aria-hidden="true">{line.answer!.choice}</kbd> : <Mark svg={UI_ICON.check} />}
          <span>{line.answer!.text}</span>
        </p>
      </section>
    );
  }

  const choose = (text: string) => {
    if (ready && text.trim()) onAnswer(text.trim());
  };
  const rows = () => [...(card.current?.querySelectorAll<HTMLElement>(".qo button:not(.qa-send), .qo input") ?? [])];
  return (
    <section className="qa" ref={card} aria-labelledby={id} onKeyDown={(e) => {
      const input = (e.target as HTMLElement).tagName === "INPUT";
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const all = rows();
        const at = all.indexOf(e.target as HTMLElement);
        all[(at + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
        return;
      }
      if (input || e.altKey || e.ctrlKey || e.metaKey) return;
      const k = Number(e.key);
      if (!Number.isInteger(k) || k < 1 || k > n + 1) return;
      e.preventDefault();
      if (k <= n) choose(line.choices[k - 1]!);
      else rows().at(-1)?.focus();
    }}>
      <p className="qh" id={id}>{line.question}</p>
      <ol className="qo">
        {line.choices.map((c, i) => (
          <li key={i}>
            <button type="button" aria-disabled={!ready || undefined} onClick={() => choose(c)}>
              <kbd aria-hidden="true">{i + 1}</kbd><span>{c}</span>
              {i === 0 && line.recommended && <em>{w.recommended}</em>}
            </button>
          </li>
        ))}
        <li className="oth">
          <kbd aria-hidden="true">{n + 1}</kbd>
          <input type="text" value={own} maxLength={65536} autoComplete="off" placeholder={w.other} aria-label={w.otherLabel}
            onChange={(e) => setOwn(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
              e.preventDefault();
              choose(own);
            }} />
          <button type="button" className="qa-send" aria-label={w.send} disabled={!ready || !own.trim()} onClick={() => choose(own)}>
            <Mark svg={UI_ICON.send} size={16} />
          </button>
        </li>
      </ol>
      <p className="qf" aria-hidden="true">{w.keys(n)}</p>
    </section>
  );
}
