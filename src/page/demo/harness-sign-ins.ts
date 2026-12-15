import type { Harness } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { HarnessSignIn, HarnessSignInStatus } from "../../lib/types.ts";

type Answer = [number, unknown];

export interface SignInLooks {
  startMs: number;
  answerMs: number;
  claudeLink: string;
  codex: { link: string; code: string; doneAfterMs?: number };
  opencode: { link: string; code: string; doneAfterMs?: number };
  takes: (code: string) => boolean;
}

export function harnessSignIns(status: HarnessSignInStatus[], looks: SignInLooks) {
  const flows = new Map<Harness, HarnessSignIn>();
  const underWay = (f?: HarnessSignIn) => f !== undefined && ["starting", "waiting for you", "signing in"].includes(f.state);
  const signedIn = (harness: Harness) => {
    Object.assign(flows.get(harness)!, { state: "done", link: null, code: null });
    Object.assign(status.find((s) => s.harness === harness)!, { state: "present", kind: "subscription", provider: harness === "codex" ? "openai" : harness === "opencode" ? "go" : "anthropic", goodUntil: Date.now() + 8 * 3_600_000, renewedAt: Date.now(), refusedAt: null });
  };
  return {
    status,
    flows: () => [...flows.values()],
    entered: (harness: "codex" | "opencode" = "codex") => signedIn(harness),
    command(name: string, input: { harness?: Harness; code?: string }): Answer | undefined {
      if (!["sign-in.list", "sign-in.start", "sign-in.answer", "sign-in.cancel"].includes(name)) return undefined;
      const what = name.slice("sign-in.".length);
      if (what === "list") return [200, { signIns: [...flows.values()] }];
      const harness = input.harness;
      if (harness !== "claude code" && harness !== "codex" && harness !== "opencode") return [400, { error: "harness must be one of: claude code, codex, opencode.", kind: "bad request" }];
      const flow = flows.get(harness);
      if (what === "start") {
        if (underWay(flow)) return [409, { code: "harness sign-in under way", harness, kind: "refused" }];
        const now = Date.now();
        const f: HarnessSignIn = { harness, state: "starting", link: null, code: null, asksForCode: harness === "claude code", startedAt: now, endsAt: now + 600_000, reason: null };
        flows.set(harness, f);
        setTimeout(() => {
          if (f.state !== "starting") return;
          if (harness === "claude code") return void Object.assign(f, { state: "waiting for you", link: looks.claudeLink });
          const shows = harness === "opencode" ? looks.opencode : looks.codex;
          Object.assign(f, { state: "waiting for you", link: shows.link, code: shows.code });
          if (shows.doneAfterMs !== undefined) setTimeout(() => f.state === "waiting for you" && signedIn(harness), shows.doneAfterMs);
        }, looks.startMs);
        return [200, f];
      }
      if (what === "answer") {
        if (!flow || flow.state !== "waiting for you" || !flow.asksForCode) return [409, { code: "harness sign-in not waiting", harness, kind: "refused" }];
        if (!/^[^\s#]+#[^\s#]+$/.test(String(input.code ?? "").trim())) return [422, { code: "harness code wrong", kind: "invalid" }];
        flow.state = "signing in";
        const right = looks.takes(String(input.code).trim());
        setTimeout(() => (right ? signedIn(harness) : Object.assign(flow, { state: "refused", link: null, reason: { code: "harness code not taken", harness } })), looks.answerMs);
        return [200, flow];
      }
      if (!underWay(flow)) return [409, { code: "harness sign-in not waiting", harness, kind: "refused" }];
      return [200, Object.assign(flow!, { state: "cancelled", link: null, code: null, reason: { code: "sign-in cancelled" } })];
    },
  };
}
