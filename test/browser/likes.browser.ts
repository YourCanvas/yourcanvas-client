import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { withIdeas } from "../support/ideas.ts";
import { onCanvas, openFromMenu, pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function setUp(t: TestContext, { lang = "en", signedIn = true, ...o }: BrowserContextOptions & { lang?: "en" | "nl"; signedIn?: boolean } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  withIdeas(door);
  if (signedIn) door.account.approve();
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", ...o });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, door.pairingLink());
  if (lang === "nl") {
    await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
    await page.reload();
    await onCanvas(page);
  }
  return { door, page, problems };
}

const sheet = (page: Page) => page.getByRole("dialog", { name: /^(Discover|Ontdekken)$/ });
const card = (page: Page, name: string) => sheet(page).locator(".card", { has: page.getByRole("link", { name, exact: true }) });
const cardOf = (page: Page, id: string) => sheet(page).locator(`.card:has(a.open[href="#/ideas/${id}"])`);
const focused = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent?.trim());
const reads = (door: { likes: { asked: string[] } }) => door.likes.asked.filter((r) => r.startsWith("GET")).length;
const posts = (door: { likes: { asked: string[] } }) => door.likes.asked.filter((r) => r.startsWith("POST"));

async function reopen(page: Page, hash: string) {
  await page.evaluate(() => void (location.hash = "#/"));
  await page.locator(".big-sheet").waitFor({ state: "detached" });
  await page.evaluate((h) => void (location.hash = h), hash);
  await sheet(page).waitFor();
}

async function discover(page: Page) {
  await openFromMenu(page, /^(Discover|Ontdekken)$/);
  await sheet(page).locator(".card").first().waitFor();
}

test("signed in: a heart on each card with its count, yours filled; a like and an unlike at once, through the supervisor, read again after", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await discover(page);
  const weather = card(page, "Weather").getByRole("button", { name: "Like Weather, 12 likes" });
  await weather.waitFor();
  assert.equal(await weather.getAttribute("aria-pressed"), "true", "the account likes it: filled");
  assert.equal(await weather.innerText(), "12");
  const news = card(page, "News from a feed").getByRole("button", { name: "Like News from a feed, no likes yet" });
  assert.equal(await news.getAttribute("aria-pressed"), "false");
  assert.equal(await news.innerText(), "", "no number at zero");
  assert.deepEqual(await card(page, "Weather").locator(".ft .lft > *").evaluateAll((els) => els.map((e) => e.className)), ["like", "need"]);
  assert.equal(reads(door), 1, "read once when Discover opens, not polled");

  const inbox = card(page, "Your inbox").locator(".like");
  await inbox.click();
  await until(async () => (await inbox.getAttribute("aria-pressed")) === "true");
  assert.equal(await inbox.getAttribute("aria-label"), "Like Your inbox, 5 likes");
  await until(() => reads(door) === 2);
  assert.deepEqual(posts(door), ["POST /supervisor/gallery/like"]);
  assert.deepEqual([...door.likes.mine].sort(), ["inbox", "weather"]);
  assert.equal(await focused(page), "Like Your inbox, 5 likes", "the focus stays on the heart");
  await page.waitForTimeout(3_000);
  assert.equal(reads(door), 2, "not polled");

  await card(page, "Weather").getByRole("link", { name: "Weather" }).click();
  const page1 = sheet(page).locator(".acts");
  await page1.locator(".like").waitFor();
  assert.deepEqual(await page1.locator("> *").evaluateAll((els) => els.map((e) => e.className)), ["yc-btn yc-btn--light go", "like"]);
  await page1.getByRole("button", { name: "Like Weather, 12 likes" }).click();
  await page1.getByRole("button", { name: "Like Weather, 11 likes" }).waitFor();
  assert.equal(await page1.locator(".like").getAttribute("aria-pressed"), "false");
  assert.equal(door.likes.counts.weather, 11);
  assert.deepEqual(problems, []);
});

test("with reduced motion a like does not move, and Escape still closes Discover after it", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await setUp(t, { reducedMotion: "reduce" });
  await discover(page);
  const heart = card(page, "Your inbox").locator(".like");
  await heart.click();
  await until(async () => (await heart.getAttribute("aria-pressed")) === "true");
  assert.equal(await heart.locator("svg").evaluate((el) => getComputedStyle(el).animationName), "none");
  await page.keyboard.press("Escape");
  await sheet(page).waitFor({ state: "detached" });
  assert.deepEqual(problems, []);
});

test("refused: the heart goes back with one sentence where it is; on a card until a tap elsewhere or Escape, which leaves Discover open", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await discover(page);
  door.likes.unreachable = { code: "gallery unreachable" };
  const inbox = card(page, "Your inbox");
  await inbox.locator(".like").click();
  await inbox.getByRole("status").filter({ hasText: "That didn't work just now. Try again later." }).waitFor();
  assert.equal(await inbox.locator(".like").getAttribute("aria-pressed"), "false", "back as it was");
  assert.equal(await inbox.locator(".like").getAttribute("aria-label"), "Like Your inbox, 4 likes");
  assert.equal(await inbox.getByRole("button", { name: "Add: Your inbox" }).count(), 0, "the sentence in place of the foot");
  assert.equal(await focused(page), "Like Your inbox, 4 likes");
  await page.keyboard.press("Escape");
  await inbox.getByRole("button", { name: "Add: Your inbox" }).waitFor();
  assert.equal(await sheet(page).isVisible(), true, "Escape took the sentence away, not Discover");
  await inbox.locator(".like").click();
  await inbox.locator(".said").waitFor();
  await sheet(page).locator(".sec h2").first().click();
  await inbox.locator(".said").waitFor({ state: "detached" });
  await inbox.getByRole("link", { name: "Your inbox" }).click();
  await sheet(page).locator(".acts .like").click();
  await sheet(page).locator(".like-said").getByText("That didn't work just now. Try again later.").waitFor();
  assert.equal(await sheet(page).locator(".acts .like").getAttribute("aria-pressed"), "false");
  assert.deepEqual(problems, []);
});

const accountWindow = (page: Page) => page.locator("dialog.acc");

test("not signed in: a heart or Send report opens the account window with what you did; Not now sends nothing; signed in there, it goes through once and the window closes", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { signedIn: false, reducedMotion: "reduce" });
  await discover(page);
  const inbox = card(page, "Your inbox");
  const heart = inbox.getByRole("button", { name: "Like Your inbox, 4 likes" });
  assert.equal(await heart.getAttribute("aria-pressed"), "false");
  await heart.click();
  const w = page.getByRole("dialog", { name: "Sign in required" });
  await w.waitFor();
  assert.equal(await w.locator(".why").innerText(), "Like Your inbox", "what you did, in the chip");
  await w.getByText("Sign in to keep your likes across devices and let the maker know their widget helped. You can use this widget on your canvas without an account.").waitFor();
  assert.equal(await w.getByText(/^You sign in on/).count(), 0, "no note under the text");
  assert.equal(await w.getByRole("textbox").count(), 0, "no form of our own: no email, no password");
  assert.equal(await w.getByRole("button", { name: /Apple|Google/ }).count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement?.id), "acc-h", "the focus on its title");
  await w.getByRole("button", { name: "Not now" }).click();
  await w.waitFor({ state: "detached" });
  assert.deepEqual(posts(door), []);
  assert.equal(await heart.getAttribute("aria-pressed"), "false");
  assert.equal(await focused(page), "Like Your inbox, 4 likes");
  await heart.click();
  await w.waitFor();
  await page.keyboard.press("Escape");
  await w.waitFor({ state: "detached" });
  assert.equal(await sheet(page).isVisible(), true, "Escape closed the window, not Discover");
  await heart.click();
  await w.getByRole("button", { name: "Close" }).click();
  await w.waitFor({ state: "detached" });
  assert.deepEqual(posts(door), []);

  await heart.click();
  await w.getByRole("button", { name: "Sign in" }).click();
  await w.locator(".acct-steps").waitFor();
  assert.match(await w.locator(".acct-code").innerText(), /^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  assert.equal(await w.getByRole("link", { name: /Open the account page/ }).getAttribute("target"), "_blank");
  assert.match(await w.innerText(), /The code works until/);
  assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), "Open the account page (opens in a new tab)", "the focus on the next step");
  assert.deepEqual(posts(door), [], "nothing sent while it waits");
  door.account.approve();
  await w.waitFor({ state: "detached" });
  await inbox.getByRole("button", { name: "Like Your inbox, 5 likes", pressed: true }).waitFor();
  assert.deepEqual(posts(door), ["POST /supervisor/gallery/like"]);
  assert.ok(door.likes.mine.has("inbox"));
  await page.waitForTimeout(1_500);
  assert.deepEqual(posts(door), ["POST /supervisor/gallery/like"], "once");

  door.account.signedOut(null);
  await reopen(page, "#/ideas/news");
  await sheet(page).getByRole("button", { name: "Report this widget", exact: true }).click();
  await sheet(page).getByRole("radio", { name: "It's spam or misleading" }).check();
  await sheet(page).getByRole("button", { name: "Send report" }).click();
  const r = page.getByRole("dialog", { name: "Sign in required" });
  await r.waitFor();
  assert.equal(await r.locator(".why").innerText(), "Report News from a feed");
  await shot(page, "account-window-report-en-1440");
  await r.getByRole("button", { name: "Not now" }).click();
  await r.waitFor({ state: "detached" });
  assert.equal(await sheet(page).getByRole("button", { name: "Send report" }).isEnabled(), true, "the form as it was");
  await sheet(page).getByRole("button", { name: "Send report" }).click();
  await r.getByRole("button", { name: "Sign in" }).click();
  await r.locator(".acct-steps").waitFor();
  door.account.approve();
  await sheet(page).locator(".rep").getByText("Reported", { exact: true }).waitFor();
  assert.equal(door.likes.reports.get("news"), "spam-or-misleading");
  await page.evaluate(() => void (location.hash = "#/ideas"));
  await card(page, "Your inbox").getByRole("button", { name: "Like Your inbox, 5 likes", pressed: true }).waitFor();
  assert.deepEqual(posts(door), ["POST /supervisor/gallery/like", "POST /supervisor/gallery/report"]);
  assert.deepEqual(problems, []);
});

test("signed out meanwhile: the supervisor's 409 puts the heart back and opens the account window", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await discover(page);
  door.account.signedOut(null);
  const inbox = card(page, "Your inbox");
  await inbox.locator(".like").click();
  await page.getByRole("dialog", { name: "Sign in required" }).waitFor();
  assert.equal(await inbox.locator(".like").getAttribute("aria-pressed"), "false");
  assert.equal(door.likes.counts.inbox, 4);
  assert.deepEqual(problems, []);
});

test("the gallery out of reach: no hearts and nothing said when no counts were kept, the rest works; the kept counts when there are", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.likes.unreachable = { code: "gallery unreachable" };
  door.likes.noneKept = true;
  await discover(page);
  await until(() => reads(door) === 1);
  await page.waitForTimeout(300);
  assert.equal(await sheet(page).locator(".like").count(), 0, "no hearts");
  assert.equal(await sheet(page).getByText(/gallery can't be reached/).count(), 0, "nothing said");
  await card(page, "Your inbox").getByRole("button", { name: "Add: Your inbox" }).click();
  await page.getByRole("status").filter({ hasText: "Your inbox is on Morning." }).waitFor();
  await page.keyboard.press("Escape");
  door.likes.noneKept = false;
  await discover(page);
  await card(page, "Weather").getByRole("button", { name: "Like Weather, 12 likes" }).waitFor();
  assert.deepEqual(problems, []);
});

test("while a card says how adding goes or went, its heart gives way", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await setUp(t);
  await discover(page);
  const inbox = card(page, "Your inbox");
  await inbox.getByRole("button", { name: "Add: Your inbox" }).click();
  await inbox.getByRole("button", { name: "Add again: Your inbox" }).waitFor();
  assert.equal(await inbox.locator(".like").count(), 0);
  assert.equal(await card(page, "Weather").locator(".like").count(), 1);
  assert.deepEqual(problems, []);
});

test("Report this widget: opens in place, Send report once a reason is chosen, Reported in its place with the focus; refused, the form stays; Cancel", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await page.evaluate(() => void (location.hash = "#/ideas/news"));
  const rep = sheet(page).locator(".rep");
  const row = sheet(page).getByRole("button", { name: "Report this widget", exact: true });
  await row.waitFor();
  assert.equal(await row.getAttribute("aria-expanded"), "false");
  await row.focus();
  await page.keyboard.press("Enter");
  assert.equal(await row.getAttribute("aria-expanded"), "true");
  assert.equal(await page.evaluate(() => document.activeElement?.className), "rep-row", "the focus stays on the row");
  assert.equal(await rep.getByRole("group", { name: "What's wrong?" }).count(), 1);
  assert.deepEqual(await rep.getByRole("radio").evaluateAll((els) => els.map((e) => (e as HTMLInputElement).labels![0]!.textContent)),
    ["It shows something it shouldn't", "It doesn't do what it says", "It's spam or misleading", "It reads more than it needs"]);
  const send = rep.getByRole("button", { name: "Send report" });
  assert.equal(await send.isDisabled(), true, "not before a reason is chosen");
  await rep.getByRole("button", { name: "Cancel" }).click();
  assert.equal(await row.getAttribute("aria-expanded"), "false");
  assert.equal(await rep.locator("form").count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement?.className), "rep-row");
  await row.click();
  door.likes.unreachable = { code: "gallery unreachable" };
  await rep.getByRole("radio", { name: "It reads more than it needs" }).check();
  await send.click();
  await rep.getByText("Your report wasn't sent. Try again later.").waitFor();
  assert.equal(await send.isEnabled(), true);
  door.likes.unreachable = undefined;
  await send.click();
  const done = rep.getByText("Reported", { exact: true });
  await done.waitFor();
  assert.match(await rep.innerText(), /Thanks\. We'll look into it and take it down if it breaks the rules\./);
  assert.equal(await rep.evaluate((el) => el === document.activeElement), true, "the focus on what took the form's place");
  assert.equal(door.likes.reports.get("news"), "reads-too-much");
  assert.deepEqual(posts(door), ["POST /supervisor/gallery/report", "POST /supervisor/gallery/report"]);
  assert.deepEqual(problems, []);
});

test("on sample data: counts, a like and a report, signed in from the start, asking the front door nothing", { timeout: 60_000 }, async (t) => {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await page.goto(`${door.address}/client/demo.html?account=in#/ideas`);
  const heart = card(page, "Your inbox").getByRole("button", { name: "Like Your inbox, 4 likes" });
  await heart.click();
  await card(page, "Your inbox").getByRole("button", { name: "Like Your inbox, 5 likes", pressed: true }).waitFor();
  await page.evaluate(() => void (location.hash = "#/ideas/inbox"));
  await sheet(page).getByRole("button", { name: "Report this widget", exact: true }).click();
  await sheet(page).getByRole("radio", { name: "It doesn't do what it says" }).check();
  await sheet(page).getByRole("button", { name: "Send report" }).click();
  await sheet(page).locator(".rep").getByText("Reported", { exact: true }).waitFor();
  assert.deepEqual(door.likes.asked, [], "the sample's own likes, not the front door's");
  assert.equal(door.devices.length, 0);
  assert.deepEqual(problems, []);
});

async function windowFits(page: Page, name: string) {
  const out = await accountWindow(page).evaluate((d) => {
    const box = d.getBoundingClientRect();
    const all = [...d.querySelectorAll<HTMLElement>("*")].filter((e) => e.getClientRects().length);
    return {
      inside: box.left >= 0 && box.top >= 0 && box.right <= innerWidth + 0.5 && box.bottom <= innerHeight + 0.5,
      wide: all.filter((e) => e.getBoundingClientRect().right > box.right + 1).map((e) => e.className || e.tagName),
      small: all.filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12).map((e) => e.textContent),
      tiny: all.filter((e) => e.matches("button, a") && e.getBoundingClientRect().height < 32).map((e) => e.className || e.tagName),
    };
  });
  assert.deepEqual(out, { inside: true, wide: [], small: [], tiny: [] }, name);
  await shot(page, name);
}

test("each state at 1440, 720 and 390 wide, in both languages: nothing runs out of the sheet, no word under 12px", { timeout: 300_000 }, async (t) => {
  for (const lang of ["en", "nl"] as const) {
    const en = lang === "en";
    const { door, page, problems } = await setUp(t, { lang, reducedMotion: "reduce" });
    const fits = async (name: string, width: number) => {
      const out = await page.locator(".big-sheet .smain").evaluate((main) => {
        const box = main.getBoundingClientRect();
        const all = [...main.querySelectorAll<HTMLElement>(".card .ft *, .acts *, .like-said *, .rep *")];
        const wide = all.filter((e) => e.getClientRects().length && e.getBoundingClientRect().right > box.right + 1);
        const small = all.filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12);
        const tiny = [...main.querySelectorAll<HTMLElement>(".like, .rep-row, .rep label, .said a")].filter((e) => e.getClientRects().length && e.getBoundingClientRect().height < 32);
        return { wide: wide.map((e) => e.className || e.tagName), small: small.map((e) => e.textContent), tiny: tiny.map((e) => e.className || e.tagName) };
      });
      assert.deepEqual(out, { wide: [], small: [], tiny: [] }, `${lang} ${name} at ${width}`);
      await shot(page, `${name}-${lang}-${width}`);
    };
    for (const [width, height] of [[1440, 900], [720, 900], [390, 844]] as const) {
      await page.setViewportSize({ width, height });
      door.account.approve();
      await reopen(page, "#/ideas");
      await cardOf(page, "weather").locator(".like").waitFor();
      await fits("1-cards", width);
      await page.evaluate(() => void (location.hash = "#/ideas/weather"));
      await sheet(page).locator(".acts .like").waitFor();
      await fits("2-page", width);
      await sheet(page).locator(".rep").scrollIntoViewIfNeeded();
      await fits("2-page-bottom", width);
      await sheet(page).locator(".rep-row").click();
      await sheet(page).getByRole("radio").first().check();
      await sheet(page).locator(".rep").scrollIntoViewIfNeeded();
      await fits("3-report", width);
      await sheet(page).getByRole("button", { name: en ? "Send report" : "Melding versturen" }).click();
      await sheet(page).locator(".rep-row.done").waitFor();
      await fits("3-reported", width);
      door.account.signedOut(null);
      await reopen(page, "#/ideas/weather");
      await sheet(page).locator(".acts .like").click();
      await accountWindow(page).getByRole("button", { name: en ? "Not now" : "Niet nu" }).waitFor();
      await windowFits(page, `4-account-window-${lang}-${width}`);
      await accountWindow(page).getByRole("button", { name: en ? "Sign in" : "Inloggen" }).click();
      await accountWindow(page).locator(".acct-code").waitFor();
      await windowFits(page, `4-account-waiting-${lang}-${width}`);
      await accountWindow(page).getByRole("button", { name: en ? "Cancel" : "Annuleren" }).click();
      await accountWindow(page).getByRole("button", { name: en ? "Not now" : "Niet nu" }).click();
      await accountWindow(page).waitFor({ state: "detached" });
      door.account.approve();
      door.likes.unreachable = { code: "gallery unreachable" };
      await reopen(page, "#/ideas");
      await cardOf(page, "inbox").locator(".like").click();
      await cardOf(page, "inbox").locator(".said.wrong").waitFor();
      await fits("5-refused-card", width);
      door.likes.unreachable = undefined;
      await page.keyboard.press("Escape");
      await page.keyboard.press("Escape");
    }
    assert.deepEqual(problems, []);
  }
});
