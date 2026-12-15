import type { Lang } from "../intro/language.ts";
import { capital } from "../words.ts";

const en = {
  chips: {
    gmail: "New mail in my inbox",
    reddit: "The top posts of a subreddit",
    x: "The latest on my X timeline",
    weather: "The weather where I live",
    feeds: "The news from a site I read",
    "exchange-rates": "Today's exchange rates",
  } as Record<string, string>,
  chipAsk: (what: string) => `Make me a widget. ${what}.`,
  plan: (name: string) => `Your assistant proposes “${name}”`,
  onAccount: (title: string, account: string) => `${title}, on ${account}`,
  asksEach: "asks for your approval each time",
  ask: "Then your AI answers, using what was read.",
  agent: "Your AI works on it step by step, within its limits.",
  refreshes: (every: string, ai: boolean) => `Refreshes ${every}, ${ai ? "with your AI each time" : "without AI"}.`,
  byHand: (ai: boolean) => `Refreshes only when you ask, ${ai ? "with your AI each time" : "without AI"}.`,
  tryIt: "Try it",
  trying: "Trying it once…",
  tryAgain: "Try again",
  failed: (why: string) => `The try didn't work. ${capital(why)}`,
  noTile: "The try worked, but gave nothing to show on a widget.",
  reads: (sources: string, every: string, ai: boolean) => `It reads ${sources} ${every}, ${ai ? "with your AI each time" : "without AI"}. Building it used your AI.`,
  readsByHand: (sources: string, ai: boolean) => `It reads ${sources} when you ask, ${ai ? "with your AI each time" : "without AI"}. Building it used your AI.`,
  landed: (canvas: string) => `New widget on ${canvas}.`,
  undo: "Undo",
  undone: "The widget and its task were removed.",
};

export type BuildWords = typeof en;

const nl: BuildWords = {
  chips: {
    gmail: "Nieuwe mail in mijn inbox",
    reddit: "De bovenste posts van een subreddit",
    x: "Het laatste op mijn X-tijdlijn",
    weather: "Het weer waar ik woon",
    feeds: "Het nieuws van een site die ik lees",
    "exchange-rates": "De wisselkoersen van vandaag",
  },
  chipAsk: (what) => `Maak een widget voor me. ${what}.`,
  plan: (name) => `Je assistent stelt “${name}” voor`,
  onAccount: (title, account) => `${title}, op ${account}`,
  asksEach: "vraagt elke keer om je goedkeuring",
  ask: "Daarna antwoordt je AI met wat er gelezen is.",
  agent: "Je AI werkt er stap voor stap aan, binnen zijn grenzen.",
  refreshes: (every, ai) => `Ververst ${every}, ${ai ? "elke keer met je AI" : "zonder AI"}.`,
  byHand: (ai) => `Ververst alleen als je erom vraagt, ${ai ? "elke keer met je AI" : "zonder AI"}.`,
  tryIt: "Probeer het",
  trying: "Eén keer proberen…",
  tryAgain: "Opnieuw proberen",
  failed: (why) => `Proberen lukte niet. ${capital(why)}`,
  noTile: "Proberen lukte, maar er kwam niets uit om op een widget te laten zien.",
  reads: (sources, every, ai) => `Hij leest ${sources} ${every}, ${ai ? "elke keer met je AI" : "zonder AI"}. Voor het bouwen is je AI gebruikt.`,
  readsByHand: (sources, ai) => `Hij leest ${sources} als je erom vraagt, ${ai ? "elke keer met je AI" : "zonder AI"}. Voor het bouwen is je AI gebruikt.`,
  landed: (canvas) => `Nieuwe widget op ${canvas}.`,
  undo: "Ongedaan maken",
  undone: "De widget en zijn taak zijn weer weg.",
};

export const BUILD_WORDS: Record<Lang, BuildWords> = { en, nl };
