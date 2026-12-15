import type { Coded } from "@yourcanvas/protocol/codes";
import type { YourcanvasAccount } from "../../lib/types.ts";

const STAND_IN_ACCOUNT_SITE = "https://account.stand-in.invalid";
const NOTHING = { link: null, code: null, endsAt: null, name: null, email: null, reason: null };
const DECLINED: Coded = { code: "account sign-in declined" };
const EXPIRED: Coded = { code: "account sign-in timed out" };

export function memoryAccount({ person = { name: "Anna de Vries" as string | null, email: "anna.devries@gmail.com" as string | null }, approveAfterMs = 0 } = {}) {
  let view: Omit<YourcanvasAccount, "site"> = { state: "signed out", ...NOTHING };
  let startedAt = 0;
  let codes = 0;
  const self = {
    person,
    site: STAND_IN_ACCOUNT_SITE,
    unreachable: undefined as Coded | undefined,
    asked: [] as string[],
    get view(): YourcanvasAccount {
      return { ...view, site: self.site };
    },
    approve() {
      view = { state: "signed in", ...NOTHING };
    },
    decline() {
      view = { state: "declined", ...NOTHING, reason: DECLINED };
    },
    expire() {
      view = { state: "expired", ...NOTHING, reason: EXPIRED };
    },
    signedOut(reason: Coded | null) {
      view = { state: "signed out", ...NOTHING, reason };
    },
    waiting(endsAt = new Date(Date.now() + 15 * 60_000), link?: string) {
      const code = `SMPL${String(++codes).padStart(4, "0")}`;
      startedAt = Date.now();
      view = { state: "waiting for you", ...NOTHING, link: link ?? `${STAND_IN_ACCOUNT_SITE}/device?user_code=${code}`, code, endsAt: endsAt.toISOString() };
    },
    now(): YourcanvasAccount {
      if (view.state === "waiting for you" && approveAfterMs > 0 && Date.now() - startedAt >= approveAfterMs) self.approve();
      if (view.state !== "signed in") return self.view;
      if (self.unreachable) return { ...self.view, reason: self.unreachable };
      return { ...self.view, name: self.person.name, email: self.person.email };
    },
    route(route: string): [number, unknown] | undefined {
      if (!/^\w+ \/supervisor\/account(\/|$)/.test(route)) return undefined;
      self.asked.push(route);
      if (route === "GET /supervisor/account") return [200, self.now()];
      if (route === "POST /supervisor/account/start") {
        if (view.state === "signed in") return [409, { code: "account signed in already" }];
        if (self.unreachable) return [502, self.unreachable];
        self.waiting();
        return [200, self.view];
      }
      if (route === "POST /supervisor/account/sign-out") {
        if (view.state !== "signed in" && view.state !== "waiting for you") return [409, { code: "account not signed in" }];
        view = { state: "signed out", ...NOTHING };
        return [200, self.view];
      }
      return [404, { error: "There is no such route." }];
    },
  };
  return self;
}
