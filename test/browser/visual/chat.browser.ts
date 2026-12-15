import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium, type Browser } from "playwright-core";
import { builtClient } from "../../support/build.ts";
import { measure } from "../../support/contrast.ts";
import { testDir } from "../../support/dir.ts";
import { settled } from "../../support/intro.ts";
import { standInFrontDoor } from "../../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

test("every word and control of the chat holds AA in the four looks, in the panel and larger: a question, an approval, the outcomes, a widget, a source it proposes", { timeout: 120_000 }, async (t) => {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const failures: string[] = [];
  for (const look of ["dark", "paper", "glass", "tinted"]) {
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
    t.after(() => context.close());
    const page = await context.newPage();
    await page.addInitScript((l) => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: l, tint: "wall" })), look);
    for (const [at, wide] of [["#/chat/10", false], ["#/chat/7", false], ["#/chat/9", false], ["#/chat/11", false], ["#/chat/4", false], ["#/chat/7", true], ["#/chat", false], ["#/chat/all", false]] as const) {
      await page.goto(`${door.address}/client/demo.html${at}`);
      await page.locator(at.startsWith("#/chat/") && at !== "#/chat/all" ? ".turn" : ".talks .talk-row").first().waitFor();
      if (wide) await page.getByRole("button", { name: "Larger, beside your canvas" }).click();
      await settled(page);
      for (const part of [".qa", ".asked-card", ".outcome", ".widget-card", ".sp", ".work-line", ".talks", ".invite", ".talk-head"]) {
        const n = await page.locator(`#dock-panel ${part}`).count();
        for (let i = 0; i < n; i++) {
          await page.locator(`#dock-panel ${part}`).nth(i).scrollIntoViewIfNeeded();
          failures.push(...(await measure(page, `#dock-panel ${part}`)).failures.map((f) => `${look} ${at}${wide ? " larger" : ""} ${part}: ${f}`));
        }
      }
      failures.push(...(await measure(page, "#dock-panel .dp-head")).failures.map((f) => `${look} ${at} head: ${f}`));
      if (wide) await page.getByRole("button", { name: "Back to the small panel" }).click();
    }
  }
  assert.deepEqual([...new Set(failures)], []);
});
