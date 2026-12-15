import { useEffect, useState } from "react";
import type { ShownApproval } from "../../lib/client.ts";
import type { Action } from "@yourcanvas/protocol/contracts/connection-engine";
import { hasHidden, hiddenMarks } from "../../lib/hidden.ts";
import { Dialog } from "../components/Dialog.tsx";
import type { Lang } from "../intro/language.ts";
import { useLive } from "../live.tsx";
import { isMcpSource, reviewedFor, left, message, remaining, sendsOut, shownFields, signedOperation, signedTitle, siteOf } from "../words.ts";
import { fieldTitle } from "../input-form.ts";
import { APPROVAL_WORDS, approvalSays } from "./approvals-words.ts";
import { useElicitationCard } from "./Elicitation.tsx";

const valueText = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v, null, 2));

function Shown({ text }: { text: string }) {
  return <>{hiddenMarks(text).map((part, i) => typeof part === "string" ? part : <span key={i} className="hidden-mark">{part.code}</span>)}</>;
}

type Part = string | { $found: string };
const isFound = (v: unknown): v is { $found: string } => !!v && typeof v === "object" && typeof (v as { $found?: unknown }).$found === "string" && Object.keys(v).length === 1;

const only = (v: unknown, key: string): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 1 && Object.hasOwn(v, key);

export function sentParts(v: unknown, depth = 0): Part[] {
  const pad = "  ".repeat(depth);
  const quoted = (t: string) => (depth ? JSON.stringify(t) : t);
  if (isFound(v)) return [v];
  if (only(v, "$literal")) return [depth || typeof v.$literal !== "string" ? JSON.stringify(v.$literal, null, 2).replace(/\n/g, `\n${pad}`) : v.$literal];
  if (only(v, "$join") && Array.isArray(v.$join) && v.$join.every((p) => typeof p === "string" || isFound(p))) {
    const parts = (v.$join as Part[]).map((p) => (typeof p === "string" && depth ? JSON.stringify(p).slice(1, -1) : p));
    return depth ? ['"', ...parts, '"'] : parts;
  }
  if (typeof v === "string") return [quoted(v)];
  const inner = (entries: Array<[string | undefined, unknown]>, open: string, close: string): Part[] => (!entries.length ? [`${open}${close}`] : [
    `${open}\n`,
    ...entries.flatMap(([k, x], i) => [`${pad}  ${k === undefined ? "" : `${JSON.stringify(k)}: `}`, ...sentParts(x, depth + 1), i < entries.length - 1 ? ",\n" : "\n"]),
    `${pad}${close}`,
  ]);
  if (Array.isArray(v)) return inner(v.map((x) => [undefined, x]), "[", "]");
  if (v && typeof v === "object") return inner(Object.entries(v), "{", "}");
  return [JSON.stringify(v) ?? String(v)];
}

function Sent({ parts, found }: { parts: Part[]; found: string }) {
  return <>{parts.map((part, i) => (typeof part === "string" ? <Shown key={i} text={part} /> : <em key={i} className="sent-found">{found}</em>))}</>;
}

export function useLeft(at: string | undefined, bare = false): string {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const every = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(every);
  }, []);
  return at ? (bare ? remaining : left)(at, now) : "";
}

export function useApprovalCard(id: string, lang: Lang = "en") {
  const w = APPROVAL_WORDS[lang];
  const { client, operations, packages, refresh } = useLive();
  const [shown, setShown] = useState<ShownApproval | { error: string }>();
  const [busy, setBusy] = useState<"approve" | "deny">();
  const [done, setDone] = useState<string>();
  const [problem, setProblem] = useState<string>();

  useEffect(() => {
    client.approval(id).then(setShown, (error) => setShown({ error: message(error) }));
  }, [client, id]);
  const timeLeft = useLeft(shown && "ok" in shown && shown.ok ? shown.fields.expiresAt : undefined, true);
  const question = useElicitationCard(id, lang);
  const expired = timeLeft === "Expired";

  const decide = async (how: "approve" | "deny") => {
    if (!shown || !("ok" in shown)) return;
    setBusy(how);
    setProblem(undefined);
    try {
      const after: Action = how === "approve" && shown.ok ? await shown.approve() : await client.deny(id);
      setDone(after.status === "denied" ? said.declined : said.approved);
      refresh();
    } catch (error) {
      setProblem(message(error));
    } finally {
      setBusy(undefined);
    }
  };

  const ready = shown && "ok" in shown;
  const actions = !done && ready && (
    <>
      <button type="button" className="yc-button" disabled={busy !== undefined || expired} onClick={() => decide("deny")}>
        {busy === "deny" ? w.declining : w.decline}
      </button>
      {shown.ok && (
        <button type="button" className="yc-button yc-button--primary" disabled={busy !== undefined || expired} onClick={() => decide("approve")}>
          {busy === "approve" ? w.approving : w.approve}
        </button>
      )}
    </>
  );
  const ok = shown && "ok" in shown && shown.ok ? shown : undefined;
  const operation = ok && signedOperation(operations, ok.fields);
  const said = approvalSays(lang, !ok || sendsOut(operation, reviewedFor(packages, ok.fields.account.source, operation)));
  const title = ok ? signedTitle(operations, ok.fields) : "";
  const mcp = ok !== undefined && isMcpSource(ok.fields.account.source);
  const host = ok?.fields.host ?? "";
  const imapHost = ok?.fields.imapHost ?? "";
  const hosts = host && imapHost && imapHost !== host ? `${host}, ${imapHost}` : host;
  const toolId = mcp ? ok!.fields.operation : ok?.fields.tool ?? "";
  const where = !ok ? "" : mcp ? w.on(ok.fields.account.name, host) : hosts ? w.onVia(ok.fields.account.name, siteOf(packages, ok.fields.account), hosts)
    : w.on(ok.fields.account.name, siteOf(packages, ok.fields.account));
  const fields = !ok ? [] : ok.fields.sends ? Object.entries(ok.fields.sends).map(([k, v]) => [k, k, sentParts(v)] as const)
    : shownFields(ok.input, operation?.input).map(([k, v]) => [k, fieldTitle(operation?.input, k), valueText(v)] as const);
  const hidden = [title, toolId, where, ...fields.flatMap(([, name, v]) => [name, ...(typeof v === "string" ? [v] : v.filter((p): p is string => typeof p === "string"))])].some(hasHidden);
  const body = (
    <>
      {done && <p role="status">{done}</p>}
      {!done && !shown && <p className="yc-fine">{w.reading}</p>}
      {!done && shown && "error" in shown && <p className="wrong" role="alert">{shown.error}</p>}
      {!done && shown && "ok" in shown && !shown.ok && (
        <p className="wrong" role="alert">{w.unsafe} {shown.reason}</p>
      )}
      {!done && shown && "ok" in shown && shown.ok && (
        <>
          {hidden && <p className="wrong" role="alert">{w.hidden}</p>}
          <dl className="facts">
            <div><dt>{w.what}</dt><dd><Shown text={title} />{toolId && <code className="approval-id"><Shown text={toolId} /></code>}</dd></div>
            <div><dt>{w.where}</dt><dd><Shown text={where} /></dd></div>
            <div><dt>{w.left}</dt><dd className={expired ? "wrong" : undefined} aria-live="off">{expired ? w.expired : timeLeft}</dd></div>
          </dl>
          <section aria-label={said.exactly} className="sent">
            <p className="sent-head">{said.exactly}</p>
            {fields.length ? (
              <dl className="sent-fields">
                {fields.map(([k, name, v]) => (
                  <div key={k}><dt><Shown text={name} /></dt><dd>{typeof v === "string" ? <Shown text={v} /> : <Sent parts={v} found={w.found} />}</dd></div>
                ))}
              </dl>
            ) : <p className="sent-none">{w.nothing}</p>}
          </section>
          <p className="yc-fine">{said.fine}</p>
          {problem && <p className="wrong" role="alert">{problem}</p>}
        </>
      )}
    </>
  );
  if (question) return question;
  return { title: done ? w.done : w.title, body, actions: actions || undefined, done: done !== undefined, closeLabel: w.close };
}

export function ApprovalDialog({ id, lang, onClose }: { id: string; lang: Lang; onClose: () => void }) {
  const card = useApprovalCard(id, lang);
  return (
    <Dialog
      title={card.title}
      className="yc-trusted approval"
      closeLabel={card.closeLabel}
      onClose={onClose}
      actions={card.done ? <button type="button" className="yc-button yc-button--primary" data-autofocus onClick={onClose}>{card.closeLabel}</button> : card.actions}
    >
      {card.body}
    </Dialog>
  );
}
