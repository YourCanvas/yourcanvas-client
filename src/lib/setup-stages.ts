export const STAGES = ["copy", "fetch", "unpack", "start", "pair"] as const;
export type Stage = (typeof STAGES)[number];
