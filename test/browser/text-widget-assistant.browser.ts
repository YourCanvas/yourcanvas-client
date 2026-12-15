import { figureView, itemsView, steps, textView } from "../support/tiles.ts";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import type { Task } from "../../src/lib/types.ts";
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

async function morning(t: TestContext, lang: "en" | "nl", o: BrowserContextOptions) {
  const d: StandInFrontDoor = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  const canvas = withIdeas(d);
  Object.assign(d.signIns.find((s) => s.harness === "claude code")!, { state: "present", kind: "subscription" });
  d.assistants.setDefault("claude code");
  d.person.set("Anna");
  for (const name of ["Weather", "Inbox"]) d.tasks.add({ name, kind: "fixed run", what: { steps: [] }, accounts: [], when: "by hand", on: true });
  const at = Date.now() - 4 * 60_000;
  d.canvases.place(canvas, d.canvases.addTile({ task: "Weather", label: "Weather", sub: "Utrecht", view: figureView("Light rain from 15:00", { unit: "celsius" }) },
    { at, run: 2, problem: null, running: false, source: [], ...steps({ n: 7 }) }));
  d.canvases.place(canvas, d.canvases.addTile({ task: "Inbox", label: "Inbox", view: itemsView({ small: "small" }) },
    { at, run: 2, problem: null, running: false, source: [], ...steps({ items: [{ text: "Jan de Vries", small: "Boiler service" }] }) }));
  const greeting = d.canvases.placements().find((p) => p.canvas === canvas && d.canvases.tiles().find((x) => x.id === p.tile)?.kind === "text")!;
  const context = await browser.newContext({ ignoreHTTPSErrors: true, locale: lang === "en" ? "en-US" : "nl-NL", colorScheme: "dark", ...o });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, d.pairingLink());
  if (lang === "nl") {
    await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
    await page.reload();
  }
  await text(page).locator(".yc-r-display").getByText(greetingLine(lang, "Anna"), { exact: true }).waitFor();
  return { d, canvas, greeting, page, problems };
}

const text = (page: Page) => page.locator(".cv-grid > .tile.is-text");
const still = (page: Page) => until(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length === 0));
const more = (page: Page, o: BrowserContextOptions) => (o.hasTouch ? hold(page, text(page)) : rightClick(page, text(page)));

test("Take from this canvas: the greeting is thrown away, not kept in the Library; Undo brings it back where it stood", { timeout: 120_000 }, async (t) => {
  for (const [lang, o, size] of ALL) {
    const { d, greeting, page, problems } = await morning(t, lang, o);
    const area = await text(page).evaluate((el) => (el as HTMLElement).style.gridArea);
    await (await more(page, o)).getByRole("menuitem", { name: lang === "en" ? "Take from this canvas" : "Van dit canvas halen" }).click();
    const note = page.getByText(lang === "en" ? "The text was taken off this canvas." : "De tekst staat niet meer op dit canvas.");
    await note.waitFor();
    await until(async () => (await text(page).count()) === 0);
    assert.equal(d.canvases.tiles().some((x) => x.id === greeting.tile), false, "thrown away");
    await shot(page, `take-off-${lang}-${size}`);
    await page.getByRole("button", { name: lang === "en" ? "Undo" : "Ongedaan maken" }).click();
    await text(page).locator(".yc-r-display").getByText(greetingLine(lang, "Anna"), { exact: true }).waitFor();
    assert.equal(await text(page).evaluate((el) => (el as HTMLElement).style.gridArea), area, "where it stood");

    await page.evaluate(() => void (location.hash = "#/library"));
    const sheet = page.getByRole("dialog", { name: lang === "en" ? "Library" : "Bibliotheek" });
    await sheet.getByRole("heading", { level: 2, name: lang === "en" ? "Library" : "Bibliotheek" }).waitFor();
    await sheet.getByText("Weather", { exact: true }).first().waitFor();
    assert.equal(await sheet.locator(".is-text").count(), 0, "no text widget in the Library");
    assert.equal(await sheet.getByText(/Your text|Je tekst/).count(), 0);
    await still(page);
    await shot(page, `library-${lang}-${size}`);
    assert.deepEqual(problems, []);
  }
});

test("Edit text says the assistant can change the text too, with values from a source and conditions, in English and Dutch", { timeout: 120_000 }, async (t) => {
  for (const [lang, o, size] of ALL) {
    const { page, problems } = await morning(t, lang, o);
    await (await more(page, o)).getByRole("menuitem", { name: lang === "en" ? "Edit text" : "Tekst bewerken" }).click();
    const dialog = page.getByRole("dialog", { name: lang === "en" ? "Edit text" : "Tekst bewerken" });
    await dialog.getByText(lang === "en" ? "Your assistant can change the text too, with values from a source and conditions." : "Je assistent kan de tekst ook aanpassen, met waarden uit een bron en voorwaarden.").waitFor();
    await still(page);
    await shot(page, `edit-${lang}-${size}`);
    assert.deepEqual(problems, []);
  }
});

const inbox: Task = {
  name: "Unread mail", kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-gmail", operation: "inbox.list", input: {} }] },
  accounts: ["acc-gmail"], when: { rrule: "FREQ=MINUTELY;INTERVAL=15", timeZone: "Europe/Amsterdam" },
};

test("a conversation from the canvas: it names the canvas; the assistant changes the greeting's words at once; a value from a source comes as a card, tried, then changed where it stands", { timeout: 120_000 }, async (t) => {
  for (const [lang, o, size] of ALL) {
    const { d, canvas, greeting, page, problems } = await morning(t, lang, o);
    const talks = d.conversations;
    await page.getByRole("button", { name: lang === "en" ? /^Ask your assistant/ : /^Vraag je assistent/ }).click();
    const field = page.getByRole("textbox", { name: lang === "en" ? "Your message" : "Je bericht" });
    await field.fill(lang === "en" ? "Wish me a good Friday in my greeting." : "Wens me een fijne vrijdag in mijn begroeting.");
    await page.keyboard.press("Enter");
    await until(() => talks.sent.length === 1);
    assert.equal(talks.sent[0]!.canvas, canvas, "sent with the canvas the person sees");

    talks.part(1, { kind: "tool call", tool: "list_text_widgets", engine: "assistant engine" });
    talks.part(1, { kind: "tool call", tool: "change_text_widget", engine: "assistant engine" });
    await page.getByText(lang === "en" ? "Changing the text on your canvas" : "Past de tekst op je canvas aan").waitFor();
    const friday = lang === "en" ? " Have a good Friday!" : " Fijne vrijdag!";
    const lines = { big: [{ local: "greeting" }, ", ", { local: "name" }, "." + friday], small: [{ local: "date" }, " · ", { local: "widgets" }] };
    assert.equal(d.canvases.handle("tile.edit", { id: greeting.tile, tile: { task: null, kind: "text", view: textView(lines.big, lines.small) } })![0], 200);
    talks.part(1, { kind: "text", text: lang === "en" ? "Done: your greeting wishes you a good Friday." : "Klaar: je begroeting wenst je een fijne vrijdag." });
    talks.finish(1);
    await page.getByText(lang === "en" ? "Done: your greeting wishes you a good Friday." : "Klaar: je begroeting wenst je een fijne vrijdag.").waitFor();
    if (size === 1440) await text(page).locator(".yc-r-display").getByText(greetingLine(lang, "Anna") + friday, { exact: true }).waitFor();
    await still(page);
    await shot(page, `chat-change-${lang}-${size}`);

    await field.fill(lang === "en" ? "And how many unread mails I have." : "En hoeveel ongelezen mails ik heb.");
    await page.keyboard.press("Enter");
    await until(() => talks.sent.length === 2);
    const small = [{ local: "date" }, " · ", { count: { $from: "inbox", path: "items", where: { field: "unread" } } }, lang === "en" ? " unread mails" : " ongelezen mails"];
    talks.proposal({ id: 1, change: "new", name: inbox.name, from: { task: "conversation 1", run: talks.answering(1).run }, at: Date.now(), changedFields: null, flows: [], task: inbox,
      tile: { task: inbox.name, kind: "text", view: textView(lines.big, small) }, widget: greeting.tile } as never);
    talks.part(1, { kind: "tool call", tool: "change_text_widget", engine: "assistant engine" });
    talks.part(1, { kind: "proposal", proposal: 1 });
    talks.part(1, { kind: "text", text: lang === "en" ? "It reads your Gmail inbox every 15 minutes. Try it, then say yes." : "Hij leest elke 15 minuten je Gmail-inbox. Probeer het en zeg dan ja." });
    talks.finish(1);
    const card = page.locator(".widget-card");
    await card.getByRole("button", { name: lang === "en" ? "Try it" : "Probeer het" }).waitFor();
    assert.equal(await card.getByRole("button", { name: /Save to library|Bewaar in bibliotheek/ }).count(), 0, "nothing to save: it changes the widget where it stands");
    await card.getByRole("button", { name: lang === "en" ? "Try it" : "Probeer het" }).click();
    const change = card.getByRole("button", { name: lang === "en" ? "Change the text" : "Tekst aanpassen" });
    await change.waitFor();
    assert.equal(await card.getByRole("group").count(), 0, "no canvases to choose");
    const big = card.locator(".yc-r-display");
    const written = async () => (await big.getAttribute("data-whole")) ?? (await big.textContent());
    await until(async () => (await written()) === greetingLine(lang, "Anna") + friday).catch(async (e) => assert.fail(`${e}: ${await written()}`));
    await card.scrollIntoViewIfNeeded();
    await still(page);
    await shot(page, `chat-proposal-${lang}-${size}`);
    assert.ok(await card.locator(".yc-r-display").evaluate((h) => parseFloat(getComputedStyle(h).lineHeight) >= parseFloat(getComputedStyle(h).fontSize) * 0.9), "the big line's own leading");
    await change.click();
    await page.getByText(lang === "en" ? "Your text is changed. From now on it refreshes on its own." : "Je tekst is aangepast. Vanaf nu ververst hij vanzelf.").waitFor();
    const yes = talks.decided.find((x) => x.how === "yes")!;
    assert.deepEqual([yes.id, yes.canvases], [1, undefined], "the yes names no canvas");
    const tile = d.canvases.tiles().find((x) => x.id === greeting.tile)!;
    assert.equal(tile.task, inbox.name);
    if (size === 1440) await text(page).locator(".yc-r-body").getByText(lang === "en" ? / · 3 unread mails$/ : / · 3 ongelezen mails$/).waitFor();
    await still(page);
    await shot(page, `chat-changed-${lang}-${size}`);
    assert.deepEqual(problems, []);
  }
});
