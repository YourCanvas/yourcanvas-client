import { figureView, itemsView, steps, textView } from "../support/tiles.ts";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Locator, type Page } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { shot } from "../support/shots.ts";
import { pairFromLink } from "../support/intro.ts";
import { hold, rightClick } from "../support/widget-menu.ts";
import { withIdeas } from "../support/ideas.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";
import { greetingLine } from "../../src/page/canvas/text.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const WIDE: BrowserContextOptions = { viewport: { width: 1440, height: 900 } };
const ALL = [["en", WIDE, 1440], ["nl", WIDE, 1440], ["en", PHONE, 390], ["nl", PHONE, 390]] as const;
const W = {
  en: { ask: "Ask your assistant", gets: "What your assistant gets", message: "Your message", send: "Send", fresh: "New conversation", about: "About this widget", aboutMany: "About these widgets", removed: "removed" },
  nl: { ask: "Vraag je assistent", gets: "Wat je assistent krijgt", message: "Je bericht", send: "Versturen", fresh: "Nieuw gesprek", about: "Over deze widget", aboutMany: "Over deze widgets", removed: "verwijderd" },
};

async function morning(t: TestContext, lang: "en" | "nl", o: BrowserContextOptions) {
  const d: StandInFrontDoor = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  const canvas = withIdeas(d);
  Object.assign(d.signIns.find((s) => s.harness === "claude code")!, { state: "present", kind: "subscription" });
  d.assistants.setDefault("claude code");
  d.person.set("Anna");
  for (const name of ["Weather", "Inbox"]) d.tasks.add({ name, kind: "fixed run", what: { steps: [] }, accounts: name === "Inbox" ? ["acc-gmail"] : [], when: "by hand", on: true });
  const at = Date.now() - 4 * 60_000;
  const weather = d.canvases.addTile({ task: "Weather", label: "Weather", sub: "Utrecht", view: figureView("Light rain from 15:00", { unit: "celsius" }) },
    { at, run: 2, problem: null, running: false, source: [], ...steps({ n: 7 }) });
  d.canvases.place(canvas, weather);
  const inbox = d.canvases.addTile({ task: "Inbox", label: "Inbox", view: itemsView({ small: "small" }) },
    { at, run: 2, problem: null, running: false, source: [{ account: "acc-gmail", source: "gmail", name: "anna@gmail.com" }], ...steps({ items: [{ text: "Jan de Vries", small: "Boiler service" }] }) });
  d.canvases.place(canvas, inbox);
  const context = await browser.newContext({ ignoreHTTPSErrors: true, locale: lang === "en" ? "en-US" : "nl-NL", colorScheme: "dark", ...o });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, d.pairingLink());
  await page.evaluate(() => localStorage.setItem("yourcanvas-widget-menu-told", "seen"));
  if (lang === "nl") await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
  await page.reload();
  await page.locator(".cv-grid > .tile.is-text .yc-r-display").getByText(greetingLine(lang, "Anna"), { exact: true }).waitFor();
  return { d, canvas, weather, inbox, page, problems };
}

const widget = (page: Page, label: string) => page.locator(".cv-grid > .tile").filter({ has: page.locator(".yc-lb", { hasText: new RegExp(`^${label}$`) }) });
const greeting = (page: Page) => page.locator(".cv-grid > .tile.is-text");
const menuOf = (page: Page, o: BrowserContextOptions, w: Locator) => (o.hasTouch ? hold(page, w) : rightClick(page, w));
const panel = (page: Page) => page.locator("#dock-panel");
const chips = (page: Page) => panel(page).locator(".ask-ref .ask-name");

test("first in every widget's menu; a new conversation opens with the widget as a chip, a ring on it and the field in focus; what the assistant gets; the suggestions fill the field", { timeout: 240_000 }, async (t) => {
  for (const [lang, o, size] of ALL) {
    const w = W[lang];
    const { page, problems } = await morning(t, lang, o);
    for (const target of [widget(page, "Weather"), greeting(page)]) {
      const menu = await menuOf(page, o, target);
      const items = menu.getByRole("menuitem");
      assert.equal(await items.first().innerText(), w.ask, `${lang} ${size}`);
      await page.keyboard.press("Escape");
      await menu.waitFor({ state: "detached" });
    }
    await (await menuOf(page, o, widget(page, "Weather"))).getByRole("menuitem", { name: w.ask }).click();
    await until(() => new URL(page.url()).hash === "#/chat");
    await until(async () => (await chips(page).allInnerTexts()).join() === "Weather");
    await until(() => page.evaluate(() => document.activeElement?.classList.contains("field-text") ?? false));
    if (!o.hasTouch) assert.equal(await widget(page, "Weather").evaluate((el) => el.classList.contains("asked-about")), true);
    await shot(page, `${size}-${lang}-chip`);
    const about = panel(page).getByRole("region", { name: w.about });
    assert.equal(await about.getByRole("button").count(), 3);
    await about.getByRole("button").first().click();
    assert.match(await page.getByRole("textbox", { name: w.message }).inputValue(), /^(Change what it shows|Verander wat hij laat zien)\. $/);
    await panel(page).locator(".ask-open").click();
    const gets = panel(page).getByRole("region", { name: w.gets });
    await gets.waitFor();
    assert.match(await gets.innerText(), lang === "en" ? /Weather, on Morning[\s\S]*None\. It reads nothing\.[\s\S]*Light rain from 15:00/ : /Weather, op Morning[\s\S]*Geen\. Hij leest niets\.[\s\S]*Lichte regen|Light rain/);
    assert.equal(await gets.getByRole("img").count(), 1);
    await shot(page, `${size}-${lang}-gets`);
    await page.keyboard.press("Escape");
    await gets.waitFor({ state: "detached" });
    assert.deepEqual(problems, []);
  }
});

test("sending gives the engine the widgets and the lines the device writes; the pill keeps the picture the home drew, and opens what the assistant got; the step names the widget", { timeout: 240_000 }, async (t) => {
  for (const [lang, o, size] of ALL) {
    const w = W[lang];
    const { d, weather, page, problems } = await morning(t, lang, o);
    await (await menuOf(page, o, greeting(page))).getByRole("menuitem", { name: w.ask }).click();
    if (!o.hasTouch) {
      await (await menuOf(page, o, widget(page, "Weather"))).getByRole("menuitem", { name: w.ask }).click();
      await until(async () => (await chips(page).count()) === 2);
      assert.equal(await panel(page).getByRole("region", { name: w.aboutMany }).getByRole("button").count(), 2);
    }
    await page.getByRole("textbox", { name: w.message }).fill("Make it calmer");
    await page.keyboard.press("Enter");
    await until(() => d.conversations.sent.length === 1);
    const sent = d.conversations.sent[0]!;
    const greetingTile = d.canvases.tiles().find((x) => x.kind === "text")!.id;
    assert.equal(sent.widgets![0]!.tile, greetingTile);
    assert.equal(sent.widgets![0]!.written![0], greetingLine(lang, "Anna"));
    const box = (await widget(page, "Weather").boundingBox())!;
    if (!o.hasTouch) assert.deepEqual(sent.widgets![1], { tile: weather, width: Math.round(box.width), height: Math.round(box.height) });
    assert.deepEqual([sent.narrow, sent.lang], [!!o.hasTouch, lang]);
    assert.equal(typeof sent.timeZone, "string");
    await until(() => /^#\/chat\/\d+$/.test(new URL(page.url()).hash));
    const pills = panel(page).locator(".turn .ask-pill");
    await until(async () => (await pills.count()) === (o.hasTouch ? 1 : 2));
    assert.equal(await chips(page).count(), 0);
    await until(() => pills.first().locator("img").count().then((n) => n === 1));
    const n = Number(new URL(page.url()).hash.split("/").at(-1));
    d.conversations.part(n, { kind: "tool call", tool: "look_at_widgets", engine: "assistant engine" });
    const looking = lang === "en" ? (o.hasTouch ? "Looking at “Your text”" : "Looking at “Your text” and “Weather”") : (o.hasTouch ? "Bekijkt “Je tekst”" : "Bekijkt “Je tekst” en “Weather”");
    await panel(page).getByText(looking).first().waitFor();
    await pills.last().click();
    const gets = panel(page).getByRole("region", { name: w.gets });
    await gets.waitFor();
    assert.equal(await gets.locator("img").count(), 1);
    await shot(page, `${size}-${lang}-pill`);
    await page.keyboard.press("Escape");
    assert.deepEqual(problems, []);
  }
});

test("a text widget's line with another widget's value goes as it is when the message is sent, not as it was when the chip was added", { timeout: 90_000 }, async (t) => {
  const { d, weather, page, problems } = await morning(t, "en", WIDE);
  const text = d.canvases.tiles().find((x) => x.kind === "text")!.id;
  const from = d.canvases.placements().find((p) => p.tile === weather)!.id;
  d.canvases.handle("tile.edit", { id: text, tile: { task: null, kind: "text", view: textView(["Outside ", { widget: { placement: from, field: "value" } }]) } });
  await greeting(page).locator(".yc-r-display").getByText(/^Outside 7\b/).waitFor();
  await (await menuOf(page, WIDE, greeting(page))).getByRole("menuitem", { name: "Ask your assistant" }).click();
  await until(async () => (await chips(page).count()) === 1);
  d.canvases.draw(weather, steps({ n: 9 }));
  await greeting(page).locator(".yc-r-display").getByText(/^Outside 9\b/).waitFor();
  await page.getByRole("textbox", { name: "Your message" }).fill("Is it warm?");
  await page.keyboard.press("Enter");
  await until(() => d.conversations.sent.length === 1);
  assert.match(d.conversations.sent[0]!.widgets![0]!.written![0]!, /^Outside 9\b/);
  assert.deepEqual(problems, []);
});

test("in a low window, What your assistant gets takes the room between the chat's head and its field", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await morning(t, "en", WIDE);
  await (await menuOf(page, WIDE, widget(page, "Weather"))).getByRole("menuitem", { name: "Ask your assistant" }).click();
  await until(async () => (await chips(page).count()) === 1);
  for (const height of [320, 900]) {
    await page.setViewportSize({ width: 1440, height });
    await panel(page).locator(".ask-open").click();
    const gets = panel(page).getByRole("region", { name: "What your assistant gets" });
    await gets.waitFor();
    const box = (await gets.boundingBox())!;
    const head = await panel(page).locator(".dp-head, .talk-head").evaluateAll((els) => Math.max(...els.map((el) => el.getBoundingClientRect().bottom)));
    assert.ok(box.y >= head, `below the head at ${height}: ${box.y} ≥ ${head}`);
    assert.ok(box.height >= Math.min(120, height / 3), `room to read at ${height}: ${box.height}`);
    await page.keyboard.press("Escape");
    await gets.waitFor({ state: "detached" });
  }
  assert.deepEqual(problems, []);
});

test("the chip goes into the conversation you look at; Back carries it to a new one; another conversation never shows it; the cross takes it out", { timeout: 120_000 }, async (t) => {
  const { d, page, problems } = await morning(t, "en", WIDE);
  const w = W.en;
  for (const title of ["Plans", "Boiler"]) d.conversations.handle("conversation.start", { title, harness: "claude code" });
  await page.goto(new URL("#/chat/1", page.url()).href);
  await panel(page).getByRole("heading", { name: "Plans", level: 2 }).waitFor();
  await (await rightClick(page, widget(page, "Inbox"))).getByRole("menuitem", { name: w.ask }).click();
  await until(async () => (await chips(page).allInnerTexts()).join() === "Inbox");
  assert.equal(new URL(page.url()).hash, "#/chat/1", "into the conversation open");
  await page.goto(new URL("#/chat/2", page.url()).href);
  await panel(page).getByRole("heading", { name: "Boiler", level: 2 }).waitFor();
  assert.equal(await chips(page).count(), 0);
  await page.goto(new URL("#/chat/1", page.url()).href);
  await until(async () => (await chips(page).count()) === 1);
  await panel(page).getByRole("link", { name: w.fresh }).click();
  await until(() => new URL(page.url()).hash === "#/chat");
  await until(async () => (await chips(page).allInnerTexts()).join() === "Inbox");
  await panel(page).getByRole("button", { name: "Remove Inbox" }).click();
  await until(async () => (await chips(page).count()) === 0);
  for (const label of ["Inbox", "Weather"]) await (await rightClick(page, widget(page, label))).getByRole("menuitem", { name: w.ask }).click();
  await (await rightClick(page, greeting(page))).getByRole("menuitem", { name: w.ask }).click();
  await until(async () => (await chips(page).count()) === 3);
  assert.deepEqual(problems, []);
});

test("a widget taken off every canvas: its chip goes with one quiet line and the words stay; its pill on a sent message turns grey, removed", { timeout: 120_000 }, async (t) => {
  for (const [lang, o, size] of [["en", WIDE, 1440], ["nl", PHONE, 390]] as const) {
    const w = W[lang];
    const { d, canvas, weather, inbox, page, problems } = await morning(t, lang, o);
    await (await menuOf(page, o, widget(page, "Weather"))).getByRole("menuitem", { name: w.ask }).click();
    await page.getByRole("textbox", { name: w.message }).fill("Bigger please");
    await page.keyboard.press("Enter");
    await until(() => d.conversations.sent.length === 1);
    await until(() => /^#\/chat\/\d+$/.test(new URL(page.url()).hash));
    const n = Number(new URL(page.url()).hash.split("/").at(-1));
    d.conversations.part(n, { kind: "text", text: "Done." });
    d.conversations.finish(n);
    await page.goto(new URL("#/", page.url()).href);
    await (await menuOf(page, o, widget(page, "Inbox"))).getByRole("menuitem", { name: w.ask }).click();
    await until(async () => (await chips(page).allInnerTexts()).join() === "Inbox");
    await page.getByRole("textbox", { name: w.message }).fill("And the weather?");
    for (const tile of [weather, inbox]) {
      const p = d.canvases.placements().find((x) => x.tile === tile && x.canvas === canvas)!;
      d.canvases.handle("placement.remove", { id: p.id });
    }
    await panel(page).getByText(lang === "en" ? "“Inbox” was taken off your canvases." : "“Inbox” is van je canvassen gehaald.").waitFor();
    assert.equal(await chips(page).count(), 0);
    assert.equal(await page.getByRole("textbox", { name: w.message }).inputValue(), "And the weather?");
    await shot(page, `${size}-${lang}-gone`);
    await page.goto(new URL(`#/chat/${n}`, page.url()).href);
    await until(async () => (await panel(page).locator(".ask-pill.gone").count()) === 1);
    assert.match(await panel(page).locator(".ask-pill.gone").innerText(), new RegExp(`Weather\\s*· ${w.removed}`));
    assert.equal(await panel(page).locator("button.ask-pill").count(), 0);
    await shot(page, `${size}-${lang}-removed`);
    assert.deepEqual(problems, []);
  }
});
