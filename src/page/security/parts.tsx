import { type ReactNode, useEffect, useId, useState } from "react";
import type { Client } from "../../lib/client.ts";
import { answer, FrontDoorError } from "../../lib/errors.ts";
import { problemWords } from "../words.ts";
import type { SecurityWords } from "./words.ts";

export function refusalWords(w: SecurityWords, error: unknown): { said: string; word?: number } {
  const coded = error instanceof FrontDoorError ? error.coded : undefined;
  switch (coded?.code) {
    case "phrase word unknown": return { said: w.notInList(coded.word), word: coded.word };
    case "password wrong": return { said: w.wrongPassword };
    case "phrase wrong": return { said: w.wrongPhrase };
    case "phrase word count": return { said: w.allTwelve };
    case "password empty": return { said: w.empty };
    case "not remembered": return { said: w.notRemembered };
    default: return { said: problemWords(error) };
  }
}

export interface Brake {
  left: number;
  given: number;
  hit(error: unknown): boolean;
}

export function useBrake(): Brake {
  const [until, setUntil] = useState(0);
  const [given, setGiven] = useState(0);
  const [now, setNow] = useState(Date.now);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  useEffect(() => {
    if (left <= 0) return;
    const tick = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(tick);
  }, [left > 0]);
  return {
    left,
    given,
    hit(error) {
      if (!(error instanceof FrontDoorError) || error.status !== 429) return false;
      const at = Date.now();
      const wait = error.retryAfter ?? 30;
      setNow(at);
      setGiven(wait);
      setUntil(at + wait * 1000);
      return true;
    },
  };
}

export function FieldSaid({ id, w, brake, problem }: { id?: string; w: SecurityWords; brake: Brake; problem?: string }) {
  if (brake.left > 0) {
    return (
      <span id={id} className="yc-field-error">
        <span aria-hidden="true">{w.tooMany(brake.left)}</span>
        <span className="yc-sr-only" role="alert">{w.tooMany(brake.given)}</span>
      </span>
    );
  }
  if (problem) return <span id={id} className="yc-field-error" role="alert">{problem}</span>;
  return null;
}

export function PhraseWords({ w, phrase }: { w: SecurityWords; phrase: string[] }) {
  return (
    <ol className="enc-words" aria-label={w.twelve}>
      {phrase.map((word, i) => <li key={i}><i aria-hidden="true">{i + 1}</i><span className="yc-sr-only">{w.word(i + 1)}: </span>{word}</li>)}
    </ol>
  );
}

export type StoreKind = "keychain" | "windows" | "keyring";
const KINDS: readonly unknown[] = ["keychain", "windows", "keyring"] satisfies StoreKind[];

export function useRemembering(client: Client, where: "browser" | "program"): StoreKind | null | undefined {
  const [kind, setKind] = useState<StoreKind | null>();
  useEffect(() => {
    if (where === "browser") return setKind(null);
    let gone = false;
    client.sender.send("GET", "/program/status").then((r) => r.json()).then(
      (status: { remember?: StoreKind | null }) => gone || setKind(KINDS.includes(status.remember) ? status.remember! : null),
      () => gone || setKind(null),
    );
    return () => {
      gone = true;
    };
  }, [client, where]);
  return kind;
}

export async function program(client: Client, what: "remember" | "unlock" | "forget", password?: string): Promise<void> {
  let res: Response;
  try {
    res = await client.sender.send("POST", `/program/${what}`, password === undefined ? undefined : JSON.stringify({ password }));
  } catch {
    throw new FrontDoorError("The front door cannot be reached.", 0);
  }
  await answer(res);
}

export function RememberTick({ w, kind, on, onChange, disabled, children }: {
  w: SecurityWords; kind: StoreKind; on: boolean; onChange: (on: boolean) => void; disabled?: boolean; children?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="enc-check">
      <input id={id} type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} disabled={disabled} aria-describedby={`${id}-text`} />
      <label htmlFor={id}>{w.remember}</label>
      <span id={`${id}-text`}>{w.rememberText[kind]}</span>
      {children}
    </div>
  );
}
