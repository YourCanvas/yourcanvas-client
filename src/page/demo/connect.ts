import type { Coded } from "@yourcanvas/protocol/codes";
import type { ConnectView } from "../../lib/types.ts";

const SAMPLE_CONNECT_ADDRESS = "https://k7m2x9pq4wtz.connect.yourcanvas.ai:9443";
const SAMPLE_CONNECT_KEY = "9d4e1a7c05b82f63e0a1c9d87b4f25e6038a7d1cb96e4f02a5c83d7e1b60f94a";

const OFF: ConnectView = { state: "off", address: null, certificateEnds: null, reason: null };
const DAY = 86_400_000;

export function memoryConnect({ address = SAMPLE_CONNECT_ADDRESS, setUpMs = 0 } = {}) {
  let view: ConnectView = OFF;
  let settingUpAt = 0;
  const self = {
    refuseOn: undefined as { status: number; coded: Coded } | undefined,
    refuseOff: false,
    asked: [] as string[],
    get view(): ConnectView {
      if (view.state === "setting up" && setUpMs > 0 && Date.now() - settingUpAt >= setUpMs) self.ready();
      return view;
    },
    set(v: Partial<ConnectView>) {
      if (v.state === "setting up" && view.state !== "setting up") settingUpAt = Date.now();
      view = { ...view, ...v };
    },
    ready(ends = new Date(Date.now() + 90 * DAY)) {
      view = { state: "on", address, certificateEnds: ends.toISOString(), reason: null };
    },
    frontDoor(key: string = SAMPLE_CONNECT_KEY): { address: string; keys: string[] } | null {
      return self.view.state === "on" ? { address, keys: [key] } : null;
    },
    route(route: string): [number, unknown] | undefined {
      if (!/^\w+ \/supervisor\/connect(\/|$)/.test(route)) return undefined;
      self.asked.push(route);
      if (route === "GET /supervisor/connect") return [200, self.view];
      if (route === "POST /supervisor/connect/on") {
        if (self.refuseOn) return [self.refuseOn.status, self.refuseOn.coded];
        if (view.state === "off") {
          view = { state: "setting up", address, certificateEnds: null, reason: null };
          settingUpAt = Date.now();
        }
        return [200, self.view];
      }
      if (route === "POST /supervisor/connect/off") {
        if (self.refuseOff) return [502, { code: "account service unreachable" }];
        view = OFF;
        return [200, view];
      }
      return [404, { error: "There is no such route." }];
    },
  };
  return self;
}
