import type { Client } from "./client.ts";

export const NAME_MOST = 40;

export function cleanName(typed: string): string | null {
  const one = typed.replace(/\s+/g, " ").trim();
  return [...one].slice(0, NAME_MOST).join("").trim() || null;
}

export const nameOf = async (client: Client): Promise<string | null> => (await client.assistant<{ name: string | null }>("name.get")).name;

export const setName = async (client: Client, name: string | null): Promise<string | null> =>
  (await client.assistant<{ name: string | null }>("name.set", { name })).name;

export async function nameIfNone(client: Client, name: string): Promise<string | null> {
  const now = await nameOf(client);
  return now === null ? setName(client, name) : now;
}

export const CITY_MOST = 100;

export const cityOf = async (client: Client): Promise<string | null> => (await client.assistant<{ city: string | null }>("city.get")).city;

export function cleanCity(typed: string): string | null {
  return [...typed.replace(/\s+/g, " ").trim()].slice(0, CITY_MOST).join("").trim() || null;
}

export const setCity = async (client: Client, city: string | null): Promise<string | null> =>
  (await client.assistant<{ city: string | null }>("city.set", { city: city === null ? null : cleanCity(city) })).city;
