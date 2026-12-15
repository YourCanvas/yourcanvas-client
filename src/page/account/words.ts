import type { YourcanvasAccount } from "../../lib/types.ts";
import type { Lang } from "../intro/language.ts";
import { codeWords } from "../code-words.ts";

const en = {
  title: "Account",
  optional: "Optional. For likes and reports in the gallery, and for Connect.",
  promise: "Signing in sends none of your canvases or sources.",
  value: { out: "Not signed in", waiting: "Waiting for you", in: "Signed in" },
  looking: "Checking your account…",

  out: "You are not signed in",
  signIn: "Sign in",

  steps: ["Open the account page and sign in.", "Check that it shows this code.", "Approve the sign-in. This screen updates by itself."] as readonly [string, string, string],
  where: (host: string) => `${host}, in your browser`,
  noLink: "This screen can't open the account page. Cancel and try again.",
  open: "Open the account page",
  newTab: "opens in a new tab",
  cancel: "Cancel",
  until: (time: string, left: string) => `The code works until ${time} (${left} left).`,
  minutes: (n: number) => (n === 1 ? "1 minute" : `${n} minutes`),
  underAMinute: "less than a minute",
  over: "The code no longer works.",

  signOut: "Sign out",
  manage: "Manage your account",
  manageText: "Change your name or delete your account.",
  signedIn: "Signed in",
  noName: "Your name and email can't be read right now.",
  stillIn: "You're still signed in. Your name shows again once the account site answers.",
  declined: ["You declined the sign-in.", "You're not signed in. Try again whenever you're ready."] as readonly [string, string],
  expired: ["The code wasn't approved in time.", "You're not signed in. Try again whenever you're ready."] as readonly [string, string],

  oneMoment: "One moment…",
  unreachable: "Your home cannot be reached. Try again in a moment.",
  locked: "Your home is locked. Unlock it, then try again.",
  changed: "This changed on another device. Here's how it is now.",

  told: {
    out: "Not signed in.",
    waiting: "Waiting for you. Open the account page and check the code.",
    in: (name: string | null) => (name ? `Signed in as ${name}.` : "Signed in."),
  },

  window: {
    did: { like: (name: string) => `Like ${name}`, report: (name: string) => `Report ${name}` },
    head: { like: "Sign in required", report: "Sign in required" },
    lead: {
      like: "Sign in to keep your likes across devices and let the maker know their widget helped. You can use this widget on your canvas without an account.",
      report: "Sign in so each person's report counts once and the team can take it seriously. You can use this widget on your canvas without an account.",
    },
    later: "Not now",
    close: "Close",
  },
};

export type AccountWords = typeof en;

const nl: AccountWords = {
  title: "Account",
  optional: "Hoeft niet. Voor likes en meldingen in de galerij, en voor Connect.",
  promise: "Je canvassen en bronnen gaan bij het inloggen niet mee.",
  value: { out: "Niet ingelogd", waiting: "Wacht op jou", in: "Ingelogd" },
  looking: "We kijken naar je account…",

  out: "Je bent niet ingelogd",
  signIn: "Inloggen",

  steps: ["Open de accountpagina en log in.", "Controleer of je deze code ziet.", "Keur het inloggen goed. Dit scherm gaat vanzelf verder."],
  where: (host) => `${host}, in je browser`,
  noLink: "Dit scherm kan de accountpagina niet openen. Annuleer en probeer het opnieuw.",
  open: "Open de accountpagina",
  newTab: "opent in een nieuw tabblad",
  cancel: "Annuleren",
  until: (time, left) => `De code werkt tot ${time} (nog ${left}).`,
  minutes: (n) => (n === 1 ? "1 minuut" : `${n} minuten`),
  underAMinute: "minder dan een minuut",
  over: "De code werkt niet meer.",

  signOut: "Uitloggen",
  manage: "Je account beheren",
  manageText: "Wijzig je naam of verwijder je account.",
  signedIn: "Ingelogd",
  noName: "We kunnen je naam en e-mailadres nu niet ophalen.",
  stillIn: "Je bent nog steeds ingelogd. Je naam verschijnt weer zodra de accountsite reageert.",
  declined: ["Je hebt het inloggen geweigerd.", "Je bent niet ingelogd. Probeer het opnieuw als je zover bent."],
  expired: ["De code is niet op tijd goedgekeurd.", "Je bent niet ingelogd. Probeer het opnieuw als je zover bent."],

  oneMoment: "Een moment…",
  unreachable: "Je kunt thuis niet bereiken. Probeer het zo nog eens.",
  locked: "Thuis is op slot. Ontgrendel het en probeer het dan opnieuw.",
  changed: "Dit is op een ander apparaat veranderd. Zo staat het nu.",

  told: {
    out: "Niet ingelogd.",
    waiting: "Wacht op jou. Open de accountpagina en kijk de code na.",
    in: (name) => (name ? `Ingelogd als ${name}.` : "Ingelogd."),
  },

  window: {
    did: { like: (name) => `${name} liken`, report: (name) => `${name} melden` },
    head: { like: "Inloggen nodig", report: "Inloggen nodig" },
    lead: {
      like: "Log in om je likes op al je apparaten te bewaren en de maker te laten weten dat de widget hielp. Deze widget kun je ook zonder account op je canvas gebruiken.",
      report: "Log in zodat ieders melding één keer telt en het team die serieus kan nemen. Deze widget kun je ook zonder account op je canvas gebruiken.",
    },
    later: "Niet nu",
    close: "Sluiten",
  },
};

export const accountWords = (lang: Lang): AccountWords => (lang === "nl" ? nl : en);

export function accountValue(w: AccountWords, a: YourcanvasAccount): string {
  if (a.state === "waiting for you") return w.value.waiting;
  if (a.state === "signed in") return a.name ?? w.value.in;
  return w.value.out;
}

export function calmLine(w: AccountWords, a: YourcanvasAccount, lang: Lang): { title: string; en: boolean; sub?: string } | undefined {
  if (a.state === "declined" || a.state === "expired") return { title: w[a.state][0], en: false, sub: w[a.state][1] };
  if (!a.reason) return undefined;
  return { title: codeWords(a.reason, lang), en: false, sub: a.state === "signed in" && a.name === null ? w.stillIn : undefined };
}

export function safeLink(link: string | null): URL | undefined {
  if (!link || !URL.canParse(link)) return undefined;
  const url = new URL(link);
  return url.protocol === "https:" && !url.username && !url.password ? url : undefined;
}

export function codeLeft(w: AccountWords, lang: Lang, endsAt: string | null, now: number): string | undefined {
  const end = endsAt ? Date.parse(endsAt) : NaN;
  if (Number.isNaN(end)) return undefined;
  const ms = end - now;
  if (ms <= 0) return w.over;
  const time = new Date(end).toLocaleTimeString(lang === "nl" ? "nl-NL" : "en-GB", { hour: "2-digit", minute: "2-digit" });
  return w.until(time, ms < 60_000 ? w.underAMinute : w.minutes(Math.ceil(ms / 60_000)));
}
