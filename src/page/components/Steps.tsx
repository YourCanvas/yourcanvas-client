import { useState } from "react";
import type { Assistant } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { DefaultAssistant, Flow, Task } from "../../lib/types.ts";
import type { Lang } from "../intro/language.ts";
import { useLive, useRead } from "../live.tsx";
import { answering } from "../assistant/assistant.ts";
import { flowWords, questionLine, sameFlows, stepLines } from "../steps.ts";
import { Dialog } from "./Dialog.tsx";

const STEPS_WORDS = {
  en: {
    chain: "What it does, step by step", asks: "Asks for your approval each time",
    title: "What goes from one site to another", back: "Go back", close: "Close", accept: "Accept", try: "Accept and try it", save: "Accept and save",
    again: "The task changed since you looked. This is what it sends now.",
    lead: "This task takes what it reads on one account and uses it on another. Each time it runs:",
    flows: "Its flows",
    fine: "You accept this once, for this task as it is. If a flow changes, you are asked again. Actions still wait for your approval each time.",
  },
  nl: {
    chain: "Wat hij doet, stap voor stap", asks: "Vraagt elke keer om je goedkeuring",
    title: "Wat er van de ene site naar de andere gaat", back: "Terug", close: "Sluiten", accept: "Accepteren", try: "Accepteren en proberen", save: "Accepteren en bewaren",
    again: "De taak is veranderd sinds je keek. Dit is wat hij nu verstuurt.",
    lead: "Deze taak neemt wat hij op het ene account leest en gebruikt het op een ander. Elke keer dat hij draait:",
    flows: "Wat hij doorgeeft",
    fine: "Je accepteert dit één keer, voor deze taak zoals hij nu is. Verandert wat hij doorgeeft, dan vragen we het opnieuw. Acties wachten nog steeds elke keer op je goedkeuring.",
  },
} satisfies Record<Lang, unknown>;

export function StepChain({ task, pin, lang = "en" }: { task: Task; pin?: Assistant | null; lang?: Lang }) {
  const { accounts, operations } = useLive();
  const asks = task.kind === "one question" && !pin;
  const d = useRead((c) => (asks ? c.assistant<DefaultAssistant>("default.get") : Promise.resolve(undefined)), [asks], ["assistant"]).data;
  const w = STEPS_WORDS[lang];
  const lines = stepLines(task, accounts, operations, lang);
  const last = questionLine(task, lang, pin?.harness ?? (d && answering(d)?.harness));
  if (!lines.length) return null;
  return (
    <ol className="step-chain" aria-label={w.chain}>
      {lines.map((l) => (
        <li key={l.id} className="step-line">
          <span className="step-n" aria-hidden="true">{l.n}</span>
          <span className="step-words">
            <span className="step-what">{l.what}</span>
            {l.how && <span className="step-how">{l.how}</span>}
            {l.action && <span className="step-asks">{w.asks}</span>}
          </span>
        </li>
      ))}
      {last && (
        <li className="step-line step-then">
          <span className="step-n" aria-hidden="true">{lines.length + 1}</span>
          <span className="step-words"><span className="step-how">{last}</span></span>
        </li>
      )}
    </ol>
  );
}

interface FlowRequest {
  flows: Flow[];
  send: (flows: Flow[]) => Promise<unknown>;
  read: () => Promise<Flow[]>;
  done?: (answer: unknown) => void;
  accept: "accept" | "try" | "save";
}

type Asking = FlowRequest & { again: boolean; settle: (error?: unknown) => void };

export function useFlowConsent(lang: Lang = "en") {
  const [asking, setAsking] = useState<Asking>();

  const ask = (o: FlowRequest) => new Promise<void>((resolve, reject) => {
    const settle = (error?: unknown) => (error === undefined ? resolve() : reject(error));
    if (o.flows.length) return setAsking({ ...o, again: false, settle });
    void send({ ...o, again: false, settle }, []);
  });

  async function send(a: Asking, flows: Flow[]) {
    let answer;
    try {
      answer = await a.send(flows);
    } catch (error) {
      const now = await a.read().catch(() => flows);
      if (now.length && !sameFlows(now, flows)) return setAsking({ ...a, flows: now, again: true });
      return a.settle(error);
    }
    a.done?.(answer);
    a.settle();
  }

  const consent = asking && (
    <FlowConsent lang={lang} flows={asking.flows} again={asking.again} accept={asking.accept}
      onAccept={() => (setAsking(undefined), void send(asking, asking.flows))} onBack={() => (setAsking(undefined), asking.settle())} />
  );
  return { ask, consent };
}

function FlowConsent({ lang, flows, again, accept, onAccept, onBack }: {
  lang: Lang; flows: Flow[]; again: boolean; accept: FlowRequest["accept"]; onAccept: () => void; onBack: () => void;
}) {
  const { accounts, operations, packages } = useLive();
  const w = STEPS_WORDS[lang];
  return (
    <Dialog title={w.title} className="yc-trusted approval flows" closeLabel={w.close} onClose={onBack}
      actions={<>
        <button type="button" className="yc-button" onClick={onBack}>{w.back}</button>
        <button type="button" className="yc-button yc-button--primary" onClick={onAccept}>{w[accept]}</button>
      </>}>
      {again && <p className="wrong" role="alert">{w.again}</p>}
      <p>{w.lead}</p>
      <ul className="flow-list" aria-label={w.flows}>
        {flows.map((f, i) => <li key={i}>{flowWords(f, accounts, operations, packages, lang)}</li>)}
      </ul>
      <p className="yc-fine">{w.fine}</p>
    </Dialog>
  );
}
