import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { measure } from "../support/contrast.ts";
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

const PASSWORD = "four calm words here";

async function setUp(t: TestContext, lang: "en" | "nl" = "en") {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  door.flags.assistantRunning = true;
  withIdeas(door);
  const phrase = door.encryption.turnOn(PASSWORD);
  door.encryption.state.startingMs = 1_500;
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", reducedMotion: "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  const console: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => console.push(m.text()));
  await pairFromLink(page, door.pairingLink());
  if (lang === "nl") {
    await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
    await page.reload();
    await onCanvas(page);
  }
  return { door, page, problems, console, phrase };
}

const surface = (page: Page, name = "Your home is locked") => page.getByRole("dialog", { name });

async function overEverything(page: Page) {
  const over = await page.evaluate(() => [[720, 450], [5, 5], [1435, 895]].every(([x, y]) => document.elementFromPoint(x!, y!)?.closest(".yc-locked") !== null));
  assert.ok(over, "nothing of the app shows");
  if (await page.locator(".yc-live").count()) assert.equal(await page.locator(".yc-live").evaluate((el) => (el as HTMLElement).inert), true, "nothing behind it can be reached");
}

async function nowhere(page: Page, console: string[], secrets: string[]) {
  const kept = await page.evaluate(() => [location.href, document.cookie, JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage })].join("\n"));
  for (const secret of secrets) {
    assert.ok(!kept.includes(secret), "not in the address or the page's storage");
    assert.ok(!console.some((l) => l.includes(secret)), "not in the console");
  }
}

test("a restart locks it: the surface over everything, nothing behind it loads; a wrong password said; the right one, and the app carries on where it was", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, console } = await setUp(t);
  await page.evaluate(() => void (location.hash = "#/devices"));
  await page.getByRole("heading", { level: 1, name: "Devices" }).waitFor();
  door.restart();
  const locked = surface(page);
  await locked.waitFor({ timeout: 10_000 });
  await locked.getByText("It restarted. Type your password to unlock it. Tasks wait until then.").waitFor();
  await overEverything(page);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("type")), "password", "the focus in the field");
  assert.deepEqual(await locked.locator(".lock-card").evaluate((card) => {
    const font = getComputedStyle(card).fontFamily;
    return [...card.querySelectorAll("button, input")].filter((el) => getComputedStyle(el).fontFamily !== font).map((el) => `${el.textContent || el.id}: ${getComputedStyle(el).fontFamily}`);
  }), []);
  await shot(page, "e5-01-locked-en");
  await page.keyboard.press("Escape");
  assert.equal(await locked.isVisible(), true, "Escape does not close it");
  const lockedAt = door.requests.length;
  await page.waitForTimeout(1_500);
  await page.getByLabel("Password", { exact: true }).fill("not my password");
  await page.getByRole("button", { name: "Unlock" }).click();
  await locked.getByText("That password is not right.").waitFor();
  assert.equal(await page.getByLabel("Password", { exact: true }).getAttribute("aria-invalid"), "true");
  await shot(page, "e5-02-wrong-en");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Unlock" }).click();
  await locked.getByText("Unlocked. Your home is starting…").waitFor();
  await shot(page, "e5-03-starting-en");
  assert.deepEqual([...new Set(door.requests.slice(lockedAt))].sort(), ["GET /supervisor/state", "POST /supervisor/unlock"]);

  await locked.waitFor({ state: "detached", timeout: 10_000 });
  assert.equal(new URL(page.url()).hash, "#/devices", "where it was");
  await page.getByRole("heading", { level: 1, name: "Devices" }).waitFor();
  assert.equal(await page.locator(".yc-live").evaluate((el) => (el as HTMLElement).inert), false);
  await until(() => door.requests.filter((r, i) => i > lockedAt && r === "GET /events").length > 0, 10_000);
  await shot(page, "e5-04-unlocked-en");
  assert.equal(door.encryption.lock(), "unlocked");
  await nowhere(page, console, [PASSWORD]);
  assert.deepEqual(problems, []);
});

test("a locked home slow to say so (over Connect): nothing of the app shows and no stream opens before the surface; the app waits for the answer, it does not guess", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.restart();
  await surface(page).waitFor({ timeout: 10_000 });
  await page.addInitScript(() => {
    new MutationObserver(() => {
      if (document.querySelector(".yc-live") && !document.querySelector(".yc-locked")) (window as { shownFirst?: boolean }).shownFirst = true;
    }).observe(document, { childList: true, subtree: true });
  });
  await page.route(/\/supervisor\/state$/, async (r) => (await new Promise((resolve) => setTimeout(resolve, 3_000)), r.continue()));
  const from = door.requests.length;
  await page.reload();
  await surface(page).waitFor({ timeout: 10_000 });
  assert.equal(await page.evaluate(() => (window as { shownFirst?: boolean }).shownFirst), undefined, "the app never showed before the surface");
  assert.deepEqual(door.requests.slice(from).filter((r) => /events$/.test(r)), [], "no stream asked of a locked home");
  await overEverything(page);
  assert.deepEqual(problems, []);
});

test("an urgent release waiting is said on the surface: it installs once unlocked; not the one a going back set aside", { timeout: 90_000 }, async (t) => {
  const { door, page } = await setUp(t);
  door.flags.newer = "0.0.12";
  door.flags.supervisor = { urgent: true };
  door.restart();
  const locked = surface(page);
  await locked.waitFor({ timeout: 10_000 });
  await locked.getByText("An important update is waiting. It installs once you unlock.").waitFor({ timeout: 10_000 });
  await shot(page, "c4-locked-urgent");
  door.flags.supervisor = { urgent: true, restoredFrom: "0.0.12" };
  await until(async () => (await locked.locator(".lock-urgent").count()) === 0, 15_000);
});

test("a harness's sign-in under way under the surface stops asking once the home server is locked", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await page.evaluate(() => void (location.hash = "#/assistant/codex"));
  await page.locator(".assistant-page").getByRole("button", { name: /^Sign in/ }).click();
  await page.getByRole("dialog", { name: "Sign in Codex" }).getByText("Type this code on that page").waitFor();
  door.restart();
  await surface(page).waitFor({ timeout: 10_000 });
  await page.waitForTimeout(2_500);
  const lockedAt = door.requests.length;
  await page.waitForTimeout(3_000);
  assert.deepEqual([...new Set(door.requests.slice(lockedAt))].sort(), ["GET /supervisor/state"]);
  await page.locator(".harness-sign-in").getByText("The sign-in was cancelled.").waitFor();
  assert.deepEqual(problems, []);
});

test("locked when the page opens: only the surface, none of the screens loads until it is unlocked", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const address = page.url();
  await page.goto("about:blank");
  door.restart();
  const from = door.requests.length;
  await page.goto(address);
  await surface(page).waitFor();
  await page.waitForTimeout(1_000);
  assert.equal(await page.locator(".yc-shell").count(), 0, "no screen behind it");
  const asked = [...new Set(door.requests.slice(from).filter((r) => !r.startsWith("GET /client/") && r !== "GET /" && r !== "POST /assistant/canvas.list"))].sort();
  assert.deepEqual(asked, ["GET /supervisor/state"]);
  await overEverything(page);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.keyboard.press("Enter");
  await surface(page).waitFor({ state: "detached", timeout: 10_000 });
  await onCanvas(page);
  assert.deepEqual(problems, []);
});

test("a gallery link that comes while locked waits for the unlock, then opens the widget's page in Discover", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const address = page.url();
  await page.goto("about:blank");
  door.restart();
  await page.goto(address);
  await surface(page).waitFor();
  await page.evaluate(() => void window.dispatchEvent(new CustomEvent("yourcanvas-app-link", { detail: "yourcanvas://gallery/weather" })));
  await page.waitForTimeout(500);
  assert.equal(await page.locator(".yc-shell").count(), 0, "nothing opens behind the surface");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.keyboard.press("Enter");
  await surface(page).waitFor({ state: "detached", timeout: 10_000 });
  await page.getByRole("dialog", { name: "Discover" }).getByRole("heading", { name: "Weather" }).waitFor();
  assert.equal(new URL(page.url()).hash, "#/ideas/weather");
  assert.deepEqual(problems, []);
});

test("the brake: after too many wrong tries its wait is counted down from what the front door said, the field shut until then", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.restart();
  await surface(page).waitFor({ timeout: 10_000 });
  door.encryption.state.wrong = 4;
  door.encryption.state.firstWaitS = 3;
  const field = page.getByLabel("Password", { exact: true });
  await field.fill("wrong");
  await page.getByRole("button", { name: "Unlock" }).click();
  await surface(page).getByText("That password is not right.").waitFor();
  await field.fill("wrong again");
  await page.getByRole("button", { name: "Unlock" }).click();
  await surface(page).getByText(/^Too many tries\. Try again in [23] seconds\.$/).first().waitFor();
  assert.equal(await surface(page).getByRole("alert").textContent(), "Too many tries. Try again in 3 seconds.");
  assert.equal(await field.isDisabled(), true);
  assert.equal(await page.getByRole("button", { name: "Unlock" }).isDisabled(), true);
  await shot(page, "e5-05-brake-en");
  await surface(page).getByText("Too many tries. Try again in 1 second.").waitFor({ timeout: 4_000 });
  await until(async () => !(await field.isDisabled()), 3_000);
  await field.fill(PASSWORD);
  await page.getByRole("button", { name: "Unlock" }).click();
  await surface(page).waitFor({ state: "detached", timeout: 10_000 });
  assert.deepEqual(problems, []);
});

test("the recovery phrase: twelve words pasted at once, a word not in the list named, a phrase that is not right, then a new password unlocks", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, console, phrase } = await setUp(t);
  door.restart();
  await surface(page).waitFor({ timeout: 10_000 });
  await page.getByRole("button", { name: "Use your recovery phrase" }).click();
  const words = surface(page, "Type your 12 words");
  await words.waitFor();
  await shot(page, "e5-06-phrase-en");
  const typo = [...phrase];
  typo[6] = "medow";
  await words.getByLabel("Word 1", { exact: true }).fill(typo.join(" "));
  assert.equal(await words.getByLabel("Word 12").inputValue(), phrase[11]);
  await words.getByRole("button", { name: "Continue" }).click();
  await words.getByText("Word 7 is not in the list.").waitFor();
  assert.equal(await words.getByLabel("Word 7").getAttribute("aria-invalid"), "true");
  await shot(page, "e5-07-phrase-word-wrong-en");
  assert.ok(!door.requests.includes("POST /supervisor/unlock"), "checked here: no try spent");

  await words.getByLabel("Word 7").fill("island");
  await words.getByRole("button", { name: "Continue" }).click();
  const chosen = surface(page, "Choose a new password");
  await chosen.waitFor();
  await chosen.getByLabel("Password", { exact: true }).fill("a brand new one");
  await chosen.getByLabel("Repeat password").fill("a brand new 1");
  await chosen.getByRole("button", { name: "Unlock" }).click();
  await chosen.getByText("The two passwords are not the same.").waitFor();
  await chosen.getByLabel("Repeat password").fill("a brand new one");
  await shot(page, "e5-08-new-password-en");
  await chosen.getByRole("button", { name: "Unlock" }).click();
  await words.getByText("That recovery phrase is not right.").waitFor();
  await shot(page, "e5-09-phrase-not-right-en");

  await words.getByLabel("Word 7").fill(phrase[6]!);
  await words.getByRole("button", { name: "Continue" }).click();
  await chosen.getByLabel("Password", { exact: true }).fill("a brand new one");
  await chosen.getByLabel("Repeat password").fill("a brand new one");
  await chosen.getByRole("button", { name: "Unlock" }).click();
  await surface(page, "Choose a new password").waitFor({ state: "detached", timeout: 10_000 });
  assert.equal(door.encryption.state.password, "a brand new one");
  await nowhere(page, console, ["a brand new one", phrase.join(" "), phrase.slice(0, 3).join(" ")]);
  assert.deepEqual(problems, []);
});

test("going to the introduction while locked (Back to #/welcome…) keeps the surface over it", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.restart();
  await surface(page).waitFor({ timeout: 10_000 });
  await page.evaluate(() => void (location.hash = "#/welcome/ai"));
  await page.waitForTimeout(500);
  assert.equal(await surface(page).isVisible(), true);
  await overEverything(page);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Unlock" }).click();
  await surface(page).waitFor({ state: "detached", timeout: 10_000 });
  assert.deepEqual(problems, []);
});

test("the introduction's steps opened while locked ask nothing under the surface; after the unlock they wait for the assistant to start, then read: Connect your AI shows the AI signed in, signing in starts", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  Object.assign(door.signIns.find((s) => s.harness === "codex")!, { state: "present", kind: "subscription", provider: "openai" });
  for (const [at, shows] of [["#/welcome/ai", page.getByText("ChatGPT is connected")], ["#/welcome/sign-in/claude-code", page.getByRole("button", { name: "Copy link" })]] as const) {
    door.restart();
    await surface(page).waitFor({ timeout: 10_000 });
    const from = door.requests.length;
    await page.evaluate((at) => void (location.hash = at), at);
    await page.waitForTimeout(1_500);
    assert.deepEqual(door.requests.slice(from).filter((r) => r.includes("/assistant/")), [], "nothing asked of the assistant engine while locked");
    door.flags.assistantDown = true;
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByRole("button", { name: "Unlock" }).click();
    await surface(page).waitFor({ state: "detached", timeout: 10_000 });
    await page.getByRole("status").getByText("One moment. Your assistant is starting again…").waitFor();
    await page.waitForTimeout(1_500);
    door.flags.assistantDown = false;
    await shows.waitFor({ timeout: 10_000 });
    assert.equal(new URL(page.url()).hash, at);
  }
  assert.deepEqual(problems, []);
});

const stepAsks = (requests: string[]) => requests.filter((r) => r.includes("/assistant/") && r !== "POST /assistant/canvas.list");

test("a page opened on the introduction's steps while locked asks nothing of the assistant engine before the unlock, also before it knows it is locked", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  Object.assign(door.signIns.find((s) => s.harness === "codex")!, { state: "present", kind: "subscription", provider: "openai" });
  for (const [at, shows] of [["#/welcome/ai", page.getByText("ChatGPT is connected")], ["#/welcome/sign-in/claude-code", page.getByRole("button", { name: "Copy link" })]] as const) {
    await page.goto("about:blank");
    door.restart();
    const from = door.requests.length;
    await page.goto(`${door.address}/${at}`);
    await surface(page).waitFor();
    await page.waitForTimeout(1_500);
    assert.deepEqual(stepAsks(door.requests.slice(from)), [], `${at}: nothing asked while locked`);
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.keyboard.press("Enter");
    await surface(page).waitFor({ state: "detached", timeout: 10_000 });
    await shows.waitFor({ timeout: 10_000 });
  }
  assert.deepEqual(problems, []);
});

test("unlocked, an assistant engine that has not started after 90 seconds: the step says so with Try again, which waits once more; locked again meanwhile, the wait stops asking", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  Object.assign(door.signIns.find((s) => s.harness === "codex")!, { state: "present", kind: "subscription", provider: "openai" });
  await page.clock.install();
  door.restart();
  await surface(page).waitFor({ timeout: 10_000 });
  await page.evaluate(() => void (location.hash = "#/welcome/ai"));
  door.flags.assistantDown = true;
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Unlock" }).click();
  await surface(page).waitFor({ state: "detached", timeout: 10_000 });
  const status = page.locator(".pairing").getByRole("status");
  await status.getByText("One moment. Your assistant is starting again…").waitFor();
  door.restart();
  await surface(page).waitFor({ timeout: 10_000 });
  await page.waitForTimeout(1_500);
  const lockedAt = door.requests.length;
  await page.waitForTimeout(2_500);
  assert.deepEqual(door.requests.slice(lockedAt).filter((r) => r !== "GET /supervisor/state"), [], "the wait stopped asking");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Unlock" }).click();
  await surface(page).waitFor({ state: "detached", timeout: 10_000 });
  await status.getByText("One moment. Your assistant is starting again…").waitFor();
  await page.clock.fastForward(91_000);
  await status.getByText("Your assistant has not started again yet.").waitFor();
  assert.equal(await page.getByText("ChatGPT is connected").count(), 0, "the step does not open on failed reads");
  assert.equal(await page.getByRole("button", { name: "Open my canvas" }).count(), 0);
  await shot(page, "e5-10-intro-late-en");
  door.flags.assistantDown = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await page.getByText("ChatGPT is connected").waitFor({ timeout: 10_000 });
  assert.deepEqual(problems, []);
});

test("a sign-in under way in the introduction when the home server locks: no cancel is sent; after the unlock signing in starts again", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await page.evaluate(() => void (location.hash = "#/welcome/sign-in/claude-code"));
  await page.getByRole("button", { name: "Copy link" }).waitFor();
  const from = door.requests.length;
  door.restart();
  await surface(page).waitFor({ timeout: 10_000 });
  await page.waitForTimeout(3_000);
  assert.deepEqual(door.requests.slice(from).filter((r) => r.includes("sign-in.cancel")), [], "no cancel sent");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Unlock" }).click();
  await surface(page).waitFor({ state: "detached", timeout: 10_000 });
  await page.getByRole("button", { name: "Copy link" }).waitFor({ timeout: 10_000 });
  assert.deepEqual(problems, []);
});

test("a typed password stays while the app draws again around the surface (a change of language)",{ timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.restart();
  await surface(page).waitFor({ timeout: 10_000 });
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.evaluate(() => {
    localStorage.setItem("yourcanvas-language", "nl");
    window.dispatchEvent(new Event("yourcanvas-language"));
  });
  await surface(page, "Thuis is op slot").waitFor();
  assert.equal(await page.getByLabel("Wachtwoord", { exact: true }).inputValue(), PASSWORD);
  await page.keyboard.press("Enter");
  await surface(page, "Thuis is op slot").waitFor({ state: "detached", timeout: 10_000 });
  assert.deepEqual(problems, []);
});

test("unlocked elsewhere (another device, or on the home server), the surface lets go by itself", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.restart();
  await surface(page).waitFor({ timeout: 10_000 });
  door.encryption.state.locked = false;
  await surface(page).waitFor({ state: "detached", timeout: 10_000 });
  await onCanvas(page);
  assert.deepEqual(problems, []);
});

test("in Dutch: Thuis is op slot, a wrong password, the recovery phrase", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, "nl");
  door.restart();
  const locked = surface(page, "Thuis is op slot");
  await locked.getByText("Your Canvas thuis is herstart. Typ je wachtwoord om het te ontgrendelen. Taken wachten tot dan.").waitFor({ timeout: 10_000 });
  await shot(page, "e5-01-locked-nl");
  await page.getByLabel("Wachtwoord", { exact: true }).fill("fout");
  await page.getByRole("button", { name: "Ontgrendelen" }).click();
  await locked.getByText("Dat wachtwoord klopt niet.").waitFor();
  await shot(page, "e5-02-wrong-nl");
  door.encryption.state.wrong = 5;
  door.encryption.state.until = Date.now() + 30_000;
  await page.getByRole("button", { name: "Ontgrendelen" }).click();
  await locked.getByText(/^Te veel pogingen\. Probeer het over \d+ seconden opnieuw\.$/).first().waitFor();
  await shot(page, "e5-05-brake-nl");
  await page.getByRole("button", { name: "Gebruik je herstelzin" }).click();
  const words = surface(page, "Typ je 12 woorden");
  await words.getByLabel("Woord 1", { exact: true }).fill("haven");
  await words.getByRole("button", { name: "Verder" }).click();
  await words.getByText("Typ alle 12 woorden.").waitFor();
  await words.getByLabel("Woord 1", { exact: true }).fill("harbor velvet orbit canyon lemon puzzle medow ticket saddle mirror drift emerge");
  await words.getByRole("button", { name: "Verder" }).click();
  await words.getByText("Woord 7 staat niet in de lijst.").waitFor();
  await shot(page, "e5-07-phrase-word-wrong-nl");
  await words.getByLabel("Woord 7").fill("meadow");
  await words.getByRole("button", { name: "Verder" }).click();
  await surface(page, "Kies een nieuw wachtwoord").getByText("Een paar woorden die je onthoudt is goed. Langer is veiliger.").waitFor();
  await shot(page, "e5-08-new-password-nl");
  assert.deepEqual(problems, []);
});

test("the surface follows the look this device keeps: Dark, Paper, Tinted, Paper in Glass, and the computer's light or dark, live; solid, every word and edge at AA", { timeout: 180_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.restart();
  const looks = [
    ["dark", "light", "rgb(22, 26, 36)"],
    ["paper", "dark", "rgb(251, 250, 246)"],
    ["glass", "dark", "rgb(251, 250, 246)"],
    ["tinted", "light", "rgb(58, 44, 56)"],
    ["computer", "light", "rgb(251, 250, 246)"],
    ["computer", "dark", "rgb(22, 26, 36)"],
  ] as const;
  for (const [look, scheme, solid] of looks) {
    const name = look === "computer" ? `computer-${scheme}` : look;
    await page.emulateMedia({ colorScheme: scheme });
    await page.evaluate((l) => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: l, tint: "wall" })), look);
    await page.reload();
    await surface(page).waitFor();
    const bg = await page.locator(".yc-locked").evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(bg, solid, `${name}: solid, in its look`);
    await overEverything(page);
    await page.getByLabel("Password", { exact: true }).fill("wrong");
    await page.getByRole("button", { name: "Unlock" }).click();
    await surface(page).getByText("That password is not right.").waitFor();
    door.encryption.state.wrong = 0;
    await page.waitForTimeout(300);
    const m = await measure(page, ".yc-locked");
    assert.deepEqual(m.failures, [], `${name}: ${m.text.ratio.toFixed(2)} ${m.text.what}; ${m.edge.ratio.toFixed(2)} ${m.edge.what}`);
    await shot(page, `l2-locked-${name}`);
    await page.getByRole("button", { name: "Use your recovery phrase" }).click();
    await surface(page, "Type your 12 words").waitFor();
    await page.waitForTimeout(300);
    const w = await measure(page, ".yc-locked");
    assert.deepEqual(w.failures, [], `${name}, the words: ${w.text.ratio.toFixed(2)} ${w.text.what}; ${w.edge.ratio.toFixed(2)} ${w.edge.what}`);
  }
  await page.emulateMedia({ colorScheme: "light" });
  await until(async () => (await page.locator(".yc-locked").evaluate((el) => getComputedStyle(el).backgroundColor)) === "rgb(251, 250, 246)");
  await page.evaluate(() => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: "tinted", tint: "#24423a" })));
  await page.reload();
  await surface(page).waitFor();
  assert.equal(await page.locator(".yc-locked").evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(36, 66, 58)");
  assert.deepEqual(problems, []);
});
