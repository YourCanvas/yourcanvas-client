import assert from "node:assert/strict";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { deepTones, TINT_COLOURS } from "../../src/page/shell/look.ts";
import { pairProgram } from "../../src/program/paired.ts";
import { serveClient } from "../../src/program/serve.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { withIdeas } from "../support/ideas.ts";
import { introDone, onCanvas, openFromMenu, pairFromLink, settled } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { hold, rightClick } from "../support/widget-menu.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function setUp(t: TestContext, o: BrowserContextOptions = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const canvas = withIdeas(door);
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", ...o });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, door.pairingLink());
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor({ state: "attached" });
  return { door, page, problems, canvas };
}

const hash = (page: Page) => new URL(page.url()).hash;
const focused = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent?.trim() || document.activeElement?.className);
const look = (page: Page) => page.locator(".yc-shell").getAttribute("data-look");
const bg = (page: Page, selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).backgroundColor);
const bgImage = (page: Page, selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).backgroundImage);
const tintTop = (page: Page) => page.locator(".yc-shell").evaluate((el) => el.style.getPropertyValue("--yc-tint-top"));
const rgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;
const settings = (page: Page) => page.getByRole("dialog", { name: "Settings" });
const part = (page: Page, name: string | RegExp) => settings(page).getByRole("navigation", { name: "Settings" }).getByRole("link", { name });
const keepLook = (page: Page, l: object) => page.evaluate((l) => localStorage.setItem("yourcanvas-look", JSON.stringify(l)), l);

test("Settings opens as a sheet over the canvas, by keyboard; its parts with their values; Escape, its button and a click beside it close it, the focus back where it was", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await setUp(t);
  const link = page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: "Settings" });
  await link.focus();
  await page.keyboard.press("Enter");
  await settings(page).waitFor();
  assert.equal(hash(page), "#/settings");
  await settings(page).getByRole("heading", { name: "General", exact: true, level: 1 }).waitFor();
  assert.equal(await page.locator(".wall").evaluate((el) => el.classList.contains("soft")), false);
  assert.equal(await page.locator(".yc-shell .cv").evaluate((el) => (el as HTMLElement).inert), true);
  await until(() => page.evaluate(() => document.activeElement?.classList.contains("big-sheet") ?? false));
  await until(async () => (await part(page, /^Account/).textContent()) === "AccountNot signed in");
  await until(async () => (await part(page, /^Security/).textContent()) === "SecurityOff");
  assert.deepEqual(await settings(page).getByRole("navigation", { name: "Settings" }).getByRole("link").allTextContents(),
    ["GeneralEnglish", "AppearancePaper", "AssistantNot chosen", "Instructions & Memory", "Tasks0", "Home & devicesNot everything runs", "SecurityOff", "AccountNot signed in"]);
  assert.deepEqual(await settings(page).getByRole("navigation", { name: "Settings" }).getByRole("group").evaluateAll((gs) => gs.map((g) => [g.getAttribute("aria-labelledby") && document.getElementById(g.getAttribute("aria-labelledby")!)?.textContent,
    [...g.querySelectorAll("a > span:not(.ico)")].map((a) => a.textContent)])), [
    ["App", ["General", "Appearance"]], ["Assistant", ["Assistant", "Instructions & Memory", "Tasks"]], ["Home & account", ["Home & devices", "Security", "Account"]],
  ], "three labelled groups");
  assert.equal(await settings(page).locator(".srail a .ico svg").count(), 8);
  assert.equal(await settings(page).locator(".srail .en-mark").count(), 0, "nothing is marked as English");
  await page.keyboard.press("Tab");
  assert.equal(await focused(page), "GeneralEnglish");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await until(() => hash(page) === "#/settings/look");
  await settings(page).getByRole("heading", { name: "Appearance", exact: true, level: 1 }).waitFor();
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle), "none", "a focus ring shows");
  await page.keyboard.press("Escape");
  await until(async () => (await settings(page).count()) === 0);
  assert.equal(hash(page), "#/");
  await until(async () => (await focused(page)) === "Settings");

  await link.click();
  await settings(page).waitFor();
  await settings(page).getByRole("button", { name: "Close" }).click();
  await until(() => hash(page) === "#/");
  await until(async () => (await focused(page)) === "Settings");
  await link.click();
  await settings(page).waitFor();
  await page.mouse.click(20, 450);
  await until(() => hash(page) === "#/");

  await link.click();
  await part(page, /^Appearance/).click();
  await settings(page).getByRole("radio", { name: "On the left" }).check();
  await page.keyboard.press("Escape");
  await until(() => hash(page) === "#/");
  await until(() => page.evaluate(() => document.activeElement?.id === "rail-settings"));
  await page.evaluate(() => localStorage.setItem("yourcanvas-menu", "top"));

  await page.evaluate(() => void (location.hash = "#/assistant/claude-code"));
  await settings(page).getByRole("button", { name: /^Sign in/ }).click();
  await page.getByRole("dialog", { name: "Sign in Claude Code" }).waitFor();
  await page.keyboard.press("Escape");
  await until(async () => (await page.getByRole("dialog", { name: "Sign in Claude Code" }).count()) === 0);
  assert.equal(hash(page), "#/assistant/claude-code");
  await settings(page).waitFor();
  assert.deepEqual(problems, []);
});

test("a long value in the rail: at 1440 the rail stays at most 340px and the part's name whole, the value whole beside it; at 390 on the list the same; the assistant's value is its name, never its long model", { timeout: 90_000 }, async (t) => {
  const model = "moonshotai/kimi-k2-instruct-0905-preview";
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    const { door, page, problems } = await setUp(t, { viewport: { width, height } });
    door.assistants.setDefault("opencode");
    door.assistants.choose("opencode", { model, effort: "high", typed: true });
    await page.reload();
    await onCanvas(page);
    await page.evaluate(() => void (location.hash = "#/settings"));
    await until(async () => (await part(page, /^Assistant/).textContent()) === "AssistantOpenCode");
    const link = part(page, /^Home/);
    await until(async () => (await link.textContent()) === "Home & devicesNot everything runs");
    const m = await link.evaluate((a) => {
      const name = a.querySelector<HTMLElement>("span:not(.ico)")!, value = a.querySelector<HTMLElement>("small")!;
      const n = name.getBoundingClientRect(), v = value.getBoundingClientRect(), l = a.getBoundingClientRect();
      return {
        rail: Math.round(a.closest(".srail")!.getBoundingClientRect().width),
        name: name.textContent, nameWhole: name.scrollWidth <= name.clientWidth + 0.5, nameLines: Math.round(n.height / parseFloat(getComputedStyle(name).lineHeight)),
        sizes: [name.scrollWidth, name.clientWidth, n.width, n.height],
        apart: n.right <= v.left + 0.5, valueInside: v.right <= l.right + 0.5 && value.scrollWidth <= value.clientWidth + 0.5,
        lines: Math.round(v.height / parseFloat(getComputedStyle(value).lineHeight)),
      };
    });
    if (width === 1440) assert.ok(m.rail <= 340, `${width}: the rail at most 340px: ${JSON.stringify(m)}`);
    assert.equal(m.name, "Home & devices");
    assert.ok(m.nameWhole && m.nameLines === 1 && m.apart, `${width}: the part's name whole, the value beside it: ${JSON.stringify(m)}`);
    assert.ok(m.valueInside, `${width}: the value stays inside the row, whole: ${JSON.stringify(m)}`);
    assert.deepEqual(problems, []);
  }
});

const targetOf = (control: ReturnType<Page["locator"]>, size: number) => control.evaluate((el, size) => {
  el.scrollIntoView({ block: "center" });
  const r = el.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2, d = size / 2 - 1;
  const hit = (yy: number) => { const at = document.elementFromPoint(x, yy); return at !== null && (at === el || el.contains(at)); };
  return { above: hit(y - d), below: hit(y + d), height: Math.round(r.height) };
}, size);

test("every control in Settings is a target 32px high with a mouse, 44px under a finger; a look segment in a widget's menu too", { timeout: 120_000 }, async (t) => {
  for (const [size, o] of [[32, {}], [44, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }]] as const) {
    const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
    t.after(() => door.close());
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", ...o });
    t.after(() => context.close());
    const page = await context.newPage();
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(e.message));
    await introDone(page);
    await page.goto(`${door.address}/client/demo.html#/settings/general`);
    const sheet = settings(page);
    await sheet.getByRole("heading", { name: "General", exact: true, level: 1 }).waitFor();
    await settled(page);
    const short: string[] = [];
    const big = async (what: string, control: ReturnType<Page["locator"]>) => {
      const m = await targetOf(control, size);
      if (!m.above || !m.below) short.push(`${what}: ${JSON.stringify(m)}`);
    };
    await big("the language", sheet.getByRole("combobox", { name: "Language" }));
    await big("the waiting time", sheet.getByRole("spinbutton", { name: "Cancel unapproved actions after" }));
    await big("a switch", sheet.getByRole("switch").first());
    await big("the cross", sheet.locator(".sx"));
    if (size === 44) {
      for (const control of [sheet.getByRole("combobox", { name: "Language" }), sheet.locator(".sx"), sheet.locator(".sback"), sheet.getByRole("switch").first()]) {
        const { height } = await targetOf(control, size);
        if (height < 44) short.push(`${await control.evaluate((el) => el.className)} itself: ${height}px`);
      }
      await big("the way back", sheet.locator(".sback"));
    }
    await page.evaluate(() => void (location.hash = "#/settings/look"));
    await big("a segment", sheet.getByRole("radiogroup", { name: "Menu" }).getByRole("radio").first().locator(".."));
    await sheet.getByRole("radio", { name: "Tinted" }).check();
    await sheet.locator(".tint").first().waitFor();
    await big("a colour of Tinted", sheet.locator(".tint:not(.own)").nth(1));
    await big("your own colour", sheet.locator(".tint.own"));
    await page.evaluate(() => void (location.hash = "#/tasks"));
    const chip = sheet.getByRole("link", { name: "In your library" }).first();
    await chip.waitFor();
    await big("the chip In your library", chip);
    if (size === 44) await big("a button", sheet.getByRole("button", { name: /^Add/ }).first());
    await page.keyboard.press("Escape");
    await until(async () => (await sheet.count()) === 0);
    const widget = page.locator(".cv-tiles > .tile:not(.is-text)").first();
    const menu = size === 32 ? await rightClick(page, widget) : await hold(page, widget);
    const heights = await menu.getByRole("group", { name: "Look" }).getByRole("menuitemradio").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
    if (heights.some((h) => h !== size)) short.push(`a look segment in a widget's menu: ${heights}`);
    assert.deepEqual(short, [], `${size}px targets`);
    assert.deepEqual(problems, []);
  }
});

test("the demo starts Tinted without saving a preference and respects a chosen look", { timeout: 60_000 }, async (t) => {
  const { door, page } = await setUp(t);
  await page.goto(`${door.address}/client/demo.html#/settings/look`);
  const sheet = settings(page);
  await sheet.getByRole("radio", { name: "Tinted" }).waitFor();
  assert.ok(await sheet.getByRole("radio", { name: "Tinted" }).isChecked());
  assert.equal(await page.evaluate(() => localStorage.getItem("yourcanvas-look")), null);
  await sheet.getByRole("radio", { name: "Paper" }).check();
  await page.reload();
  await sheet.getByRole("radio", { name: "Paper" }).waitFor();
  assert.ok(await sheet.getByRole("radio", { name: "Paper" }).isChecked());
});

test("on a narrow phone Tinted's colours take two rows, each still 44px to press: a press under one of the first row is its own", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true });
  await page.goto(`${door.address}/client/demo.html#/settings/look`);
  const sheet = settings(page);
  await sheet.getByRole("radio", { name: "Tinted" }).check();
  const tints = sheet.locator(".tint");
  await tints.first().waitFor();
  await settled(page);
  const tops = await tints.evaluateAll((els) => [...new Set(els.map((e) => Math.round(e.getBoundingClientRect().top)))]);
  assert.equal(tops.length, 2, `two rows ${tops}`);
  const short: string[] = [];
  for (const [i, name] of (await tints.evaluateAll((els) => els.map((e) => e.getAttribute("aria-label") ?? e.getAttribute("title") ?? "")) ).entries()) {
    const m = await targetOf(tints.nth(i), 44);
    if (!m.above || !m.below) short.push(`${name}: ${JSON.stringify(m)}`);
  }
  assert.deepEqual(short, [], "each colour its own 44px");
  assert.deepEqual(problems, []);
});

test("on a phone the way back stands above its page's title and goes with it as the page scrolls: it never stands over what is under it", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.goto(`${door.address}/client/demo.html#/tasks/morning%20mail`);
  const sheet = settings(page);
  await sheet.getByRole("heading", { name: "morning mail", exact: true, level: 1 }).waitFor();
  await settled(page);
  const back = sheet.getByRole("link", { name: "Tasks", exact: true });
  assert.equal(await sheet.locator(".sback").count(), 0, "a page below a part brings its own way back");
  const at = (await back.boundingBox())!;
  const title = (await sheet.getByRole("heading", { name: "morning mail", exact: true, level: 1 }).boundingBox())!;
  assert.ok(at.y + at.height <= title.y + 2 && at.height >= 44, `above the title, 44px high ${JSON.stringify({ at, title })}`);
  await sheet.locator(".smain").evaluate((el) => el.scrollTo(0, 300));
  await page.waitForTimeout(200);
  assert.ok((await sheet.locator(".smain").evaluate((el) => el.scrollTop)) > 100, "the part scrolled");
  const under = await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest(".s-back") !== null, [at.x + at.width / 2, at.y + at.height / 2]);
  assert.equal(under, false, "where it stood is the part's own again");
  assert.ok((await back.boundingBox())!.y < at.y - 100, "it went up with the part");
  assert.equal(await sheet.locator(".sx").isVisible(), true);
  assert.deepEqual(problems, []);
});

test("Home & devices is a part of Settings: from the line and from the old addresses #/home and #/devices; its cross and Escape close it; in English and Dutch", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const line = page.locator(".home-line");
  await line.getByText("The assistant isn't running right now").waitFor();
  assert.equal(await line.getAttribute("href"), "#/settings/home");
  await line.click();
  await until(() => hash(page) === "#/settings/home");
  const home = settings(page).locator(".home-part");
  await home.getByRole("heading", { name: "Home & devices", exact: true, level: 1 }).waitFor();
  assert.equal(await home.locator(".yc-pg-lead").count(), 0, "no lead under the title");
  const yours = home.getByRole("region", { name: "Your home", exact: true });
  await yours.locator(".s-chip").getByText("Not everything runs", { exact: true }).waitFor();
  const enginesRow = home.getByRole("region", { name: "Troubleshooting", exact: true }).getByRole("link", { name: /^Engines/ });
  await enginesRow.locator(".s-sub.wrong").getByText(/n't answer\.$/).waitFor();
  await enginesRow.click();
  await until(() => hash(page) === "#/settings/home/engines");
  const engines = settings(page).locator(".engines-part");
  await engines.getByText("Connections", { exact: true }).waitFor();
  await engines.getByText(/^Stopped, restarts by itself since .+ · 2 restarts · Last stop\. It exited with code 1\.$/).waitFor();
  await settings(page).getByRole("link", { name: "Home & devices", exact: true }).click();
  await home.getByRole("heading", { name: "Home & devices", exact: true, level: 1 }).waitFor();
  const devices = home.getByRole("region", { name: "Devices", exact: true });
  assert.equal(await devices.locator(".s-row").first().locator(".s-chip").first().textContent(), "This device");
  assert.equal(await settings(page).getByRole("switch", { name: "Start at login" }).count(), 0);
  assert.equal(await part(page, /^Home/).getAttribute("aria-current"), "page");
  assert.equal(await page.locator(".yc-shell .cv").evaluate((el) => (el as HTMLElement).inert), true, "over the canvas, out of reach");
  await settings(page).getByRole("button", { name: "Close" }).click();
  await until(() => hash(page) === "#/");
  await until(async () => (await settings(page).count()) === 0);
  await until(() => page.evaluate(() => document.activeElement?.classList.contains("home-line") ?? false));

  for (const old of ["#/home", "#/devices"]) {
    await page.evaluate((a) => void (location.hash = a), old);
    await home.getByRole("heading", { name: "Home & devices", exact: true, level: 1 }).waitFor();
    assert.equal(await part(page, /^Home/).getAttribute("aria-current"), "page", old);
    await page.keyboard.press("Escape");
    await until(() => hash(page) === "#/");
    await until(async () => (await settings(page).count()) === 0);
  }
  await page.evaluate(() => history.replaceState(null, "", "#/home"));
  await page.reload();
  await home.getByRole("heading", { name: "Home & devices", exact: true, level: 1 }).waitFor();
  await settings(page).getByRole("button", { name: "Close" }).click();
  await until(() => hash(page) === "#/");
  await onCanvas(page);

  door.flags.assistantRunning = true;
  Object.assign(door.signIns.find((s) => s.harness === "claude code")!, { state: "present", kind: "subscription" });
  door.assistants.setDefault("claude code");
  Object.assign(door.signIns.find((s) => s.harness === "codex")!, { state: "refused", kind: "subscription", provider: "openai", refusedAt: Date.now() - 60_000 });
  await page.evaluate(() => (localStorage.setItem("yourcanvas-language", "nl"), history.replaceState(null, "", "#/settings/home")));
  await page.reload();
  const sheet = page.getByRole("dialog", { name: "Instellingen" });
  const thuis = sheet.locator(".home-part");
  await thuis.getByRole("heading", { name: "Thuis en apparaten", exact: true, level: 1 }).waitFor();
  const needs = thuis.getByRole("region", { name: "Heeft je nodig" });
  await needs.getByText("Inloggen bij Codex", { exact: true }).waitFor();
  await needs.getByText(/^OpenAI heeft je inlog niet verlengd \(.+\)\. Taken die Codex gebruiken wachten tot je opnieuw inlogt\.$/).waitFor();
  assert.equal(await thuis.locator(".s-box").first().getAttribute("aria-label"), "Heeft je nodig", "above everything");
  const thuisRow = thuis.getByRole("region", { name: "Thuis", exact: true });
  await thuisRow.locator(".s-chip").getByText("Draait", { exact: true }).waitFor();
  const motoren = thuis.getByRole("region", { name: "Problemen oplossen", exact: true }).getByRole("link", { name: /^Engines/ });
  await motoren.getByText("Verbindingen en Assistent draaien allebei.", { exact: true }).waitFor();
  await motoren.click();
  const enginesNl = sheet.locator(".engines-part");
  await enginesNl.getByText(/^Draait sinds .+$/).first().waitFor();
  assert.equal(await enginesNl.getByText("niet herstart", { exact: false }).count(), 0, "an engine's line no longer says no restarts");
  await sheet.getByRole("link", { name: "Thuis en apparaten", exact: true }).click();
  await thuis.getByRole("heading", { name: "Thuis en apparaten", exact: true, level: 1 }).waitFor();
  await thuis.getByRole("region", { name: "Apparaten", exact: true }).locator(".s-chip").getByText("Dit apparaat", { exact: true }).waitFor();
  await page.locator(".home-line").getByText("Codex is uitgelogd").waitFor({ state: "attached" });
  await needs.getByRole("link", { name: "Opnieuw inloggen" }).focus();
  await page.keyboard.press("Enter");
  await until(() => hash(page) === "#/assistant/codex");
  await sheet.getByRole("heading", { name: "Codex", exact: true, level: 1 }).waitFor();
  await until(() => page.evaluate(() => document.activeElement?.matches(".view h1") === true && document.activeElement.textContent!.startsWith("Codex")));
  assert.deepEqual(problems, []);
});

test("Start at login and Keep in Dock in General: in the desktop app wherever it offers them, also on a computer the home does not run on, the switches read and set what the menu bar's menu sets; in English and Dutch", { timeout: 90_000 }, async (t) => {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir, { client: await builtClient() });
  t.after(() => door.close());
  const home = path.join(dir, "home");
  await pairProgram(home, door.pairingLink(), "Anna's Mac");
  let on = false;
  let docked = true;
  const served = await serveClient({ home, port: 0, files: await builtClient(), login: { on: () => on, set: (v) => void (on = v) }, dock: { on: () => docked, set: (v) => void (docked = v) } });
  t.after(() => served.close());
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "en-US", reducedMotion: "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await introDone(page);
  const general = page.locator(".general-part");
  await page.goto(served.opening);
  await onCanvas(page);
  const open = async () => {
    await page.evaluate(() => history.replaceState(null, "", "#/settings/general"));
    await page.reload();
    await general.getByRole("combobox", { name: /^(Language|Taal)$/ }).waitFor();
  };

  await open();
  const login = general.getByRole("switch", { name: "Start at login" });
  await login.waitFor();
  const dock = general.getByRole("switch", { name: "Keep in Dock" });
  await dock.waitFor();
  assert.deepEqual(await general.getByRole("region", { name: "This Mac" }).locator(".s-row .s-name").allTextContents(), ["Notifications while this page is open", "Start at login", "Keep in Dock"], "beside Start at login, under This Mac");
  assert.equal(await login.getAttribute("aria-checked"), "false");
  await login.click();
  await until(async () => on && (await login.getAttribute("aria-checked")) === "true");
  assert.equal(await dock.getAttribute("aria-checked"), "true");
  await shot(page, "general-keep-in-dock-en");
  await page.setViewportSize({ width: 390, height: 844 });
  await dock.scrollIntoViewIfNeeded();
  await shot(page, "general-keep-in-dock-en-390");
  await page.setViewportSize({ width: 1440, height: 900 });
  await dock.click();
  await until(async () => !docked && (await dock.getAttribute("aria-checked")) === "false");
  assert.equal(on, true, "each switch its own");
  await page.evaluate(() => void (location.hash = "#/settings/home"));
  await page.locator(".home-part").getByRole("heading", { name: "Home & devices", exact: true, level: 1 }).waitFor();
  assert.equal(await page.getByRole("switch", { name: "Start at login" }).count(), 0);
  on = false;
  docked = true;
  await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
  await open();
  const starten = general.getByRole("switch", { name: "Starten bij inloggen" });
  await starten.waitFor();
  assert.equal(await starten.getAttribute("aria-checked"), "false");
  assert.equal(await general.getByRole("switch", { name: "Behoud in Dock" }).getAttribute("aria-checked"), "true", "switched in the menu: the page reads it");
  await shot(page, "general-start-at-login-nl");
  await page.setViewportSize({ width: 390, height: 844 });
  await starten.scrollIntoViewIfNeeded();
  await shot(page, "general-start-at-login-nl-390");
  assert.deepEqual(problems, []);
});

test("General › You: the time zone is this device's at first, its zone first in the list; another kept at home says this device's under it, after a reload too, in Dutch as well", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await setUp(t, { timezoneId: "Europe/Amsterdam" });
  await page.evaluate(() => void (location.hash = "#/settings/general"));
  const you = settings(page).getByRole("region", { name: "You" });
  const zone = you.getByRole("combobox", { name: "Time zone" });
  await until(async () => (await zone.inputValue()) === "Europe/Amsterdam");
  assert.deepEqual(await you.locator(".s-name").allTextContents(), ["Language", "Time zone", "Your name", "Where you wake up"], "under Language");
  assert.equal(await zone.evaluate((el) => (el as HTMLSelectElement).options[0]!.value), "Europe/Amsterdam", "this device's first");
  await you.getByText("Your widgets and tasks use it for today.").waitFor();
  await zone.selectOption("America/New_York");
  await you.getByText("This browser is in Europe/Amsterdam.").waitFor();
  await page.reload();
  await until(async () => (await zone.inputValue()) === "America/New_York");
  await you.getByText("This browser is in Europe/Amsterdam.").waitFor();
  await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
  await page.reload();
  await page.locator(".general-part").getByRole("region", { name: "Jij" }).getByText("Deze browser gebruikt Europe/Amsterdam.").waitFor();
  await shot(page, "general-time-zone-nl");
  assert.deepEqual(problems, []);
});

test("General › You: where you wake up, as set in the introduction, changed when you leave the field or press Enter, cleared when emptied; in Dutch as well, and on a phone", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await door.assistant.command("city.set", { city: "Utrecht" });
  await page.evaluate(() => void (location.hash = "#/settings/general"));
  const you = settings(page).getByRole("region", { name: "You" });
  const city = you.getByRole("textbox", { name: "Where you wake up" });
  await until(async () => (await city.inputValue()) === "Utrecht");
  await you.getByText("Your assistant and new widgets start from it.").waitFor();
  await city.fill("  Den   Haag ");
  await city.press("Enter");
  await until(() => door.city() === "Den Haag");
  await until(async () => (await city.inputValue()) === "Den Haag");
  await shot(page, "general-city-en");
  await page.setViewportSize({ width: 390, height: 844 });
  await shot(page, "general-city-en-390");
  await page.setViewportSize({ width: 1440, height: 900 });
  await city.fill("");
  await city.blur();
  await until(() => door.city() === null);
  assert.equal(await city.getAttribute("placeholder"), "Not set");
  await city.fill("Rotterdam");
  await city.press("Escape");
  assert.equal(await city.inputValue(), "", "Escape takes the typing back");
  await door.assistant.command("city.set", { city: "Amsterdam" });
  await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
  await page.reload();
  const stad = page.getByRole("dialog", { name: "Instellingen" }).getByRole("textbox", { name: "Waar je wakker wordt" });
  await until(async () => (await stad.inputValue()) === "Amsterdam");
  await page.getByText("Je assistent en nieuwe widgets gaan hiervan uit.").waitFor();
  await shot(page, "general-city-nl");
  await page.setViewportSize({ width: 390, height: 844 });
  await stad.scrollIntoViewIfNeeded();
  await shot(page, "general-city-nl-390");
  assert.deepEqual(problems, []);
});

test("Appearance moves the menu; the look chosen is kept across a reload and applies to Settings, Ideas and a small menu; the addresses that went open no part", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await setUp(t);
  await page.evaluate(() => void (location.hash = "#/settings/look"));
  const places = settings(page).getByRole("radiogroup", { name: "Menu" });
  assert.deepEqual(await places.getByRole("radio").evaluateAll((els) => els.map((el) => (el as HTMLInputElement).checked)), [true, false]);
  await places.getByRole("radio", { name: "On the left" }).check();
  await until(async () => (await page.locator(".yc-shell").getAttribute("data-menu")) === "left");
  assert.equal(await page.evaluate(() => localStorage.getItem("yourcanvas-menu")), "left");
  await places.getByRole("radio", { name: "At the top" }).check();
  await until(async () => (await page.locator(".yc-shell").getAttribute("data-menu")) === "top");
  assert.equal(await settings(page).getByRole("heading", { level: 1 }).evaluate((el) => (el as HTMLElement).innerText), "Appearance");
  for (const gone of ["#/settings/menu", "#/settings/device"]) {
    await page.evaluate((a) => void (location.hash = a), gone);
    await settings(page).getByText("This part of Settings doesn't exist.").waitFor();
  }
  await part(page, /^General/).click();
  const langs = settings(page).getByRole("combobox", { name: "Language" });
  await langs.waitFor();
  assert.deepEqual(await langs.evaluate((el) => [...(el as HTMLSelectElement).options].map((o) => `${o.textContent}:${o.lang}:${o.selected}`)), ["English:en:true", "Nederlands:nl:false"]);

  await part(page, /^Appearance/).click();
  await settings(page).getByRole("heading", { name: "Appearance", exact: true, level: 1 }).waitFor();
  const surfaces = settings(page).getByRole("radiogroup", { name: "Surface" });
  assert.deepEqual(await surfaces.getByRole("radio").evaluateAll((els) => els.map((el) => `${el.closest("label")!.textContent}:${(el as HTMLInputElement).checked}`)),
    ["Dark:false", "Paper:true", "Glass:false", "Tinted:false"], "nothing chosen follows the computer, light in a headless browser: Paper");
  assert.equal(await look(page), "paper");
  assert.equal(await bg(page, ".big-sheet"), "rgb(251, 250, 246)", "Paper by day");

  const each = [
    ["Paper", "paper", "rgb(251, 250, 246)", "rgb(255, 254, 250)"],
    ["Glass", "glass", "rgba(34, 29, 42, 0.56)", "rgb(44, 38, 52)"],
    ["Dark", "dark", "rgb(22, 26, 36)", "rgb(38, 44, 58)"],
  ] as const;
  for (const [name, id, sheet, menu] of each) {
    await page.evaluate(() => void (location.hash = "#/settings/look"));
    await surfaces.getByRole("radio", { name }).click();
    await until(async () => (await look(page)) === id);
    assert.equal(await surfaces.getByRole("radio", { name }).isChecked(), true);
    assert.equal(await part(page, /^Appearance/).textContent(), `Appearance${name}`);
    assert.equal(await bg(page, ".big-sheet"), sheet, `${name}: Settings`);
    if (id === "glass") assert.match(await page.locator(".big-sheet").evaluate((el) => getComputedStyle(el).backdropFilter), /blur\(44px\)/, "the wall shines through");
    assert.equal(JSON.parse((await page.evaluate(() => localStorage.getItem("yourcanvas-look")))!).surface, id);
    await page.reload();
    await settings(page).waitFor();
    assert.equal(await look(page), id);
    await page.evaluate(() => void (location.hash = "#/ideas"));
    await page.getByRole("dialog", { name: "Discover" }).waitFor();
    assert.equal(await bg(page, ".big-sheet"), sheet, `${name}: Ideas`);
    await page.keyboard.press("Escape");
    await until(() => hash(page) === "#/");
    await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: "Help" }).click();
    await page.getByRole("menu", { name: "Help" }).waitFor();
    assert.equal(await bg(page, ".pop"), menu, `${name}: a small menu`);
    await page.keyboard.press("Escape");
  }
  await keepLook(page, { surface: "paper", tint: "wall" });
  await page.reload();
  await onCanvas(page);
  assert.equal(await page.locator(".yc-shell .cv").evaluate((el) => getComputedStyle(el).color), "rgb(255, 255, 255)");
  await page.evaluate(() => void (location.hash = "#/where/1"));
  await page.locator(".where .ok").waitFor();
  assert.equal(await page.locator(".where .ok").evaluate((el) => getComputedStyle(el).color), "rgb(255, 255, 255)");
  assert.deepEqual(problems, []);
});

test("by keyboard: the surfaces are radios, the arrows choose, the one focused has a ring of its own, further out than the chosen one's; Tab goes round inside Settings and Ideas, never out onto the page", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await setUp(t);
  await page.evaluate(() => void (location.hash = "#/settings/look"));
  const surfaces = settings(page).getByRole("radiogroup", { name: "Surface" });
  await surfaces.waitFor();
  await until(() => page.evaluate(() => document.activeElement?.classList.contains("big-sheet") ?? false));
  const ring = (name: string) => surfaces.getByRole("radio", { name }).evaluate((el) => {
    const picture = getComputedStyle(el.closest("label")!.querySelector(".s-pic-img")!);
    const label = getComputedStyle(el.closest("label")!.querySelector(".s-pic-name")!);
    return { focus: picture.outlineStyle !== "none" && picture.outlineOffset === "6px", chosen: label.fontWeight === "600" && picture.outlineStyle !== "none" };
  });
  await surfaces.getByRole("radio", { name: "Dark" }).focus();
  await page.keyboard.press("ArrowRight");
  await until(async () => (await look(page)) === "paper");
  const is = (name: string, want: object) => until(async () => JSON.stringify(await ring(name)) === JSON.stringify(want));
  await is("Paper", { focus: true, chosen: true });
  await is("Dark", { focus: false, chosen: false });
  await page.keyboard.press("ArrowLeft");
  await until(async () => (await look(page)) === "dark");
  await is("Dark", { focus: true, chosen: true });

  const walk = async (keys: number, shift = false) => {
    const seen: string[] = [];
    for (let i = 0; i < keys; i++) {
      await page.keyboard.press(shift ? "Shift+Tab" : "Tab");
      seen.push(await page.evaluate(() => (document.activeElement === document.body ? "BODY" : document.activeElement?.closest(".big-sheet") ? "sheet" : "page")));
    }
    return seen;
  };
  for (const [address, heading] of [["#/assistant", "Assistant"], ["#/settings/look", "Appearance"], ["#/settings/general", "General"], ["#/settings/home", "Home & devices"]] as const) {
    await page.evaluate((a) => void (location.hash = a), address);
    await settings(page).getByRole("heading", { name: heading, exact: true, level: 1 }).waitFor();
    assert.deepEqual([...new Set(await walk(30))], ["sheet"], address);
    assert.deepEqual([...new Set(await walk(30, true))], ["sheet"], address);
  }
  await page.keyboard.press("Escape");
  await page.evaluate(() => void (location.hash = "#/ideas"));
  await page.getByRole("dialog", { name: "Discover" }).getByRole("heading", { name: "For your day" }).waitFor();
  assert.deepEqual([...new Set(await walk(30))], ["sheet"], "Discover");
  assert.deepEqual(problems, []);
});

test("following the computer: Paper by day, Dark at night, as the computer changes; a look picked after it stops following", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await setUp(t, { colorScheme: "light" });
  await page.evaluate(() => void (location.hash = "#/settings/look"));
  const follow = settings(page).getByRole("switch", { name: "Follow my computer" });
  assert.equal(await follow.getAttribute("aria-checked"), "true", "following until chosen");
  assert.equal(await look(page), "paper", "Paper on a light computer");
  assert.equal(await page.evaluate(() => localStorage.getItem("yourcanvas-look")), null, "nothing is kept until a look is chosen");
  await page.emulateMedia({ colorScheme: "dark" });
  await until(async () => (await look(page)) === "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await until(async () => (await look(page)) === "paper");
  await follow.click();
  await until(async () => (await follow.getAttribute("aria-checked")) === "false");
  assert.equal(JSON.parse((await page.evaluate(() => localStorage.getItem("yourcanvas-look")))!).surface, "paper");
  await follow.click();
  await until(async () => (await follow.getAttribute("aria-checked")) === "true");
  assert.equal(await part(page, /^Appearance/).textContent(), "AppearancePaper");
  await page.emulateMedia({ colorScheme: "dark" });
  await until(async () => (await look(page)) === "dark");
  await page.reload();
  await settings(page).waitFor();
  assert.equal(await look(page), "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await until(async () => (await look(page)) === "paper");
  await settings(page).getByRole("radiogroup", { name: "Surface" }).getByRole("radio", { name: "Paper" }).click();
  await until(async () => (await follow.getAttribute("aria-checked")) === "false");
  assert.equal(JSON.parse((await page.evaluate(() => localStorage.getItem("yourcanvas-look")))!).surface, "paper");
  await follow.click();
  await until(async () => (await follow.getAttribute("aria-checked")) === "true");
  await settings(page).getByRole("radiogroup", { name: "Surface" }).getByRole("radio", { name: "Glass" }).check();
  await until(async () => (await look(page)) === "glass");
  assert.equal(await follow.getAttribute("aria-checked"), "false");
  await follow.click();
  await until(async () => (await look(page)) === "paper");
  await follow.click();
  assert.equal(await look(page), "paper");
  assert.equal(JSON.parse((await page.evaluate(() => localStorage.getItem("yourcanvas-look")))!).surface, "paper");
  assert.deepEqual(problems, []);
});

test("Tinted takes its tone from the canvas's wall and follows it; a colour picked, and an own colour, win until the wall's is chosen again; the colours show only under Tinted", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, canvas } = await setUp(t);
  await page.evaluate(() => void (location.hash = "#/settings/look"));
  const surfaces = settings(page).getByRole("radiogroup", { name: "Surface" });
  const colours = settings(page).getByRole("group", { name: "Your own colour" });
  await surfaces.waitFor();
  assert.equal(await colours.count(), 0, "the colours are Tinted's own");
  assert.equal(await settings(page).getByText("For Tinted", { exact: false }).count(), 0);
  await surfaces.getByRole("radio", { name: "Tinted" }).check();
  await colours.waitFor();
  assert.equal(await settings(page).locator(".s-row", { has: colours }).locator(".s-sub").count(), 0, "no sub-line");
  await until(async () => (await look(page)) === "tinted");
  assert.equal(await tintTop(page), "#2a3038");
  assert.match(await bgImage(page, ".big-sheet"), new RegExp(`linear-gradient\\(170deg, ${rgb("#2a3038").replace(/[()]/g, "\\$&")}`));
  door.canvases.handle("canvas.style", { id: canvas, wall: { colour: "#6b3a2a" } });
  await until(async () => (await tintTop(page)) === deepTones("#6b3a2a").top);
  assert.equal(await colours.getByRole("button", { name: "From your wall" }).getAttribute("aria-pressed"), "true");
  await colours.getByRole("button", { name: "Pine" }).click();
  await until(async () => (await tintTop(page)) === TINT_COLOURS.pine[0]);
  assert.equal(await colours.getByRole("button", { name: "Pine" }).getAttribute("aria-pressed"), "true");
  await page.evaluate(() => void (location.hash = "#/ideas"));
  await page.getByRole("dialog", { name: "Discover" }).waitFor();
  assert.match(await bgImage(page, ".big-sheet"), new RegExp(rgb(TINT_COLOURS.pine[0]).replace(/[()]/g, "\\$&")));
  await page.evaluate(() => void (location.hash = "#/settings/look"));
  await settings(page).getByLabel("Pick a colour").fill("#c0392b");
  await until(async () => (await tintTop(page)) === deepTones("#c0392b").top);
  await page.reload();
  await settings(page).waitFor();
  assert.equal(await tintTop(page), deepTones("#c0392b").top);
  assert.equal(await look(page), "tinted");
  await surfaces.getByRole("radio", { name: "Dark" }).check();
  await until(async () => (await look(page)) === "dark");
  await until(async () => (await colours.count()) === 0);
  await surfaces.getByRole("radio", { name: "Tinted" }).check();
  await until(async () => (await look(page)) === "tinted");
  assert.equal(await tintTop(page), deepTones("#c0392b").top, "the own colour, kept");
  await colours.getByRole("button", { name: "From your wall" }).click();
  await until(async () => (await tintTop(page)) === deepTones("#6b3a2a").top);
  assert.deepEqual(problems, []);
});

test("a trusted surface stays solid in every look, solid Paper in Glass; a dialog that is not trusted and a small menu take the look", { timeout: 90_000 }, async (t) => {
  const { page, problems, door } = await setUp(t);
  const dialogs = { dark: "rgb(22, 26, 36)", paper: "rgb(255, 254, 250)", glass: "rgb(255, 254, 250)", tinted: rgb(deepTones("#000000").top) } as Record<string, string>;
  for (const surface of ["dark", "paper", "glass", "tinted"]) {
    await keepLook(page, { surface, tint: "#000000" });
    await page.goto(`${door.address}/#/`);
    await page.reload();
    await onCanvas(page);
    await page.getByRole("navigation", { name: "Canvases" }).getByRole("button", { name: "More for Morning" }).click();
    await page.getByRole("menuitem", { name: /^Remove/ }).click();
    const asking = page.getByRole("dialog", { name: /^Remove/ });
    await asking.waitFor();
    assert.equal(await asking.evaluate((el) => getComputedStyle(el).backgroundColor), dialogs[surface], `${surface}: the question`);
    await asking.getByRole("button", { name: "Keep it" }).click();
    await page.evaluate(() => void (location.hash = "#/assistant/claude-code"));
    await settings(page).getByRole("button", { name: /^Sign in/ }).click();
    const trusted = page.getByRole("dialog", { name: "Sign in Claude Code" });
    await trusted.getByText("Paste all of it here").waitFor();
    const [colour, filter, text] = await trusted.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).backdropFilter, getComputedStyle(el).color]);
    assert.match(colour, /^rgb\(/, `${surface}: solid, no see-through colour`);
    assert.equal(filter, "none", `${surface}: nothing shines through`);
    if (surface === "glass") assert.deepEqual([colour, text], ["rgb(251, 250, 246)", "rgb(28, 27, 24)"], "solid Paper in Glass");
    else if (surface !== "tinted") assert.equal(colour, surface === "paper" ? "rgb(251, 250, 246)" : "rgb(22, 26, 36)");
    await trusted.getByRole("button", { name: "Close", exact: true }).first().click();
    await until(async () => (await trusted.count()) === 0);
  }
  assert.deepEqual(problems, []);
});

test("a task's own page says \"No result yet\" only when the task has none; a result or notes it could not read show as its problem", { timeout: 90_000 }, async (t) => {
  const { page, problems, door } = await setUp(t);
  door.tasks.add({ name: "morning", kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox" }] }, accounts: ["acc-1"], when: "by hand" } as never);
  await openFromMenu(page, "Settings");
  const sheet = page.getByRole("dialog", { name: "Settings" });
  await page.evaluate(() => void (location.hash = "#/tasks/morning"));
  await sheet.getByRole("heading", { name: "morning", level: 1 }).waitFor();
  await sheet.getByText("No result yet").waitFor();
  await sheet.getByText("No notes yet").waitFor();
  door.answers.before = async (name) => {
    if (name === "result.get" || name === "notes.get") throw new Error("the assistant engine did not answer");
  };
  await page.evaluate(() => void (location.hash = "#/settings"));
  await page.evaluate(() => void (location.hash = "#/tasks/morning"));
  await sheet.getByRole("heading", { name: "morning", level: 1 }).waitFor();
  await until(async () => (await sheet.getByRole("alert").count()) === 2);
  assert.equal(await sheet.getByText("No result yet").count(), 0);
  assert.equal(await sheet.getByText("No notes yet").count(), 0);
  door.answers.before = undefined;
  door.tasks.add({ name: "evening", kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox" }] }, accounts: ["acc-1"], when: "by hand" } as never,
    { result: { run: 1, at: Date.now(), markdown: "Three new mails" }, notes: "Told the person about mail 41." });
  await page.evaluate(() => void (location.hash = "#/tasks/evening"));
  await sheet.getByRole("heading", { name: "evening", level: 1 }).waitFor();
  await sheet.getByText("Told the person about mail 41.").waitFor();
  door.answers.before = async (name) => {
    if (name === "result.get" || name === "notes.get") throw new Error("the assistant engine did not answer");
  };
  await sheet.getByRole("button", { name: "Run now" }).click();
  await until(async () => (await sheet.getByRole("alert").count()) === 2);
  await sheet.getByText("Told the person about mail 41.").waitFor();
  door.answers.before = undefined;
  assert.deepEqual(problems, []);
});

test("in Dutch: the rail and every part speak it, a task's own page too; with reduced motion nothing moves", { timeout: 90_000 }, async (t) => {
  const { page, problems, door } = await setUp(t, { reducedMotion: "reduce" });
  await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
  await page.reload();
  await onCanvas(page);
  await openFromMenu(page, "Instellingen");
  const sheet = page.getByRole("dialog", { name: "Instellingen" });
  await sheet.waitFor();
  const rail = sheet.getByRole("navigation", { name: "Instellingen" });
  await until(async () => (await rail.getByRole("link", { name: /^Account/ }).textContent()) === "AccountNiet ingelogd");
  await until(async () => (await rail.getByRole("link", { name: /^Beveiliging/ }).textContent()) === "BeveiligingUit");
  assert.deepEqual(await rail.getByRole("link").allTextContents(),
    ["AlgemeenNederlands", "UiterlijkPapier", "AssistentNiet gekozen", "Instructies en geheugen", "Taken0", "Thuis en apparatenNiet alles draait", "BeveiligingUit", "AccountNiet ingelogd"]);
  assert.deepEqual(await sheet.locator(".srail .s-ghead").allTextContents(), ["App", "Assistent", "Thuis en account"]);
  assert.equal(await rail.locator(".en-mark").count(), 0);
  assert.deepEqual([...new Set(await rail.getByRole("link").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height)))], [42], "each part on one line");
  await sheet.getByRole("heading", { name: "Algemeen", exact: true, level: 1 }).waitFor();
  assert.equal(await sheet.locator(".view").getAttribute("lang"), null);
  for (const [name, heading] of [["Taken", "Taken"], ["Thuis", "Thuis en apparaten"], ["Beveiliging", "Beveiliging"], ["Account", "Account"], ["Algemeen", "Algemeen"]] as const) {
    await rail.getByRole("link", { name: new RegExp(`^${name}`) }).click();
    await sheet.getByRole("heading", { name: heading, exact: true, level: 1 }).waitFor();
    assert.equal(await sheet.locator(".view").getAttribute("lang"), null, heading);
    if (name === "Taken") await sheet.getByRole("button", { name: "Taak toevoegen" }).waitFor();
  }
  door.tasks.add({ name: "morning", kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox" }] }, accounts: ["acc-1"], when: "by hand" } as never);
  await page.evaluate(() => void (location.hash = "#/tasks/morning"));
  await sheet.getByRole("heading", { name: "morning", level: 1 }).waitFor();
  await sheet.getByRole("button", { name: "Nu verversen" }).waitFor();
  assert.equal(await sheet.locator(".view").getAttribute("lang"), null);
  await rail.getByRole("link", { name: /^Uiterlijk/ }).click();
  await sheet.getByRole("heading", { name: "Uiterlijk", exact: true, level: 1 }).waitFor();
  await sheet.getByRole("radiogroup", { name: "Vlak" }).getByRole("radio", { name: "Papier" }).check();
  await sheet.getByRole("switch", { name: "Volg mijn computer" }).waitFor();
  await sheet.getByRole("radiogroup", { name: "Vlak" }).getByRole("radio", { name: "Getint" }).check();
  await sheet.getByRole("group", { name: "Je eigen kleur" }).getByRole("button", { name: "Den" }).waitFor();
  await sheet.getByRole("radiogroup", { name: "Menu" }).getByRole("radio", { name: "Links" }).waitFor();
  assert.ok(["none", "m-fade-in"].includes(await sheet.evaluate((el) => getComputedStyle(el).animationName)));
  assert.equal(await sheet.locator(".view").evaluate((el) => getComputedStyle(el).animationName), "none");
  assert.deepEqual(problems, []);
});
