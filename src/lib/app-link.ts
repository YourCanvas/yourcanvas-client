const OAUTH_RETURN = /^yourcanvas:\/\/oauth\/return[#?]/;
const GALLERY_WIDGET = /^yourcanvas:\/\/gallery\/([a-z0-9][a-z0-9-]{0,63})$/;

export type AppLink = { kind: "oauth"; link: string } | { kind: "gallery"; widget: string };

export function appLinkOf(text: unknown): AppLink | undefined {
  if (typeof text !== "string" || text.length > 4096) return undefined;
  if (OAUTH_RETURN.test(text)) return { kind: "oauth", link: text };
  const widget = GALLERY_WIDGET.exec(text)?.[1];
  return widget ? { kind: "gallery", widget } : undefined;
}

export const isAppLink = (text: unknown): text is string => appLinkOf(text) !== undefined;
