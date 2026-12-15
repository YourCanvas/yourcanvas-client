import type { CatalogueServer } from "@yourcanvas/protocol/contracts/connection-engine";
import type { McpSignInMore } from "../../lib/types.ts";
import type { McpWords } from "./words.ts";

export function gallerySignIn(gallery: CatalogueServer | undefined): { more?: McpSignInMore; scopes?: string[]; help?: string } {
  if (!gallery) return {};
  const claim = gallery.claim === "email";
  const more: McpSignInMore = {
    ...(gallery.authorize ? { authorize: gallery.authorize } : {}),
    ...(claim && gallery.scopes ? { scopes: gallery.scopes } : {}),
    ...(claim ? { claim: true } : {}),
  };
  const scopes = claim && gallery.scopes ? [...new Set([...gallery.scopes, "email"])] : undefined;
  const help = gallery.needs === "own-app" ? gallery.help : undefined;
  return { ...(Object.keys(more).length ? { more } : {}), ...(scopes ? { scopes } : {}), ...(help ? { help } : {}) };
}

export const signInReady = (found: unknown, galleryReady: boolean): boolean => found !== undefined && found !== "key" && galleryReady;

export function permsOf(scopes: string[], w: Pick<McpWords, "scopeWords">): string[] | undefined {
  const named = scopes.filter((s) => s !== "openid");
  return named.length && named.every((s) => Object.hasOwn(w.scopeWords, s)) ? named.map((s) => w.scopeWords[s]!) : undefined;
}
