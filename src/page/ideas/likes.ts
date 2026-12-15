import type { GalleryLikes } from "../../lib/types.ts";

export interface Heart {
  count: number;
  mine: boolean;
}

export type Tapped = "done" | "sign in" | "refused" | "busy";

export type Gated = Exclude<Tapped, "sign in"> | "not now";

export interface Asked {
  kind: "like" | "report";
  name: string;
}

export async function throughAccount(first: () => Promise<Tapped>, ask: () => Promise<boolean>, again: () => Promise<Tapped>): Promise<Gated> {
  const tapped = await first();
  if (tapped !== "sign in") return tapped;
  if (!(await ask())) return "not now";
  const after = await again();
  return after === "sign in" ? "refused" : after;
}

export const heartsShown = (read: GalleryLikes | undefined): read is GalleryLikes =>
  !!read && !(read.problem && Object.keys(read.likes).length === 0);

export const signedOut = (read: GalleryLikes | undefined) => !!read && read.mine === null && read.problem === null;

export function heartOf(read: GalleryLikes, id: string, going?: Heart): Heart {
  return going ?? { count: read.likes[id] ?? 0, mine: read.mine?.includes(id) ?? false };
}

export function afterLike(read: GalleryLikes, answer: { widget: string; liked: boolean; count: number }): GalleryLikes {
  const others = (read.mine ?? []).filter((w) => w !== answer.widget);
  return { ...read, likes: { ...read.likes, [answer.widget]: answer.count }, mine: answer.liked ? [...others, answer.widget] : others };
}
