import type { Client } from "./client.ts";

export const deviceZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

export const setPersonZone = async (client: Client, zone: string): Promise<string> =>
  (await client.assistant<{ zone: string }>("zone.set", { zone })).zone;

export const offerZone = async (client: Client): Promise<string> =>
  (await client.assistant<{ zone: string }>("zone.set", { zone: deviceZone(), ifUnset: true })).zone;
