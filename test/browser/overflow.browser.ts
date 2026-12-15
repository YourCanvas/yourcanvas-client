import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test, type TestContext } from "node:test";
import { canonical } from "@yourcanvas/protocol/canonical";
import { chromium, type Browser, type Page } from "playwright-core";
import type { Task } from "../../src/lib/types.ts";
import { headView, steps } from "../support/tiles.ts";
import { builtClient } from "../support/build.ts";
import { testDir } from "../support/dir.ts";
import { withIdeas } from "../support/ideas.ts";
import { pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { hold, rightClick } from "../support/widget-menu.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const EMAIL = "annemarie.vandenberghe-jansen@voorbeeld.test";
const URL = "https://mcp.een-organisatie-met-een-heel-lange-domeinnaam.test/api/v1/connect/servers/jouw-eigen-werkruimte-0123456789";
const WORD = "Gemeentebelastingaanslagenoverzichtspagina";
const SIZES = [[1440, 900], [1280, 800], [390, 844]] as const;

function longContent(d: StandInFrontDoor) {
  const morning = withIdeas(d);
  d.engine.accounts[0]!.name = EMAIL;
  const long = d.canvases.canvas({ name: `${WORD} ${EMAIL}`, wall: { colour: "#335577" }, greeting: false });
  const task = (name: string): Task => ({ name, kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox" }] }, accounts: ["acc-1"], when: "by hand", on: true });
  d.tasks.add(task(`Inbox of ${EMAIL}`));
  d.tasks.add(task(WORD));
  const ok = { at: Date.now() - 60_000, run: 1, problem: null, running: false, source: [{ account: "acc-1", source: "webmail", name: EMAIL }] };
  const inbox = d.canvases.addTile({ task: `Inbox of ${EMAIL}`, label: `Inbox of ${EMAIL}`, view: headView() }, { ...ok, ...steps({ title: `${WORD} ${URL}` }) });
  const saved = d.canvases.addTile({ task: WORD, label: WORD, view: headView() }, { ...ok, ...steps({ title: EMAIL }) }, { leftAt: Date.now() - 864e5 });
  d.canvases.place(morning, inbox);
  d.canvases.place(long, inbox);
  d.engine.mcp.remotes.push({ url: URL, name: URL, asks: "sign-in", issuer: "https://accounts.een-organisatie-met-een-heel-lange-domeinnaam.test", needsClient: true,
    tools: [{ name: `find_${WORD.toLowerCase()}`, title: WORD, description: `${WORD} ${URL}`, input: { type: "object", properties: {} }, hints: { readOnly: true } }] });
  const server = d.engine.mcp.add(URL, EMAIL).account;
  const action = d.engine.actions[0]!;
  action.input = canonical({ to: EMAIL, subject: `${WORD} ${URL}`, body: `${WORD}\n${URL}` });
  action.fields = canonical({ account: { id: "acc-1", source: "webmail", name: EMAIL }, digest: action.digest, engine: "stand-in", expiresAt: action.expiresAt,
    inputSha256: createHash("sha256").update(action.input).digest("hex"), nonce: "n1", operation: "send" });
  d.devices.push({ id: "dev-long", name: `${WORD} ${EMAIL}`, publicKey: "AAAA", fingerprint: "0a1b-2c3d-4e5f-6a7b", pairedAt: new Date().toISOString(), addedBy: "dev-x", revokedAt: null, revokedBy: null });
  Object.assign(d.signIns.find((x) => x.harness === "claude code")!, { state: "present", kind: "subscription" });
  d.assistants.setDefault("claude code");
  return { inbox, saved, server, long };
}

function sideways(): string[] {
  const STRIPS = "pre, .srail nav, .opts[data-swipe]";
  const found: string[] = [];
  const name = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${[...el.classList].slice(0, 3).map((c) => `.${c}`).join("")}`;
  const path = (el: Element) => [el.parentElement?.parentElement, el.parentElement, el].filter(Boolean).map((e) => name(e!)).join(" > ");
  const shown = (el: Element) => {
    for (let e: Element | null = el; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.display === "none" || s.visibility === "hidden" || e.closest("[inert], [aria-hidden=true], .yc-sr-only")) return false;
      const box = e.getBoundingClientRect();
      if (box.width <= 1 && box.height <= 1 && s.overflow !== "visible") return false;
    }
    return el.getClientRects().length > 0;
  };
  const root = document.scrollingElement!;
  if (root.scrollWidth > root.clientWidth + 1) found.push(`the page scrolls sideways by ${root.scrollWidth - root.clientWidth}px`);
  for (const el of document.querySelectorAll("body *")) {
    const s = getComputedStyle(el);
    if ((s.overflowX === "auto" || s.overflowX === "scroll") && el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0 && !el.matches(STRIPS) && shown(el)) {
      found.push(`scrolls sideways by ${el.scrollWidth - el.clientWidth}px: ${path(el)}`);
    }
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;
    if (!el || !node.textContent?.trim() || !shown(el)) continue;
    range.selectNodeContents(node);
    const text = range.getBoundingClientRect();
    if (text.width === 0) continue;
    const em = parseFloat(getComputedStyle(el).fontSize);
    if (node.textContent.trim().length > 3 && range.getClientRects().length > 2 && text.width < 2.5 * em) {
      found.push(`squeezed to ${Math.round(text.width)}px: "${node.textContent.trim().slice(0, 40)}" in ${path(el)}`);
    }
    for (let clip = el as Element | null; clip; clip = clip.parentElement) {
      const s = getComputedStyle(clip);
      if (s.textOverflow === "ellipsis" && s.overflowX !== "visible") break;
      if (s.overflowX === "visible" && clip !== document.body) continue;
      if (clip.matches(STRIPS)) break;
      const box = clip.getBoundingClientRect();
      const right = Math.min(box.left + clip.clientLeft + clip.clientWidth, innerWidth);
      if (text.right > right + 1) found.push(`cut off by ${Math.round(text.right - right)}px: "${node.textContent.trim().slice(0, 40)}" in ${path(el)}`);
      break;
    }
  }
  for (const stage of document.querySelectorAll(".cv-stage")) {
    if (!shown(stage) || stage.scrollHeight <= stage.clientHeight + 1) continue;
    const box = stage.getBoundingClientRect();
    const across = [...document.querySelectorAll(".dock-open, .home-line")].map((e) => e.getBoundingClientRect()).filter((r) => r.width > box.width / 2 || (r.width > 0 && box.width < 561));
    const shows = Math.min(box.bottom, ...across.map((r) => r.top));
    const lowest = Math.max(box.top, ...[...stage.querySelectorAll(".cv-tiles > :is(.tile, .cv-empty)")].map((t) => t.getBoundingClientRect().bottom + stage.scrollTop));
    if (lowest + 17 <= shows) found.push(`the canvas scrolls down by ${stage.scrollHeight - stage.clientHeight}px though its widgets end ${Math.round(shows - lowest)}px above the bottom of what it shows`);
  }
  for (const menu of document.querySelectorAll("[role=menu]")) {
    if (!shown(menu)) continue;
    const parts = [...menu.querySelectorAll("[role=separator], [role=menuitem], [role=menuitemradio], [role=group]")].filter((e) => !e.parentElement?.closest("[role=group]"));
    if (parts[0]?.matches("[role=separator]")) found.push(`a line above the first item of the menu "${menu.getAttribute("aria-label")}"`);
    if (parts.at(-1)?.matches("[role=separator]")) found.push(`a line below the last item of the menu "${menu.getAttribute("aria-label")}"`);
  }
  return [...new Set(found)];
}

async function setUp(t: TestContext, width: number, height: number, lang: "en" | "nl") {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const ids = longContent(door);
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height }, locale: lang === "nl" ? "nl-NL" : "en-US", reducedMotion: "reduce",
    ...(width < 500 ? { isMobile: true, hasTouch: true } : {}) });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, door.pairingLink());
  if (lang === "nl") await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
  return { door, page, problems, ...ids };
}

async function look(page: Page, hash: string, shotName: string): Promise<string[]> {
  await page.evaluate((h) => void (location.hash = h), hash);
  await page.waitForTimeout(900);
  await shot(page, shotName);
  return (await page.evaluate(sideways)).map((f) => `${hash}: ${f}`);
}

for (const lang of ["en", "nl"] as const) {
  for (const [width, height] of SIZES) {
    test(`long emails, addresses and Dutch words wrap or end in an ellipsis on every main screen, nothing scrolls sideways: ${lang} at ${width}×${height}`, { timeout: 180_000 }, async (t) => {
      const { page, problems, inbox, saved, server } = await setUp(t, width, height, lang);
      await page.reload();
      await page.locator(".yc-shell").waitFor();
      const screens = [
        "#/", "#/library", `#/library/widget/${inbox}`, `#/library/widget/${saved}`, "#/ideas", "#/ideas/inbox", `#/open/${inbox}`,
        "#/sources", "#/sources/all", "#/sources/acc-1", "#/sources/source/webmail", "#/assistant/mcp", `#/assistant/mcp/${server}`,
        "#/settings/general", "#/settings/home", "#/devices", "#/settings/account", "#/tasks", `#/tasks/${encodeURIComponent(`Inbox of ${EMAIL}`)}`,
        "#/approvals", "#/chat",
      ];
      const found: string[] = [];
      const named = (what: string) => `overflow-${lang}-${width}-${what}`;
      for (const hash of screens) found.push(...await look(page, hash, named(hash.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "canvas")));
      await page.evaluate(() => void (location.hash = "#/devices"));
      await page.locator(".add-device-start button").first().click();
      await page.locator("section.add-device").waitFor();
      found.push(...await look(page, "#/devices", named("add-device")));
      found.push(...await look(page, "#/approvals/act-1", named("approval")));
      await page.keyboard.press("Escape");
      await page.locator("dialog.approval").waitFor({ state: "detached" });
      await page.evaluate(() => void (location.hash = "#/"));
      await page.locator(".cv-bar .tab").first().click();
      found.push(...await look(page, "#/", named("canvases-menu")));
      await page.getByRole("menu").getByText(new RegExp(WORD)).first().click();
      found.push(...await look(page, "#/", named("long-canvas")));
      await page.locator(".cv-bar .tab-more").first().click().catch(() => {});
      found.push(...await look(page, "#/", named("long-canvas-menu")));
      await page.keyboard.press("Escape");
      const tile = page.locator(`.cv-tiles:not(.alone) .tile[data-tile="${inbox}"]`);
      await (width < 500 ? hold(page, tile) : rightClick(page, tile));
      found.push(...await look(page, "#/", named("widget-menu")));
      await page.keyboard.press("Escape");
      await page.evaluate(() => void (location.hash = "#/chat"));
      const box = page.getByRole("textbox").first();
      await box.fill(`${WORD} ${EMAIL} ${URL}`);
      await box.press("Enter");
      found.push(...await look(page, "#/chat", named("chat-sent")));
      await page.evaluate((h) => void (location.hash = h), `#/assistant/mcp/${server}`);
      await page.getByRole("button", { name: lang === "en" ? "Sign in" : "Inloggen", exact: true }).first().click();
      found.push(...await look(page, `#/assistant/mcp/${server}`, named("mcp-sign-in")));
      assert.deepEqual(found, [], `\n${found.join("\n")}`);
      assert.deepEqual(problems, []);
    });
  }
}

for (const lang of ["en", "nl"] as const) {
  for (const [width, height] of SIZES) {
    test(`the introduction with a long name, city and canvas name: nothing runs sideways, ${lang} at ${width}×${height}`, { timeout: 90_000 }, async (t) => {
      const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
      t.after(() => door.close());
      const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height }, locale: lang === "nl" ? "nl-NL" : "en-US", reducedMotion: "reduce",
        ...(width < 500 ? { isMobile: true, hasTouch: true } : {}) });
      t.after(() => context.close());
      const page = await context.newPage();
      const problems: string[] = [];
      page.on("pageerror", (e) => problems.push(e.message));
      await page.goto(door.address);
      await page.locator(".intro h1").first().waitFor();
      const found: string[] = [];
      const named = (what: string) => `overflow-intro-${lang}-${width}-${what}`;
      found.push(...await look(page, "#/welcome", named("welcome")));
      await page.evaluate(() => void (location.hash = "#/welcome/name"));
      await page.locator(".intro input").first().fill(WORD);
      found.push(...await look(page, "#/welcome/name", named("name")));
      await page.evaluate(() => void (location.hash = "#/welcome/canvas"));
      await page.locator(".intro #city").fill(`${WORD} ${EMAIL}`);
      await page.locator(".intro #name").fill(`${WORD} ${URL}`);
      found.push(...await look(page, "#/welcome/canvas", named("canvas")));
      found.push(...await look(page, "#/welcome/pair", named("pair")));
      assert.deepEqual(found, [], `\n${found.join("\n")}`);
      assert.deepEqual(problems, []);
    });
  }
}

async function arrange(page: Page, on: boolean) {
  const pencil = page.locator(".cv-bar button.icon.arrange");
  if (await pencil.isVisible()) await pencil.click();
  else {
    await page.locator("#bar-more").click();
    await page.getByRole("menuitemradio", { name: /^(Arrange|Indelen)$/ }).or(page.getByRole("menuitem", { name: /^(Arrange|Indelen)$/ })).first().click();
  }
  await page.locator(on ? ".cv-grid.arranging" : ".cv-grid:not(.arranging)").waitFor();
  await page.waitForTimeout(500);
}

const clearOfDock = (page: Page) => page.evaluate(() => {
  const s = document.querySelector(".cv-stage")!;
  s.scrollTop = s.scrollHeight;
  const dock = document.querySelector(".dock-open")!.getBoundingClientRect();
  return [...s.querySelectorAll(".cv-tiles > .tile")].map((t) => t.getBoundingClientRect())
    .filter((r) => r.right > dock.left && r.left < dock.right && r.bottom > dock.top + 1)
    .map((r) => `a widget ends at ${Math.round(r.bottom)}, under the dock from ${Math.round(dock.top)}`);
});

for (const [width, height] of [...SIZES, [1920, 800]] as const) {
  test(`the canvas scrolls only when its widgets reach past what it shows, arranging or not; then the last one scrolls clear of the dock: ${width}×${height}`, { timeout: 120_000 }, async (t) => {
    const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
    t.after(() => d.close());
    const c = d.canvases;
    const morning = c.canvas({ name: "Morning", wall: { photo: "denali" } });
    const ok = { at: Date.now() - 60_000, run: 1, problem: null, running: false, source: [] };
    const add = (name: string, at: Parameters<typeof c.place>[2]) => {
      d.tasks.add({ name, kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox" }] }, accounts: ["acc-1"], when: "by hand", on: true } as Task);
      return c.place(morning, c.addTile({ task: name, label: name, view: headView() }, { ...ok, ...steps({ title: name }) }), at);
    };
    add("Inbox", { wide: { x: 8, y: 0, w: 4, h: 4 }, medium: { x: 0, y: 2, w: 6, h: 3 } });
    add("Chats", { wide: { x: 12, y: 0, w: 4, h: 4 }, medium: { x: 6, y: 2, w: 6, h: 3 } });
    add("Timeline", { wide: { x: 0, y: 4, w: 4, h: 3 }, medium: { x: 0, y: 5, w: 6, h: 3 } });
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height }, locale: "en-US", reducedMotion: "reduce", ...(width < 500 ? { isMobile: true, hasTouch: true } : {}) });
    t.after(() => context.close());
    const page = await context.newPage();
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(e.message));
    await pairFromLink(page, d.pairingLink());
    await page.locator(".cv-grid .tile").first().waitFor();
    await page.waitForTimeout(600);
    const found: string[] = [];
    const stage = () => page.evaluate(() => { const s = document.querySelector(".cv-stage")!; return { scrolls: s.scrollHeight > s.clientHeight + 1 }; });
    found.push(...await look(page, "#/", `canvas-fit-${width}`));
    await arrange(page, true);
    found.push(...await look(page, "#/", `canvas-fit-${width}-arranging`));
    await arrange(page, false);
    add("Calendar", { wide: { x: 12, y: 8, w: 4, h: 4 }, medium: { x: 6, y: 8, w: 6, h: 6 }, narrow: { x: 0, y: 40, w: 8, h: 4 } });
    await page.reload();
    await page.locator(".cv-grid .tile").first().waitFor();
    await page.waitForTimeout(600);
    assert.equal((await stage()).scrolls, true, "widgets past the bottom scroll");
    assert.deepEqual(await clearOfDock(page), [], "the last widget scrolls clear of the dock");
    found.push(...await look(page, "#/", `canvas-reaches-${width}`));
    assert.deepEqual(found, [], `\n${found.join("\n")}`);
    assert.deepEqual(problems, []);
  });
}

for (const [width, height] of [[1440, 900], [1920, 800], [1100, 700]] as const) {
  test(`six rows of widgets fit above the dock, so one in its corner shows whole without scrolling, also in a short wide window: ${width}×${height}`, { timeout: 90_000 }, async (t) => {
    const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
    t.after(() => d.close());
    const c = d.canvases;
    const morning = c.canvas({ name: "Morning", wall: { photo: "denali" } });
    const ok = { at: Date.now() - 60_000, run: 1, problem: null, running: false, source: [] };
    for (const [name, wide, medium] of [["Inbox", { x: 8, y: 0, w: 4, h: 4 }, { x: 0, y: 2, w: 6, h: 3 }], ["Week", { x: 12, y: width === 1440 ? 4 : 2, w: 4, h: 4 }, { x: 6, y: 3, w: 6, h: 3 }]] as const) {
      d.tasks.add({ name, kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox" }] }, accounts: ["acc-1"], when: "by hand", on: true } as Task);
      c.place(morning, c.addTile({ task: name, label: name, view: headView() }, { ...ok, ...steps({ title: name }) }), { wide, medium });
    }
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height }, locale: "en-US", reducedMotion: "reduce" });
    t.after(() => context.close());
    const page = await context.newPage();
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(e.message));
    await pairFromLink(page, d.pairingLink());
    await page.locator(".cv-grid .tile").first().waitFor();
    await page.waitForTimeout(600);
    assert.deepEqual(await page.evaluate(() => { const s = document.querySelector(".cv-stage")!; return s.scrollHeight - s.clientHeight; }), 0, "nothing reaches past: no scroll");
    assert.deepEqual(await clearOfDock(page), []);
    assert.deepEqual(problems, []);
  });
}

for (const [width, height, wide, medium] of [[1440, 900, { x: 12, y: 5, w: 4, h: 4 }, undefined], [1100, 700, undefined, { x: 6, y: 3, w: 6, h: 4 }]] as const) {
  test(`a widget that ends in the dock's corner, though above the window's bottom, scrolls clear of the dock: ${width}×${height}`, { timeout: 90_000 }, async (t) => {
    const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
    t.after(() => d.close());
    const c = d.canvases;
    const morning = c.canvas({ name: "Morning", wall: { photo: "denali" } });
    d.tasks.add({ name: "Week", kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox" }] }, accounts: ["acc-1"], when: "by hand", on: true } as Task);
    const ok = { at: Date.now() - 60_000, run: 1, problem: null, running: false, source: [] };
    c.place(morning, c.addTile({ task: "Week", label: "Week", view: headView() }, { ...ok, ...steps({ title: "Week" }) }), { ...(wide ? { wide } : {}), ...(medium ? { medium } : {}) });
    const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height }, locale: "en-US", reducedMotion: "reduce" });
    t.after(() => context.close());
    const page = await context.newPage();
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(e.message));
    await pairFromLink(page, d.pairingLink());
    await page.locator(".cv-grid .tile").first().waitFor();
    await page.waitForTimeout(600);
    assert.deepEqual(await clearOfDock(page), []);
    assert.deepEqual(problems, []);
  });
}
