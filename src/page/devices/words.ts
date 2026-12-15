import type { Lang } from "../intro/language.ts";

const en = {
  add: "Add a device",
  making: "Making a link…",
  title: "Add a device",
  lead: "Scan this with the Your Canvas app on your phone. On a computer, open the link instead.",
  once: (until: string) => `Works once, until ${until}. Keep it to yourself. It lets a device in.`,
  qr: "The link as a code to scan",
  link: "Link",
  address: "Pair using",
  choose: "Choose an address the new device can reach. The app learns the others after pairing.",
  changed: "That address is no longer available. Make a new link.",
  code: "Code",
  certificate: "Certificate",
  certificateNote: "The new device's browser will warn you about this address once. Only continue if it shows this fingerprint.",
  copy: "Copy link",
  copied: "Copied",
  done: "Done",
  expired: "This link has expired. It can no longer pair a device.",
  again: "Make a new link",
  paired: (name: string) => `“${name}” is paired and now in the list above.`,
  noAddress: "We can't read your home's address right now, so there's no link yet. Try again in a moment.",
  bothWays: "The phone then works at home and away.",
  browser: {
    title: "Pairing in a browser?",
    compare: "It asks you to compare a number first.",
    one: "A browser pairs with one address.",
    where: "Where will that browser be?",
    atHome: "At home",
    away: "Away from home",
    awayNote: "The link above is now the one for away. There is nothing to compare. The browser checks the address itself.",
  },

  forget: "Forget device",
  forgetTitle: (name: string) => `Forget “${name}”?`,
  forgetText: "It is unpaired and can no longer reach or unlock your home. You can pair it again later.",
  forgetOwnText: "This is the device you are using. It is unpaired at once and can no longer reach or unlock your home. To use it again, you need a new pairing link.",
  keep: "Keep it",
  close: "Close",
};

type AddDeviceWords = typeof en;

const nl: AddDeviceWords = {
  add: "Apparaat toevoegen",
  making: "Link maken…",
  title: "Apparaat toevoegen",
  lead: "Scan dit met de Your Canvas-app op je telefoon. Open op een computer de link.",
  once: (until) => `Werkt één keer, tot ${until}. Houd hem voor jezelf. Hij laat een apparaat binnen.`,
  qr: "De link als code om te scannen",
  link: "Link",
  address: "Koppelen via",
  choose: "Kies een adres dat het nieuwe apparaat kan bereiken. Na het koppelen krijgt de app ook de andere adressen.",
  changed: "Dat adres is niet meer beschikbaar. Maak een nieuwe link.",
  code: "Code",
  certificate: "Certificaat",
  certificateNote: "De browser op het nieuwe apparaat waarschuwt één keer voor dit adres. Ga alleen verder als hij deze vingerafdruk toont.",
  copy: "Link kopiëren",
  copied: "Gekopieerd",
  done: "Klaar",
  expired: "Deze link is verlopen. Hij kan geen apparaat meer koppelen.",
  again: "Nieuwe link maken",
  paired: (name) => `“${name}” is gekoppeld en staat nu in de lijst hierboven.`,
  noAddress: "We kunnen het adres van Your Canvas thuis nu niet lezen, dus er is nog geen link. Probeer het zo opnieuw.",
  bothWays: "De telefoon werkt dan thuis en onderweg.",
  browser: {
    title: "Koppelen in een browser?",
    compare: "Die vraagt je eerst een nummer te vergelijken.",
    one: "Een browser koppelt aan één adres.",
    where: "Waar is die browser straks?",
    atHome: "Thuis",
    away: "Onderweg",
    awayNote: "De link hierboven is nu die voor onderweg. Je hoeft niets te vergelijken. De browser controleert het adres zelf.",
  },

  forget: "Apparaat vergeten",
  forgetTitle: (name) => `“${name}” vergeten?`,
  forgetText: "Het wordt ontkoppeld en kan Your Canvas thuis niet meer bereiken of ontgrendelen. Je kunt het later opnieuw koppelen.",
  forgetOwnText: "Dit is het apparaat dat je nu gebruikt. Het wordt meteen ontkoppeld en kan Your Canvas thuis niet meer bereiken of ontgrendelen. Om het weer te gebruiken, heb je een nieuwe koppellink nodig.",
  keep: "Houden",
  close: "Sluiten",
};

export const addDeviceWords = (lang: Lang): AddDeviceWords => (lang === "nl" ? nl : en);

const addressesEn = {
  title: "Home addresses",
  lead: "The app switches between your home network and your VPN. Connect is coming soon for anyone who’d like us to handle remote access.",
  browser: "This browser stays on the address you paired with. The phone and desktop apps can switch addresses.",
  local: "Add or remove addresses in the app on your home computer.",
  private: "Only this computer can reach your home. Network access is off.",
  empty: "Your home has no network address right now.",
  saved: "Saved on your home",
  here: "Saved on this device",
  current: "In use",
  nearby: "On this computer",
  offline: "Unavailable on your home",
  routes: "Test from this device",
  testing: "Testing…",
  reached: "Reached from this device",
  failed: "Not reached",
  check: "Some addresses only work on your home Wi-Fi or VPN. Check the connection and access rules on this device.",
  again: "Try again",
  add: "Add address",
  input: "VPN IP address or host name",
  hint: "Use your home computer’s address in Tailscale, NetBird or another VPN.",
  found: "Found on this computer",
  preview: "All paired devices will receive this address.",
  invalid: "Enter just the IP address or host name without a port.",
  save: "Check and save",
  saving: "Checking…",
  sync: "Open the app on each paired device while its original address still works.",
  limit: "Remove an address to add another.",
  remove: "Remove",
  confirm: "Remove this address?",
  warning: "Devices using this address need another way to reach your home. They’ll stay paired.",
  active: "This device is using that address now. Removing it could disconnect you.",
  removed: "Address removed.",
  cancel: "Cancel",
};

const addressesNl: typeof addressesEn = {
  title: "Thuisadressen",
  lead: "De app wisselt tussen je thuisnetwerk en je VPN. Liever zelf geen VPN instellen? Binnenkort regelt Connect de verbinding voor je.",
  browser: "Deze browser blijft op het adres waarmee je hebt gekoppeld. De apps op je telefoon en computer kunnen van adres wisselen.",
  local: "Voeg adressen toe of verwijder ze in de app op je computer thuis.",
  private: "Alleen deze computer kan verbinding maken. Netwerktoegang staat uit.",
  empty: "Your Canvas thuis heeft nu geen netwerkadres.",
  saved: "Thuis bewaard",
  here: "Bewaard op dit apparaat",
  current: "In gebruik",
  nearby: "Op deze computer",
  offline: "Thuis niet beschikbaar",
  routes: "Testen vanaf dit apparaat",
  testing: "Testen…",
  reached: "Bereikbaar vanaf dit apparaat",
  failed: "Niet bereikbaar",
  check: "Sommige adressen werken alleen via je wifi thuis of je VPN. Controleer de verbinding en de toegangsregels op dit apparaat.",
  again: "Opnieuw proberen",
  add: "Adres toevoegen",
  input: "VPN-adres of hostnaam",
  hint: "Gebruik het adres van je computer thuis in Tailscale, NetBird of een andere VPN.",
  found: "Gevonden op deze computer",
  preview: "Alle gekoppelde apparaten krijgen dit adres.",
  invalid: "Vul alleen het IP-adres of de hostnaam in zonder poort.",
  save: "Controleren en bewaren",
  saving: "Controleren…",
  sync: "Open de app op elk gekoppeld apparaat zolang het oorspronkelijke adres nog werkt.",
  limit: "Verwijder een adres om een ander toe te voegen.",
  remove: "Verwijderen",
  confirm: "Dit adres verwijderen?",
  warning: "Apparaten die dit adres gebruiken hebben een andere verbinding nodig. Ze blijven gekoppeld.",
  active: "Dit apparaat gebruikt dit adres nu. Als je het verwijdert, kan de verbinding wegvallen.",
  removed: "Adres verwijderd.",
  cancel: "Annuleren",
};

export const addressWords = (lang: Lang) => lang === "nl" ? addressesNl : addressesEn;

const logEn = {
  title: "Log",
  list: "Log, newest first",
  thisDevice: "This device",
  assistant: "Your assistant",
  connections: "The connections",
  aDevice: "A device",
  on: (account: string) => ` on ${account}`,
  blocked: (n: number, account?: string) => `The connections blocked ${n === 1 ? "a request" : `${n} requests`}${account ? ` on ${account}` : ""}`,
  more: (n: number) => `and ${n} more`,
  fewer: "Show fewer",
};

export type LogWords = typeof logEn;

const logNl: LogWords = {
  title: "Logboek",
  list: "Logboek, nieuwste eerst",
  thisDevice: "Dit apparaat",
  assistant: "Je assistent",
  connections: "De verbindingen",
  aDevice: "Een apparaat",
  on: (account) => ` bij ${account}`,
  blocked: (n, account) => `De verbindingen hielden ${n === 1 ? "een verzoek" : `${n} verzoeken`} tegen${account ? ` bij ${account}` : ""}`,
  more: (n) => `en nog ${n}`,
  fewer: "Minder tonen",
};

export const logWords = (lang: Lang): LogWords => (lang === "nl" ? logNl : logEn);

export type KeptBy = "keychain" | "windows" | "keyring" | "file";

const devicesEn = {
  title: "Devices",
  note: "Paired devices can open Your Canvas and approve actions.",
  thisDevice: "This device",
  homeChip: "Home",
  paired: (ago: string) => `Paired ${ago}`,
  codeRow: "Its code",
  key: "Its key",
  keyProgram: (kept?: KeptBy, file?: string): string => ({
    keychain: "In this Mac's keychain. A copied disk or backup can't use it.",
    windows: "Locked by Windows. A copied disk or backup can't use it. Other programs you run can still reach it.",
    keyring: "In this computer's keyring. A copied disk or backup can't use it. Other programs you run can still reach it.",
    file: `Kept by the app on this computer, in a file only you can read${file ? ` (${file})` : ""}.`,
  })[kept ?? "file"],
  keyBrowser: "In this browser. Clearing this site's data disconnects this device.",
  home: "Your home",
  homeRuns: "Runs",
  homeNot: "Not everything runs",
  homeGone: "Not answering",
  started: (ago: string) => `Started ${ago}`,
  version: (v: string) => `version ${v}`,
  engines: { connectionEngine: "Connections", assistantEngine: "Assistant" },
  since: (state: string, at: string) => `${state} since ${at}`,
  restarts: (n: number) => (n === 1 ? "1 restart" : `${n} restarts`),
  lastStop: (why: string) => `Last stop. ${why}`,
  revoked: (n: number) => (n === 1 ? "1 revoked" : `${n} revoked`),
  revokedAt: (ago: string) => `Revoked ${ago}`,
  log: "Log",
  lead: "They can open Your Canvas and approve actions.",
  revokedRow: "Revoked devices",
  logRow: "Device log",
  troubleshooting: "Troubleshooting",
  enginesRow: "Engines",
  enginesAll: "Connections and Assistant both run.",
  enginesDown: (names: string[]) => (names.length === 1 ? `${names[0]} doesn't answer.` : `${names.join(" and ")} don't answer.`),
  pairedRow: "Paired",
};

export type DevicesWords = typeof devicesEn;

const devicesNl: DevicesWords = {
  title: "Apparaten",
  note: "Gekoppelde apparaten kunnen Your Canvas openen en acties goedkeuren.",
  thisDevice: "Dit apparaat",
  homeChip: "Thuis",
  paired: (ago) => `Gekoppeld ${ago}`,
  codeRow: "De code",
  key: "De sleutel",
  keyProgram: (kept, file) => ({
    keychain: "In de sleutelhanger van deze Mac. Een gekopieerde schijf of back-up kan er niets mee.",
    windows: "Vergrendeld door Windows. Een gekopieerde schijf of back-up kan er niets mee. Andere programma's die je gebruikt kunnen er nog wel bij.",
    keyring: "In de sleutelbos van deze computer. Een gekopieerde schijf of back-up kan er niets mee. Andere programma's die je gebruikt kunnen er nog wel bij.",
    file: `Bewaard door de app op deze computer, in een bestand dat alleen jij kunt lezen${file ? ` (${file})` : ""}.`,
  })[kept ?? "file"],
  keyBrowser: "In deze browser. Wis je de gegevens van deze site, dan is dit apparaat ontkoppeld.",
  home: "Thuis",
  homeRuns: "Draait",
  homeNot: "Niet alles draait",
  homeGone: "Antwoordt niet",
  started: (ago) => `Gestart ${ago}`,
  version: (v) => `versie ${v}`,
  engines: { connectionEngine: "Verbindingen", assistantEngine: "Assistent" },
  since: (state, at) => `${state} sinds ${at}`,
  restarts: (n) => (n === 1 ? "1 keer herstart" : `${n} keer herstart`),
  lastStop: (why) => stopNl(why),
  revoked: (n) => `${n} ingetrokken`,
  revokedAt: (ago) => `Ingetrokken ${ago}`,
  log: "Logboek",
  lead: "Ze kunnen Your Canvas openen en acties goedkeuren.",
  revokedRow: "Ingetrokken apparaten",
  logRow: "Logboek van je apparaten",
  troubleshooting: "Problemen oplossen",
  enginesRow: "Engines",
  enginesAll: "Verbindingen en Assistent draaien allebei.",
  enginesDown: (names) => (names.length === 1 ? `${names[0]} antwoordt niet.` : `${names.join(" en ")} antwoorden niet.`),
  pairedRow: "Gekoppeld",
};

function stopNl(why: string): string {
  const busy = /data disk .*is in use by another engine machine/.test(why);
  const start = /^The engine machine did not start(?:: (.+)|\.$)/.exec(why);
  if (start) return `Kon de laatste keer niet starten${busy ? ", de gegevensschijf was nog in gebruik" : start[1] ? `. ${start[1]}` : ""}`;
  if (busy) return "Laatst gestopt, de gegevensschijf was nog in gebruik";
  const code = /(?:ended|exited) with code (\d+)\.$/.exec(why)?.[1];
  if (code) return code === "0" ? "Laatst vanzelf gestopt" : `Laatst gestopt met een fout (code ${code})`;
  const signal = /was ended by (SIG[A-Z0-9]+)\.$/.exec(why)?.[1];
  if (signal) return `Laatst afgebroken (${signal})`;
  if (/ended by itself\.$/.test(why)) return "Laatst vanzelf gestopt";
  return `Laatst gestopt. ${why}`;
}

export const devicesWords = (lang: Lang): DevicesWords => (lang === "nl" ? devicesNl : devicesEn);

const noteEn = {
  newByHost: (name: string) => `New device “${name}” paired at your home`,
  newBy: (name: string, by: string) => `New device “${name}” paired by “${by}”`,
  gone: (name: string) => `“${name}” was revoked at your home`,
  keys: (date: string) => `Your device keys were changed outside Your Canvas on ${date}`,
  ok: "OK",
  devices: "See your devices",
};

type NoteWords = typeof noteEn;

const noteNl: NoteWords = {
  newByHost: (name) => `Nieuw apparaat “${name}” thuis gekoppeld`,
  newBy: (name, by) => `Nieuw apparaat “${name}” gekoppeld door “${by}”`,
  gone: (name) => `“${name}” is thuis ingetrokken`,
  keys: (date) => `De sleutels van je apparaten zijn op ${date} buiten Your Canvas om gewijzigd`,
  ok: "Oké",
  devices: "Bekijk je apparaten",
};

export const noteWords = (lang: Lang): NoteWords => (lang === "nl" ? noteNl : noteEn);
