import { createContext, type ReactNode, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Client } from "../../lib/client.ts";

type Load = ((id: string) => Promise<string | null>) & { hold?: (ids: string[]) => () => void };
const LoadContext = createContext<Load | null>(null);

const MAX_KEPT = 300;

export function pictureLoader(client: Pick<Client, "picture">): Load {
  const kept = new Map<string, Promise<string | null>>();
  const held = new Map<string, number>();
  const trim = () => {
    for (const [id, gone] of kept) {
      if (kept.size <= MAX_KEPT) return;
      if (held.has(id)) continue;
      kept.delete(id);
      void gone.then((u) => u && URL.revokeObjectURL(u));
    }
  };
  const load: Load = (id) => {
    const had = kept.get(id);
    if (had) {
      kept.delete(id);
      kept.set(id, had);
      return had;
    }
    const url = client.picture(id).then((blob) => (blob ? URL.createObjectURL(blob) : null), () => null);
    kept.set(id, url);
    void url.then((u) => u === null && kept.get(id) === url && kept.delete(id));
    trim();
    return url;
  };
  load.hold = (ids) => {
    for (const id of ids) held.set(id, (held.get(id) ?? 0) + 1);
    return () => {
      for (const id of ids) {
        const n = (held.get(id) ?? 1) - 1;
        if (n > 0) held.set(id, n);
        else held.delete(id);
      }
    };
  };
  return load;
}

export function Pictures({ client, children }: { client: Pick<Client, "picture">; children: ReactNode }) {
  const load = useMemo(() => pictureLoader(client), [client]);
  return <LoadContext.Provider value={load}>{children}</LoadContext.Provider>;
}

export const usePictureLoad = () => useContext(LoadContext);

export function usePictures(ids: string[], again?: unknown): Record<string, string | null> {
  const load = usePictureLoad();
  const [pictures, setPictures] = useState<Record<string, string | null>>({});
  const [online, setOnline] = useState(0);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const back = () => setOnline((n) => n + 1);
    addEventListener("online", back);
    return () => ((alive.current = false), removeEventListener("online", back));
  }, []);
  const turn = `${online} ${JSON.stringify(again ?? null)}`;
  const turnNow = useRef(turn);
  turnNow.current = turn;
  const asking = useRef(new Map<string, string>());
  const shown = useRef(ids);
  shown.current = ids;
  useLayoutEffect(() => load?.hold?.(ids), [ids.join(), load]);
  useEffect(() => {
    if (!load) return;
    const ask = (id: string) => {
      asking.current.set(id, turnNow.current);
      void load(id).then((url) => {
        if (!alive.current || !shown.current.includes(id)) return void asking.current.delete(id);
        if (url === null && asking.current.get(id) !== turnNow.current) return ask(id);
        asking.current.delete(id);
        setPictures((old) => ({ ...old, [id]: url }));
      });
    };
    for (const id of ids) if (!asking.current.has(id) && (!(id in pictures) || pictures[id] === null)) ask(id);
  }, [ids.join(), load, turn]);
  return pictures;
}
