import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Mark } from "../intro/placeholders.tsx";

export interface PopItem {
  label: string;
  icon: string;
  run: () => void;
  value?: string;
  choice?: { label: string; checked: boolean; run: () => void }[];
  sep?: boolean;
  danger?: boolean;
  className?: string;
  checked?: boolean;
  current?: "page" | "true";
}

const ITEMS = "[role=menuitem], [role=menuitemradio]";

export function PopMenu({ label, from, at, items, onClose }: {
  label: string;
  from: HTMLElement;
  at?: { x: number; y: number; clear?: number };
  items: PopItem[]; onClose: (refocus: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>();
  const which = items.map((it) => it.label).join("\n");
  useLayoutEffect(() => {
    const place = () => {
      const pop = ref.current!;
      const r = from.getBoundingClientRect(), pw = pop.offsetWidth, ph = pop.offsetHeight;
      const rail = from.closest(".cv-rail") !== null;
      const clear = at?.clear ?? 0;
      const left = at ? (at.x + clear + pw > innerWidth - 16 ? at.x - clear - pw : at.x + clear) : rail ? r.right + 10 : r.right - pw;
      const top = at ? (at.y + clear + ph > innerHeight - 16 ? at.y - clear - ph : at.y + clear) : rail ? r.top : r.bottom + 8 + ph > innerHeight - 16 ? r.top - 8 - ph : r.bottom + 8;
      const inside = (at: number, size: number, room: number) => Math.max(16, Math.min(room - size - 16, at));
      setPos({ left: inside(left, pw, innerWidth), top: inside(top, ph, innerHeight) });
    };
    place();
    addEventListener("resize", place);
    return () => removeEventListener("resize", place);
  }, [from, at?.x, at?.y, which]);
  useEffect(() => {
    if (pos) ref.current!.querySelector<HTMLElement>(ITEMS)?.focus({ preventScroll: true });
  }, [pos !== undefined, which]);
  useEffect(() => {
    const pop = ref.current!;
    const away = (e: PointerEvent) => {
      if (!pop.contains(e.target as Node) && (at || !from.contains(e.target as Node))) onClose(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [from, at !== undefined]);
  return (
    <div className="pop yc-base" role="menu" aria-label={label} ref={ref}
      onMouseDown={(e) => e.target === e.currentTarget && e.preventDefault()}
      style={pos ? { translate: `${pos.left}px ${pos.top}px` } : { visibility: "hidden" }}
      onKeyDown={(e) => {
        const at = document.activeElement as HTMLElement | null;
        const choice = at?.closest<HTMLElement>(".pop-seg") ?? null;
        if (choice && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
          const segments = [...choice.querySelectorAll<HTMLElement>(ITEMS)];
          const j = segments.indexOf(at!);
          e.preventDefault();
          return void segments[(j + (e.key === "ArrowRight" ? 1 : segments.length - 1)) % segments.length]!.focus();
        }
        const rows = [...ref.current!.querySelectorAll<HTMLElement>(".pop-item")].map((row) => row.querySelector<HTMLElement>(".pop-seg [aria-checked=true]") ?? row.querySelector<HTMLElement>(ITEMS)!);
        const i = rows.findIndex((r) => r === at || (choice !== null && choice.contains(r)));
        if (e.key === "ArrowDown") (e.preventDefault(), rows[(i + 1) % rows.length]!.focus());
        else if (e.key === "ArrowUp") (e.preventDefault(), rows[(i - 1 + rows.length) % rows.length]!.focus());
        else if (e.key === "Escape") (e.stopPropagation(), onClose(true));
        else if (e.key === "Tab") onClose(false);
      }}>
      {items.map((it, i) => (
        <div key={i} className="pop-item" role="none">
          {it.sep && i > 0 && <hr role="separator" />}
          {it.choice ? (
            <div className="pop-seg" role="group" aria-label={it.label}>
              {it.choice.map((c) => (
                <button key={c.label} type="button" role="menuitemradio" aria-checked={c.checked} onClick={() => (onClose(true), c.run())}>{c.label}</button>
              ))}
            </div>
          ) : (
            <button type="button" role={it.checked === undefined ? "menuitem" : "menuitemradio"} aria-checked={it.checked} aria-current={it.current} className={[it.className, it.danger && "danger"].filter(Boolean).join(" ") || undefined} onClick={() => {
              onClose(true);
              it.run();
            }}><Mark svg={it.icon} /><span>{it.label}</span>{it.value !== undefined && <small>{it.value}</small>}</button>
          )}
        </div>
      ))}
    </div>
  );
}
