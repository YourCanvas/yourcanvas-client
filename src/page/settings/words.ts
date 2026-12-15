import type { Lang } from "../intro/language.ts";
import type { Outcome } from "@yourcanvas/protocol/codes";

const en = {
  parts: {
    general: "General", look: "Appearance", assistant: "Assistant", memory: "Instructions & Memory", tasks: "Tasks",
    home: "Home & devices", security: "Security", account: "Account",
  },
  groups: ["App", "Assistant", "Home & account"],
  waiting: (n: number) => (n === 1 ? "1 suggestion waiting" : `${n} suggestions waiting`),
  general: {
    language: "Language",
    timeZone: "Time zone",
    timeZoneSub: "Your widgets and tasks use it for today.",
    city: "Where you wake up",
    citySub: "Your assistant and new widgets start from it.",
    deviceIn: (device: string, zone: string) => `${device} is in ${zone}.`,
    startAtLogin: "Start at login",
    keepInDock: "Keep in Dock",
    you: "You",
    here: { mac: "This Mac", computer: "This computer", browser: "This browser", phone: "This phone" },
    approvals: "Approvals",
  },
  look: {
    note: "Each canvas has its own background.",
    menu: "Menu",
  },
  notices: {
    onThisMac: "Notifications on this Mac",
    onThisComputer: "Notifications on this computer",
    fromPage: "Notifications while this page is open",
    fromApp: "Notifications while the app is open",
    blockedApp: "Blocked on this phone. Allow notifications for Your Canvas in your phone's settings first.",
    never: "Never shows what would be sent.",
    blocked: "Blocked by this browser. Allow notifications in its site settings first.",
    notices: "Notifications",
    unsupported: "Not possible in this browser.",
    reading: "Reading…",
    waits: "Cancel unapproved actions after",
    waitsSub: "Actions already waiting keep their own time.",
    saved: "Saved. Actions already waiting keep their own time.",
    unit: "min",
    range: "A whole number of minutes, from 1 to 360.",
  },
  tasks: {
    none: "No tasks yet. Add one, or let your assistant suggest one.",
    add: "Add a task",
    ai: "AI",
    usesAi: "uses AI",
    running: "running now",
    waits: "Waiting for your approval",
    lookAtIt: "Look at it",
    inLibrary: "In your library",
    paused: "paused",
  },
  task: {
    side: "This task",
    onSchedule: "On its schedule",
    byHandOnly: "A task by hand runs only when you start it.",
    on: "On", off: "Off",
    accounts: "Accounts it may use",
    runNow: "Run now", running: "Running…", cancelRun: "Cancel the run", edit: "Edit",
    does: "What it does",
    latest: "Latest result",
    from: (run: number, ago: string) => `From run ${run}, ${ago}`,
    fromTry: (ago: string) => `From your try, ${ago}`,
    noResult: "No result yet", noResultSub: "A run that finds something sets it.",
    runs: "Runs", noRun: "No run yet",
    run: (id: number) => `Run ${id}`,
    byYou: "By you", scheduled: "On schedule",
    log: (id: number) => `The log of run ${id}`,
    reading: "Reading…",
    notes: "Notes", noNotes: "No notes yet",
    editTitle: (name: string) => `Edit “${name}”`,
    text: "The task",
    textLead: "The task as its text, for now. The assistant checks it when you save.",
    notJson: "This is not valid JSON yet. Look for a missing comma or quote.",
    sameName: (name: string) => `The name stays “${name}” when you edit this task.`,
    cancel: "Cancel", save: "Save", saving: "Saving…",
  },
  home: {
    needs: "Needs you",
    signIn: (name: string) => `${name}'s sign-in`,
    signInAgain: "Sign in again",
    replaceKey: "Replace the key",
  },
};

export type SettingsWords = typeof en;

const nl: SettingsWords = {
  parts: {
    general: "Algemeen", look: "Uiterlijk", assistant: "Assistent", memory: "Instructies en geheugen", tasks: "Taken",
    home: "Thuis en apparaten", security: "Beveiliging", account: "Account",
  },
  groups: ["App", "Assistent", "Thuis en account"],
  waiting: (n) => (n === 1 ? "1 voorstel wacht" : `${n} voorstellen wachten`),
  general: {
    language: "Taal",
    timeZone: "Tijdzone",
    timeZoneSub: "Je widgets en taken gebruiken deze voor vandaag.",
    city: "Waar je wakker wordt",
    citySub: "Je assistent en nieuwe widgets gaan hiervan uit.",
    deviceIn: (device, zone) => `${device} gebruikt ${zone}.`,
    startAtLogin: "Starten bij inloggen",
    keepInDock: "Behoud in Dock",
    you: "Jij",
    here: { mac: "Deze Mac", computer: "Deze computer", browser: "Deze browser", phone: "Deze telefoon" },
    approvals: "Goedkeuringen",
  },
  look: {
    note: "Elk canvas heeft zijn eigen achtergrond.",
    menu: "Menu",
  },
  notices: {
    onThisMac: "Meldingen op deze Mac",
    onThisComputer: "Meldingen op deze computer",
    fromPage: "Meldingen zolang deze pagina open is",
    fromApp: "Meldingen zolang de app open is",
    blockedApp: "Geblokkeerd op deze telefoon. Sta meldingen voor Your Canvas eerst toe in de instellingen van je telefoon.",
    never: "Laat nooit zien wat er verstuurd zou worden.",
    blocked: "Geblokkeerd door deze browser. Sta meldingen eerst toe in de site-instellingen.",
    notices: "Meldingen",
    unsupported: "Kan niet in deze browser.",
    reading: "Lezen…",
    waits: "Niet-goedgekeurde acties annuleren na",
    waitsSub: "Acties die al wachten, houden hun eigen tijd.",
    saved: "Bewaard. Acties die al wachten, houden hun eigen tijd.",
    unit: "min",
    range: "Een heel aantal minuten, van 1 tot 360.",
  },
  tasks: {
    none: "Nog geen taken. Voeg er een toe, of laat je assistent er een voorstellen.",
    add: "Taak toevoegen",
    ai: "AI",
    usesAi: "gebruikt AI",
    running: "nu bezig",
    waits: "Wacht op je goedkeuring",
    lookAtIt: "Bekijken",
    inLibrary: "In je bibliotheek",
    paused: "gepauzeerd",
  },
  task: {
    side: "Deze taak",
    onSchedule: "Volgens zijn schema",
    byHandOnly: "Een taak met de hand draait alleen als jij hem start.",
    on: "Aan", off: "Uit",
    accounts: "Accounts die hij mag gebruiken",
    runNow: "Nu verversen", running: "Bezig met verversen…", cancelRun: "Verversen stoppen", edit: "Bewerken",
    does: "Wat hij doet",
    latest: "Laatste resultaat",
    from: (run, ago) => `Van verversing ${run}, ${ago}`,
    fromTry: (ago) => `Van je proef, ${ago}`,
    noResult: "Nog geen resultaat", noResultSub: "Hier verschijnt het resultaat zodra een verversing iets vindt.",
    runs: "Verversingen", noRun: "Nog niet ververst",
    run: (id) => `Verversing ${id}`,
    byYou: "Door jou", scheduled: "Volgens schema",
    log: (id) => `Het logboek van verversing ${id}`,
    reading: "Lezen…",
    notes: "Notities", noNotes: "Nog geen notities",
    editTitle: (name) => `“${name}” bewerken`,
    text: "De taak",
    textLead: "De taak als tekst, voorlopig. De assistent kijkt hem na als je bewaart.",
    notJson: "Dit is nog geen geldige JSON. Kijk of er een komma of aanhalingsteken ontbreekt.",
    sameName: (name) => `De naam blijft “${name}” als je deze taak bewerkt.`,
    cancel: "Annuleren", save: "Bewaren", saving: "Bewaren…",
  },
  home: {
    needs: "Heeft je nodig",
    signIn: (name) => `Inloggen bij ${name}`,
    signInAgain: "Opnieuw inloggen",
    replaceKey: "Sleutel vervangen",
  },
};

export const settingsWords = (lang: Lang): SettingsWords => (lang === "nl" ? nl : en);

export function outcomeShort(outcome: Outcome, lang: Lang): string {
  const nl = lang === "nl";
  switch (outcome.kind) {
    case "done": return nl ? "gelukt" : "done";
    case "nothing new": return nl ? "niets nieuws" : "nothing new";
    case "first look": return nl ? "eerste keer gelezen" : "first look";
    case "waiting for you": return nl ? "wacht op jou" : "waiting for you";
    case "cancelled": return nl ? "gestopt" : "cancelled";
    case "waiting for limit": return nl ? "wacht op de limiet" : "waiting for the limit";
    case "sign in again": case "signed out": case "other account": return nl ? "opnieuw inloggen" : "sign in again";
    case "site check": return nl ? "robotcheck" : "robot check";
    case "read failed": case "no list": return nl ? "de site is veranderd" : "the site changed";
    case "tool changed": return nl ? "een tool is veranderd" : "a tool changed";
    case "only via browser": return nl ? "alleen Via browser" : "only Via browser";
    default: return nl ? "mislukt" : "failed";
  }
}
