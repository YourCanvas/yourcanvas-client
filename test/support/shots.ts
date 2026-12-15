import { mkdirSync } from "node:fs";
import path from "node:path";
import type { Page } from "playwright-core";

export async function shot(page: Page, name: string): Promise<void> {
  const dir = process.env.YC_SHOTS;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.waitForTimeout(250);
  await page.screenshot({ path: path.join(dir, `${name}.png`) });
}
