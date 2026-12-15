import { createContext, type ReactNode, useContext, useEffect, useRef } from "react";

export const SheetLeaving = createContext(false);

function tabStops(root: HTMLElement): HTMLElement[] {
  const all = [...root.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, summary, [tabindex]")]
    .filter((el) => el.tabIndex >= 0 && !el.matches(":disabled") && !el.closest("[inert]") && el.checkVisibility());
  const radio = (el: HTMLElement): el is HTMLInputElement => el instanceof HTMLInputElement && el.type === "radio" && el.name !== "";
  return all.filter((el) => {
    if (!radio(el)) return true;
    const group = all.filter((o) => radio(o) && o.name === el.name) as HTMLInputElement[];
    return el.checked || (!group.some((o) => o.checked) && group[0] === el);
  });
}

export function BigSheet({ className, labelledBy, onClose, children }: {
  className: string;
  labelledBy: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const sheet = useRef<HTMLDivElement>(null);
  const leaving = useContext(SheetLeaving);
  useEffect(() => {
    if (leaving) return;
    const raf = requestAnimationFrame(() => {
      if (!sheet.current?.contains(document.activeElement)) sheet.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(raf);
  }, [leaving]);
  useEffect(() => {
    const root = sheet.current!;
    let frame = 0;
    const mark = () => {
      frame = 0;
      for (const nav of root.querySelectorAll<HTMLElement>(".srail nav")) {
        nav.toggleAttribute("data-more", nav.scrollWidth - parseFloat(getComputedStyle(nav).paddingRight) - nav.clientWidth - nav.scrollLeft > 1);
      }
    };
    const soon = () => void (frame ||= requestAnimationFrame(mark));
    const scrolled = (e: Event) => void ((e.target as Element).matches?.(".srail nav") && soon());
    const changes = new MutationObserver(soon);
    changes.observe(root, { childList: true, subtree: true, characterData: true });
    const sizes = new ResizeObserver(soon);
    sizes.observe(root);
    root.addEventListener("scroll", scrolled, true);
    void document.fonts?.ready.then(soon);
    mark();
    return () => {
      cancelAnimationFrame(frame);
      changes.disconnect();
      sizes.disconnect();
      root.removeEventListener("scroll", scrolled, true);
    };
  }, []);
  useEffect(() => {
    if (leaving) return;
    const on = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("dialog[open]") || document.querySelector(".pop")) return;
      e.preventDefault();
      onClose();
    };
    const round = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || e.defaultPrevented || document.querySelector("dialog[open]")) return;
      const notes = [...document.querySelectorAll<HTMLElement>(".yc-unlocked-note")];
      const stops = [...tabStops(sheet.current!), ...notes.flatMap(tabStops)];
      const at = document.activeElement;
      if (!at || (!stops.includes(at as HTMLElement) && !sheet.current!.contains(at))) return;
      const next = stops.includes(at as HTMLElement) ? stops.indexOf(at as HTMLElement) + 1
        : at === sheet.current ? 0 : ((n) => (n === -1 ? stops.length : n))(stops.findIndex((s) => at.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING));
      const prev = stops.includes(at as HTMLElement) ? next - 2 : next - 1;
      const to = e.shiftKey ? stops.at(prev < 0 ? -1 : prev) : stops[next % stops.length];
      if (to) (e.preventDefault(), to.focus());
    };
    document.addEventListener("keydown", on);
    document.addEventListener("keydown", round);
    return () => {
      document.removeEventListener("keydown", on);
      document.removeEventListener("keydown", round);
    };
  });
  return (
    <>
      <div className={`ideas-dim${leaving ? " out" : ""}`} onClick={leaving ? undefined : onClose} aria-hidden="true" />
      <div className={`big-sheet ${className} yc-base${leaving ? " out" : ""}`} ref={sheet} tabIndex={-1} role={leaving ? undefined : "dialog"} aria-modal={leaving ? undefined : true}
        aria-labelledby={leaving ? undefined : labelledBy} aria-hidden={leaving || undefined} inert={leaving}>
        {children}
      </div>
    </>
  );
}
