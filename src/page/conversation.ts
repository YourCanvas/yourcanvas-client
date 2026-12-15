import { useEffect } from "react";
import type { Account, Operation, Package, SignIn } from "@yourcanvas/protocol/contracts/connection-engine";
import type { Action as RunAction, Conversation, Harness, Queued } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { ActionNow, ConversationRead, MemoryCardNow, Message, Part, Proposal, ProposalNow, RememberedNow, SourceProposalNow } from "../lib/types.ts";
import { formatTime } from "./canvas/format.ts";
import { CANVAS_WORDS } from "./canvas/words.ts";
import { ASSISTANT_WORDS } from "./assistant/words.ts";
import type { Lang } from "./intro/language.ts";
import { HARNESS_NAMES, idWords, siteOf, when } from "./words.ts";
import type { Outcome } from "@yourcanvas/protocol/codes";
import { outcomeSentence } from "./code-words.ts";

export interface Names {
  accounts: Account[];
  packages: Package[];
  operations: Operation[];
}

export interface Around {
  approvals: Record<number, RunAction[]>;
  proposals: Proposal[];
  queue: { running: Queued[]; waiting: Queued[] };
}

export interface Answered {
  text: string;
  choice?: number;
}

export type Line =
  | { kind: "text"; text: string }
  | { kind: "step"; text: string }
  | { kind: "question"; question: string; choices: string[]; recommended: boolean; answer?: Answered }
  | { kind: "action"; action: string; now?: ActionNow }
  | { kind: "proposal"; proposal: number; now?: ProposalNow }
  | { kind: "source"; proposal: number; source: string; why: string; written?: true; now?: SourceProposalNow }
  | { kind: "server"; address: string; why: string }
  | { kind: "memory card"; of: "instructions" | "memory"; proposal: number; now?: MemoryCardNow }
  | { kind: "remembered"; fact: number; now?: RememberedNow };

export interface Work {
  from: number;
  until: number | null;
  steps: { text: string; at: number; until: number | null }[];
}

interface End {
  text: string;
  wrong: boolean;
  place?: { href: string; words: string };
}

interface ShownMessage {
  message: Message;
  lines: Line[];
  approvals: RunAction[];
  proposals: Proposal[];
  end?: End;
  working?: string;
  work?: Work;
  answers?: boolean;
}

export const conversationTask = (id: number) => `conversation ${id}`;

const lower = (s: string) => (/^[A-Z][a-z]/.test(s) ? s.charAt(0).toLowerCase() + s.slice(1) : s);

function named(part: Extract<Part, { kind: "tool call" }>, names: Names): { what?: string; site?: string } {
  const account = names.accounts.find((a) => a.id === part.account);
  const site = account && siteOf(names.packages, account);
  if (!part.operation) return { site };
  const title = names.operations.find((o) => o.id === part.operation && (!account || o.source === account.source))?.title ?? idWords(part.operation);
  return { what: lower(title), site };
}

const OWN: Record<Lang, Record<string, string>> = {
  en: {
    Bash: "Running a command in its own workspace",
    "shell command": "Running a command in its own workspace",
    Read: "Reading a file in its own workspace",
    Write: "Writing in its own workspace",
    Edit: "Writing in its own workspace",
    "file change": "Writing in its own workspace",
    Glob: "Searching its own workspace",
    Grep: "Searching its own workspace",
    Agent: "Handing part of the work to a helper",
    subagent: "Handing part of the work to a helper",
    Skill: "Using one of its skills",
    "web search": "Searching the web",
    list_operations: "Looking at what it may read and do",
    get_action: "Looking at an action it asked for",
    builder_guide: "Learning how to read a new site",
    page_shape: "Looking at how a page is built",
    try_read: "Trying a new way to read",
    propose_read: "Proposing a new way to read",
    refused_requests: "Looking at what was refused",
    list_tasks: "Looking at your tasks",
    get_task: "Reading one of your tasks",
    propose_task: "Proposing a task",
    find_source: "Looking through the list of sources",
    propose_source: "Proposing a source",
    source_format: "Reading how a source is written",
    propose_written_source: "Proposing a source it wrote",
    test_read: "Trying a read on a source",
    list_mcp_servers: "Looking at your MCP servers",
    propose_mcp_server: "Suggesting an MCP server",
    list_text_widgets: "Reading the text on your canvas",
    change_text_widget: "Changing the text on your canvas",
    preview_widget: "Looking at the widget it made",
    look_at_widgets: "Looking at your widget",
    suggest_changes: "Thinking of ideas for your widget",
    "a tool it does not offer": "Trying a tool it does not have",
  },
  nl: {
    Bash: "Voert een opdracht uit in zijn eigen werkruimte",
    "shell command": "Voert een opdracht uit in zijn eigen werkruimte",
    Read: "Leest een bestand in zijn eigen werkruimte",
    Write: "Schrijft in zijn eigen werkruimte",
    Edit: "Schrijft in zijn eigen werkruimte",
    "file change": "Schrijft in zijn eigen werkruimte",
    Glob: "Zoekt in zijn eigen werkruimte",
    Grep: "Zoekt in zijn eigen werkruimte",
    Agent: "Geeft een deel van het werk aan een helper",
    subagent: "Geeft een deel van het werk aan een helper",
    Skill: "Gebruikt een van zijn vaardigheden",
    "web search": "Zoekt op het web",
    list_operations: "Kijkt wat hij mag lezen en doen",
    get_action: "Kijkt naar een actie waar hij om vroeg",
    builder_guide: "Leert hoe hij een nieuwe site leest",
    page_shape: "Kijkt hoe een pagina gebouwd is",
    try_read: "Probeert een nieuwe manier van lezen",
    propose_read: "Stelt een nieuwe manier van lezen voor",
    refused_requests: "Kijkt wat er geweigerd is",
    list_tasks: "Kijkt naar je taken",
    get_task: "Leest een van je taken",
    propose_task: "Stelt een taak voor",
    find_source: "Zoekt in de lijst met bronnen",
    propose_source: "Stelt een bron voor",
    source_format: "Leest hoe je een bron schrijft",
    propose_written_source: "Stelt een bron voor die hij schreef",
    test_read: "Probeert een leesactie op een bron",
    list_mcp_servers: "Kijkt naar je MCP-servers",
    propose_mcp_server: "Stelt een MCP-server voor",
    list_text_widgets: "Leest de tekst op je canvas",
    change_text_widget: "Past de tekst op je canvas aan",
    preview_widget: "Bekijkt de widget die hij maakte",
    look_at_widgets: "Bekijkt je widget",
    suggest_changes: "Bedenkt ideeën voor je widget",
    "a tool it does not offer": "Probeert een hulpmiddel dat hij niet heeft",
  },
};

const listed = (names: string[], lang: Lang) => {
  const q = names.map((n) => `“${n}”`);
  return q.length > 1 ? `${q.slice(0, -1).join(", ")} ${lang === "nl" ? "en" : "and"} ${q.at(-1)}` : q[0] ?? "";
};

export function stepWords(part: Extract<Part, { kind: "tool call" }>, names: Names, lang: Lang = "en", about: string[] = []): string {
  const nl = lang === "nl";
  if (part.tool === "look_at_widgets" && about.length) return nl ? `Bekijkt ${listed(about, lang)}` : `Looking at ${listed(about, lang)}`;
  if (part.tool === "run_read") {
    const { what, site } = named(part, names);
    if (nl) return what ? `${what.charAt(0).toUpperCase()}${what.slice(1)}${site ? ` op ${site}` : ""}` : site ? `Leest op ${site}` : "Leest een van je sites";
    if (!what) return site ? `Reading on ${site}` : "Reading one of your sites";
    return `Reading ${what.replace(/^read /, "")}${site ? ` on ${site}` : ""}`;
  }
  if (part.tool === "ask_action") {
    const { what, site } = named(part, names);
    if (nl) return `Vraagt om een actie${site ? ` op ${site}` : ""}${what ? ` (${what})` : ""}`;
    if (!what) return site ? `Asking for an action on ${site}` : "Asking for an action";
    return `Asking to ${what}${site ? ` on ${site}` : ""}`;
  }
  return OWN[lang][part.tool] ?? (nl ? "Gebruikt een hulpmiddel" : "Using a tool");
}

export function endWords(outcome: Outcome | null, harness: Harness, lang: Lang = "en"): End | undefined {
  if (outcome === null || outcome.kind === "done" || outcome.kind === "waiting for you") return undefined;
  const w = ASSISTANT_WORDS[lang];
  const nl = lang === "nl";
  const name = HARNESS_NAMES[harness];
  const again = nl ? "Stuur je bericht opnieuw om verder te gaan." : "Send your message again to go on.";
  switch (outcome.kind) {
    case "no assistant": return { text: w.noDefault, wrong: true, place: { href: "#/assistant", words: w.toSettings } };
    case "cancelled": return { text: nl ? "Je hebt dit antwoord gestopt." : "You stopped this answer.", wrong: false };
    case "cut off by a restart": return { text: `${nl ? "Your Canvas thuis startte opnieuw voor het antwoord klaar was." : "Your home restarted before the answer was done."} ${again}`, wrong: true };
    case "day limit": return { text: nl ? `Dit gesprek heeft zijn ${outcome.runs} berichten voor vandaag gehad. Stuur morgen opnieuw.` : `This conversation has had its ${outcome.runs} messages for today. Send again tomorrow.`, wrong: true };
    case "at limit": return { text: nl ? "Het antwoord stopte bij zijn grens van beurten of tijd. Vraag minder tegelijk, of vraag hem door te gaan." : "The answer stopped at its limit of turns or time. Ask for less at once, or ask it to go on.", wrong: true };
    case "waiting for limit": return { text: nl ? `${name} heeft zijn limiet voor nu bereikt. Hij is er weer om ${formatTime(outcome.until, "nl")}. Stuur je bericht dan opnieuw.` : `${name} has used up its limit for now. It's back at ${when(outcome.until)}. Send your message again then.`, wrong: true };
    case "sign in again": return { text: nl ? `${name} is uitgelogd, dus hij kon niet antwoorden.` : `${name} is signed out, so it could not answer.`, wrong: true, place: { href: "#/assistant", words: nl ? "Opnieuw inloggen" : "Sign in again" } };
    case "harness not signed in": return { text: nl ? `${name} is niet ingelogd, dus hij kon niet antwoorden.` : `${name} is not signed in, so it could not answer.`, wrong: true, place: { href: "#/assistant", words: nl ? "Inloggen" : "Sign in" } };
    default: return { text: outcomeSentence(outcome, lang), wrong: true };
  }
}

export function workingWords(conversation: Conversation, message: Message, queue: Around["queue"], lang: Lang = "en"): string | undefined {
  if (conversation.running !== message.run || message.outcome !== null) return undefined;
  const nl = lang === "nl";
  if (queue.waiting.some((q) => q.run === message.run)) return nl ? `Wacht op zijn beurt bij ${HARNESS_NAMES[conversation.harness]}` : `Waiting its turn at ${HARNESS_NAMES[conversation.harness]}`;
  return message.parts.length ? (nl ? "Bezig" : "Working") : nl ? "Maakt zich klaar" : "Getting ready";
}

const aboutOf = (message: Message, lang: Lang) => (message.widgets ?? []).map((x) => x.name || CANVAS_WORDS[lang].text.name);

export function shownMessages(read: ConversationRead, around: Around, names: Names, lang: Lang = "en"): ShownMessage[] {
  const task = conversationTask(read.conversation.id);
  const shown = read.messages.map((message): ShownMessage => {
    const lines: Line[] = [];
    for (const { part, now } of message.parts) {
      const line: Line = part.kind === "text" ? { kind: "text", text: part.text }
        : part.kind === "tool call" ? { kind: "step", text: stepWords(part, names, lang, aboutOf(message, lang)) }
        : part.kind === "question" ? { kind: "question", question: part.question, choices: part.choices, recommended: part.recommended }
        : part.kind === "action" ? { kind: "action", action: part.action, ...(now && "status" in now ? { now } : {}) }
        : part.kind === "source proposal" ? { kind: "source", proposal: part.proposal, source: part.source, why: part.why, ...(part.written ? { written: true as const } : {}), ...(now && "source" in now ? { now } : {}) }
        : part.kind === "mcp proposal" ? { kind: "server", address: part.address, why: part.why }
        : part.kind === "instructions proposal" || part.kind === "memory proposal"
          ? { kind: "memory card", of: part.kind === "memory proposal" ? "memory" : "instructions", proposal: part.proposal, ...(now && "stale" in now ? { now } : {}) }
        : part.kind === "remembered" ? { kind: "remembered", fact: part.fact, ...(now && "remembered" in now ? { now } : {}) }
        : { kind: "proposal", proposal: part.proposal, ...(now && "waiting" in now ? { now } : {}) };
      const last = lines.at(-1);
      if (line.kind === "step" && last?.kind === "step" && last.text === line.text) continue;
      if (line.kind === "text" && !line.text.trim()) continue;
      lines.push(line);
    }
    if (message.answer && !lines.some((l) => l.kind === "text")) lines.push({ kind: "text", text: message.answer });
    const working = workingWords(read.conversation, message, around.queue, lang);
    return {
      message,
      lines,
      approvals: around.approvals[message.run] ?? [],
      proposals: around.proposals.filter((p) => p.from.task === task && p.from.run === message.run),
      end: endWords(message.outcome, read.conversation.harness, lang),
      working,
      work: working !== undefined || message.harnessAt !== null || message.parts.length ? workOf(message, names, lang) : undefined,
    };
  });
  shown.forEach((s, i) => {
    const next = shown[i + 1];
    const asked = s.lines.findLast((l) => l.kind === "question");
    if (!next || next.message.suggests != null || next.message.continues != null || next.message.widgets?.length || asked?.kind !== "question") return;
    const askedAt = s.message.parts.findLast(({ part }) => part.kind === "question")!.at;
    if (next.message.sentAt < askedAt) return;
    const text = next.message.text.trim();
    const choice = asked.choices.indexOf(text);
    asked.answer = { text, ...(choice >= 0 ? { choice: choice + 1 } : {}) };
    next.answers = true;
  });
  return shown;
}

export function workOf(message: Message, names: Names, lang: Lang = "en"): Work {
  const steps: Work["steps"] = [];
  message.parts.forEach(({ at, part }, i) => {
    if (part.kind !== "tool call") return;
    const until = message.parts[i + 1]?.at ?? message.endedAt;
    const text = stepWords(part, names, lang, aboutOf(message, lang));
    const last = steps.at(-1);
    if (last?.text === text && last.until === at) last.until = until;
    else steps.push({ text, at, until });
  });
  return { from: message.sentAt, until: message.endedAt, steps };
}

export const seconds = (from: number, until: number) => Math.max(1, Math.round((until - from) / 1000));

export function titleFrom(text: string): string {
  const line = text.trim().split("\n")[0]!.replace(/\s+/g, " ").trim();
  if (line.length <= 60) return line;
  const cut = line.slice(0, 60);
  const word = cut.lastIndexOf(" ");
  return `${word > 30 ? cut.slice(0, word) : cut}…`;
}

const SIGN_IN_AGAIN = new Set(["signed-out", "challenge"]);

export interface Waited {
  run: number;
  sentAt: number;
  sources: Set<string>;
  accounts: Map<string, number>;
}

export function waitedOn(read: ConversationRead, accounts: Account[], kept?: Waited): Waited | undefined {
  const last = read.messages.at(-1);
  if (!last) return undefined;
  const into = kept?.run === last.run ? kept : { run: last.run, sentAt: last.sentAt, sources: new Set<string>(), accounts: new Map<string, number>() };
  for (const { part } of last.parts) {
    if (part.kind === "source proposal") into.sources.add(part.source);
    if (part.kind !== "tool call" || part.tool !== "run_read" || !part.account) continue;
    const session = accounts.find((a) => a.id === part.account)?.session;
    // Not the part's time: a harness may write a tool's part only after the tool answered.
    const seen = session?.evidence?.kind === "read" ? Date.parse(session.evidence.at) : NaN;
    if (session && SIGN_IN_AGAIN.has(session.state) && seen >= last.sentAt && (last.endedAt === null || seen <= last.endedAt)) into.accounts.set(part.account, seen);
  }
  if (last.endedAt !== null) for (const [account, seen] of into.accounts) if (seen > last.endedAt) into.accounts.delete(account);
  return into;
}

export const idle = (read: ConversationRead) => read.conversation.running === null && (read.messages.at(-1)?.outcome ?? null) !== null;

export const signedInWords = (lang: Lang, site: string, account: string) =>
  lang === "nl" ? `Ik ben ingelogd bij ${site} (${account}). Ga verder.` : `I signed in to ${site} (${account}). Go on.`;

export function goOnAfter(waited: Waited, signIns: SignIn[], accounts: Account[], packages: Package[], lang: Lang, done: Set<string>): string | undefined {
  for (const s of signIns) {
    if (s.state !== "signed in" || !s.account || !s.endedAt || Date.parse(s.endedAt) < waited.sentAt) continue;
    const key = `${s.id} ${s.endedAt}`;
    const account = accounts.find((a) => a.id === s.account);
    if (done.has(key) || !account || !(waited.accounts.has(account.id) || waited.sources.has(account.source))) continue;
    done.add(key);
    return signedInWords(lang, packages.find((p) => p.id === account.source)?.name ?? account.source, account.name);
  }
  return undefined;
}

const waiting = new Map<number, Waited>();
const wentOn = new Set<string>();

export function useGoOnAfterSignIn(read: ConversationRead | undefined, live: { signIns: Record<string, SignIn>; accounts: Account[]; packages: Package[] }, lang: Lang, send: (text: string) => void) {
  const { signIns, accounts, packages } = live;
  useEffect(() => {
    if (!read) return;
    const waited = waitedOn(read, accounts, waiting.get(read.conversation.id));
    if (!waited) return;
    waiting.set(read.conversation.id, waited);
    if (!idle(read)) return;
    const text = goOnAfter(waited, [...new Set(Object.values(signIns))], accounts, packages, lang, wentOn);
    if (text) send(text);
  }, [read, signIns, accounts, packages]);
}
