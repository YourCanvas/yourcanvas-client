import type { Lang } from "../intro/language.ts";

const en = {
  title: (name: string) => `Sign in as ${name}`,
  titleNew: (site: string) => `Sign in to ${site}`,
  close: "Close window",
  opening: (site: string) => `Opening ${site}…`,
  open: "All Your Canvas sees is that you're signed in, not what you type.",
  signedIn: "I'm signed in",
  fillUsername: "Fill username",
  fillPassword: "Fill password",
  checking: "Checking if you're signed in…",
  checkingSite: "Checking your sign-in",
  done: (name: string) => `You're signed in as ${name}.`,
  doneNew: (site: string) => `You're signed in to ${site}.`,
  doneButton: "Done",
  closeButton: "Close",
  nothingToPaste: "Nothing to paste. Copy some text first.",
  keyboard: "Keyboard",
  paste: "Paste",
  pasteHere: "Paste here",
  pasteHow: "Touch and hold the field, then tap Paste.",
  lost: "The window lost its connection to the site. Close it and sign in again.",
  notSignedIn: "Sign-in didn't work.",
};

export type SignInWords = typeof en;

const nl: SignInWords = {
  title: (name) => `Inloggen als ${name}`,
  titleNew: (site) => `Inloggen bij ${site}`,
  close: "Venster sluiten",
  opening: (site) => `${site} wordt geopend…`,
  open: "Wat je typt, ziet Your Canvas niet. Alleen dat je bent ingelogd.",
  signedIn: "Ik ben ingelogd",
  fillUsername: "Gebruikersnaam invullen",
  fillPassword: "Wachtwoord invullen",
  checking: "Controleren of je bent ingelogd…",
  checkingSite: "Je inlog wordt gecontroleerd",
  done: (name) => `Je bent ingelogd als ${name}.`,
  doneNew: (site) => `Je bent ingelogd bij ${site}.`,
  doneButton: "Klaar",
  closeButton: "Sluiten",
  nothingToPaste: "Niets om te plakken. Kopieer eerst tekst.",
  keyboard: "Toetsenbord",
  paste: "Plakken",
  pasteHere: "Hier plakken",
  pasteHow: "Houd je vinger op het veld en tik op Plakken.",
  lost: "Het venster heeft geen verbinding meer met de site. Sluit het en log opnieuw in.",
  notSignedIn: "Het inloggen is niet gelukt.",
};

export const SIGN_IN_WORDS: Record<Lang, SignInWords> = { en, nl };
