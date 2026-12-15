import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type Locator } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { testDir } from "../support/dir.ts";
import { introDone, pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { until } from "../support/dir.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";

const DARK = "rgb(22, 26, 36)";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function open(t: TestContext, o: { query?: string; lang?: "en" | "nl"; look?: string; viewport?: { width: number; height: number }; reducedMotion?: "reduce" } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: o.viewport ?? { width: 1440, height: 900 }, reducedMotion: o.reducedMotion ?? "no-preference" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await introDone(page);
  await page.addInitScript((s) => {
    if (s.lang) localStorage.setItem("yourcanvas-language", s.lang);
    if (s.look) localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: s.look, tint: "wall" }));
  }, { lang: o.lang, look: o.look });
  const visit = async (account: string) => {
    await page.goto(`${door.address}/client/demo.html?${o.query ?? ""}#/sources/${account}`);
    await page.getByRole("button", { name: o.lang === "nl" ? /inloggen$/i : /^Sign in/ }).last().click();
  };
  return { page, problems, visit };
}

const strip = (w: Locator) => w.locator(".yc-signin-said");
const host = (w: Locator) => w.locator(".yc-signin-url .host");
const lock = (w: Locator) => w.locator(".yc-signin-url .lock");
const site = (w: Locator) => w.locator(".stand-in-site");

async function name(w: Locator, value: string) {
  await site(w).getByLabel("Email or username").fill(value);
  await site(w).getByRole("button", { name: "Next" }).click();
}

test("the states in order: opening, open with both fills, the host as the page moves, checking, signed in, Done", { timeout: 60_000 }, async (t) => {
  const { page, problems, visit } = await open(t);
  await visit("acc-gmail");
  const w = page.getByRole("dialog", { name: "Sign in as anna.devries@gmail.com" });
  await w.waitFor();
  assert.equal(await w.evaluate((el) => el.matches(":modal")), true, "a modal: the page behind it is out of reach");
  assert.equal(await strip(w).textContent(), "Opening Gmail…");
  assert.equal(await host(w).textContent(), "Gmail");
  assert.equal(await w.getByRole("button", { name: "I'm signed in" }).isDisabled(), true);
  assert.equal(await w.getByRole("button", { name: /^Fill/ }).count(), 0);
  assert.equal(await w.getByRole("button", { name: /^(Keyboard|Paste)$/ }).count(), 0, "a computer has its own keyboard and Cmd+V");

  await strip(w).getByText("All Your Canvas sees is that you're signed in, not what you type.").waitFor();
  await host(w).getByText("signin.example.com").waitFor();
  assert.equal(await lock(w).count(), 1, "https: the lock");
  assert.equal(await w.locator(".yc-signin-url small").count(), 0, "no note in the pill (the owner, 24 November 2026)");
  assert.equal(await w.getByRole("button", { name: "I'm signed in" }).isEnabled(), true);
  await site(w).getByLabel("Email or username").click();
  await w.getByRole("button", { name: "Fill username" }).click();
  await page.waitForFunction(() => (document.querySelector("#si-name") as HTMLInputElement | null)?.value === "anna.devries@gmail.com");
  await page.waitForFunction(() => document.activeElement?.id === "si-name");
  await site(w).getByRole("button", { name: "Next" }).click();
  await host(w).getByText("auth.example.net").waitFor();
  await w.getByRole("button", { name: "Fill password" }).click();
  await w.getByRole("button", { name: "Fill password" }).waitFor({ state: "detached" });
  assert.equal(await w.getByRole("button", { name: "Fill username" }).count(), 1, "the password once; the username stays");
  await site(w).getByRole("button", { name: "Sign in" }).click();
  await host(w).getByText("www.example.com").waitFor();

  await w.getByRole("button", { name: "I'm signed in" }).click();
  await strip(w).getByText("Checking if you're signed in…").waitFor();
  assert.equal(await w.getByRole("button", { name: "I'm signed in" }).isDisabled(), true);
  assert.equal(await w.locator(".yc-signin-strip button:enabled").count(), 0, "no button enabled while it checks");
  assert.equal(await w.locator(".yc-signin-view").isVisible(), false, "the engine's checking browser stays out of sight");
  assert.equal(await w.locator(".yc-signin-view.yce-view").count(), 1, "the view keeps the class the stream gave it");
  assert.equal(await site(w).isVisible(), false);
  assert.equal(await w.locator(".yc-signin-site").getByText("Checking your sign-in", { exact: true }).isVisible(), true);
  await strip(w).getByText("You're signed in as anna.devries@gmail.com.").waitFor();
  assert.equal(await site(w).isVisible(), false, "the site's area shows nothing of the site");
  const done = w.getByRole("button", { name: "Done" });
  assert.equal(await done.evaluate((el) => el === document.activeElement), true, "Done has the focus");
  await page.keyboard.press("Enter");
  await w.waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Sign in again", "the focus is given back");
  assert.deepEqual(problems, []);
});

test("without a saved login no fill is offered; another account is refused by the engine's code, in the client's words, as an alert, with Close", { timeout: 60_000 }, async (t) => {
  const { page, problems, visit } = await open(t);
  await visit("acc-reddit");
  const w = page.getByRole("dialog", { name: "Sign in as u/annadv" });
  await strip(w).getByText("All Your Canvas sees is that you're signed in, not what you type.").waitFor();
  assert.equal(await w.getByRole("button", { name: /^Fill/ }).count(), 0, "nothing saved, nothing to fill");
  await name(w, "u/someone-else");
  await site(w).getByLabel("Password").fill("whatever");
  await site(w).getByRole("button", { name: "Sign in" }).click();
  await host(w).getByText("www.example.com").waitFor();
  await w.getByRole("button", { name: "I'm signed in" }).click();
  const alert = w.getByRole("alert");
  await alert.getByText("The site shows another account than u/annadv. Sign in with u/annadv.").waitFor();
  assert.equal(await alert.evaluate((el) => getComputedStyle(el).color), "rgb(255, 155, 138)", "the problem colour");
  await w.getByRole("button", { name: "Close", exact: true }).click();
  await w.waitFor({ state: "detached" });
  assert.deepEqual(problems, []);
});

test("an empty paste is a passing note; the close button and Escape both cancel the sign-in, the focus kept inside meanwhile", { timeout: 60_000 }, async (t) => {
  const { page, problems, visit } = await open(t, { reducedMotion: "reduce" });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await visit("acc-x");
  const w = page.getByRole("dialog", { name: "Sign in as @annadevries" });
  await strip(w).getByText("All Your Canvas sees is that you're signed in, not what you type.").waitFor();
  await page.evaluate(() => navigator.clipboard.writeText(""));
  await page.keyboard.press("ControlOrMeta+V");
  await strip(w).getByText("Nothing to paste. Copy some text first.").waitFor();
  await strip(w).getByText("All Your Canvas sees is that you're signed in, not what you type.").waitFor({ timeout: 8000 });
  await page.evaluate(() => navigator.clipboard.writeText("@annadevries"));
  await page.keyboard.press("ControlOrMeta+V");
  await page.waitForFunction(() => (document.querySelector("#si-name") as HTMLInputElement | null)?.value === "@annadevries");

  for (let i = 0; i < 8; i++) {
    await page.keyboard.press("Tab");
    assert.equal(await page.evaluate(() => !!document.activeElement?.closest(".yc-signin") || document.activeElement === document.body), true, "focus inside the window");
  }
  await w.getByRole("button", { name: "I'm signed in" }).focus();
  await page.keyboard.press("Escape");
  await w.waitFor({ state: "detached" });
  await page.getByRole("button", { name: /^Sign in/ }).last().click();
  await strip(w).getByText("All Your Canvas sees is that you're signed in, not what you type.").waitFor();
  const x = w.getByRole("button", { name: "Close window" });
  assert.equal(await x.getAttribute("title"), "Close window");
  await x.click();
  await w.waitFor({ state: "detached" });
  await page.getByRole("button", { name: /^Sign in/ }).last().click();
  await strip(w).getByText("All Your Canvas sees is that you're signed in, not what you type.").waitFor();
  assert.deepEqual(problems, []);
});

test("closed while it opens, the sign-in is cancelled all the same: the next one starts", { timeout: 60_000 }, async (t) => {
  const { page, problems, visit } = await open(t);
  await visit("acc-reddit");
  const w = page.getByRole("dialog", { name: "Sign in as u/annadv" });
  await w.getByRole("button", { name: "Close window" }).click();
  await w.waitFor({ state: "detached" });
  await page.waitForTimeout(1500);
  await page.getByRole("button", { name: /^Sign in/ }).last().click();
  await strip(w).getByText("All Your Canvas sees is that you're signed in, not what you type.").waitFor();
  assert.deepEqual(problems, []);
});

test("a page that is not https: the host without the lock", { timeout: 60_000 }, async (t) => {
  const { page, visit } = await open(t, { query: "signin=http" });
  await visit("acc-reddit");
  const w = page.getByRole("dialog", { name: "Sign in as u/annadv" });
  await host(w).getByText("signin.example.com").waitFor();
  assert.equal(await lock(w).count(), 0);
  await name(w, "u/annadv");
  await host(w).getByText("auth.example.net").waitFor();
  await lock(w).waitFor();
});

test("the window's size: the display's ratio, as large as fits with 24px around it, centred", { timeout: 60_000 }, async (t) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 1280, height: 800 }, { width: 1680, height: 1050 }]) {
    const { page, visit } = await open(t, { viewport, reducedMotion: "reduce" });
    await visit("acc-gmail");
    const w = page.getByRole("dialog", { name: /^Sign in as/ });
    await strip(w).getByText("All Your Canvas sees is that you're signed in, not what you type.").waitFor();
    const box = (await w.boundingBox())!;
    const area = (await w.locator(".yc-signin-site").boundingBox())!;
    const bar = (await w.locator(".yc-signin-chrome").boundingBox())!;
    const bottom = (await w.locator(".yc-signin-strip").boundingBox())!;
    assert.equal(bar.height, 56, "the bar");
    assert.equal(bottom.height, 64, "the strip");
    assert.ok(Math.abs(area.width / area.height - 1280 / 900) < 0.01, `the display's ratio at ${viewport.width}`);
    assert.ok(box.height <= viewport.height - 48 + 1 && box.width <= viewport.width - 48, `24px around it at ${viewport.width}`);
    assert.ok(box.height >= viewport.height - 48 - 3, `as large as fits at ${viewport.width}: ${box.height}`);
    assert.ok(Math.abs(box.x + box.width / 2 - viewport.width / 2) < 2 && Math.abs(box.y + box.height / 2 - viewport.height / 2) < 2, "centred");
    if (viewport.width === 1440) assert.deepEqual([Math.round(box.width), Math.round(box.height)], [1041, 851], "about 1040 by 850");
  }
});

test("in Dutch: the window's words in the chosen language", { timeout: 60_000 }, async (t) => {
  const { page, visit } = await open(t, { lang: "nl" });
  await visit("acc-gmail");
  const w = page.getByRole("dialog", { name: "Inloggen als anna.devries@gmail.com" });
  await strip(w).getByText("Wat je typt, ziet Your Canvas niet. Alleen dat je bent ingelogd.").waitFor();
  for (const name of ["Venster sluiten", "Gebruikersnaam invullen", "Wachtwoord invullen", "Ik ben ingelogd"]) await w.getByRole("button", { name }).waitFor();
});

test("the bar and the strip are the same solid dark in all four looks, never see-through", { timeout: 90_000 }, async (t) => {
  const seen: string[] = [];
  for (const look of ["dark", "paper", "glass", "tinted"]) {
    const { page, visit } = await open(t, { look, reducedMotion: "reduce" });
    await visit("acc-gmail");
    const w = page.getByRole("dialog", { name: /^Sign in as/ });
    await strip(w).getByText("All Your Canvas sees is that you're signed in, not what you type.").waitFor();
    const paint = await w.evaluate((el) => {
      const of = (sel: string) => {
        const s = getComputedStyle(el.querySelector(sel)!);
        return [s.backgroundColor, s.color, s.opacity, s.backdropFilter].join(" / ");
      };
      return [of(".yc-signin-chrome"), of(".yc-signin-strip"), of(".yc-signin-url"), of(".yc-signin-strip .yc-btn"), of(".yc-signin-fill"),
        getComputedStyle(el).backgroundColor, getComputedStyle(el).opacity].join(" | ");
    });
    assert.ok(paint.startsWith(`${DARK} / rgb(255, 255, 255) / 1 / none | ${DARK} / rgba(255, 255, 255, 0.86) / 1 / none`), `${look}: ${paint}`);
    assert.match(paint, /\| rgb\(255, 255, 255\) \/ rgb\(28, 27, 24\) \/ 1 \/ none \|/, `${look}: the light button stays white with ink`);
    seen.push(paint);
    assert.match((await page.locator(".yc-shell").getAttribute("data-look")) ?? "", new RegExp(look), `in ${look}`);
  }
  assert.equal(new Set(seen).size, 1, "the same in every look");
});

test("on a phone: Keyboard opens the phone's keyboard and every key reaches the page, taps on the page keep it; Paste sends the clipboard, or a field of its own takes the phone's Paste", { timeout: 90_000 }, async (t) => {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const phone = { width: 390, height: 844 };
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: phone, isMobile: true, hasTouch: true, deviceScaleFactor: 2, reducedMotion: "reduce" });
  t.after(() => context.close());
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await introDone(page);
  await pairFromLink(page, door.pairingLink());
  await page.goto(`${door.address}/#/sources/acc-1`);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const w = page.getByRole("dialog", { name: "Sign in as anna@webmail.test" });
  await strip(w).getByText("All Your Canvas sees is that you're signed in, not what you type.").waitFor();
  const display = () => door.engine.display()?.text;

  const keyboard = w.getByRole("button", { name: "Keyboard" });
  const paste = w.getByRole("button", { name: "Paste" });
  const site = (await w.locator(".yc-signin-site").boundingBox())!;
  for (const button of [keyboard, paste]) {
    const box = (await button.boundingBox())!;
    assert.ok(box.y >= site.y + site.height && box.y + box.height <= phone.height && box.x >= 0 && box.x + box.width <= phone.width, `under the page, on the screen: ${JSON.stringify(box)}`);
    assert.ok(box.height >= 44, "a finger's size");
  }
  await shot(page, "sign-in-phone");

  const field = () => page.evaluate(() => document.activeElement?.className);
  await keyboard.tap();
  assert.equal(await field(), "keys", "the hidden field has the focus, so the phone's keyboard opens");
  await page.keyboard.type("anna@webmail.tesx");
  await page.keyboard.press("Backspace");
  await page.keyboard.insertText("t");
  await page.keyboard.press("Tab");
  await w.locator(".yc-signin-view canvas").tap({ position: { x: 100, y: 100 } });
  assert.equal(await field(), "keys", "a tap on the page keeps the keyboard");
  // A phone's keyboard sends text without key codes, Backspace as a change of the field's text.
  await page.keyboard.insertText("wachtwoord 2");
  await page.evaluate(() => {
    const keys = document.activeElement as HTMLInputElement;
    keys.value = keys.value.slice(0, -1);
    keys.dispatchEvent(new InputEvent("input", { inputType: "deleteContentBackward" }));
  });
  await page.keyboard.insertText("1€");
  await page.keyboard.press("Enter");
  await until(() => display() === "anna@webmail.test\twachtwoord 1€\n");
  await shot(page, "sign-in-phone-typed");

  await page.evaluate(() => navigator.clipboard.writeText("from the clipboard"));
  await paste.tap();
  await until(() => display()!.endsWith("\nfrom the clipboard"));
  assert.equal(await field(), "keys", "Paste keeps the keyboard up");

  await page.evaluate(() => Object.defineProperty(navigator.clipboard, "readText", { value: () => Promise.reject(new DOMException("Refused", "NotAllowedError")) }));
  await paste.tap();
  const own = w.getByRole("textbox", { name: "Paste here" }).or(w.getByLabel("Paste here"));
  await own.waitFor();
  await strip(w).getByText("Touch and hold the field, then tap Paste.").waitFor();
  await shot(page, "sign-in-phone-paste-here");
  await own.evaluate((el) => {
    const data = new DataTransfer();
    data.setData("text/plain", " and its own field");
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  await until(() => display()!.endsWith("from the clipboard and its own field"));
  await paste.waitFor();
  await strip(w).getByText("All Your Canvas sees is that you're signed in, not what you type.").waitFor();
  assert.deepEqual(problems, []);
});
