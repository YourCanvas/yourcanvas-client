import { type CSSProperties, useEffect, useSyncExternalStore } from "react";
import type { Wall } from "@yourcanvas/protocol/contracts/assistant-engine";
import { photoUrl, type WallChoice } from "../intro/wall.tsx";
import type { Client } from "../../lib/client.ts";
import { forHome, ownUrl, photos, readWall } from "./own-cache.ts";

export { ownUrl };

const WAITING = "#1f2c44";

export function useOwnWalls(client: Client, walls: (Wall | undefined)[]): void {
  useSyncExternalStore(photos.listen, photos.now);
  forHome(client);
  const ids = walls.flatMap((w) => (w && "own" in w ? [w.own] : []));
  useEffect(() => ids.forEach((id) => readWall(client, id)), [client, ids.join(",")]);
}

export function wallStyle(wall: Wall | undefined): CSSProperties {
  if (!wall) return { backgroundImage: `url("${photoUrl("lake-mcdonald")}")` };
  if ("colour" in wall) return { background: wall.colour };
  if ("own" in wall) {
    const url = ownUrl(wall.own);
    return url ? { backgroundImage: `url("${url}")` } : { background: WAITING };
  }
  return { backgroundImage: `url("${photoUrl(wall.photo)}")` };
}

export function wallChoice(wall: Wall): WallChoice {
  if (!("own" in wall)) return wall as WallChoice;
  const url = ownUrl(wall.own);
  return url ? { own: url } : { colour: WAITING };
}
