import { useState } from "react";
import type { Account, Operation } from "@yourcanvas/protocol/contracts/connection-engine";
import type { Result } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { Task } from "../../lib/types.ts";
import { fixedReads, namedAccounts, readLabel, shownRead, type How, type Shown } from "../run-result.ts";
import { runSummary, stepResults, type StepShown } from "../steps.ts";
import type { Lang } from "../intro/language.ts";
import { localeOf } from "../canvas/format.ts";
import { ChatText } from "./ChatText.tsx";

const WORDS = {
  en: { nothing: "It found nothing.", all: (n: number) => `Show all ${n}`, nothingToDo: "It had nothing to do.", read: "What it read" },
  nl: { nothing: "Niets gevonden.", all: (n: number) => `Alle ${n} tonen`, nothingToDo: "Er was niets te doen.", read: "Wat hij las" },
} satisfies Record<Lang, unknown>;
const engineLang = (lang: Lang) => (lang === "en" ? undefined : "en");

const FIRST = 10;

function Rows({ rows, lang }: { rows: Extract<Shown, { kind: "rows" }>["rows"]; lang: Lang }) {
  const [all, setAll] = useState(false);
  if (!rows.length) return <p className="yc-fine">{WORDS[lang].nothing}</p>;
  const shown = all ? rows : rows.slice(0, FIRST);
  return (
    <>
      <ul className="read-rows">
        {shown.map((r, i) => (
          <li key={i} className="read-row">
            {r.lead && <span className="read-lead">{r.lead}</span>}
            {r.quiet.length > 0 && <span className="read-quiet">{r.quiet.join(" · ")}</span>}
            {r.text?.map((t, j) => <span key={j} className="read-text">{t}</span>)}
          </li>
        ))}
      </ul>
      {shown.length < rows.length && (
        <button type="button" className="yc-button yc-button--small read-more" onClick={() => setAll(true)}>{WORDS[lang].all(rows.length)}</button>
      )}
    </>
  );
}

function Output({ shown, lang }: { shown: Shown; lang: Lang }) {
  switch (shown.kind) {
    case "rows": return <Rows rows={shown.rows} lang={lang} />;
    case "words": return <span className="read-words">{shown.words}</span>;
    case "text": return <pre className="read-pre">{shown.text}</pre>;
    case "fields": return (
      <dl className="read-fields">
        {shown.fields.map(([name, value], i) => (
          <div key={i}><dt>{name}</dt><dd><Output shown={value} lang={lang} /></dd></div>
        ))}
      </dl>
    );
  }
}

function StepOutput({ shown, lang }: { shown: StepShown; lang: Lang }) {
  const { line } = shown;
  return (
    <section className="read-output" aria-label={line.what}>
      <h3 className="read-label">{line.n ? `${line.n}. ` : ""}{line.what}</h3>
      {line.how && <p className="read-how">{line.how}</p>}
      {shown.done && <p className="read-done">{shown.done}</p>}
      {shown.output && <Output shown={shown.output} lang={lang} />}
      {shown.groups && shown.groups.length === 0 && !shown.skipped && <p className="yc-fine">{WORDS[lang].nothingToDo}</p>}
      {shown.groups?.map((g, i) => (
        <section key={i} className="read-item" aria-label={g.label}>
          <h4 className="read-item-label">{g.label}</h4>
          {g.done && <p className="read-done">{g.done}</p>}
          {g.output && <Output shown={g.output} lang={lang} />}
        </section>
      ))}
      {shown.skipped && (
        <div className="read-skipped">
          <p>{shown.skipped.words}</p>
          {shown.skipped.items.length > 0 && (
            <ul>{shown.skipped.items.map((s, i) => <li key={i}><b>{s.label}</b>: {s.reason}</li>)}</ul>
          )}
        </div>
      )}
    </section>
  );
}

export function RunResult({ result, task, accounts, operations, lang = "en" }: { result: Result; task: Task | undefined; accounts: Account[]; operations: Operation[]; lang?: Lang }) {
  const how: How = { lang, locale: localeOf(lang) };
  const steps = stepResults(result, task, accounts, operations, how);
  if (steps) {
    const first = runSummary(result, lang);
    return (
      <>
        {first && <p className="read-summary">{first}</p>}
        {steps.map((s) => <StepOutput key={`${result.run}-${s.line.id}`} shown={s} lang={lang} />)}
      </>
    );
  }
  const reads = fixedReads(result, task?.kind);
  if (!reads) return <ChatText text={result.markdown} />;
  return (
    <>
      <ChatText text={namedAccounts(result.markdown, accounts)} lang={engineLang(lang)} />
      {reads.map((read, i) => {
        const label = reads.length > 1 ? readLabel(read, accounts, operations, lang) : undefined;
        return (
          <section key={`${result.run}-${i}`} className="read-output" aria-label={label ?? WORDS[lang].read}>
            {label && <h3 className="read-label">{label}</h3>}
            <Output shown={shownRead(read.output, how)} lang={lang} />
          </section>
        );
      })}
    </>
  );
}
