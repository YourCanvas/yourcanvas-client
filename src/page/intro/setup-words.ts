import type { Stage } from "../../lib/setup-stages.ts";
import type { Lang } from "./language.ts";

const en = {
  title: "Setting up this Mac",
  lead: "Everything will run here, on this Mac. This happens only once.",
  stages: {
    copy: "Putting Your Canvas in place",
    fetch: (size: string) => `Downloading what it needs (${size})`,
    unpack: "Unpacking",
    start: "Starting Your Canvas",
    pair: "Connecting this Mac",
  } satisfies Record<Stage, unknown>,
  of: (have: string, total: string) => `${have} of ${total}`,
  bar: "Setting up this Mac",
  failed: {
    copy: "We couldn't put Your Canvas on this Mac.",
    fetch: "The download stopped. Check your internet connection.",
    unpack: "The download couldn't be unpacked.",
    start: "This Mac couldn't start Your Canvas.",
    pair: "This Mac couldn't connect.",
  } satisfies Record<Stage, string>,
  again: "Try again",
  done: "This Mac is set up.",
  root: "Your home needs one step as administrator. Run this in a terminal, then try again.",
  restart: "Restart your computer once, then open Your Canvas again. Setting up goes on from here.",
  permission: "Windows will ask for your permission.",
  otherLinux: "This restarts your other Linux systems on this computer.",
};

type SetupWords = typeof en;

const nl: SetupWords = {
  title: "Deze Mac klaarzetten",
  lead: "Alles draait straks hier, op deze Mac. Dit gebeurt maar één keer.",
  stages: {
    copy: "Neerzetten van Your Canvas",
    fetch: (size) => `Ophalen wat nodig is (${size})`,
    unpack: "Uitpakken",
    start: "Starten van Your Canvas",
    pair: "Deze Mac verbinden",
  },
  of: (have, total) => `${have} van ${total}`,
  bar: "Deze Mac klaarzetten",
  failed: {
    copy: "We konden Your Canvas niet op deze Mac zetten.",
    fetch: "Het ophalen stopte. Kijk of je internet werkt.",
    unpack: "De download kon niet worden uitgepakt.",
    start: "Deze Mac kon Your Canvas niet starten.",
    pair: "Deze Mac kon niet verbinden.",
  },
  again: "Opnieuw proberen",
  done: "Deze Mac staat klaar.",
  root: "Your Canvas thuis heeft één stap als beheerder nodig. Voer dit uit in een terminal en probeer het daarna opnieuw.",
  restart: "Start je computer één keer opnieuw en open Your Canvas daarna weer. Het klaarzetten gaat dan hier verder.",
  permission: "Windows vraagt om je toestemming.",
  otherLinux: "Dit herstart je andere Linux-systemen op deze computer.",
};

export const computer = (text: string) => text.replace(/\b(this|This) Mac\b/g, "$1 computer").replace(/\b(deze|Deze) Mac\b/g, "$1 computer");

function onComputer<T>(words: T): T {
  if (typeof words === "string") return computer(words) as T;
  if (typeof words !== "object" || words === null) return words;
  return Object.fromEntries(Object.entries(words).map(([k, v]) => [k, onComputer(v)])) as T;
}

export const setupWords = (lang: Lang, linux = false): SetupWords => {
  const words = lang === "nl" ? nl : en;
  return linux ? onComputer(words) : words;
};

export const megabytes = (bytes: number, lang: Lang) =>
  `${new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format(Math.round(bytes / 1_000_000))} MB`;

export const gigabytes = (bytes: number, lang: Lang) =>
  `${new Intl.NumberFormat(lang, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(Math.ceil(bytes / 100_000_000) / 10)} GB`;
