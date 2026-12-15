import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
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

const at = (ms: number) => new Date(Date.now() - ms).toISOString();

async function setUp(t: TestContext, { lang = "en" as "en" | "nl", width = 1440 } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const e = door.engine;
  e.accounts[0]!.session = { state: "signed-in", since: at(86_400_000), evidence: { kind: "read", at: at(600_000) } };
  e.operations[0]!.test = { "acc-1": { at: at(3 * 86_400_000), outcome: "verified" } };
  const read = (id: string, title: string, more: Record<string, unknown> = {}) =>
    ({ source: "webmail", id, title, description: `${title}.`, effect: "read", digest: id[0]!.repeat(64), input: {}, output: {}, on: ["acc-1"], test: {}, ...more });
  e.operations.push(
    read("starred", "Starred mails"),
    read("message", "Open a mail", { test: { "acc-1": { at: at(5 * 86_400_000), outcome: "verified" } } }),
    read("folders", "Read a folder", { on: [] }),
  );
  e.packages[0]!.operations.push("starred", "message", "folders");
  e.failing.set("starred", { reason: "incomplete", detail: "The list did not load whole." });
  e.testAll.outcomes.set("message", { state: "skipped", needs: "starred" });
  e.testAll.outcomes.set("folders", { state: "needs-a-value" });
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height: width < 600 ? 844 : 900 }, locale: "en-US", reducedMotion: "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (err) => problems.push(err.message));
  await pairFromLink(page, door.pairingLink());
  if (lang !== "en") await page.evaluate((l) => (localStorage.setItem("yourcanvas-language", l), window.dispatchEvent(new Event("yourcanvas-language"))), lang);
  await page.evaluate(() => void (location.hash = "#/sources/acc-1"));
  await page.getByRole("heading", { name: "Webmail", level: 1 }).waitFor();
  return { door, page, problems };
}

const rowOf = (page: Page, title: string) => page.locator(".src-read").filter({ has: page.getByText(title, { exact: true }) });

test("Test all: Stop while it runs, each row's state as it comes, one failed read, quiet lines for the reads it did not test, kept after the sheet closes", { timeout: 120_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const e = door.engine;
  const button = page.getByRole("button", { name: "Test all", exact: true });
  await button.waitFor();
  assert.equal(await button.isEnabled(), true);
  const heading = await page.getByRole("heading", { name: "What it can read" }).boundingBox();
  const box = await button.boundingBox();
  assert.ok(heading && box && Math.abs(heading.y + heading.height / 2 - (box.y + box.height / 2)) < 12 && box.x > heading.x + heading.width, "to the right of the heading");
  await shot(page, "1440-en-1-before");

  e.testAll.stepMs = 700;
  await button.click();
  await page.getByRole("button", { name: "Stop", exact: true }).waitFor();
  await rowOf(page, "Read the inbox").getByText("Testing…").waitFor();
  await rowOf(page, "Starred mails").getByText("Waiting").waitFor();
  await shot(page, "1440-en-2-during");

  await page.getByRole("button", { name: "Test all", exact: true }).waitFor({ timeout: 15_000 });
  await rowOf(page, "Read the inbox").getByText("Verified").waitFor();
  await rowOf(page, "Starred mails").getByText("Failed").waitFor();
  await rowOf(page, "Open a mail").getByText("Skipped because “Starred mails” did not work.").waitFor();
  await rowOf(page, "Read a folder").getByText("It needs a value, so it wasn't tested. Use Test.").waitFor();
  assert.equal(await rowOf(page, "Open a mail").locator(".s-chip").count(), 0, "the line takes the chip's place");
  assert.equal(await rowOf(page, "Read a folder").locator(".s-chip").count(), 0);
  await shot(page, "1440-en-3-after");

  await page.evaluate(() => void (location.hash = "#/"));
  await page.getByRole("heading", { name: "Webmail", level: 1 }).waitFor({ state: "detached" });
  await page.evaluate(() => void (location.hash = "#/sources/acc-1"));
  await rowOf(page, "Open a mail").getByText("Skipped because “Starred mails” did not work.").waitFor();

  e.testAll.outcomes.delete("message");
  e.failing.delete("starred");
  await page.getByRole("button", { name: "Test all", exact: true }).click();
  await until(async () => (await rowOf(page, "Open a mail").getByText("Skipped", { exact: false }).count()) === 0, 15_000);
  await page.getByRole("button", { name: "Test all", exact: true }).waitFor({ timeout: 15_000 });
  await rowOf(page, "Open a mail").getByText("Verified").waitFor();

  e.testAll.stepMs = 1500;
  e.testAll.stopDelayMs = 600;
  e.operations.find((o) => o.id === "starred")!.test = {};
  e.emit("account changed", { account: "acc-1" });
  await rowOf(page, "Starred mails").getByText("Not tested yet").waitFor();
  await page.getByRole("button", { name: "Test all", exact: true }).click();
  await rowOf(page, "Starred mails").getByText("Waiting").waitFor();
  await page.getByRole("button", { name: "Stop", exact: true }).click();
  const stoppingButton = page.getByRole("button", { name: "Stopping…", exact: true });
  await stoppingButton.waitFor();
  assert.equal(await stoppingButton.isEnabled(), false, "Stopping… is disabled while the in-flight read stops");
  await rowOf(page, "Starred mails").getByText("Not tested yet").waitFor();
  await page.getByRole("button", { name: "Test all", exact: true }).waitFor({ timeout: 15_000 });
  e.testAll.stopDelayMs = 0;
  assert.equal(e.testAll.jobs.get("acc-1")!.view.state, "stopped");
  assert.equal(e.testAll.jobs.get("acc-1")!.view.stopping, undefined);

  e.emit("sign-in state", { id: "sign-2", source: "webmail", account: "acc-1", state: "open", startedAt: new Date().toISOString() });
  await until(async () => !(await page.getByRole("button", { name: "Test all", exact: true }).isEnabled()));
  e.emit("sign-in state", { id: "sign-2", source: "webmail", account: "acc-1", state: "cancelled", startedAt: new Date().toISOString(), endedAt: new Date().toISOString() });
  await until(async () => page.getByRole("button", { name: "Test all", exact: true }).isEnabled());
  e.setSession("acc-1", "signed-out", "read");
  await until(async () => !(await page.getByRole("button", { name: "Test all", exact: true }).isEnabled()));
  assert.deepEqual(problems, []);
  assert.deepEqual(e.drift.found, [], "every answer and event as the contract says");
});

for (const [lang, width] of [["nl", 1440], ["en", 390], ["nl", 390]] as const) {
  test(`Test all in ${lang} at ${width}: before, during and after, with one failed read`, { timeout: 90_000 }, async (t) => {
    const { door, page, problems } = await setUp(t, { lang, width });
    const name = lang === "nl" ? { all: "Alles testen", stop: "Stoppen", skipped: "Overgeslagen omdat “Starred mails” niet werkte." } : { all: "Test all", stop: "Stop", skipped: "Skipped because “Starred mails” did not work." };
    const button = page.getByRole("button", { name: name.all, exact: true });
    await button.waitFor();
    await button.scrollIntoViewIfNeeded();
    await shot(page, `${width}-${lang}-1-before`);
    door.engine.testAll.stepMs = 1200;
    await button.click();
    await page.getByRole("button", { name: name.stop, exact: true }).waitFor();
    await page.waitForTimeout(1500);
    await shot(page, `${width}-${lang}-2-during`);
    await page.getByRole("button", { name: name.all, exact: true }).waitFor({ timeout: 15_000 });
    await rowOf(page, "Open a mail").getByText(name.skipped).waitFor();
    await shot(page, `${width}-${lang}-3-after`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.equal(overflow, 0);
    assert.deepEqual(problems, []);
  });
}
