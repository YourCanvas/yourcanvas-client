import type { Harness } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { DefaultAssistant } from "../../lib/types.ts";
import { standing } from "../assistant/assistant.ts";
import { ASSISTANT_WORDS } from "../assistant/words.ts";
import type { Lang } from "../intro/language.ts";
import { capital, HARNESS_NAMES, type HomeKind, waitingWords } from "../words.ts";

interface Waiting {
  actions: number;
  tasks: number;
}

const en = {
  menu: "Menu",
  canvases: "Canvases",
  ideas: "Discover",
  sources: "Sources",
  approvals: "Approvals",
  settings: "Settings",
  help: "Help",
  waiting: (w: Waiting) => waitingWords(w),
  home: {
    neither: "The connections and the assistant aren't running right now",
    connections: "The connections aren't running right now",
    assistant: "The assistant isn't running right now",
  } satisfies Record<Exclude<HomeKind, "problem" | "looking" | "runs">, string>,
  refused: (names: string[]) => `${names.join(" and ")} ${names.length === 1 ? "is" : "are"} signed out`,
  aiOut: {
    title: (name: string) => `Your ${name} session ended`,
    titleKey: (vendor: string) => `Your ${vendor} key stopped working`,
    lead: "It happens now and then. Sign in again to use your assistant and build widgets.",
    leadKey: (vendor: string) => `${vendor} no longer accepts your key. Add a new one to use your assistant and build widgets.`,
    ok: "Widgets that don't need AI keep refreshing.",
    wait: "Your assistant and the builder are waiting for you.",
    tasks: "Tasks that use AI are waiting too.",
    switched: (other: string) => `Until then your assistant and tasks that use AI run on ${other}.`,
    signIn: "Sign in again",
    newKey: "Add a new key",
    later: "Later",
  },
  ask: "Ask your assistant",
  askSub: "or build a widget",
  away: {
    title: "Can't reach your home.",
    phone: "Check your home Wi-Fi or VPN. If you’re away, make sure your VPN lets this phone reach your home.",
    device: "Check your home network or VPN. If you’re away, make sure your VPN lets this device reach your home.",
    again: "Try again",
    againShort: "Try again",
    scan: "Scan a new code instead",
    other: {
      button: "Pair with another home",
      title: "Pair with another home?",
      body: (host?: string) => `This device forgets your home${host ? ` at ${host}` : ""}. Then you paste a pairing link for the other one.`,
      keep: "Keep this home",
      forget: "Forget it",
    },
    line: "Can't reach your home",
    ask: "Back when your home is in reach",
    titleAt: (host: string) => `Can't reach your home at ${host}.`,
    lineAt: (host: string) => `Can't reach your home at ${host}`,
    anew: {
      title: (mac: boolean) => `Your Canvas on this ${mac ? "Mac" : "computer"} was set up anew.`,
      body: "This app is still paired with the old one. Pair it with the new one to go on.",
      pair: (mac: boolean) => `Pair with this ${mac ? "Mac" : "computer"}`,
      pairing: "Pairing…",
      taken: (mac: boolean) => `Your Canvas on this ${mac ? "Mac" : "computer"} is already paired with another device. Add this ${mac ? "Mac" : "computer"} from there, with Add a device.`,
      failed: "Pairing didn't work. Show the logs to see why.",
    },
    here: {
      title: (mac: boolean) => `Your Canvas on this ${mac ? "Mac" : "computer"} isn't answering.`,
      body: "It may still be starting. If it stays like this, restart it.",
      bodyWait: "It may still be starting. Try again in a moment.",
      line: (mac: boolean) => `Your Canvas on this ${mac ? "Mac" : "computer"} isn't answering`,
      ask: "Back once Your Canvas answers",
      restart: "Restart",
      restarting: "Restarting…",
      restartFailed: "It didn't restart. Show the logs to see why.",
      logs: "Show logs",
    },
  },
  assistant: "Assistant",
  close: "Close",
  backTo: (name: string) => (name ? `Back to ${name}` : "Back to your canvas"),
  canvas: "Canvas",
  helpMenu: { tips: "Show the tips again", top: "Put the menu at the top", left: "Put the menu on the left", ask: "Ask the assistant" },
  inApprovals: { parts: { waiting: "Waiting for you", tasks: "Tasks", earlier: "Earlier" } },
  inSettings: {
    title: "Settings",
    parts: {
      assistant: "Assistant", look: "Look", language: "Language", menu: "Menu", notices: "Waiting time and notifications",
      tasks: "Tasks", devices: "Devices", security: "Security", account: "Account", device: "This device",
    },
    notChosen: "Not chosen",
    none: "This part of Settings doesn't exist.",
    menu: {
      title: "Menu",
      place: "Its place",
    },
  },
  look: {
    title: "Look",
    lead: "Your canvases keep their own wall.",
    surface: "Surface",
    looks: { dark: "Dark", paper: "Paper", glass: "Glass", tinted: "Tinted" },
    computer: ["Follow my computer", "Paper by day, Dark at night."],
    on: "On",
    off: "Off",
    colour: "Your own colour",
    colours: { wall: "From your wall", pine: "Pine", ink: "Ink blue", clay: "Clay", plum: "Plum", wine: "Wine", own: "Pick a colour" },
  },
  tour: {
    of: (i: number, n: number) => `Step ${i} of ${n}`,
    prev: "Previous",
    next: "Next",
    done: "Done",
    close: "Close tips",
    top: "At the top",
    left: "On the left",
    empty: "Your widget",
    menu: ["Where do you want your menu?", "Try the top and the left. Your canvas makes room either way. You can change it any time under Help."],
    canvases: (name: string) => ["Your canvases", `“${name}” is your first canvas. Add another with + for work or the weekend, each with its own look.`],
    tiles: (touch: boolean) => ["Widgets refresh themselves", `Without AI, as often as you like. ${touch ? "Touch and hold" : "Right-click"} a widget for its menu. There you refresh it, resize it, or see where it reads from.`],
    widgetMenu: (touch: boolean) => ["A widget's menu", `${touch ? "Touch and hold" : "Right-click"} a widget to refresh it, resize it or take it off your canvas.`],
    tilesEmpty: ["Your widgets go here", "Ask your assistant for a widget, or add one from Discover. Each one refreshes by itself, without AI."],
    ideas: ["Discover", "Ready-made widgets to start from. They work straight away, without AI."],
    assistant: ["Your assistant", "Ask it anything or give it a job, like “What changed since this morning?”. Anything it sends waits for your approval."],
    assistantNoAi: ["Your assistant", "Ask it anything or give it a job, once you choose your own AI in Settings. Your widgets refresh without it."],
    help: ["Help", "Find these tips here again any time, or move your menu to the top or the left."],
  },
};

export type ShellWords = typeof en;

const nl: ShellWords = {
  menu: "Menu",
  canvases: "Canvassen",
  ideas: "Ontdekken",
  sources: "Bronnen",
  approvals: "Goedkeuringen",
  settings: "Instellingen",
  help: "Help",
  waiting: ({ actions, tasks }: Waiting) => {
    const parts = [
      actions > 0 && (actions === 1 ? "1 actie wacht op je goedkeuring" : `${actions} acties wachten op je goedkeuring`),
      tasks > 0 && (tasks === 1 ? "1 taak wacht op je akkoord" : `${tasks} taken wachten op je akkoord`),
    ].filter((p) => typeof p === "string");
    return capital(parts.length > 1 ? `${parts.slice(0, -1).join(", ")} en ${parts.at(-1)}` : parts[0] ?? "");
  },
  home: {
    neither: "De verbindingen en de assistent draaien nu niet",
    connections: "De verbindingen draaien nu niet",
    assistant: "De assistent draait nu niet",
  },
  refused: (names: string[]) => `${names.join(" en ")} ${names.length === 1 ? "is" : "zijn"} uitgelogd`,
  aiOut: {
    title: (name: string) => `Je sessie bij ${name} is verlopen`,
    titleKey: (vendor: string) => `Je sleutel van ${vendor} werkt niet meer`,
    lead: "Dat gebeurt af en toe. Log opnieuw in om je assistent te gebruiken en widgets te bouwen.",
    leadKey: (vendor: string) => `${vendor} accepteert je sleutel niet meer. Voeg een nieuwe toe om je assistent te gebruiken en widgets te bouwen.`,
    ok: "Widgets zonder AI blijven verversen.",
    wait: "Je assistent en de bouwer wachten op jou.",
    tasks: "Taken met AI wachten ook.",
    switched: (other: string) => `Tot dan draaien je assistent en taken met AI op ${other}.`,
    signIn: "Opnieuw inloggen",
    newKey: "Nieuwe sleutel toevoegen",
    later: "Later",
  },
  ask: "Vraag je assistent",
  askSub: "of bouw een widget",
  away: {
    title: "Je kunt thuis niet bereiken.",
    phone: "Controleer je wifi thuis of je VPN. Ben je onderweg? Controleer of deze telefoon via je VPN verbinding mag maken met thuis.",
    device: "Controleer je thuisnetwerk of je VPN. Ben je onderweg? Controleer of dit apparaat via je VPN verbinding mag maken met thuis.",
    again: "Opnieuw proberen",
    againShort: "Opnieuw",
    scan: "Liever een nieuwe code scannen",
    other: {
      button: "Met een andere thuis koppelen",
      title: "Met een andere thuis koppelen?",
      body: (host) => `Dit apparaat vergeet Your Canvas thuis${host ? ` op ${host}` : ""}. Daarna plak je een koppellink van de andere.`,
      keep: "Deze thuis houden",
      forget: "Vergeten",
    },
    line: "Je kunt thuis niet bereiken",
    ask: "Terug zodra Your Canvas thuis bereikbaar is",
    titleAt: (host: string) => `Your Canvas thuis op ${host} is niet te bereiken.`,
    lineAt: (host: string) => `Je kunt thuis op ${host} niet bereiken`,
    anew: {
      title: (mac: boolean) => `Your Canvas op deze ${mac ? "Mac" : "computer"} is opnieuw ingesteld.`,
      body: "Deze app is nog gekoppeld met de oude. Koppel hem met de nieuwe om verder te gaan.",
      pair: (mac: boolean) => `Koppelen met deze ${mac ? "Mac" : "computer"}`,
      pairing: "Koppelen…",
      taken: (mac: boolean) => `Your Canvas op deze ${mac ? "Mac" : "computer"} is al gekoppeld met een ander apparaat. Voeg deze ${mac ? "Mac" : "computer"} daar toe met Apparaat toevoegen.`,
      failed: "Koppelen lukte niet. Bekijk de logboeken om te zien waarom.",
    },
    here: {
      title: (mac: boolean) => `Your Canvas op deze ${mac ? "Mac" : "computer"} antwoordt niet.`,
      body: "Misschien start het nog op. Blijft het zo, start het dan opnieuw.",
      bodyWait: "Misschien start het nog op. Probeer het zo opnieuw.",
      line: (mac: boolean) => `Your Canvas op deze ${mac ? "Mac" : "computer"} antwoordt niet`,
      ask: "Terug zodra Your Canvas antwoordt",
      restart: "Opnieuw starten",
      restarting: "Start opnieuw…",
      restartFailed: "Opnieuw starten lukte niet. Bekijk de logboeken om te zien waarom.",
      logs: "Logboeken tonen",
    },
  },
  assistant: "Assistent",
  close: "Sluiten",
  backTo: (name: string) => (name ? `Terug naar ${name}` : "Terug naar je canvas"),
  canvas: "Canvas",
  helpMenu: { tips: "Tips opnieuw bekijken", top: "Menu bovenaan zetten", left: "Menu links zetten", ask: "Vraag de assistent" },
  inApprovals: { parts: { waiting: "Wacht op jou", tasks: "Taken", earlier: "Eerder" } },
  inSettings: {
    title: "Instellingen",
    parts: {
      assistant: "Assistent", look: "Uiterlijk", language: "Taal", menu: "Menu", notices: "Wachttijd en meldingen",
      tasks: "Taken", devices: "Apparaten", security: "Beveiliging", account: "Account", device: "Dit apparaat",
    },
    notChosen: "Niet gekozen",
    none: "Dit onderdeel van Instellingen bestaat niet.",
    menu: {
      title: "Menu",
      place: "De plek",
    },
  },
  look: {
    title: "Uiterlijk",
    lead: "Je canvassen houden hun eigen muur.",
    surface: "Vlak",
    looks: { dark: "Donker", paper: "Papier", glass: "Glas", tinted: "Getint" },
    computer: ["Volg mijn computer", "Papier overdag, Donker 's avonds."],
    on: "Aan",
    off: "Uit",
    colour: "Je eigen kleur",
    colours: { wall: "Uit je muur", pine: "Den", ink: "Inktblauw", clay: "Klei", plum: "Pruim", wine: "Wijn", own: "Kies een kleur" },
  },
  tour: {
    of: (i: number, n: number) => `Stap ${i} van ${n}`,
    prev: "Vorige",
    next: "Volgende",
    done: "Klaar",
    close: "Tips sluiten",
    top: "Bovenaan",
    left: "Links",
    empty: "Je widget",
    menu: ["Waar wil je je menu?", "Probeer boven en links. Je canvas maakt vanzelf ruimte. Je kunt het altijd aanpassen onder Help."],
    canvases: (name: string) => ["Je canvassen", `“${name}” is je eerste canvas. Met + maak je er een bij voor werk of het weekend, elk met een eigen uiterlijk.`],
    tiles: (touch) => ["Widgets verversen vanzelf", `Zonder AI, zo vaak als je wilt. ${touch ? "Houd een widget even vast" : "Klik met de rechtermuisknop op een widget"} voor het menu. Daar ververs je hem, pas je de maat aan of zie je waar hij uit leest.`],
    widgetMenu: (touch) => ["Het menu van een widget", `${touch ? "Houd een widget even vast" : "Klik met de rechtermuisknop op een widget"} om hem te verversen, de maat aan te passen of van je canvas te halen.`],
    tilesEmpty: ["Hier komen je widgets", "Vraag je assistent om een widget, of voeg er een toe via Ontdekken. Elke widget ververst vanzelf, zonder AI."],
    ideas: ["Ontdekken", "Kant-en-klare widgets om mee te beginnen. Ze werken meteen, zonder AI."],
    assistant: ["Je assistent", "Vraag hem iets of geef hem een klus, zoals “Wat is er veranderd sinds vanochtend?”. Wat hij verstuurt, wacht op je goedkeuring."],
    assistantNoAi: ["Je assistent", "Vraag hem iets of geef hem een klus, zodra je in Instellingen je eigen AI kiest. Je widgets verversen ook zonder AI."],
    help: ["Help", "Hier vind je de tips altijd terug, en zet je je menu boven of links."],
  },
};

export const SHELL_WORDS: Record<Lang, ShellWords> = { en, nl };

export function needsYou(lang: Lang, d: DefaultAssistant | undefined, refused: Harness[]): { text: string; wrong: boolean; place: string } | undefined {
  if (d && d.harness === null) return { text: ASSISTANT_WORDS[lang].homeNoDefault, wrong: false, place: "#/assistant" };
  const stands = d && standing(d, lang, true);
  if (stands?.wrong) return { ...stands, place: "#/assistant" };
  const others = refused.filter((h) => !(d?.harness === h && d.canRun === false));
  if (others.length) return { text: SHELL_WORDS[lang].refused(others.map((h) => HARNESS_NAMES[h])), wrong: true, place: "#/settings/home" };
  return stands && { ...stands, place: "#/assistant" };
}
