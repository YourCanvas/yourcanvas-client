import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLive } from "../live.tsx";
import type { MenuPlace } from "./kept.ts";
import type { ShellWords } from "./words.ts";

const $ = (id: string) => document.getElementById(id);
export const menuPart = (id: string) => {
  const el = $(id);
  return el?.closest("#cv-bar") && el.getClientRects().length === 0 ? $("bar-more") : el;
};
const TARGETS: ((menu: MenuPlace) => Element | null | undefined)[] = [
  (m) => $(m === "left" ? "cv-rail" : "cv-bar"),
  (m) => $(m === "left" ? "rail-canvases" : "bar-canvases"),
  () => $("cv-stage")?.querySelector(".cv-tiles > .tile:not(.is-text), .cv-tiles > .cv-empty"),
  () => $("dock-open"),
  (m) => menuPart(m === "left" ? "rail-ideas" : "bar-ideas"),
  (m) => menuPart(m === "left" ? "rail-help" : "bar-help"),
];
export const WIDGET_STEP = 2;
export const byFinger = () => matchMedia("(hover: none)").matches;

export function Tour({ w, name, empty, menu, at, only, onAt, onMenu, size, onEnd }: {
  w: ShellWords; name: string; empty: boolean; menu: MenuPlace; at: number;
  only?: { step: number; words: string[] };
  onAt: (at: number) => void; onMenu: (m: MenuPlace) => void;
  size: unknown; onEnd: () => void;
}) {
  const { client } = useLive();
  const t = w.tour;
  const [ai, setAi] = useState(true);
  useEffect(() => {
    client.harnessSignIns().then((list) => setAi(list.some((s) => s.state === "present")), () => {});
  }, [client]);
  const steps = only ? [only.words] : [t.menu, t.canvases(name), empty ? t.tilesEmpty : t.tiles(byFinger()), ai ? t.assistant : t.assistantNoAi, t.ideas, t.help];
  const last = at === steps.length - 1;
  const [title, text] = steps[at]!;
  const tip = useRef<HTMLElement>(null);
  const [entered, setEntered] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [box, setBox] = useState<{ spot: DOMRect; tip: { x: number; y: number; side: string; arrow: { left?: number; top?: number } } }>();

  const place = () => {
    const target = TARGETS[only?.step ?? at]!(menu), card = tip.current;
    if (!target || !card) return;
    const strip = target.closest<HTMLElement>(".cv-bar, .cv-rail, .cv-stage");
    const slide = new DOMMatrix(strip ? getComputedStyle(strip).transform : "none");
    const now = target.getBoundingClientRect(), pad = 8, gap = 22, edge = 16;
    const top = Math.max(now.top - slide.f, 0), bottom = Math.min(now.bottom - slide.f, innerHeight);
    const r = new DOMRect(now.left - slide.e, top, now.width, Math.max(0, bottom - top));
    const cw = card.offsetWidth, ch = card.offsetHeight;
    const spot = new DOMRect(r.left - pad, r.top - pad, r.width + pad * 2, r.height + pad * 2);
    const inX = (x: number) => Math.max(edge, Math.min(innerWidth - cw - edge, x));
    const inY = (y: number) => Math.max(edge, Math.min(innerHeight - ch - edge, y));
    if (r.height > 240 && r.right + pad + gap + cw <= innerWidth - edge) {
      const y = inY(r.top + 40);
      return setBox({ spot, tip: { x: r.right + pad + gap, y, side: "right", arrow: { top: Math.max(20, Math.min(ch - 38, r.top + 60 - y)) } } });
    }
    const cx = r.left + r.width / 2;
    const x = inX(cx - cw / 2);
    const arrow = { left: Math.max(20, Math.min(cw - 38, cx - x - 9)) };
    if (r.bottom + pad + gap + ch <= innerHeight - edge) return setBox({ spot, tip: { x, y: r.bottom + pad + gap, side: "below", arrow } });
    if (r.top - pad - gap - ch >= edge) return setBox({ spot, tip: { x, y: r.top - pad - gap - ch, side: "above", arrow } });
    setBox({ spot, tip: { x, y: inY(r.bottom - ch - pad), side: "over", arrow: {} } });
  };
  useLayoutEffect(place, [at, ai, size, menu]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      setEntered(true);
      tip.current?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, []);

  const close = () => {
    setLeaving(true);
    setTimeout(() => {
      onEnd();
      menuPart(menu === "left" ? "rail-help" : "bar-help")?.focus({ preventScroll: true });
    }, 300);
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === "Escape") return void (document.querySelector("dialog[open]") || close());
      if ((e.target as Element | null)?.closest?.(".choice")) return;
      if (e.key === "ArrowRight" && !last) onAt(at + 1);
      else if (e.key === "ArrowLeft" && at > 0) onAt(at - 1);
    };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  });

  const hidden = !entered || leaving || !box;
  const pick = (m: MenuPlace) => onMenu(m);
  return (
    <>
      <div className={`spot yc-base${hidden ? " enter" : ""}`} aria-hidden="true"
        style={box ? { width: box.spot.width, height: box.spot.height, transform: `translate(${box.spot.x}px, ${box.spot.y}px)` } : undefined} />
      <section ref={tip} className={`tip yc-base${hidden ? " enter" : ""}`} role="dialog" aria-labelledby="tip-title" aria-describedby="tip-text" tabIndex={-1}
        data-side={box?.tip.side} style={box ? { transform: `translate(${box.tip.x}px, ${box.tip.y}px)` } : undefined}>
        <i className="arrow" aria-hidden="true" style={box?.tip.arrow} />
        <div className="body" key={at}>
          <div className="count">
            <span>{only ? "" : t.of(at + 1, steps.length)}</span>
            <button type="button" className="x" title={t.close} onClick={close}>
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
              <span className="sr-only">{t.close}</span>
            </button>
          </div>
          <h2 id="tip-title">{title}</h2>
          <p id="tip-text">{text}</p>
          {at === 0 && !only && (
            <div className="choice" role="radiogroup" aria-labelledby="tip-title" onKeyDown={(e) => {
              if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
              e.preventDefault();
              e.stopPropagation();
              const next = menu === "top" ? "left" : "top";
              const group = e.currentTarget;
              pick(next);
              requestAnimationFrame(() => group.querySelector<HTMLElement>(`[data-menu="${next}"]`)?.focus());
            }}>
              {(["top", "left"] as const).map((m) => (
                <button key={m} type="button" role="radio" data-menu={m} aria-checked={menu === m} tabIndex={menu === m ? 0 : -1} onClick={() => pick(m)}>
                  <span className={`pic ${m}`} aria-hidden="true"><i className="m" /><i className="t1" /><i className="t2" /><i className="t3" /></span>
                  <span className="lbl">{m === "top" ? t.top : t.left}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="foot">
          <span className="dots" aria-hidden="true">{steps.length > 1 && steps.map((_, k) => <i key={k} className={k === at ? "on" : undefined} />)}</span>
          {at > 0 && <button type="button" className="prev" onClick={() => onAt(at - 1)}>{t.prev}</button>}
          <button type="button" className="yc-btn" onClick={() => (last ? close() : onAt(at + 1))}>
            <span className="yc-btn__label"><span>{last ? t.done : t.next}</span><span aria-hidden="true">{last ? t.done : t.next}</span></span>
          </button>
        </div>
      </section>
    </>
  );
}
