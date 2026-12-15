import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { canonical } from "@yourcanvas/protocol/canonical";
import { chromium, type Browser, type BrowserContextOptions } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function setUp(t: TestContext, { lang = "en", ...o }: BrowserContextOptions & { lang?: "en" | "nl" } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const [first] = door.engine.actions.splice(0);
  const askedAt = new Date(Date.now() - 3_600_000).toISOString();
  for (const [id, subject] of [["act-u1", "Planning januari"], ["act-u2", "Sleutel terug"]] as const) {
    const input = canonical({ to: "lotte@werk.test", subject, body: "Zie bijlage." });
    door.engine.actions.push({ ...first!, id, input, status: "uncertain", askedAt, approvedBy: "a-device", reason: "not-confirmed" as never });
  }
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", ...o });
  t.after(() => context.close());
  await context.addInitScript((lang) => localStorage.setItem("yourcanvas-language", lang), lang);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, door.pairingLink());
  return { door, page, problems };
}

const action = (door: Awaited<ReturnType<typeof setUp>>["door"], id: string) => door.engine.actions.find((a) => a.id === id)!;

test("an uncertain action waits until you say it worked, or ask again with a new approval", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await page.evaluate(() => void (location.hash = "#/approvals"));
  const group = page.locator("#approvals-unsure");
  await group.getByRole("heading", { name: "Not sure it went through" }).waitFor();
  assert.equal(await group.locator(".yc-sheet-row").count(), 2);
  const subs = await group.locator(".yc-sheet-row").allInnerTexts();
  assert.match(subs[0]!, /“Planning januari”, anna@webmail\.test, (an hour|1 hour|60 min)[^.]*ago\. Check on the site, then choose\./);
  assert.match(subs[1]!, /“Sleutel terug”, anna@webmail\.test/);
  assert.equal(await page.locator(".sheet-approvals .srail a", { hasText: "Waiting for you" }).locator("small").innerText(), "2", "the rail counts them");
  assert.doesNotMatch(await page.locator(".sheet-approvals").innerText(), /Nothing waits for you/);
  await shot(page, "v2-unsure");

  const row = (subject: string) => group.locator("div:has(> details)", { hasText: subject });
  await row("Sleutel terug").getByText("What you approved").click();
  await row("Sleutel terug").locator(".sent-fields").getByText("Sleutel terug", { exact: true }).waitFor();
  assert.equal(await row("Planning januari").count(), 1);
  await shot(page, "v2-unsure-approved-with");

  await row("Planning januari").getByRole("button", { name: "It worked" }).click();
  await until(() => action(door, "act-u1").status === "done");
  await until(async () => (await group.locator(".yc-sheet-row").count()) === 1);
  assert.ok(action(door, "act-u1").settledBy, "settled by this device");

  await group.getByRole("button", { name: "Ask again" }).click();
  const card = page.getByRole("dialog", { name: "Approve this?" });
  await card.waitFor();
  const again = action(door, "act-u2-again");
  assert.deepEqual([again.status, again.input], ["pending", action(door, "act-u2").input]);
  await card.getByText("Sleutel terug").waitFor();
  assert.equal(action(door, "act-u2").askedAgain, "act-u2-again");
  await shot(page, "v2-ask-again");
  await page.keyboard.press("Escape");
  await card.waitFor({ state: "detached" });
  await page.locator(".yc-sheet-row", { hasText: "Look at it" }).waitFor();
  assert.equal(await group.count(), 0, "nothing uncertain waits any more");

  await page.evaluate(() => void (location.hash = "#/approvals/earlier"));
  const earlier = page.locator(".sheet-approvals .smain");
  await earlier.getByText("You said it went through").waitFor();
  await earlier.getByText("Not sure it was sent. You asked for it again", { exact: false }).waitFor();
  assert.deepEqual(problems, []);
});

test("in Dutch on a phone at 390: the words, both buttons in reach, nothing past the screen's edge", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await setUp(t, { lang: "nl", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.evaluate(() => void (location.hash = "#/approvals"));
  const group = page.locator("#approvals-unsure");
  await group.getByRole("heading", { name: "Niet zeker of het gelukt is" }).waitFor();
  assert.match(await group.locator(".yc-sheet-row").first().innerText(), /^“Planning januari”, anna@webmail\.test, .*Kijk op de site en kies dan\./m);
  for (const name of ["Het is gelukt", "Vraag opnieuw"]) {
    const box = (await group.getByRole("button", { name }).first().boundingBox())!;
    assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.height >= 31, `${name}: ${JSON.stringify(box)}`);
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await shot(page, "v2-unsure-phone-nl");
  assert.deepEqual(problems, []);
});
