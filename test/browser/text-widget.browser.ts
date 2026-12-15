import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Locator, type Page } from "playwright-core";
import type { Task } from "../../src/lib/types.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { measure } from "../support/contrast.ts";
import { shot } from "../support/shots.ts";
import { pairFromLink } from "../support/intro.ts";
import { hold, rightClick } from "../support/widget-menu.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";
import { greetingLine } from "../../src/page/canvas/text.ts";
import { figureView, itemsView, steps } from "../support/tiles.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function door(t: TestContext) {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  return d;
}

async function device(t: TestContext, d: StandInFrontDoor, o: BrowserContextOptions = {}) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", ...o });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, d.pairingLink());
  return { page, problems };
}

const task = (name: string): Task => ({ name, kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox" }] }, accounts: ["acc-1"], when: "by hand", on: true });
const v = (as: "number" | "amount" | "text", value: string | number, more: object = {}) => ({ as, value, ...more });
const mail = [{ account: "acc-1", source: "webmail", name: "anna@webmail.test" }];

function morning(d: StandInFrontDoor, name: string | null = "Anna") {
  for (const n of ["gmail", "weather", "inbox"]) d.tasks.add(task(n));
  if (name) d.person.set(name);
  const c = d.canvases;
  const id = c.canvas({ name: "Morning", wall: { photo: "denali" } });
  const ok = { at: Date.now() - 4 * 60_000, run: 2, problem: null, running: false, source: mail };
  const gmail = c.place(id, c.addTile({ task: "gmail", label: "Gmail", view: figureView("paid this month", { as: "amount", currency: "EUR" }) }, { ...ok, ...steps({ n: 1840.5 }) }), "wide");
  const weather = c.place(id, c.addTile({ task: "weather", label: "Weather", sub: "Utrecht", view: figureView("Light rain from 15:00", { unit: "celsius" }) }, { ...ok, ...steps({ n: 7 }) }));
  const inbox = c.place(id, c.addTile({ task: "inbox", label: "Inbox", view: itemsView({ small: "small" }) }, { ...ok, ...steps({ items: [{ text: "Jan Smit", small: "Offerte keuken" }, { text: "Studio Haven", small: "Invoice 2026-114" }] }) }));
  const greeting = c.placements().find((p) => p.canvas === id && c.tiles().find((x) => x.id === p.tile)?.kind === "text")!;
  return { id, gmail, weather, inbox, greeting };
}

function zoneAt(hour: number): string {
  let offset = (((hour - new Date().getUTCHours()) % 24) + 24) % 24;
  if (offset > 14) offset -= 24;
  return offset === 0 ? "Etc/GMT" : `Etc/GMT${offset > 0 ? "-" : "+"}${Math.abs(offset)}`; // Etc/GMT-2 is two hours ahead
}

const text = (page: Page) => page.locator(".cv-grid > .tile.is-text");
const still = (page: Page) => until(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length === 0));
const openMenu = (page: Page) => rightClick(page, text(page));
const rows = (menu: Locator) => menu.locator(":scope > .pop-item > [role=menuitem], :scope > .pop-item > [role=group]").evaluateAll((els) => els.map((el) =>
  el.getAttribute("role") === "group"
    ? `${el.getAttribute("aria-label")}: ${[...el.querySelectorAll("[role=menuitemradio]")].map((b) => `${b.textContent}${b.getAttribute("aria-checked") === "true" ? " (chosen)" : ""}`).join(" | ")}`
    : [el.querySelector("span:not(.ico)")?.textContent, el.querySelector("small")?.textContent].filter(Boolean).join(" · ")));
const moreShown = (page: Page) => text(page).locator(".tile-more").evaluate((b) => { const c = getComputedStyle(b); return c.opacity !== "0" || c.pointerEvents !== "none"; });

test("the greeting is a text widget where the day stood, in English and Dutch, without a name too; its menu has Edit text and no source's rows", { timeout: 120_000 }, async (t) => {
  for (const [lang, locale] of [["en", "en-US"], ["nl", "nl-NL"]] as const) {
    const d = await door(t);
    morning(d);
    const { page, problems } = await device(t, d, { locale });
    await text(page).locator(".yc-r-display").getByText(greetingLine(lang, "Anna"), { exact: true }).waitFor();
    const small = await text(page).locator(".yc-r-body").innerText();
    assert.match(small, lang === "en" ? /^[A-Z][a-z]+ \d{1,2} · Your 3 widgets are up to date\.$/ : /^\d{1,2} [a-z]+ · Je 3 widgets zijn bijgewerkt\.$/, small);
    assert.equal(await text(page).evaluate((el) => (el as HTMLElement).style.gridArea), "1 / 1 / span 2 / span 8");
    assert.match(await text(page).getAttribute("class") ?? "", /\blook-clear\b/);
    assert.equal(await text(page).locator(".yc-w-hd").count(), 0);
    assert.ok(await text(page).evaluate((el) => { const h = el.querySelector(".yc-r-display")!; const w = el.querySelector(".yc-w")!; return h.scrollWidth <= h.clientWidth + 1 && w.scrollHeight <= w.clientHeight + 1; }), "the big line stays within its widget");
    const m = await measure(page, ".cv-grid .tile.is-text", "[aria-hidden=true], .yc-sr-only");
    assert.deepEqual(m.failures, [], `AA on the photo: ${m.text.ratio.toFixed(2)} ${m.text.what}`);
    await still(page);
    await shot(page, `canvas-${lang}-1440`);
    const menu = await openMenu(page);
    assert.deepEqual(await rows(menu), lang === "en"
      ? ["Ask your assistant", "Edit text", "Arrange", "Size · 8 by 2 cells", "Look: Frosted | Clear (chosen) | Card", "Take from this canvas"]
      : ["Vraag je assistent", "Tekst bewerken", "Indelen", "Maat · 8 bij 2 vakjes", "Uiterlijk: Matglas | Helder (chosen) | Kaart", "Van dit canvas halen"]);
    await shot(page, `menu-${lang}-1440`);
    await page.keyboard.press("Escape");
    assert.deepEqual(problems, []);
  }
  const d = await door(t);
  morning(d, null);
  const { page } = await device(t, d);
  await text(page).locator(".yc-r-display").getByText(greetingLine("en", null), { exact: true }).waitFor();
  assert.doesNotMatch(await text(page).locator(".yc-r-display").innerText(), /,\s*\./);
  await shot(page, "no-name-en-1440");
  const { greeting } = { greeting: d.canvases.placements().find((p) => d.canvases.tiles().find((x) => x.id === p.tile)?.kind === "text")! };
  d.canvases.handle("tile.edit", { id: greeting.tile, tile: { task: null, kind: "text", view: { type: "col", gap: "xs", children: [{ type: "text", role: "display", key: "big", parts: ["https://www.example.org/a-rather-long-address"] }, { type: "text", role: "body", key: "small", parts: [{ local: "date" }] }] } } });
  d.canvases.handle("placement.place", { id: greeting.id, form: "wide", x: 0, y: 0, w: 2, h: 2 });
  await until(() => text(page).locator(".yc-r-display").evaluate((el) => (el.getAttribute("title") ?? el.textContent) === "https://www.example.org/a-rather-long-address"));
  await until(() => text(page).evaluate((el) => (el as HTMLElement).style.gridArea === "1 / 1 / span 2 / span 2"));
  await page.waitForTimeout(300);
  assert.ok(await text(page).evaluate((el) => { const box = el.querySelector(".yc-w")!; const h = el.querySelector(".yc-r-display")!; return box.scrollHeight <= box.clientHeight + 1 && (h.scrollWidth <= h.clientWidth + 1 || (h.textContent ?? "").endsWith("…")); }), "inside its widget");
});

test("Edit text: typing, a value put in and taken out like one character, a value from another widget, saved as parts; that widget gone, a dash and the menu says why", { timeout: 120_000 }, async (t) => {
  const d = await door(t);
  const { gmail, greeting } = morning(d);
  const { page, problems } = await device(t, d);
  await text(page).locator(".yc-r-display").waitFor();
  await (await openMenu(page)).getByRole("menuitem", { name: "Edit text" }).click();
  const dialog = page.getByRole("dialog", { name: "Edit text" });
  await dialog.waitFor();
  const big = dialog.getByRole("textbox", { name: "Big line" }), small = dialog.getByRole("textbox", { name: "Small line" });
  assert.deepEqual(await big.locator(".chip").allTextContents(), ["Greeting", "Your name"]);
  assert.deepEqual(await small.locator(".chip").allTextContents(), ["Date", "Your widgets"]);
  await dialog.locator(".tx-preview").getByText(greetingLine("en", "Anna"), { exact: true }).waitFor();
  await dialog.getByText("Your assistant can change the text too, with values from a source and conditions.").waitFor();
  await shot(page, "edit-en-1440");
  await big.click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Hi");
  await dialog.locator(".tx-preview .tx-big").getByText(`${greetingLine("en", "Anna")} Hi`, { exact: true }).waitFor();
  await dialog.getByRole("group", { name: "Values for the big line" }).getByRole("button", { name: "Add Day" }).click();
  assert.deepEqual(await big.locator(".chip").allTextContents(), ["Greeting", "Your name", "Day"]);
  await page.keyboard.press("Backspace");
  await until(async () => (await big.locator(".chip").count()) === 2);
  await small.click();
  await page.keyboard.press("End");
  await page.keyboard.press("Backspace");
  await until(async () => JSON.stringify(await small.locator(".chip").allTextContents()) === JSON.stringify(["Date"]));
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await until(async () => (await small.locator(".chip").count()) === 0 && (await small.innerText()).trim() === "");
  const pick = dialog.getByRole("group", { name: "Values for the small line" }).getByRole("button", { name: /From a widget/ });
  await pick.click();
  const picker = dialog.getByRole("listbox", { name: "Values your widgets show" });
  await picker.getByRole("option", { name: /Value\s*€1,840\.50/ }).waitFor();
  await shot(page, "picker-en-1440");
  await picker.getByRole("option", { name: /Value\s*€1,840\.50/ }).click();
  assert.deepEqual(await small.locator(".chip").allTextContents(), ["Gmail · Value"]);
  await page.keyboard.type(" paid this month");
  await dialog.locator(".tx-preview .tx-small").getByText("€1,840.50 paid this month", { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "Save" }).click();
  await dialog.waitFor({ state: "detached" });
  const sent = d.canvases.sent.filter((x) => x.command === "tile.edit").at(-1)!.input;
  assert.deepEqual(sent.tile, {
    task: null, kind: "text",
    view: { type: "col", gap: "xs", children: [
      { type: "text", role: "display", key: "big", parts: [{ local: "greeting" }, ", ", { local: "name" }, ". Hi"] },
      { type: "text", role: "body", key: "small", parts: [{ widget: { placement: gmail, field: "value" } }, " paid this month"] }] },
  });
  await text(page).locator(".yc-r-body").getByText("€1,840.50 paid this month", { exact: true }).waitFor();
  d.canvases.handle("placement.remove", { id: gmail });
  await text(page).locator(".yc-r-body").getByText("– paid this month", { exact: true }).waitFor();
  const menu = await openMenu(page);
  assert.deepEqual((await menu.getByRole("menuitem").allTextContents()).slice(0, 3), ["Ask your assistant", "Edit text", "A value's widget left this canvas"]);
  await page.keyboard.press("Escape");
  await (await openMenu(page)).getByRole("menuitem", { name: "Edit text" }).click();
  await page.getByRole("dialog", { name: "Edit text" }).getByRole("textbox", { name: "Small line" }).locator(".chip.gone").getByText("Gone · Value").waitFor();
  await page.getByRole("dialog", { name: "Edit text" }).getByRole("button", { name: "Cancel" }).click();
  await (await openMenu(page)).getByRole("menuitemradio", { name: "Card" }).click();
  await until(() => d.canvases.placements().find((p) => p.id === greeting.id)!.look === "paper");
  await until(async () => /\blook-paper\b/.test(await text(page).getAttribute("class") ?? ""));
  await page.mouse.move(1300, 850);
  await shot(page, "card-en-1440");
  assert.deepEqual(problems, []);
});

test("on a phone: the greeting across the top, and Edit text a sheet from the bottom, in English and Dutch", { timeout: 120_000 }, async (t) => {
  for (const [lang, locale] of [["en", "en-US"], ["nl", "nl-NL"]] as const) {
    const d = await door(t);
    morning(d);
    const hour = lang === "en" ? 15 : 9;
    const { page, problems } = await device(t, d, { locale, timezoneId: zoneAt(hour), viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const line = greetingLine(lang, "Anna", new Date(2026, 11, 8, hour).getTime());
    await text(page).locator(".yc-r-display").getByText(line, { exact: true }).waitFor();
    assert.equal(await text(page).evaluate((el) => (el as HTMLElement).style.gridArea), "1 / 1 / span 4 / span 8");
    assert.ok(await text(page).evaluate((el) => { const h = el.querySelector(".yc-r-display")!; return h.scrollWidth <= h.clientWidth + 1; }), "the big line stays within its widget");
    assert.equal(await moreShown(page), false, "no ••• on the greeting");
    await still(page);
    await shot(page, `canvas-${lang}-390`);
    await (await hold(page, text(page))).getByRole("menuitem", { name: lang === "en" ? "Edit text" : "Tekst bewerken" }).click();
    const sheet = page.getByRole("dialog", { name: lang === "en" ? "Edit text" : "Tekst bewerken" });
    await sheet.waitFor();
    const box = (await sheet.boundingBox())!;
    assert.ok(Math.abs(box.y + box.height - 844) <= 1 && box.width >= 389, `a sheet from the bottom: ${JSON.stringify(box)}`);
    await still(page);
    await shot(page, `edit-${lang}-390`);
    if (lang === "nl") {
      await sheet.getByRole("group", { name: "Waarden voor de kleine regel" }).getByRole("button", { name: /Uit een widget/ }).click();
      await sheet.getByRole("listbox").waitFor();
      await shot(page, "picker-nl-390");
    }
    assert.deepEqual(problems, []);
  }
});

test("the greeting shows no ••• at rest; a right-click opens its menu where the pointer is, Edit text first; on a phone a held finger does, and letting go opens nothing", { timeout: 120_000 }, async (t) => {
  const d = await door(t);
  morning(d);
  const { page, problems } = await device(t, d);
  await text(page).locator(".yc-r-display").waitFor();
  await still(page);
  assert.equal(await moreShown(page), false, "no ••• at rest");
  await text(page).hover();
  await page.waitForTimeout(300);
  assert.equal(await moreShown(page), false, "nor under the pointer");
  const corner = await text(page).locator(".tile-more").boundingBox();
  assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.closest(".tile-more") ?? null, [corner!.x + corner!.width / 2, corner!.y + corner!.height / 2]), null, "a press there lands on the widget");
  const box = (await text(page).boundingBox())!;
  const at = { x: 120, y: box.height / 2 };
  const menu = await rightClick(page, text(page), at);
  await still(page);
  const placed = (await menu.boundingBox())!;
  assert.ok(Math.abs(placed.x - (box.x + at.x)) <= 1 && Math.abs(placed.y - (box.y + at.y)) <= 1, `at the pointer (${box.x + at.x}, ${box.y + at.y}): ${JSON.stringify(placed)}`);
  assert.deepEqual((await rows(menu)).slice(0, 2), ["Ask your assistant", "Edit text"]);
  assert.equal(await menu.getByRole("menuitem", { name: "Customise" }).count(), 0);
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Ask your assistant");
  await page.mouse.click(box.x + box.width - 40, box.y + 20);
  await menu.waitFor({ state: "detached" });
  assert.equal(await page.getByRole("dialog").count(), 0);
  assert.deepEqual(problems, []);

  const phone = await device(t, d, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await text(phone.page).locator(".yc-r-display").waitFor();
  await still(phone.page);
  assert.equal(await moreShown(phone.page), false, "no ••• on a phone");
  const held = await hold(phone.page, text(phone.page), { x: 100, y: 40 });
  await still(phone.page);
  assert.deepEqual((await rows(held)).slice(0, 2), ["Ask your assistant", "Edit text"]);
  const phoneBox = (await text(phone.page).boundingBox())!, heldAt = (await held.boundingBox())!;
  const clear = { x: heldAt.x - (phoneBox.x + 100), y: heldAt.y - (phoneBox.y + 40) };
  assert.ok(clear.x >= 8 && clear.x <= 20 && clear.y >= 8 && clear.y <= 20, `where the finger is (${phoneBox.x + 100}, ${phoneBox.y + 40}): ${JSON.stringify(heldAt)}`);
  await phone.page.waitForTimeout(300);
  assert.equal(await held.count(), 1, "still open once the finger lets go");
  assert.equal(await phone.page.getByRole("dialog").count(), 0, "nothing opened under it");
  assert.equal(new URL(phone.page.url()).hash, "#/");
  assert.deepEqual(phone.problems, []);
});

const measures = (menu: Locator) => menu.evaluate((pop) => {
  const p = pop.getBoundingClientRect();
  const inside = p.left >= 0 && p.top >= 0 && p.right <= innerWidth && p.bottom <= innerHeight && pop.scrollWidth <= pop.clientWidth;
  const items = [...pop.querySelectorAll<HTMLElement>("[role=menuitem], [role=menuitemradio]")].map((b) => {
    const r = b.getBoundingClientRect(), words = b.querySelector("span:not(.ico)") ?? b;
    const range = document.createRange();
    range.selectNodeContents(words);
    const lines = new Set([...range.getClientRects()].map((x) => Math.round(x.top))).size;
    return {
      label: words.textContent, seg: b.closest(".pop-seg") !== null, h: Math.round(r.height), font: getComputedStyle(b).fontSize,
      cut: words.scrollWidth > words.clientWidth + 1 || b.scrollWidth > b.clientWidth + 1 || r.right > p.right + 0.5, lines,
    };
  });
  return { inside, items };
});

test("the small menus are compact: items 34px with 14px words with a mouse, 44px under a finger; nothing cut off or wrapped, in English and Dutch", { timeout: 120_000 }, async (t) => {
  for (const [lang, locale] of [["en", "en-US"], ["nl", "nl-NL"]] as const) {
    const d = await door(t);
    morning(d);
    const { page, problems } = await device(t, d, { locale });
    await text(page).locator(".yc-r-display").waitFor();
    await still(page);
    await page.getByRole("navigation", { name: lang === "en" ? "Canvases" : "Canvassen" }).getByRole("button", { name: lang === "en" ? "More for Morning" : "Meer voor Morning" }).click();
    const own = page.getByRole("menu");
    await own.getByRole("menuitem", { name: lang === "en" ? "Background and text colour" : "Achtergrond en tekstkleur" }).waitFor();
    await still(page);
    await shot(page, `pop-canvas-${lang}-1440`);
    const m1 = await measures(own);
    await page.keyboard.press("Escape");
    await own.waitFor({ state: "detached" });
    const widget = await rightClick(page, page.locator(".cv-grid > .tile", { hasText: "Jan Smit" }));
    await still(page);
    await shot(page, `pop-widget-${lang}-1440`);
    const m2 = await measures(widget);
    await page.keyboard.press("Escape");
    for (const [what, m] of [["the canvas's menu", m1], ["a widget's menu", m2]] as const) {
      assert.ok(m.inside, `${lang} ${what}: inside the window, no scrolling sideways`);
      for (const it of m.items) {
        assert.deepEqual([it.cut, it.lines], [false, 1], `${lang} ${what}: “${it.label}” whole, on one line`);
        if (!it.seg) assert.deepEqual([it.h, it.font], [34, "14px"], `${lang} ${what}: “${it.label}”`);
      }
    }
    assert.ok(m1.items.some((it) => it.label === (lang === "en" ? "Background and text colour" : "Achtergrond en tekstkleur")));
    assert.deepEqual(problems, []);

    const phone = await device(t, d, { locale, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await phone.page.locator(".cv-grid > .tile", { hasText: "Jan Smit" }).waitFor();
    await still(phone.page);
    const held = await hold(phone.page, phone.page.locator(".cv-grid > .tile", { hasText: "Jan Smit" }));
    await still(phone.page);
    await shot(phone.page, `pop-widget-${lang}-390`);
    const m3 = await measures(held);
    assert.ok(m3.inside, `${lang} at 390: inside the screen`);
    for (const it of m3.items) {
      assert.deepEqual([it.cut, it.lines], [false, 1], `${lang} at 390: “${it.label}” whole, on one line`);
      if (!it.seg) assert.deepEqual([it.h, it.font], [44, "15px"], `${lang} at 390: “${it.label}”`);
    }
    assert.deepEqual(phone.problems, []);
  }
});
