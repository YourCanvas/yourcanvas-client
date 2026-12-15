import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { webkit, type Browser, type BrowserType } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { testDir } from "../support/dir.ts";
import { pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const browsers = new Map<BrowserType, Browser>();
test.after(() => Promise.all([...browsers.values()].map((b) => b.close())));

async function phone(t: TestContext, type: BrowserType, o: { removed?: string } = {}) {
  if (!browsers.has(type)) browsers.set(type, await type.launch({ headless: true }));
  const context = await browsers.get(type)!.newContext({ ignoreHTTPSErrors: true, locale: "en-US", reducedMotion: "reduce", ...(type === webkit ? PHONE : {}) });
  t.after(() => context.close());
  if (o.removed) await context.addInitScript(o.removed);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  return { page, problems, d };
}

test("in WebKit at a phone's width a browser pairs, reaches the canvas and opens Settings", { timeout: 90_000 }, async (t) => {
  const { page, problems, d } = await phone(t, webkit);
  await pairFromLink(page, d.pairingLink());
  await page.evaluate(() => void (location.hash = "#/settings/general"));
  await page.getByRole("dialog", { name: "Settings" }).getByRole("heading", { name: "General", level: 1 }).waitFor();
  assert.deepEqual(problems, []);
});

test("a phone's browser below the floor is told so on the pairing step, also after a certificate warning, and does not pair", { timeout: 60_000 }, async (t) => {
  const { page, problems, d } = await phone(t, webkit, { removed: "delete Element.prototype.checkVisibility" });
  await page.goto(d.pairingLink());
  await page.getByRole("alert").filter({ hasText: "This browser is too old for Your Canvas." }).waitFor();
  await shot(page, "too-old");
  assert.equal(await page.getByRole("button", { name: "Connect" }).isDisabled(), true);
  assert.equal(await page.locator(".intro[data-paired]").count(), 0);
  assert.deepEqual(problems, []);
});
