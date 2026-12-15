import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import type { Proposal } from "../../src/lib/types.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { pairFromLink } from "../support/intro.ts";
import { withIdeas } from "../support/ideas.ts";
import { shot } from "../support/shots.ts";
import { itemsView, steps } from "../support/tiles.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
const WIDE: BrowserContextOptions = { viewport: { width: 1440, height: 900 } };
const ALL = [["en", WIDE, 1440, "glass"], ["nl", WIDE, 1440, "paper"], ["en", PHONE, 390, "paper"], ["nl", PHONE, 390, "glass"]] as const;
const W = {
  en: { ask: "Ask your assistant", message: "Your message", title: "Your assistant proposes a change to “Parcels”", leaveOut: "Leave out", days: "Days back",
    note: "It reads again at once. Nothing else changes.", apply: "Apply", notNow: "Not now", done: "Parcels is changed. It reads again now.", showIt: "Show it",
    settled: "This proposal has been handled.", row: "Change the settings of “Parcels”", accept: "Accept", tasks: "Tasks" },
  nl: { ask: "Vraag je assistent", message: "Je bericht", title: "Je assistent stelt een wijziging voor aan “Parcels”", leaveOut: "Leave out", days: "Days back",
    note: "Hij leest meteen opnieuw. Verder verandert er niets.", apply: "Toepassen", notNow: "Niet nu", done: "Parcels is gewijzigd. Hij leest nu opnieuw.", showIt: "Laat zien",
    settled: "Dit voorstel is afgehandeld.", row: "De instellingen van “Parcels” wijzigen", accept: "Accepteren", tasks: "Taken" },
};

async function parcels(t: TestContext, o: BrowserContextOptions & { lang?: "en" | "nl"; surface?: "glass" | "paper" } = {}) {
  const { lang = "en", surface = "glass", ...options } = o;
  const d: StandInFrontDoor = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  const canvas = withIdeas(d);
  Object.assign(d.signIns.find((s) => s.harness === "claude code")!, { state: "present", kind: "subscription" });
  d.assistants.setDefault("claude code");
  d.tasks.add({ name: "Parcels", kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-gmail", operation: "inbox.list", input: {} }] }, accounts: ["acc-gmail"], when: "by hand", on: true,
    settings: { senders: { kind: "list", label: "Senders", value: ["PostNL", "DHL"] }, out: { kind: "list", label: "Leave out", value: [] },
      days: { kind: "number", label: "Days back", min: 1, max: 60, value: 7 } } } as never);
  const tile = d.canvases.addTile({ task: "Parcels", label: "Parcels", view: itemsView({ small: "small" }) },
    { at: Date.now() - 4 * 60_000, run: 2, problem: null, running: false, source: [], ...steps({ items: [{ text: "Coolblue", small: "PostNL · Out for delivery" }, { text: "Zalando", small: "DHL · Out for delivery" }] }) });
  d.canvases.place(canvas, tile);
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
  return { d, page, problems };
}

const panel = (page: Page) => page.locator("#dock-panel");
const still = (page: Page) => until(() => page.evaluate(() => document.getAnimations().filter((a) => a.playState === "running").length === 0));
const proposing = (d: StandInFrontDoor, id: number, settings: Record<string, unknown>): Proposal =>
  ({ id, change: "settings", settings, name: "Parcels", from: { task: "conversation 1", run: d.conversations.answering(1).run }, at: Date.now(), changedFields: null, flows: null, tile: null });

test("a change of settings in the conversation: the setting's row with what it adds; Apply saves it and shows one line with Show it; Not now drops another", { timeout: 240_000 }, async (t) => {
  for (const [lang, o, size, surface] of ALL) {
    const w = W[lang];
    const { d, page, problems } = await parcels(t, { lang, surface, ...o });
    const talks = d.conversations;
    await page.getByRole("button", { name: new RegExp(`^${w.ask}`) }).first().click();
    await panel(page).getByRole("textbox", { name: w.message }).fill("leave Coolblue out of my parcels");
    await page.keyboard.press("Enter");
    await until(() => talks.sent.length === 1);
    talks.proposal(proposing(d, 1, { out: ["Coolblue"] }));
    talks.part(1, { kind: "proposal", proposal: 1 });
    talks.part(1, { kind: "text", text: "Your Coolblue parcels come with PostNL. With this change, the widget skips every parcel that names Coolblue." });
    talks.finish(1);
    const card = panel(page).getByRole("region", { name: w.title });
    await card.getByRole("heading", { name: w.title }).waitFor();
    const row = card.getByRole("listitem").filter({ hasText: w.leaveOut });
    await row.waitFor();
    assert.equal((await row.locator(".sc-chip").textContent())?.replace(/^\+(Add|Toevoegen): /, "+ "), "+ Coolblue");
    assert.equal(await card.getByRole("listitem").count(), 1, "only what changes");
    await card.getByText(w.note).waitFor();
    assert.ok(await card.evaluate((e) => e.classList.contains("yc-trusted")), "the app's own card");
    await card.scrollIntoViewIfNeeded();
    await still(page);
    await shot(page, `settings-card-${lang}-${size}-${surface}`);

    await card.getByRole("button", { name: w.apply }).click();
    await panel(page).getByRole("status").getByText(w.done).waitFor();
    assert.deepEqual(d.tasks.settingsSaved, [{ name: "Parcels", values: { out: ["Coolblue"] } }]);
    assert.deepEqual(talks.decided.map((x) => [x.id, x.how]), [[1, "yes"]]);
    const show = panel(page).getByRole("button", { name: w.showIt });
    await show.waitFor();
    await still(page);
    await shot(page, `settings-applied-${lang}-${size}-${surface}`);

    await panel(page).getByRole("textbox", { name: w.message }).fill("look two weeks back");
    await page.keyboard.press("Enter");
    await until(() => talks.sent.length === 2);
    talks.proposal(proposing(d, 2, { days: 14 }));
    talks.part(1, { kind: "proposal", proposal: 2 });
    talks.finish(1);
    const second = panel(page).getByRole("region", { name: w.title });
    await second.getByRole("listitem").filter({ hasText: w.days }).getByText("14", { exact: true }).waitFor();
    await second.getByRole("button", { name: w.notNow }).click();
    await panel(page).getByText(w.settled).waitFor();
    assert.deepEqual(talks.decided.map((x) => [x.id, x.how]), [[1, "yes"], [2, "no"]]);
    assert.equal(d.tasks.settingsSaved.length, 1, "nothing saved on Not now");
    await panel(page).getByRole("status").getByText(w.done).waitFor();
    await show.click();
    await until(() => new URL(page.url()).hash === "#/");
    await page.locator(".cv-grid > .tile", { hasText: "Parcels" }).waitFor();
    assert.deepEqual(problems, []);
  }
});

test("on Approvals a change of settings shows the same rows under its row, and Accept takes it", { timeout: 120_000 }, async (t) => {
  for (const [lang, o, size, surface] of [ALL[0], ALL[2]] as const) {
    const w = W[lang];
    const { d, page, problems } = await parcels(t, { lang, surface, ...o });
    d.conversations.seed({ proposals: [{ id: 7, change: "settings", settings: { out: ["Coolblue"], senders: ["PostNL"] }, name: "Parcels", from: { task: "conversation 3", run: 30 }, at: Date.now(), changedFields: null, flows: null, tile: null }] });
    await page.reload();
    await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
    await page.evaluate(() => void (location.hash = "#/approvals/tasks"));
    const sheet = page.locator("#approvals-tasks");
    await sheet.getByText(w.row).waitFor();
    const rows = sheet.locator(".sc-row");
    await until(async () => (await rows.count()) === 2);
    assert.deepEqual((await rows.allTextContents()).map((x) => x.replace(/(Add|Remove): /g, "")), ["Leave out+Coolblue", "Senders−DHL"]);
    await still(page);
    await shot(page, `settings-approvals-${lang}-${size}-${surface}`);
    await sheet.getByRole("button", { name: w.accept }).click();
    await until(() => d.tasks.settingsSaved.length === 1);
    assert.deepEqual(d.tasks.settingsSaved, [{ name: "Parcels", values: { out: ["Coolblue"], senders: ["PostNL"] } }]);
    await sheet.waitFor({ state: "detached" });
    assert.deepEqual(problems, []);
  }
});
