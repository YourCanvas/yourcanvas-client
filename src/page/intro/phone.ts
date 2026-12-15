import type { Place } from "../../lib/connect.ts";
import { parsePairingLink } from "../../lib/pairing.ts";
import type { Words } from "./words.ts";

export const isPairingLink = (text: string): boolean => {
  try {
    parsePairingLink(text);
    return true;
  } catch {
    return false;
  }
};

export function deviceName(w: Words, place: Place, agent = globalThis.navigator?.userAgent ?? ""): string {
  if (place.where === "program") return w.pair.nameProgram;
  if (!place.phone) return w.pair.nameBrowser;
  // The phone app runs on no Mac: a Mac's user agent there is WKWebView on an iPad.
  return /iPad|Macintosh/.test(agent) ? "iPad" : /iPhone/.test(agent) ? "iPhone" : /Android/.test(agent) ? w.pair.nameAndroid : w.pair.nameBrowser;
}
