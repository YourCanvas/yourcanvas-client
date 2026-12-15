import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { shot } from "../support/shots.ts";
import { pairFromLink } from "../support/intro.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";
import { standardPacing } from "../../src/page/demo/reads.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function device(t: TestContext, d: StandInFrontDoor, o: BrowserContextOptions & { lang?: "en" | "nl"; surface?: "glass" | "paper"; clock?: boolean } = {}) {
  const { lang = "en", surface = "glass", clock = false, ...options } = o;
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", ...options });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, d.pairingLink());
  await page.evaluate(([lang, surface]) => {
    localStorage.setItem("yourcanvas-language", lang);
    localStorage.setItem("yourcanvas-look", JSON.stringify({ surface, tint: "wall" }));
    (localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-widget-menu-told", "seen"));
  }, [lang, surface]);
  if (clock) await page.clock.install();
  await page.reload();
  return { page, problems };
}

test("time between reads: a number of seconds, the source's own at first, half a second to 10 of your own on Enter or leaving the field, out of range refused, back to standard; none for an open source; English and Dutch, computer and phone", { timeout: 90_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  d.canvases.canvas({ name: "Morning" });
  const { page, problems } = await device(t, d);
  await page.evaluate(() => void (location.hash = "#/sources/acc-1"));
  const sheet = page.getByRole("dialog");
  const paceRow = sheet.getByRole("link", { name: /^Pace and limits/ });
  await paceRow.getByText("between reads", { exact: false }).waitFor();
  assert.equal(await sheet.getByRole("spinbutton").count(), 0, "the fields wait on their own page");
  await paceRow.click();
  await sheet.getByRole("heading", { name: "Pace and limits", level: 1 }).waitFor();
  assert.equal(new URL(page.url()).hash, "#/sources/acc-1/pace");
  const pace = sheet.getByRole("spinbutton", { name: "Time between reads" });
  const standard = sheet.getByRole("button", { name: "Use standard" });
  await pace.waitFor();
  assert.equal(await pace.inputValue(), "1", "the source's own");
  assert.equal(await standard.count(), 0, "no way back to what it already is");
  await pace.fill("3");
  await pace.press("Enter");
  await until(() => d.engine.pacings.length === 1);
  assert.deepEqual(d.engine.pacings[0], { account: "acc-1", minIntervalMs: 3000 });
  await standard.waitFor();
  await shot(page, "b2b-pace-en-1440");
  await pace.fill("0.75");
  await pace.blur();
  await until(() => d.engine.pacings.length === 2);
  assert.deepEqual(d.engine.pacings[1], { account: "acc-1", minIntervalMs: 750 }, "saved on leaving the field, in whole ms");
  await pace.fill("12");
  await pace.press("Enter");
  await sheet.getByText("Choose from 0.5 to 10 seconds.").waitFor();
  assert.equal(await pace.getAttribute("aria-invalid"), "true");
  assert.equal(d.engine.pacings.length, 2, "out of range: nothing saved");
  await pace.fill("0.75");
  await pace.blur();
  await sheet.getByText("How long Your Canvas waits between two reads here.", { exact: false }).waitFor();
  assert.equal(d.engine.pacings.length, 2, `the same value again: nothing saved`);
  await pace.fill("4");
  await standard.click();
  await until(() => d.engine.pacings.length === 3);
  assert.deepEqual(d.engine.pacings[2], { account: "acc-1", minIntervalMs: null }, "a value typed and then Use standard: the standard, the draft not saved first");
  await until(async () => (await pace.inputValue()) === "1" && (await standard.count()) === 0);
  d.engine.accounts[0]!.source = "nowhere";
  d.engine.packages.push({ id: "nowhere", name: "Nowhere", kind: "open", category: "news", settings: {}, operations: [] });
  await pace.fill("5");
  await pace.press("Enter");
  await sheet.getByText("This didn't change.", { exact: false }).waitFor();
  d.engine.accounts[0]!.source = "webmail";
  d.engine.packages.pop();
  assert.deepEqual(problems, []);

  const phone = await device(t, d, { lang: "nl", surface: "paper", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await phone.page.evaluate(() => void (location.hash = "#/sources/acc-1/pace"));
  const nl = phone.page.getByRole("dialog").getByRole("spinbutton", { name: "Tijd tussen het lezen" });
  await nl.waitFor();
  await nl.fill("20");
  await nl.press("Enter");
  await phone.page.getByRole("dialog").getByText("Kies van 0,5 tot 10 seconden.").waitFor();
  await nl.scrollIntoViewIfNeeded();
  const row = await nl.evaluate((el) => {
    const r = el.closest(".s-row")!.getBoundingClientRect(), s = el.closest(".src-pace")!.getBoundingClientRect();
    return { inside: s.left >= r.left - 1 && s.right <= r.right + 1, width: innerWidth, right: r.right };
  });
  assert.ok(row.inside && row.right <= row.width, "the field stays inside its row on a phone");
  await shot(phone.page, "b2b-pace-nl-390");
  assert.deepEqual(phone.problems, []);
});

test("time between reads set on another device shows within the home's 30 s read while the account is open", { timeout: 60_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  d.canvases.canvas({ name: "Morning" });
  const { page, problems } = await device(t, d, { clock: true });
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  await page.evaluate(() => void (location.hash = "#/sources/acc-1/pace"));
  const pace = page.getByRole("dialog").getByRole("spinbutton", { name: "Time between reads" });
  await pace.waitFor();
  assert.equal(await pace.inputValue(), "1");
  d.engine.accounts[0]!.pacing = standardPacing({ minIntervalMs: 4000, own: true });
  await page.clock.fastForward(31_000);
  await until(async () => (await pace.inputValue()) === "4");
  assert.deepEqual(problems, []);
});

test("the pace of actions: two number fields like the read pace, the source's own at first, whole numbers of your own on Enter or leaving the field, out of range or not whole refused, back to standard; the three fields line up; English and Dutch, computer and phone", { timeout: 90_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  d.canvases.canvas({ name: "Morning" });
  d.engine.accounts[0]!.pacing = standardPacing({ actionsPerDay: 30, minActionIntervalMs: 20_000 });
  const { page, problems } = await device(t, d);
  await page.evaluate(() => void (location.hash = "#/sources/acc-1/pace"));
  const sheet = page.getByRole("dialog");
  const perDay = sheet.getByRole("spinbutton", { name: "Actions per day" });
  const wait = sheet.getByRole("spinbutton", { name: "Time between actions" });
  const standard = sheet.getByRole("button", { name: "Use standard" });
  await perDay.waitFor();
  assert.equal(await sheet.getByRole("combobox", { name: /Actions per day|Time between actions/ }).count(), 0, "no list of presets");
  assert.deepEqual([await perDay.inputValue(), await wait.inputValue()], ["30", "20"], "the source's own, the wait in seconds");
  assert.equal(await standard.count(), 0, "no way back to what it already is");
  await sheet.getByText("The most Your Canvas may do here in a day. 0 means no limit.").waitFor();
  const edges = await sheet.locator(".src-pace .yc-input").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().right)));
  assert.equal(edges.length, 3);
  assert.equal(new Set(edges).size, 1, `the three fields end at one edge, with a unit or without: ${edges}`);
  await wait.scrollIntoViewIfNeeded();
  await shot(page, "pace-rows-en-1440");

  await perDay.fill("0");
  await perDay.press("Enter");
  await until(() => d.engine.pacings.length === 1);
  assert.deepEqual(d.engine.pacings[0], { account: "acc-1", actionsPerDay: 0 });
  await until(async () => (await perDay.inputValue()) === "0" && (await standard.count()) === 1);
  assert.equal(await wait.inputValue(), "20", "the other stays the source's");
  await wait.fill("90");
  await wait.blur();
  await until(() => d.engine.pacings.length === 2);
  assert.deepEqual(d.engine.pacings[1], { account: "acc-1", minActionIntervalMs: 90_000 }, "seconds saved as ms on leaving the field");
  await until(async () => (await standard.count()) === 2);
  await shot(page, "pace-rows-own-en-1440");

  for (const [field, typed, range] of [[perDay, "101", "Choose a whole number from 0 to 100."], [perDay, "2.5", "Choose a whole number from 0 to 100."],
    [wait, "3601", "Choose a whole number of seconds from 0 to 3600."], [wait, "1.5", "Choose a whole number of seconds from 0 to 3600."], [wait, "", "Choose a whole number of seconds from 0 to 3600."]] as const) {
    await field.fill(typed);
    await field.press("Enter");
    await sheet.getByText(range).waitFor();
    assert.equal(await field.getAttribute("aria-invalid"), "true", `${typed} refused`);
    assert.equal(d.engine.pacings.length, 2, `${typed}: nothing saved`);
    await field.fill(field === perDay ? "0" : "90");
    await field.blur();
    await until(async () => (await field.getAttribute("aria-invalid")) === null);
  }
  assert.equal(d.engine.pacings.length, 2, "the same value again: nothing saved");

  await perDay.fill("7");
  await perDay.locator("xpath=..").getByRole("button", { name: "Use standard" }).click();
  await until(() => d.engine.pacings.length === 3);
  assert.deepEqual(d.engine.pacings[2], { account: "acc-1", actionsPerDay: null }, "a value typed and then Use standard: the standard, the draft not saved first");
  await until(async () => (await perDay.inputValue()) === "0" && (await standard.count()) === 1);
  await wait.locator("xpath=..").getByRole("button", { name: "Use standard" }).click();
  await until(() => d.engine.pacings.length === 4);
  assert.deepEqual(d.engine.pacings[3], { account: "acc-1", minActionIntervalMs: null });
  await until(async () => (await standard.count()) === 0);
  assert.deepEqual(problems, []);

  const phone = await device(t, d, { lang: "nl", surface: "paper", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await phone.page.evaluate(() => void (location.hash = "#/sources/acc-1/pace"));
  const nlSheet = phone.page.getByRole("dialog");
  const nl = nlSheet.getByRole("spinbutton", { name: "Acties per dag" });
  await nl.waitFor();
  await nlSheet.getByText("Zoveel mag Your Canvas hier op een dag doen. 0 betekent geen limiet.").waitFor();
  const nlWait = nlSheet.getByRole("spinbutton", { name: "Tijd tussen acties" });
  await nlWait.fill("4000");
  await nlWait.press("Enter");
  await nlSheet.getByText("Kies een heel aantal seconden van 0 tot 3600.").waitFor();
  await nl.fill("-1");
  await nl.press("Enter");
  await nlSheet.getByText("Kies een heel getal van 0 tot 100.").waitFor();
  await nlWait.scrollIntoViewIfNeeded();
  const rows = await nlSheet.locator(".src-pace").evaluateAll((els) => els.map((el) => {
    const r = el.closest(".s-row")!.getBoundingClientRect(), s = el.getBoundingClientRect(), f = el.querySelector(".yc-input")!.getBoundingClientRect();
    return { inside: s.left >= r.left - 1 && s.right <= r.right + 1 && r.right <= innerWidth, right: Math.round(f.right), height: f.height };
  }));
  assert.ok(rows.length === 3 && rows.every((r) => r.inside), `every field inside its row on a phone: ${JSON.stringify(rows)}`);
  assert.equal(new Set(rows.map((r) => r.right)).size, 1, "lined up on a phone too");
  assert.equal(new Set(rows.map((r) => r.height)).size, 1, "as high as each other");
  await shot(phone.page, "pace-rows-nl-390");
  assert.deepEqual(phone.problems, []);
});
