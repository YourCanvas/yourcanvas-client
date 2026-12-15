import { type ReactNode, useEffect, useId, useState } from "react";
import type { Action } from "@yourcanvas/protocol/contracts/connection-engine";
import { hiddenMarks } from "../../lib/hidden.ts";
import type { Lang } from "../intro/language.ts";
import { useLive } from "../live.tsx";
import { message } from "../words.ts";
import { answerOf, askedFields, isObject } from "./elicitation-form.ts";

type Question = NonNullable<Action["elicitation"]>;

const INPUT_TYPE: Record<string, string> = { email: "email", uri: "url", date: "date", "date-time": "datetime-local" };

const WORDS = {
  en: {
    title: (server: string) => `${server} asks you`,
    lead: "Its server asks this while the action runs. Your answer goes to it as yours.",
    says: (server: string) => `What ${server} says`,
    unknown: "This question can't be shown safely, so it can only be declined.",
    accept: "Send answer", decline: "Decline", cancel: "Cancel", sending: "Sending…",
    accepted: "Sent. The action goes on.", declined: "Declined. Nothing more is sent.", cancelled: "Cancelled. Nothing more is sent.",
    fine: "Decline or Cancel stops the action. Nothing more is sent.",
    optional: "Optional.",
    answered: "You answered",
    yes: "Yes", no: "No",
    gave: { accept: "You answered.", decline: "You declined.", cancel: "You cancelled." },
    byApproval: "Answered by your approval.",
    byEngine: "Your Canvas declined it. Nothing more was sent.",
    answeredBy: (values: string) => `Your approval answered ${values}.`,
  },
  nl: {
    title: (server: string) => `${server} vraagt je iets`,
    lead: "De server vraagt dit terwijl de actie loopt. Je antwoord gaat naar hem als het jouwe.",
    says: (server: string) => `Wat ${server} zegt`,
    unknown: "Deze vraag kan niet veilig getoond worden, dus je kunt hem alleen afwijzen.",
    accept: "Antwoord sturen", decline: "Afwijzen", cancel: "Annuleren", sending: "Versturen…",
    accepted: "Verstuurd. De actie gaat door.", declined: "Afgewezen. Er wordt niets meer verstuurd.", cancelled: "Geannuleerd. Er wordt niets meer verstuurd.",
    fine: "Afwijzen of Annuleren stopt de actie. Er wordt niets meer verstuurd.",
    optional: "Niet verplicht.",
    answered: "Je antwoordde",
    yes: "Ja", no: "Nee",
    gave: { accept: "Je antwoordde.", decline: "Je wees het af.", cancel: "Je annuleerde." },
    byApproval: "Beantwoord met je goedkeuring.",
    byEngine: "Your Canvas wees het af. Er is niets meer verstuurd.",
    answeredBy: (values: string) => `Je goedkeuring antwoordde ${values}.`,
  },
} satisfies Record<Lang, unknown>;

function Shown({ text: t }: { text: string }) {
  return <>{hiddenMarks(t).map((part, i) => (typeof part === "string" ? part : <span key={i} className="hidden-mark">{part.code}</span>))}</>;
}

export function useElicitationCard(id: string, lang: Lang): { title: string; body: ReactNode; actions?: ReactNode; done: boolean; closeLabel: string } | undefined {
  const w = WORDS[lang];
  const { client, actions, refresh } = useLive();
  const ids = useId();
  const listed = actions?.find((a) => a.id === id);
  const [fetched, setFetched] = useState<Question>();
  const [typed, setTyped] = useState<{ question: string; values: Record<string, string | boolean> }>();
  const [busy, setBusy] = useState<"accept" | "decline" | "cancel">();
  const [answered, setAnswered] = useState<{ question: string; server: string; text: string }>();
  const [refused, setRefused] = useState<{ question: string; text: string }>();
  const asking = listed?.status === "asking";
  useEffect(() => {
    if (!asking || listed?.elicitation) return;
    let gone = false;
    client.engine<Action>("GET", `/actions/${encodeURIComponent(id)}`).then((a) => gone || setFetched(a.elicitation), () => {});
    return () => void (gone = true);
  }, [client, id, asking, listed?.elicitation]);
  const shownQuestion = asking ? listed?.elicitation ?? (fetched?.id ? fetched : undefined) : undefined;
  const question = shownQuestion && shownQuestion.id !== answered?.question ? shownQuestion : undefined;
  const done = question ? undefined : answered?.text;
  if (!done && !question) return undefined;
  const values = typed && typed.question === question?.id ? typed.values : {};
  const setValues = (v: Record<string, string | boolean>) => question && setTyped({ question: question.id, values: v });
  const problem = refused && refused.question === question?.id ? refused.text : undefined;
  const fields = question ? askedFields(question.requestedSchema) : undefined;
  const answer = fields ? answerOf(fields, values) : undefined;
  const send = async (how: "accept" | "decline" | "cancel") => {
    if (!question || (how === "accept" && (!answer || !("content" in answer)))) return;
    setBusy(how);
    setRefused(undefined);
    try {
      await client.engine<Action>("POST", `/actions/${encodeURIComponent(id)}/elicitation`,
        { question: question.id, action: how, ...(how === "accept" && answer && "content" in answer ? { content: answer.content } : {}) });
      setAnswered({ question: question.id, server: question.server, text: how === "accept" ? w.accepted : how === "decline" ? w.declined : w.cancelled });
      refresh();
    } catch (error) {
      setRefused({ question: question.id, text: message(error, lang) });
    } finally {
      setBusy(undefined);
    }
  };
  const server = question?.server ?? answered?.server ?? "";
  const body = done ? <p role="status">{done}</p> : (
    <>
      <p className="yc-fine">{w.lead}</p>
      <section aria-label={w.says(server)} className="sent">
        <p className="sent-head">{w.says(server)}</p>
        <p className="elicit-message"><Shown text={question!.message} /></p>
      </section>
      {!fields && <p className="wrong" role="alert">{w.unknown}</p>}
      {fields && fields.length > 0 && (
        <div className="mcp-form elicit-form">
          {fields.map((f) => {
            const id = `${ids}-${f.key}`;
            const help = [f.help, f.required || f.kind === "boolean" ? undefined : w.optional].filter(Boolean).join(" ");
            const set = (v: string | boolean) => setValues({ ...values, [f.key]: v });
            if (f.kind === "boolean") {
              return (
                <label key={f.key} className="mcp-opt" htmlFor={id}>
                  <input id={id} type="checkbox" checked={values[f.key] === true} disabled={busy !== undefined} onChange={(e) => set(e.target.checked)} />
                  <span>{f.label}{f.help && <small> {f.help}</small>}</span>
                </label>
              );
            }
            const common = { id, className: f.kind === "choice" ? "yc-select" : "yc-input", required: f.required, disabled: busy !== undefined, "aria-describedby": help ? `${id}-help` : undefined };
            const value = typeof values[f.key] === "string" ? values[f.key] as string : "";
            return (
              <div className="yc-field" key={f.key}>
                <label className="yc-field-label" htmlFor={id}>{f.label}</label>
                {f.kind === "choice"
                  ? <select {...common} value={value} onChange={(e) => set(e.target.value)}>
                    <option value="">{"–"}</option>
                    {f.options!.map((o, i) => <option key={i} value={String(i)}>{o.label}</option>)}
                  </select>
                  : <input {...common} type={f.kind === "text" ? INPUT_TYPE[f.format ?? ""] ?? "text" : "number"} step={f.kind === "integer" ? 1 : f.kind === "number" ? "any" : undefined}
                    min={f.minimum} max={f.maximum} maxLength={f.maxLength} value={value} autoComplete="off" spellCheck={false} onChange={(e) => set(e.target.value)} />}
                {help && <span className="yc-field-help" id={`${id}-help`}>{help}</span>}
              </div>
            );
          })}
        </div>
      )}
      <p className="yc-fine">{w.fine}</p>
      {problem && <p className="wrong" role="alert">{problem}</p>}
    </>
  );
  const actionsShown = !done && (
    <>
      <button type="button" className="yc-button" disabled={busy !== undefined} onClick={() => void send("cancel")}>{w.cancel}</button>
      <button type="button" className="yc-button" disabled={busy !== undefined} onClick={() => void send("decline")}>{busy === "decline" ? w.sending : w.decline}</button>
      {fields && (
        <button type="button" className="yc-button yc-button--primary" disabled={busy !== undefined || !answer || !("content" in answer)} onClick={() => void send("accept")}>
          {busy === "accept" ? w.sending : w.accept}
        </button>
      )}
    </>
  );
  return { title: w.title(server || "…"), body, actions: actionsShown || undefined, done: done !== undefined, closeLabel: lang === "nl" ? "Sluiten" : "Close" };
}

export function askedLines(receipt: unknown, lang: Lang): { message: string; answer: string }[] {
  const w = WORDS[lang];
  const list = isObject(receipt) && Array.isArray(receipt.elicitations) ? receipt.elicitations : [];
  return list.flatMap((e) => {
    if (!isObject(e) || typeof e.message !== "string") return [];
    const how = e.answer === "accept" || e.answer === "decline" || e.answer === "cancel" ? e.answer : undefined;
    if (!how) return [];
    const values = how === "accept" && isObject(e.content)
      ? new Intl.ListFormat(lang, { type: "conjunction" }).format(Object.values(e.content).map((v) => `“${typeof v === "boolean" ? (v ? w.yes : w.no) : String(v)}”`))
      : "";
    const answer = e.by === "approval" ? (values ? w.answeredBy(values) : w.byApproval) : e.by === "engine" ? w.byEngine : values ? `${w.answered} ${values}.` : w.gave[how];
    return [{ message: e.message, answer }];
  });
}

export function AskedLines({ receipt, lang }: { receipt: unknown; lang: Lang }) {
  const lines = askedLines(receipt, lang);
  if (!lines.length) return null;
  return (
    <ul className="yc-fine elicit-asked">
      {lines.map((l, i) => <li key={i}><span lang={lang === "en" ? undefined : "en"}>“<Shown text={l.message} />”</span> {l.answer}</li>)}
    </ul>
  );
}
