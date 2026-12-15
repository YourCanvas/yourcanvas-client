import type { Lang } from "../intro/language.ts";

const en = {
  title: "Connect",
  what: "Open your canvas anywhere without setting up a VPN.",
  value: { off: "Off", setup: "Setting up", on: "On", trying: "Trying", paused: "Paused", stopped: "Stopped" },
  looking: "Checking Connect…",
  sealed: "We pass your canvas along sealed. Only your devices can open it.",

  none: "Coming soon",
  needsAccount: "By invitation",
  setup: "Setting up… about a minute.",
  cancel: "Cancel",
  notAway: "Connect is unavailable. You can still use your own network or VPN.",
  turningOff: "Turning off…",
  address: "Your home's address",
  renewsBefore: (day: string) => `Renews by itself before ${day}.`,
  goodUntil: (day: string) => `Good until ${day}.`,
  endedOn: (day: string) => `Ended on ${day}.`,

  notes: {
    renew: (day: string): readonly [string, string] => ["Connect couldn't renew itself yet.", `It keeps trying, and works until ${day}. Nothing to do now.`],
    ended: (day: string): readonly [string, string] => [`Connect stopped on ${day}.`, "It couldn't renew itself in time. Turn it off and on to start again."],
    relay: ["Connect can't be reached right now.", "Your home keeps trying. If this stays, check its internet."] as readonly [string, string],
    paused: ["Connect is off for your account.", "Ask us to turn it on again. Your address stays yours for 90 days."] as readonly [string, string],
  },

  ask: {
    title: "Turn Connect off?",
    text: "Your devices can still reach your home over your own network or VPN.",
    away: "This device is using Connect. Make sure you have another way to reach your home.",
    newAddress: "Turn it on later and your home gets a new address.",
    keep: "Keep it on",
    off: "Turn off",
  },

  mark: {
    label: "Away from home",
    text: "You reach your home through Connect. Only your devices can open what passes.",
    settings: "Connect in Settings",
  },
};

export type ConnectWords = typeof en;

const nl: ConnectWords = {
  title: "Connect",
  what: "Open je canvas ook onderweg zonder een VPN in te stellen.",
  value: { off: "Uit", setup: "Bezig", on: "Aan", trying: "Probeert", paused: "Gepauzeerd", stopped: "Gestopt" },
  looking: "We kijken naar Connect…",
  sealed: "We geven je canvas verzegeld door. Alleen je eigen apparaten kunnen het openen.",

  none: "Binnenkort beschikbaar",
  needsAccount: "Op uitnodiging",
  setup: "Wordt ingesteld… ongeveer een minuut.",
  cancel: "Annuleren",
  notAway: "Connect is niet beschikbaar. Je kunt je eigen netwerk of VPN blijven gebruiken.",
  turningOff: "Uitzetten…",
  address: "Het adres van Your Canvas thuis",
  renewsBefore: (day) => `Vernieuwt vanzelf vóór ${day}.`,
  goodUntil: (day) => `Geldig tot ${day}.`,
  endedOn: (day) => `Verlopen op ${day}.`,

  notes: {
    renew: (day) => ["Connect kon zichzelf nog niet vernieuwen.", `Het blijft proberen en werkt tot ${day}. Je hoeft nu niets te doen.`],
    ended: (day) => [`Connect is gestopt op ${day}.`, "Het kon zichzelf niet op tijd vernieuwen. Zet het uit en weer aan om opnieuw te beginnen."],
    relay: ["Connect is nu niet bereikbaar.", "Your Canvas thuis blijft het proberen. Blijft dit zo, controleer dan de internetverbinding thuis."],
    paused: ["Connect staat uit voor je account.", "Vraag ons om het weer aan te zetten. Je adres blijft 90 dagen van jou."],
  },

  ask: {
    title: "Connect uitzetten?",
    text: "Je apparaten kunnen nog steeds verbinding maken via je eigen netwerk of VPN.",
    away: "Dit apparaat gebruikt Connect. Zorg dat je ook op een andere manier verbinding kunt maken.",
    newAddress: "Zet je het later weer aan, dan krijg je een nieuw adres.",
    keep: "Aan laten",
    off: "Uitzetten",
  },

  mark: {
    label: "Onderweg",
    text: "Je bereikt Your Canvas thuis via Connect. Alleen je eigen apparaten kunnen openen wat erdoor gaat.",
    settings: "Connect in Instellingen",
  },
};

export const connectWords = (lang: Lang): ConnectWords => (lang === "nl" ? nl : en);

export const fullDay = (iso: string, lang: Lang): string =>
  new Intl.DateTimeFormat(lang === "nl" ? "nl-NL" : "en-GB", { day: "numeric", month: "long", year: "numeric" }).format(new Date(iso));
