import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Canvas, Conversation, Harness } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { Action } from "@yourcanvas/protocol/contracts/connection-engine";
import type { ConversationRead, DefaultAssistant, Proposal } from "../../lib/types.ts";
import { answering as answeringOf } from "../assistant/assistant.ts";
import { ASSISTANT_WORDS } from "../assistant/words.ts";
import { sourceLine } from "../canvas/CanvasView.tsx";
import { showsData } from "../../lib/views.ts";
import { accept, acceptText, chipsFor, planOf, save } from "../builder/build.ts";
import { LIBRARY_WORDS } from "../library/words.ts";
import { added, flowsOf, type Placed, useTry } from "../builder/try.tsx";
import { BUILD_WORDS } from "../builder/words.ts";
import { IdeaCard, isIdea, left, OptionsPart, ProposedTile, type Shown } from "../builder/options.tsx";
import { useSurface } from "../shell/look.ts";
import { ChatText } from "../components/ChatText.tsx";
import { Dialog } from "../components/Dialog.tsx";
import { QuestionCard } from "../components/Question.tsx";
import { useFlowConsent } from "../components/Steps.tsx";
import { formatTime } from "../canvas/format.ts";
import { CHAT_WORDS, type ChatWords } from "../chat-words.ts";
import { conversationTask, type Line, seconds, shownMessages, titleFrom, useGoOnAfterSignIn, type Around, type Work } from "../conversation.ts";
import { type Lang, useLanguage } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { titleOf, useLive, useRead } from "../live.tsx";
import { catalogueOf, type CatalogueRead, SourceProposalCard } from "../sources/Proposal.tsx";
import { McpProposalCard } from "../mcp/Proposal.tsx";
import { UI_ICON } from "../shell/icons.ts";
import { message, operationFor, reviewedFor, sendsOut } from "../words.ts";
import { useApprovalCard } from "./Approval.tsx";
import { actionSentence } from "../code-words.ts";
import { type Asked, asking } from "../asking.ts";
import { Pills, useAskedField } from "./Asked.tsx";
import { SettingsProposalCard, settingsApplied } from "./SettingsProposal.tsx";
import { MemoryCard, RememberedLine } from "../memory/Cards.tsx";
import { usePersonalLine } from "../memory/use.ts";

const NO_QUEUE: Around["queue"] = { running: [], waiting: [] };

// Not on a touch screen: there the focus opens the keyboard, which would cover the conversation before the person
// asked to type.
const fieldFocusByItself = () => !matchMedia("(pointer: coarse)").matches;
let handoff: string | undefined;
addEventListener("hashchange", () => void (handoff !== location.hash && (handoff = undefined)));
function toNewConversation(hash: string) {
  const at = document.activeElement;
  handoff = (at instanceof HTMLInputElement || at instanceof HTMLTextAreaElement) && at.closest("#dock-panel") ? hash : undefined;
  location.hash = hash;
}
function fieldFocusOnMount(): boolean {
  if (fieldFocusByItself()) return true;
  const handed = handoff !== undefined && handoff === location.hash;
  if (handed) handoff = undefined;
  return handed;
}
// On a touch screen the field is not made read-only while busy (a phone closes its keyboard for it).
const keepTyping = (e: { preventDefault(): void }) => void (fieldFocusByItself() || e.preventDefault());

const chatLink = (id?: number | "all") => (id === undefined ? "#/chat" : `#/chat/${id}`);

const carried = new Map<number, { text: string; problem: string }>();
const fresh = new Set<number>();
const waitingWith = new Map<number, Asked[]>();

interface ChatCanvases extends Shown {
  list: Canvas[];
  onPlaced: (placed: Placed) => void;
  show: (canvas: number) => void;
}

export function Chat({ id, wide = false, canvases, onHarness }: {
  id?: number | "all";
  wide?: boolean;
  canvases: ChatCanvases;
  onHarness: (harness: Harness | undefined) => void;
}) {
  const [lang] = useLanguage();
  const w = CHAT_WORDS[lang];
  const talks = useConversations(lang);
  useEffect(() => {
    if (typeof id !== "number") onHarness(undefined);
  }, [id]);
  const talk = typeof id === "number" && <Talk key={id} w={w} lang={lang} id={id} wide={wide} canvases={canvases} onHarness={onHarness} />;
  return (
    <div className={`chat${wide ? " wide" : ""}`} lang={lang}>
      {wide
        ? <>
          <Column w={w} talks={talks} current={typeof id === "number" ? id : undefined} />
          {talk || <Start w={w} canvases={canvases} />}
        </>
        : talk || (id === "all"
          ? <><All w={w} talks={talks} /><Start w={w} invite={false} canvases={canvases} /></>
          : <Start w={w} recent={<Recent w={w} talks={talks} />} canvases={canvases} />)}
    </div>
  );
}

const seen = (canvas: number | undefined, surface: string, timeZone: string) => ({ ...(canvas === undefined ? {} : { canvas }), look: surface === "paper" ? "paper" : "glass", timeZone });

const RECENT = 3;

function useConversations(lang: Lang) {
  const list = useRead((c) => c.assistant<{ conversations: Conversation[] }>("conversation.list"), [], ["conversations"]);
  const conversations = list.data?.conversations ?? [];
  const latest = (c: Conversation) => c.lastAt ?? c.startedAt;
  const sorted = [...conversations].sort((a, b) => latest(b) - latest(a) || b.id - a.id);
  const rows = (shown: Conversation[], w: ChatWords, current?: number) => (
    <ul className="talk-rows">
      {shown.map((c) => (
        <li key={c.id}>
          <a className="talk-row" href={chatLink(c.id)} aria-current={current === c.id ? "page" : undefined}>
            <span className="talk-name">{c.title ?? w.fresh}</span>
            <span className="talk-at">{c.running !== null ? w.answering : formatTime(latest(c), lang)}</span>
          </a>
        </li>
      ))}
    </ul>
  );
  return { sorted, rows, error: list.error && !list.data ? list.error : undefined };
}
type Talks = ReturnType<typeof useConversations>;

function Column({ w, talks, current }: { w: ChatWords; talks: Talks; current?: number }) {
  return (
    <section className="talks column" aria-labelledby="talks-title">
      <h2 id="talks-title" className="talks-title">{w.conversations}</h2>
      <a className="talk-row talk-new" href={chatLink()} aria-current={current === undefined ? "page" : undefined} onClick={() => current !== undefined && asking.carry(current)}>
        <span className="talk-name">{w.fresh}</span><Mark svg={UI_ICON.plus} size={18} />
      </a>
      {talks.error && <p className="wrong talks-wrong">{w.unreadable}: {talks.error}</p>}
      {talks.rows(talks.sorted, w, current)}
    </section>
  );
}

function Recent({ w, talks }: { w: ChatWords; talks: Talks }) {
  if (talks.error) return <p className="wrong talks-wrong">{w.unreadable}: {talks.error}</p>;
  if (!talks.sorted.length) return null;
  return (
    <section className="talks recent" aria-labelledby="talks-title">
      <h2 id="talks-title" className="talks-title">{w.recent}</h2>
      {talks.rows(talks.sorted.slice(0, RECENT), w)}
      {talks.sorted.length > RECENT && (
        <a className="talk-row talk-all" href={chatLink("all")}>
          <span className="talk-name">{w.all(talks.sorted.length)}</span><Mark svg={UI_ICON.next} size={18} />
        </a>
      )}
    </section>
  );
}

function All({ w, talks }: { w: ChatWords; talks: Talks }) {
  return (
    <section className="talks all" aria-labelledby="talks-title">
      <header className="talk-head">
        <a className="talk-back" href={chatLink()} aria-label={w.back}><Mark svg={UI_ICON.back} size={18} /></a>
        <h2 id="talks-title" className="talk-title">{w.yours}</h2>
      </header>
      {talks.error && <p className="wrong talks-wrong">{w.unreadable}: {talks.error}</p>}
      {talks.rows(talks.sorted, w)}
    </section>
  );
}

function Start({ w: cw, invite = true, recent, canvases }: { w: ChatWords; invite?: boolean; recent?: ReactNode; canvases: ChatCanvases }) {
  const canvas = canvases.shown?.id;
  const { client, accounts, packages, refresh, zone } = useLive();
  const [lang] = useLanguage();
  const surface = useSurface();
  const w = ASSISTANT_WORDS[lang];
  const read = useRead((c) => c.assistant<DefaultAssistant>("default.get"), [], ["assistant"]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const assistant = read.data && answeringOf(read.data);
  const asked = useAskedField(undefined, cw, lang, canvases);
  const input = useRef<HTMLTextAreaElement>(null);

  const chips = invite && assistant && !asked.items.length ? chipsFor({ accounts, packages }, lang, canvases.shown?.purpose) : [];
  const about = asked.items.length ? (asked.items.length > 1 ? cw.ask.suggestMany : cw.ask.suggestOne) : [];

  const send = async (said = text) => {
    if (busy) return;
    setBusy(true);
    setProblem(undefined);
    const widgets = asked.payload();
    let started: number | undefined;
    try {
      started = (await client.assistant<{ conversation: Conversation }>("conversation.start", { title: titleFrom(said) })).conversation.id;
      await client.assistant("conversation.send", { id: started, text: said, ...seen(canvas, surface, zone), ...widgets });
      asking.sent("new");
      fresh.add(started);
      toNewConversation(chatLink(started));
    } catch (error) {
      if (started === undefined) return setProblem(message(error));
      carried.set(started, { text: said, problem: message(error) });
      asking.move(started);
      toNewConversation(chatLink(started));
    } finally {
      setBusy(false);
      refresh();
    }
  };

  return (
    <section className="talk start" aria-label={cw.newOne}>
      <div className="start-top">
        {invite && (
          <div className="invite">
            <p className="invite-title">{cw.inviteTitle.replace(", ", ",\n")}</p>
            <p className="invite-text">{cw.inviteText}</p>
          </div>
        )}
        {read.error && <p className="wrong" role="alert">{read.error}</p>}
        {read.data && !assistant && <p className="talk-empty no-default" lang={lang}>{w.noDefault} <a className="yc-link" href="#/assistant">{w.toSettings}</a></p>}
        {chips.length > 0 && (
          <section className="talk-chips" aria-labelledby="talk-chips-title">
            <h2 id="talk-chips-title" className="talks-title">{cw.orWidget}</h2>
            <div className="chips">
              {chips.map((c) => <button key={c} type="button" disabled={busy} onClick={() => void send(BUILD_WORDS[lang].chipAsk(c))}>{c}</button>)}
            </div>
          </section>
        )}
        {assistant && about.length > 0 && (
          <section className="talk-chips" aria-labelledby="talk-chips-title">
            <h2 id="talk-chips-title" className="talks-title">{asked.items.length > 1 ? cw.ask.aboutMany : cw.ask.aboutOne}</h2>
            <div className="chips">
              {about.map((c) => <button key={c} type="button" disabled={busy} onClick={() => {
                setText(`${c}. `);
                requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
              }}>{c}</button>)}
            </div>
          </section>
        )}
        {recent}
      </div>
      <Field w={cw} text={text} onText={setText} onSend={() => void send()} state={busy ? "sending" : "idle"} disabled={!assistant} problem={problem}
        refs={asked.chips} above={asked.gets} note={asked.note} focus={asked.focus} input={input} />
    </section>
  );
}

function Talk({ w, lang, id, wide, canvases, onHarness }: { w: ChatWords; lang: Lang; id: number; wide: boolean; canvases: ChatCanvases; onHarness: (h: Harness) => void }) {
  const live = useLive();
  const { client, accounts, packages, operations, refresh, zone } = live;
  const surface = useSurface();
  const [queued, setQueued] = useState(false);
  const read = useRead(async (c) => {
    const got = await c.assistant<ConversationRead>("conversation.get", { id });
    setQueued(got.conversation.running !== null);
    const [proposals, queue, catalogue] = await Promise.all([
      got.messages.some((m) => m.parts.some(({ part }) => part.kind === "proposal"))
        ? c.assistant<{ proposals: Proposal[] }>("proposal.list").then((p) => p.proposals.filter((x) => x.from.task === conversationTask(id)), () => [])
        : [],
      got.conversation.running !== null ? c.assistant<Around["queue"]>("queue").catch(() => NO_QUEUE) : NO_QUEUE,
      got.messages.some((m) => m.parts.some(({ part }) => part.kind === "source proposal")) ? catalogueOf(c, lang) : {} as CatalogueRead,
    ]);
    return { got, around: { approvals: {}, proposals, queue } satisfies Around, catalogue };
  }, [id, lang], [`conversation:${id}`, "proposals", "source proposals", "actions", "catalogue", "canvases", "memory", ...(queued ? ["queue" as const] : [])]);
  const [text, setText] = useState(() => carried.get(id)?.text ?? "");
  const [problem, setProblem] = useState(() => carried.get(id)?.problem);
  const [sending, setSending] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [takingBack, setTakingBack] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => void carried.delete(id), [id]);

  const got = read.data?.got;
  const asked = useAskedField(id, w, lang, canvases, got?.messages);
  const shown = got ? shownMessages(got, read.data!.around, { accounts, packages, operations }, lang) : [];
  const before = useRef<{ id: number; ids: Set<number> }>(undefined);
  if (got && before.current?.id !== got.conversation.id) {
    const now = fresh.delete(got.conversation.id);
    before.current = { id: got.conversation.id, ids: new Set(now ? [] : shown.map((s) => s.message.id)) };
  }
  const answering = got?.conversation.running != null;
  const harness = got?.conversation.harness;
  useEffect(() => {
    if (harness) onHarness(harness);
  }, [harness]);

  const scroller = useRef<HTMLDivElement>(null);
  const atFoot = useRef(true);
  const boxed = () => !!scroller.current && scroller.current.scrollHeight > scroller.current.clientHeight + 1;
  useEffect(() => {
    const on = () => {
      const el = scroller.current;
      atFoot.current = el && boxed()
        ? el.scrollTop + el.clientHeight >= el.scrollHeight - 160
        : window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 160;
    };
    const el = scroller.current;
    window.addEventListener("scroll", on, { passive: true });
    el?.addEventListener("scroll", on, { passive: true });
    return () => {
      window.removeEventListener("scroll", on);
      el?.removeEventListener("scroll", on);
    };
  }, [got !== undefined]);
  const size = JSON.stringify(shown.map((s) => [s.lines.length, JSON.stringify(s.lines.at(-1))?.length, s.end?.text, s.working, s.work?.steps.length]));
  const opened = useRef(false);
  useLayoutEffect(() => {
    if (!got) return;
    const first = !opened.current;
    opened.current = true;
    if (!atFoot.current && !first) return;
    if (boxed()) scroller.current!.scrollTop = scroller.current!.scrollHeight;
    else window.scrollTo?.(0, document.documentElement.scrollHeight);
    const said = first ? [...(scroller.current?.querySelectorAll<HTMLElement>(".turn > .said") ?? [])].at(-1) : undefined;
    if (!said) return;
    if (boxed()) {
      const el = scroller.current!;
      const over = el.getBoundingClientRect().top + 12 - said.getBoundingClientRect().top;
      if (over > 0) el.scrollTop -= over;
    } else if (said.getBoundingClientRect().top < 12) said.scrollIntoView?.({ block: "start" });
  }, [size, got !== undefined]);

  const send = async (said: string, typed = true) => {
    setSending(true);
    setProblem(undefined);
    const items = typed ? asked.items : [];
    try {
      const sent = await client.assistant<{ waiting?: true }>("conversation.send", { id, text: said, ...seen(canvases.shown?.id, surface, zone), ...(typed ? asked.payload() : {}) });
      if (sent.waiting) waitingWith.set(id, items);
      if (typed) (setText(""), asking.sent(id));
      atFoot.current = true;
    } catch (error) {
      setProblem(message(error));
    } finally {
      setSending(false);
      refresh();
    }
  };
  const takeBack = async () => {
    setTakingBack(true);
    setProblem(undefined);
    try {
      const back = await client.assistant<{ text: string; widgets: number[] }>("conversation.take-back", { id });
      await asking.restore(id, back.widgets, waitingWith.get(id));
      setText((now) => (now.trim() ? `${back.text}\n${now}` : back.text));
      requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
    } catch (error) {
      setProblem(message(error));
    } finally {
      waitingWith.delete(id);
      setTakingBack(false);
      refresh();
    }
  };
  useGoOnAfterSignIn(got, live, lang, (text) => void send(text, false));
  const stop = async () => {
    setStopping(true);
    setProblem(undefined);
    try {
      await client.assistant("conversation.cancel", { id });
    } catch (error) {
      setProblem(message(error));
    } finally {
      setStopping(false);
      refresh();
    }
  };

  const back = !wide && <a className="talk-back" href={chatLink("all")} aria-label={w.yours} title={w.yours}><Mark svg={UI_ICON.back} size={18} /></a>;
  if (!got) {
    return (
      <>
        {back && <header className="talk-head">{back}</header>}
        <p className={read.error ? "wrong yc-pg-quiet" : "yc-pg-quiet"} role={read.error ? "alert" : undefined}>{read.error ?? w.reading}</p>
      </>
    );
  }
  const ready = !answering && !sending && !stopping;
  const waiting = got.conversation.waiting;
  return (
    <section className="talk" aria-labelledby="talk-title">
      <header className="talk-head">
        {back}
        <h2 id="talk-title" className="talk-title" title={got.conversation.title ?? w.fresh}>{got.conversation.title ?? w.fresh}</h2>
        {!wide && <a className="talk-act" href={chatLink()} aria-label={w.fresh} title={w.fresh} onClick={() => asking.carry(id)}><Mark svg={UI_ICON.plus} /></a>}
        <button type="button" className="talk-act" aria-label={w.remove} title={w.remove} onClick={() => setDeleting(true)}><Mark svg={UI_ICON.remove} /></button>
      </header>
      {read.error && <p className="wrong" role="alert">{read.error}</p>}
      <div className="turns-box" ref={scroller}>
      {shown.length === 0 && <p className="talk-empty">{w.nothingYet}</p>}
      <ol className="turns" aria-label={w.messages}>
        {shown.map((s) => (
          <li key={s.message.id} className={before.current?.ids.has(s.message.id) ? "turn" : "turn new"}>
            {!s.answers && s.message.suggests == null && s.message.continues == null && <Pills w={w} lang={lang} message={s.message} opened={asked.opened} onOpen={asked.open} />}
            {!s.answers && s.message.suggests == null && s.message.continues == null && <p className="said"><span className="yc-sr-only">{w.you}</span>{s.message.text}</p>}
            <div className="answer">
              {s.work && (s.message.suggests == null || s.work.until === null) && (builds(s.lines, read.data!.around.proposals) ? <Steps work={s.work} working={s.working} /> : <WorkLine w={w} lang={lang} work={s.work} working={s.working} />)}
              {s.lines.map((l, i) => {
                const part = (() => {
                  switch (l.kind) {
                    case "text": return <ChatText key={i} text={l.text} />;
                    case "step": return null;
                    case "question": return <QuestionCard key={i} line={l} message={s.message.id} lang={lang} ready={ready} onAnswer={(said) => void send(said, false)} />;
                    case "action": return <ActionPart key={i} w={w} lang={lang} line={l} />;
                    case "proposal": return <ProposalPart key={i} w={w} lang={lang} line={l} canvases={canvases} ready={ready} onSay={(said) => void send(said, false)}
                      full={read.data!.around.proposals.find((p) => p.id === l.proposal)} />;
                    case "source": return <SourceProposalCard key={i} lang={lang} catalogue={read.data!.catalogue}
                      p={{ id: l.proposal, source: l.source, why: l.why, ...(l.written ? { written: true } : {}), state: l.now?.state, facts: l.now?.source }} />;
                    case "server": return <McpProposalCard key={i} lang={lang} address={l.address} why={l.why} />;
                    case "memory card": return l.now ? <MemoryCard key={i} id={l.proposal} of={l.of} now={l.now} /> : null;
                    case "remembered": return <RememberedLine key={i} fact={l.fact} now={l.now} />;
                  }
                })();
                if (!isIdea(l) || (i > 0 && isIdea(s.lines[i - 1]!))) return part;
                return [<p key={`ideas-${i}`} className="ideas-head">{w.ideas}</p>, part];
              })}
              {s.end && (
                <p className={`end${s.end.wrong ? " wrong" : ""}`}>
                  {s.end.text}{s.end.place && <> <a className="yc-link" href={s.end.place.href}>{s.end.place.words}</a></>}
                </p>
              )}
            </div>
          </li>
        ))}
      </ol>
      </div>
      <Field w={w} text={text} onText={setText} onSend={() => void send(text)} state={sending ? "sending" : takingBack ? "taking back" : "idle"}
        stop={answering || stopping ? { stopping, onStop: () => void stop() } : undefined} input={input}
        waiting={waiting && <WaitingRow w={w} waiting={waiting} busy={takingBack} onTakeBack={() => void takeBack()} />}
        problem={problem} refs={asked.chips} above={asked.gets} note={asked.note} focus={asked.focus} />
      {deleting && <DeleteDialog w={w} id={id} answering={answering} onClose={() => setDeleting(false)} />}
    </section>
  );
}

const widgets = new Set<number>();
const builds = (lines: Line[], proposals: Proposal[]) => lines.some((l) => {
  if (l.kind !== "proposal") return false;
  const p = proposals.find((x) => x.id === l.proposal);
  if (l.now?.waiting && (l.now.tile || l.now.options?.length || l.now.change === "settings") && p && p.widget == null) widgets.add(l.proposal);
  return widgets.has(l.proposal);
});

function Steps({ work, working }: { work: Work; working?: string }) {
  const going = work.until === null;
  const last = work.steps.at(-1);
  return (
    <ul className="dp-steps">
      {work.steps.map((step, i) => <li key={i} className={going && i === work.steps.length - 1 && step.until === null ? "busy" : undefined}>{step.text}</li>)}
      {going && working && (!last || last.until !== null) && <li className="busy">{working}</li>}
    </ul>
  );
}

function useTick(on: boolean): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const every = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(every);
  }, [on]);
  return on ? now : Date.now();
}

function WorkLine({ w, lang, work, working }: { w: ChatWords; lang: Lang; work: Work; working?: string }) {
  const going = work.until === null;
  const now = useTick(going);
  const [open, setOpen] = useState(false);
  const last = work.steps.at(-1);
  const label = going ? (last && last.until === null ? last.text : working ?? "") : w.worked(seconds(work.from, work.until!));
  const secs = seconds(work.from, work.until ?? now);
  const steps = `work-steps-${work.from}`;
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (open) list.current?.scrollIntoView?.({ block: "nearest" });
  }, [open]);
  return (
    <div className={`work${going ? " going" : ""}`}>
      <button type="button" className="work-line" aria-expanded={open} aria-controls={steps} onClick={() => setOpen(!open)}
        aria-label={going ? `${label}, ${w.seconds(secs)}` : label}>
        <span className="lbl" data-t={label}>{label}</span>
        {going && <span className="sec" aria-hidden="true">{w.secs(secs)}</span>}
        <Mark svg={UI_ICON.chevron} />
      </button>
      {open && (
        <ol className="work-steps" id={steps} ref={list}>
          <li className="started">{w.started(formatTime(work.from, lang))}</li>
          {work.steps.map((step, i) => (
            <li key={i}><span>{step.text}</span><em>{w.secs(seconds(step.at, step.until ?? now))}</em></li>
          ))}
        </ol>
      )}
    </div>
  );
}

const SIGNS = { done: UI_ICON.check, "did not work": UI_ICON.failed, "not sure": UI_ICON.unsure, "stopped or declined": UI_ICON.declined };
const STATE_CLASS = { done: "done", "did not work": "failed", "not sure": "unsure", "stopped or declined": "declined" };

function ActionPart({ w, lang, line }: { w: ChatWords; lang: Lang; line: Extract<Line, { kind: "action" }> }) {
  const { accounts, operations, actions, packages } = useLive();
  const listed = actions?.find((a) => a.id === line.action);
  const older = actions !== undefined && !listed;
  const byId = useRead((c) => (older ? c.engine<Action>("GET", `/actions/${encodeURIComponent(line.action)}`) : Promise.resolve(undefined)), [line.action, older], []);
  const record = listed ?? (older ? byId.data : undefined);
  const status = record?.status ?? line.now?.status;
  const outcome = line.now?.outcome;
  if (status === "pending" || status === "asking") return <AskedCard id={line.action} lang={lang} />;
  const what = record && `${titleOf(operations, record.source, record.operation, record.digest)} · ${accounts.find((a) => a.id === record.account)?.name ?? record.account}`;
  const operation = record && operationFor(operations, record.source, record.operation, record.digest);
  const sends = !record || sendsOut(operation, reviewedFor(packages, record.source, operation));
  if (!outcome) return status === "running" ? <p className="step working">{record?.standing ? w.freeNow : sends ? w.sendingNow : w.doingNow}</p> : null;
  return (
    <div className={`outcome ${STATE_CLASS[outcome.state]}`} role="group" aria-label={w.outcome[outcome.state]}>
      <p className="outcome-head"><Mark svg={SIGNS[outcome.state]} /><b>{w.outcome[outcome.state]}</b>{what && <span className="outcome-what">{what}</span>}</p>
      {status && actionSentence(status, lang) && <p className="outcome-sentence">{actionSentence(status, lang)}</p>}
    </div>
  );
}

function AskedCard({ id, lang }: { id: string; lang: Lang }) {
  const card = useApprovalCard(id, lang);
  return (
    <section className="asked-card yc-trusted" role="group" aria-label={card.title}>
      <h3>{card.title}</h3>
      {card.body}
      {card.actions && <div className="yc-actions">{card.actions}</div>}
    </section>
  );
}

function ProposalPart({ w, lang, line, full, canvases, ready, onSay }: {
  w: ChatWords; lang: Lang; line: Extract<Line, { kind: "proposal" }>; full?: Proposal; canvases: ChatCanvases;
  ready: boolean;
  onSay: (text: string) => void;
}) {
  const { client, accounts, packages, operations, refresh } = useLive();
  const { ask, consent } = useFlowConsent(lang);
  const now = line.now;
  const on = now?.waiting ? now.canvases : [];
  const first = canvases.shown && on.includes(canvases.shown.id) ? canvases.shown.id : on[0];
  const [picked, setChosen] = useState<number[]>();
  const chosen = picked ?? (first === undefined ? [] : [first]);
  const [adding, setAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [, rerender] = useState(0);
  const { trying, tryIt, drawn, failed } = useTry(full, ask, lang);
  const personal = usePersonalLine(full?.task, lang);
  const next = useRef<HTMLButtonElement>(null);
  const savedNote = useRef<HTMLDivElement>(null);
  const busy = adding || trying || saving;
  const done = added.get(line.proposal);
  const lw = LIBRARY_WORDS[lang];
  useEffect(() => {
    if (done && "saved" in done && document.activeElement === document.body) savedNote.current?.focus({ preventScroll: true });
  }, [done]);

  if (done && "saved" in done) {
    return (
      <div className="widget-done" ref={savedNote} tabIndex={-1}>
        <p role="status">{lw.savedIt}</p>
        <a className="yc-button yc-button--small" href={`#/library/widget/${done.tile}`}>{lw.seeIt}</a>
      </div>
    );
  }
  if (done && "changed" in done) return <div className="widget-done"><p role="status">{w.changedText}</p></div>;
  if (done && "idea" in done) return <div className="widget-done idea-done"><p role="status">{w.usedIdeaShort}</p></div>;
  if (done) {
    return (
      <div className="widget-done">
        <p>{w.onIt(done.on.join(w.and))}</p>
        <button type="button" className="yc-button yc-button--small" onClick={() => canvases.show(done.canvas)}>{w.showIt}</button>
      </div>
    );
  }
  if ((now?.waiting && now.change === "settings") || settingsApplied.has(line.proposal)) {
    return <SettingsProposalCard w={w} lang={lang} id={line.proposal} name={now?.waiting ? now.name : settingsApplied.get(line.proposal) ?? ""} values={full?.settings ?? undefined}
      waiting={!!now?.waiting} canvases={canvases} />;
  }
  if (!now) return null;
  if (!now.waiting) return <p className="end">{w.settledProposal}</p>;
  if (now.options?.length) return <OptionsPart w={w} lang={lang} now={now} full={full} canvases={canvases} ready={ready} onSay={onSay} />;
  if (now.suggestion) return <IdeaCard w={w} lang={lang} now={{ ...now, suggestion: now.suggestion }} full={full} canvases={canvases} onUsed={() => rerender((n) => n + 1)} />;
  if (!now.tile) return <ProposalOffer w={w} lang={lang} name={w.proposal(now)} full={full} />;
  const names = (ids: number[]) => ids.map((c) => canvases.list.find((x) => x.id === c)?.name ?? String(c));
  const plan = full?.task && planOf(full.task, { accounts, packages, operations }, lang);
  const bw = BUILD_WORDS[lang];
  const add = () => {
    if (!full || !chosen.length) return;
    setAdding(true);
    setProblem(undefined);
    let made: Awaited<ReturnType<typeof accept>> | undefined;
    ask({
      flows: full.flows ?? [], read: () => flowsOf(client, full.id), accept: "accept",
      send: async (flows) => (made = await accept(client, full, { canvases: chosen, look: "standard", flows })),
      done: () => {
        if (!made) return;
        const here = made.placements.find((p) => p.canvas === canvases.shown?.id) ?? made.placements[0]!;
        added.set(full.id, { tile: made.tile, on: names(chosen), canvas: here.canvas });
        rerender((n) => n + 1);
        if (here.canvas !== canvases.shown?.id) canvases.show(here.canvas);
        canvases.onPlaced({ tile: made.tile, placement: here.id, task: made.name, canvas: names([here.canvas])[0]! });
      },
    }).catch((error) => setProblem(message(error))).finally(() => (setAdding(false), refresh()));
  };
  const keep = () => {
    if (!full) return;
    setSaving(true);
    setProblem(undefined);
    let made: Awaited<ReturnType<typeof save>> | undefined;
    ask({
      flows: full.flows ?? [], read: () => flowsOf(client, full.id), accept: "accept",
      send: async (flows) => (made = await save(client, full, flows)),
      done: () => {
        if (!made) return;
        added.set(full.id, { tile: made.tile, saved: true });
        rerender((n) => n + 1);
      },
    }).catch((error) => setProblem(message(error))).finally(() => (setSaving(false), refresh()));
  };
  const text = full?.widget != null;
  const change = () => {
    if (!full) return;
    setAdding(true);
    setProblem(undefined);
    let made: { name: string; tried: number | null } | undefined;
    ask({
      flows: full.flows ?? [], read: () => flowsOf(client, full.id), accept: "accept",
      send: async (flows) => (made = await acceptText(client, full, flows)),
      done: () => {
        if (!made) return;
        added.set(full.id, { tile: full.widget!, changed: true });
        rerender((n) => n + 1);
      },
    }).catch((error) => setProblem(message(error))).finally(() => (setAdding(false), refresh()));
  };
  const label = text ? (adding ? w.changingText : w.changeText) : adding ? w.adding : chosen.length > 1 ? w.addToN(chosen.length) : w.addTo(names(chosen)[0] ?? "");
  return (
    <section className="widget-card yc-trusted" aria-label={bw.plan(now.name)}>
      <h3 className="widget-title">{bw.plan(now.name)}</h3>
      <ProposedTile lang={lang} tile={drawn ?? now.tile} widget={full?.widget} size={full?.tile?.size} canvases={canvases} label={w.example(now.name)}
        line={sourceLine(drawn ?? now.tile, packages, accounts)} className="dp-preview" />
      {!drawn && !showsData(now.tile.view) && <p className="widget-reads">{w.beforeTry}</p>}
      {plan && <p className="widget-reads">{plan.every ? bw.reads(plan.sources, plan.every, plan.ai) : bw.readsByHand(plan.sources, plan.ai)}</p>}
      {personal && <p className="widget-reads">{personal}</p>}
      {!drawn && trying && <p className="step working">{bw.trying}</p>}
      {!drawn && failed && !trying && <p className="wrong" role="alert">{failed}</p>}
      {drawn && !text && on.length > 1 && (
        <div className="widget-on" role="group" aria-label={w.pick}>
          <span aria-hidden="true">{w.pick}</span>
          {on.map((c) => (
            <button key={c} type="button" aria-pressed={chosen.includes(c)} disabled={busy}
              onClick={() => setChosen(chosen.includes(c) ? chosen.filter((x) => x !== c) : [...chosen, c])}>
              <Mark svg={UI_ICON.check} />{names([c])[0]}
            </button>
          ))}
        </div>
      )}
      {problem && <p className="wrong" role="alert">{problem}</p>}
      <div className="yc-actions">
        {drawn
          ? <button type="button" ref={next} className="yc-button yc-button--primary" disabled={busy || !full || (!text && !chosen.length)} onClick={text ? change : add}>{label}</button>
          : <button type="button" className="yc-button yc-button--primary" disabled={busy || !full} onClick={() => tryIt((a) => a.ok && a.tile && requestAnimationFrame(() => left() && next.current?.focus({ preventScroll: true })))}>{failed ? bw.tryAgain : bw.tryIt}</button>}
        {!text && <button type="button" className="yc-button" disabled={busy || !full} onClick={keep}>{saving ? lw.saving : lw.save}</button>}
      </div>
      {consent}
    </section>
  );
}

function ProposalOffer({ w, lang, name, full }: { w: ChatWords; lang: Lang; name: string; full?: Proposal }) {
  const { client, accounts, packages, operations, refresh } = useLive();
  const { ask, consent } = useFlowConsent(lang);
  const [busy, setBusy] = useState<"yes" | "no">();
  const [settled, setSettled] = useState(false);
  const [problem, setProblem] = useState<string>();
  const personal = usePersonalLine(full?.task, lang);
  if (settled) return <p className="end">{w.settledProposal}</p>;
  const plan = full?.task && planOf(full.task, { accounts, packages, operations }, lang);
  const decide = (how: "yes" | "no") => {
    if (!full) return;
    setBusy(how);
    setProblem(undefined);
    const done = () => (setSettled(true), refresh());
    (how === "no" ? client.assistant("proposal.no", { id: full.id }).then(done) : ask({
      flows: full.flows ?? [], read: () => flowsOf(client, full.id), accept: "accept",
      send: (flows) => client.assistant("proposal.yes", { id: full.id, ...(flows.length ? { flows } : {}) }),
      done,
    })).catch((error) => setProblem(message(error))).finally(() => setBusy(undefined));
  };
  return (
    <section className="widget-card yc-trusted" aria-label={name}>
      <h3 className="widget-title">{name}</h3>
      {plan && plan.steps.map((s, i) => <p key={i} className="widget-reads">{s.text}</p>)}
      {plan?.then && <p className="widget-reads">{plan.then}</p>}
      {personal && <p className="widget-reads">{personal}</p>}
      {plan && <p className="widget-reads">{plan.refresh}</p>}
      {problem && <p className="wrong" role="alert">{problem}</p>}
      <div className="yc-actions">
        <button type="button" className="yc-button" disabled={busy !== undefined || !full} onClick={() => decide("no")}>{busy === "no" ? w.offer.declining : w.offer.decline}</button>
        <button type="button" className="yc-button yc-button--primary" disabled={busy !== undefined || !full} onClick={() => decide("yes")}>{busy === "yes" ? w.offer.accepting : w.offer.accept}</button>
      </div>
      {consent}
    </section>
  );
}

function WaitingRow({ w, waiting, busy, onTakeBack }: { w: ChatWords; waiting: NonNullable<Conversation["waiting"]>; busy: boolean; onTakeBack: () => void }) {
  const said = waiting.text.replace(/\s+/g, " ").trim();
  return (
    <div className="talk-waiting" role="group" aria-label={w.waiting.next}>
      <span className="tw-label" aria-hidden="true">{w.waiting.next}</span>
      <span className="tw-text" title={waiting.text}>{said}</span>
      {waiting.widgets.length > 0 && <span className="tw-more">{w.waiting.widgets(waiting.widgets.length)}</span>}
      <button type="button" className="yc-button yc-button--small" disabled={busy} onClick={onTakeBack}>{busy ? w.waiting.takingBack : w.waiting.takeBack}</button>
    </div>
  );
}

function Field({ w, text, onText, onSend, stop, state, disabled = false, waiting, problem, refs, above, note, focus, input }: {
  w: ChatWords;
  text: string;
  onText: (text: string) => void;
  onSend: () => void;
  stop?: { stopping: boolean; onStop: () => void };
  state: "idle" | "sending" | "taking back";
  waiting?: ReactNode;
  disabled?: boolean;
  problem?: string;
  refs?: ReactNode;
  above?: ReactNode;
  note?: string;
  focus?: boolean;
  input?: RefObject<HTMLTextAreaElement | null>;
}) {
  const ready = state === "idle" && !disabled && text.trim() !== "";
  const own = useRef<HTMLTextAreaElement>(null);
  const field = input ?? own;
  useEffect(() => {
    if (!disabled && fieldFocusOnMount()) field.current?.focus({ preventScroll: true });
  }, [disabled]);
  useEffect(() => {
    if (!focus || disabled) return;
    field.current?.focus({ preventScroll: true });
    asking.focused();
  }, [focus, disabled]);
  return (
    <div className="talk-foot">
      {above}
      {waiting}
      {problem && <p className="wrong talk-problem" role="alert">{problem}</p>}
      {note && <p className="talk-problem ask-gone" role="status">{note}</p>}
      <form className={`field${refs ? " has-refs" : ""}`} onSubmit={(e) => {
        e.preventDefault();
        if (ready) onSend();
      }}>
        {refs}
        <textarea ref={field} className="field-text" aria-label={w.message} rows={1} value={text} disabled={disabled} maxLength={65536}
          readOnly={state === "sending" && fieldFocusByItself()} aria-readonly={state === "sending" || undefined}
          placeholder={disabled ? undefined : w.placeholder}
          onChange={(e) => state !== "sending" && onText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            if (ready) onSend();
          }} />
        {stop && (
          <button type="button" className="field-send" data-stop="" onMouseDown={keepTyping} disabled={stop.stopping} onClick={stop.onStop}
            aria-label={stop.stopping ? w.stopping : w.stop}>
            <Mark svg={UI_ICON.stop} size={18} />
          </button>
        )}
        <button type="submit" className="field-send" onMouseDown={keepTyping} disabled={!ready} aria-label={state === "sending" ? w.sending : w.send}>
          <Mark svg={UI_ICON.send} size={18} />
        </button>
      </form>
    </div>
  );
}

function DeleteDialog({ w, id, answering, onClose }: { w: ChatWords; id: number; answering: boolean; onClose: () => void }) {
  const { client, refresh } = useLive();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const remove = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      await client.assistant("conversation.delete", { id });
      onClose();
      location.hash = chatLink();
      refresh();
    } catch (error) {
      setProblem(message(error));
      setBusy(false);
    }
  };
  return (
    <Dialog title={w.deleteTitle} onClose={onClose}
      actions={answering
        ? <button type="button" className="yc-button yc-button--primary" data-autofocus onClick={onClose}>{w.close}</button>
        : <>
          <button type="button" className="yc-button" data-autofocus onClick={onClose}>{w.keep}</button>
          <button type="button" className="yc-button yc-button--primary" disabled={busy} onClick={() => void remove()}>{busy ? w.deleting : w.remove}</button>
        </>}>
      {answering ? <p>{w.deleteBusy}</p> : <p>{w.deleteText}</p>}
      {problem && <p className="wrong" role="alert">{problem}</p>}
    </Dialog>
  );
}
