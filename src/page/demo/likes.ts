import type { Coded } from "@yourcanvas/protocol/codes";
import { REPORT_REASONS, type GalleryLikes } from "../../lib/types.ts";

const SIGN_IN = { code: "gallery needs sign-in" };
const WIDGET = /^[a-z0-9-]{1,64}$/;

export function memoryLikes(signedIn: () => boolean, { counts = { weather: 12, inbox: 4, subreddit: 2 } as Record<string, number>, mine = ["weather"] } = {}) {
  const self = {
    counts: { ...counts },
    mine: new Set(mine),
    reports: new Map<string, string>(),
    unreachable: undefined as Coded | undefined,
    noneKept: false,
    asked: [] as string[],
    now(): GalleryLikes {
      if (self.unreachable) return { likes: self.noneKept ? {} : self.kept(), mine: null, problem: self.unreachable };
      return { likes: self.kept(), mine: signedIn() ? [...self.mine] : null, problem: null };
    },
    kept: () => Object.fromEntries(Object.entries(self.counts).filter(([, n]) => n > 0)),
    route(route: string, input: { widget?: unknown; liked?: unknown; reason?: unknown } = {}): [number, unknown] | undefined {
      if (!/^\w+ \/supervisor\/gallery\/(likes|like|report)$/.test(route)) return undefined;
      self.asked.push(route);
      if (route === "GET /supervisor/gallery/likes") return [200, self.now()];
      const id = input.widget;
      if (typeof id !== "string" || !WIDGET.test(id)) return [400, { error: "widget must be a widget's id: at most 64 characters of a-z, 0-9 and -." }];
      if (route === "POST /supervisor/gallery/like") {
        if (typeof input.liked !== "boolean") return [400, { error: "liked must be true or false." }];
        if (!signedIn()) return [409, SIGN_IN];
        if (self.unreachable) return [502, self.unreachable];
        if (input.liked !== self.mine.has(id)) self.counts[id] = Math.max(0, (self.counts[id] ?? 0) + (input.liked ? 1 : -1));
        if (input.liked) self.mine.add(id);
        else self.mine.delete(id);
        return [200, { widget: id, liked: input.liked, count: self.counts[id] ?? 0 }];
      }
      if (route === "POST /supervisor/gallery/report") {
        if (typeof input.reason !== "string" || !(REPORT_REASONS as readonly string[]).includes(input.reason)) return [400, { error: `reason must be one of ${REPORT_REASONS.join(", ")}.` }];
        if (!signedIn()) return [409, SIGN_IN];
        if (self.unreachable) return [502, self.unreachable];
        self.reports.set(id, input.reason);
        return [200, { reported: true }];
      }
      return [405, { error: "Send it as POST, with a JSON object as its body." }];
    },
  };
  return self;
}
