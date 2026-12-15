import { useState } from "react";
import type { Account } from "@yourcanvas/protocol/contracts/connection-engine";
import { SRow } from "../components/Setting.tsx";
import type { Lang } from "../intro/language.ts";
import { useLive } from "../live.tsx";
import { message } from "../words.ts";
import { outsideOrg, shownQuestion } from "./read-questions.ts";
import { SOURCES_WORDS } from "./words.ts";

const short = (text: string) => ([...text].length > 90 ? `${[...text].slice(0, 89).join("")}…` : text);

export function ReadQuestionsRow({ lang, account }: { lang: Lang; account: Account }) {
  const w = SOURCES_WORDS[lang].readQuestions;
  const { client, refresh } = useLive();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const asked = account.readQuestions;
  if (!asked?.allowed) return null;
  const stop = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      await client.engine("PUT", `/accounts/${encodeURIComponent(account.id)}/read-questions`, { allowed: false });
      refresh();
    } catch (error) {
      setProblem(w.failed(message(error, lang)));
    } finally {
      setBusy(false);
    }
  };
  const name = outsideOrg(asked.question) ? w.outside : asked.question ? short(shownQuestion(asked.question)) : w.any;
  return (
    <SRow name={name} sub={problem ?? w.sub} wrong={problem !== undefined}
      end={<button type="button" className="yc-button yc-button--small" disabled={busy} onClick={() => void stop()}>{w.stop}</button>} />
  );
}
