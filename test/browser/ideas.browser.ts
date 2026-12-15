import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { galleryChecksOf, galleryIndexOf, SCHOOL_HOLIDAYS, WIDGET_FILES } from "../../src/page/demo/widgets.ts";
import type { WidgetDerived } from "@yourcanvas/protocol/contracts/assistant-engine";
import { figureView, headView, itemsView, steps } from "../support/tiles.ts";
import { FORMAT } from "@yourcanvas/protocol/widget/format";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { withIdeas } from "../support/ideas.ts";
import { onCanvas, openFromMenu, pairFromLink } from "../support/intro.ts";
import { Refusal } from "../stand-ins/connection-engine.ts";
import { measure } from "../support/contrast.ts";
import { shot } from "../support/shots.ts";
import { rightClick } from "../support/widget-menu.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function setUp(t: TestContext, { lang = "en", ideas = {}, ...o }: BrowserContextOptions & { lang?: "en" | "nl"; ideas?: Parameters<typeof withIdeas>[1] } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const canvas = withIdeas(door, ideas);
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", ...o });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, door.pairingLink());
  if (lang === "nl") {
    await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
    await page.reload();
    await onCanvas(page);
  }
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor({ state: "attached" });
  return { door, page, problems, canvas };
}

const sheet = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
const hash = (page: Page) => new URL(page.url()).hash;
const focused = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent?.trim());
const tileOf = (page: Page, text: string) => page.locator(".cv-tiles:not(.alone) .tile", { hasText: text });
const tileNamed = (page: Page, name: string) => page.locator(".cv-tiles:not(.alone) .tile").filter({ has: page.getByRole("button", { name: `More for ${name}`, exact: true }) });

function placed(d: StandInFrontDoor, canvas: number, o: { name: string; account: string; step: string; operation: string; input: Record<string, unknown>; rrule: string; tile: { view: import("@yourcanvas/protocol/widget/blocks").Block } }) {
  d.tasks.add({ name: o.name, kind: "fixed run", what: { steps: [{ id: o.step, account: o.account, operation: o.operation, input: o.input }] }, accounts: [o.account], when: { rrule: o.rrule, timeZone: "Europe/Amsterdam" }, on: true });
  d.tasks.handle("task.run", { name: o.name });
  const tile = d.canvases.addTile({ task: o.name, ...o.tile });
  d.canvases.place(canvas, tile);
  return tile;
}

test("Discover lists the gallery's widgets as the engine checks them; the weather: one lookup per name, a pick, each step said, the widget on the canvas", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  assert.match(await page.locator(".tile.is-text").innerText(), /Ask your assistant for a widget, or add one from Discover\./);
  await page.evaluate(() => {
    const said = ((window as any).said = [] as string[]);
    new MutationObserver(() => document.querySelectorAll(".ideas :is(.quiet, .smain > [role=status])").forEach((el) => !el.textContent || said.includes(el.textContent) || said.push(el.textContent)))
      .observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  const asked: string[] = [];
  page.on("response", (r) => void (/\/assistant\/(widget|gallery)\.check/.test(r.url()) && asked.push(new URL(r.url()).pathname)));
  await openFromMenu(page, "Discover");
  const ideas = sheet(page, "Discover");
  await ideas.waitFor();
  assert.equal(hash(page), "#/ideas");
  await ideas.locator(".card").first().waitFor();
  await until(() => door.gallery.asked === 2);
  await page.waitForTimeout(400);
  assert.ok(asked.length <= 1 && asked.every((a) => a === "/assistant/gallery.checks"), `one request for every check, none per widget: ${asked.join(", ")}`);
  assert.ok((await page.evaluate(() => (window as any).said as string[])).every((l) => l === "Loading widgets…"), "nothing is called missing or not shown while the list is read and checked");
  assert.deepEqual(await ideas.locator(".card .open").allTextContents(), ["Weather", "Your inbox", "A subreddit", "News from a feed", "Your X timeline"], "most liked first, within each kind");
  assert.equal(door.gallery.asked, 2, "the list as the home keeps it: a device never makes it ask the gallery");
  assert.equal(await page.locator(".cv").evaluate((el) => (el as HTMLElement).inert), true, "the canvas under it is out of reach");

  await ideas.getByRole("link", { name: "Weather" }).click();
  assert.equal(hash(page), "#/ideas/weather");
  await ideas.getByRole("heading", { name: "Weather" }).waitFor();
  const add = ideas.getByRole("button", { name: "Add to Morning" });
  assert.equal(await add.isDisabled(), true, "nothing to add until a place is picked");
  assert.match(await ideas.locator(".sends").last().innerText(), /Your coordinates, cut to four decimals, go to MET Norway/, "which service gets the coordinates");
  assert.match(await ideas.locator(".sends").last().innerText(), /The name you fill in goes to Photon by komoot/, "and which gets the name");
  assert.match(await ideas.locator(".srcs").innerText(), /Weather\s+You have it · No sign-in\s+Places\s+You have it · No sign-in/);
  assert.equal(await ideas.locator(".srcs").getByRole("link", { name: "Weather" }).getAttribute("href"), "#/sources/source/weather");
  assert.match(await ideas.locator(".facts").innerText(), /Reads\s+The weather now\s+Fresh\s+Every hour, without AI/, "what it reads, as the check derives it");
  await ideas.getByRole("textbox", { name: "Place" }).fill("Nowhere");
  await ideas.getByRole("button", { name: "Look up" }).click();
  await ideas.getByRole("alert").filter({ hasText: "We found no place called “Nowhere”." }).waitFor();
  await ideas.getByRole("textbox", { name: "Place" }).fill("Utrecht");
  await ideas.getByRole("textbox", { name: "Place" }).press("Enter");
  const pick = ideas.getByRole("radiogroup", { name: "Which one do you mean?" });
  await pick.waitFor();
  assert.deepEqual(await pick.getByRole("radio").allTextContents(), ["UtrechtUtrecht, Netherlands", "UtrechtKwaZulu-Natal, South Africa"]);
  assert.deepEqual(door.engine.tryouts.filter((r) => r.operation === "place.lookup").map((r) => (r.input as { name: string }).name), ["Nowhere", "Utrecht"], "one lookup per name submitted, none while typing");
  await pick.getByRole("radio", { name: /Netherlands/ }).click();
  await shot(page, "wp-place-card-en-1440");
  await add.click();
  await page.getByRole("status").filter({ hasText: "Weather is on Morning." }).waitFor();
  assert.deepEqual(await ideas.locator(".adding li").allTextContents(), ["Switch on Weather", "Test it once", "Put it on Morning", "Refresh it once"]);
  assert.equal(await ideas.locator(".adding li.done").count(), 4);
  const weather = door.tasks.tasks.get("Weather") as unknown as { what: unknown; settings: Record<string, { value: unknown }> };
  assert.deepEqual(weather.what, { steps: [{ id: "now", account: door.engine.accounts.find((a) => a.source === "weather")!.id, operation: "forecast.now", input: { lat: { $setting: "place", field: "latitude" }, lon: { $setting: "place", field: "longitude" } } }] });
  assert.deepEqual(weather.settings.place!.value, { name: "Utrecht", region: "Utrecht", country: "Netherlands", latitude: 52.0907, longitude: 5.1214 }, "the place picked is a setting, changeable in Customise");
  await page.getByRole("button", { name: "Show" }).click();
  await until(() => hash(page) === "#/");
  await ideas.waitFor({ state: "detached" });
  const tile = tileOf(page, "Utrecht");
  await tile.waitFor();
  assert.match(await tile.innerText(), /Weather[\s\S]*°C/);
  assert.match((await tile.locator(".wv").getAttribute("title"))!, /^Weather · Utrecht · /, "the label and the place");
  assert.equal(await tile.evaluate((el) => (el as HTMLElement).style.gridArea), "1 / 9 / span 4 / span 4", "at the engine's first free spot, beside the day, square");
  await until(() => page.evaluate(() => document.activeElement?.classList.contains("tile-more") === true));
  assert.deepEqual(problems, []);
});

test("a widget whose sources are not added says which come with it, adds them first, then the widget", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { ideas: { added: ["gmail", "reddit", "x"] } });
  await openFromMenu(page, "Discover");
  const ideas = sheet(page, "Discover");
  const card = ideas.locator(".card", { hasText: "Weather" });
  await card.getByText("Pick your place").waitFor();
  await ideas.getByRole("link", { name: "Weather" }).click();
  await ideas.getByText("This also adds Weather and Places to your sources.").waitFor();
  assert.match(await ideas.locator(".srcs").innerText(), /Weather\s+Added with it · No sign-in\s+Places\s+Added with it · No sign-in/);
  assert.equal(await ideas.locator(".place-field small").innerText(), "Looking up your place adds Places to your sources.");
  await ideas.getByRole("textbox", { name: "Place" }).fill("Amsterdam");
  await ideas.getByRole("button", { name: "Look up" }).click();
  await ideas.getByText("Places was added to your sources to look up your place.").waitFor();
  await ideas.getByText("This also adds Weather to your sources.").waitFor();
  await ideas.getByRole("button", { name: "Add to Morning" }).click();
  await page.getByRole("status").filter({ hasText: "Weather is on Morning." }).waitFor();
  assert.deepEqual(await ideas.locator(".adding li").allTextContents(), ["Add Weather to your sources", "Switch on Weather", "Test it once", "Put it on Morning", "Refresh it once"]);
  assert.ok(door.engine.packages.some((p) => p.id === "weather") && door.engine.packages.some((p) => p.id === "places"));
  await until(async () => /Weather\s+You have it/.test(await ideas.locator(".srcs").innerText()));
  assert.deepEqual(problems, []);
});

test("an address is approved before anything is made; Change it sends nothing", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await openFromMenu(page, "Discover");
  const ideas = sheet(page, "Discover");
  await ideas.getByRole("link", { name: "News from a feed" }).click();
  const address = ideas.getByLabel("The feed's address");
  await address.fill("http://nos.nl/rss");
  await ideas.getByRole("button", { name: "Add to Morning" }).click();
  await ideas.getByRole("alert").filter({ hasText: "That is not a full https address." }).waitFor();
  await address.fill("https://nos.nl/rss");
  await ideas.getByRole("button", { name: "Add to Morning" }).click();
  const approve = ideas.getByRole("group", { name: "Read this address?" });
  await approve.waitFor();
  assert.match(await approve.innerText(), /Your home reads https:\/\/nos\.nl\/rss every 30 minutes, and nothing else on that site\./);
  await approve.getByRole("button", { name: "Change it" }).click();
  await approve.waitFor({ state: "detached" });
  assert.equal(await page.evaluate(() => document.activeElement?.id), "idea-feed");
  assert.equal(door.engine.accounts.some((a) => a.source === "feeds"), false, "nothing is sent before the address is approved");
  await ideas.getByRole("button", { name: "Add to Morning" }).click();
  await ideas.getByRole("group", { name: "Read this address?" }).getByRole("button", { name: "Approve this address" }).click();
  await page.getByRole("status").filter({ hasText: "News from a feed is on Morning." }).waitFor();
  const feeds = door.engine.accounts.find((a) => a.source === "feeds")!;
  assert.deepEqual([feeds.name, feeds.settings], ["nos.nl", { feed: "https://nos.nl/rss" }]);
  assert.match(await ideas.locator(".fixed").innerText(), /What it always sends\s+The newest items: limit 10/, "the value it always sends, as the check lists it");
  await page.keyboard.press("Escape");
  await tileOf(page, "Night trains to Vienna").waitFor();
  assert.match((await tileOf(page, "Night trains to Vienna").locator(".wv").getAttribute("title"))!, /^News · nos\.nl · Feeds · nos\.nl · /, "its header, then the source line (W9 WF1)");
  assert.deepEqual(problems, []);
});

test("a widget that asks nothing is added from the shelf in place, and again; a text is asked first and checked", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await openFromMenu(page, "Discover");
  const ideas = sheet(page, "Discover");
  const inbox = ideas.locator(".card", { hasText: "Your inbox" });
  await inbox.getByRole("button", { name: "Add: Your inbox" }).click();
  await inbox.getByText("On Morning", { exact: true }).waitFor();
  assert.equal(await focused(page), "Add again: Your inbox", "the focus stays on the card's button");
  await page.getByRole("status").filter({ hasText: "Your inbox is on Morning." }).waitFor();
  await inbox.getByRole("button", { name: "Add again: Your inbox" }).click();
  await until(() => door.tasks.tasks.has("Inbox of anna@gmail.com 2"));
  assert.deepEqual(door.engine.tryouts.map((r) => r.operation), [], "a read that is on is not tested again");

  await ideas.locator(".card", { hasText: "A subreddit" }).getByRole("button", { name: "Add: A subreddit" }).click();
  assert.equal(hash(page), "#/ideas/subreddit");
  await ideas.getByRole("button", { name: "Add to Morning" }).click();
  await ideas.getByRole("alert").filter({ hasText: "Fill in Subreddit first." }).waitFor();
  await ideas.getByRole("textbox", { name: "Subreddit", exact: true }).fill("not a sub!");
  await ideas.getByRole("button", { name: "Add to Morning" }).click();
  await ideas.getByRole("alert").filter({ hasText: "That doesn't look right for Subreddit. Check it and try again." }).waitFor();
  await ideas.getByRole("textbox", { name: "Subreddit", exact: true }).fill("Utrecht");
  await ideas.getByRole("textbox", { name: "Subreddit", exact: true }).press("Enter");
  await page.getByRole("status").filter({ hasText: "A subreddit is on Morning." }).waitFor();
  assert.deepEqual(door.tasks.tasks.get("A subreddit")?.what, { steps: [{ id: "posts", account: "acc-reddit", operation: "feed.list", input: { subreddit: { $setting: "subreddit" }, sort: "hot", limit: 10 } }] });
  assert.equal((door.tasks.tasks.get("A subreddit") as unknown as { settings: Record<string, { value: unknown }> }).settings.subreddit!.value, "Utrecht");
  await ideas.getByRole("button", { name: "Close Discover" }).click();
  await until(async () => (await page.locator(".cv-tiles:not(.alone) .tile:not(.is-text)").count()) === 3);
  assert.match(await tileOf(page, "unread").first().locator(".yc-w-bd").innerText(), /^3\s+unread\s+in your inbox$/);
  assert.deepEqual(problems, []);
});

test("a setting without a default is picked when adding (format 6, frames 8–10): its pick on the card, its options with hints, Add waiting for one, the example following it; the region goes onto the task", { timeout: 90_000 }, async (t) => {
  for (const [lang, width, height, surface] of [["en", 1440, 900, "glass"], ["nl", 390, 844, "paper"]] as const) {
    const phone = width < 600;
    const { door, page, problems } = await setUp(t, { lang, timezoneId: "Europe/Amsterdam", viewport: { width, height }, ...(phone ? { isMobile: true, hasTouch: true } : {}), ideas: { added: ["school-holidays"] } });
    door.gallery.answer = { ...door.gallery.answer, index: galleryIndexOf([SCHOOL_HOLIDAYS, ...WIDGET_FILES]) };
    await page.evaluate((s) => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: s, tint: "wall" })), surface);
    await page.reload();
    await onCanvas(page);
    await page.evaluate(() => void (location.hash = "#/ideas"));
    const nl = lang === "nl";
    const name = nl ? "Schoolvakanties" : "School holidays";
    const card = page.locator(".ideas .card", { has: page.locator('a.open[href="#/ideas/school-holidays"]') });
    await card.locator(".need").waitFor();
    assert.equal(await card.locator(".need").innerText(), nl ? "Kies je regio" : "Pick your region", "the setting's own few words on the card");
    await card.scrollIntoViewIfNeeded();
    await shot(page, `f6-discover-card-${lang}-${surface}-${width}`);
    await card.getByRole("button", { name: `${nl ? "Toevoegen" : "Add"}: ${name}` }).click();
    await until(() => hash(page) === "#/ideas/school-holidays");
    const about = page.locator(".ideas .about");
    const region = about.getByRole("radiogroup", { name: nl ? "Regio" : "Region" });
    await region.waitFor();
    assert.deepEqual(await region.getByRole("radio").evaluateAll((els) => els.map((e) => [e.firstChild?.textContent, e.querySelector("small")?.textContent, e.getAttribute("aria-checked")])), [
      [nl ? "Noord" : "North", "Groningen, Friesland, Drenthe, Overijssel, Noord-Holland, Flevoland", "false"],
      [nl ? "Midden" : "Central", nl ? "Utrecht, Zuid-Holland, deel van Gelderland" : "Utrecht, Zuid-Holland, part of Gelderland", "false"],
      [nl ? "Zuid" : "South", nl ? "Zeeland, Noord-Brabant, Limburg, deel van Gelderland" : "Zeeland, Noord-Brabant, Limburg, part of Gelderland", "false"],
    ], "none picked yet");
    const add = about.getByRole("button", { name: nl ? "Zet op Morning" : "Add to Morning" });
    assert.equal(await add.isDisabled(), true, "Add waits for a region");
    const example = page.locator(".ideas .stage");
    assert.match(await example.innerText(), nl ? /Kerstvakantie[\s\S]*Voorjaarsvakantie/ : /Christmas holiday[\s\S]*Spring holiday/);
    await shot(page, `f8-discover-region-${lang}-${surface}-${width}`);
    await region.getByRole("radio", { name: new RegExp(`^${nl ? "Zuid" : "South"}`) }).click();
    await until(async () => (await example.innerText()).includes(nl ? "Zuid" : "South"));
    assert.equal(await add.isDisabled(), false);
    assert.match(await example.innerText(), /\b(Jul 24|24 Jul|24 jul)\b/);
    await shot(page, `f9-discover-region-picked-${lang}-${surface}-${width}`);
    await add.click();
    const made = [...door.tasks.tasks.values()].find((x) => x.name === name);
    await until(() => [...door.tasks.tasks.values()].some((x) => x.name === name));
    const task = [...door.tasks.tasks.values()].find((x) => x.name === name) as unknown as { settings: Record<string, { value: unknown; label: string }> };
    assert.equal(task.settings.region!.value, "zuid");
    assert.equal(task.settings.region!.label, nl ? "Regio" : "Region");
    void made;
    await page.evaluate(() => void (location.hash = "#/"));
    await until(async () => (await page.locator(".cv-tiles:not(.alone) .tile", { hasText: name }).count()) === 1);
    await until(async () => (nl ? /Zuid/ : /South/).test(await page.locator(".cv-tiles:not(.alone) .tile", { hasText: name }).locator(".yc-w-hd").innerText()));
    assert.deepEqual(problems, []);
  }
});

test("Show after adding goes to the canvas itself, also when Discover was opened from the conversation, the focus on the new widget's menu", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await setUp(t);
  await page.evaluate(() => void (location.hash = "#/chat"));
  await page.getByRole("dialog", { name: "Assistant" }).waitFor();
  await page.evaluate(() => void (location.hash = "#/ideas"));
  const ideas = sheet(page, "Discover");
  const inbox = ideas.locator(".card", { hasText: "Your inbox" });
  await inbox.getByRole("button", { name: "Add: Your inbox" }).click();
  await page.getByRole("status").filter({ hasText: "Your inbox is on Morning." }).getByRole("button", { name: "Show" }).click();
  await until(() => hash(page) === "#/");
  await until(() => page.evaluate(() => document.activeElement?.classList.contains("tile-more") === true));
  assert.equal(await page.getByRole("dialog", { name: "Assistant" }).count(), 0, "not back in the conversation, which would cover the widget on a phone");
  assert.deepEqual(problems, []);
});

test("stopped half-way: what was added stays and is said, the widget is not made; Try again skips it", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { ideas: { added: ["places", "gmail"] } });
  await page.evaluate(() => void (location.hash = "#/ideas/weather"));
  const ideas = sheet(page, "Discover");
  door.engine.failing.set("forecast.now", { reason: "unreachable" });
  await ideas.getByRole("textbox", { name: "Place" }).fill("Amsterdam");
  await ideas.getByRole("button", { name: "Look up" }).click();
  await ideas.getByRole("radio", { name: /Amsterdam/ }).waitFor();
  assert.equal(await ideas.getByRole("radio", { name: /Amsterdam/ }).getAttribute("aria-checked"), "true", "the only answer is picked");
  await ideas.getByRole("button", { name: "Add to Morning" }).click();
  const stop = ideas.locator(".adding .stop");
  await stop.waitFor();
  assert.match(await stop.innerText(), /Stopped\. The service could not be reached\.\s+The widget wasn't made\. What you added stays in your sources \(Weather\)\./);
  assert.equal(await ideas.locator(".adding li.failed").innerText(), "Test it once");
  assert.equal(door.tasks.tasks.size, 0);

  door.engine.failing.delete("forecast.now");
  door.tasks.failing.set("Weather", { kind: "at limit" });
  await stop.getByRole("button", { name: "Try again" }).click();
  await ideas.locator(".adding .stop", { hasText: "the first refresh didn't work. It stopped at its limit of turns or time." }).waitFor();
  assert.deepEqual(await ideas.locator(".adding li").allTextContents(), ["Test it once", "Put it on Morning", "Refresh it once"], "what is there is skipped");
  assert.match(await ideas.locator(".adding .stop").innerText(), /The widget is on Morning\. It will refresh on its own next time\./);
  assert.equal(door.tasks.tasks.size, 1, "the widget stays");
  door.tasks.failing.clear();
  await ideas.locator(".adding .stop").getByRole("button", { name: "Try again" }).click();
  await page.getByRole("status").filter({ hasText: "Weather is on Morning." }).waitFor();
  assert.deepEqual(await ideas.locator(".adding li").allTextContents(), ["Refresh it once"]);
  assert.equal(door.tasks.tasks.size, 1, "no second widget");
  assert.deepEqual(problems, []);
});

test("a source you sign in to: brought, then its account added by signing in in the window, no name asked; stopping keeps the source", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { ideas: { added: ["reddit", "x"], accounts: false } });
  await openFromMenu(page, "Discover");
  const ideas = sheet(page, "Discover");
  const card = ideas.locator(".card", { hasText: "Your inbox" });
  await card.getByText("Adds a source").waitFor();
  await ideas.locator(".card", { hasText: "Your X timeline" }).getByText("Sign in", { exact: true }).waitFor();
  await card.getByRole("button", { name: "Add: Your inbox" }).click();
  assert.equal(hash(page), "#/ideas/inbox");
  await ideas.getByText("This also adds Gmail to your sources.").waitFor();
  assert.match(await ideas.locator(".srcs").innerText(), /Gmail\s+Added with it · You sign in/);
  await ideas.getByRole("button", { name: "Add to Morning" }).click();
  const signIn = page.getByRole("dialog", { name: "Sign in to Gmail" });
  await signIn.waitFor();
  assert.ok(door.engine.packages.some((p) => p.id === "gmail"));
  await signIn.getByRole("button", { name: "Close window" }).click();
  await signIn.waitFor({ state: "detached" });
  const stop = ideas.locator(".adding .stop");
  await stop.waitFor();
  assert.match(await stop.innerText(), /Stopped\. You didn't finish signing in to Gmail\.\s+The widget wasn't made\. What you added stays in your sources \(Gmail\)\./);
  assert.equal(door.engine.accounts.some((a) => a.source === "gmail"), false, "a sign-in that ended without one adds no account");
  await stop.getByRole("button", { name: "Try again" }).click();
  await signIn.waitFor();
  await page.route("**/accounts*", async (route) => (route.request().method() === "GET" && await new Promise((r) => setTimeout(r, 3000)), route.fallback()));
  const account = door.engine.addedBySignIn("anna@gmail.com");
  await signIn.getByText("You're signed in to Gmail.").waitFor();
  await signIn.getByRole("button", { name: "Close window" }).click();
  await signIn.waitFor({ state: "detached" });
  await page.getByRole("status").filter({ hasText: "Your inbox is on Morning." }).waitFor();
  assert.deepEqual(await ideas.locator(".adding li").allTextContents(), ["Your account on Gmail", "Test it once", "Put it on Morning", "Refresh it once"]);
  assert.equal(hash(page), "#/ideas/inbox");
  const { timeZone, ...tried } = door.engine.tryouts.at(-1) as { timeZone?: unknown };
  assert.deepEqual([tried, typeof timeZone], [{ account: account.id, operation: "inbox.list", input: {} }, "string"]);
  assert.equal(door.engine.signInsAsked.length, 2, "one sign-in per Add: the closed one and the one that added the account");
  assert.deepEqual(problems, []);
});

test("the list could not be fetched: said by the supervisor's code and when; the list kept stays usable; none kept is an empty state", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.gallery.answer = { ...door.gallery.answer, fetchedAt: new Date(Date.now() - 26 * 3_600_000).toISOString(), problem: { code: "gallery unreachable" } };
  await openFromMenu(page, "Discover");
  const ideas = sheet(page, "Discover");
  const note = ideas.locator(".list-note");
  await note.waitFor();
  assert.match(await note.innerText(), /^The widgets couldn't be loaded just now\. The gallery can't be reached right now\. Try again later\. This list is from \d+ \w+ at \d\d:\d\d\.$/);
  assert.equal(await note.locator("span").count(), 0, "the client's own words, not marked as English");
  await ideas.locator(".card").first().waitFor();
  assert.equal(await ideas.locator(".card").count(), 5, "the widgets of the last good list stay usable");
  await page.keyboard.press("Escape");

  door.gallery.answer = { fetchedAt: null, problem: { code: "gallery error" }, index: null };
  await openFromMenu(page, "Discover");
  await ideas.getByText("No widgets to show right now. Your own widgets keep working.").waitFor();
  assert.equal(await ideas.locator(".spin, .card").count(), 0, "an empty state, not a spinner");
  await page.keyboard.press("Escape");
  const reply = { ...WIDGET_FILES[1], id: "reply", steps: [{ id: "inbox", source: "gmail", operation: "send-reply" }] };
  const newer = { ...WIDGET_FILES[0], id: "newer", format: FORMAT + 1 };
  door.gallery.answer = { fetchedAt: new Date().toISOString(), problem: null, index: galleryIndexOf([...WIDGET_FILES, reply, newer]) };
  door.gallery.checked();
  await openFromMenu(page, "Discover");
  await ideas.getByText("1 widget couldn't be shown.").waitFor();
  await ideas.getByText("1 widget needs a newer Your Canvas. Update the app to see it.").waitFor();
  assert.equal(await ideas.locator(".card").count(), 5);
  assert.deepEqual(problems, []);
});

const allWaiting = (door: StandInFrontDoor, clock = false) => ({
  serial: (door.gallery.answer.index as { serial?: number } | null)?.serial ?? null, checking: true,
  checks: Object.fromEntries(WIDGET_FILES.map((f) => [f.id, { file: 0, waiting: true as const, clock }])),
});

test("opened just after a restart: the home not ready to check, nothing is called not shown, and the widgets come once it checked them", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  let answer: Refusal | undefined = new Refusal(503, { code: "engine unreachable", engine: "assistant engine" });
  door.answers.before = async (command) => {
    if (command === "gallery.checks" && answer) throw answer;
  };
  await page.reload();
  await onCanvas(page);
  await page.evaluate(() => {
    const said = ((window as any).said = [] as string[]);
    new MutationObserver(() => document.querySelectorAll(".ideas :is(.quiet, .smain > [role=status])").forEach((el) => !el.textContent || said.includes(el.textContent) || said.push(el.textContent)))
      .observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await openFromMenu(page, "Discover");
  const ideas = sheet(page, "Discover");
  await ideas.getByText("Loading widgets…").waitFor();
  answer = undefined;
  door.gallery.checks = allWaiting(door);
  door.assistantEvent({ id: "e-restart", type: "an event this client does not know", at: Date.now(), data: {} }, { newer: true });
  await page.waitForTimeout(600);
  assert.equal(await ideas.locator(".card").count(), 0);
  door.gallery.checks = undefined;
  door.gallery.checked();
  await until(async () => (await ideas.locator(".card").count()) === 5);
  await page.waitForTimeout(300);
  assert.deepEqual(await page.evaluate(() => (window as any).said), ["Loading widgets…"], "never “couldn't be shown”");
  assert.deepEqual(problems, []);
});

test("a clock that is off says so, a home still checking waits, and the widgets come once checked; none is called not shown (BL 39, 48)", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.gallery.checks = allWaiting(door, true);
  door.gallery.checked();
  await page.evaluate(() => {
    const said = ((window as any).said = [] as string[]);
    new MutationObserver(() => document.querySelectorAll(".ideas :is(.quiet, .smain > [role=status])").forEach((el) => !el.textContent || said.includes(el.textContent) || said.push(el.textContent)))
      .observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await openFromMenu(page, "Discover");
  const ideas = sheet(page, "Discover");
  const clock = "The clock on this device or your home is off. Widgets show once it's right.";
  await ideas.getByText(clock).waitFor();
  door.gallery.checks = allWaiting(door);
  door.gallery.checked();
  await ideas.getByText("Loading widgets…").waitFor();
  assert.equal(await ideas.getByText(clock).count(), 0);
  door.gallery.checks = undefined;
  door.gallery.checked();
  await until(async () => (await ideas.locator(".card").count()) === 5);
  await page.waitForTimeout(300);
  assert.deepEqual((await page.evaluate(() => (window as any).said as string[])).sort(), [clock, "Loading widgets…"].sort(), "never “couldn't be shown”");
  assert.deepEqual(problems, []);
});

test("opened again: the widgets and hearts of the last open at once, and the home's checks read again in one request; checked anew at home while open, the shelf follows", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const reply = { ...WIDGET_FILES[1], id: "reply", steps: [{ id: "inbox", source: "gmail", operation: "send-reply" }] };
  door.gallery.answer = { ...door.gallery.answer, index: galleryIndexOf([...WIDGET_FILES, reply]) };
  let checks = 0;
  let last: any;
  page.on("request", (r) => void (r.url().endsWith("/assistant/gallery.checks") && checks++));
  page.on("response", (r) => void (r.url().endsWith("/assistant/gallery.checks") && r.json().then((j) => (last = j), () => {})));
  door.gallery.checked();
  await openFromMenu(page, "Discover");
  const ideas = sheet(page, "Discover");
  await ideas.locator(".card .like").first().waitFor();
  await until(() => door.gallery.asked >= 2 && checks >= 1);
  await ideas.getByText("1 widget couldn't be shown.").waitFor();
  await page.keyboard.press("Escape");
  await ideas.waitFor({ state: "detached" });
  await page.evaluate(() => {
    const seen = ((window as any).seen = [] as string[]);
    new MutationObserver(() => {
      const sheet = document.querySelector(".ideas");
      if (!sheet) return;
      const line = `${sheet.querySelectorAll(".card").length} cards ${sheet.querySelectorAll(".card .like").length > 0 ? "with" : "without"} hearts${[...sheet.querySelectorAll(".quiet")].map((q) => ` · ${(q.querySelector("summary") ?? q).textContent}`).join("")}`;
      if (seen.at(-1) !== line) seen.push(line);
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  const before = checks;
  await openFromMenu(page, "Discover");
  await ideas.locator(".card").first().waitFor();
  await page.waitForTimeout(600);
  const seen = (await page.evaluate(() => (window as any).seen as string[])).filter((l) => !l.startsWith("0 cards without hearts") || l.includes("·"));
  assert.ok(seen.length > 0 && seen.every((l) => l === "5 cards with hearts · 1 widget couldn't be shown."), `the shelf whole with its hearts from its first frame, never “Loading widgets…”: ${seen.join(" | ")}`);
  assert.equal(checks, before, "not read again as it opens: the home's checks came at unlock and on each check");
  door.gallery.checks = { ...last, checks: { ...last.checks, weather: { file: 0, refused: "This widget file cannot be used.", code: "widget invalid" } } };
  door.gallery.checked();
  await ideas.getByText("2 widgets couldn't be shown.").waitFor();
  assert.equal(await ideas.locator(".card").count(), 4);
  assert.deepEqual(problems, []);
});

test("opened again with the likes kept: sorted once more by the counts this open reads", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const ideas = sheet(page, "Discover");
  const first = async () => (await ideas.locator(".group").first().locator(".card .open").allTextContents())[0];
  await openFromMenu(page, "Discover");
  await until(async () => (await first()) === "Weather" && door.gallery.asked >= 2);
  await page.waitForTimeout(300);
  await page.keyboard.press("Escape");
  await ideas.waitFor({ state: "detached" });
  door.likes.counts = { inbox: 40, weather: 12, subreddit: 2 };
  await openFromMenu(page, "Discover");
  await until(async () => (await first()) === "Your inbox");
  assert.deepEqual(problems, []);
});

test("opened again: the cards come with the examples in view drawn already, in the same frame", { timeout: 60_000 }, async (t) => {
  const { page, problems } = await setUp(t);
  await openFromMenu(page, "Discover");
  const ideas = sheet(page, "Discover");
  await ideas.locator(".card .mini .yc-w").first().waitFor();
  await page.waitForTimeout(400);
  await page.keyboard.press("Escape");
  await ideas.waitFor({ state: "detached" });
  await page.evaluate(() => {
    const seen = new MutationObserver(() => {
      const main = document.querySelector(".ideas .smain");
      const cards = [...document.querySelectorAll(".ideas .card")];
      if (!main || cards.length === 0) return;
      seen.disconnect();
      const view = main.getBoundingClientRect();
      const inView = cards.filter((c) => { const r = c.getBoundingClientRect(); return r.bottom > view.top && r.top < view.bottom; });
      (window as any).firstFrame = { inView: inView.length, drawn: inView.filter((c) => c.querySelector(".mini .yc-w")).length };
    });
    seen.observe(document.body, { childList: true, subtree: true });
  });
  await openFromMenu(page, "Discover");
  await ideas.locator(".card").first().waitFor();
  const first = await page.waitForFunction(() => (window as any).firstFrame).then((h) => h.jsonValue()) as { inView: number; drawn: number };
  t.diagnostic(`first frame with cards: ${first.drawn} of ${first.inView} in view drawn`);
  assert.ok(first.inView > 0 && first.drawn === first.inView, `every example in view drawn in the first frame: ${first.drawn} of ${first.inView}`);
  assert.deepEqual(problems, []);
});

test("the first open after a start, its checks slow to come at unlock: once they came, Discover opens on its cards, no shapes, and reads them no more", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.answers.before = async (command) => {
    if (command === "gallery.checks") await new Promise((r) => setTimeout(r, 1500));
  };
  let asked = 0;
  let answered = 0;
  page.on("request", (r) => void (r.url().endsWith("/assistant/gallery.checks") && asked++));
  page.on("response", (r) => void (r.url().endsWith("/assistant/gallery.checks") && answered++));
  await page.reload();
  await onCanvas(page);
  await until(() => answered >= 1);
  const atUnlock = asked;
  await page.evaluate(() => {
    (window as any).shapes = 0;
    new MutationObserver(() => document.querySelector(".ideas .card-shape") && (window as any).shapes++).observe(document.body, { childList: true, subtree: true });
  });
  await openFromMenu(page, "Discover");
  const ideas = sheet(page, "Discover");
  await ideas.locator(".card").first().waitFor();
  await page.waitForTimeout(600);
  const shapes = await page.evaluate(() => (window as any).shapes);
  t.diagnostic(`shapes seen on the first open: ${shapes}; checks read at unlock ${atUnlock}, on open ${asked - atUnlock}`);
  assert.equal(shapes, 0, "no loading shapes");
  assert.equal(asked, atUnlock, "Discover asks nothing of its own");
  assert.equal(await ideas.locator(".card").count(), 5);
  assert.deepEqual(problems, []);
});

test("switching kinds keeps the shelf: the same node, nothing rises again, an example drawn before the switch still drawn in the next frame", { timeout: 60_000 }, async (t) => {
  const { page, problems } = await setUp(t);
  await openFromMenu(page, "Discover");
  const ideas = sheet(page, "Discover");
  await until(async () => (await ideas.locator(".card").count()) === 5 && (await ideas.locator(".card .mini .yc-w").count()) === 5);
  await page.waitForTimeout(900);
  const kind = (await ideas.locator(".group").nth(1).locator(".sec h2").textContent())!;
  const after = await ideas.locator(".srail nav").getByRole("button", { name: new RegExp(`^${kind}`) }).evaluate(async (button) => {
    const view = document.querySelector(".ideas .view")!;
    const section = [...view.querySelectorAll(".group")][1]!;
    const mini = section.querySelector(".card .mini")!;
    (button as HTMLElement).click();
    await new Promise((r) => requestAnimationFrame(r));
    const shelf = document.querySelector(".ideas .view");
    const children = [...shelf!.children] as HTMLElement[];
    return {
      sameShelf: shelf === view, sameSection: section.isConnected, groups: shelf!.querySelectorAll(".group").length,
      hidden: children.filter((c) => getComputedStyle(c).opacity !== "1" || c.getAnimations().length > 0).length,
      drawn: mini.isConnected && !!mini.querySelector(".yc-w"),
    };
  });
  t.diagnostic(`after switching kinds: ${JSON.stringify(after)}`);
  assert.deepEqual(after, { sameShelf: true, sameSection: true, groups: 1, hidden: 0, drawn: true });
  const rail = ideas.locator(".srail nav");
  for (const to of [(await ideas.locator(".srail nav button").nth(1).textContent())!.replace(/\d+$/, ""), "Everything"]) {
    const shown = await rail.getByRole("button", { name: new RegExp(`^${to}`) }).evaluate(async (button) => {
      (button as HTMLElement).click();
      await new Promise((r) => requestAnimationFrame(r));
      const children = [...document.querySelector(".ideas .view")!.children] as HTMLElement[];
      return children.filter((c) => getComputedStyle(c).opacity !== "1" || c.getAnimations().length > 0).length;
    });
    assert.equal(shown, 0, `to ${to}: what the switch mounts stands at once`);
  }
  assert.equal(await ideas.locator(".group").count(), await ideas.locator(".srail nav button").count() - 1, "back on Everything with every kind");
  await page.keyboard.press("Escape");
  await ideas.waitFor({ state: "detached" });
  await openFromMenu(page, "Discover");
  await ideas.locator(".card").first().waitFor();
  const early = await rail.getByRole("button", { name: new RegExp(`^${kind}`) }).evaluate(async (button) => {
    (button as HTMLElement).click();
    await new Promise((r) => requestAnimationFrame(r));
    const children = [...document.querySelector(".ideas .view")!.children] as HTMLElement[];
    return children.filter((c) => c.getAnimations().length > 0).length;
  });
  assert.equal(early, 0, "a switch while the shelf still comes in: nothing rises again");
  assert.deepEqual(problems, []);
});

test("the first open waits for its checks: the shapes of cards as tall as the cards, a calm line after 3 s in the filters' place, then the cards", { timeout: 60_000 }, async (t) => {
  for (const [width, height] of [[1440, 900], [850, 900]] as const) {
  const { door, page, problems } = await setUp(t, { viewport: { width, height } });
  let release!: () => void;
  const checked = new Promise<void>((resolve) => (release = resolve));
  door.answers.before = async (command) => {
    if (command === "gallery.checks") await checked;
  };
  await page.reload();
  await onCanvas(page);
  await page.evaluate(() => void (location.hash = "#/ideas"));
  const ideas = sheet(page, "Discover");
  await ideas.locator(".card-shape").first().waitFor();
  await page.waitForTimeout(900);
  assert.equal(await ideas.locator(".card-shape").count(), 6, "two kinds of three");
  assert.equal(await ideas.locator(".shape-bar").count(), 1, "the filters' shapes");
  assert.equal(await ideas.locator(".shape-k").count(), 3, "the kinds' shapes in the rail");
  assert.equal(await ideas.getByRole("status").filter({ hasText: "Loading widgets…" }).count(), 1, "said to a screen reader");
  assert.equal(await ideas.locator(".card").count(), 0);
  const barTop = await ideas.locator(".shape-bar").evaluate((el) => el.getBoundingClientRect().top);
  const shapeHeight = await ideas.locator(".card-shape").first().evaluate((el) => el.getBoundingClientRect().height);
  const shapeTop = await ideas.locator(".card-shape").first().evaluate((el) => el.getBoundingClientRect().top);
  await ideas.getByRole("status").filter({ hasText: "Taking longer than usual. Your own widgets keep working." }).waitFor({ timeout: 4000 });
  await page.waitForTimeout(700);
  assert.equal(await ideas.locator(".shape-bar:visible").count(), 0, "covered by the line");
  assert.ok(Math.abs(await ideas.locator(".slow-note").evaluate((el) => el.getBoundingClientRect().top) - barTop) <= 1, "where the filters stood");
  assert.equal(await ideas.locator(".card-shape").count(), 6);
  assert.ok(Math.abs(await ideas.locator(".card-shape").first().evaluate((el) => el.getBoundingClientRect().top) - shapeTop) <= 1, `${width}: the shapes did not move`);
  release();
  await ideas.locator(".card").first().waitFor();
  await page.waitForTimeout(900);
  assert.equal(await ideas.locator(".card-shape, .slow-note, .shape-k").count(), 0, "gone once the cards come");
  const heights = await ideas.locator(".card").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
  assert.ok(heights.some((h) => Math.abs(h - shapeHeight) <= 20), `a shape as tall as a card: ${shapeHeight} against ${heights.join(", ")}`);
  assert.ok(Math.abs(await ideas.locator(".fbar").evaluate((el) => el.getBoundingClientRect().top) - barTop) <= 1, "the filters where their shapes stood");
  assert.deepEqual(problems, []);
  }
});

test("a card's tag never runs under Add: a text question says one short line, whatever its label; any tag gives way with an ellipsis, at 1440 and 390, in English and Dutch", { timeout: 90_000 }, async (t) => {
  const long = structuredClone(WIDGET_FILES.find((f) => f.id === "subreddit")!) as any;
  long.settings.subreddit.label = "The name of the subreddit you want to follow on this canvas";
  long.i18n.nl.settings = { subreddit: { label: "De naam van de subreddit die je op dit canvas wilt volgen" } };
  for (const [lang, width, height, surface] of [["en", 1440, 900, "glass"], ["en", 390, 844, "paper"], ["nl", 1440, 900, "paper"], ["nl", 390, 844, "glass"]] as const) {
    const { door, page, problems } = await setUp(t, { lang, viewport: { width, height }, ...(width < 600 ? { isMobile: true, hasTouch: true } : {}), ideas: { added: ["gmail", "reddit", "x"] } });
    door.gallery.answer = { ...door.gallery.answer, index: galleryIndexOf(WIDGET_FILES.map((f) => (f.id === "subreddit" ? long : f))) };
    await page.evaluate((s) => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: s, tint: "wall" })), surface);
    await page.reload();
    await onCanvas(page);
    await page.evaluate(() => void (location.hash = "#/ideas"));
    const ideas = page.locator(".ideas");
    const card = ideas.locator(".card", { has: page.locator('a.open[href="#/ideas/subreddit"]') });
    const tag = card.locator(".need");
    await tag.waitFor();
    assert.equal(await tag.innerText(), lang === "nl" ? "Eerst één vraag" : "One question first", `${lang} ${width}`);
    const overlaps = await ideas.locator(".card").evaluateAll((cards) => cards.flatMap((c) => {
      const need = c.querySelector(".need"), add = c.querySelector(".add");
      if (!need || !add) return [];
      const n = need.getBoundingClientRect(), a = add.getBoundingClientRect();
      return n.right > a.left - 4 ? [`${c.querySelector(".open")?.textContent}: ${Math.round(n.right - a.left)}px under Add`] : [];
    }));
    assert.deepEqual(overlaps, [], `${lang} ${width}`);
    assert.equal(await tag.evaluate((e) => getComputedStyle(e).textOverflow), "ellipsis");
    await card.scrollIntoViewIfNeeded();
    await shot(page, `c2-tag-${lang}-${width}-${surface}`);
    await card.locator(".lft").evaluate((e) => ((e as HTMLElement).style.maxWidth = "60px"));
    assert.ok(await tag.evaluate((e) => e.scrollWidth > e.clientWidth), "cut, with an ellipsis");
    assert.deepEqual(problems, []);
  }
});

test("the home checks a newer list for a while: \"Updating…\" after a second beside the first kind, where nothing moves, the shelf of the list before meanwhile; never on a quick home", { timeout: 60_000 }, async (t) => {
  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    const { door, page, problems } = await setUp(t, { viewport: { width, height } });
    const ideas = sheet(page, "Discover");
    let last: any;
    page.on("response", (r) => void (r.url().endsWith("/assistant/gallery.checks") && r.json().then((j) => (last = j), () => {})));
    door.gallery.checked();
    await until(() => last !== undefined);
    await page.evaluate(() => {
      (window as any).updated = 0;
      new MutationObserver(() => document.querySelector(".ideas .updating") && (window as any).updated++).observe(document.body, { childList: true, subtree: true });
    });
    await page.evaluate(() => void (location.hash = "#/ideas"));
    await ideas.locator(".card").first().waitFor();
    await until(() => door.gallery.asked >= 2);
    await page.waitForTimeout(1300);
    assert.equal(await page.evaluate(() => (window as any).updated), 0, `${width}: nothing said on a quick home`);
    door.gallery.checks = { ...last, serial: 1, checking: true };
    door.gallery.answer = { ...door.gallery.answer, index: { ...(door.gallery.answer.index as object), serial: 2 } };
    door.gallery.checked();
    await page.waitForTimeout(700);
    const top = await ideas.locator(".card").first().evaluate((el) => el.getBoundingClientRect().top);
    assert.equal(await ideas.locator(".updating:visible").count(), 0, "not in the first second");
    const said = ideas.locator(".group").first().locator(".sec .updating");
    await said.waitFor({ timeout: 2500 });
    assert.equal(await said.innerText(), "Updating…");
    assert.equal(await ideas.locator(".updating:visible").count(), 1, "in one place");
    assert.equal(await ideas.locator(".card").count(), 5, "the shelf of the list before");
    assert.ok(Math.abs(await ideas.locator(".card").first().evaluate((el) => el.getBoundingClientRect().top) - top) <= 1, "nothing moved");
    assert.equal(await ideas.getByRole("status").filter({ hasText: "Updating…" }).count(), 1);
    door.gallery.checks = undefined;
    door.gallery.checked();
    await ideas.locator(".updating").first().waitFor({ state: "detached" });
    assert.deepEqual(problems, []);
  }
});

test("a widget that comes with a newer list while Discover is open: at once once checked at home, marked New at the end of its kind, until Discover closes", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const ideas = sheet(page, "Discover");
  door.gallery.answer = { ...door.gallery.answer, index: galleryIndexOf(WIDGET_FILES.filter((f) => f.id !== "weather")) };
  await page.reload();
  await onCanvas(page);
  await openFromMenu(page, "Discover");
  const day = ideas.locator(".group").first();
  await until(async () => (await day.locator(".card .open").allTextContents()).length === 1);
  door.gallery.answer = { ...door.gallery.answer, index: galleryIndexOf(WIDGET_FILES, 2) };
  door.gallery.checked();
  await until(async () => (await day.locator(".card .open").allTextContents()).length === 2);
  assert.deepEqual(await day.locator(".card .open").allTextContents(), ["Your inbox", "Weather"], "after the others of its kind, though liked most");
  assert.deepEqual(await ideas.locator(".card .is-new").allTextContents(), ["New"]);
  assert.equal(await day.locator(".card").last().locator(".is-new").count(), 1);
  await page.keyboard.press("Escape");
  await ideas.waitFor({ state: "detached" });
  await openFromMenu(page, "Discover");
  await ideas.locator(".card").first().waitFor();
  await page.waitForTimeout(400);
  assert.equal(await ideas.locator(".card .is-new").count(), 0);
  assert.deepEqual(await day.locator(".card .open").allTextContents(), ["Weather", "Your inbox"]);
  assert.deepEqual(problems, []);
});

test("opened at a widget's page: back on the shelf nothing is new, though a newer list came meanwhile", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const ideas = sheet(page, "Discover");
  door.gallery.answer = { ...door.gallery.answer, index: galleryIndexOf(WIDGET_FILES.filter((f) => f.id !== "weather")) };
  await page.reload();
  await onCanvas(page);
  await page.evaluate(() => void (location.hash = "#/ideas/inbox"));
  await ideas.getByRole("heading", { name: "Your inbox" }).waitFor();
  await until(() => door.gallery.asked >= 2);
  door.gallery.answer = { ...door.gallery.answer, index: galleryIndexOf(WIDGET_FILES, 2) };
  door.gallery.checked();
  await page.waitForTimeout(600);
  await page.evaluate(() => void (location.hash = "#/ideas"));
  await ideas.locator(".card .open", { hasText: "Weather" }).waitFor();
  assert.equal(await ideas.locator(".card .is-new").count(), 0, "the first shelf shown has nothing new");
  assert.deepEqual(problems, []);
});

test("Where does this come from: an open source's and an account's, read from the engines; Refresh now runs the task", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, canvas } = await setUp(t);
  door.engine.accounts.push({ id: "acc-weather", source: "weather", name: "Weather", settings: {}, addedAt: new Date().toISOString() });
  placed(door, canvas, { name: "Weather in Utrecht", account: "acc-weather", step: "now", operation: "forecast.now", input: { lat: 52.09, lon: 5.12 }, rrule: "FREQ=HOURLY",
    tile: { view: { type: "col", children: [{ type: "text", role: "figure", value: { $from: "now", path: "temperature", as: "number" } }, { type: "text", role: "meta", parts: ["°C"] }, { type: "text", role: "meta", parts: ["Utrecht"] }] } } });
  placed(door, canvas, { name: "Inbox of anna@gmail.com", account: "acc-gmail", step: "inbox", operation: "inbox.list", input: {}, rrule: "FREQ=MINUTELY;INTERVAL=15",
    tile: { view: itemsView({ step: "inbox", text: "from", limit: 4 }) } });
  await page.reload();
  await tileOf(page, "°C").waitFor();
  const menu = await rightClick(page, tileOf(page, "°C"));
  assert.deepEqual((await page.getByRole("menu", { name: "More for Weather" }).getByRole("menuitem").allInnerTexts()).slice(0, 4), ["Ask your assistant", "Refresh now", "Open its task", "Where does this come from?"]);
  await menu.getByRole("menuitem", { name: "Where does this come from?" }).click();
  const where = sheet(page, "Where “Weather in Utrecht” comes from");
  await where.waitFor();
  assert.match(hash(page), /^#\/where\/\d+$/);
  await where.getByText(/Every hour, without AI\. Next refresh (?:[A-Z][a-z]{2}(?: \d\d:\d\d)?|\d\d:\d\d)\./).waitFor();
  const text = await where.innerText();
  assert.match(text, /Refreshed (just now|at \d\d:\d\d)\. Everything worked\./);
  assert.match(text, /The weather now\s+No sign-in needed\./);
  assert.match(text, /What goes where\s+Weather\s+Your coordinates, cut to four decimals, go to MET Norway's weather service/);
  assert.match(text, /Credit\s+Data from MET Norway/);
  assert.equal(await where.getByRole("link", { name: "Licence" }).getAttribute("href"), "https://api.met.no/doc/License");
  assert.match(text, /What this widget may do\s+Read Weather\s+Nothing else on the internet\s+Never send, post or buy/);
  assert.equal(await where.locator(".cols .box").nth(1).locator(".row").count(), 1, "its one run so far");
  assert.match(await where.locator(".cols .box").nth(1).innerText(), /you asked\s+Worked/);
  await where.getByRole("button", { name: "Details for the curious" }).click();
  assert.match(await where.locator("#where-tech").innerText(), /when\s+FREQ=HOURLY \(Europe\/Amsterdam\)[\s\S]*uses AI\s+never/);
  await where.getByRole("button", { name: "Refresh now" }).click();
  await until(() => door.tasks.ran.filter((n) => n === "Weather in Utrecht").length === 2);
  await until(async () => (await where.locator(".cols .box").nth(1).locator(".row").count()) === 2);
  await page.keyboard.press("Escape");
  await where.waitFor({ state: "detached" });
  assert.equal(hash(page), "#/");
  assert.equal(await tileOf(page, "°C").evaluate((el) => el === document.activeElement), true, "the focus back on the widget");
  assert.equal(await tileOf(page, "°C").locator(".tile-more").evaluate((el) => getComputedStyle(el).opacity), "0");

  await (await rightClick(page, tileNamed(page, "Gmail · anna@gmail.com"))).getByRole("menuitem", { name: "Where does this come from?" }).click();
  const mail = sheet(page, "Where “Inbox of anna@gmail.com” comes from");
  await mail.waitFor();
  const words = await mail.innerText();
  assert.match(words, /Every 15 minutes, without AI\./);
  assert.match(words, /List inbox\s+Signed in as anna@gmail\.com, in your home's browser\./);
  assert.match(words, /Gmail is read with your own account\. What it asks for goes only to Gmail\./);
  assert.doesNotMatch(words, /Credit/);
  await mail.getByRole("button", { name: "Back to your canvas" }).first().click();
  await mail.waitFor({ state: "detached" });
  assert.deepEqual(problems, []);
});

test("Dutch: the menu, Ideas, a card's steps and Where does this come from", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { lang: "nl" });
  assert.match(await page.locator(".tile.is-text").innerText(), /Vraag je assistent om een widget, of voeg er een toe via Ontdekken\./);
  await openFromMenu(page, "Ontdekken");
  const ideas = sheet(page, "Ontdekken");
  await ideas.getByRole("button", { name: "Voor je dag" }).click();
  assert.deepEqual(await ideas.locator(".card .open").allTextContents(), ["Het weer", "Je inbox"]);
  await ideas.getByPlaceholder("Zoek widgets").fill("subreddit");
  await ideas.getByRole("button", { name: "Alles" }).click();
  assert.deepEqual(await ideas.locator(".card .open").allTextContents(), ["Een subreddit"]);
  await ideas.getByPlaceholder("Zoek widgets").fill("");
  await ideas.getByRole("link", { name: "Het weer" }).click();
  await ideas.getByRole("textbox", { name: "Plaats" }).fill("Utrecht");
  await ideas.getByRole("button", { name: "Opzoeken" }).click();
  await ideas.getByRole("radio", { name: /Netherlands/ }).click();
  assert.deepEqual(door.engine.tryouts.at(-1)!.input, { name: "Utrecht" }, "Dutch is no language the lookup offers: the places' own names");
  assert.deepEqual(await ideas.locator(".sends p").evaluateAll((ps) => ps.map((p) => [p.getAttribute("lang"), p.textContent!.slice(0, 30)])),
    [[null, "Je coördinaten, afgekapt op vi"], [null, "De naam die je invult gaat naa"]]);
  let read!: () => void;
  const placedRead = new Promise<void>((resolve) => (read = resolve));
  door.answers.before = async (command) => {
    if (command === "canvas.get") setTimeout(read, 100);
    else if (command === "task.run") await placedRead;
  };
  await ideas.getByRole("button", { name: "Zet op Morning" }).click();
  await page.getByRole("status").filter({ hasText: "Het weer staat op Morning." }).waitFor();
  door.answers.before = undefined;
  assert.deepEqual(await ideas.locator(".adding li").allTextContents(),
    ["Weer aanzetten", "Hem één keer testen", "Hem op Morning zetten", "Hem één keer verversen"]);
  await ideas.getByRole("button", { name: "Ontdekken sluiten" }).click();
  await page.getByRole("button", { name: "Meer voor Weer", exact: true }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menu", { name: "Meer voor Weer" }).getByRole("menuitem", { name: "Waar komt dit vandaan?" }).click();
  const where = sheet(page, "Waar “Weer” vandaan komt");
  await where.waitFor();
  const sent = where.locator("small", { hasText: /^Je coördinaten, afgekapt op vier decimalen/ });
  assert.equal(await sent.getAttribute("lang"), "nl", "what goes where, in Dutch as the engine gave it");
  assert.equal(await where.locator("small", { hasText: "Data from MET Norway" }).getAttribute("lang"), "en", "the credit as the service wrote it");
  assert.match(await where.innerText(), /Elk uur, zonder AI\./);
  assert.match(await where.innerText(), /Wat deze widget mag\s+Weer lezen\s+Verder niets op internet/);
  await where.getByText(/(Net ververst|Ververst om \d\d:\d\d)\. Alles werkte\./).waitFor();
  await where.getByRole("button", { name: "Nu verversen" }).click();
  await until(() => door.tasks.ran.filter((n) => n === "Weer").length === 2);
  await until(async () => (await where.first().locator(".cols .box").nth(1).locator(".row").count()) === 2);
  assert.equal(await where.count(), 1, "one sheet, also beside the add's note");
  assert.deepEqual(problems, []);
});

test("by keyboard: Ideas from the menu, a card's page, the places' choice by arrows, Escape back where it was opened", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await setUp(t);
  await page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: "Discover" }).focus();
  await page.keyboard.press("Enter");
  const ideas = sheet(page, "Discover");
  await ideas.waitFor();
  await until(async () => (await page.evaluate(() => document.activeElement?.getAttribute("aria-labelledby"))) === "ideas-title");
  await page.keyboard.press("Escape");
  await ideas.waitFor({ state: "detached" });
  assert.equal(await focused(page), "Discover");
  await page.keyboard.press("Enter");
  await ideas.getByRole("link", { name: "Weather" }).focus();
  await page.keyboard.press("Enter");
  await ideas.getByRole("textbox", { name: "Place" }).focus();
  await page.keyboard.type("Springfield");
  await page.keyboard.press("Enter");
  const first = ideas.getByRole("radio").first();
  await first.waitFor();
  assert.equal(await ideas.getByRole("radio").count(), 3);
  await first.focus();
  await page.keyboard.press("ArrowDown");
  assert.equal(await ideas.getByRole("radio", { name: /Massachusetts/ }).getAttribute("aria-checked"), "true");
  assert.match(String(await focused(page)), /Massachusetts/);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  assert.equal(await ideas.getByRole("radio", { name: /Illinois/ }).getAttribute("aria-checked"), "true", "round again");
  await page.keyboard.press("Escape");
  await ideas.waitFor({ state: "detached" });
  assert.equal(await focused(page), "Discover");
  assert.deepEqual(problems, []);
});

test("Discover's examples are drawn by the renderer as on the canvas: at a small widget's size, not scaled, nothing cut or past its card; AA in Dark and in Paper", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  for (const surface of ["dark", "paper"]) {
    await page.evaluate((s) => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: s, tint: "wall" })), surface);
    await page.goto(`${door.address}/#/`);
    await page.reload();
    await onCanvas(page);
    await openFromMenu(page, "Discover");
    const ideas = sheet(page, "Discover");
    await ideas.locator(".card .mini .tile .yc-w").first().waitFor();
    await page.waitForTimeout(400);
    assert.ok(await ideas.locator(".card .mini[inert] .tile .yc-w").count() > 0, "drawn though inert, while the canvas behind the sheet waits");
    const drawn = await ideas.locator(".card .mini").evaluateAll((minis) => minis.map((m) => {
      const tile = m.querySelector(".tile")!, box = tile.getBoundingClientRect();
      const out = [...tile.querySelectorAll<HTMLElement>(".yc-t, .yc-lb")].filter((t) => t.offsetParent !== null && t.scrollWidth > t.clientWidth + 1 && getComputedStyle(t).textOverflow !== "ellipsis" && !t.classList.contains("yc-r-figure")).map((t) => t.textContent);
      const past = [...tile.querySelectorAll<HTMLElement>(".yc-w *")].filter((e) => e.offsetParent !== null && e.getBoundingClientRect().bottom > box.bottom + 1).length;
      return { w: Math.round(box.width), h: Math.round(box.height), scaled: getComputedStyle(m.querySelector(".cv-tiles")!).transform !== "none", out, past };
    }));
    assert.ok(drawn.length >= 5, JSON.stringify(drawn));
    for (const d of drawn) assert.deepEqual([d.w, d.h, d.scaled, d.out, d.past], [240, 198, false, [], 0], JSON.stringify(d));
    await shot(page, `w1-discover-${surface}`);
    const m = await measure(page, ".ideas .card .mini .tile", ".yc-mark");
    assert.deepEqual(m.failures, [], `${surface}: ${m.text.ratio.toFixed(2)} ${m.text.what}`);
    if (surface === "dark") {
      await ideas.locator(".card").filter({ hasText: "Your inbox" }).locator("a.open").click();
      await until(async () => parseFloat(await ideas.locator(".one .yc-r-figure").evaluate((b) => getComputedStyle(b).fontSize).catch(() => "0")) >= 40);
      await shot(page, "w1-discover-page");
      await page.keyboard.press("Escape");
    }
  }
  assert.deepEqual(problems, []);
});

test("Discover draws an example at its sample's time, in the person's own zone: in Tokyo, Tokyo's hours", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { timezoneId: "Asia/Tokyo" });
  const weather = structuredClone(WIDGET_FILES[0]!) as any;
  const hours = { ...weather, format: 6, id: "hours", name: "Hours", asks: undefined, i18n: undefined, steps: [{ id: "now", source: "weather", operation: "forecast.now", input: { lat: 52, lon: 5 } }],
    tile: { label: "Hours", view: { type: "repeat", items: { $from: "now", path: "hours" }, item: { type: "text", role: "body", value: { $item: "at", as: "time" } } } },
    sample: { now: { hours: ["2026-12-05T09:00:00Z", "2026-12-05T10:00:00Z", "2026-12-05T11:00:00Z"].map((at) => ({ at })) } } };
  door.gallery.answer = { fetchedAt: new Date().toISOString(), problem: null, index: galleryIndexOf([...WIDGET_FILES, hours]) };
  door.gallery.checked();
  await openFromMenu(page, "Discover");
  const card = sheet(page, "Discover").locator(".card", { hasText: "Hours" });
  await card.locator(".mini .yc-w .yc-t").first().waitFor();
  assert.deepEqual(await card.locator(".mini .yc-w-bd .yc-t").allTextContents(), ["18:00", "19:00", "20:00"]);
  assert.deepEqual(problems, []);
});

test("a widget that reads one of the gallery's MCP servers names it by its name on its page, not by its id", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const weather = structuredClone(WIDGET_FILES[0]!) as any;
  const cards = { ...weather, format: 6, id: "cards", name: "Your cards", asks: undefined, settings: undefined, i18n: undefined, steps: [{ id: "now", source: "trello", operation: "cards.list", input: {} }],
    tile: { label: "Cards", view: { type: "text", role: "body", value: { $from: "now", path: "title" } } }, sample: { now: { title: "Plan the launch" } } };
  door.gallery.answer = { fetchedAt: new Date().toISOString(), problem: null, index: galleryIndexOf([...WIDGET_FILES, cards]) };
  const checks = galleryChecksOf(door.gallery.answer.index, [], [{ source: "trello", id: "cards.list", effect: "read" }] as never);
  (checks.checks.cards as { derived: WidgetDerived }).derived.sources = [{ id: "trello", added: false, signIn: true, checked: "when added" }];
  door.gallery.checks = checks;
  door.gallery.checked();
  await page.evaluate(() => void (location.hash = "#/ideas/cards"));
  const ideas = sheet(page, "Discover");
  await ideas.getByRole("heading", { name: "Your cards" }).waitFor();
  const sources = ideas.locator(".srcs li a");
  await sources.first().waitFor();
  assert.deepEqual(await sources.allTextContents(), ["Trello"]);
  assert.deepEqual(problems, []);
});

test("canvas widgets and conversation.send use the home's time zone (live.zone) instead of the device's", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { timezoneId: "America/New_York" });
  Object.assign(door.signIns.find((s) => s.harness === "claude code")!, { state: "present", kind: "subscription" });
  door.assistants.setDefault("claude code");
  await door.assistant.command("zone.set", { zone: "Asia/Tokyo" });
  const c = door.canvases.canvases()[0]!;
  door.tasks.add({ name: "hours", kind: "fixed run", what: { steps: [{ id: "now", account: "acc-1", operation: "inbox", input: {} }] }, accounts: ["acc-1"], when: "by hand", on: true } as any);
  const tokyoToday = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" }).format(new Date());
  const tileId = door.canvases.addTile({
    task: "hours", label: "Hours",
    view: { type: "repeat", items: { $from: "now", path: "hours" }, item: { type: "text", role: "body", value: { $item: "at", as: "time" } } },
  }, { run: 1, at: Date.now(), json: { steps: { now: { hours: [{ at: `${tokyoToday}T09:00:00Z` }] } } } });
  door.canvases.place(c.id, tileId);
  await page.reload();
  const hoursTile = page.locator(`.tile[data-tile="${tileId}"] .yc-w-bd .yc-t`);
  await hoursTile.first().waitFor();
  assert.match((await hoursTile.allTextContents()).join(" "), /\b18:00\b/, "Tokyo time (UTC+9), not New York (UTC-5)");
  await page.evaluate(() => void (location.hash = "#/chat"));
  const box = page.getByRole("textbox").first();
  await box.waitFor();
  await box.fill("What time is it?");
  await box.press("Enter");
  await until(() => door.assistantCalls.some((x) => x.name === "conversation.send"));
  const sent = door.assistantCalls.find((x) => x.name === "conversation.send")!;
  assert.equal(sent.input.timeZone, "Asia/Tokyo");
  assert.deepEqual(problems, []);
});

test("Discover's examples are fitted once, at their card's final size, not while the sheet opens: the week's temperatures whole", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const weather = structuredClone(WIDGET_FILES[0]!) as any;
  const row = { type: "row", gap: "sm", align: "base", children: [
    { type: "text", role: "body", value: { $item: "day", as: "time" }, lines: 1, grow: true },
    { type: "text", role: "body", parts: [{ $item: "low", as: "number", unit: "celsius" }, " – ", { $item: "high", as: "number", unit: "celsius" }], lines: 1, key: "value" },
    { type: "badge", value: "dry", tone: "good", when: { on: { $item: "rain" }, is: { below: 0.5 } }, priority: "low", slot: "Rain" },
    { type: "text", role: "meta", value: { $item: "rain", as: "number", unit: "millimeter" }, when: { on: { $item: "rain" }, is: { not: { below: 0.5 } } }, priority: "low", slot: "Rain" }] };
  const week = { ...weather, format: 6, id: "week", name: "The week's weather", asks: undefined, i18n: undefined, steps: [{ id: "now", source: "weather", operation: "forecast.now", input: { lat: 52, lon: 5 } }],
    tile: { label: "Week", view: { type: "repeat", items: { $from: "now", path: "days" }, limit: 7, fill: true, divide: true, item: row } },
    sample: { now: { days: [["2026-12-05", 3, 8, 4.2], ["2026-12-06", 4, 9, 0], ["2026-12-07", 5, 7, 2.1], ["2026-12-08", 2, 6, 0]].map(([day, low, high, rain]) => ({ day, low, high, rain })) } } };
  door.gallery.answer = { fetchedAt: new Date().toISOString(), problem: null, index: galleryIndexOf([...WIDGET_FILES, week]) };
  door.gallery.checked();
  await page.addStyleTag({ content: ".yc-shell .big-sheet { transition-duration: 1.5s !important; }" });
  await page.evaluate(() => {
    const fits: string[] = ((window as any).__fits = []);
    new MutationObserver((ms) => ms.forEach((m) => {
      const view = m.target as HTMLElement;
      const host = view.closest(".big-sheet .mini .yc-w")?.parentElement;
      if (!host) return;
      const box = host.getBoundingClientRect();
      const card = view.closest(".card")?.querySelector("a.open")?.getAttribute("href") ?? String([...document.querySelectorAll(".big-sheet .card")].indexOf(view.closest(".card")!));
      fits.push(`card ${card}: ${Math.abs(box.width - host.offsetWidth) < 0.5 ? "at its size" : `at ${box.width.toFixed(1)} of ${host.offsetWidth}`}`);
    })).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["data-fitted"] });
  });
  await openFromMenu(page, "Discover");
  const card = sheet(page, "Discover").locator(".card", { hasText: "The week's weather" });
  await card.locator(".mini .yc-w .yc-it").first().waitFor();
  await page.waitForTimeout(2000);
  const fits: string[] = await page.evaluate(() => (window as any).__fits);
  const shown = await sheet(page, "Discover").locator(".mini .yc-w").count();
  assert.ok(shown > 1);
  assert.equal(fits.length, shown, `each example fitted once: ${fits.join("; ")}`);
  assert.equal(new Set(fits.map((f) => f.split(":")[0])).size, shown, `each example fitted once: ${fits.join("; ")}`);
  assert.ok(fits.every((f) => f.endsWith("at its size")), fits.join("; "));
  const temps = card.locator(".mini .yc-w-bd .yc-it .yc-row > .yc-r-body:not(.yc-grow)");
  assert.equal(await temps.first().textContent(), "3°C – 8°C");
  for (const text of await temps.allTextContents()) assert.match(text, /^\d+°C – \d+°C$/);
  assert.deepEqual(problems, []);
});

test("a long shelf draws only the examples near the screen, and one whose card takes the focus; the keyboard's and a screen reader's order stay as they were while scrolling", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const many = Array.from({ length: 40 }, (_, n) => ({ ...structuredClone(WIDGET_FILES[n % WIDGET_FILES.length]!), ...(n < WIDGET_FILES.length ? {} : { id: `${WIDGET_FILES[n % WIDGET_FILES.length]!.id}-${n}`, name: `${WIDGET_FILES[n % WIDGET_FILES.length]!.name} ${n}` }) }));
  door.gallery.answer = { fetchedAt: new Date().toISOString(), problem: null, index: galleryIndexOf(many) };
  door.gallery.checked();
  await openFromMenu(page, "Discover");
  const ideas = sheet(page, "Discover");
  await ideas.locator(".card .mini .yc-w").first().waitFor();
  await until(async () => (await ideas.locator(".card").count()) === 40);
  await page.waitForTimeout(400);
  const drawn = () => ideas.locator(".card .mini .yc-w").count();
  const atFirst = await drawn();
  assert.ok(atFirst > 0 && atFirst < 40, `only those near the screen are drawn: ${atFirst} of 40`);
  assert.equal(await ideas.locator(".card .mini:not([aria-hidden=true][inert])").count(), 0);
  const order = () => ideas.locator(".cards").evaluateAll((lists) => lists.flatMap((l) => [...l.querySelectorAll<HTMLElement>("a[href], button")]
    .filter((e) => !e.closest("[inert]")).map((e) => e.getAttribute("aria-label") ?? e.textContent?.trim())));
  const tabs = await order();
  const read = await ideas.locator(".smain").ariaSnapshot();
  assert.equal(tabs.filter((l) => l?.startsWith("Add: ")).length, 40, "every card's button is there before it is drawn");
  for (let y = 0; y < 20; y++) {
    await ideas.locator(".smain").evaluate((m) => m.scrollBy(0, m.clientHeight / 2));
    await page.waitForTimeout(50);
  }
  await until(async () => (await drawn()) === 40).catch(async (e) => assert.fail(`${await drawn()} of 40 drawn: ${e}`));
  await ideas.locator(".smain").evaluate((m) => m.scrollTo(0, 0));
  assert.deepEqual(await order(), tabs, "the keyboard's order");
  assert.equal(await ideas.locator(".smain").ariaSnapshot(), read, "what a screen reader reads");
  assert.ok((await ideas.locator(".card .mini").evaluateAll((ms) => ms.map((m) => [m.clientWidth, m.clientHeight].join("×")))).every((s) => s === "240×198"), "each box at its size, drawn or not");

  await page.keyboard.press("Escape");
  await ideas.waitFor({ state: "detached" });
  await openFromMenu(page, "Discover");
  await ideas.locator(".card .mini .yc-w").first().waitFor();
  const last = ideas.locator(".card").last();
  assert.equal(await last.locator(".mini .yc-w").count(), 0, "the last card is not drawn yet");
  await last.locator("a.open").evaluate((a) => (a as HTMLElement).focus({ preventScroll: true }));
  await last.locator(".mini .yc-w").waitFor();
  assert.deepEqual(problems, []);
});

test("with reduced motion the sheets do not move: nothing rises or grows", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, canvas } = await setUp(t, { reducedMotion: "reduce" });
  await openFromMenu(page, "Discover");
  const ideas = sheet(page, "Discover");
  await ideas.waitFor();
  assert.ok(["none", "m-fade-in"].includes(await ideas.evaluate((el) => getComputedStyle(el).animationName)));
  assert.equal(await ideas.locator(".view > *").first().evaluate((el) => getComputedStyle(el).animationName), "none");
  await page.keyboard.press("Escape");
  door.engine.accounts.push({ id: "acc-weather", source: "weather", name: "Weather", settings: {}, addedAt: new Date().toISOString() });
  placed(door, canvas, { name: "Weather in Utrecht", account: "acc-weather", step: "now", operation: "forecast.now", input: { lat: 52.09, lon: 5.12 }, rrule: "FREQ=HOURLY",
    tile: { view: { type: "text", role: "figure", value: { $from: "now", path: "temperature", as: "number" } } } });
  await page.reload();
  await (await rightClick(page, tileNamed(page, "Weather"))).getByRole("menuitem", { name: "Where does this come from?" }).click();
  const where = sheet(page, /Where “Weather in Utrecht” comes from/);
  await where.waitFor();
  assert.ok(["none", "m-fade-in"].includes(await where.evaluate((el) => getComputedStyle(el).animationName)));
  assert.equal(await where.locator(".in > *").first().evaluate((el) => getComputedStyle(el).animationName), "none");
  assert.deepEqual(problems, []);
});

test("Discover's search finds a widget by its name, its line and the names of the sources it reads, in English and Dutch: whatsapp finds every widget that reads WhatsApp", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const pkg = { id: "whatsapp", name: "WhatsApp", kind: "signed-in", category: "mail", settings: { type: "object", properties: {} }, operations: ["chats.list"] };
  const op = { source: "whatsapp", id: "chats.list", title: "Your chats", description: "", effect: "read", digest: "w".repeat(64), input: { type: "object" }, output: { type: "object" }, on: [], test: {} };
  door.engine.catalogue.sources.push({ pkg, reads: [op] } as never);
  const weather = structuredClone(WIDGET_FILES[0]!) as any;
  const reads = (id: string, name: string, line: string, nl: { name: string; line: string }) => ({ ...weather, format: 6, id, name, line, asks: undefined, settings: undefined, i18n: { nl },
    steps: [{ id: "now", source: "whatsapp", operation: "chats.list", input: {} }], tile: { label: name, view: { type: "text", role: "body", value: { $from: "now", path: "who" } } }, sample: { now: { who: "Sanne" } } });
  door.gallery.answer = { fetchedAt: new Date().toISOString(), problem: null, index: galleryIndexOf([...WIDGET_FILES,
    reads("chats", "Your chats", "The chats that wait for an answer.", { name: "Je chats", line: "De chats die op een antwoord wachten." }),
    reads("unread", "Unread", "How many messages you have not read.", { name: "Ongelezen", line: "Hoeveel berichten je nog niet las." })]) };
  door.gallery.checked();
  await openFromMenu(page, "Discover");
  const ideas = sheet(page, "Discover");
  await ideas.locator(".card").first().waitFor();
  const names = async () => (await ideas.locator(".card .open").allTextContents()).sort();
  const search = (q: string) => ideas.getByRole("searchbox").fill(q);
  await search("whatsapp");
  await until(async () => (await names()).join() === "Unread,Your chats");
  await search("WhatsApp unread");
  await until(async () => (await names()).join() === "Unread");
  await search("gmail");
  await until(async () => (await names()).join() === "Your inbox", 5_000);
  await search("wait for an answer");
  await until(async () => (await names()).join() === "Your chats");
  await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
  await page.reload();
  const ontdekken = sheet(page, "Ontdekken");
  await ontdekken.locator(".card").first().waitFor();
  const namen = async () => (await ontdekken.locator(".card .open").allTextContents()).sort();
  await ontdekken.getByRole("searchbox").fill("whatsapp");
  await until(async () => (await namen()).join() === "Je chats,Ongelezen");
  await ontdekken.getByRole("searchbox").fill("an answer");
  await until(async () => (await namen()).join() === "Je chats", 5_000);
  assert.deepEqual(problems, []);
});

test("on a Discover card the team's mark “Made by YC” (as on the sources' cards) stands right of the name in the text part, named and titled in full, reached by the pointer; at 1440 in glass, 1101 in Dutch and 390 in paper, the filter No sign-in on", { timeout: 150_000 }, async (t) => {
  for (const [width, height, surface, lang] of [[1440, 900, "glass", "en"], [1101, 800, "glass", "nl"], [390, 844, "paper", "en"]] as const) {
    const { page, problems } = await setUp(t, { lang, viewport: { width, height }, ...(width < 600 ? { isMobile: true, hasTouch: true } : {}) });
    await page.evaluate((s) => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: s, tint: "wall" })), surface);
    await page.reload();
    await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor({ state: "attached" });
    await page.evaluate(() => void (location.hash = "#/ideas"));
    const ideas = sheet(page, lang === "en" ? "Discover" : "Ontdekken");
    await ideas.locator(".card").first().waitFor();
    await ideas.getByRole("button", { name: lang === "en" ? "No sign-in" : "Zonder inloggen", exact: true }).click();
    const card = ideas.locator(".card").filter({ has: page.locator(".open", { hasText: lang === "en" ? /^Weather$/ : /^Het weer$/ }) });
    const yc = card.locator(".bd .nm .mk-yc");
    const full = lang === "en" ? "Made by Your Canvas" : "Gemaakt door Your Canvas";
    assert.equal(await yc.innerText(), lang === "en" ? "Made by YC" : "Gemaakt door YC");
    assert.equal(await yc.getAttribute("aria-label"), full);
    assert.equal(await yc.getAttribute("title"), full);
    assert.equal(await yc.evaluate((el) => el.getClientRects().length === 1 && el.getBoundingClientRect().height < 28), true, "on one line");
    const geo = await card.evaluate((c) => {
      const box = (el: Element | null) => el!.getBoundingClientRect();
      const [bd, m, n, pv] = [box(c.querySelector(".bd")), box(c.querySelector(".mk-yc")), box(c.querySelector(".nm .open")), box(c.querySelector(".pv"))];
      const hit = document.elementFromPoint(m.left + m.width / 2, m.top + m.height / 2);
      return { right: bd.right - m.right, below: m.top >= pv.bottom, level: Math.abs((m.top + m.bottom) / 2 - (n.top + n.bottom) / 2) <= 4, clear: n.right <= m.left, hit: !!hit?.closest(".mk-yc") };
    });
    const narrowCard = width === 1101;
    assert.ok(geo.right <= 18 && geo.below && (geo.level || narrowCard) && geo.clear && geo.hit, `${lang} at ${width}: right of the name, under the photo; a narrow card may wrap the name beside the mark: ${JSON.stringify(geo)}`);
    assert.equal(await card.locator(".by").count(), 0, "no line under the description");
    await card.scrollIntoViewIfNeeded();
    await shot(page, `v18-discover-${width}-${surface}-${lang}`);
    assert.deepEqual(problems, []);
  }
});

test("Discover's order and filters: most liked or newest, no sign-in, by Your Canvas, by makers; each card says who made it with its mark; a list without makers says nothing of them", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.account.approve();
  await openFromMenu(page, "Discover");
  const ideas = sheet(page, "Discover");
  await ideas.locator(".card").first().waitFor();
  const names = () => ideas.locator(".card .open").allTextContents();
  await until(async () => (await names()).join() === "Weather,Your inbox,A subreddit,News from a feed,Your X timeline");
  const marks = () => ideas.locator(".card").evaluateAll((els) => els.map((el) => {
    const yc = el.querySelector(".nm .mk-yc");
    return yc ? { yc: yc.textContent, name: yc.getAttribute("aria-label"), tip: yc.getAttribute("title") } : { by: el.querySelector(".by")?.textContent };
  }));
  const made = { yc: "Made by YC", name: "Made by Your Canvas", tip: "Made by Your Canvas" };
  assert.deepEqual(await marks(), [made, made, { by: "by jvdbergReviewedReviewed by Your Canvas" }, made, made]);
  assert.equal(await ideas.getByRole("img", { name: "Made by Your Canvas" }).count(), 4, "the team's mark is named in full");
  const reviewed = ideas.locator(".card .mk.rev");
  assert.equal(await reviewed.locator('span[aria-hidden="true"]').innerText(), "Reviewed", "the short word on the card");
  assert.notEqual(await ideas.locator(".card .mk-yc svg").first().innerHTML(), await reviewed.locator("svg").innerHTML(), "two marks, not one");
  const sort = ideas.getByRole("button", { name: "Sort: Most liked" });
  await sort.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu", { name: "Sort" });
  await menu.waitFor();
  assert.equal(await menu.getByRole("menuitemradio", { name: "Most liked" }).getAttribute("aria-checked"), "true");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await menu.waitFor({ state: "detached" });
  assert.equal(await focused(page), "Sort: Newest");
  assert.deepEqual(await names(), ["Your inbox", "Weather", "A subreddit", "News from a feed", "Your X timeline"], "the newest first, within each kind");
  await page.getByRole("button", { name: "Sort: Newest" }).click();
  await page.getByRole("menuitemradio", { name: "Most liked" }).click();
  await ideas.getByRole("button", { name: /^Like Your X timeline/ }).click();
  await ideas.getByRole("button", { name: /^Like Your X timeline, 1 like/ }).waitFor();
  assert.equal((await names()).at(-1), "Your X timeline");
  const chip = (name: string) => ideas.getByRole("button", { name, exact: true });
  await chip("No sign-in").click();
  assert.equal(await chip("No sign-in").getAttribute("aria-pressed"), "true");
  assert.deepEqual(await names(), ["Weather", "News from a feed"]);
  assert.match(await ideas.getByRole("status").filter({ hasText: "widgets" }).innerText(), /2 widgets\s*Clear filters/);
  await chip("By Your Canvas").click();
  assert.deepEqual(await names(), ["Weather", "News from a feed"]);
  await chip("No sign-in").click();
  assert.deepEqual(await names(), ["Weather", "Your inbox", "News from a feed", "Your X timeline"]);
  await chip("By Your Canvas").click();
  await chip("By makers").click();
  assert.equal(await chip("By makers").getAttribute("aria-pressed"), "true");
  assert.equal(await chip("By Your Canvas").getAttribute("aria-pressed"), "false");
  assert.deepEqual(await names(), ["A subreddit"]);
  await chip("No sign-in").click();
  await ideas.getByText("Nothing matches all of that.").waitFor();
  await chip("No sign-in").click();
  await chip("By Your Canvas").click();
  assert.equal((await names()).length, 5, "both kinds: every widget");
  await chip("By makers").click();
  assert.deepEqual(await names(), ["Weather", "Your inbox", "News from a feed", "Your X timeline"]);
  await ideas.getByRole("searchbox", { name: "Search widgets" }).fill("subreddit");
  await ideas.getByText("Nothing matches all of that.").waitFor();
  await ideas.getByRole("button", { name: "Clear filters" }).click();
  assert.deepEqual(await names(), ["A subreddit"]);
  await ideas.getByRole("searchbox", { name: "Search widgets" }).fill("jvdberg");
  assert.deepEqual(await names(), ["A subreddit"]);
  await ideas.getByRole("searchbox", { name: "Search widgets" }).fill("");
  await ideas.getByRole("link", { name: "Weather" }).click();
  assert.match(await ideas.locator(".facts").innerText(), /By\s+Your Canvas\s*Made by Your Canvas/);
  await page.evaluate(() => void (location.hash = "#/ideas/subreddit"));
  await until(async () => /By\s+jvdberg\s*Reviewed by Your Canvas/.test(await ideas.locator(".facts").innerText()));
  const { makers: _m, added: _a, ...old } = galleryIndexOf() as Record<string, unknown>;
  door.gallery.answer = { fetchedAt: new Date().toISOString(), problem: null, index: old };
  await page.evaluate(() => void (location.hash = "#/"));
  await ideas.waitFor({ state: "detached" });
  const asked = door.gallery.asked;
  await openFromMenu(page, "Discover");
  await until(() => door.gallery.asked > asked);
  await until(async () => (await ideas.locator(".card").count()) === 5 && (await ideas.locator(".card :is(.by, .mk-yc)").count()) === 0);
  assert.equal(await ideas.getByRole("button", { name: /^By (Your Canvas|makers)$/ }).count(), 0, "no kinds of maker to filter by");
  await ideas.getByRole("button", { name: "Sort: Most liked" }).click();
  assert.deepEqual(await page.getByRole("menu", { name: "Sort" }).getByRole("menuitemradio").allTextContents(), ["Most liked"]);
  assert.deepEqual(problems, []);
});

const tooSmall = (page: Page) => page.evaluate(() => [...document.querySelectorAll(".big-sheet *")]
  .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()))
  .filter((el) => (el as HTMLElement).offsetHeight > 0)
  .filter((el) => parseFloat(getComputedStyle(el).fontSize) * (el.getBoundingClientRect().height / (el as HTMLElement).offsetHeight) < 11.9)
  .map((el) => el.textContent));

for (const [width, height] of [[1280, 800], [1440, 900]] as const) {
  test(`at ${width}×${height}: Ideas, a card's page and Where from fit the window, with no word under 12px`, { timeout: 90_000 }, async (t) => {
    const { door, page, problems, canvas } = await setUp(t, { viewport: { width, height } });
    door.engine.accounts.push({ id: "acc-weather", source: "weather", name: "Weather", settings: {}, addedAt: new Date().toISOString() });
    placed(door, canvas, { name: "Weather in Utrecht", account: "acc-weather", step: "now", operation: "forecast.now", input: { lat: 52.09, lon: 5.12 }, rrule: "FREQ=HOURLY",
      tile: { view: { type: "text", role: "figure", value: { $from: "now", path: "temperature", as: "number" } } } });
    const inside = async (name: string) => {
      const r = await page.locator(".big-sheet").boundingBox();
      assert.ok(r && r.x >= 0 && r.y >= 0 && r.x + r.width <= width && r.y + r.height <= height, `${name}: inside the window`);
      assert.deepEqual(await tooSmall(page), [], `${name}: no word under 12px`);
    };
    for (const at of ["#/ideas", "#/ideas/weather", "#/ideas/news", "#/ideas/timeline"]) {
      await page.evaluate((h) => void (location.hash = h), at);
      await page.locator(".big-sheet").waitFor();
      await page.waitForTimeout(900);
      await inside(at);
    }
    const tile = door.canvases.tiles().find((x) => x.task === "Weather in Utrecht")!;
    await page.goto(`${door.address}/#/where/${tile.id}`);
    await page.reload();
    await page.getByRole("dialog", { name: /Where “Weather in Utrecht”/ }).waitFor();
    await page.waitForTimeout(900);
    await inside("where");
    assert.deepEqual(problems, []);
  });
}

const appLink = (page: Page, link: string) => page.evaluate((l) => void window.dispatchEvent(new CustomEvent("yourcanvas-app-link", { detail: l })), link);

test("a gallery link from the website, come before pairing: once paired, the widget's page in Discover, nothing added until Add; again after closing; an unknown widget shows Discover with a note; a malformed link does nothing", { timeout: 90_000 }, async (t) => {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  withIdeas(door);
  const made = () => ({ tasks: door.tasks.tasks.size, tiles: door.canvases.tiles().length });
  const before = made();
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await page.goto(door.pairingLink());
  const connect = page.locator(".pair-check").getByRole("button", { name: "Connect" });
  await page.locator(".intro[data-paired]").or(connect).first().waitFor();
  await appLink(page, "yourcanvas://gallery/inbox");
  if (await connect.count()) await connect.click();
  await page.locator(".intro[data-paired]").waitFor();
  await page.waitForTimeout(300);
  assert.match(hash(page), /^#\/welcome/, "it waits through the introduction");
  await page.evaluate(() => ((localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-widget-menu-told", "seen")), void (location.hash = "#/")));
  const ideas = sheet(page, "Discover");
  await until(() => hash(page) === "#/ideas/inbox");
  await ideas.getByRole("heading", { name: "Your inbox" }).waitFor();
  const add = ideas.getByRole("button", { name: "Add to Morning" });
  await add.waitFor();
  await page.waitForTimeout(500);
  assert.deepEqual(made(), before, "a widget that asks nothing is still not added by the link");

  await ideas.getByRole("button", { name: "Close Discover" }).click();
  await ideas.waitFor({ state: "detached" });
  await appLink(page, "yourcanvas://gallery/inbox");
  await ideas.getByRole("heading", { name: "Your inbox" }).waitFor();
  assert.equal(hash(page), "#/ideas/inbox", "the same link again opens it again");

  await appLink(page, "yourcanvas://gallery/a-widget-nobody-made");
  await until(() => hash(page) === "#/ideas/a-widget-nobody-made");
  await ideas.getByRole("status").filter({ hasText: "We couldn't find that widget in Discover." }).waitFor();
  await ideas.locator(".card .open", { hasText: "Weather" }).waitFor();
  await ideas.getByRole("button", { name: "Everything" }).click();
  assert.equal(hash(page), "#/ideas");
  await ideas.getByText("We couldn't find that widget in Discover.").waitFor({ state: "detached" });

  for (const bad of ["yourcanvas://gallery/Inbox", "yourcanvas://gallery/inbox/", "yourcanvas://gallery/inbox?x=1", "yourcanvas://gallery/-inbox", `yourcanvas://gallery/a${"b".repeat(64)}`, "yourcanvas://elsewhere/inbox"]) await appLink(page, bad);
  await page.waitForTimeout(300);
  assert.equal(hash(page), "#/ideas", "a malformed link changes nothing");
  assert.deepEqual(made(), before, "nothing was added");
  assert.deepEqual(problems, []);
});

test("a gallery link that comes before the gallery's checks: Discover loads, no note, and the widget's page opens once checked", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  let answer: Refusal | undefined = new Refusal(503, { code: "engine unreachable", engine: "assistant engine" });
  door.answers.before = async (command) => {
    if (command === "gallery.checks" && answer) throw answer;
  };
  await page.reload();
  await onCanvas(page);
  await appLink(page, "yourcanvas://gallery/weather");
  const ideas = sheet(page, "Discover");
  await ideas.getByText("Loading widgets…").waitFor();
  assert.equal(hash(page), "#/ideas/weather");
  answer = undefined;
  door.gallery.checks = allWaiting(door);
  door.gallery.checked();
  await page.waitForTimeout(600);
  assert.equal(await ideas.getByText("We couldn't find that widget in Discover.").count(), 0, "a widget still being checked is not called missing");
  door.gallery.checks = undefined;
  door.gallery.checked();
  await ideas.getByRole("heading", { name: "Weather" }).waitFor();
  assert.equal(await ideas.getByText("We couldn't find that widget in Discover.").count(), 0);
  assert.deepEqual(problems, []);
});

test("why a widget couldn't be shown: the line opens a list, closed at first, of each widget's name and the home's reason as it gave it; one taken out of the gallery is neither shown nor counted", { timeout: 90_000 }, async (t) => {
  for (const [lang, width, height] of [["en", 1440, 900], ["nl", 390, 844]] as const) {
    const phone = width < 600;
    const { door, page, problems } = await setUp(t, { lang, viewport: { width, height }, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
    const reply = { ...WIDGET_FILES[1], id: "reply", steps: [{ id: "inbox", source: "gmail", operation: "send-reply" }] };
    door.gallery.answer = { ...door.gallery.answer, index: galleryIndexOf([...WIDGET_FILES, reply], 1, [{ widget: "news", reason: "Its feed reader is being rebuilt." }]) };
    let last: any;
    page.on("response", (r) => void (r.url().endsWith("/assistant/gallery.checks") && r.json().then((j) => (last = j), () => {})));
    door.gallery.checked();
    await until(() => last?.checks?.timeline !== undefined && last.checks.reply !== undefined);
    const timeline = last.checks.timeline;
    door.gallery.checks = { ...last, checks: { ...last.checks, timeline: { ...timeline, derived: { ...timeline.derived, sources: [{ id: "x", added: true, signIn: null, checked: "in full" }] } } } };
    door.gallery.checked();
    await page.evaluate(() => void (location.hash = "#/ideas"));
    const ideas = page.locator(".ideas");
    const held = ideas.locator("details.not-shown");
    await held.locator("summary", { hasText: lang === "en" ? "2 widgets couldn't be shown." : "2 widgets konden niet worden getoond." }).waitFor();
    assert.equal(await held.evaluate((d) => (d as HTMLDetailsElement).open), false, "closed at first");
    assert.equal(await ideas.locator('.card a.open[href="#/ideas/news"]').count(), 0, "taken out of the gallery: not shown");
    assert.equal(await ideas.locator(".card").count(), 3);
    await held.locator("summary").click();
    const rows = held.locator("li");
    assert.equal(await rows.count(), 2);
    assert.equal(await rows.nth(0).locator("span").innerText(), lang === "en" ? "Its source isn't in this Your Canvas yet." : "Zijn bron zit nog niet in deze Your Canvas.");
    assert.equal(await rows.nth(0).locator("span").getAttribute("lang"), null, "the client's own words");
    assert.equal(await rows.nth(1).locator("b").innerText(), lang === "en" ? "Your inbox" : "Je inbox", "the widget's name in the person's language");
    assert.match(await rows.nth(1).locator("span").innerText(), /^This widget file cannot be used\. The step "inbox" reads send-reply of gmail/, "the home's reason, as it gave it");
    assert.equal(await rows.nth(1).locator("span").getAttribute("lang"), lang === "en" ? null : "en");
    const summary = await held.locator("summary").boundingBox();
    assert.ok(summary && summary.height >= 32, "a click target of 32 px");
    await held.scrollIntoViewIfNeeded();
    await shot(page, `wp-held-${lang}-${width}`);
    assert.deepEqual(problems, []);
  }
});

test("the place on a phone, in Dutch and paper: a name looked up, picked, the example following it before Add", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await setUp(t, { lang: "nl", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.evaluate(() => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: "paper", tint: "wall" })));
  await page.reload();
  await onCanvas(page);
  await page.evaluate(() => void (location.hash = "#/ideas/weather"));
  const ideas = page.locator(".ideas");
  const name = ideas.getByRole("textbox", { name: "Plaats" });
  await name.fill("Springfield");
  const add = ideas.getByRole("button", { name: "Zet op Morning" });
  assert.equal(await add.isDisabled(), true, "nothing to add until a place is picked");
  await ideas.getByRole("button", { name: "Opzoeken" }).click();
  const pick = ideas.getByRole("radiogroup", { name: "Welke bedoel je?" });
  await pick.getByRole("radio", { name: /Missouri/ }).click();
  await ideas.locator(".stage .tile").getByText("Springfield").waitFor();
  assert.equal(await add.isDisabled(), false);
  await pick.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await shot(page, "wp-place-card-nl-390");
  assert.deepEqual(problems, []);
});

test("Enter in an address field adds nothing while Add waits for a place: the card's own Add is the only way on", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const morning = structuredClone(WIDGET_FILES.find((f) => f.id === "news")!) as any;
  morning.format = 11;
  morning.settings = { ...morning.settings, place: { kind: "place", label: "Place", sample: { name: "Utrecht", region: "Utrecht", country: "Netherlands", latitude: 52.09, longitude: 5.12 } } };
  door.gallery.answer = { ...door.gallery.answer, index: galleryIndexOf(WIDGET_FILES.map((f) => (f.id === "news" ? morning : f))) };
  door.gallery.checked();
  await page.evaluate(() => void (location.hash = "#/ideas/news"));
  const ideas = page.locator(".ideas");
  const address = ideas.getByLabel("The feed's address");
  await address.fill("https://nos.nl/rss");
  await address.press("Enter");
  await page.waitForTimeout(400);
  assert.equal(await ideas.getByRole("group", { name: "Read this address?" }).count(), 0, "no approval asked");
  assert.equal(await ideas.getByRole("button", { name: "Add to Morning" }).isDisabled(), true);
  await ideas.getByRole("textbox", { name: "Place" }).fill("Amsterdam");
  await ideas.getByRole("textbox", { name: "Place" }).press("Enter");
  await ideas.getByRole("radio", { name: /Amsterdam/ }).waitFor();
  await address.press("Enter");
  await ideas.getByRole("group", { name: "Read this address?" }).waitFor();
  assert.equal(door.engine.accounts.some((a) => a.source === "feeds"), false, "nothing sent before the address is approved");
  assert.deepEqual(problems, []);
});

test("a source in two versions, its account added Via MCP from Discover: the sign-in's app link ends it in place, and the widget goes on", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { ideas: { added: ["reddit", "x"], accounts: false } });
  const sources = door.engine.catalogue.sources;
  const at = sources.findIndex((c) => c.pkg.id === "gmail");
  sources[at] = { ...sources[at]!, pkg: { ...sources[at]!.pkg, versions: { browser: { about: "Your normal sign-in." }, mcp: { about: "Google's own server.", needs: "own-app", url: "https://gmailmcp.googleapis.test/mcp/v1", claim: "email" } } },
    reads: sources[at]!.reads.map((r) => ({ ...r, versions: ["browser", "mcp"] as ["browser", "mcp"] })) };
  const opened: string[] = [];
  await page.context().route((u) => !["127.0.0.1", "localhost"].includes(u.hostname), (route) => (opened.push(route.request().url()), route.abort()));
  await openFromMenu(page, "Discover");
  const ideas = sheet(page, "Discover");
  await ideas.locator(".card", { hasText: "Your inbox" }).getByRole("button", { name: "Add: Your inbox" }).click();
  await ideas.getByRole("button", { name: "Add to Morning" }).click();
  const choose = page.getByRole("dialog", { name: "Add an account" });
  await choose.getByRole("radio", { name: /Via MCP/ }).check();
  await choose.getByRole("button", { name: "Next" }).click();
  await choose.getByRole("textbox", { name: "Client ID" }).fill("1234-mail.apps.test");
  await choose.getByRole("button", { name: "Sign in on accounts.google.test" }).click();
  await page.getByRole("dialog", { name: "Sign in to Gmail" }).getByRole("textbox", { name: "Sign-in code" }).waitFor();
  await until(() => opened.some((u) => u.startsWith("https://accounts.google.test/authorize")));
  const link = door.engine.mcp.appLinkFor(opened.find((u) => u.startsWith("https://accounts.google.test/authorize"))!);
  await page.evaluate((l) => window.dispatchEvent(new CustomEvent("yourcanvas-app-link", { detail: l })), link);
  await page.getByRole("status").filter({ hasText: "Your inbox is on Morning." }).waitFor();
  assert.equal(hash(page), "#/ideas/inbox", "Discover stays, no page of Sources opens");
  const account = door.engine.accounts.find((a) => a.source === "gmail")!;
  assert.deepEqual([account.version, account.name], ["mcp", "anna.devries@gmail.com"]);
  assert.equal((door.engine.tryouts.at(-1) as { account: string }).account, account.id);
  assert.deepEqual(problems, []);
});

test("Where from says a list step as one at home: never an empty name or an undefined account (English and Dutch)", { timeout: 90_000 }, async (t) => {
  for (const lang of ["en", "nl"] as const) {
    const { door, page, problems, canvas } = await setUp(t, { lang });
    door.engine.accounts.push({ id: "acc-wa", source: "reddit", name: "31625246589", settings: {}, addedAt: new Date().toISOString() });
    door.tasks.add({ name: "Chosen chats", kind: "fixed run", accounts: ["acc-wa"], when: { rrule: "FREQ=MINUTELY;INTERVAL=30", timeZone: "Europe/Amsterdam" }, on: true,
      what: { steps: [{ id: "chats", account: "acc-wa", operation: "feed.list", input: { limit: 10 } }, { id: "picked", list: { from: [{ $from: "chats", items: "items" }], limit: 10 } }] } } as never);
    door.tasks.handle("task.run", { name: "Chosen chats" });
    const tile = door.canvases.addTile({ task: "Chosen chats", view: { type: "text", value: "x" } } as never);
    door.canvases.place(canvas, tile);
    await page.goto(`${door.address}/#/where/${tile}`);
    await page.reload();
    const sheet = page.getByRole("dialog", { name: lang === "en" ? /Where “Chosen chats”/ : /Waar “Chosen chats”/ });
    const step = sheet.locator(".wstep").nth(1);
    await step.getByText(lang === "en" ? "Picks from what was read" : "Kiest uit wat er gelezen is").waitFor();
    await step.getByText(lang === "en" ? "At home, without AI." : "Thuis, zonder AI.").waitFor();
    assert.doesNotMatch(await sheet.innerText(), /undefined/);
    assert.deepEqual(problems, []);
  }
});
