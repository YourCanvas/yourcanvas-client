const FRESH = 15 * 60_000;
const DAY = 86_400_000;
const FREQ: Record<string, number> = { MINUTELY: 60_000, HOURLY: 3_600_000, DAILY: DAY, WEEKLY: 7 * DAY, MONTHLY: 30 * DAY, YEARLY: 365 * DAY };

export function everyOf(when: "by hand" | { rrule: string }): number | null {
  if (when === "by hand") return null;
  const parts = new Map(when.rrule.split(";").map((p) => p.split("=") as [string, string]).map(([k, v]) => [k.toUpperCase(), v]));
  const freq = FREQ[parts.get("FREQ")?.toUpperCase() ?? ""];
  return freq === undefined ? null : freq * Math.max(1, Number(parts.get("INTERVAL") ?? 1) || 1);
}

const stale = (age: number, every: number | null | undefined) => every !== undefined && age > (every === null ? DAY : 2 * every);

export const saysAge = (at: number | null, running: boolean, now: number, every?: number | null): boolean =>
  running || (at !== null && (now - at <= FRESH || stale(now - at, every)));
