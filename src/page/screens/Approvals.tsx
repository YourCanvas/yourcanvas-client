import { useState } from "react";
import type { Action } from "@yourcanvas/protocol/contracts/connection-engine";
import type { Conversation, Result } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { Flow, Proposal, Task } from "../../lib/types.ts";
import { RunResult } from "../components/RunResult.tsx";
import { StepChain, useFlowConsent } from "../components/Steps.tsx";
import { Dialog } from "../components/Dialog.tsx";
import { Page, Sheet, SheetRow } from "../components/Page.tsx";
import { titleOf, useLive, useRead } from "../live.tsx";
import { ago, message, operationFor, outcomeWords, remaining, reviewedFor, sendsOut, shownFields } from "../words.ts";
import { accept as acceptWithTile, acceptText, withTile } from "../builder/build.ts";
import { keptCanvas } from "../shell/kept.ts";
import { canvasCommands } from "../../lib/canvases.ts";
import type { Outcome } from "@yourcanvas/protocol/codes";
import type { DrawnTile } from "../../lib/canvases.ts";
import { sourceLine, TileAlone } from "../canvas/CanvasView.tsx";
import { ChooseDialog, useWidth } from "../builder/options.tsx";
import { CHAT_WORDS } from "../chat-words.ts";
import { wallPiece } from "../builder/try.tsx";
import type { Lang } from "../intro/language.ts";
import { SHELL_WORDS } from "../shell/words.ts";
import { APPROVALS_WORDS, sentence, settledWords } from "./approvals-words.ts";
import { reasonWords } from "../code-words.ts";
import { fieldTitle } from "../input-form.ts";
import { SettingsDiff } from "./SettingsProposal.tsx";
import { AskedLines } from "./Elicitation.tsx";

export const GROUPS = ["tasks", "earlier"] as const;
export type Group = (typeof GROUPS)[number];
export type ApprovalsPart = "waiting" | Group;

export const waitingActions = (actions: Action[] | undefined, now = Date.now()) =>
  (actions ?? []).filter((a) => (a.status === "pending" && Date.parse(a.expiresAt) > now) || a.status === "asking");

export const unsureActions = (actions: Action[] | undefined) => (actions ?? []).filter((a) => a.status === "uncertain" && !a.settledBy);

type Tried = { outcome: Outcome; ok: boolean; result: Result | null; tile?: DrawnTile | null; options?: DrawnTile[] | null } | string;

function TriedDialog({ lang, answer, task, widget, onClose }: { lang: Lang; answer: Tried; task: Task | undefined; widget: boolean; onClose: () => void }) {
  const { accounts, operations, packages } = useLive();
  const w = APPROVALS_WORDS[lang];
  return (
    <Dialog title={w.howItWent} className="wide" closeLabel={w.close} onClose={onClose} actions={<button type="button" className="yc-button yc-button--primary" data-autofocus onClick={onClose}>{w.close}</button>}>
      {typeof answer === "string"
        ? <p className="wrong" role="alert">{answer}</p>
        : <>
          <p className={answer.ok ? undefined : "wrong"}>{outcomeWords(answer.outcome, lang)}</p>
          {widget
            ? answer.ok && answer.tile && <TriedTile lang={lang} tile={answer.tile} line={sourceLine(answer.tile, packages, accounts)} />
            : answer.result && <div className="result"><RunResult result={answer.result} task={task} accounts={accounts} operations={operations} lang={lang} /></div>}
          <p className="yc-fine">{w.onlyATry}</p>
        </>}
    </Dialog>
  );
}

function TriedTile({ lang, tile, line }: { lang: Lang; tile: DrawnTile; line: string }) {
  const [box, width] = useWidth<HTMLElement>();
  const side = Math.min(320, width - 24);
  return (
    <figure className="opt-tile tried-tile" style={{ ...wallPiece(), height: side > 0 ? side + 24 : undefined }} ref={box}>
      {side > 0 && <TileAlone hidden={false} tile={tile} line={line} lang={lang} width={side} height={side} />}
    </figure>
  );
}

export function approvalsCounts(actions: Action[] | undefined, proposals: Proposal[] | undefined): Record<ApprovalsPart, number> {
  const waiting = waitingActions(actions).length;
  const tasks = proposals?.length ?? 0;
  return { waiting: waiting + unsureActions(actions).length + tasks, tasks, earlier: (actions ?? []).length - waiting };
}

export function Approvals({ lang, part, onOpen }: { lang: Lang; part: ApprovalsPart; onOpen: (id: string) => void }) {
  const w = APPROVALS_WORDS[lang];
  const { client, actions: read, proposals, listsProblem, proposalsProblem, accounts, operations, packages, refresh } = useLive();
  const [busy, setBusy] = useState<string>();
  const [tried, setTried] = useState<{ answer: Tried; task: Task | undefined; widget: boolean }>();
  const [choosing, setChoosing] = useState<{ p: Proposal; drawn: DrawnTile[] | null; adding?: number }>();
  const [problem, setProblem] = useState<string>();
  const talks = useRead((c) => c.assistant<{ conversations: Conversation[] }>("conversation.list"), [], ["conversations"]);
  const { ask, consent } = useFlowConsent(lang);
  const tasks = proposals ?? [];
  const waitingPart = part === "waiting";
  const shown = { tasks: (waitingPart && tasks.length > 0) || part === "tasks" };
  const title = SHELL_WORDS[lang].inApprovals.parts[part];

  if (!read) return <Page title={title} lead={listsProblem ? <span className="wrong">{listsProblem}</span> : w.reading}>{null}</Page>;
  const waiting = waitingActions(read);
  const unsure = unsureActions(read);
  const settled = read
    .filter((a) => !waiting.includes(a))
    .sort((a, b) => Date.parse(b.askedAt) - Date.parse(a.askedAt))
    .slice(0, 10);
  const account = (a: Action) => accounts.find((x) => x.id === a.account)?.name ?? a.account;
  const count = SHELL_WORDS[lang].waiting({ actions: waiting.length, tasks: tasks.length });
  const left = (at: string) => {
    const r = remaining(at);
    return r === "Expired" ? w.expired : w.left(r);
  };

  const act = async (key: string, work: () => Promise<unknown>) => {
    setBusy(key);
    setProblem(undefined);
    try {
      await work();
    } catch (error) {
      setProblem(message(error, lang));
    } finally {
      setBusy(undefined);
      refresh();
    }
  };
  const settle = (a: Action, how: "done" | "again") => act(`${how} ${a.id}`, async () => {
    const after = await client.engine<Action>("POST", `/actions/${encodeURIComponent(a.id)}/${how}`);
    if (how === "again") onOpen(after.id);
  });
  const operationOf = (a: Action) => operationFor(operations, a.source, a.operation, a.digest);
  const approvedWith = (a: Action) => shownFields(JSON.parse(a.input) as Record<string, unknown>, operationOf(a)?.input)
    .map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v, null, 2)] as const);
  const identifying = (a: Action) => {
    const fields = approvedWith(a);
    const line = (fields.find(([k]) => k === "subject") ?? fields[0])?.[1].split("\n")[0]?.trim() ?? "";
    return line.length > 80 ? `${line.slice(0, 79)}…` : line;
  };
  const settledLine = (a: Action) => {
    const said = settledWords(w, a, sendsOut(operationOf(a), reviewedFor(packages, a.source, operationOf(a))));
    if (!a.reason) return said;
    const input = a.reasonInput === null ? null : fieldTitle(operationOf(a)?.input, a.reasonInput);
    return `${sentence(said)} ${reasonWords(a.reason, lang, input)}`;
  };
  const flowsNow = (id: number) => () => client.assistant<{ proposals: Proposal[] }>("proposal.list").then(({ proposals: now }) => now.find((x) => x.id === id)?.flows ?? []);
  const withFlows = (flows: Flow[]) => (flows.length ? { flows } : {});
  const tryIt = (p: Proposal) => act(`try ${p.id}`, () => ask({
    flows: p.flows ?? [], read: flowsNow(p.id), accept: "try",
    send: (flows) => client.assistant<Tried>("proposal.run", { id: p.id, ...withFlows(flows) }),
    done: (answer) => {
      const a = answer as Exclude<Tried, string>;
      if (p.options?.length && a.ok && a.options?.length) setChoosing({ p, drawn: a.options });
      else setTried({ answer: a, task: p.task, widget: !!p.tile || !!p.options?.length });
      refresh();
    },
  }).catch((e) => setTried({ answer: message(e, lang), task: p.task, widget: false })));
  const onCanvas = async (p: Proposal, flows: Flow[], option?: number) => {
    const list = await canvasCommands(client).list();
    const canvas = list.find((c) => c.id === keptCanvas(localStorage)) ?? list[0];
    if (!canvas) throw new Error(w.noCanvas);
    return acceptWithTile(client, p, { canvases: [canvas.id], look: "standard", flows, ...(option === undefined ? {} : { option }) });
  };
  const accept = (p: Proposal, option?: number) => act(`yes ${p.id}`, () => ask({
    flows: p.flows ?? [], read: flowsNow(p.id), accept: "accept",
    send: (flows) => (withTile(p) ? onCanvas(p, flows, option) : p.widget != null ? acceptText(client, p, flows) : client.assistant("proposal.yes", { id: p.id, ...withFlows(flows) })),
    done: () => (option === undefined || setChoosing(undefined), refresh()),
  }));
  const yes = (p: Proposal) => (p.options?.length ? setChoosing({ p, drawn: null }) : void accept(p));
  const builder = (p: Proposal) => {
    const id = /^conversation ([1-9]\d*)$/.exec(p.from.task)?.[1];
    if (!withTile(p) || !id || talks.data?.conversations.every((c) => c.id !== Number(id))) return undefined;
    return `#/chat/${id}`;
  };

  return (
    <Page title={title} lead={listsProblem
      ? <span className="wrong">{w.unread(listsProblem)}</span>
      : part === "earlier" ? w.earlierLead
      : part === "tasks" ? (tasks.length || proposalsProblem ? undefined : w.noTasks)
      : count ? `${count}.` : unsure.length || proposalsProblem ? undefined : w.nothing}>
      {problem && <p className="wrong yc-pg-quiet" role="alert">{problem}</p>}
      {proposalsProblem && (part === "waiting" || part === "tasks") && <p className="wrong yc-pg-quiet" role="alert">{w.proposalsUnread(proposalsProblem)}</p>}
      {waitingPart && waiting.length > 0 && (
        <Sheet title={w.actions} need>
          {waiting.map((a) => (
            <SheetRow key={a.id} name={titleOf(operations, a.source, a.operation, a.digest)} sub={<>{account(a)} · <b className="left">{a.status === "asking" ? w.asks : left(a.expiresAt)}</b></>}
              end={<button type="button" className="yc-button yc-button--primary yc-button--small" onClick={() => onOpen(a.id)}>{w.lookAtIt}</button>} />
          ))}
        </Sheet>
      )}
      {waitingPart && unsure.length > 0 && (
        <Sheet id="approvals-unsure" title={w.unsure} need>
          {unsure.map((a) => (
            <div key={a.id}>
              <SheetRow name={titleOf(operations, a.source, a.operation, a.digest)} sub={w.unsureSub(identifying(a), account(a), ago(a.askedAt, Date.now(), lang))}
                end={<span className="yc-actions">
                  <button type="button" className="yc-button yc-button--small" disabled={busy !== undefined} onClick={() => void settle(a, "again")}>{w.askAgain}</button>
                  <button type="button" className="yc-button yc-button--small" disabled={busy !== undefined} onClick={() => void settle(a, "done")}>{w.itWorked}</button>
                </span>} />
              {a.detail && <p className="yc-fine read-detail" lang={lang === "en" ? undefined : "en"}>{a.detail}</p>}
              <details className="proposal-text">
                <summary>{w.approvedWith}</summary>
                <dl className="sent-fields">
                  {approvedWith(a).map(([k, v]) => <div key={k}><dt>{fieldTitle(operationOf(a)?.input, k)}</dt><dd>{v}</dd></div>)}
                </dl>
              </details>
            </div>
          ))}
        </Sheet>
      )}
      {shown.tasks && tasks.length > 0 && (
        <Sheet id="approvals-tasks" title={w.tasks}>
          {tasks.map((p) => (
            <div key={p.id}>
              <SheetRow name={p.suggestion?.title ?? w.proposal(p)} sub={p.suggestion ? w.idea(p.suggestion.why)
                : p.options?.length ? builder(p) ? w.optionsThere(p.options.length) : w.optionsHere(p.options.length)
                : withTile(p) ? builder(p) ? w.widgetThere : w.widgetHere : p.widget != null ? w.text : undefined}
                end={<span className="yc-actions">
                  {builder(p) && <a className="yc-button yc-button--small" href={builder(p)}>{w.openConversation}</a>}
                  {(p.change === "new" || p.change === "change") && !builder(p) && (
                    <button type="button" className="yc-button yc-button--small" disabled={busy !== undefined}
                      onClick={() => void tryIt(p)}>
                      {busy === `try ${p.id}` ? w.trying : w.tryIt}
                    </button>
                  )}
                  <button type="button" className="yc-button yc-button--small" disabled={busy !== undefined} onClick={() => void act(`no ${p.id}`, () => client.assistant("proposal.no", { id: p.id }))}>{w.drop}</button>
                  {!builder(p) && <button type="button" className="yc-button yc-button--small" disabled={busy !== undefined} onClick={() => yes(p)}>{w.accept}</button>}
                </span>} />
              {p.change === "settings" && p.settings && <SettingsDiff lang={lang} name={p.name} values={p.settings} />}
              {p.task && <StepChain task={p.task} lang={lang} />}
              {p.task && (
                <details className="proposal-text">
                  <summary>{w.asProposed}</summary>
                  <pre className="log">{JSON.stringify(p.task, null, 2)}</pre>
                </details>
              )}
            </div>
          ))}
        </Sheet>
      )}
      {part === "earlier" && (
        <Sheet title={w.settledTitle}>
          {settled.length === 0 && <SheetRow name={w.nothingYet} sub={w.nothingYetText} />}
          {settled.map((a) => (
            <SheetRow key={a.id} name={titleOf(operations, a.source, a.operation, a.digest)}
              sub={<><span className={a.status === "failed" || a.status === "uncertain" ? "wrong" : undefined}>{settledLine(a)}</span><AskedLines receipt={a.receipt} lang={lang} /></>}
              end={<span className="yc-sheet-end">{account(a)}, {ago(a.askedAt, Date.now(), lang)}</span>} />
          ))}
        </Sheet>
      )}
      {consent}
      {tried !== undefined && <TriedDialog lang={lang} answer={tried.answer} task={tried.task} widget={tried.widget} onClose={() => setTried(undefined)} />}
      {choosing && (
        <ChooseDialog w={CHAT_WORDS[lang]} lang={lang} p={choosing.p} drawn={choosing.drawn} busy={busy === `yes ${choosing.p.id}` ? choosing.adding : undefined} problem={problem}
          onAdd={(option) => (setChoosing({ ...choosing, adding: option }), void accept(choosing.p, option))} onClose={() => setChoosing(undefined)} />
      )}
    </Page>
  );
}
