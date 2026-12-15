import { type CSSProperties, useCallback, useEffect, useRef, useState } from "react";

export const at = (i: number) => ({ "--i": i }) as CSSProperties;

export const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

const LEAVE_MS = 200;

export function useLeave(current: string): { leaving: boolean; go(hash: string, o?: { replace?: boolean; ms?: number }): void } {
  const [from, setFrom] = useState<string>();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const leaving = from !== undefined && from === current;
  useEffect(() => {
    if (from !== undefined && from !== current) setFrom(undefined);
  }, [from, current]);
  useEffect(() => () => clearTimeout(timer.current), []);
  const go = useCallback((hash: string, { replace = false, ms = LEAVE_MS }: { replace?: boolean; ms?: number } = {}) => {
    const move = () => {
      timer.current = undefined;
      if (location.hash === hash) return setFrom(undefined);
      if (replace) location.replace(hash);
      else location.hash = hash;
    };
    if (timer.current) return;
    if (reducedMotion()) return move();
    setFrom(current);
    timer.current = setTimeout(move, ms);
  }, [current]);
  return { leaving, go };
}
