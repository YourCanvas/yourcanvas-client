import type { Client } from "./client.ts";
import type { StreamEvent } from "./streams.ts";
import type { Account, Operation } from "@yourcanvas/protocol/contracts/connection-engine";
import type { Outcome } from "@yourcanvas/protocol/codes";

export interface Notice {
  tag: string;
  title: string;
  body: string;
  place: string;
}

export type EngineStream = "connection" | "assistant";
export type NoticeLang = "en" | "nl";

export const runFailed = (outcome: Outcome | null) =>
  outcome !== null && !["done", "nothing new", "first look", "waiting for you", "waiting for limit", "cancelled", "tool changed"].includes(outcome.kind);

const HARNESSES: Record<string, string> = { "claude code": "Claude Code", codex: "Codex", opencode: "OpenCode" };

const WORDS: Record<NoticeLang, {
  accountFallback: string;
  actionFallback: string;
  approvalTitle: string;
  approvalBody: (what: string, account: string) => string;
  sessionTitle: string;
  sessionBody: (account: string) => string;
  assistantNeedsTitle: string;
  opencodeRefused: string;
  harnessFallback: string;
  harnessRefused: (name: string) => string;
  otherAssistant: string;
  yourAssistant: string;
  switchedTitle: string;
  switchedConversation: (to: string, from: string) => string;
  switchedTry: (to: string, from: string) => string;
  switchedTask: (task: string, to: string, from: string) => string;
  noAnswerTitle: string;
  noAnswerBody: string;
  runFailedTitle: string;
  tryFailed: string;
  taskFailed: (task: string) => string;
}> = {
  en: {
    accountFallback: "one of your accounts",
    actionFallback: "An action",
    approvalTitle: "Waiting for your approval",
    approvalBody: (what, account) => `${what}, on ${account}.`,
    sessionTitle: "Your session ended",
    sessionBody: (account) => `You were signed out on ${account}. Sign in again to go on reading it.`,
    assistantNeedsTitle: "Your assistant needs you",
    opencodeRefused: "OpenCode's sign-in was refused. Its tasks wait until you sign in again or replace its key.",
    harnessFallback: "Its harness",
    harnessRefused: (name) => `${name} refused to renew its sign-in. Its tasks wait until you sign in again.`,
    otherAssistant: "the other assistant",
    yourAssistant: "your assistant",
    switchedTitle: "Your assistant switched",
    switchedConversation: (to, from) => `Your conversation went to ${to}, as ${from} could not run.`,
    switchedTry: (to, from) => `Your try ran on ${to}, as ${from} could not run.`,
    switchedTask: (task, to, from) => `“${task}” ran on ${to}, as ${from} could not run.`,
    noAnswerTitle: "An answer did not come",
    noAnswerBody: "Your assistant could not finish answering your message. Open the conversation to see why.",
    runFailedTitle: "A run failed",
    tryFailed: "Your try did not finish. Open it to see why.",
    taskFailed: (task) => `The task “${task}” did not finish. Open it to see why.`,
  },
  nl: {
    accountFallback: "een van je accounts",
    actionFallback: "Een actie",
    approvalTitle: "Wacht op je goedkeuring",
    approvalBody: (what, account) => `${what}, op ${account}.`,
    sessionTitle: "Je sessie is verlopen",
    sessionBody: (account) => `Je bent uitgelogd bij ${account}. Log opnieuw in om verder te lezen.`,
    assistantNeedsTitle: "Je assistent heeft je nodig",
    opencodeRefused: "De login van OpenCode werd geweigerd. Zijn taken wachten tot je opnieuw inlogt of je sleutel vervangt.",
    harnessFallback: "Je assistent",
    harnessRefused: (name) => `${name} kon de login niet vernieuwen. Zijn taken wachten tot je opnieuw inlogt.`,
    otherAssistant: "de andere assistent",
    yourAssistant: "je assistent",
    switchedTitle: "Je assistent wisselde",
    switchedConversation: (to, from) => `Je gesprek ging naar ${to}, omdat ${from} niet kon draaien.`,
    switchedTry: (to, from) => `Je proef draaide op ${to}, omdat ${from} niet kon draaien.`,
    switchedTask: (task, to, from) => `“${task}” draaide op ${to}, omdat ${from} niet kon draaien.`,
    noAnswerTitle: "Er kwam geen antwoord",
    noAnswerBody: "Je assistent kon je bericht niet afmaken. Open het gesprek om te zien waarom.",
    runFailedTitle: "Een run mislukte",
    tryFailed: "Je proef is niet gelukt. Open het om te zien waarom.",
    taskFailed: (task) => `De taak “${task}” is niet gelukt. Open het om te zien waarom.`,
  },
};

export function placeOfRun(task: string): string {
  const conversation = /^conversation (\d+)$/.exec(task)?.[1];
  if (conversation) return `#/chat/${conversation}`;
  if (/^task proposal \d+$/.test(task)) return "#/approvals/tasks";
  return `#/tasks/${encodeURIComponent(task)}`;
}

async function read<T>(client: Client, path: string): Promise<T | undefined> {
  return client.engine<T>("GET", path).catch(() => undefined);
}

async function accountName(client: Client, id: string, fallback: string): Promise<{ name: string; source?: string }> {
  const account = (await read<Account[]>(client, "/accounts"))?.find((a) => a.id === id);
  return account ? { name: account.name, source: account.source } : { name: fallback };
}

async function operationsList(client: Client, lang: NoticeLang): Promise<Operation[] | undefined> {
  if (lang !== "en") {
    const localized = await read<Operation[]>(client, `/operations?language=${encodeURIComponent(lang)}`);
    if (localized) return localized;
  }
  return read<Operation[]>(client, "/operations");
}

export async function noticeFor(stream: EngineStream, event: StreamEvent, client: Client, lang: NoticeLang = "en"): Promise<Notice | undefined> {
  const w = WORDS[lang] ?? WORDS.en;
  if (stream === "connection") {
    const d = event.data ?? {};
    if (event.type === "action pending" && typeof d.id === "string") {
      const account = await accountName(client, d.account, w.accountFallback);
      const title = (await operationsList(client, lang))?.find((o) => o.source === account.source && o.id === d.operation)?.title;
      return { tag: `action:${d.id}`, title: w.approvalTitle, body: w.approvalBody(title ?? w.actionFallback, account.name), place: `#/approvals/${encodeURIComponent(d.id)}` };
    }
    if (event.type === "session state" && d.state === "signed-out" && typeof d.account === "string") {
      const account = await accountName(client, d.account, w.accountFallback);
      return { tag: `session:${d.account}`, title: w.sessionTitle, body: w.sessionBody(account.name), place: `#/sources/${encodeURIComponent(d.account)}` };
    }
    return undefined;
  }
  const d = event.data?.data ?? {};
  if (event.type === "sign-in refused" && typeof d.harness === "string") {
    const body = d.harness === "opencode" ? w.opencodeRefused : w.harnessRefused(HARNESSES[d.harness] ?? w.harnessFallback);
    return { tag: `harness:${d.harness}`, title: w.assistantNeedsTitle, body, place: "#/assistant" };
  }
  const conversation = typeof d.task === "string" ? /^conversation (\d+)$/.exec(d.task)?.[1] : undefined;
  if (event.type === "run switched" && typeof d.task === "string") {
    const to = HARNESSES[d.to] ?? w.otherAssistant, from = HARNESSES[d.from] ?? w.yourAssistant;
    const body = conversation ? w.switchedConversation(to, from) : /^task proposal \d+$/.test(d.task) ? w.switchedTry(to, from) : w.switchedTask(d.task, to, from);
    return { tag: `switched:${d.run}`, title: w.switchedTitle, body, place: placeOfRun(d.task) };
  }
  if (event.type === "run finished" && conversation && runFailed(d.outcome ?? null)) {
    return { tag: `run:${d.run}`, title: w.noAnswerTitle, body: w.noAnswerBody, place: `#/chat/${conversation}` };
  }
  if (event.type === "run finished" && typeof d.task === "string" && d.quiet !== true && runFailed(d.outcome ?? null)) {
    const body = /^task proposal \d+$/.test(d.task) ? w.tryFailed : w.taskFailed(d.task);
    return { tag: `run:${d.run}`, title: w.runFailedTitle, body, place: placeOfRun(d.task) };
  }
  return undefined;
}
