import type { Lang } from "../intro/language.ts";
import type { Proposal } from "../../lib/types.ts";
import { CHAT_WORDS } from "../chat-words.ts";

export const sentence = (s: string) => (/[.!?…]["'”’)]*$/.test(s) ? s : `${s}.`);

const en = {
  settled: {
    running: "Approved, sending now",
    done: "Sent",
    failed: "Approved, but it failed",
    uncertain: "Approved. Not sure it was sent. Check on the site.",
    denied: "Denied",
    expired: "Not approved in time, so nothing was sent",
  } as Record<string, string>,
  settledKeeps: {
    running: "Approved, doing it now",
    done: "Done. Nothing was sent",
    uncertain: "Approved. Not sure it happened. Check on the site.",
    expired: "Not approved in time, so nothing happened",
  } as Record<string, string>,
  settledFree: {
    running: "Running without asking",
    done: "Done without asking",
    failed: "Without asking, but it failed",
    uncertain: "Ran without asking. Not sure it happened. Check on the site.",
  } as Record<string, string>,
  markedDone: "You said it went through",
  askedAgain: "Not sure it was sent. You asked for it again",
  askedAgainKeeps: "Not sure it happened. You asked for it again",
  reading: "Reading what waits for you…",
  unread: (why: string) => `Your actions could not be read just now. ${why}`,
  earlierLead: "What became of the actions your assistant asked for.",
  noTasks: "No task waits to be accepted.",
  nothing: "Nothing waits for you. Actions your assistant asks for, and the tasks it proposes, come here first.",
  proposalsUnread: (why: string) => `The tasks your assistant proposes could not be read just now. ${why}`,
  noCanvas: "There is no canvas to put its widget on yet. Make one on the canvas first.",
  actions: "Actions to approve",
  left: (time: string) => `${time} left`,
  asks: "Its server asks you something",
  expired: "Expired",
  lookAtIt: "Look at it",
  unsure: "Not sure it went through",
  unsureSub: (line: string, account: string, when: string) => `${line ? `“${line}”, ` : ""}${account}, ${when}. Check on the site, then choose.`,
  itWorked: "It worked",
  askAgain: "Ask again",
  approvedWith: "What you approved",
  tasks: "Tasks to accept",
  proposal: (p: Proposal) => CHAT_WORDS.en.proposal(p),
  idea: (why: string) => `${sentence(why)} It changes a widget on your canvas when you accept it.`,
  optionsThere: (n: number) => `Comes with ${n} widgets to choose from. Pick one in its conversation.`,
  optionsHere: (n: number) => `Comes with ${n} widgets to choose from. You pick one when you accept it.`,
  widgetThere: "Comes with a widget. Add it in its conversation.",
  widgetHere: "Comes with a widget, which goes on your canvas when you accept it.",
  text: "Changes a text widget on your canvas when you accept it.",
  openConversation: "Open the conversation",
  tryIt: "Try it",
  trying: "Trying…",
  drop: "Drop",
  accept: "Accept",
  asProposed: "Show the task as proposed",
  settledTitle: "Settled",
  nothingYet: "Nothing in the last 30 days",
  nothingYetText: "What became of each action shows here.",
  howItWent: "How it went",
  close: "Close",
  onlyATry: "This was only a try, so nothing changed. Accept it to make it so.",
};

export type ApprovalsWords = typeof en;

const nl: ApprovalsWords = {
  settled: {
    running: "Goedgekeurd, wordt nu verstuurd",
    done: "Verstuurd",
    failed: "Goedgekeurd, maar het mislukte",
    uncertain: "Goedgekeurd. Niet zeker of het is verstuurd. Kijk het na op de site.",
    denied: "Afgekeurd",
    expired: "Niet op tijd goedgekeurd, dus er is niets verstuurd",
  },
  settledKeeps: {
    running: "Goedgekeurd, wordt nu gedaan",
    done: "Gedaan. Er is niets verstuurd",
    uncertain: "Goedgekeurd. Niet zeker of het is gebeurd. Kijk het na op de site.",
    expired: "Niet op tijd goedgekeurd, dus er is niets gebeurd",
  },
  settledFree: {
    running: "Loopt zonder vragen",
    done: "Gedaan zonder vragen",
    failed: "Zonder vragen, maar het mislukte",
    uncertain: "Liep zonder vragen. Niet zeker of het is gebeurd. Kijk het na op de site.",
  },
  markedDone: "Je gaf aan dat het gelukt is",
  askedAgain: "Niet zeker of het is verstuurd. Je vroeg het opnieuw",
  askedAgainKeeps: "Niet zeker of het is gebeurd. Je vroeg het opnieuw",
  reading: "We lezen wat er op je wacht…",
  unread: (why) => `Je acties konden nu even niet worden gelezen. ${why}`,
  earlierLead: "Wat er werd van de acties waar je assistent om vroeg.",
  noTasks: "Er wacht geen taak op je akkoord.",
  nothing: "Er wacht niets op je. Acties waar je assistent om vraagt en de taken die hij voorstelt, komen eerst hier.",
  proposalsUnread: (why) => `De taken die je assistent voorstelt konden nu even niet worden gelezen. ${why}`,
  noCanvas: "Er is nog geen canvas om de widget op te zetten. Maak er eerst een.",
  actions: "Acties om goed te keuren",
  left: (time) => `nog ${time}`,
  asks: "De server vraagt je iets",
  expired: "Verlopen",
  lookAtIt: "Bekijken",
  unsure: "Niet zeker of het gelukt is",
  unsureSub: (line, account, when) => `${line ? `“${line}”, ` : ""}${account}, ${when}. Kijk op de site en kies dan.`,
  itWorked: "Het is gelukt",
  askAgain: "Vraag opnieuw",
  approvedWith: "Wat je goedkeurde",
  tasks: "Taken om te accepteren",
  proposal: (p) => CHAT_WORDS.nl.proposal(p),
  idea: (why) => `${sentence(why)} Dit verandert een widget op je canvas als je het accepteert.`,
  optionsThere: (n) => `Komt met ${n} widgets om uit te kiezen. Kies er een in het gesprek.`,
  optionsHere: (n) => `Komt met ${n} widgets om uit te kiezen. Je kiest er een als je accepteert.`,
  widgetThere: "Komt met een widget. Zet hem op je canvas vanuit het gesprek.",
  widgetHere: "Komt met een widget, die op je canvas komt als je accepteert.",
  text: "Verandert een tekstwidget op je canvas als je accepteert.",
  openConversation: "Open het gesprek",
  tryIt: "Probeer het",
  trying: "Bezig met proberen…",
  drop: "Afwijzen",
  accept: "Accepteren",
  asProposed: "Laat de taak zien zoals voorgesteld",
  settledTitle: "Afgehandeld",
  nothingYet: "Niets in de afgelopen 30 dagen",
  nothingYetText: "Hier zie je wat er van elke actie werd.",
  howItWent: "Hoe het ging",
  close: "Sluiten",
  onlyATry: "Dit was alleen een proef, dus er is niets veranderd. Accepteer het om het echt te doen.",
};

export const APPROVALS_WORDS: Record<Lang, ApprovalsWords> = { en, nl };

export function settledWords(w: ApprovalsWords, a: { status: string; standing?: unknown; settledBy?: unknown; askedAgain?: unknown }, sends: boolean): string {
  if (a.status === "uncertain" && a.askedAgain) return sends ? w.askedAgain : w.askedAgainKeeps;
  if (a.status === "done" && a.settledBy) return w.markedDone;
  return (a.standing ? w.settledFree[a.status] : undefined) ?? (sends ? undefined : w.settledKeeps[a.status]) ?? w.settled[a.status] ?? a.status;
}

export const APPROVAL_WORDS = {
  en: {
    title: "Approve this?", done: "Done", close: "Close", reading: "Reading what it asks for…",
    unsafe: "This action cannot be shown safely, so it cannot be approved.",
    hidden: "This holds characters you cannot see. Each is shown as a mark with its code.",
    what: "What", where: "Where", left: "Time left", exactly: "Exactly what will be sent", nothing: "Nothing more. It has no input.",
    on: (account: string, site: string) => `${account}, on ${site}`,
    onVia: (account: string, site: string, host: string) => `${account}, on ${site} through ${host}`,
    found: "found as it is sent",
    fine: "Approving sends it once, exactly as shown. Nothing is sent if you decline it or let the time run out.",
    approve: "Approve", approving: "Approving…", decline: "Decline", declining: "Declining…", expired: "Expired",
    approved: "Approved. It is being sent now, once.", declined: "Declined. It will not be sent.",
    keeps: {
      exactly: "Exactly what it will do",
      fine: "Approving does this once, exactly as shown. It sends nothing to anyone. Nothing happens if you decline it or let the time run out.",
      approved: "Approved. Doing it now, once. Nothing is sent.", declined: "Declined. Nothing happens.",
    },
  },
  nl: {
    title: "Dit goedkeuren?", done: "Klaar", close: "Sluiten", reading: "Lezen waar hij om vraagt…",
    unsafe: "Deze actie kan niet veilig getoond worden, dus je kunt hem niet goedkeuren.",
    hidden: "Hier staan tekens in die je niet ziet. Elk staat hier als een markering met zijn code.",
    what: "Wat", where: "Waar", left: "Tijd over", exactly: "Precies wat er verstuurd wordt", nothing: "Niets meer. Er gaat geen invoer mee.",
    on: (account: string, site: string) => `${account}, op ${site}`,
    onVia: (account: string, site: string, host: string) => `${account}, op ${site} via ${host}`,
    found: "opgezocht bij het versturen",
    fine: "Goedkeuren verstuurt het één keer, precies zoals hier staat. Er gaat niets weg als je het afkeurt of de tijd laat verlopen.",
    approve: "Goedkeuren", approving: "Goedkeuren…", decline: "Afkeuren", declining: "Afkeuren…", expired: "Verlopen",
    approved: "Goedgekeurd. Het wordt nu één keer verstuurd.", declined: "Afgekeurd. Het wordt niet verstuurd.",
    keeps: {
      exactly: "Precies wat het doet",
      fine: "Goedkeuren doet dit één keer, precies zoals hier staat. Er gaat niets naar iemand toe. Er gebeurt niets als je het afkeurt of de tijd laat verlopen.",
      approved: "Goedgekeurd. Het gebeurt nu één keer. Er wordt niets verstuurd.", declined: "Afgekeurd. Er gebeurt niets.",
    },
  },
} satisfies Record<Lang, unknown>;

export const approvalSays = (lang: Lang, sends: boolean) => {
  const w = APPROVAL_WORDS[lang];
  return sends ? { exactly: w.exactly, fine: w.fine, approved: w.approved, declined: w.declined } : w.keeps;
};
