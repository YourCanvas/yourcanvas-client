import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { measure } from "../support/contrast.ts";
import { testDir, until } from "../support/dir.ts";
import { withIdeas } from "../support/ideas.ts";
import { onCanvas, pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const SOLID = /^rgb\(/;
const PASSWORD = "four calm words here";

async function setUp(t: TestContext, { lang = "en", on = false, here = true }: { lang?: "en" | "nl"; on?: boolean; here?: boolean } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  door.flags.assistantRunning = true;
  door.encryption.state.stepMs = 300;
  withIdeas(door);
  if (on) door.encryption.turnOn(PASSWORD);
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", reducedMotion: "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  const console: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => console.push(m.text()));
  await pairFromLink(page, door.pairingLink());
  if (here) door.thisMachine.add(door.devices.at(-1)!.id);
  if (lang === "nl") await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
  await page.reload();
  await onCanvas(page);
  await page.evaluate(() => void (location.hash = "#/settings/security"));
  await page.getByRole("heading", { level: 1, name: lang === "nl" ? "Beveiliging" : "Security" }).waitFor();
  return { door, page, problems, console };
}

const dialog = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
const settings = (page: Page) => page.getByRole("dialog", { name: /^(Settings|Instellingen)$/ });

async function nowhere(page: Page, console: string[], secrets: string[]) {
  const kept = await page.evaluate(() => [location.href, document.cookie, JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage })].join("\n"));
  for (const secret of secrets) {
    assert.ok(!kept.includes(secret), "not in the address or the page's storage");
    assert.ok(!console.some((l) => l.includes(secret)), "not in the console");
  }
}

async function turnOn(page: Page, door: StandInFrontDoor, w = { on: "Turn on", password: "Password", repeat: "Repeat password", go: "Continue", wrote: "I wrote them down", now: "Encrypt now", phrase: "Your recovery phrase" }, shots?: string) {
  await page.getByRole("button", { name: w.on }).click();
  const choose = page.locator("dialog[open].enc");
  await choose.getByLabel(w.password, { exact: true }).fill(PASSWORD);
  await choose.getByLabel(w.repeat, { exact: true }).fill(PASSWORD);
  await choose.getByRole("button", { name: w.go }).click();
  await dialog(page, w.phrase).waitFor();
  const { phrase, ask } = door.encryption.state.pending!;
  if (shots) await shot(page, `${shots}-phrase`);
  await page.getByRole("button", { name: w.wrote }).click();
  const check = page.locator("dialog[open].enc");
  await check.locator(".enc-word").nth(0).fill(phrase[ask[0] - 1]!);
  await check.locator(".enc-word").nth(1).fill(phrase[ask[1] - 1]!);
  if (shots) await shot(page, `${shots}-check`);
  await check.getByRole("button", { name: w.now }).click();
  return phrase;
}

test("turning it on: a password twice, the 12 words once, two of them typed back, the progress; then the row says on and what is not encrypted yet", { timeout: 120_000 }, async (t) => {
  const { door, page, problems, console } = await setUp(t);
  const sheet = settings(page);
  await sheet.getByText("Encrypt your sign-ins", { exact: true }).waitFor();
  assert.equal(await sheet.locator(".s-stat .s-chip").textContent(), "Off");
  assert.equal(await sheet.locator(".s-stat .s-sub").count(), 0, "off: no line under it");
  assert.equal(await sheet.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: /^Security/ }).textContent(), "SecurityOff");
  await shot(page, "e4-01-off-en");

  await page.getByRole("button", { name: "Turn on" }).click();
  const choose = dialog(page, "Choose a password");
  await choose.waitFor();
  assert.match(await choose.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID, "a trusted surface: solid");
  assert.equal(await choose.evaluate((el) => el.classList.contains("yc-trusted")), true);
  await choose.getByText("You type it once after each restart of your home, never for an approval.", { exact: false }).waitFor();
  await choose.getByText("Your site sessions (as in any browser), canvases, tasks and log stay unencrypted.").waitFor();
  assert.equal(await choose.getByText("can't keep this password itself", { exact: false }).count(), 0, "the home server is this computer");
  assert.equal(await choose.getByRole("checkbox").count(), 0, "no Remember on this device yet");
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("type")), "password", "the focus in the first field");
  await shot(page, "e4-02-password-en");
  await choose.getByRole("button", { name: "Continue" }).click();
  await choose.getByText("A password cannot be empty.").waitFor();
  await choose.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await choose.getByLabel("Repeat password").fill("four calm words hear");
  await choose.getByRole("button", { name: "Continue" }).click();
  await choose.getByText("The two passwords are not the same.").waitFor();
  await shot(page, "e4-03-password-differ-en");
  assert.equal(door.encryption.state.pending, undefined, "nothing sent yet");

  await choose.getByLabel("Repeat password").fill(PASSWORD);
  await choose.getByRole("button", { name: "Continue" }).click();
  const phraseSurface = dialog(page, "Your recovery phrase");
  await phraseSurface.waitFor();
  const { phrase, ask } = door.encryption.state.pending!;
  assert.deepEqual(await phraseSurface.locator(".enc-words li").evaluateAll((li) => li.map((x) => x.lastChild?.textContent)), phrase);
  await phraseSurface.getByText("You only see them now.", { exact: false }).waitFor();
  await shot(page, "e4-04-phrase-en");
  assert.equal(door.encryption.lock(), "off", "nothing changed yet");

  await page.getByRole("button", { name: "I wrote them down" }).click();
  const check = dialog(page, `Type word ${ask[0]} and word ${ask[1]}`);
  await check.waitFor();
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  assert.equal(await check.getByRole("alert").count(), 0, "no word is wrong before one is typed");
  assert.equal(await check.locator("[aria-invalid]").count(), 0);
  await check.getByLabel(`Word ${ask[0]}`).fill("medow");
  await check.getByLabel(`Word ${ask[1]}`).fill(phrase[ask[1] - 1]!);
  await check.getByRole("button", { name: "Encrypt now" }).click();
  await check.getByText(`Word ${ask[0]} is not right. Look at your paper again.`).waitFor();
  assert.equal(await check.getByLabel(`Word ${ask[0]}`).getAttribute("aria-invalid"), "true");
  await shot(page, "e4-05-check-wrong-en");
  assert.ok(door.encryption.state.pending, "the phrase still waits: nothing was sent");
  await check.getByLabel(`Word ${ask[0]}`).fill(` ${phrase[ask[0] - 1]!.toUpperCase()} `);
  await check.getByRole("button", { name: "Encrypt now" }).click();

  const busy = dialog(page, "Encrypting.");
  await busy.getByText("Tasks wait until this is done. Keep your home on.").waitFor();
  await busy.getByText(/^\d of 3$/).waitFor();
  await shot(page, "e4-06-encrypting-en");
  const done = dialog(page, "Encryption is on.");
  await done.waitFor({ timeout: 10_000 });
  await shot(page, "e4-07-done-en");
  await done.getByRole("button", { name: "Done" }).click();
  await sheet.getByRole("heading", { name: /^Your sign-ins are encrypted/ }).waitFor();
  await sheet.locator(".s-stat .s-sub").getByText("Your conversations, instructions and memory too. After a restart, your home stays locked until you type your password.", { exact: true }).waitFor();
  assert.equal(await sheet.locator(".s-stat .s-chip").textContent(), "On");
  await sheet.locator(".s-note").getByText("Your site sessions (as in any browser), canvases, tasks and log stay unencrypted.").waitFor();
  for (const name of ["Change password", "New recovery phrase", "Turn off"]) await sheet.getByRole("button", { name }).waitFor();
  await until(async () => (await sheet.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: /^Security/ }).textContent()) === "SecurityOn");
  await shot(page, "e4-08-on-en");
  assert.equal(door.encryption.lock(), "unlocked");
  assert.ok(door.engine.seen.some((s) => s.method === "POST" && s.url === "/supervisor/encryption/confirm" && s.device), "signed by this device");

  assert.ok(!(await page.evaluate(() => document.body.innerText)).includes(phrase.join("")), "the phrase is not on the page any more");
  assert.equal(await page.locator(".enc-words").count(), 0);
  await nowhere(page, console, [PASSWORD, phrase.join(" ")]);
  assert.deepEqual(problems, []);
});

test("turning it off: a wrong password said, then the brake's wait counted down with the field shut; the right one turns it off", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, console } = await setUp(t, { on: true });
  const sheet = settings(page);
  await sheet.getByRole("button", { name: "Turn off" }).click();
  const off = dialog(page, "Turn off encryption?");
  await off.getByText("Your sign-ins and conversations will be stored unencrypted again. Type your password.").waitFor();
  await shot(page, "e4-09-turn-off-en");
  door.encryption.state.wrong = 4;
  door.encryption.state.firstWaitS = 3;
  const field = off.getByLabel("Password", { exact: true });
  await field.fill("not my password");
  await off.getByRole("button", { name: "Turn off" }).click();
  await off.getByText("That password is not right.").waitFor();
  await shot(page, "e4-10-turn-off-wrong-en");
  await field.fill("not it either");
  await off.getByRole("button", { name: "Turn off" }).click();
  await off.getByText(/^Too many tries\. Try again in [23] seconds\.$/).first().waitFor();
  assert.equal(await off.getByRole("alert").textContent(), "Too many tries. Try again in 3 seconds.");
  assert.equal(await field.isDisabled(), true);
  assert.equal(await off.getByRole("button", { name: "Turn off" }).isDisabled(), true);
  await shot(page, "e4-11-turn-off-brake-en");
  await off.getByText("Too many tries. Try again in 1 second.").waitFor({ timeout: 4_000 });
  assert.equal(await off.getByRole("alert").textContent(), "Too many tries. Try again in 3 seconds.", "not told again each second");
  await until(async () => !(await field.isDisabled()), 3_000);
  await field.fill(PASSWORD);
  await off.getByRole("button", { name: "Turn off" }).click();
  await dialog(page, "Turning off encryption.").getByText(/^\d of 3$/).waitFor();
  await shot(page, "e4-12-turning-off-en");
  await sheet.getByText("Encrypt your sign-ins", { exact: true }).waitFor({ timeout: 10_000 });
  assert.equal(await sheet.locator(".s-stat .s-chip").textContent(), "Off");
  assert.equal(await page.locator("dialog[open].enc").count(), 0);
  assert.equal(door.encryption.lock(), "off");
  await nowhere(page, console, [PASSWORD]);
  assert.deepEqual(problems, []);
});

test("a new password with the current one; a new recovery phrase, shown once; a stop on the way says nothing was lost", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, console } = await setUp(t, { on: true });
  const sheet = settings(page);
  await sheet.getByRole("button", { name: "Change password" }).click();
  const change = dialog(page, "Change your password");
  await change.getByText("Your recovery phrase stays the same.").waitFor();
  await change.getByLabel("Your password now").fill("wrong");
  await change.getByLabel("New password", { exact: true }).fill("a new sentence");
  await change.getByLabel("Repeat the new password").fill("a new sentence");
  await change.getByRole("button", { name: "Change password" }).click();
  await change.getByText("That password is not right.").waitFor();
  await shot(page, "e4-13-change-wrong-en");
  await change.getByLabel("Your password now").fill(PASSWORD);
  await change.getByRole("button", { name: "Change password" }).click();
  await sheet.getByText("Your password is changed.").waitFor();
  assert.equal(door.encryption.state.password, "a new sentence");

  await sheet.getByRole("button", { name: "New recovery phrase" }).click();
  const ask = dialog(page, "A new recovery phrase");
  await ask.getByText("Your old recovery phrase stops working once the new one is made. Type your password.").waitFor();
  await shot(page, "e4-14-new-phrase-ask-en");
  await ask.getByLabel("Password", { exact: true }).fill("a new sentence");
  await ask.getByRole("button", { name: "Make a new phrase" }).click();
  const shown = dialog(page, "Your new recovery phrase");
  await shown.getByText("Your old recovery phrase no longer works.").waitFor();
  assert.deepEqual(await shown.locator(".enc-words li").evaluateAll((li) => li.map((x) => x.lastChild?.textContent)), door.encryption.state.phrase);
  await shot(page, "e4-15-new-phrase-en");
  await shown.getByRole("button", { name: "I wrote them down" }).click();
  assert.equal(await page.locator(".enc-words").count(), 0);

  door.encryption.state.stopWith = { code: "conversion stopped", turning: "off" };
  await sheet.getByRole("button", { name: "Turn off" }).click();
  await dialog(page, "Turn off encryption?").getByLabel("Password", { exact: true }).fill("a new sentence");
  await dialog(page, "Turn off encryption?").getByRole("button", { name: "Turn off" }).click();
  const stopped = dialog(page, "Turning off encryption.");
  await stopped.getByText("This stopped partway, but nothing was lost. Once your home restarts and you unlock it, it finishes by itself.").waitFor({ timeout: 10_000 });
  await stopped.getByText("Turning encryption off stopped on the way. Nothing was lost. Restart your home and unlock it to go on.").waitFor();
  await shot(page, "e4-16-stopped-en");
  await nowhere(page, console, [PASSWORD, "a new sentence", door.encryption.state.phrase.join(" ")]);
  assert.deepEqual(problems, []);
});

test("the line that the home server cannot keep the password shows only when it is another machine than this device", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await setUp(t, { here: false });
  await page.getByRole("button", { name: "Turn on" }).click();
  await dialog(page, "Choose a password").getByText("Your home can't keep this password itself. After a restart, it stays locked and tasks wait until you type it.").waitFor();
  await shot(page, "e4-17-password-other-machine-en");
  assert.deepEqual(problems, []);
});

test("in Dutch: Beveiliging, Versleutel je inloggegevens, and every surface of turning it on", { timeout: 120_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { lang: "nl" });
  const sheet = settings(page);
  await sheet.getByText("Versleutel je inloggegevens", { exact: true }).waitFor();
  assert.equal(await sheet.locator(".s-stat .s-chip").textContent(), "Uit");
  await shot(page, "e4-01-off-nl");
  await page.getByRole("button", { name: "Aanzetten" }).click();
  const choose = dialog(page, "Kies een wachtwoord");
  await choose.getByText("Je typt het één keer na elke herstart thuis, nooit voor een goedkeuring.", { exact: false }).waitFor();
  await choose.getByText("Je sessies op sites (net als in elke browser), je canvassen, taken en logboek blijven onversleuteld.").waitFor();
  await shot(page, "e4-02-password-nl");
  await choose.getByRole("button", { name: "Annuleren" }).click();
  await turnOn(page, door, { on: "Aanzetten", password: "Wachtwoord", repeat: "Herhaal wachtwoord", go: "Verder", wrote: "Ik heb ze opgeschreven", now: "Nu versleutelen", phrase: "Je herstelzin" }, "e4-nl");
  await dialog(page, "Bezig met versleutelen.").getByText(/^\d van 3$/).waitFor();
  await shot(page, "e4-06-encrypting-nl");
  await dialog(page, "Versleuteling staat aan.").getByRole("button", { name: "Klaar" }).click({ timeout: 10_000 });
  await sheet.getByRole("heading", { name: /^Je inloggegevens zijn versleuteld/ }).waitFor();
  for (const name of ["Wachtwoord wijzigen", "Nieuwe herstelzin", "Uitzetten"]) await sheet.getByRole("button", { name }).waitFor();
  await shot(page, "e4-08-on-nl");
  await sheet.getByRole("button", { name: "Uitzetten" }).click();
  await dialog(page, "Versleuteling uitzetten?").getByText("Je inloggegevens en gesprekken worden weer onversleuteld bewaard. Typ je wachtwoord.").waitFor();
  await dialog(page, "Versleuteling uitzetten?").getByLabel("Wachtwoord", { exact: true }).fill("fout");
  await dialog(page, "Versleuteling uitzetten?").getByRole("button", { name: "Uitzetten" }).click();
  await dialog(page, "Versleuteling uitzetten?").getByText("Dat wachtwoord klopt niet.").waitFor();
  await shot(page, "e4-10-turn-off-wrong-nl");
  assert.deepEqual(problems, []);
});

test("in every look the surfaces are solid, with every word and edge at AA; the part too", { timeout: 180_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { on: true });
  for (const look of ["dark", "paper", "glass", "tinted"]) {
    await page.evaluate((l) => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: l, tint: "wall" })), look);
    await page.reload();
    await page.getByRole("heading", { level: 1, name: "Security" }).waitFor();
    assert.equal(await page.locator(".yc-shell").getAttribute("data-look"), look);
    await page.waitForTimeout(300);
    const part = await measure(page, ".settings .view");
    assert.deepEqual(part.failures, [], `${look}, the part: ${part.text.ratio.toFixed(2)} ${part.text.what}; ${part.edge.ratio.toFixed(2)} ${part.edge.what}`);
    await shot(page, `e4-on-${look}`);

    await settings(page).getByRole("button", { name: "New recovery phrase" }).click();
    const ask = dialog(page, "A new recovery phrase");
    assert.match(await ask.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID, `${look}: solid`);
    await ask.getByLabel("Password", { exact: true }).fill("wrong");
    await ask.getByRole("button", { name: "Make a new phrase" }).click();
    await ask.getByText("That password is not right.").waitFor();
    door.encryption.state.wrong = 0;
    await page.waitForTimeout(300);
    let m = await measure(page, "dialog[open].enc");
    assert.deepEqual(m.failures, [], `${look}, a password asked: ${m.text.ratio.toFixed(2)} ${m.text.what}; ${m.edge.ratio.toFixed(2)} ${m.edge.what}`);
    await shot(page, `e4-ask-wrong-${look}`);
    await ask.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await ask.getByRole("button", { name: "Make a new phrase" }).click();
    const shown = dialog(page, "Your new recovery phrase");
    await shown.waitFor();
    assert.match(await shown.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID, `${look}: solid`);
    await page.waitForTimeout(300);
    m = await measure(page, "dialog[open].enc");
    assert.deepEqual(m.failures, [], `${look}, the phrase: ${m.text.ratio.toFixed(2)} ${m.text.what}; ${m.edge.ratio.toFixed(2)} ${m.edge.what}`);
    await shot(page, `e4-phrase-${look}`);
    await shown.getByRole("button", { name: "I wrote them down" }).click();

    await settings(page).getByRole("button", { name: "Turn off" }).click();
    const off = dialog(page, "Turn off encryption?");
    await off.getByLabel("Password", { exact: true }).waitFor();
    await page.waitForTimeout(300);
    m = await measure(page, "dialog[open].enc");
    assert.deepEqual(m.failures, [], `${look}, turning off: ${m.text.ratio.toFixed(2)} ${m.text.what}; ${m.edge.ratio.toFixed(2)} ${m.edge.what}`);
    await off.getByRole("button", { name: "Cancel" }).click();
  }
  assert.deepEqual(problems, []);
});
