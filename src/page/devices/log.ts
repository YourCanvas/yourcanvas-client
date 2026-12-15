import type { LogLine } from "@yourcanvas/protocol/contracts/connection-engine";
import type { Device } from "../../lib/types.ts";
import type { Lang } from "../intro/language.ts";
import type { LogWords } from "./words.ts";
import { REASONS as ENGINE_REASONS } from "@yourcanvas/protocol/codes";
import { reasonWords as reasonSentence } from "../code-words.ts";

type Words = { en: string; nl: string };

export const EVENTS: Record<string, Words> = {
  "sign-in started": { en: "started a sign-in", nl: "inloggen begonnen" },
  "login filled in": { en: "filled in a saved login", nl: "bewaarde login ingevuld" },
  "text pasted": { en: "pasted text into a sign-in", nl: "tekst geplakt bij het inloggen" },
  "sign-in done pressed": { en: "pressed “I am signed in”", nl: "op “Ik ben ingelogd” gedrukt" },
  "sign-in cancelled": { en: "cancelled a sign-in", nl: "inloggen afgebroken" },
  "sign-in ended": { en: "a sign-in ended", nl: "inloggen beëindigd" },
  "account added": { en: "added an account", nl: "account toegevoegd" },
  "read switched on": { en: "switched on a read", nl: "lezen aangezet" },
  "site icon": { en: "looked for the site's icon", nl: "icoon van de site gezocht" },
  "view opened": { en: "opened the site's screen", nl: "scherm van de site geopend" },
  read: { en: "read", nl: "lezen" },
  "page shape": { en: "looked at how a page is built", nl: "opbouw van een pagina bekeken" },
  refused: { en: "blocked a request", nl: "verzoek tegengehouden" },
  "approval expiry set": { en: "set how long an action waits for approval", nl: "ingesteld hoe lang een actie op goedkeuring wacht" },
  "action asked": { en: "asked for an action", nl: "actie gevraagd" },
  "action asked again": { en: "asked for an action again", nl: "actie opnieuw gevraagd" },
  "action approved": { en: "approved an action", nl: "actie goedgekeurd" },
  "action denied": { en: "denied an action", nl: "actie geweigerd" },
  "action marked done": { en: "marked an action as done", nl: "actie als gedaan gemarkeerd" },
  "action expired": { en: "an action expired", nl: "actie verlopen" },
  "action finished": { en: "ran an action", nl: "actie uitgevoerd" },
  "token issued": { en: "gave your assistant access", nl: "je assistent toegang gegeven" },
  "token revoked": { en: "took back your assistant's access", nl: "toegang van je assistent ingetrokken" },
  "token ended": { en: "its access ended", nl: "toegang beëindigd" },
  "read switched off": { en: "switched off a read", nl: "lezen uitgezet" },
  "read tested": { en: "tested a read", nl: "lezen getest" },
  "read looked up": { en: "looked something up", nl: "iets opgezocht" },
  "account removed": { en: "removed an account", nl: "account verwijderd" },
  "source added": { en: "added a source", nl: "bron toegevoegd" },
  "source removed": { en: "removed a source", nl: "bron verwijderd" },
  "source updated": { en: "updated a source", nl: "bron bijgewerkt" },
  "source withdrawn": { en: "a source was withdrawn from the catalogue", nl: "bron uit de catalogus teruggetrokken" },
  "source back": { en: "a withdrawn source is back", nl: "teruggetrokken bron is terug" },
  "catalogue taken": { en: "took in the gallery's catalogue", nl: "catalogus van de galerij overgenomen" },
  "catalogue refused": { en: "refused the gallery's catalogue", nl: "catalogus van de galerij geweigerd" },
};

export const VALUES: Record<string, Words> = {
  verified: { en: "verified", nl: "gelukt" },
  failed: { en: "failed", nl: "mislukt" },
  error: { en: "an error", nl: "een fout" },
  done: { en: "done", nl: "gedaan" },
  uncertain: { en: "not sure it went through", nl: "onzeker of het gelukt is" },
  "signed in": { en: "signed in", nl: "ingelogd" },
  refused: { en: "refused", nl: "geweigerd" },
  cancelled: { en: "cancelled", nl: "afgebroken" },
  taken: { en: "found", nl: "gevonden" },
  none: { en: "none found", nl: "niet gevonden" },
  username: { en: "the username", nl: "de gebruikersnaam" },
  password: { en: "the password", nl: "het wachtwoord" },
};

const ASSISTANT_ENGINE = "assistant-engine";

export function whoOf(who: string, me: string, devices: readonly Device[], w: LogWords): string {
  if (who === me) return w.thisDevice;
  if (who === ASSISTANT_ENGINE || who.startsWith("token:")) return w.assistant;
  if (who === "engine") return w.connections;
  return devices.find((d) => d.id === who)?.name ?? w.aDevice;
}

const own = (table: Record<string, Words>, word: string, lang: Lang) => (Object.hasOwn(table, word) ? table[word]![lang] : word);
export const eventWords = (event: string, lang: Lang): string => own(EVENTS, event, lang);
export const valueWords = (value: string, lang: Lang): string => own(VALUES, value, lang);
export const reasonWords = (reason: string, lang: Lang): string =>
  ((ENGINE_REASONS as readonly string[]).includes(reason) ? reasonSentence(reason, lang) : reason);

type LogRow =
  | { kind: "blocked"; key: number; at: string; account: string | undefined; count: number; hosts: string[] }
  | { kind: "line"; key: number; at: string; line: LogLine; count: number };

const text = (v: unknown) => (typeof v === "string" ? v : undefined);
const same = (a: LogLine, b: LogLine) => a.who === b.who && a.event === b.event && JSON.stringify(a.detail) === JSON.stringify(b.detail);

export function hostOf(address: string): string | undefined {
  let host: string | undefined;
  try {
    host = new URL(address).hostname || undefined;
  } catch {
  }
  host ??= /^(\[[^\]]+\]|[^\s/:[\]]+):\d+$/.exec(address)?.[1];
  return host?.replace(/^\[(.*)\]$/, "$1").toLowerCase();
}

export function logRows(lines: readonly LogLine[]): LogRow[] {
  const rows: LogRow[] = [];
  for (const l of lines) {
    const last = rows.at(-1);
    if (l.event === "refused") {
      const account = text(l.detail?.account), host = hostOf(text(l.detail?.address) ?? "");
      if (last?.kind === "blocked" && last.account === account) {
        last.count++;
        last.at = l.at;
        if (host && !last.hosts.includes(host)) last.hosts.push(host);
      } else rows.push({ kind: "blocked", key: l.id, at: l.at, account, count: 1, hosts: host ? [host] : [] });
    } else if (last?.kind === "line" && same(last.line, l)) {
      last.count++;
      last.at = l.at;
    } else rows.push({ kind: "line", key: l.id, at: l.at, line: l, count: 1 });
  }
  return rows.reverse();
}
