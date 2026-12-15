import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { DIAGNOSIS_SCRIPT } from "../../src/desktop/app-menu.ts";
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

const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const TYPED = "The Utrecht weather widget still says rain from 15:00, but it stopped an hour ago.";

async function setUp(t: TestContext, { lang = "en" as "en" | "nl", look = "glass" as "glass" | "paper", o = {} as BrowserContextOptions } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  door.flags.assistantRunning = true;
  withIdeas(door);
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", reducedMotion: "reduce", ...o });
  t.after(() => context.close());
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, door.pairingLink());
  await page.evaluate(({ l, s }) => (localStorage.setItem("yourcanvas-language", l), localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: s, tint: "wall" }))), { l: lang, s: look });
  await page.reload();
  await onCanvas(page);
  return { door, page, problems };
}

async function fromHelp(page: Page, item: string, phone = false) {
  if (phone) {
    await page.locator("#bar-more").click();
    await page.getByRole("menuitem", { name: /^(Help)$/ }).click();
  } else {
    await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: "Help" }).click();
  }
  const menu = page.getByRole("menu", { name: "Help" });
  await menu.waitFor();
  await menu.getByRole("menuitem", { name: item }).click();
}

test("Send feedback on a computer: an empty sheet waits for words, the diagnosis is off until ticked and can be looked at first; sent, the sheet closes with thanks", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await fromHelp(page, "Send feedback");
  const sheet = page.getByRole("dialog", { name: "Send feedback" });
  await sheet.getByText("Tell us what went wrong or what could be better.", { exact: false }).waitFor();
  const box = sheet.getByRole("textbox", { name: "Your message" });
  assert.ok(await box.evaluate((el) => el === document.activeElement), "the box has the focus");
  const send = sheet.getByRole("button", { name: "Send", exact: true });
  assert.equal(await send.isDisabled(), true, "nothing to send yet");
  await sheet.getByText("Sent without a name. Sign in if you want a reply.").waitFor();
  const tick = sheet.getByRole("checkbox", { name: "Add a diagnosis" });
  assert.equal(await tick.isChecked(), false);
  await shot(page, "o5-07-feedback-empty-1440-glass");

  await sheet.getByRole("button", { name: "See what’s in it" }).click();
  const peek = page.getByRole("dialog", { name: "What’s in the diagnosis" });
  await peek.getByText("This goes along with your feedback if you tick “Add a diagnosis”.").waitFor();
  const log = peek.getByRole("region", { name: "The diagnosis" });
  await log.getByText("Your home 0.0.41").waitFor();
  assert.ok((await log.locator("mark.fb-x").count()) >= 3, "the marks stand out");
  assert.deepEqual(await peek.getByRole("button").allTextContents(), ["", "Done"], "Close and Done only");
  await peek.getByRole("button", { name: "Done" }).click();
  await until(async () => (await peek.count()) === 0);

  await box.fill(TYPED);
  await page.evaluate(DIAGNOSIS_SCRIPT);
  const fromMenu = page.getByRole("dialog", { name: "Export diagnosis" });
  await fromMenu.getByRole("button", { name: "Close" }).click();
  await until(async () => (await fromMenu.count()) === 0);
  assert.equal(await box.inputValue(), TYPED, "the native menu's diagnosis opens over the sheet and leaves its words");
  await tick.check();
  await shot(page, "o5-11-feedback-typed-1440-glass");
  await send.click();
  await page.getByRole("status").getByText("Thanks. We read every message.").waitFor();
  assert.equal(await sheet.count(), 0);
  const [sent] = door.flags.feedback;
  assert.equal(sent!.text, TYPED);
  assert.equal(sent!.app, "0.0.0");
  assert.match(sent!.platform!, /^macOS|^Linux|^Windows/);
  assert.match(sent!.diagnosis!, /^Your Canvas 0\.0\.0 · Home 0\.0\.41 · /);
  assert.match(sent!.diagnosis!, /Your Canvas 0\.0\.0 on this computer\n.*The page is open\./);
  assert.match(sent!.diagnosis!, /Your home 0\.0\.41\n.*The supervisor 0\.0\.41 starts/);
  await shot(page, "o5-19-feedback-thanks-1440-glass");
  assert.deepEqual(problems, []);
});

test("Send feedback fails: the text stays, the line says nothing was sent, and Send becomes Try again; signed in, the line says we may reply; a sign-in that ended says so before a retry goes without a name", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { look: "paper" });
  door.account.approve();
  door.flags.feedbackFails = true;
  await fromHelp(page, "Send feedback");
  const sheet = page.getByRole("dialog", { name: "Send feedback" });
  await sheet.getByText("Sent with your account. We may reply by email.").waitFor();
  await sheet.getByRole("textbox", { name: "Your message" }).fill(TYPED);
  await sheet.getByRole("button", { name: "Send", exact: true }).click();
  await sheet.getByRole("alert").getByText("Can’t reach Your Canvas right now. Nothing was sent.").waitFor();
  assert.equal(await sheet.getByRole("textbox", { name: "Your message" }).inputValue(), TYPED);
  await shot(page, "o5-17-feedback-failed-1440-paper");
  door.flags.feedbackFails = false;
  await sheet.getByRole("button", { name: "Try again" }).click();
  await page.getByRole("status").getByText("Thanks. We read every message.").waitFor();
  assert.equal(door.flags.feedback.length, 1);
  assert.equal(door.flags.feedback[0]!.diagnosis, undefined, "no diagnosis unless ticked");

  door.flags.feedbackGone = true;
  await fromHelp(page, "Send feedback");
  await sheet.getByText("Sent with your account. We may reply by email.").waitFor();
  await sheet.getByRole("textbox", { name: "Your message" }).fill(TYPED);
  await sheet.getByRole("button", { name: "Send", exact: true }).click();
  await sheet.getByText("Sent without a name. Sign in if you want a reply.").waitFor();
  assert.equal(await sheet.getByRole("button", { name: "Try again" }).isEnabled(), true, "the sign-in ended: said before anything goes without a name");
  assert.equal(door.flags.feedback.length, 1);
  await sheet.getByRole("button", { name: "Try again" }).click();
  await page.getByRole("status").getByText("Thanks. We read every message.").waitFor();
  assert.equal(door.flags.feedback.length, 2);
  assert.deepEqual(problems, []);
});

test("Export diagnosis from the desktop app's own Help menu: the summary, this app's log then the home's, names and keys taken out; Copy copies exactly that", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await setUp(t, { look: "paper" });
  await page.evaluate(() => {
    const kept = JSON.parse(localStorage.getItem("yourcanvas-page-log") ?? "[]");
    localStorage.setItem("yourcanvas-page-log", JSON.stringify([...kept, "2026-12-08T09:20:45.006Z Paired with https://192.168.1.20:8443 as “Anna’s laptop”."]));
  });
  await page.evaluate(DIAGNOSIS_SCRIPT);
  const sheet = page.getByRole("dialog", { name: "Export diagnosis" });
  await sheet.getByText("Recent logs from this app and your home. Save or copy them if you want to share them with us.").waitFor();
  await sheet.getByText(/^Your Canvas 0\.0\.0 · Home 0\.0\.41 · /).waitFor();
  const log = sheet.getByRole("region", { name: "The diagnosis" });
  await log.getByText("Your Canvas 0.0.0 on this computer").waitFor();
  const text = await log.innerText();
  assert.ok(!text.includes("192.168") && !text.includes("Anna"), "scrubbed again as it is shown");
  await sheet.getByText("Passwords, keys, names and addresses are taken out.").waitFor();
  await shot(page, "o5-24-diagnosis-1440-paper");
  await sheet.getByRole("button", { name: "Copy" }).click();
  await sheet.getByRole("button", { name: "Copied" }).waitFor();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  assert.match(copied, /^Your Canvas 0\.0\.0 · Home 0\.0\.41 · .*\n\nYour Canvas 0\.0\.0 on this computer\n/);
  assert.ok(copied.includes("Paired with https://[address]:8443 as “[name]”."));
  const download = page.waitForEvent("download");
  await sheet.getByRole("button", { name: "Save" }).click();
  assert.match((await download).suggestedFilename(), /^your-canvas-diagnosis-\d{4}-\d\d-\d\d\.txt$/);
  assert.deepEqual(problems, []);
});

test("on a phone in Dutch: Help holds both, the sheet fits; locked, the desktop app's own menu still opens the diagnosis, which holds only the app's log and says so", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { lang: "nl", look: "paper", o: PHONE });
  await fromHelp(page, "Feedback sturen", true);
  const sheet = page.getByRole("dialog", { name: "Feedback sturen" });
  await sheet.getByRole("textbox", { name: "Je bericht" }).fill("Mijn weer-widget ververst niet.");
  await sheet.getByRole("checkbox", { name: "Diagnose meesturen" }).check();
  const fits = await sheet.evaluate((el) => el.getBoundingClientRect().right <= innerWidth && el.scrollWidth <= el.clientWidth);
  assert.ok(fits, "no sideways scroll at 390 px");
  await shot(page, "o5-14-feedback-390-paper-nl");
  await sheet.getByRole("button", { name: "Annuleren" }).click();

  door.encryption.turnOn("four calm words here");
  door.restart();
  const locked = page.getByRole("dialog", { name: "Thuis is op slot" });
  await locked.waitFor({ timeout: 10_000 });
  await shot(page, "o5-29-locked-390-paper-nl");
  assert.equal(await locked.getByRole("button", { name: "Diagnose exporteren" }).count(), 0, "not on the lock card");
  await page.evaluate(DIAGNOSIS_SCRIPT);
  const diag = page.getByRole("dialog", { name: "Diagnose exporteren" });
  await diag.getByText("Thuis is op slot. Alleen het logboek van deze app zit erin.").waitFor();
  await diag.getByText(/· Thuis op slot ·/).waitFor();
  const text = await diag.getByRole("region", { name: "De diagnose" }).innerText();
  assert.ok(text.includes("Your Canvas 0.0.0 op deze computer") && !text.includes("Thuis 0.0.41"));
  assert.deepEqual(await diag.locator(".yc-dialog-actions").getByRole("button").allTextContents(), ["Kopiëren", "Bewaren"]);
  await shot(page, "o5-29-diagnosis-locked-390-paper-nl");
  await diag.getByRole("button", { name: "Sluiten" }).click();
  await locked.getByRole("textbox", { name: "Wachtwoord" }).waitFor();
  assert.deepEqual(problems, []);
});
