import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import type { StandInFrontDoor } from "../stand-ins/front-door.ts";

export async function nowhere(page: Page, door: StandInFrontDoor, console: string[], key: string): Promise<void> {
  const kept = await page.evaluate(() => [location.href, document.cookie, JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }),
    document.documentElement.outerHTML, [...document.querySelectorAll("input")].map((i) => i.value).join("\n")].join("\n"));
  assert.ok(!kept.includes(key), "not in the page, its fields, its address or its storage");
  assert.ok(!console.some((l) => l.includes(key)), "not in the console");
  assert.ok(!door.requests.some((r) => r.includes(key)), "not in a request's address");
  assert.ok(!JSON.stringify([door.assistants.set, door.signIns]).includes(key), "not kept by the engine's stand-in beside its provider");
}
