import type { Catalogue } from "@yourcanvas/protocol/contracts/connection-engine";
import type { Lang } from "../intro/language.ts";

export interface Keeper {
  take(as: string): HTMLElement | undefined;
  give(as: string, node: HTMLElement): void;
}

export interface Previews {
  serial: number;
  lang: Lang;
  kept: Map<string, { as: string; node: HTMLElement }>;
  catalogue?: Catalogue;
}

export function previewsFor(store: { previews?: Previews }, serial: number | null | undefined, lang: Lang): Previews | undefined {
  if (serial == null) return undefined;
  const now = store.previews;
  if (now && now.serial === serial && now.lang === lang) return now;
  return (store.previews = { serial, lang, kept: new Map() });
}

export function keeperOf(previews: Previews | undefined, id: string): Keeper | undefined {
  if (!previews) return undefined;
  return {
    take: (as) => {
      const kept = previews.kept.get(id);
      if (kept?.as !== as) return undefined;
      previews.kept.delete(id);
      return kept.node;
    },
    give: (as, node) => void previews.kept.set(id, { as, node }),
  };
}
