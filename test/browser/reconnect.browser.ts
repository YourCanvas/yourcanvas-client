import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { figureView, steps } from "../support/tiles.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";
import type { Task } from "../../src/lib/types.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const WIDE: BrowserContextOptions = { viewport: { width: 1440, height: 900 } };
const EVERY = 15;
const when = { rrule: `FREQ=MINUTELY;INTERVAL=${EVERY}`, timeZone: "Europe/Amsterdam" };
const mailTask = (name: string, account: string, more: Partial<Task> = {}): Task =>
  ({ name, kind: "fixed run", what: { steps: [{ id: "inbox", account, operation: "inbox" }] }, accounts: [account], when, on: true, ...more });

async function morning(t: TestContext, widgets: { task: Task; label: string; size?: "large" | "small"; paused?: "by hand" }[], o: BrowserContextOptions & { lang?: "en" | "nl"; surface?: "glass" | "paper" } = {}) {
  const { lang = "en", surface = "glass", ...options } = o;
  const d: StandInFrontDoor = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  const canvas = d.canvases.canvas({ name: "Morning", greeting: false });
  for (const { task, label, size = "large", paused = null } of widgets) {
    d.tasks.add(task);
    const tile = d.canvases.addTile({ task: task.name, label, view: figureView("new mails today") }, { at: Date.now() - 6 * 60_000, run: 4, problem: null, running: false, paused, ...steps({ n: 3 }) });
    d.canvases.place(canvas, tile, size);
  }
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
  await page.evaluate(() => document.fonts.ready);
  return { d, page, problems };
}

function removeAccount(d: StandInFrontDoor, id: string) {
  d.engine.accounts.splice(d.engine.accounts.findIndex((a) => a.id === id), 1);
  d.engine.emit("account removed", { account: id, source: "webmail" });
}
function signedIn(d: StandInFrontDoor, id: string, name: string, source = "webmail", state: "signed-in" | "signed-out" = "signed-in") {
  const at = new Date().toISOString();
  d.engine.accounts.push({ id, source, name, settings: {}, addedAt: at, session: { state, since: at, evidence: { kind: "sign-in", at } } });
  d.engine.emit("sign-in state", { id: `sign-${id}`, source, account: id, state: "signed in", startedAt: at, endedAt: at });
}
const layerOf = (page: Page, label: string) => page.locator(".cv-grid > .tile").filter({ has: page.locator(".yc-lb", { hasText: new RegExp(`^${label}$`) }) }).locator(".tile-trouble");

const W = {
  en: { removed: "Source removed", nothing: "It reads nothing until you add its source again. You still see what it read last.", off: "It stays off and shows what it read last.",
    again: "Webmail is connected again", use: (a: string) => `Use ${a} for this widget?`, useIt: "Use it", sources: "Open Sources", done: (a: string) => `This widget reads ${a} now.` },
  nl: { removed: "Bron verwijderd", nothing: "Hij leest niets tot je de bron weer toevoegt. Je ziet nog wat hij het laatst las.", off: "Hij staat uit en toont nog wat hij het laatst las.",
    again: "Webmail is weer verbonden", use: (a: string) => `${a} voor deze widget gebruiken?`, useIt: "Gebruiken", sources: "Bronnen openen", done: (a: string) => `Deze widget leest nu ${a}.` },
};

test("a widget whose source was removed: the layer says what is true, then offers the account signed in again; Use it reads it, runs it once and the layer goes", { timeout: 240_000 }, async (t) => {
  for (const [lang, o, size, surface] of [["en", WIDE, 1440, "glass"], ["nl", WIDE, 1440, "paper"], ["en", PHONE, 390, "paper"], ["nl", PHONE, 390, "glass"]] as const) {
    const w = W[lang];
    const { d, page, problems } = await morning(t, [{ task: mailTask("mail", "acc-1"), label: "Inbox" }], { lang, surface, ...o });
    const layer = layerOf(page, "Inbox");
    removeAccount(d, "acc-1");
    await layer.getByText(w.removed).waitFor();
    await layer.getByText(w.nothing).waitFor();
    assert.equal(await layer.getByRole("link").getAttribute("href"), "#/sources");
    assert.equal(await layer.getByRole("button").count(), 0);
    await shot(page, `reconnect-none-${lang}-${size}-${surface}`);
    signedIn(d, "acc-out", "old@webmail.test", "webmail", "signed-out");
    signedIn(d, "acc-red", "u/anna", "reddit");
    await page.waitForTimeout(400);
    assert.equal(await layer.getByRole("button").count(), 0, "nothing offered");
    signedIn(d, "acc-2", "anna@webmail.test");
    await layer.getByText(w.again).waitFor();
    await layer.getByText(w.use("anna@webmail.test")).waitFor();
    assert.equal(await layer.getByRole("link", { name: w.sources }).getAttribute("href"), "#/sources");
    await shot(page, `reconnect-offer-${lang}-${size}-${surface}`);
    await layer.getByRole("button", { name: w.useIt }).click();
    await until(() => d.reconnected.length === 1);
    assert.deepEqual(d.reconnected, [{ name: "mail", from: "acc-1", to: "acc-2" }], "no flows: none change");
    await page.locator(".toast").getByText(w.done("anna@webmail.test")).waitFor();
    await layer.waitFor({ state: "detached" });
    assert.deepEqual(d.tasks.ran, ["mail"], "it runs once now");
    assert.deepEqual(d.tasks.tasks.get("mail")!.accounts, ["acc-2"]);
    await shot(page, `reconnect-done-${lang}-${size}-${surface}`);
    assert.deepEqual(problems, []);
  }
});

test("a widget too small for the sentence names the one account in a small choice first; several accounts are a small choice too; a task switched off says it is off", { timeout: 120_000 }, async (t) => {
  const { d, page, problems } = await morning(t, [
    { task: mailTask("mail", "acc-1"), label: "Inbox" },
    { task: mailTask("small", "acc-s", { on: false }), label: "Small", size: "small", paused: "by hand" },
  ]);
  d.engine.accounts.push({ id: "acc-s", source: "webmail", name: "s@webmail.test", settings: {}, addedAt: new Date().toISOString() });
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  removeAccount(d, "acc-s");
  removeAccount(d, "acc-1");
  const layer = layerOf(page, "Inbox");
  await layer.getByText(W.en.nothing).waitFor();
  assert.equal(await layerOf(page, "Small").getByText(W.en.off).count(), 1);
  signedIn(d, "acc-2", "anna@webmail.test");
  const small = layerOf(page, "Small");
  await small.getByRole("button", { name: "Use it" }).waitFor();
  assert.equal(await small.locator("p").evaluate((p) => getComputedStyle(p).display), "none");
  await shot(page, "reconnect-small-en-1440-glass");
  await small.getByRole("button", { name: "Use it" }).click();
  const menu = page.getByRole("menu", { name: "Which account?" });
  assert.deepEqual(await menu.getByRole("menuitem").allTextContents(), ["Use anna@webmail.test"]);
  await menu.getByRole("menuitem", { name: "Use anna@webmail.test" }).click();
  await until(() => d.reconnected.length === 1);
  assert.deepEqual(d.reconnected[0], { name: "small", from: "acc-s", to: "acc-2" });
  assert.equal(d.tasks.tasks.get("small")!.on, true, "switched on");
  signedIn(d, "acc-3", "work@webmail.test");
  await layer.getByText("Choose the account for this widget.").waitFor();
  await shot(page, "reconnect-several-en-1440-glass");
  await layer.getByRole("button", { name: "Choose account" }).click();
  assert.deepEqual(await menu.getByRole("menuitem").allTextContents(), ["Use anna@webmail.test", "Use work@webmail.test"]);
  await shot(page, "reconnect-choice-en-1440-glass");
  await menu.getByRole("menuitem", { name: "Use work@webmail.test" }).click();
  await until(() => d.reconnected.length === 2);
  assert.deepEqual(d.reconnected[1], { name: "mail", from: "acc-1", to: "acc-3" });
  assert.deepEqual(problems, []);
});

test("flows that change with the account are accepted first; a refusal is said; a widget whose source is not known says to make it again", { timeout: 120_000 }, async (t) => {
  const flowing: Task = { name: "replies", kind: "fixed run", accounts: ["acc-1", "acc-b"], when, on: true,
    what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox" }, { id: "reply", account: "acc-b", operation: "send", input: { subject: { $from: "inbox", path: "items[0].subject" } } }] } };
  const { d, page, problems } = await morning(t, [{ task: flowing, label: "Replies" }, { task: mailTask("ghost", "acc-ghost"), label: "Ghost" }]);
  signedIn(d, "acc-b", "b@webmail.test", "webmail", "signed-out");
  removeAccount(d, "acc-1");
  signedIn(d, "acc-2", "anna@webmail.test");
  const layer = layerOf(page, "Replies");
  await layer.getByRole("button", { name: "Use it" }).click();
  const consent = page.getByRole("dialog", { name: "What goes from one site to another" });
  await consent.waitFor();
  await shot(page, "reconnect-flows-en-1440-glass");
  await consent.getByRole("button", { name: "Go back" }).click();
  await consent.waitFor({ state: "detached" });
  assert.deepEqual(d.reconnected, []);
  await layer.getByRole("button", { name: "Use it" }).click();
  await consent.getByRole("button", { name: "Accept" }).click();
  await until(() => d.reconnected.length === 1);
  assert.deepEqual(d.reconnected[0], { name: "replies", from: "acc-1", to: "acc-2",
    flows: [{ from: { account: "acc-2", operation: "inbox", path: "items[0].subject" }, to: { account: "acc-b", operation: "send", input: "subject" } }] });
  const ghost = layerOf(page, "Ghost");
  await ghost.getByRole("button", { name: "Use it" }).click();
  const make = "Your Canvas doesn't know which source this widget read. Make the widget again.";
  await page.locator(".toast").getByText(`That didn't work. ${make}`).waitFor();
  await ghost.getByText(make).waitFor();
  assert.equal(await ghost.getByRole("button").count(), 0, "no offer any more");
  await shot(page, "reconnect-unknown-en-1440-glass");
  assert.equal(d.reconnected.length, 1);
  assert.deepEqual(problems, []);
});
