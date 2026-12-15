import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from "react";

export function BtnLabel({ children }: { children: ReactNode }) {
  return <span className="yc-btn__label"><span>{children}</span><span aria-hidden="true">{children}</span></span>;
}

export const Arrow = () => <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;

export const leaveFirst = (go: (hash: string) => void) => (e: MouseEvent<HTMLAnchorElement>) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
  e.preventDefault();
  go(e.currentTarget.getAttribute("href")!);
};

export function Back({ href, label, go, style, onLeave }: { href: string; label: string; go: (hash: string) => void; style?: React.CSSProperties; onLeave?: () => void }) {
  return (
    <a className="back" href={href} style={style} onClick={(e) => {
      onLeave?.();
      leaveFirst(go)(e);
    }}>
      <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3.5 5.5 8l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
      <span>{label}</span>
    </a>
  );
}

export function useScale() {
  const frame = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  useEffect(() => {
    const el = frame.current!;
    const fit = () => setScale(el.clientWidth / 1440);
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    fit();
    return () => watch.disconnect();
  }, []);
  return { frame, scale };
}

export function Copy({ text, label, copied, className, then }: { text: string; label: string; copied: string; className?: string; then?: () => void }) {
  const [done, setDone] = useState(false);
  return (
    <button type="button" className={className} onClick={() => {
      then?.();
      void navigator.clipboard?.writeText(text).then(() => {
        setDone(true);
        setTimeout(() => setDone(false), 2000);
      }, () => {});
    }}>{done ? copied : label}</button>
  );
}
