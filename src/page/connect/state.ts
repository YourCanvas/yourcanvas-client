import type { Coded } from "@yourcanvas/protocol/codes";
import type { ConnectView } from "../../lib/types.ts";

export type Shown =
  | "none"
  | "signIn"
  | "off"
  | "setup"
  | "on"
  | "renew"
  | "ended"
  | "relay"
  | "paused"
  | "problem";

export type RailValue = "off" | "setup" | "on" | "trying" | "paused" | "stopped";

export interface ConnectShown {
  shown: Shown;
  value?: RailValue;
  reason?: Coded;
}

export function connectShown(view: ConnectView, { signedIn, notForAccount, now = Date.now() }: {
  signedIn?: boolean;
  notForAccount?: boolean;
  now?: number;
}): ConnectShown {
  const reason = view.reason ?? undefined;
  if (view.state === "off") {
    if (notForAccount) return { shown: "none" };
    return { shown: signedIn === false ? "signIn" : "off", value: "off" };
  }
  if (view.state === "setting up") return { shown: "setup", value: "setup", reason };
  if (!reason) return { shown: "on", value: "on" };
  switch (reason.code) {
    case "connect certificate not renewed":
      return view.certificateEnds && Date.parse(view.certificateEnds) > now ? { shown: "renew", value: "on" } : { shown: "ended", value: "stopped" };
    case "connect relay unreachable":
      return { shown: "relay", value: "trying" };
    case "connect off":
      return { shown: "paused", value: "paused" };
    case "connect name gone":
      return { shown: "problem", value: "stopped", reason };
    default:
      return { shown: "problem", value: "trying", reason };
  }
}
