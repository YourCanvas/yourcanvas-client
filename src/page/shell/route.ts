import { useEffect, useState, useRef } from "react";

const read = () => location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);

export function useRoute(): string[] {
  const [route, setRoute] = useState(read);
  useEffect(() => {
    const on = () => setRoute(read());
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}

export const hashOf = (route: string[]) => `#/${route.map(encodeURIComponent).join("/")}`;

export function useLinger<T>(value: T | undefined, ms: number): { shown?: T; leaving: boolean } {
  const last = useRef(value);
  const [gone, setGone] = useState(false);
  if (value !== undefined) last.current = value;
  useEffect(() => {
    if (value !== undefined) return setGone(false);
    const t = setTimeout(() => setGone(true), ms);
    return () => clearTimeout(t);
  }, [value === undefined, ms]);
  if (value !== undefined) return { shown: value, leaving: false };
  if (ms <= 0) return { leaving: false };
  return gone ? { leaving: false } : { shown: last.current, leaving: last.current !== undefined };
}
