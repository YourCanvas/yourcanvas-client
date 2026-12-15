import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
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

const GONE = { code: "account gone" } as const;
const GONE_TEXT = "Your sign-in has ended. Sign in again.";
const UNREACHABLE = { code: "account service unreachable" } as const;
const UNREACHABLE_TEXT = "The account site can't be reached right now. Try again in a moment.";

async function setUp(t: TestContext, { lang = "en" }: { lang?: "en" | "nl" } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  door.flags.assistantRunning = true;
  withIdeas(door);
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", reducedMotion: "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  const console: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => console.push(m.text()));
  await pairFromLink(page, door.pairingLink());
  if (lang === "nl") await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
  await page.reload();
  await onCanvas(page);
  await page.evaluate(() => void (location.hash = "#/settings/account"));
  await page.getByRole("heading", { level: 1, name: "Account" }).waitFor();
  return { door, page, problems, console };
}

const settings = (page: Page) => page.getByRole("dialog", { name: /^(Settings|Instellingen)$/ });
const rail = (page: Page) => settings(page).getByRole("navigation").getByRole("link", { name: /^Account/ });
const asked = (door: { account: { asked: string[] } }) => door.account.asked.filter((r) => r === "GET /supervisor/account").length;

async function nowhere(page: Page, console: string[], values: string[]) {
  const kept = await page.evaluate(() => [location.href, document.cookie, JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage })].join("\n"));
  for (const v of values) {
    assert.ok(!kept.includes(v), `${v}: not in the address or the page's storage`);
    assert.ok(!console.some((l) => l.includes(v)), `${v}: not in the console`);
  }
}

test("signing in: Sign in, the steps with the code and the account page, followed each second until approved; then the name and address, and Sign out", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, console } = await setUp(t);
  const sheet = settings(page);
  await sheet.getByText("You are not signed in").waitFor();
  await sheet.getByText("Optional. For likes and reports in the gallery, and for Connect.").waitFor();
  await sheet.getByText("Signing in sends none of your canvases or sources.").waitFor();
  assert.equal(await rail(page).textContent(), "AccountNot signed in");
  const parts = await sheet.getByRole("navigation").getByRole("link").allTextContents();
  assert.ok(parts.indexOf("AccountNot signed in") === parts.findIndex((p) => p.startsWith("Security")) + 1 && parts.at(-1) === "AccountNot signed in");

  const before = asked(door);
  await page.waitForTimeout(2_500);
  assert.equal(asked(door), before, "nothing is polled while not signed in");

  await sheet.getByRole("button", { name: "Sign in" }).click();
  const open = sheet.getByRole("link", { name: /^Open the account page/ });
  await open.waitFor();
  const { code, link } = door.account.view;
  assert.equal(await open.getAttribute("href"), link);
  assert.equal(await open.getAttribute("target"), "_blank");
  assert.equal(await open.getAttribute("rel"), "noopener noreferrer");
  assert.equal(await sheet.locator(".acct-code").textContent(), `${code!.slice(0, 4)}-${code!.slice(4)}`, "the code as text, in two fours as the account site shows it");
  await sheet.getByText("account.stand-in.invalid, in your browser").waitFor();
  await sheet.getByText("Approve the sign-in. This screen updates by itself.").waitFor();
  assert.match(await sheet.locator(".acct-left").textContent() ?? "", /^The code works until \d\d:\d\d \(15 minutes left\)\.$/);
  assert.equal(await rail(page).textContent(), "AccountWaiting for you");
  await until(() => page.evaluate(() => document.activeElement?.textContent?.startsWith("Open the account page") ?? false));
  await until(async () => (await page.locator("#yc-status").textContent())?.startsWith("Waiting for you. Open the account page and check the code.") ?? false);
  const waitingFrom = asked(door);
  await page.waitForTimeout(3_200);
  const followed = asked(door) - waitingFrom;
  assert.ok(followed >= 2 && followed <= 5, `read ${followed} times in 3.2 s`);
  await rail(page).locator("xpath=..").getByRole("link", { name: /^Security/ }).click();
  await page.getByRole("heading", { level: 1, name: "Security" }).waitFor();
  const away = asked(door);
  await page.waitForTimeout(2_500);
  assert.equal(asked(door), away, "not followed while another part is open");
  await rail(page).click();
  await open.waitFor();

  door.account.approve();
  await sheet.locator(".acct-who").getByText("Anna de Vries", { exact: true }).waitFor();
  await sheet.getByText("anna.devries@gmail.com").waitFor();
  await until(async () => (await rail(page).textContent()) === "AccountAnna de Vries");
  await until(async () => (await page.locator("#yc-status").textContent())?.startsWith("Signed in as Anna de Vries.") ?? false);
  assert.equal(await sheet.locator(".acct-line").count(), 0);
  const manage = sheet.getByRole("link", { name: /^Manage your account/ });
  assert.equal(await manage.getAttribute("href"), "https://account.stand-in.invalid/account");
  assert.equal(await manage.getAttribute("target"), "_blank");
  assert.equal(await manage.getAttribute("rel"), "noopener noreferrer");
  assert.match(await manage.textContent() ?? "", /^Manage your accountChange your name or delete your account\. \(opens in a new tab\)$/);
  assert.equal(await sheet.locator(".acct-manage .s-value").textContent(), "account.stand-in.invalid", "the account site's host at the row's end");
  assert.equal(await sheet.locator(".s-stat").count(), 1, "who is signed in, one card");
  assert.equal(await sheet.locator(".acct-who .s-chip").textContent(), "Signed in");
  assert.equal(await sheet.locator(".acct-manage .s-row").count(), 1, "then Manage your account");
  const signedIn = asked(door);
  await page.waitForTimeout(2_500);
  assert.equal(asked(door), signedIn, "nothing is polled once signed in");
  await nowhere(page, console, [code!, link!, "Anna de Vries", "anna.devries@gmail.com"]);

  await sheet.getByRole("button", { name: "Sign out" }).click();
  await sheet.getByRole("button", { name: "Sign in" }).waitFor();
  assert.equal(door.account.view.state, "signed out");
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Sign in", "the focus on the new screen's button");
  assert.deepEqual(problems, []);
});

test("Cancel ends a sign-in that waits; a declined and an expired one, and the supervisor's own reason, are a calm line above the first screen", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const sheet = settings(page);
  await sheet.getByRole("button", { name: "Sign in" }).click();
  await sheet.getByRole("button", { name: "Cancel" }).click();
  await sheet.getByRole("button", { name: "Sign in" }).waitFor();
  assert.equal(door.account.view.state, "signed out");
  assert.equal(await sheet.locator(".acct-line").count(), 0);

  for (const [end, title, sub] of [
    ["decline", "You declined the sign-in.", "You're not signed in. Try again whenever you're ready."],
    ["expire", "The code wasn't approved in time.", "You're not signed in. Try again whenever you're ready."],
  ] as const) {
    await sheet.getByRole("button", { name: "Sign in" }).click();
    await sheet.getByRole("button", { name: "Cancel" }).waitFor();
    door.account[end]();
    await sheet.locator(".acct-line").getByText(title).waitFor();
    await sheet.locator(".acct-line").getByText(sub).waitFor();
    await until(async () => (await rail(page).textContent()) === "AccountNot signed in");
    await until(async () => (await page.locator("#yc-status").textContent())?.startsWith(title) ?? false);
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Sign in", "the focus, lost with Cancel, on Sign in");
  }

  door.account.signedOut(GONE);
  await page.reload();
  const line = settings(page).locator(".acct-line b");
  await line.waitFor();
  assert.equal(await line.textContent(), GONE_TEXT);
  assert.equal(await line.getAttribute("lang"), null);
  assert.deepEqual(problems, []);
});

test("signed in while the account site cannot be reached: Signed in, what could not be read, the reason as a calm line; Sign out still works", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.account.waiting();
  door.account.approve();
  door.account.unreachable = UNREACHABLE;
  await page.reload();
  const sheet = settings(page);
  await sheet.getByText("Your name and email can't be read right now.").waitFor();
  assert.equal(await rail(page).textContent(), "AccountSigned in");
  assert.equal(await sheet.locator(".acct-line b").textContent(), UNREACHABLE_TEXT);
  await sheet.locator(".acct-line").getByText("You're still signed in. Your name shows again once the account site answers.").waitFor();
  await sheet.getByRole("button", { name: "Sign out" }).click();
  await sheet.getByRole("button", { name: "Sign in" }).waitFor();
  assert.deepEqual(problems, []);
});

test("a refused call says so where its button is, the button usable again; after a 409 the state is read again", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const sheet = settings(page);
  door.account.unreachable = UNREACHABLE;
  await sheet.getByRole("button", { name: "Sign in" }).click();
  const said = sheet.locator(".acct-said");
  await said.waitFor();
  assert.equal(await said.textContent(), UNREACHABLE_TEXT);
  assert.equal(await said.locator("span[lang]").count(), 0, "the client's own words, not marked English");
  assert.equal(await said.getAttribute("role"), "alert");
  assert.equal(await sheet.getByRole("button", { name: "Sign in" }).isEnabled(), true);

  door.account.unreachable = undefined;
  door.account.waiting();
  door.account.approve();
  await sheet.getByRole("button", { name: "Sign in" }).click();
  await sheet.getByText("This changed on another device. Here's how it is now.").waitFor();
  await sheet.locator(".acct-who").getByText("Anna de Vries", { exact: true }).waitFor();
  assert.equal(await sheet.getByRole("button", { name: "Sign out" }).isEnabled(), true);
  door.account.signedOut(null);
  await sheet.getByRole("button", { name: "Sign out" }).click();
  await sheet.getByRole("button", { name: "Sign in" }).waitFor();
  await sheet.getByText("This changed on another device. Here's how it is now.").waitFor();
  assert.deepEqual(problems, []);
});

test("while a sign-in waits and the home server cannot be read, the screen says so beside Cancel, until a read works again", { timeout: 60_000 }, async (t) => {
  const { page, problems } = await setUp(t);
  const sheet = settings(page);
  await sheet.getByRole("button", { name: "Sign in" }).click();
  await sheet.getByRole("button", { name: "Cancel" }).waitFor();
  await page.route("**/supervisor/account", (r) => r.abort());
  await sheet.locator(".acct-said").getByText("Your home cannot be reached. Try again in a moment.").waitFor();
  assert.equal(await sheet.getByRole("button", { name: "Cancel" }).isEnabled(), true);
  await page.unroute("**/supervisor/account");
  await until(async () => (await sheet.locator(".acct-said").count()) === 0);
  assert.deepEqual(problems, []);
});

test("a link that is not https is not opened: no button, a line that says so, Cancel", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.account.waiting(new Date(Date.now() + 10 * 60_000), "http://account.stand-in.invalid/device?user_code=SMPL0001");
  await page.reload();
  const sheet = settings(page);
  await sheet.getByText("This screen can't open the account page. Cancel and try again.").waitFor();
  assert.equal(await sheet.getByRole("link", { name: /Open the account page/ }).count(), 0);
  assert.equal(await sheet.locator("a[href^='http:']").count(), 0);
  await sheet.getByRole("button", { name: "Cancel" }).waitFor();
  assert.deepEqual(problems, []);
});

test("an account site that is not https is not used as an address: no row Manage your account, and the line says the account site", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.account.site = "http://account.stand-in.invalid";
  await page.reload();
  const sheet = settings(page);
  await sheet.getByText("Optional. For likes and reports in the gallery, and for Connect.").waitFor();
  assert.ok(!(await sheet.locator(".acct-part").textContent())?.includes("stand-in.invalid"), "the http site's host is not said");
  door.account.waiting();
  door.account.approve();
  await page.reload();
  await settings(page).locator(".acct-who").getByText("Anna de Vries", { exact: true }).waitFor();
  assert.equal(await settings(page).getByText("Manage your account").count(), 0);
  assert.equal(await settings(page).locator("a[href^='http:']").count(), 0);
  assert.ok(!(await settings(page).locator(".acct-part").textContent())?.includes("stand-in.invalid"), "the http site's host is not said");
  assert.deepEqual(problems, []);
});

test("in Dutch: every state in Dutch, the value in the rail too; the supervisor's codes are worded in Dutch too", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { lang: "nl" });
  const sheet = settings(page);
  await sheet.getByText("Je bent niet ingelogd").waitFor();
  await sheet.getByText("Hoeft niet. Voor likes en meldingen in de galerij, en voor Connect.").waitFor();
  await sheet.getByText("Je canvassen en bronnen gaan bij het inloggen niet mee.").waitFor();
  assert.equal(await rail(page).textContent(), "AccountNiet ingelogd");
  assert.equal(await rail(page).locator(".en-mark").count(), 0, "not marked as English");
  await sheet.getByRole("button", { name: "Inloggen" }).click();
  await sheet.getByRole("link", { name: /^Open de accountpagina/ }).waitFor();
  await sheet.getByText("Controleer of je deze code ziet.").waitFor();
  assert.match(await sheet.locator(".acct-left").textContent() ?? "", /^De code werkt tot \d\d:\d\d \(nog 15 minuten\)\.$/);
  assert.equal(await rail(page).textContent(), "AccountWacht op jou");
  door.account.expire();
  await sheet.getByText("De code is niet op tijd goedgekeurd.").waitFor();
  door.account.waiting();
  door.account.approve();
  door.account.unreachable = UNREACHABLE;
  await page.reload();
  await settings(page).getByText("We kunnen je naam en e-mailadres nu niet ophalen.").waitFor();
  const manage = settings(page).getByRole("link", { name: /^Je account beheren/ });
  assert.match(await manage.textContent() ?? "", /^Je account beherenWijzig je naam of verwijder je account\. \(opent in een nieuw tabblad\)$/);
  assert.equal(await rail(page).textContent(), "AccountIngelogd");
  assert.equal(await settings(page).locator(".acct-line b").textContent(), "De accountsite is nu niet bereikbaar. Probeer het zo opnieuw.");
  assert.equal(await settings(page).locator(".acct-line b").getAttribute("lang"), null);
  assert.deepEqual(problems, []);
});

test("on sample data: not signed in, then through the waiting state to a made-up name, asking the front door nothing", { timeout: 60_000 }, async (t) => {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await page.goto(`${door.address}/client/demo.html#/settings/account`);
  const sheet = settings(page);
  await sheet.getByRole("button", { name: "Sign in" }).click();
  await sheet.getByRole("link", { name: /^Open the account page/ }).waitFor();
  assert.match(await sheet.getByRole("link", { name: /^Open the account page/ }).getAttribute("href") ?? "", /^https:\/\/account\.stand-in\.invalid\//);
  await sheet.locator(".acct-who").getByText("Anna de Vries", { exact: true }).waitFor({ timeout: 15_000 });
  assert.equal(door.account.asked.length, 0, "the sample's own account, not the front door's");
  assert.equal(door.devices.length, 0);
  assert.deepEqual(problems, []);
});

test("each state at 1440, 720 and 390 wide, in both languages: nothing runs out of the sheet, no word under 12px", { timeout: 240_000 }, async (t) => {
  for (const lang of ["en", "nl"] as const) {
    const { door, page, problems } = await setUp(t, { lang });
    const states: [string, () => void][] = [
      ["2-out", () => door.account.signedOut(null)],
      ["3-waiting", () => door.account.waiting(new Date(Date.now() + 13 * 60_000 + 30_000))],
      ["4-in", () => (door.account.unreachable = undefined, door.account.approve())],
      ["5-expired", () => door.account.expire()],
      ["5-declined", () => door.account.decline()],
      ["5-gone", () => door.account.signedOut(GONE)],
      ["5-unreachable", () => (door.account.approve(), door.account.unreachable = UNREACHABLE)],
    ];
    for (const [name, set] of states) {
      set();
      for (const [width, height] of [[1440, 900], [720, 900], [390, 844]] as const) {
        await page.setViewportSize({ width, height });
        await page.reload();
        const part = settings(page).locator(".acct-part");
        await part.locator(".s-stat, .acct-steps").first().waitFor();
        const out = await part.evaluate((el) => {
          const box = el.closest(".smain")!.getBoundingClientRect();
          const wide = [...el.querySelectorAll<HTMLElement>("*")].filter((e) => e.getBoundingClientRect().right > box.right + 1 && e.getClientRects().length);
          const small = [...el.querySelectorAll<HTMLElement>("*")].filter((e) => e.childNodes.length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12 && !e.closest(".yc-sr-only"));
          return { wide: wide.map((e) => e.className || e.tagName), small: small.map((e) => e.textContent) };
        });
        assert.deepEqual(out, { wide: [], small: [] }, `${lang} ${name} at ${width}`);
        await shot(page, `${name}-${lang}-${width}`);
      }
    }
    door.account.signedOut(null);
    door.account.unreachable = UNREACHABLE;
    for (const [width, height] of [[1440, 900], [720, 900], [390, 844]] as const) {
      await page.setViewportSize({ width, height });
      await page.reload();
      await settings(page).getByRole("button", { name: lang === "nl" ? "Inloggen" : "Sign in" }).click();
      await settings(page).locator(".acct-said").waitFor();
      await shot(page, `6-refused-${lang}-${width}`);
    }
    assert.deepEqual(problems, []);
  }
});
