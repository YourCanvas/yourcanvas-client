import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { shot } from "../support/shots.ts";
import { pairFromLink } from "../support/intro.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function device(t: TestContext, d: StandInFrontDoor, o: BrowserContextOptions & { lang?: "en" | "nl"; surface?: "glass" | "paper" } = {}) {
  const { lang = "en", surface = "glass", ...options } = o;
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", reducedMotion: "reduce", ...options });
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
  await page.reload();
  return { page, problems };
}

async function standIn(t: TestContext) {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  d.canvases.canvas({ name: "Morning" });
  d.engine.accounts[0]!.session = { state: "signed-in", since: new Date(Date.now() - 86_400_000).toISOString() };
  return d;
}

const LINE = "Without asking, what your assistant read can reach others through it.";

async function openSend(page: Page, title = "Send an email") {
  await page.evaluate(() => void (location.hash = "#/sources/acc-1"));
  await page.locator(".acct-page .src-read", { hasText: title }).getByRole("link").click();
  await page.getByRole("heading", { name: title, level: 1 }).waitFor();
  return page.locator(".src-op-page");
}

test("an action on Without asking is a grant this device signs; a sending one says its line; off, it has no mode", { timeout: 90_000 }, async (t) => {
  const d = await standIn(t);
  const { page, problems } = await device(t, d);
  await page.evaluate(() => void (location.hash = "#/sources/acc-1"));
  const row = page.locator(".acct-page .src-read", { hasText: "Send an email" });
  await row.getByText("Ask first", { exact: true }).waitFor();
  const send = await openSend(page);
  const mode = send.getByRole("radiogroup", { name: "Before it runs" });
  await mode.waitFor();
  await send.locator(".yc-pg-end").getByText("Not run yet").waitFor();
  assert.equal(await mode.getByRole("radio", { name: "Ask first" }).isChecked(), true);
  assert.equal(await send.getByText(LINE).count(), 0, "no line while it asks first");

  await mode.getByRole("radio", { name: "Without asking" }).click();
  await until(() => d.engine.switches.some((s) => s.mode === "free"));
  await until(() => mode.getByRole("radio", { name: "Without asking" }).isChecked());
  await send.getByText(LINE).waitFor();
  assert.deepEqual((d.engine.operations[1]!.free as string[]), ["acc-1"], "the stand-in took the grant: its fields this action's, signed by this device");
  await shot(page, "v17-action-free-en-1440");

  await mode.getByRole("radio", { name: "Ask first" }).click();
  await until(async () => (await send.getByText(LINE).count()) === 0);
  assert.deepEqual(d.engine.operations[1]!.free, []);

  await send.getByRole("switch", { name: "Use it" }).click();
  await until(async () => (await mode.count()) === 0);
  await send.getByRole("link", { name: "Webmail" }).click();
  await row.getByText("Off", { exact: true }).waitFor();
  assert.equal(await row.getAttribute("data-dim"), "true");
  assert.deepEqual(problems, []);
});

test("Test of an action really happens: its input, a plain line, the approval card, then what came of it; closed before approving, it is declined", { timeout: 90_000 }, async (t) => {
  const d = await standIn(t);
  const { page, problems } = await device(t, d);
  const send = await openSend(page);
  await send.getByRole("button", { name: "Test", exact: true }).click();
  const test1 = page.getByRole("dialog", { name: "Test “Send an email”" });
  await test1.getByText("This really happens, once, on anna@webmail.test. You approve exactly what it sends first.").waitFor();
  await test1.getByLabel("to").fill("bert@webmail.test");
  await test1.getByLabel("subject").fill("Test");
  await shot(page, "v17-action-test-en-1440");
  await test1.getByRole("button", { name: "Next" }).click();
  const card = page.getByRole("dialog", { name: "Approve this?" });
  await card.getByText("bert@webmail.test").waitFor();
  const asked = d.engine.actions.at(-1)!;
  assert.equal(asked.status, "pending");
  await shot(page, "v17-action-test-approve-en-1440");
  await card.getByRole("button", { name: "Approve" }).click();
  await page.getByText("Doing it now…").waitFor();
  Object.assign(asked, { status: "done" });
  d.engine.emit("run finished", { kind: "action", action: asked.id, account: asked.account, operation: asked.operation, outcome: "done" });
  await page.getByText("It's done.").waitFor();
  await page.getByRole("button", { name: "Close" }).last().click();

  await send.getByRole("button", { name: "Test", exact: true }).click();
  await page.getByRole("dialog", { name: "Test “Send an email”" }).getByRole("button", { name: "Next" }).click();
  await page.getByRole("dialog", { name: "Approve this?" }).getByRole("button", { name: "Decline" }).waitFor();
  const second = d.engine.actions.at(-1)!;
  await page.keyboard.press("Escape");
  await until(() => second.status === "denied");

  d.engine.asking.answerAfterMs = 800;
  const count = d.engine.actions.length;
  await send.getByRole("button", { name: "Test", exact: true }).click();
  await page.getByRole("dialog", { name: "Test “Send an email”" }).getByRole("button", { name: "Next" }).click();
  await until(() => d.engine.actions.length === count + 1);
  await page.keyboard.press("Escape");
  const third = d.engine.actions.at(-1)!;
  await until(() => third.status === "denied");
  assert.equal(await page.getByRole("dialog", { name: "Approve this?" }).count(), 0, "no card after it closed");
  assert.deepEqual(problems, []);
});

test("in Dutch on a phone, in paper: the action's row and its own page fit, with its mode", { timeout: 90_000 }, async (t) => {
  const d = await standIn(t);
  const { page, problems } = await device(t, d, { lang: "nl", surface: "paper", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.evaluate(() => void (location.hash = "#/sources/acc-1"));
  const row = page.locator(".acct-page .src-read", { hasText: "Send an email" });
  await row.getByText("Eerst vragen", { exact: true }).waitFor();
  const rowBox = (await row.boundingBox())!;
  assert.ok(rowBox.x + rowBox.width <= 390, `the row fits on the phone's width: ${JSON.stringify(rowBox)}`);
  await row.getByRole("link").click();
  const send = page.locator(".src-op-page");
  const mode = send.getByRole("radiogroup", { name: "Voor hij draait" });
  await mode.waitFor();
  await send.locator(".yc-pg-end").getByText("Nog niet gedaan").waitFor();
  await mode.getByRole("radio", { name: "Zonder vragen" }).click();
  await send.getByText("Zonder vragen kan wat je assistent las via deze actie bij anderen komen.").waitFor();
  await shot(page, "v17-action-free-nl-390-paper");
  for (const control of [mode, send.getByRole("switch")]) {
    const box = (await control.boundingBox())!;
    assert.ok(box.x + box.width <= 390, `it fits on the phone's width: ${JSON.stringify(box)}`);
  }
  assert.deepEqual(problems, []);
});
