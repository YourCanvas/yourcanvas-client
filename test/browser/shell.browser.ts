import { greetingLine } from "../../src/page/canvas/text.ts";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Locator, type Page } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { introDone, onCanvas, openCanvas, openFromMenu, pairFromLink, settled } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";

const SOLID = "rgb(22, 26, 36)";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function setUp(t: TestContext, o: BrowserContextOptions = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, colorScheme: "dark", locale: "en-US", ...o });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  return { door, page, problems, context };
}

const hash = (page: Page) => new URL(page.url()).hash;
const menuItems = (menu: Locator, which = "a, button") => menu.locator(which).evaluateAll((els) => els.filter((el) => el.getClientRects().length > 0).map((el) => {
  const words = el.textContent!.trim().replace(/\d+$/, "");
  return words || `(${el.getAttribute("aria-label")})`;
}));
const menuAt = (page: Page) => page.locator(".yc-shell").getAttribute("data-menu");
const focused = (page: Page) => page.evaluate(() => document.activeElement?.textContent?.trim() || document.activeElement?.getAttribute("aria-label"));
const today = (lang: "en" | "nl") => greetingLine(lang, null);
const firstCanvas = (page: Page, canvas: Record<string, unknown>, { tour = false } = {}) => page.addInitScript(([c, tour]) => {
  if (location.protocol === "about:" || localStorage.getItem("yourcanvas-first-canvas")) return;
  localStorage.setItem("yourcanvas-first-canvas", JSON.stringify(c));
  if (!tour) (localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-widget-menu-told", "seen"));
}, [canvas, tour] as const);

test("the canvas is the start address; the menu at the top or on the left, kept on this device; Help by keyboard", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.gallery.answer = { fetchedAt: null, problem: { code: "gallery unreachable" }, index: null };
  await firstCanvas(page, { name: "Weekend", city: "Utrecht", personal: true, business: true, wall: { colour: "#2d4a5e" }, empty: false });
  await pairFromLink(page, door.pairingLink());

  const canvas = page.getByRole("main", { name: "Weekend" });
  await canvas.getByRole("heading", { level: 1, name: "Weekend" }).waitFor();
  assert.equal(await canvas.getByRole("heading", { level: 2 }).textContent(), today("en"));
  await canvas.getByRole("button", { name: "Your canvas is empty. Add a widget" }).waitFor();
  const menu = page.getByRole("navigation", { name: "Menu" });
  assert.deepEqual(await menuItems(menu), ["Discover", "Sources", "Approvals", "(Arrange)", "(Settings)", "(Help)"], "the pencil beside Settings and Help");
  assert.equal(await page.locator("#bar-canvases .tab").getAttribute("aria-current"), "page");
  assert.equal(await menuAt(page), "top");
  assert.equal(await page.locator(".wall").evaluate((el) => el.classList.contains("soft")), false, "sharp behind the canvas");

  const help = menu.getByRole("button", { name: "Help" });
  await help.focus();
  await page.keyboard.press("Enter");
  const helpMenu = page.getByRole("menu", { name: "Help" });
  await helpMenu.waitFor();
  assert.equal(await help.getAttribute("aria-expanded"), "true");
  assert.deepEqual(await helpMenu.getByRole("menuitem").allTextContents(), ["Show the tips again", "Put the menu on the left", "Ask the assistant", "Send feedback", "Export diagnosis"]);
  assert.equal(await focused(page), "Show the tips again");
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle), "none", "a focus ring shows");
  await page.keyboard.press("ArrowDown");
  assert.equal(await focused(page), "Put the menu on the left");
  await page.keyboard.press("Escape");
  assert.equal(await helpMenu.count(), 0);
  assert.equal(await focused(page), "Help");
  assert.equal(hash(page), "#/", "Escape closed Help, nothing else");

  await page.keyboard.press("Enter");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await until(async () => (await menuAt(page)) === "left");
  assert.equal(await page.evaluate(() => localStorage.getItem("yourcanvas-menu")), "left");
  await until(() => page.evaluate(() => document.activeElement?.id === "rail-help"));
  assert.equal(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle), "solid", "on Help in the strip, with its ring");
  assert.equal(await page.getByRole("navigation", { name: "Menu" }).evaluate((el) => el.closest("#cv-rail") !== null), true, "the menu is the strip's");
  assert.equal(await page.locator("#cv-bar").getAttribute("aria-hidden"), "true", "the bar is out of reach");
  await page.reload();
  await onCanvas(page);
  assert.equal(await menuAt(page), "left");
  await page.getByRole("button", { name: "Help" }).click();
  await page.getByRole("menuitem", { name: "Put the menu at the top" }).click();
  await until(async () => (await menuAt(page)) === "top");

  await openFromMenu(page, "Sources");
  await page.getByRole("dialog", { name: "Sources" }).getByRole("heading", { name: "Your sources", exact: true }).waitFor();
  assert.equal(hash(page), "#/sources");
  assert.equal(await page.locator("#cv").getAttribute("inert"), "");
  assert.equal(await menu.getByRole("link", { name: "Sources" }).getAttribute("aria-current"), "page");
  await page.keyboard.press("Escape");
  await until(() => hash(page) === "#/");
  assert.equal(await page.locator(".wall").evaluate((el) => el.classList.contains("soft")), false);
  assert.deepEqual(problems, []);
});

test("in a browser there is no title bar's band: nothing moves the window, the menu keeps its edge and the sheets their place", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await pairFromLink(page, door.pairingLink());
  const seen = await page.evaluate(() => ({
    height: getComputedStyle(document.documentElement).getPropertyValue("--tb-h"), strip: getComputedStyle(document.body, "::before").height,
    left: getComputedStyle(document.querySelector(".cv-bar")!).paddingLeft,
  }));
  assert.deepEqual(seen, { height: "0px", strip: "0px", left: "36px" });
  await openFromMenu(page, "Settings");
  await page.getByRole("heading", { name: "Settings", exact: true }).waitFor();
  assert.equal(await page.locator(".big-sheet").evaluate((el) => getComputedStyle(el).top), "60px");
  assert.deepEqual(problems, []);
});

test("every address opens its sheet over the canvas, and Settings' parts in its sheet; the chat's addresses open the dock", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  Object.assign(door.signIns.find((s) => s.harness === "claude code")!, { state: "present", kind: "subscription" });
  door.assistants.setDefault("claude code");
  await pairFromLink(page, door.pairingLink());
  const menu = page.getByRole("navigation", { name: "Menu" });
  const sheets: [string, string, string, string][] = [
    ["sources", "Sources", "Your sources", "Sources"], ["sources/acc-1", "Sources", "Webmail", "Sources"], ["sources/all", "Sources", "All sources", "Sources"],
    ["approvals", "Approvals", "Waiting for you", "Approvals"], ["approvals/tasks", "Approvals", "Tasks", "Approvals"], ["approvals/earlier", "Approvals", "Earlier", "Approvals"],
  ];
  for (const [route, sheet, title, current] of sheets) {
    await page.evaluate((r) => void (location.hash = `#/${r}`), route);
    await page.getByRole("dialog", { name: sheet }).getByRole("heading", { name: title, exact: true, level: 1 }).waitFor();
    assert.deepEqual(await menuItems(menu, "[aria-current=page]"), [current], route);
  }
  const settings = page.getByRole("dialog", { name: "Settings" });
  const parts = settings.getByRole("navigation", { name: "Settings" });
  const sheetParts: [string, string, string][] = [
    ["settings", "General", "General"], ["settings/general", "General", "General"], ["settings/look", "Appearance", "Appearance"],
    ["assistant", "Assistant", "Assistant"], ["tasks", "Tasks", "Tasks"], ["settings/home", "Home & devices", "Home & devices"],
    ["settings/security", "Security", "Security"], ["settings/account", "Account", "Account"],
    ["settings/language", "General", "General"], ["settings/notices", "General", "General"], ["home", "Home & devices", "Home & devices"],
    ["devices", "Home & devices", "Home & devices"], ["settings/connect", "Account", "Account"],
  ];
  for (const [route, part, title] of sheetParts) {
    await page.evaluate((r) => void (location.hash = `#/${r}`), route);
    await settings.getByRole("heading", { name: title, exact: true, level: 1 }).waitFor();
    assert.deepEqual((await parts.locator("[aria-current=page]").allTextContents()).map((w) => w.replace(/(Claude Code|Not chosen|Not signed in|Dark|English|On|Off|Runs|Not everything runs|Needs you|\d+)$/, "")), [part], route);
    assert.deepEqual(await menuItems(menu, "[aria-current=page]"), ["(Settings)"], route);
    assert.equal(await settings.locator(".view").getAttribute("lang"), null, `${route}: every part speaks the chosen language`);
  }
  for (const gone of ["#/settings/nowhere", "#/settings/menu", "#/settings/device"]) {
    await page.evaluate((a) => void (location.hash = a), gone);
    await settings.getByText("This part of Settings doesn't exist.").waitFor();
  }
  await page.evaluate(() => void (location.hash = "#/settings"));
  for (const [name, at] of [["Tasks", "#/tasks"], ["Assistant", "#/assistant"], ["Home & devices", "#/settings/home"], ["Appearance", "#/settings/look"], ["General", "#/settings/general"], ["Security", "#/settings/security"], ["Account", "#/settings/account"]] as const) {
    await parts.getByRole("link", { name: new RegExp(`^${name}`) }).click();
    await until(() => hash(page) === at);
    await page.goBack();
    await until(() => hash(page) === "#/settings");
  }
  await page.evaluate(() => void (location.hash = "#/proposals"));
  await until(() => hash(page) === "#/approvals/tasks");
  await page.evaluate(() => void (location.hash = "#/nowhere"));
  await until(() => hash(page) === "#/");
  await onCanvas(page);
  assert.equal(await page.locator("#cv-stage").getAttribute("aria-hidden"), null);

  await page.evaluate(() => void (location.hash = "#/chat"));
  const dock = page.getByRole("dialog", { name: "Assistant" });
  await dock.getByRole("textbox", { name: "Your message" }).waitFor();
  assert.equal(await dock.locator(".chat").getAttribute("lang"), "en", "in the chosen language");
  await page.keyboard.press("Escape");
  await until(() => hash(page) === "#/");
  await until(async () => (await focused(page))?.startsWith("Ask your assistant") ?? false);
  await page.getByRole("button", { name: /^Ask your assistant/ }).click();
  await until(() => hash(page) === "#/chat");
  await dock.getByRole("button", { name: "Close" }).click();
  await until(() => hash(page) === "#/");
  await page.evaluate(() => void (location.hash = "#/chat/abc"));
  await dock.getByText("This conversation doesn't exist.").waitFor();
  await page.goto(`${door.address}/client/demo.html#/approvals/tasks`);
  await page.getByRole("dialog", { name: "Approvals" }).getByRole("heading", { name: "Tasks", exact: true, level: 1 }).waitFor();
  await until(() => page.locator(".sheet-approvals .smain").evaluate((el) => el.scrollTop === 0));
  await page.goto(`${door.address}/client/demo.html#/chat/7`);
  await until(() => page.evaluate(() => document.activeElement?.getAttribute("aria-label") === "Your message" && document.activeElement.closest("#dock-panel") !== null));
  assert.deepEqual(problems, []);
});

for (const [surface, colour] of [["tinted", "rgb(58, 44, 56)"], ["dark", SOLID]] as const) test(`the trusted surfaces stay on top: an approval in the dock is solid and nothing of the shell covers it in ${surface}`, { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await introDone(page);
  if (surface === "dark") await page.addInitScript(() => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: "dark", tint: "wall" })));
  await page.goto(`${door.address}/client/demo.html#/chat/7`);
  const card = page.getByRole("group", { name: "Approve this?" });
  await card.getByText("jan@verhuurutrecht.nl").waitFor();
  await card.getByRole("button", { name: "Approve", exact: true }).scrollIntoViewIfNeeded();
  await until(() => page.evaluate(() => document.getAnimations().every((a) => a.playState !== "running" || (a as CSSAnimation).animationName !== "dock-grow")));
  assert.equal(await page.locator(".yc-shell").getAttribute("data-look"), surface);
  assert.equal(await card.evaluate((el) => getComputedStyle(el).backgroundColor), colour);
  const covered = await card.evaluate((el) => {
    const box = el.closest(".turns-box")!.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    const top = Math.max(r.top, box.top), bottom = Math.min(r.bottom, box.bottom);
    const points = [[r.left + 8, top + 8], [r.right - 8, top + 8], [r.left + 8, bottom - 8], [r.right - 8, bottom - 8], [(r.left + r.right) / 2, (top + bottom) / 2]];
    return points.filter(([x, y]) => !el.contains(document.elementFromPoint(x!, y!))).length;
  });
  assert.equal(covered, 0, "the menu, the line and nothing of the conversation cover it");
  assert.deepEqual(problems, []);
});

test("the tour: once per device after the introduction, by keyboard, its first step moves the menu; skippable; again from Help", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { viewport: { width: 1680, height: 1050 } });
  Object.assign(door.signIns.find((s) => s.harness === "claude code")!, { state: "present", kind: "subscription" });
  await firstCanvas(page, { name: "Morning", city: "Utrecht", personal: true, business: false, wall: { photo: "lake-mcdonald" }, empty: true }, { tour: true });
  await page.goto(door.pairingLink());
  await page.locator(".intro[data-paired]").waitFor();
  await page.evaluate(() => void (location.hash = "#/"));
  await onCanvas(page);
  await page.getByRole("button", { name: "Your canvas is empty. Add a widget" }).waitFor();

  const tip = page.getByRole("dialog", { name: "Where do you want your menu?" });
  await tip.waitFor();
  await tip.getByText("Step 1 of 6").waitFor();
  await until(() => tip.evaluate((el) => el === document.activeElement));
  const top = tip.getByRole("radio", { name: "At the top" });
  assert.equal(await top.getAttribute("aria-checked"), "true");
  await top.focus();
  await page.keyboard.press("ArrowRight");
  await until(async () => (await menuAt(page)) === "left");
  const aimed = await page.locator(".spot").getAttribute("style");
  assert.equal(await tip.getByRole("radio", { name: "On the left" }).getAttribute("aria-checked"), "true");
  await until(async () => (await focused(page)) === "On the left");
  assert.equal(await page.evaluate(() => localStorage.getItem("yourcanvas-menu")), "left");
  await until(async () => (await tip.getAttribute("data-side")) === "right");
  await page.waitForTimeout(1200);
  assert.equal(await page.locator(".spot").getAttribute("style"), aimed);
  const [light, rail] = await page.evaluate(() => [".spot", "#cv-rail"].map((q) => { const r = document.querySelector(q)!.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; }));
  assert.deepEqual(light!.map(Math.round), [rail![0]! - 8, rail![1]! - 8, rail![2]! + 16, rail![3]! + 16].map(Math.round));

  await tip.getByRole("button", { name: "Next" }).click();
  const step = page.locator(".tip");
  await step.getByRole("heading", { name: "Your canvases" }).waitFor();
  await step.getByText("“Morning” is your first canvas. Add another with +", { exact: false }).waitFor();
  await page.keyboard.press("ArrowRight");
  await step.getByRole("heading", { name: "Your widgets go here" }).waitFor();
  await step.getByText("Ask your assistant for a widget, or add one from Discover.", { exact: false }).waitFor();
  await page.keyboard.press("ArrowLeft");
  await step.getByRole("heading", { name: "Your canvases" }).waitFor();
  await step.getByRole("button", { name: "Next" }).click();
  await step.getByRole("button", { name: "Next" }).click();
  await step.getByRole("heading", { name: "Your assistant" }).waitFor();
  await step.getByText("“What changed since this morning?”", { exact: false }).waitFor();
  await step.getByRole("button", { name: "Next" }).click();
  await step.getByRole("heading", { name: "Discover" }).waitFor();
  await step.getByText("Ready-made widgets to start from.", { exact: false }).waitFor();
  await step.getByRole("button", { name: "Next" }).click();
  await step.getByRole("heading", { name: "Help" }).waitFor();
  await step.getByText("Step 6 of 6").waitFor();
  await step.getByRole("button", { name: "Done" }).click();
  await until(async () => (await page.locator(".tip").count()) === 0);
  assert.equal(await focused(page), "Help", "back on Help, where the tips are");
  assert.equal(await page.evaluate(() => localStorage.getItem("yourcanvas-tour")), "seen");

  await page.reload();
  await onCanvas(page);
  await page.waitForTimeout(2200);
  assert.equal(await page.locator(".tip").count(), 0);

  await page.getByRole("button", { name: "Help" }).click();
  await page.getByRole("menuitem", { name: "Show the tips again" }).click();
  await tip.waitFor();
  await page.keyboard.press("Escape");
  await until(async () => (await page.locator(".tip").count()) === 0);
  assert.deepEqual(problems, []);
});

test("the tour's close button skips it for good; a device that never saw it gets it once its canvas opens", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await firstCanvas(page, { name: "Work", city: "", personal: false, business: true, wall: { photo: "denali" }, empty: false }, { tour: true });
  await page.goto(`${door.address}/client/demo.html#/settings/home`);
  await page.getByRole("dialog", { name: "Settings" }).getByRole("heading", { name: "Home & devices", exact: true }).waitFor();
  await page.waitForTimeout(2000);
  assert.equal(await page.locator(".tip").count(), 0, "only on the canvas");
  await page.evaluate(() => void (location.hash = "#/"));
  await page.evaluate(() => void (location.hash = "#/chat/7"));
  await page.getByRole("dialog", { name: "Assistant" }).getByText("What does Jan want about the boiler?").first().waitFor();
  await page.waitForTimeout(2000);
  assert.equal(await page.locator(".tip").count(), 0, "not over the dock");
  await page.getByRole("dialog", { name: "Assistant" }).getByRole("button", { name: "Close" }).click();
  await openCanvas(page, "Work");
  const tip = page.getByRole("dialog", { name: "Where do you want your menu?" });
  await tip.waitFor();
  await tip.getByRole("button", { name: "Close tips" }).click();
  await until(async () => (await page.locator(".tip").count()) === 0);
  assert.equal(await page.evaluate(() => localStorage.getItem("yourcanvas-tour")), "seen");
  assert.equal(await page.evaluate(() => localStorage.getItem("yourcanvas-widget-menu-told")), null, "not told");
  await page.waitForTimeout(2200);
  assert.equal(await page.locator(".tip").count(), 0, "not the one step in the same session");
  await page.reload();
  await page.getByRole("dialog", { name: "A widget's menu" }).waitFor();
  assert.equal(await tip.count(), 0, "not the tour again");
  await page.getByRole("dialog", { name: "A widget's menu" }).getByRole("button", { name: "Done" }).click();
  assert.equal(await page.evaluate(() => localStorage.getItem("yourcanvas-widget-menu-told")), "seen");
  await page.reload();
  await page.waitForTimeout(2200);
  assert.equal(await page.locator(".tip").count(), 0);
  assert.deepEqual(problems, []);
});

test("the tour marks a device as told how a widget's menu opens only when it reached the widgets step on a canvas with a widget; on an empty canvas it is not", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await firstCanvas(page, { name: "Morning", city: "", personal: true, business: false, wall: { photo: "lake-mcdonald" }, empty: false }, { tour: true });
  await page.goto(`${door.address}/client/demo.html#/`);
  await onCanvas(page);
  const step = page.locator(".tip");
  await step.getByText("Step 1 of 6").waitFor();
  await step.getByRole("button", { name: "Next" }).click();
  await step.getByText("Step 2 of 6").waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("yourcanvas-widget-menu-told")), null, "not before the widgets step");
  await step.getByRole("button", { name: "Next" }).click();
  await step.getByRole("heading", { name: "Widgets refresh themselves" }).waitFor();
  await until(async () => (await page.evaluate(() => localStorage.getItem("yourcanvas-widget-menu-told"))) === "seen");
  await step.getByRole("button", { name: "Close tips" }).click();
  await until(async () => (await step.count()) === 0);
  await page.reload();
  await onCanvas(page);
  await page.waitForTimeout(2200);
  assert.equal(await page.locator(".tip").count(), 0, `told already: ${await page.locator(".tip h2, .tip [role=heading]").allTextContents()}`);

  const empty = await setUp(t);
  await firstCanvas(empty.page, { name: "Morning", city: "Utrecht", personal: true, business: false, wall: { photo: "lake-mcdonald" }, empty: true }, { tour: true });
  await empty.page.goto(empty.door.pairingLink());
  await empty.page.locator(".intro[data-paired]").waitFor();
  await empty.page.evaluate(() => void (location.hash = "#/"));
  await onCanvas(empty.page);
  const tip = empty.page.locator(".tip");
  await tip.getByText("Step 1 of 6").waitFor();
  await tip.getByRole("button", { name: "Next" }).click();
  await tip.getByRole("button", { name: "Next" }).click();
  await tip.getByRole("heading", { name: "Your widgets go here" }).waitFor();
  await tip.getByRole("button", { name: "Next" }).click();
  await tip.getByRole("heading", { name: "Your assistant" }).waitFor();
  assert.equal(await empty.page.evaluate(() => localStorage.getItem("yourcanvas-widget-menu-told")), null, "not told on an empty canvas");
  assert.deepEqual(problems, []);
  assert.deepEqual(empty.problems, []);
});

test("in Dutch: the shell speaks the chosen language, its count and the home server's line too (a refused sign-in on it); the dock and Help too", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { locale: "nl-NL" });
  await introDone(page);
  await page.goto(`${door.address}/client/demo.html#/`);
  await onCanvas(page);
  assert.equal(await page.evaluate(() => document.documentElement.lang), "nl");
  assert.equal(await page.locator(".tile.is-text .yc-r-display").textContent(), today("nl"));
  const menu = page.getByRole("navigation", { name: "Menu" });
  assert.deepEqual(await menuItems(menu), ["Ontdekken", "Bronnen", "Goedkeuringen", "(Indelen)", "(Instellingen)", "(Help)"]);
  assert.equal(await menu.locator(".menu-count").textContent(), "10");
  assert.equal(await menu.getByRole("link", { name: /^Goedkeuringen/ }).getAttribute("aria-label"),
    "Goedkeuringen: 2 acties wachten op je goedkeuring en 8 taken wachten op je akkoord");
  await page.getByRole("link", { name: "Codex is uitgelogd" }).click();
  await page.getByRole("dialog", { name: "Instellingen" }).getByRole("region", { name: "Heeft je nodig" }).waitFor();
  await page.keyboard.press("Escape");
  await until(() => hash(page) === "#/");
  await page.getByRole("button", { name: /^Vraag je assistent/ }).click();
  const dock = page.getByRole("dialog", { name: "Assistent" });
  await dock.getByRole("button", { name: "Sluiten" }).waitFor();
  assert.equal(await dock.locator(".chat").getAttribute("lang"), "nl", "the dock speaks Dutch too");
  await dock.getByRole("button", { name: "Sluiten" }).click();
  await page.getByRole("button", { name: "Help" }).click();
  await page.getByRole("menu", { name: "Help" }).waitFor();
  assert.deepEqual(await page.getByRole("menuitem").allTextContents(), ["Tips opnieuw bekijken", "Menu links zetten", "Vraag de assistent", "Feedback sturen", "Diagnose exporteren"]);
  assert.deepEqual(problems, []);
});

test("the home server's line shows only while something is wrong or needs you: gone while everything runs, with no room kept for it on a phone; back with a problem, leading to Settings › Home", { timeout: 90_000 }, async (t) => {
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    const { door, page, problems } = await setUp(t, { viewport: { width, height } });
    Object.assign(door.signIns.find((s) => s.harness === "claude code")!, { state: "present", kind: "subscription" });
    door.assistants.setDefault("claude code");
    door.flags.assistantRunning = true;
    Object.assign(door.flags, { newer: "0.0.99" });
    await firstCanvas(page, { name: "Weekend", city: "Utrecht", personal: true, business: true, wall: { colour: "#2d4a5e" }, empty: false });
    await pairFromLink(page, door.pairingLink());
    const line = page.locator(".home-line");
    const note = page.locator(".upd-e .upd-b");
    await note.waitFor();
    await page.waitForTimeout(1500);
    assert.equal(await line.count(), 0, `${width}: nothing wrong and nothing needs you, no line`);
    const box = async (l: Locator) => (await l.boundingBox())!;
    const apart = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
      a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
    const dock = await box(page.locator("#dock-open"));
    assert.ok(apart(await box(note), dock), `${width}: the note clear of the assistant`);
    const stagePad = () => page.locator("#cv-stage").evaluate((el) => getComputedStyle(el).paddingBottom);
    if (width === 390) {
      const n = await box(note);
      assert.equal(Math.round(n.y + n.height), Math.round(dock.y + dock.height));
      assert.equal(await stagePad(), "88px");
    }
    door.flags.assistantRunning = false;
    await page.reload();
    await onCanvas(page);
    await page.locator(".upd-card").waitFor();
    await line.waitFor();
    const card = await box(page.locator(".upd-card"));
    assert.ok(card.y + card.height <= (await box(line)).y, `${width}: the update's card above the line`);
    await line.getByText("The assistant isn't running right now").waitFor();
    assert.equal(await line.getAttribute("href"), "#/settings/home");
    await note.waitFor();
    await page.waitForTimeout(1500);
    const [l, n] = [await box(line), await box(note)];
    assert.ok(apart(l, dock) && apart(n, l) && apart(n, dock), `${width}: the line, the note and the assistant apart`);
    if (width === 390) assert.equal(await stagePad(), "136px", "the canvas's end above the line");
    await line.click();
    await page.getByRole("dialog", { name: "Settings" }).locator(".home-part").getByRole("heading", { name: "Home & devices", exact: true, level: 1 }).waitFor();
    assert.deepEqual(problems, []);
  }
});

for (const lang of ["en", "nl"] as const) test(`at 390 wide the assistant engine's away line says all of it (${lang}): its words on two lines rather than cut short, Try again beside them, clear of the assistant's button`, { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  door.flags.assistantRunning = true;
  door.canvases.canvas({ name: "Weekend", wall: { colour: "#2d4a5e" } });
  await introDone(page);
  await pairFromLink(page, door.pairingLink());
  await page.evaluate((l) => localStorage.setItem("yourcanvas-language", l), lang);
  await page.reload();
  await onCanvas(page);
  await page.getByRole("main", { name: "Weekend" }).getByRole("heading", { level: 1, name: "Weekend" }).waitFor({ timeout: 15_000 });
  door.flags.assistantDown = true;
  door.endAssistantStreams();
  const line = page.locator(".home-line");
  const words = lang === "nl" ? "Je assistent is nu niet bereikbaar. Probeer het zo opnieuw." : "Your assistant can't be reached right now. Try again in a moment.";
  await line.getByRole("status").getByText(words).waitFor();
  await line.getByRole("button", { name: lang === "nl" ? "Opnieuw" : "Try again", exact: true }).waitFor();
  const seen = await page.evaluate(() => {
    const l = document.querySelector(".home-line")!, s = l.querySelector("[role=status]") as HTMLElement, b = l.querySelector("button")!;
    const [lb, sb, bb, db] = [l, s, b, document.getElementById("dock-open")!].map((e) => e.getBoundingClientRect());
    return {
      cut: s.scrollWidth > s.clientWidth + 1 || s.scrollHeight > s.clientHeight + 1,
      lines: Math.round(sb.height / parseFloat(getComputedStyle(s).lineHeight)),
      buttonInside: bb.left >= sb.right && bb.right <= lb.right + 0.5 && bb.top >= lb.top && bb.bottom <= lb.bottom + 0.5,
      onScreen: lb.left >= 0 && lb.right <= innerWidth,
      clearOfDock: lb.bottom <= db.top,
    };
  });
  assert.deepEqual(seen, { cut: false, lines: 2, buttonInside: true, onScreen: true, clearOfDock: true });
  if (process.env.YC_SHOTS) await page.waitForTimeout(1500);
  await shot(page, `f25-away-${lang}-390`);
  assert.deepEqual(problems, []);
});

test("the pencil, Settings and Help are round icons without words, in the bar and the strip, in English and Dutch: each named, its name its tooltip, a ring by keyboard, at least 32px", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { viewport: { width: 1280, height: 800 } });
  await introDone(page);
  for (const lang of ["en", "nl"] as const) {
    for (const at of ["top", "left"] as const) {
      await page.goto(`${door.address}/client/demo.html#/`);
      await page.evaluate(([l, m]) => (localStorage.setItem("yourcanvas-language", l), localStorage.setItem("yourcanvas-menu", m)), [lang, at] as const);
      await page.reload();
      await onCanvas(page);
      await page.waitForTimeout(1200);
      const menu = page.getByRole("navigation", { name: "Menu" });
      const [arrange, settings, help] = lang === "en" ? ["Arrange", "Settings", "Help"] : ["Indelen", "Instellingen", "Help"];
      const items = await menuItems(menu);
      assert.deepEqual(items.slice(-3), [`(${arrange})`, `(${settings})`, `(${help})`], `${lang} ${at}: the last three are icons`);
      assert.equal(items[items.indexOf(lang === "en" ? "Sources" : "Bronnen") + 1], lang === "en" ? "Approvals" : "Goedkeuringen", `${lang} ${at}: Approvals, in words, right after Sources`);
      for (const [item, name] of [[menu.getByRole("button", { name: arrange, exact: true }), arrange], [menu.getByRole("link", { name: settings, exact: true }), settings], [menu.getByRole("button", { name: help, exact: true }), help]] as const) {
        assert.equal(await item.getAttribute("title"), name, `${lang} ${at}: ${name} is its own tooltip`);
        const box = (await item.boundingBox())!;
        assert.ok(box.width >= 32 && box.height >= 32, `${lang} ${at}: ${name} is at least 32px (${box.width}×${box.height})`);
        assert.ok(Math.abs(box.width - box.height) < 0.5, `${lang} ${at}: ${name} is as wide as it is tall`);
        assert.equal(await item.evaluate((el) => getComputedStyle(el).borderRadius), "50%", `${lang} ${at}: ${name} is round`);
        assert.ok(box.x >= 0 && box.y >= 0 && box.x + box.width <= 1280 && box.y + box.height <= 800, `${lang} ${at}: ${name} in the window`);
      }
      await menu.getByRole("link", { name: new RegExp(`^${lang === "en" ? "Approvals" : "Goedkeuringen"}`) }).focus();
      for (const name of [arrange, settings, help]) {
        await page.keyboard.press("Tab");
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), name);
        assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle), "none", `${lang} ${at}: ${name} shows its ring`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

const moving = (page: Page) => page.evaluate(() => document.getAnimations().flatMap((a) => {
  if ("animationName" in a) return ["m-fade-in", "m-fade-out", "fade-in", "fade-out"].includes((a as CSSAnimation).animationName) ? [] : [(a as CSSAnimation).animationName];
  const p = (a as CSSTransition).transitionProperty;
  return ["opacity", "background-color", "color", "box-shadow", "border-color", "border-bottom-color", "outline-color"].includes(p) ? [] : [p];
}));

const frames = (menu: Locator) => menu.evaluate((el) => {
  const anims = el.getAnimations();
  const at = () => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, opacity: Number(getComputedStyle(el).opacity) }; };
  for (const a of anims) { a.pause(); a.currentTime = 0; }
  const first = at();
  for (const a of anims) a.finish();
  return { names: anims.map((a) => (a as CSSAnimation).animationName), first, last: at() };
});

test("a small menu opens where it belongs: its first frame by its button, faded, a few pixels below; never flying in from the corner", { timeout: 60_000 }, async (t) => {
  for (const [width, height, name] of [[1440, 900, "Help"], [390, 844, "Menu"]] as const) {
    const { door, page, problems } = await setUp(t, { viewport: { width, height } });
    await introDone(page);
    await page.goto(`${door.address}/client/demo.html#/`);
    await onCanvas(page);
    const button = page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name, exact: true });
    await page.addStyleTag({ content: ".yc-shell .pop { animation-play-state: paused !important; }" });
    await button.click();
    const menu = page.getByRole("menu", { name });
    await menu.waitFor({ state: "attached" });
    const { names, first, last } = await frames(menu);
    const by = (await button.boundingBox())!;
    assert.deepEqual(names, ["m-rise-s"], `${width}: it rises`);
    assert.ok(Math.abs(last.y - (by.y + by.height + 8)) < 1 && last.x > by.x - 400, `${width}: at rest under its button (${JSON.stringify(last)})`);
    assert.equal(first.x, last.x, `${width}: no sideways move`);
    assert.ok(first.y > last.y && first.y - last.y <= 8, `${width}: it starts a few pixels below where it comes to rest, not in the corner (${first.y} → ${last.y})`);
    assert.equal(first.opacity, 0, `${width}: and faded`);
    assert.deepEqual(problems, []);
  }
});

test("a small menu of the canvas closes when a sheet or the assistant's panel opens over it", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await introDone(page);
  await page.goto(`${door.address}/client/demo.html#/`);
  await onCanvas(page);
  for (const to of ["#/settings", "#/chat/7"]) {
    await page.locator("#bar-canvases .tab").click();
    await page.getByRole("menu", { name: "Canvases" }).waitFor();
    await page.evaluate((to) => void (location.hash = to), to);
    await page.getByRole("dialog", { name: to === "#/settings" ? "Settings" : "Assistant" }).waitFor();
    await until(async () => (await page.locator(".pop").count()) === 0);
    await page.evaluate(() => void (location.hash = "#/"));
    await until(() => hash(page) === "#/");
    await page.waitForTimeout(400);
  }
  await page.locator("#bar-help").click();
  await page.getByRole("menu", { name: "Help" }).waitFor();
  await page.evaluate(() => void (location.hash = "#/settings"));
  await page.getByRole("dialog", { name: "Settings" }).waitFor();
  await until(async () => (await page.locator(".pop").count()) === 0);
  assert.deepEqual(problems, []);
});

test("at 390 wide the canvases menu of a canvas with a 60-character name stays inside the window, the name wrapped and whole", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { viewport: { width: 390, height: 844 } });
  const name = "Alles voor de verbouwing van de keuken en de badkamer in mei";
  assert.equal(name.length, 60);
  door.canvases.canvas({ name });
  await pairFromLink(page, door.pairingLink());
  await page.locator("#bar-canvases .tab").click();
  const menu = page.getByRole("menu", { name: "Canvases" });
  await menu.waitFor();
  await settled(page);
  const r = (await menu.boundingBox())!;
  assert.ok(r.x >= 16 && r.x + r.width <= 390 - 16, `inside the window: ${JSON.stringify(r)}`);
  const item = menu.getByRole("menuitemradio", { name });
  const words = await item.locator("span:not(.ico)").evaluate((el) => ({
    whole: el.scrollWidth <= el.clientWidth && el.parentElement!.scrollWidth <= el.parentElement!.clientWidth,
    lines: Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)),
    inside: el.getBoundingClientRect().right <= el.closest(".pop")!.getBoundingClientRect().right,
  }));
  assert.ok(words.whole && words.inside, `not cut: ${JSON.stringify(words)}`);
  assert.ok(words.lines >= 2, `wrapped: ${JSON.stringify(words)}`);
  assert.deepEqual(problems, []);
});

test("with reduced motion the shell fades only: arriving, a screen, the menu moving, the dock, the tour", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { reducedMotion: "reduce" });
  await firstCanvas(page, { name: "Morning", city: "", personal: true, business: false, wall: { photo: "lake-mcdonald" }, empty: false }, { tour: true });
  await page.goto(`${door.address}/client/demo.html#/`);
  await onCanvas(page);
  assert.deepEqual(await moving(page), []);
  const tip = page.getByRole("dialog", { name: "Where do you want your menu?" });
  await tip.waitFor({ timeout: 1000 });
  assert.deepEqual(await moving(page), []);
  await tip.getByRole("radio", { name: "On the left" }).click();
  assert.deepEqual(await moving(page), []);
  await tip.getByRole("button", { name: "Close tips" }).click();
  await page.getByRole("button", { name: "Help" }).click();
  assert.deepEqual((await frames(page.getByRole("menu", { name: "Help" }))).names, [], "nothing moves a small menu");
  await page.keyboard.press("Escape");
  await openFromMenu(page, "Sources");
  assert.deepEqual(await moving(page), []);
  await page.getByRole("heading", { name: "Sources", exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Ask your assistant/ }).click();
  assert.deepEqual(await moving(page), []);
  assert.deepEqual(problems, []);
});

test("on a narrow window the bar keeps Approvals and one menu button, by the width alone: its list has the rest with their words, marks where you are, goes where each icon went; Escape, a click outside and focus", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { viewport: { width: 390, height: 844 } });
  await introDone(page);
  await page.goto(`${door.address}/client/demo.html#/`);
  await onCanvas(page);
  await page.waitForTimeout(1200);
  const menu = page.getByRole("navigation", { name: "Menu" });
  const button = menu.getByRole("button", { name: "Menu", exact: true });
  const list = page.getByRole("menu", { name: "Menu" });
  assert.deepEqual(await menuItems(menu), ["Approvals", "(Menu)"], "Approvals and the menu button only");
  assert.equal(await menu.getByRole("link", { name: /^Approvals/ }).locator(".menu-count").textContent(), "10", "Approvals keeps its count");
  const name = page.locator("#bar-canvases .tab");
  assert.equal(await name.locator("span").first().evaluate((el) => el.scrollWidth <= el.clientWidth), true, "the name is not cut");
  assert.ok(await name.locator("svg").isVisible(), "its chevron shows");
  assert.ok(await page.locator("#bar-canvases .plus").isVisible(), "and the plus");

  await button.click();
  await list.waitFor();
  assert.equal(await button.getAttribute("aria-expanded"), "true");
  assert.equal(await button.locator("svg").getAttribute("viewBox"), "0 0 14 14", "a cross while open");
  assert.deepEqual(await list.getByRole("menuitem").allTextContents(), ["Discover", "Sources", "Arrange", "Settings", "Help"]);
  assert.equal(await list.getByRole("separator").count(), 1, "a line above Settings");
  assert.equal(await focused(page), "Discover");
  assert.equal(await list.locator("[aria-current]").count(), 0);
  await page.keyboard.press("ArrowDown");
  assert.equal(await focused(page), "Sources");
  await page.keyboard.press("Escape");
  assert.equal(await list.count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement?.id), "bar-more", "the focus back on the button");
  assert.equal(await button.getAttribute("aria-expanded"), "false");
  await button.click();
  await list.waitFor();
  await button.click();
  assert.equal(await list.count(), 0, "the cross closes it");
  await button.click();
  await list.waitFor();
  await page.mouse.click(4, 420);
  assert.equal(await list.count(), 0, "a click outside closes it");

  for (const [item, at, sheet] of [["Sources", "#/sources", "Sources"], ["Discover", "#/ideas", "Discover"], ["Settings", "#/settings", "Settings"]] as const) {
    await button.click();
    await list.getByRole("menuitem", { name: item }).click();
    assert.equal(await list.count(), 0, "choosing closes it");
    await until(() => hash(page) === at);
    await page.getByRole("dialog", { name: sheet }).waitFor();
    await page.keyboard.press("Escape");
    await until(() => hash(page) === "#/");
    await until(() => page.evaluate(() => document.activeElement?.id === "bar-more"));
  }
  await button.click();
  await list.getByRole("menuitem", { name: "Arrange" }).click();
  await until(async () => (await page.locator(".yc-shell.arranging").count()) === 1);
  await button.click();
  assert.equal(await list.getByRole("menuitem", { name: "Arrange" }).getAttribute("aria-current"), "true", "arranging is marked");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await until(async () => (await page.locator(".yc-shell.arranging").count()) === 0);
  await until(() => page.evaluate(() => document.activeElement?.id === "bar-more"));
  await button.click();
  await list.getByRole("menuitem", { name: "Help" }).click();
  await page.getByRole("menu", { name: "Help" }).waitFor();
  assert.equal(await button.getAttribute("aria-expanded"), "true");
  assert.equal(await focused(page), "Show the tips again");
  await page.keyboard.press("Escape");
  assert.equal(await page.getByRole("menu", { name: "Help" }).count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement?.id), "bar-more");

  for (const [width, items] of [[820, ["Approvals", "(Menu)"]], [821, ["Discover", "Sources", "Approvals", "(Arrange)", "(Settings)", "(Help)"]]] as const) {
    await page.setViewportSize({ width, height: 800 });
    await until(async () => JSON.stringify(await menuItems(menu)) === JSON.stringify(items));
  }
  await page.setViewportSize({ width: 600, height: 800 });
  await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
  await page.reload();
  await onCanvas(page);
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  assert.deepEqual(await page.getByRole("menu", { name: "Menu" }).getByRole("menuitem").allTextContents(), ["Ontdekken", "Bronnen", "Indelen", "Instellingen", "Help"]);
  assert.deepEqual(problems, []);
});

test("the tour's light on the widgets aims at where they come to rest while the canvas still slides after the menu moved", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { reducedMotion: "no-preference" });
  await firstCanvas(page, { name: "Morning", city: "", personal: true, business: false, wall: { photo: "lake-mcdonald" }, empty: false }, { tour: true });
  await page.goto(`${door.address}/client/demo.html#/`);
  await onCanvas(page);
  const tip = page.locator(".tip");
  await tip.getByText("Step 1 of 6").waitFor();
  await settled(page);
  await tip.getByRole("radio", { name: "On the left" }).click();
  const stage = page.locator("#cv-stage");
  await until(() => stage.evaluate((el) => el.getAnimations().length > 0));
  await stage.evaluate((el) => el.getAnimations().forEach((a) => { a.pause(); a.currentTime = 100; }));
  await tip.getByRole("button", { name: "Next" }).click();
  await tip.getByRole("button", { name: "Next" }).click();
  await tip.getByText("Step 3 of 6").waitFor();
  const aimed = await page.locator(".spot").getAttribute("style");
  await stage.evaluate((el) => el.getAnimations().forEach((a) => a.play()));
  await until(() => stage.evaluate((el) => el.getAnimations().length === 0));
  const [x, y, w, h] = await page.evaluate(() => {
    const r = document.querySelector("#cv-stage .cv-tiles > .tile:not(.is-text)")!.getBoundingClientRect();
    return [r.left - 8, Math.max(r.top, 0) - 8, r.width + 16, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0) + 16].map(Math.round);
  });
  const [sw, sh, sx, sy] = aimed!.match(/-?[\d.]+/g)!.map((n) => Math.round(+n));
  assert.deepEqual([sx, sy, sw, sh], [x, y, w, h], `the light where the widget rests: ${aimed}`);
  assert.deepEqual(problems, []);
});

test("a device that saw the tour before a widget's ••• went is told once, in one step, how a widget's menu opens; a device that never saw the tour reads it in the widgets step, and is not told again", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await firstCanvas(page, { name: "Morning", city: "", personal: true, business: false, wall: { photo: "lake-mcdonald" }, empty: false });
  await page.goto(`${door.address}/client/demo.html#/`);
  await onCanvas(page);
  await page.evaluate(() => localStorage.removeItem("yourcanvas-widget-menu-told"));
  await page.reload();
  await onCanvas(page);
  const tip = page.getByRole("dialog", { name: "A widget's menu" });
  await tip.waitFor();
  await tip.getByText("Right-click a widget to refresh it, resize it or take it off your canvas.").waitFor();
  assert.equal(await tip.getByText(/Step \d+ of/).count(), 0, "no step count");
  assert.equal(await tip.locator(".dots i").count(), 0, "no dots");
  assert.deepEqual([await tip.getByRole("button", { name: "Done" }).count(), await tip.getByRole("button", { name: "Next" }).count(), await tip.getByRole("button", { name: "Previous" }).count()], [1, 0, 0]);
  await settled(page);
  const pointed = await page.locator(".spot").evaluate((s) => {
    const r = s.getBoundingClientRect();
    const tile = document.elementsFromPoint(r.left + r.width / 2, r.top + r.height / 2).map((e) => e.closest(".cv-tiles > .tile")).find(Boolean);
    return tile ? { text: tile.classList.contains("is-text") } : null;
  });
  assert.deepEqual(pointed, { text: false }, "a widget, not the greeting");
  await tip.getByRole("button", { name: "Done" }).click();
  await until(async () => (await page.locator(".tip").count()) === 0);
  assert.equal(await page.evaluate(() => localStorage.getItem("yourcanvas-widget-menu-told")), "seen");
  await page.reload();
  await onCanvas(page);
  await page.waitForTimeout(2200);
  assert.equal(await page.locator(".tip").count(), 0, "once");

  await page.evaluate(() => (localStorage.removeItem("yourcanvas-tour"), localStorage.removeItem("yourcanvas-widget-menu-told")));
  await page.reload();
  await onCanvas(page);
  const step = page.locator(".tip");
  await step.getByText("Step 1 of 6").waitFor();
  await step.getByRole("button", { name: "Next" }).click();
  await step.getByRole("button", { name: "Next" }).click();
  await step.getByRole("heading", { name: "Widgets refresh themselves" }).waitFor();
  await step.getByText("Right-click a widget for its menu", { exact: false }).waitFor();
  for (let i = 3; i < 6; i++) await step.getByRole("button", { name: "Next" }).click();
  await step.getByText("Step 6 of 6").waitFor();
  await step.getByRole("button", { name: "Done" }).click();
  await until(async () => (await page.locator(".tip").count()) === 0);
  assert.equal(await page.evaluate(() => localStorage.getItem("yourcanvas-widget-menu-told")), "seen");
  await page.reload();
  await onCanvas(page);
  await page.waitForTimeout(2200);
  assert.equal(await page.locator(".tip").count(), 0, "not told again");
  assert.deepEqual(problems, []);
});

test("the assistant opened 100, 500 and 1000 ms after the canvas appears opens in its place at its full size, on a phone and a computer", { timeout: 120_000 }, async (t) => {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  for (const [w, h] of [[390, 844], [1440, 900]] as const) {
    for (const after of [100, 500, 1000]) {
      const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: w, height: h }, locale: "en-US", reducedMotion: "no-preference" });
      const page = await context.newPage();
      const problems: string[] = [];
      page.on("pageerror", (e) => problems.push(e.message));
      await introDone(page);
      await page.goto(`${door.address}/client/demo.html#/`);
      await page.locator(".yc-shell.enter #cv-stage h1").waitFor();
      await page.waitForTimeout(after);
      await page.locator("#dock-open").click();
      const panel = page.locator("#dock-panel");
      await panel.locator(".talk-foot textarea").waitFor();
      await page.waitForTimeout(500);
      const at = `${w}×${h}, ${after} ms`;
      const p = await panel.boundingBox();
      if (w < 560) assert.ok(p && p.x === 0 && p.y <= 0 && p.width === w && p.y + p.height >= h, `${at}: the sheet over the whole phone: ${JSON.stringify(p)}`);
      else assert.ok(p && p.width === 460 && p.height > 600 && p.x + p.width <= w && p.y > 0, `${at}: the panel at its full size: ${JSON.stringify(p)}`);
      const hits = await panel.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return [[r.left + 40, r.top + 60], [r.left + r.width / 2, r.top + r.height / 2]].map(([x, y]) => el.contains(document.elementFromPoint(x!, y!)));
      });
      assert.deepEqual(hits, [true, true], `${at}: the whole panel shows`);
      assert.deepEqual(problems, [], at);
      await context.close();
    }
  }
});

test("the assistant engine out of reach while a canvas shows: the canvas keeps what it read, the line says why with Try again, no new canvas; back, it all returns by itself", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.flags.assistantRunning = true;
  door.canvases.canvas({ name: "Weekend", wall: { colour: "#2d4a5e" } });
  await introDone(page);
  door.flags.assistantDown = true;
  await pairFromLink(page, door.pairingLink());
  await page.locator(".cv-none").getByText("Your assistant can't be reached right now. Try again in a moment.").waitFor();
  door.flags.assistantDown = false;
  const canvas = page.getByRole("main", { name: "Weekend" });
  await canvas.getByRole("heading", { level: 1, name: "Weekend" }).waitFor({ timeout: 15_000 });
  const plus = page.getByRole("button", { name: "New canvas" });
  await plus.first().waitFor();
  door.flags.assistantDown = true;
  door.endAssistantStreams();
  const line = page.locator(".home-line");
  await line.getByRole("status").getByText("Your assistant can't be reached right now. Try again in a moment.").waitFor();
  assert.equal(await canvas.getByRole("heading", { level: 1, name: "Weekend" }).count(), 1, "the canvas stays as it was read");
  assert.equal(await plus.count(), 0, "no new canvas, which could not be made");
  await line.getByRole("button", { name: "Try again" }).click();
  await page.waitForTimeout(500);
  assert.equal(await line.getByRole("status").count(), 1, "still out of reach: still said");
  door.flags.assistantDown = false;
  await plus.first().waitFor({ timeout: 15_000 });
  await until(async () => (await line.getByRole("status").count()) === 0);
  assert.deepEqual(problems, []);
});
