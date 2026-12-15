import type { SignIn } from "@yourcanvas/protocol/contracts/connection-engine";
import type { SignInWords } from "./words.ts";
import { codeWords } from "../code-words.ts";
import type { Lang } from "../intro/language.ts";

export type Field = "username" | "password";

interface Strip {
  sentence: string;
  problem: boolean;
  fills: Field[];
  main: { label: string; does: "done" | "close"; enabled: boolean };
}

interface Known {
  signIn?: SignIn;
  connected: boolean;
  problem?: string;
  note?: string;
  busy?: "fill" | "done";
}

const RUNNING = ["open", "checking"];

export function stripOf(k: Known, w: SignInWords, site: string, name: string | undefined, lang: Lang = "en"): Strip {
  const s = k.signIn;
  if (s && !RUNNING.includes(s.state)) {
    if (s.state === "signed in") return { sentence: name === undefined ? w.doneNew(site) : w.done(name), problem: false, fills: [], main: { label: w.doneButton, does: "close", enabled: true } };
    return { sentence: s.reason ? codeWords(s.reason, lang) : w.notSignedIn, problem: true, fills: [], main: { label: w.closeButton, does: "close", enabled: true } };
  }
  if (k.problem) return { sentence: k.problem, problem: true, fills: [], main: { label: w.closeButton, does: "close", enabled: true } };
  const signInButton = (enabled: boolean) => ({ label: w.signedIn, does: "done" as const, enabled });
  const fills = (["username", "password"] as const).filter((f) => s?.fill?.[f]);
  if (s?.state === "checking" || k.busy === "done") return { sentence: w.checking, problem: false, fills, main: signInButton(false) };
  if (!s || !k.connected) return { sentence: w.opening(site), problem: false, fills: [], main: signInButton(false) };
  return { sentence: k.note ?? w.open, problem: false, fills, main: signInButton(!k.busy) };
}

const BAR = 56;
const STRIP = 64;
const AROUND = 24;

const PHONE = 560;

export function windowSize(page: { width: number; height: number }, display: { width: number; height: number }, strip = STRIP): { width: number; site: number } {
  const ratio = display.width / display.height;
  const around = page.width <= PHONE ? 0 : AROUND;
  const width = Math.max(200, Math.min(display.width, page.width - 2 * around, (page.height - 2 * around - BAR - strip) * ratio));
  return { width: Math.floor(width), site: Math.floor(width / ratio) };
}
