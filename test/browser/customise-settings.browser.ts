import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import type { Task } from "../../src/lib/types.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { shot } from "../support/shots.ts";
import { pairFromLink } from "../support/intro.ts";
import { withIdeas } from "../support/ideas.ts";
import { hold, rightClick } from "../support/widget-menu.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function device(t: TestContext, d: StandInFrontDoor, o: BrowserContextOptions & { lang?: "en" | "nl"; surface?: "glass" | "paper" } = {}) {
  const { lang = "en", surface = "glass", ...options } = o;
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", ...options });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, d.pairingLink());
  await page.evaluate(([lang, surface]) => {
    localStorage.setItem("yourcanvas-language", lang);
    localStorage.setItem("yourcanvas-look", JSON.stringify({ surface, tint: "wall" }));
    (localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-widget-menu-told", "seen"));
  }, [lang, surface]);
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  return { page, problems };
}

const HOURLY = { rrule: "FREQ=HOURLY", timeZone: "Europe/Amsterdam" };
const parcels = {
  name: "Parcels", kind: "fixed run", accounts: ["acc-gmail"], when: HOURLY, on: true,
  settings: {
    senders: { kind: "list", label: "Senders", value: ["Jan de Vries", "NS"] },
    leave: { kind: "list", label: "Leave out", value: [] },
  },
  what: { steps: [
    { id: "inbox", account: "acc-gmail", operation: "inbox.list", input: {} },
    { id: "kept", list: { from: [{ $from: "inbox", items: "items" }], where: [{ field: "from", contains: { $setting: "senders" } }, { not: { field: "subject", contains: { $setting: "leave" } } }], limit: 8 } },
  ] },
} as unknown as Task;
const posts = {
  name: "Posts", kind: "fixed run", accounts: ["acc-reddit"], when: HOURLY, on: true,
  settings: {
    sub: { kind: "text", label: "Subreddit", value: "Utrecht" },
    sort: { kind: "choice", label: "Order", options: [{ value: "hot", label: "Hot", hint: "What people talk about now" }, { value: "new", label: "New", hint: "The newest first" }], value: "hot" },
    limit: { kind: "number", label: "How many", min: 1, max: 20, value: 4 },
  },
  what: { steps: [{ id: "posts", account: "acc-reddit", operation: "feed.list", input: { subreddit: { $setting: "sub" }, sort: { $setting: "sort" }, limit: { $setting: "limit" } } }] },
} as unknown as Task;
const list = (step: string, field: string, label?: string, sub?: string) => ({ task: step === "kept" ? "Parcels" : "Posts", ...(label ? { label } : {}), ...(sub ? { sub } : {}),
  view: { type: "repeat", items: { $from: step, path: "items" }, fill: true, divide: true, more: "{n} more", empty: "Nothing here", item: { type: "text", role: "title", lines: 1, value: { $item: field } } } });

function morning(d: StandInFrontDoor) {
  const canvas = withIdeas(d, { added: ["gmail", "reddit"] });
  for (const t of [parcels, posts]) {
    d.tasks.add(structuredClone(t));
    d.tasks.handle("task.run", { name: t.name });
  }
  const a = d.canvases.addTile(list("kept", "subject", "Parcels") as never);
  const b = d.canvases.addTile(list("posts", "title", "Posts", "r/{sub}") as never);
  d.canvases.place(canvas, a, { wide: { x: 0, y: 0, w: 4, h: 6 } });
  d.canvases.place(canvas, b, { wide: { x: 4, y: 0, w: 4, h: 6 } });
  return { a, b };
}

const customise = async (page: Page, tile: number, word = "Customise", phone = false) => {
  const there = page.locator(`.tile[data-tile="${tile}"]`);
  await (await (phone ? hold(page, there) : rightClick(page, there))).getByRole("menuitem", { name: word }).click();
  return page.getByRole("dialog", { name: word });
};
const titles = (page: Page, tile: number) => page.locator(`.tile[data-tile="${tile}"] .yc-it`).evaluateAll((els) => els.filter((e) => (e as HTMLElement).offsetParent).map((e) => e.textContent?.trim()));

test("a widget's settings in Customise: a list's chips, the trial read, Save with task.settings; a number out of range waits; Cancel puts back; the header follows", { timeout: 150_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  const { a, b } = morning(d);
  const { page, problems } = await device(t, d);
  let visible: Awaited<ReturnType<typeof titles>> = [];
  await until(async () => (visible = await titles(page, a)).length === 2);
  assert.deepEqual(visible, ["Boiler service on Thursday", "Your journey on Saturday has changed"]);

  let panel = await customise(page, a);
  await panel.getByRole("heading", { name: "Settings" }).waitFor();
  const heads = await panel.locator("h3").allTextContents();
  assert.deepEqual(heads.slice(0, 2), ["Settings", "Size"]);
  const senders = panel.getByRole("listitem").filter({ hasText: "Senders" });
  assert.deepEqual(await senders.locator(".wi-chip").allInnerTexts(), ["Jan de Vries", "NS"]);
  await shot(page, "f1-customise-settings-en-glass");
  await senders.getByPlaceholder("Add one").fill("Studio Haven");
  await senders.getByPlaceholder("Add one").press("Enter");
  assert.deepEqual(await senders.locator(".wi-chip").allInnerTexts(), ["Jan de Vries", "NS", "Studio Haven"]);
  await until(() => d.triedSettings.length === 1);
  assert.deepEqual(d.triedSettings[0], { name: "Parcels", values: { senders: ["Jan de Vries", "NS", "Studio Haven"] } });
  await until(async () => (await titles(page, a)).includes("Invoice November"));
  assert.equal(d.tasks.settingsSaved.length, 0, "a trial keeps nothing");
  await shot(page, "f5-customise-trial-en-glass");
  await senders.getByRole("button", { name: "Remove NS" }).click();
  await until(() => d.triedSettings.length === 2);
  await panel.getByRole("button", { name: "Save" }).click();
  await panel.waitFor({ state: "detached" });
  assert.deepEqual(d.tasks.settingsSaved, [{ name: "Parcels", values: { senders: ["Jan de Vries", "Studio Haven"] } }]);
  await until(async () => (await titles(page, a)).join() === "Boiler service on Thursday,Invoice November");

  panel = await customise(page, b);
  const many = panel.getByRole("listitem").filter({ hasText: "How many" });
  await many.getByRole("textbox").fill("30");
  await panel.getByText("From 1 to 20.").waitFor();
  assert.equal(await many.getByRole("textbox").getAttribute("aria-invalid"), "true");
  assert.equal(await panel.getByRole("button", { name: "Save" }).isDisabled(), true);
  await page.waitForTimeout(600);
  assert.equal(d.triedSettings.length, 2, "a value outside its range is not read with");
  await shot(page, "f21-customise-out-of-range-en-glass");
  for (const typed of ["-", "1e", "abc"]) {
    await many.getByRole("textbox").fill(typed);
    await panel.getByText("From 1 to 20.").waitFor();
    assert.equal(await panel.getByRole("button", { name: "Save" }).isDisabled(), true, typed);
  }
  assert.equal(d.triedSettings.length, 2, "nothing that is no number is read with");
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  d.answers.before = async (command) => (command === "task.try" ? held : undefined);
  await many.getByRole("textbox").fill("2");
  await page.waitForTimeout(500);
  await many.getByRole("textbox").fill("4");
  await many.getByRole("textbox").fill("2");
  await page.waitForTimeout(500);
  d.answers.before = undefined;
  release();
  await until(async () => (await titles(page, b)).length === 2);
  await until(async () => !(await page.locator(`.tile[data-tile="${b}"] .yc-fr.running`).count()));
  await panel.getByRole("radio", { name: /^New/ }).click();
  await panel.getByRole("listitem").filter({ hasText: "Subreddit" }).getByRole("textbox").fill("Amsterdam");
  await until(async () => (await page.locator(`.tile[data-tile="${b}"] .yc-w-hd`).innerText()).includes("r/Amsterdam"));
  await until(() => d.triedSettings.some((x) => x.name === "Posts" && (x.values as { sub?: string }).sub === "Amsterdam"));
  await panel.getByRole("button", { name: "Cancel" }).click();
  await panel.waitFor({ state: "detached" });
  await until(async () => (await titles(page, b)).length === 4);
  assert.match(await page.locator(`.tile[data-tile="${b}"] .yc-w-hd`).innerText(), /r\/Utrecht/);
  assert.equal(d.tasks.settingsSaved.length, 1);

  d.tasks.failing.set("Parcels", { kind: "sign in again" } as never);
  panel = await customise(page, a);
  await panel.getByRole("heading", { name: "Settings" }).waitFor();
  const out = panel.getByRole("listitem").filter({ hasText: "Leave out" });
  await out.getByPlaceholder("Add one").fill("Invoice");
  await out.getByPlaceholder("Add one").press("Enter");
  await panel.getByRole("alert").filter({ hasText: "It didn't read with this." }).waitFor();
  assert.equal(await panel.getByRole("button", { name: "Save" }).isDisabled(), false);
  const layer = page.locator(`.tile[data-tile="${a}"] .tile-strip`);
  await layer.filter({ hasText: "Couldn't refresh" }).waitFor();
  assert.equal(await page.locator(`.tile[data-tile="${a}"]`).evaluate((el) => el.classList.contains("has-problem")), false, "no layer: what it read last stays in view");
  await shot(page, "f22-customise-trial-failed-en-glass");
  const tried = d.triedSettings.length;
  const runs = d.tasks.ran.length;
  d.tasks.failing.delete("Parcels");
  await layer.getByRole("button", { name: "Try again" }).click();
  await until(() => d.triedSettings.length === tried + 1);
  await layer.waitFor({ state: "detached" });
  assert.equal(await panel.getByRole("alert").filter({ hasText: "It didn't read with this." }).count(), 0);
  assert.equal(d.tasks.ran.length, runs, "the saved task did not run");
  await panel.getByRole("button", { name: "Cancel" }).click();
  await panel.waitFor({ state: "detached" });

  const last = d.tasks.resultOf("Parcels")!;
  d.canvases.draw(a, { json: last.json, at: last.at, run: last.run, problem: { kind: "did not finish", outcome: { kind: "at limit" } } });
  await layer.filter({ hasText: "Couldn't refresh" }).waitFor();
  d.tasks.failing.set("Parcels", { kind: "sign in again" } as never);
  panel = await customise(page, a);
  const leave = panel.getByRole("listitem").filter({ hasText: "Leave out" });
  await leave.getByPlaceholder("Add one").fill("Invoice");
  await leave.getByPlaceholder("Add one").press("Enter");
  await panel.getByRole("alert").filter({ hasText: "It didn't read with this." }).waitFor();
  await leave.getByRole("button", { name: "Remove Invoice" }).click();
  await until(async () => (await panel.getByRole("alert").filter({ hasText: "It didn't read with this." }).count()) === 0);
  d.tasks.failing.delete("Parcels");
  const before = { tried: d.triedSettings.length, runs: d.tasks.ran.length };
  await layer.getByRole("button", { name: "Try again" }).click();
  await until(() => d.tasks.ran.length === before.runs + 1);
  assert.equal(d.triedSettings.length, before.tried, "no trial read");
  await panel.getByRole("button", { name: "Cancel" }).click();
  assert.deepEqual(problems, []);
});

test("Settings in Customise on a phone, in paper and Dutch: chips run on, rows of 44 px, the widget in sight", { timeout: 120_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  const { a } = morning(d);
  const { page, problems } = await device(t, d, { lang: "nl", surface: "paper", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await until(async () => (await titles(page, a)).length > 0);
  const panel = await customise(page, a, "Aanpassen", true);
  const senders = panel.getByRole("listitem").filter({ hasText: "Senders" });
  await senders.getByPlaceholder("Voeg er een toe").fill("Studio Haven");
  await senders.getByPlaceholder("Voeg er een toe").press("Enter");
  await until(() => d.triedSettings.length === 1);
  for (const box of await panel.locator(".wi-set > li").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) assert.ok(box >= 44, `a row of ${box} px`);
  for (const box of await senders.locator(".wi-x").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().height))) assert.ok(box >= 44, `a remove button of ${box} px`);
  const long = "Stichting Woningcorporatie Utrecht en Omstreken Klantenservice";
  await senders.getByPlaceholder("Voeg er een toe").fill(long);
  await senders.getByPlaceholder("Voeg er een toe").press("Enter");
  const x = senders.getByRole("button", { name: `${long} weghalen` });
  const [xBox, panelBox] = [await x.boundingBox(), await panel.boundingBox()];
  assert.ok(xBox && panelBox && xBox.x + xBox.width <= panelBox.x + panelBox.width, "its × inside the panel");
  await page.waitForTimeout(400);
  await shot(page, "f17-customise-settings-nl-paper-390");
  assert.deepEqual(problems, []);
});

const COUNTRIES = { en: ["Austria", "Belgium", "Bulgaria", "Croatia", "Cyprus", "Estonia", "Finland", "France", "Germany", "Ireland", "Italy", "Latvia", "Lithuania", "Luxembourg", "Netherlands", "Slovakia", "Slovenia", "Euro area"],
  nl: ["Oostenrijk", "België", "Bulgarije", "Kroatië", "Cyprus", "Estland", "Finland", "Frankrijk", "Duitsland", "Ierland", "Italië", "Letland", "Litouwen", "Luxemburg", "Nederland", "Slowakije", "Slovenië", "Eurozone"] };
const CODES = ["AT", "BE", "BG", "HR", "CY", "EE", "FI", "FR", "DE", "IE", "IT", "LV", "LT", "LU", "NL", "SK", "SI", "U2"];
const savings = (lang: "en" | "nl") => ({
  name: "Posts", kind: "fixed run", accounts: ["acc-reddit"], when: HOURLY, on: true,
  settings: { country: { kind: "choice", label: lang === "en" ? "Country" : "Land", options: CODES.map((value, i) => ({ value, label: COUNTRIES[lang][i]! })), value: "NL" } },
  what: { steps: [{ id: "posts", account: "acc-reddit", operation: "feed.list", input: { subreddit: { $setting: "country" } } }] },
}) as unknown as Task;

for (const lang of ["en", "nl"] as const) {
  test(`a choice of more than eight is one value that opens the app's own list, where typing finds one (${lang})`, { timeout: 120_000 }, async (t) => {
    const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
    t.after(() => d.close());
    const canvas = withIdeas(d, { added: ["gmail", "reddit"] });
    d.tasks.add(structuredClone(savings(lang)));
    d.tasks.handle("task.run", { name: "Posts" });
    const b = d.canvases.addTile(list("posts", "title", "Savings rate") as never);
    d.canvases.place(canvas, b, { wide: { x: 0, y: 0, w: 4, h: 6 } });
    const { page, problems } = await device(t, d, { lang });
    await until(async () => (await titles(page, b)).length > 0);
    const panel = await customise(page, b, lang === "en" ? "Customise" : "Aanpassen");
    const row = panel.getByRole("listitem").filter({ hasText: lang === "en" ? "Country" : "Land" });
    assert.equal(await row.getByRole("radio").count(), 0);
    const value = row.getByRole("button", { name: lang === "en" ? "Country: Netherlands" : "Land: Nederland" });
    await value.click();
    const listbox = row.getByRole("listbox");
    await listbox.waitFor();
    assert.equal(await listbox.getByRole("option").count(), 18);
    assert.equal(await listbox.getByRole("option", { selected: true }).innerText(), lang === "en" ? "Netherlands" : "Nederland");
    const box = await listbox.evaluate((el) => { const list = el.parentElement!; return { scrolls: list.scrollHeight > list.clientHeight, bottom: list.getBoundingClientRect().bottom }; });
    assert.ok(box.scrolls && box.bottom <= 900, JSON.stringify(box));
    await page.keyboard.type(lang === "en" ? "ge" : "du");
    await shot(page, `long-choice-${lang}-glass`);
    assert.equal(await page.evaluate(() => document.activeElement?.textContent), lang === "en" ? "Germany" : "Duitsland");
    await page.keyboard.press("Enter");
    await listbox.waitFor({ state: "detached" });
    await row.getByRole("button", { name: lang === "en" ? "Country: Germany" : "Land: Duitsland" }).waitFor();
    await until(() => d.triedSettings.some((x) => (x.values as { country?: string }).country === "DE"));
    await row.getByRole("button", { name: /Germany|Duitsland/ }).click();
    await listbox.waitFor();
    await page.keyboard.press("Escape");
    await listbox.waitFor({ state: "detached" });
    assert.equal(await panel.isVisible(), true);
    assert.deepEqual(problems, []);
  });
}

const utrecht = { name: "Utrecht", region: "Utrecht", country: "Netherlands", latitude: 52.0907, longitude: 5.1214 };
const weatherTask = {
  name: "Weather", kind: "fixed run", accounts: ["acc-weather"], when: HOURLY, on: true,
  settings: { place: { kind: "place", label: "Place", value: utrecht } },
  what: { steps: [{ id: "now", account: "acc-weather", operation: "forecast.now", input: { lat: { $setting: "place", field: "latitude" }, lon: { $setting: "place", field: "longitude" } } }] },
} as unknown as Task;

for (const [lang, width, height, surface] of [["en", 1440, 900, "glass"], ["nl", 390, 844, "paper"]] as const) {
  test(`a place setting in Customise: the place it has, a name looked up by Enter or the button with no form of its own, the places found to pick from, the widget following, then Save (${lang}, ${width})`, { timeout: 120_000 }, async (t) => {
    const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
    t.after(() => d.close());
    const canvas = withIdeas(d, { added: ["weather", "places"] });
    const added = "2026-11-20T09:00:00.000Z";
    d.engine.accounts.push({ id: "acc-weather", source: "weather", name: "Weather", settings: {}, addedAt: added } as never, { id: "acc-places", source: "places", name: "Places", settings: {}, addedAt: added } as never);
    d.tasks.add(structuredClone(weatherTask));
    d.tasks.handle("task.run", { name: "Weather" });
    const tile = d.canvases.addTile({ task: "Weather", label: "Weather", sub: "{place.name}", view: { type: "text", role: "figure", key: "value", value: { $from: "now", path: "temperature", as: "number", unit: "celsius" } } } as never);
    d.canvases.place(canvas, tile, { wide: { x: 0, y: 3, w: 4, h: 4 } });
    const phone = width < 600;
    const { page, problems } = await device(t, d, { lang, surface, viewport: { width, height }, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
    const header = page.locator(`.tile[data-tile="${tile}"] .yc-w-hd`);
    await until(async () => (await header.innerText()).includes("Utrecht"));
    const panel = await customise(page, tile, lang === "en" ? "Customise" : "Aanpassen", phone);
    const row = panel.locator('.wi-set > li[data-kind="place"]');
    await row.waitFor();
    assert.equal(await row.locator(".s-ico svg").count(), 1, "its own icon");
    assert.deepEqual([await row.locator(".place-now").evaluate((p) => p.firstChild?.textContent), await row.locator(".place-now small").innerText()], ["Utrecht", "Netherlands"], "the place it has, a region named as the place once");
    assert.equal(await row.locator(".place-field").evaluate((el) => el.closest("form") === null && el.querySelector("form") === null), true, "no form of its own, none around it");
    const name = row.getByRole("textbox", { name: "Place" });
    assert.equal(await name.inputValue(), "", "no city typed over the place it has");
    await name.fill("Springfield");
    await name.press("Enter");
    const pick = row.getByRole("radiogroup", { name: lang === "en" ? "Which one do you mean?" : "Welke bedoel je?" });
    await pick.waitFor();
    assert.equal(await pick.getByRole("radio").count(), 3);
    assert.equal(await row.locator(".place-now").count(), 0, "the places found in its stead");
    assert.equal(await panel.getByRole("button", { name: lang === "en" ? "Save" : "Bewaren" }).isDisabled(), true, "nothing to save until one is picked");
    await pick.getByRole("radio", { name: /Massachusetts/ }).click();
    await until(() => d.triedSettings.some((x) => (x.values as { place?: { region?: string } }).place?.region === "Massachusetts"));
    await until(async () => (await header.innerText()).includes("Springfield"));
    await panel.locator(".place-field").scrollIntoViewIfNeeded();
    await shot(page, `wp-place-customise-${lang}-${width}-${surface}`);
    await panel.getByRole("button", { name: lang === "en" ? "Save" : "Bewaren" }).click();
    await panel.waitFor({ state: "detached" });
    assert.deepEqual(d.tasks.settingsSaved, [{ name: "Weather", values: { place: { name: "Springfield", region: "Massachusetts", country: "United States", latitude: 42.1015, longitude: -72.5898 } } }]);
    await until(async () => (await header.innerText()).includes("Springfield"));
    assert.equal(d.engine.tryouts.filter((r) => r.operation === "place.lookup").length, 1, "one look-up, for the name given");
    assert.deepEqual(problems, []);
  });
}
