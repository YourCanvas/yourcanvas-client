import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import { STAND_IN_ICONS } from "../../src/page/demo/reads.ts";
import { builtClient } from "../support/build.ts";
import { measure } from "../support/contrast.ts";
import { testDir, until } from "../support/dir.ts";
import { pairFromLink } from "../support/intro.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const at = (ms: number) => new Date(Date.now() - ms).toISOString();
const iconOf = (id: string, icon = id) => `/supervisor/gallery/icon/${id}?v=${STAND_IN_ICONS[icon]!.sha256}`;

async function setUp(t: TestContext, { lang = "en" as "en" | "nl", width = 1440 } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const e = door.engine;
  (door.gallery.answer.index as { sources: { id: string; icon: string }[] }).sources.push({ id: "webmail", icon: STAND_IN_ICONS.gmail!.sha256 });
  e.accounts[0]!.session = { state: "signed-in", since: at(86_400_000), evidence: { kind: "read", at: at(600_000) } };
  e.operations[0]!.test = { "acc-1": { at: at(600_000), outcome: "verified" } };
  e.operations.push(
    { source: "webmail", id: "folders", title: "Read a folder", description: "The mails of one folder you name, newest first.", effect: "read", digest: "f".repeat(64), input: {}, output: {}, on: [], test: {} },
    { source: "webmail", id: "saved", title: "Saved mails", description: "The mails you starred.", effect: "read", digest: "s".repeat(64), input: {}, output: {}, on: [], test: {} },
  );
  e.packages[0]!.operations.push("folders", "saved");
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height: 900 }, locale: "en-US", reducedMotion: "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (err) => problems.push(err.message));
  await pairFromLink(page, door.pairingLink());
  if (lang !== "en") await page.evaluate((l) => (localStorage.setItem("yourcanvas-language", l), window.dispatchEvent(new Event("yourcanvas-language"))), lang);
  return { door, page, problems };
}

const rowOf = (page: Page, title: string) => page.locator(".acct-page .src-read").filter({ has: page.getByText(title, { exact: true }) });
const useIt = (page: Page) => page.getByRole("switch", { name: "Use it", exact: true });
const state = (page: Page) => page.locator(".src-op-page .yc-pg-end");
const opPage = (page: Page) => page.locator(".src-op-page");

async function openAccount(page: Page, name = "Webmail") {
  await page.evaluate(() => void (location.hash = "#/sources/acc-1"));
  await page.getByRole("heading", { name, level: 1 }).waitFor();
}

async function openOp(page: Page, title: string, name = "Webmail") {
  await openAccount(page, name);
  await rowOf(page, title).getByRole("link").click();
  await page.getByRole("heading", { name: title, level: 1 }).waitFor();
}

test("a read's own page: its switch is the engine's, saved at once, its answer shown, a refusal said with the switch left, another device's switch followed; Test moves none", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const e = door.engine;
  await openAccount(page);
  await rowOf(page, "Read the inbox").getByText("Verified").waitFor();
  await rowOf(page, "Read a folder").getByText("Not tested yet").waitFor();
  await rowOf(page, "Read a folder").getByText("Off", { exact: true }).waitFor();
  assert.equal(await page.getByText("The mails of one folder you name, newest first.").count(), 0, "the description waits on the read's own page");
  assert.equal(await rowOf(page, "Read a folder").getByRole("link").getAttribute("href"), "#/sources/acc-1/read/folders");
  assert.equal(await page.locator(".acct-page").getByRole("switch").count(), 0, "no switch on the account's page");

  await openOp(page, "Read the inbox");
  assert.equal(await useIt(page).getAttribute("aria-checked"), "true");
  await state(page).getByText("Verified").waitFor();
  await opPage(page).getByText("Tested 10 min ago.").waitFor();

  await openOp(page, "Read a folder");
  await opPage(page).locator(".yc-pg-lead").getByText("The mails of one folder you name, newest first.").waitFor();
  assert.equal(await useIt(page).getAttribute("aria-checked"), "false");
  await useIt(page).click();
  await until(() => e.switches.length === 1);
  assert.deepEqual(e.switches[0], { account: "acc-1", operation: "folders", on: true });
  await until(async () => (await useIt(page).getAttribute("aria-checked")) === "true");
  assert.deepEqual(e.operations.find((o) => o.id === "folders")!.on, ["acc-1"]);

  await openOp(page, "Saved mails");
  const refusal = "The connection engine is not running.";
  await page.route("**/accounts/acc-1/operations/saved", (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: refusal }) }));
  await useIt(page).click();
  await opPage(page).getByRole("alert").getByText(refusal).waitFor();
  assert.equal(await useIt(page).getAttribute("aria-checked"), "false");
  assert.deepEqual(e.operations.find((o) => o.id === "saved")!.on, []);
  await page.unroute("**/accounts/acc-1/operations/saved");

  await opPage(page).getByRole("button", { name: "Test", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Test “Saved mails”" });
  assert.equal(await dialog.getByText("switched on", { exact: false }).count(), 0, "it says nothing of switching on");
  await dialog.getByRole("button", { name: "Test", exact: true }).click();
  await dialog.getByRole("status").getByText("It works. This is what it just read from anna@webmail.test.").waitFor();
  await dialog.getByRole("button", { name: "Close", exact: true }).last().click();
  await state(page).getByText("Verified").waitFor();
  assert.equal(await opPage(page).getByText(refusal).count(), 0, "the refusal goes once the read was tested");
  assert.equal(await useIt(page).getAttribute("aria-checked"), "false");
  assert.equal(e.switches.length, 1, "none by the test");
  await useIt(page).click();
  await until(async () => (await useIt(page).getAttribute("aria-checked")) === "true");

  await openOp(page, "Read the inbox");
  e.operations[0]!.on = [];
  e.emit("read switched", { account: "acc-1", operation: "inbox", on: false });
  await until(async () => (await useIt(page).getAttribute("aria-checked")) === "false");

  e.switching.answerAfterMs = 800;
  await useIt(page).click();
  await until(() => e.switches.length === 3);
  await until(async () => (await useIt(page).getAttribute("aria-checked")) === "true");
  await page.waitForTimeout(1200);
  e.switching.answerAfterMs = 0;
  e.operations[0]!.on = [];
  e.emit("read switched", { account: "acc-1", operation: "inbox", on: false });
  await until(async () => (await useIt(page).getAttribute("aria-checked")) === "false");

  await openOp(page, "Read a folder");
  e.failing.set("folders", { reason: "incomplete" });
  await opPage(page).getByRole("button", { name: "Test", exact: true }).click();
  const again = page.getByRole("dialog", { name: "Test “Read a folder”" });
  await again.getByRole("button", { name: "Test", exact: true }).click();
  await again.getByRole("alert").getByText("It did not work. The page didn't finish showing in time.").waitFor();
  await again.getByRole("button", { name: "Close", exact: true }).last().click();
  await state(page).getByText("Failed").waitFor();
  await opPage(page).locator(".s-sub.wrong").getByText("The page didn't finish showing in time.").waitFor();
  assert.equal(await useIt(page).getAttribute("aria-checked"), "true");
  await opPage(page).getByRole("link", { name: "Webmail" }).click();
  await rowOf(page, "Read a folder").getByText("Failed").waitFor();
  await rowOf(page, "Read a folder").locator(".s-sub.wrong").getByText("The page didn't finish showing in time.").waitFor();
  const card = page.locator(".s-stat");
  await card.getByText("A test did not work just now.").waitFor();
  await card.getByRole("button", { name: "Test it again" }).click();
  await page.getByRole("dialog", { name: "Test “Read a folder”" }).waitFor();
  assert.equal(e.switches.length, 3);
  assert.deepEqual(problems, []);
});

test("an action's row says whether it asks first, and leads to its own page with its last status, its switch, Before it runs and Test; no Details on the account's page; its head and its rows", { timeout: 60_000 }, async (t) => {
  const { page, problems } = await setUp(t);
  await openAccount(page);
  const send = rowOf(page, "Send an email");
  await send.getByText("Ask first", { exact: true }).waitFor();
  assert.equal(await page.locator(".acct-page").getByRole("button", { name: /^Details/ }).count(), 0, "a description is on its own page");

  const head = page.locator(".acct-page .dh");
  assert.equal(await head.locator(".src-ico img").getAttribute("src"), iconOf("webmail", "gmail"));
  await head.getByText("anna@webmail.test", { exact: false }).waitFor();
  await head.getByText("It reads in its own browser on", { exact: false }).waitFor();
  await head.locator(".dh-state").getByText("Signed in", { exact: true }).waitFor();
  assert.equal(await page.locator(".s-stat").count(), 0, "nothing needs doing, so no status above the reads");
  await page.getByRole("heading", { name: "Account and sign-in" }).waitFor();
  await page.getByRole("button", { name: "Sign in again" }).waitFor();
  assert.equal(await page.getByRole("link", { name: /^All of Webmail/ }).getAttribute("href"), "#/sources/source/webmail");

  await openOp(page, "Send an email");
  await state(page).getByText("Not run yet").waitFor();
  assert.equal(await useIt(page).getAttribute("aria-checked"), "true");
  assert.equal(await opPage(page).getByRole("button", { name: "Test", exact: true }).count(), 1);
  const before = opPage(page).getByRole("radiogroup", { name: "Before it runs" });
  assert.equal(await before.getByRole("radio", { name: "Ask first" }).isChecked(), true);
  assert.deepEqual(problems, []);
});

test("in Dutch, narrow: every word of the page and of an action's page is Dutch, the rows fit, with AA contrast", { timeout: 60_000 }, async (t) => {
  const { page, problems } = await setUp(t, { lang: "nl", width: 390 });
  await page.evaluate(() => void (location.hash = "#/sources/acc-1"));
  await page.getByRole("heading", { name: "Wat hij kan lezen" }).waitFor();
  await rowOf(page, "Read the inbox").getByText("Werkt").waitFor();
  await rowOf(page, "Read a folder").getByText("Nog niet getest").waitFor();
  await rowOf(page, "Send an email").getByText("Eerst vragen").waitFor();
  await page.getByRole("heading", { name: "Account en inloggen" }).waitFor();
  for (const where of [".acct-page", ".src-op-page"]) {
    if (where === ".src-op-page") {
      await rowOf(page, "Send an email").getByRole("link").click();
      await state(page).getByText("Nog niet gedaan").waitFor();
    }
    const overflow = await page.locator(where).evaluate((el) => [...el.querySelectorAll(".s-row")].filter((r) => r.scrollWidth > r.clientWidth + 1).length);
    assert.equal(overflow, 0, `${where}: no row runs over`);
    await page.waitForTimeout(300);
    const m = await measure(page, where);
    assert.deepEqual(m.failures, [], `${where}: ${m.text.ratio.toFixed(2)} ${m.text.what}; ${m.edge.ratio.toFixed(2)} ${m.edge.what}`);
  }
  assert.deepEqual(problems, []);
});

test("every source shows its site's icon, also one never added, drawn only as an image; none is the letter", { timeout: 60_000 }, async (t) => {
  const { page, problems } = await setUp(t);
  await page.evaluate(() => void (location.hash = "#/sources/all"));
  const card = (name: string) => page.locator(".src-card").filter({ has: page.getByRole("link", { name, exact: true }) });
  assert.equal(await card("Reddit").locator(".src-ico img").getAttribute("src"), iconOf("reddit"));
  assert.equal(await card("Webmail").locator(".src-ico img").getAttribute("src"), iconOf("webmail", "gmail"));
  assert.equal(await card("X").locator(".src-ico").textContent(), "X");
  assert.equal(await card("X").locator(".src-ico img").count(), 0);
  const drawn = await page.locator(".src-ico").evaluateAll((els) => els.map((el) => [el.querySelectorAll("svg, object, iframe").length, getComputedStyle(el).backgroundImage]));
  assert.ok(drawn.every(([marks, bg]) => marks === 0 && bg === "none"));
  await card("Reddit").getByRole("link", { name: "Reddit", exact: true }).click();
  assert.equal(await page.locator(".src-page .dh .src-ico img").getAttribute("src"), iconOf("reddit"));
  assert.deepEqual(problems, []);
});
