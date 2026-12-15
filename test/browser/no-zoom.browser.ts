// iOS zooms in on a field whose text is below 16 px when it takes the focus, and stays zoomed.
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { withIdeas } from "../support/ideas.ts";
import { onCanvas, pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const phone = (width: number): BrowserContextOptions => ({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

async function setUp(t: TestContext, o: BrowserContextOptions) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  door.flags.assistantRunning = true;
  withIdeas(door);
  Object.assign(door.signIns.find((s) => s.harness === "claude code")!, { state: "present", kind: "subscription" });
  door.assistants.setDefault("claude code");
  const context = await browser.newContext({ ignoreHTTPSErrors: true, locale: "en-US", reducedMotion: "reduce", ...o });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  return { door, page, problems };
}

const go = (page: Page, hash: string) => page.evaluate((h) => void (location.hash = h), hash);

async function noZoom(page: Page, where: string): Promise<number> {
  const found = await page.evaluate(() => {
    const list = [...document.querySelectorAll<HTMLElement>("input, textarea, select")].filter((el) =>
      !(el instanceof HTMLInputElement && ["checkbox", "radio", "color", "range", "file", "hidden", "button", "submit", "reset", "image"].includes(el.type))
      && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden");
    const wide = () => document.documentElement.scrollWidth > innerWidth;
    const out = { count: list.length, small: [] as string[], sideways: [] as string[] };
    if (wide()) out.sideways.push("before any focus");
    for (const el of list) {
      const name = el.getAttribute("aria-label") ?? el.closest("label")?.textContent?.trim() ?? el.className;
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (size < 16) out.small.push(`${name}: ${size}px`);
      el.focus();
      if (wide()) out.sideways.push(`with the focus in ${name}`);
      el.blur();
    }
    return out;
  });
  assert.deepEqual(found.small, [], `${where}: every field's text at least 16 px`);
  assert.deepEqual(found.sideways, [], `${where}: nothing sideways`);
  return found.count;
}

for (const width of [390, 360]) {
  test(`at ${width} wide the introduction's fields are 16 px or more and nothing goes sideways: the name, the pairing link`, { timeout: 60_000 }, async (t) => {
    const { door, page, problems } = await setUp(t, phone(width));
    await page.goto(`${door.address}/`);
    await page.getByRole("link", { name: "Create canvas" }).click();
    await page.getByRole("textbox", { name: "Your name" }).waitFor();
    assert.ok(await noZoom(page, "name") >= 1);
    await shot(page, `zf-name-${width}`);
    await go(page, "#/welcome/pair");
    await page.getByRole("textbox", { name: "Pairing link" }).waitFor();
    assert.ok(await noZoom(page, "pairing link") >= 1);
    assert.deepEqual(problems, []);
  });

  test(`at ${width} wide every field's text is 16 px or more and nothing goes sideways: the chat, Build, Settings, Sources`, { timeout: 120_000 }, async (t) => {
    const { door, page, problems } = await setUp(t, phone(width));
    await pairFromLink(page, door.pairingLink());
    await page.getByRole("button", { name: /^Ask your assistant/ }).click();
    const message = page.getByRole("textbox", { name: "Your message" });
    await message.waitFor();
    assert.ok(await noZoom(page, "chat start") >= 1);
    await shot(page, `zf-chat-${width}`);
    await message.fill("What does Bert want?");
    await page.keyboard.press("Enter");
    await until(() => /^#\/chat\/\d+$/.test(new URL(page.url()).hash));
    await message.waitFor();
    assert.ok(await noZoom(page, "conversation") >= 1);

    await go(page, "#/assistant/claude-code");
    await page.getByRole("button", { name: "Set", exact: true }).click();
    await page.getByRole("dialog", { name: "Custom model for Claude Code" }).getByRole("textbox", { name: "Model" }).waitFor();
    assert.ok(await noZoom(page, "Settings, Assistant") >= 1);
    await page.keyboard.press("Escape");
    await shot(page, `zf-settings-${width}`);

    await go(page, "#/sources/all");
    await page.locator(".sheet-sources .find input").waitFor();
    assert.ok(await noZoom(page, "Sources") >= 1);
    assert.deepEqual(problems, []);
  });

  test(`at ${width} wide the locked surface's password field is 16 px or more and nothing goes sideways`, { timeout: 60_000 }, async (t) => {
    const { door, page, problems } = await setUp(t, phone(width));
    await pairFromLink(page, door.pairingLink());
    door.encryption.turnOn("four calm words here");
    door.restart();
    await page.reload();
    await page.getByRole("dialog", { name: "Your home is locked" }).waitFor({ timeout: 10_000 });
    assert.ok(await noZoom(page, "locked") >= 1);
    await shot(page, `zf-locked-${width}`);
    assert.deepEqual(problems, []);
  });
}

test("with a mouse a field keeps its own size: the chat's field stays at 15 px", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { viewport: { width: 1440, height: 900 } });
  await pairFromLink(page, door.pairingLink());
  await onCanvas(page);
  await page.getByRole("button", { name: /^Ask your assistant/ }).click();
  const message = page.getByRole("textbox", { name: "Your message" });
  await message.waitFor();
  assert.equal(await message.evaluate((el) => getComputedStyle(el).fontSize), "15px");
  assert.deepEqual(problems, []);
});
