import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { pairFromLink } from "../support/intro.ts";
import { withIdeas } from "../support/ideas.ts";
import { shot } from "../support/shots.ts";
import { figureView, steps } from "../support/tiles.ts";
import { rightClick } from "../support/widget-menu.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const WIDE: BrowserContextOptions = { viewport: { width: 1440, height: 900 } };
const W = {
  en: { message: "Your message", send: "Send", stop: "Stop the answer", next: "Up next", takeBack: "Take back", ask: "Ask your assistant", assistant: "Assistant",
    one: "with 1 widget", already: "A message is waiting already. Take it back to change it.", stopped: "You stopped this answer." },
  nl: { message: "Je bericht", send: "Versturen", stop: "Het antwoord stoppen", next: "Hierna", takeBack: "Terugnemen", ask: "Vraag je assistent", assistant: "Assistent",
    one: "met 1 widget", already: "Er wacht al een bericht. Neem het terug om het te wijzigen.", stopped: "Je hebt dit antwoord gestopt." },
};

async function chatting(t: TestContext, o: BrowserContextOptions & { lang?: "en" | "nl"; surface?: "glass" | "paper" } = {}) {
  const { lang = "en", surface = "glass", ...options } = o;
  const d: StandInFrontDoor = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  const canvas = withIdeas(d);
  Object.assign(d.signIns.find((s) => s.harness === "claude code")!, { state: "present", kind: "subscription" });
  d.assistants.setDefault("claude code");
  d.tasks.add({ name: "Weather", kind: "fixed run", what: { steps: [] }, accounts: [], when: "by hand", on: true });
  const weather = d.canvases.addTile({ task: "Weather", label: "Weather", sub: "Utrecht", view: figureView("Light rain from 15:00", { unit: "celsius" }) },
    { at: Date.now() - 4 * 60_000, run: 2, problem: null, running: false, source: [], ...steps({ n: 7 }) });
  d.canvases.place(canvas, weather);
  const context = await browser.newContext({ ignoreHTTPSErrors: true, ...WIDE, locale: lang === "nl" ? "nl-NL" : "en-US", ...options });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, d.pairingLink());
  await page.evaluate(([lang, surface]) => {
    localStorage.setItem("yourcanvas-language", lang!);
    localStorage.setItem("yourcanvas-look", JSON.stringify({ surface, tint: "wall" }));
    (localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-widget-menu-told", "seen"));
  }, [lang, surface]);
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  return { d, page, problems, weather };
}

const panel = (page: Page) => page.locator("#dock-panel");
const row = (page: Page) => panel(page).locator(".talk-waiting");

test("sent while it answers, a message waits above the field; a second is refused; Take back puts it back; Stop leaves it to go next, with the person's own words", { timeout: 240_000 }, async (t) => {
  for (const [lang, o, size, surface] of [["en", WIDE, 1440, "glass"], ["nl", WIDE, 1440, "paper"], ["en", PHONE, 390, "paper"], ["nl", PHONE, 390, "glass"]] as const) {
    const w = W[lang];
    const { d, page, problems } = await chatting(t, { lang, surface, ...o });
    const talks = d.conversations;
    await page.getByRole("button", { name: new RegExp(`^${w.ask}`) }).first().click();
    const field = panel(page).getByRole("textbox", { name: w.message });
    await field.fill("What does Bert want?");
    await page.keyboard.press("Enter");
    await until(() => /^#\/chat\/\d+$/.test(new URL(page.url()).hash));
    const id = talks.sent[0]!.conversation;
    const stop = panel(page).getByRole("button", { name: w.stop });
    const send = panel(page).getByRole("button", { name: w.send, exact: true });
    await stop.waitFor();
    assert.equal(await send.isDisabled(), true);
    await field.fill("And where?");
    assert.equal(await send.isDisabled(), false, "words: Send sends while it answers");
    await page.keyboard.press("Enter");
    await row(page).getByText("And where?").waitFor();
    assert.equal(await row(page).getByText(w.next).count(), 1);
    assert.equal(await field.inputValue(), "", "the field is free again");
    assert.equal(talks.sent.length, 2);
    await shot(page, `queue-waiting-${lang}-${size}-${surface}`);
    await page.reload();
    await row(page).getByText("And where?").waitFor();
    await field.fill("And when?");
    await page.keyboard.press("Enter");
    await panel(page).getByRole("alert").getByText(w.already).waitFor();
    assert.equal(await field.inputValue(), "And when?");
    await shot(page, `queue-refused-${lang}-${size}-${surface}`);
    await row(page).getByRole("button", { name: w.takeBack }).click();
    await row(page).waitFor({ state: "detached" });
    assert.equal(await field.inputValue(), "And where?\nAnd when?");
    await field.fill("And where?");
    await page.keyboard.press("Enter");
    await row(page).waitFor();
    await stop.click();
    await panel(page).getByText(w.stopped).waitFor();
    await panel(page).locator(".turn .said", { hasText: "And where?" }).waitFor();
    await row(page).waitFor({ state: "detached" });
    await stop.waitFor();
    assert.equal(talks.answering(id).text, "And where?");
    assert.deepEqual(talks.cancelled.length, 1);
    await shot(page, `queue-started-${lang}-${size}-${surface}`);
    talks.part(id, { kind: "text", text: "At the station." });
    talks.finish(id);
    await panel(page).getByText("At the station.").waitFor();
    assert.deepEqual(problems, []);
  }
});

test("a message with a widget waits with it; Take back puts the widget's chip back in the field; taken back on another device, the row goes", { timeout: 120_000 }, async (t) => {
  const { d, page, problems, weather } = await chatting(t);
  const evening = d.canvases.canvas({ name: "Evening", greeting: false });
  const talks = d.conversations;
  await page.getByRole("button", { name: /^Ask your assistant/ }).first().click();
  const field = panel(page).getByRole("textbox", { name: "Your message" });
  await field.fill("Tell me a story.");
  await page.keyboard.press("Enter");
  await until(() => /^#\/chat\/\d+$/.test(new URL(page.url()).hash));
  const id = talks.sent[0]!.conversation;
  const tile = page.locator(".cv-grid > .tile").filter({ has: page.locator(".yc-lb", { hasText: /^Weather$/ }) });
  await (await rightClick(page, tile)).getByRole("menuitem", { name: "Ask your assistant" }).click();
  await panel(page).locator(".ask-ref .ask-name", { hasText: "Weather" }).waitFor();
  await field.fill("Will it rain?");
  await page.keyboard.press("Enter");
  await row(page).getByText("with 1 widget").waitFor();
  assert.deepEqual(talks.sent.at(-1)!.widgets?.map((x) => x.tile), [weather]);
  assert.equal(await panel(page).locator(".ask-ref").count(), 0, "the chip went with it");
  await shot(page, "queue-widget-en-1440-glass");
  await row(page).getByRole("button", { name: "Take back" }).click();
  await panel(page).locator(".ask-ref .ask-name", { hasText: "Weather" }).waitFor();
  assert.equal(await field.inputValue(), "Will it rain?");
  await row(page).waitFor({ state: "detached" });
  for (const shown of ["Morning", "Evening"]) {
    await field.press("Enter");
    await until(() => talks.sent.length === (shown === "Morning" ? 3 : 4));
    await row(page).waitFor();
    if (shown === "Evening") await page.evaluate((id) => localStorage.setItem("yourcanvas-canvas", String(id)), evening);
    await page.reload();
    await page.getByRole("heading", { level: 1, name: shown }).waitFor();
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    if (shown === "Evening") d.answers.before = async (name: string) => void (name === "tile.list" && (await held));
    await row(page).getByRole("button", { name: "Take back" }).click();
    if (shown === "Evening") {
      await page.waitForTimeout(300);
      assert.equal(await field.inputValue(), "", "the words wait for the chip");
      await field.fill("Quick");
      await field.press("Enter");
      await page.waitForTimeout(200);
      assert.equal(talks.sent.length, 4, "nothing is sent while it comes back");
      assert.equal(await panel(page).getByRole("button", { name: "Send", exact: true }).isDisabled(), true);
      release();
      d.answers.before = undefined;
    }
    await panel(page).locator(".ask-ref .ask-name", { hasText: "Weather" }).waitFor();
    await row(page).waitFor({ state: "detached" });
    assert.equal(await field.inputValue(), shown === "Evening" ? "Will it rain?\nQuick" : "Will it rain?");
    if (shown === "Evening") await field.fill("Will it rain?");
  }
  await panel(page).getByRole("textbox", { name: "Your message" }).press("Enter");
  await row(page).waitFor();
  assert.equal((await talks.handle("conversation.take-back", { id }))?.[0], 200);
  await row(page).waitFor({ state: "detached" });
  talks.finish(id);
  assert.deepEqual(problems, []);
});
