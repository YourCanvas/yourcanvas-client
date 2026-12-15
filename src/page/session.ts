import type { Account, SignIn } from "@yourcanvas/protocol/contracts/connection-engine";
import type { McpHostRecord } from "../lib/types.ts";
import type { Lang } from "./intro/language.ts";
import { ago, capital } from "./words.ts";
import { codeWords } from "./code-words.ts";

export interface SessionWords {
  text: string;
  wrong: boolean;
  signIn: false | "Sign in" | "Sign in again";
}

const SAID = {
  en: {
    signingIn: "Signing in now.",
    checking: "Checking that you are signed in…",
    justNow: "Signed in just now.",
    cancelled: "The sign-in was cancelled.",
    failed: "The sign-in did not work.",
    noSignIn: "No sign-in needed.",
    signedIn: (at: string) => `Signed in${at && ` ${at}`}.`,
    lastRead: (at: string) => `Signed in. The last read worked${at && ` ${at}`}.`,
    signedOut: (at: string) => `Signed out${at && ` ${at}`}. Sign in again.`,
    other: (at: string) => `The site showed another account${at && ` ${at}`}. Sign in again as this one.`,
    challenge: (at: string) => `The site asked for a robot check${at && ` ${at}`}. Sign in and finish it there.`,
    notSignedIn: "Not signed in.",
  },
  nl: {
    signingIn: "Je logt nu in.",
    checking: "Controleren of je bent ingelogd…",
    justNow: "Zojuist ingelogd.",
    cancelled: "Het inloggen is geannuleerd.",
    failed: "Het inloggen is niet gelukt.",
    noSignIn: "Inloggen is niet nodig.",
    signedIn: (at: string) => (at ? `${capital(at)} ingelogd.` : "Ingelogd."),
    lastRead: (at: string) => `Ingelogd. Het laatste lezen lukte${at && ` ${at}`}.`,
    signedOut: (at: string) => `${at ? `${capital(at)} uitgelogd` : "Uitgelogd"}. Log opnieuw in.`,
    other: (at: string) => `De site toonde${at && ` ${at}`} een ander account. Log opnieuw in als dit account.`,
    challenge: (at: string) => `De site vroeg${at && ` ${at}`} om een robotcontrole. Log in en rond die daar af.`,
    notSignedIn: "Niet ingelogd.",
  },
};

export function sessionOf(account: Account, signIn: SignIn | undefined, lang: Lang = "en"): SessionWords {
  const w = SAID[lang];
  const evidence = account.session?.evidence?.at;
  if (underWay(account, signIn)) return { text: signIn!.state === "open" ? w.signingIn : w.checking, wrong: false, signIn: false };
  const known = keptWords(account, lang);
  if (signIn && signIn.state !== "open" && signIn.state !== "checking" && (!evidence || Date.parse(signIn.endedAt ?? signIn.startedAt) >= Date.parse(evidence))) {
    if (signIn.state === "signed in") return { text: w.justNow, wrong: false, signIn: false };
    if (signIn.state === "cancelled") return { text: w.cancelled, wrong: false, signIn: known.signIn };
    return { text: signIn.reason ? codeWords(signIn.reason, lang) : w.failed, wrong: true, signIn: known.signIn };
  }
  return known;
}

export function underWay(account: Account, signIn: SignIn | undefined): boolean {
  const evidence = account.session?.evidence?.at;
  return !!signIn && (signIn.state === "open" || signIn.state === "checking") && (!evidence || Date.parse(evidence) < Date.parse(signIn.startedAt));
}

function keptWords({ session: kept }: Account, lang: Lang): SessionWords {
  const w = SAID[lang];
  if (!kept) return { text: w.noSignIn, wrong: false, signIn: false };
  const at = kept.evidence ? ago(kept.evidence.at, Date.now(), lang) : "";
  switch (kept.state) {
    case "signed-in":
      return kept.evidence?.kind === "sign-in"
        ? { text: w.signedIn(at), wrong: false, signIn: false }
        : { text: w.lastRead(at), wrong: false, signIn: false };
    case "signed-out": return { text: w.signedOut(at), wrong: true, signIn: "Sign in again" };
    case "other-account": return { text: w.other(at), wrong: true, signIn: "Sign in again" };
    case "challenge": return { text: w.challenge(at), wrong: true, signIn: "Sign in again" };
    default: return { text: w.notSignedIn, wrong: false, signIn: "Sign in" };
  }
}

export function mcpSessionOf(record: McpHostRecord | undefined, readAt: string | undefined, lang: Lang = "en"): SessionWords {
  const w = SAID[lang];
  const signIn = record?.signIn;
  if (!signIn) return { text: w.notSignedIn, wrong: false, signIn: "Sign in" };
  if (!signIn.signedIn) return { text: w.signedOut(""), wrong: true, signIn: "Sign in again" };
  if (readAt && Date.parse(readAt) >= Date.parse(signIn.signedInAt)) return { text: w.lastRead(ago(readAt, Date.now(), lang)), wrong: false, signIn: false };
  return { text: w.signedIn(ago(signIn.signedInAt, Date.now(), lang)), wrong: false, signIn: false };
}

export function standingOf(account: Account, signIn: SignIn | undefined, mcp: McpHostRecord[] | undefined, lang: Lang = "en", readAt?: string): SessionWords {
  return account.version === "mcp" ? mcpSessionOf(mcp?.find((r) => r.account === account.id), readAt, lang) : sessionOf(account, signIn, lang);
}
