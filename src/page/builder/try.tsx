import { type CSSProperties, useEffect, useState } from "react";
import type { Canvas, Result } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { Outcome } from "@yourcanvas/protocol/codes";
import type { DrawnTile } from "../../lib/canvases.ts";
import type { Client } from "../../lib/client.ts";
import type { Proposal } from "../../lib/types.ts";
import { outcomeSentence } from "../code-words.ts";
import { useFlowConsent } from "../components/Steps.tsx";
import type { Lang } from "../intro/language.ts";
import { useLive } from "../live.tsx";
import { message } from "../words.ts";
import { BUILD_WORDS } from "./words.ts";
import { wallStyle } from "../wall/own.ts";

export interface Tried {
  ok: boolean;
  outcome: Outcome;
  result: Result | null;
  tile: DrawnTile | null;
  options: DrawnTile[] | null;
}

interface Kept {
  trying?: Promise<unknown>;
  tried?: Tried | { problem: string };
}
const kept = new Map<number, Kept>();
const keptOf = (id: number): Kept => kept.get(id) ?? {};

export const added = new Map<number, { tile: number; on: string[]; canvas: number } | { tile: number; saved: true } | { tile: number; changed: true } | { tile: number; idea: true }>();

export function forgetPlaced(tile: number) {
  for (const [id, a] of added) if (a.tile === tile) added.delete(id);
}

export interface Placed {
  tile: number;
  placement: number;
  task: string;
  canvas: string;
}

export const wallPiece = (canvas?: Canvas): CSSProperties => {
  return wallStyle(canvas?.wall);
};

function tryWhy(outcome: Outcome, lang: Lang): string {
  const nl = lang === "nl";
  if (outcome.kind === "waiting for you") return nl ? "het wacht op je goedkeuring onder Goedkeuringen." : "it waits for your approval under Approvals.";
  if (outcome.kind === "sign in again") return nl ? "een account onder Bronnen is uitgelogd." : "an account under Sources is signed out.";
  if (outcome.kind === "cancelled") return nl ? "het is gestopt." : "it was stopped.";
  if (outcome.kind === "at limit") return nl ? "het stopte bij zijn grens van beurten of tijd." : "it stopped at its limit of turns or time.";
  return outcomeSentence(outcome, lang);
}

export const flowsOf = (client: Client, id: number) =>
  client.assistant<{ proposals: Proposal[] }>("proposal.list").then(({ proposals }) => proposals.find((x) => x.id === id)?.flows ?? []);

export function useTry(p: Proposal | undefined, ask: ReturnType<typeof useFlowConsent>["ask"], lang: Lang) {
  const { client, refresh } = useLive();
  const [trying, setTrying] = useState(false);
  const [, rerender] = useState(0);
  const changed = () => rerender((n) => n + 1);
  useEffect(() => {
    const going = p && keptOf(p.id).trying;
    if (!going) return;
    setTrying(true);
    void going.catch(() => {}).finally(() => (rerender((n) => n + 1), setTrying(false)));
  }, [p?.id]);
  const tryIt = (then?: (answer: Tried) => void) => {
    if (!p) return;
    setTrying(true);
    ask({
      flows: p.flows ?? [], read: () => flowsOf(client, p.id), accept: "try",
      send: (accepted) => {
        const going = client.assistant<Tried>("proposal.run", { id: p.id, ...(accepted.length ? { flows: accepted } : {}) }).then(
          (answer) => (kept.set(p.id, { ...keptOf(p.id), tried: answer, trying: undefined }), answer),
          (error) => {
            kept.set(p.id, { ...keptOf(p.id), trying: undefined });
            throw error;
          });
        kept.set(p.id, { ...keptOf(p.id), trying: going });
        return going;
      },
      done: (answer) => (changed(), then?.(answer as Tried)),
    }).catch((error) => (kept.set(p.id, { ...keptOf(p.id), tried: { problem: message(error) } }), changed())).finally(() => (setTrying(false), refresh()));
  };
  const w = BUILD_WORDS[lang];
  const tried = p && keptOf(p.id).tried;
  const drawn = tried && "ok" in tried && tried.ok ? tried.tile : null;
  const options = tried && "ok" in tried && tried.ok && tried.options?.length ? tried.options : null;
  const failed = tried && ("problem" in tried ? tried.problem : !tried.ok ? w.failed(tryWhy(tried.outcome, lang)) : !tried.tile && !options ? w.noTile : undefined);
  const begun = tried !== undefined || (!!p && keptOf(p.id).trying !== undefined);
  return { trying, tried: begun, tryIt, drawn, options, failed };
}
