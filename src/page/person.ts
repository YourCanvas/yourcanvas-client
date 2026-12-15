import { useEffect, useState } from "react";
import { nameOf } from "../lib/name.ts";
import { useLive } from "./live.tsx";

export function usePersonName(): string | null | undefined {
  const { client, listen } = useLive();
  const [name, setName] = useState<string | null>();
  const [again, setAgain] = useState(0);
  useEffect(() => {
    let gone = false;
    nameOf(client).then((n) => gone || setName(n), () => {});
    return () => void (gone = true);
  }, [client, again]);
  useEffect(() => listen((e) => {
    if (e === "reopened") setAgain((n) => n + 1);
    else if (e.type === "name changed") setName(typeof e.data.name === "string" ? e.data.name : null);
  }), [listen]);
  return name;
}
