import { answer } from "../../lib/errors.ts";
import { useLive, useRead } from "../live.tsx";

export type Way = "home" | "connect";

export function useWay(): Way | undefined {
  const { where, home, client } = useLive();
  const program = useRead<Way | undefined>(async (c) => (where === "program" ? (await answer<{ way: Way | null }>(await c.sender.send("GET", "/program/way"))).way ?? undefined : undefined),
    [where], ["home"]).data;
  if (where === "program") return program;
  if (!home) return undefined;
  const connect = home.frontDoor.connect;
  return connect && new URL(client.sender.address("/"), location.href).host === new URL(connect.address).host ? "connect" : "home";
}
