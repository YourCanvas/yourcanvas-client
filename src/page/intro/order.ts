export const STEPS = ["", "name", "canvas", "setup", "scan", "pair", "ai", "sign-in"] as const;
export type Step = (typeof STEPS)[number];

export const NEEDS_PAIRING: readonly Step[] = ["ai", "sign-in"];

export interface Standing {
  paired: boolean;
  firstCanvas: boolean;
  homeHasCanvas?: boolean;
  settingUp?: boolean;
}

const at = (step: Step) => (step === "" ? "#/welcome" : `#/welcome/${step}`);

export function nextStep(from: Step, s: Standing): string {
  switch (from) {
    case "": return at("name");
    case "name": return at("canvas");
    case "canvas": return at(s.paired ? "ai" : s.settingUp ? "setup" : "pair");
    case "setup": return at(s.paired ? "ai" : "pair");
    case "scan": return at("pair");
    case "pair": return s.firstCanvas ? at("ai") : s.homeHasCanvas ? "#/" : at("name");
    case "ai":
    case "sign-in": return "#/";
  }
}
