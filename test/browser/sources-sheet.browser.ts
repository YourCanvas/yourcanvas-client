import { figureView, steps } from "../support/tiles.ts";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import type { Operation } from "@yourcanvas/protocol/contracts/connection-engine";
import type { Task } from "../../src/lib/types.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { shot } from "../support/shots.ts";
import { onCanvas, openFromMenu, pairFromLink } from "../support/intro.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const task = (name: string, accounts = ["acc-1"]): Task => ({ name, kind: "fixed run", what: { steps: [{ id: "inbox", account: accounts[0]!, operation: "inbox" }] }, accounts, when: "by hand", on: true });
const v = (as: "number" | "text", value: string | number) => ({ as, value });

function canvas(d: StandInFrontDoor) {
  d.tasks.add(task("mail"));
  d.tasks.add(task("other", []));
  const id = d.canvases.canvas({ name: "Morning", wall: { photo: "denali" } });
  const ok = { at: Date.now() - 60_000, run: 1, problem: null, running: false };
  d.canvases.place(id, d.canvases.addTile({ task: "mail", view: figureView("mails today") }, { ...ok, source: [{ account: "acc-1", source: "webmail", name: "anna@webmail.test" }], ...steps({ n: 3 }) }), "small");
  d.canvases.place(id, d.canvases.addTile({ task: "other", view: figureView("steps") }, { ...ok, source: [], ...steps({ n: 7 }) }));
  d.tasks.add(task("shop"));
  d.canvases.place(id, d.canvases.addTile({ task: "shop", view: figureView("orders") }, { ...ok, problem: { kind: "sign in again", outcome: null }, source: [{ account: "acc-1", source: "webmail", name: "anna@webmail.test" }], ...steps({ n: 2 }) }), "small");
  return id;
}

async function setUp(t: TestContext, { lang = "en" as "en" | "nl", width = 1440, height = 900, surface = undefined as "glass" | "paper" | undefined, door: before = undefined as ((d: StandInFrontDoor) => void) | undefined } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  canvas(door);
  before?.(door);
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height }, locale: "en-US", reducedMotion: "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, door.pairingLink());
  if (surface) {
    await page.evaluate((s) => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: s, tint: "wall" })), surface);
    await page.reload();
  }
  if (lang !== "en") await page.evaluate((l) => (localStorage.setItem("yourcanvas-language", l), window.dispatchEvent(new Event("yourcanvas-language"))), lang);
  await page.getByText("mails today").waitFor();
  return { door, page, problems };
}

const sheet = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });
const focused = (page: Page) => page.evaluate(() => {
  const el = document.activeElement as HTMLElement | null;
  return el ? `${el.id || el.className}|${el.getAttribute("href") ?? ""}|${el.textContent?.trim() ?? ""}` : "";
});
const hash = (page: Page) => page.evaluate(() => location.hash);

test("Sources and Approvals are sheets over the canvas: from the menu, closed by the cross or Escape, back where they were opened, the focus on what opened them", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await setUp(t);
  await page.locator("#bar-sources").focus();
  await page.keyboard.press("Enter");
  const sources = sheet(page, "Sources");
  await sources.getByRole("heading", { name: "Your sources", level: 1 }).waitFor();
  assert.equal(await page.locator("#cv").getAttribute("inert"), "");
  await page.keyboard.press("Escape");
  await sources.waitFor({ state: "detached" });
  assert.equal(await hash(page), "#/");
  await until(async () => (await focused(page)).startsWith("bar-sources"));

  await page.locator("#bar-approvals").click();
  const approvals = sheet(page, "Approvals");
  await approvals.getByRole("heading", { name: "Waiting for you", level: 1 }).waitFor();
  await approvals.getByRole("button", { name: "Close" }).click();
  await approvals.waitFor({ state: "detached" });
  await until(async () => (await focused(page)).startsWith("bar-approvals"));
  assert.deepEqual(problems, []);
});

test("on a phone the sheet's title stands level with the ×, and Sources' search field starts clear under both", { timeout: 60_000 }, async (t) => {
  const { page, problems } = await setUp(t, { width: 390, height: 844 });
  await page.evaluate(() => void (location.hash = "#/sources"));
  const sources = sheet(page, "Sources");
  await sources.getByRole("heading", { name: "Your sources", level: 1 }).waitFor();
  const box = (selector: string) => sources.locator(selector).first().evaluate((el) => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; });
  const [title, x, find] = [await box(".srail h2"), await box(".sx"), await box(".find")];
  assert.ok(Math.abs((title.top + title.bottom) / 2 - (x.top + x.bottom) / 2) <= 1, `title ${JSON.stringify(title)} level with × ${JSON.stringify(x)}`);
  assert.ok(find.top - Math.max(title.bottom, x.bottom) >= 10, `search field ${find.top} has air under ${x.bottom}`);
  assert.deepEqual(problems, []);
});

test("a widget's trouble layer opens Sources at its account; closing goes back to the canvas, the focus on the layer's link", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await page.evaluate(() => void (location.hash = "#/"));
  await onCanvas(page);
  const link = page.locator(".cv-tiles .tile", { hasText: "orders" }).getByRole("link", { name: "Sign in", exact: true });
  await link.focus();
  await page.keyboard.press("Enter");
  await sheet(page, "Sources").getByRole("heading", { name: "Webmail", level: 1 }).waitFor();
  assert.equal(await hash(page), "#/sources/acc-1");
  await page.keyboard.press("Escape");
  await until(async () => (await hash(page)) === "#/");
  await until(async () => (await focused(page)).startsWith("tb|#/sources/acc-1|"));
  assert.ok(door.engine.accounts.length > 0);
  assert.deepEqual(problems, []);
});

test("All sources: the catalogue by category, Add at once from a card, the card opens the source's page; search in Dutch finds by an English word too, and says when it finds nothing", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { lang: "nl" });
  await page.evaluate(() => void (location.hash = "#/sources/all"));
  const s = sheet(page, "Bronnen");
  await s.getByRole("heading", { name: "Alle bronnen", level: 1 }).waitFor();
  const rail = s.getByRole("navigation", { name: "Bronnen" });
  assert.deepEqual((await rail.getByRole("link").allTextContents()).slice(2), [
    "Alle bronnen15", "Sociaal2", "Mail en berichten2", "Nieuws en lezen1", "Weer en natuur2", "Geld2", "Huis en nut1", "Overheid1", "Hulpmiddelen3", "Werk1",
  ]);
  const card = s.locator(".src-card", { hasText: "Luchtkwaliteit" });
  await card.getByText("Hoe schoon de lucht is waar je bent in Nederland, uur voor uur.").waitFor();
  assert.equal(await card.locator(".tag:not(.via)").textContent(), "Nederland");
  assert.doesNotMatch(await card.innerText(), /inloggen/i);
  await card.getByRole("button", { name: "Luchtkwaliteit toevoegen" }).click();
  await card.getByText("Toegevoegd").waitFor();
  assert.ok(door.engine.packages.some((p) => p.id === "air-quality"));
  assert.ok(door.engine.seen.some((r) => r.method === "POST" && r.url === "/packages?language=nl"));
  assert.equal(await focused(page), "open|#/sources/source/air-quality|Luchtkwaliteit");
  await rail.getByRole("link", { name: /^Geld/ }).click();
  await s.getByRole("heading", { name: "Geld", level: 1 }).waitFor();
  assert.deepEqual(await s.locator(".src-card .open").allTextContents(), ["Wisselkoersen van de euro", "Energieprijzen"]);
  const find = s.getByRole("searchbox", { name: "Een bron zoeken" });
  await find.fill("weer");
  await s.getByRole("heading", { name: "Bronnen voor “weer”" }).waitFor();
  assert.deepEqual(await s.locator(".src-card .open").allTextContents(), ["Weer"]);
  await find.fill("weather");
  await until(async () => (await s.locator(".src-card .open").allTextContents()).join() === "Weer");
  assert.ok(door.engine.seen.some((r) => r.url === "/catalogue?language=en"), "asked in English too");
  await s.locator(".src-card .open", { hasText: "Weer" }).click();
  await s.getByRole("heading", { name: "Weer", level: 1 }).waitFor();
  assert.equal(await find.inputValue(), "", "opening a result ends the search");
  await find.fill("weer");
  await s.locator(".src-card .open", { hasText: "Weer" }).click();
  await s.getByRole("heading", { name: "Weer", level: 1 }).waitFor();
  assert.equal(await find.inputValue(), "");
  await find.fill("trein");
  await s.getByRole("status").getByText("Geen bron gevonden voor “trein”.").waitFor();
  await find.fill("");
  await page.evaluate(() => void (location.hash = "#/sources/source/outages"));
  await s.getByRole("heading", { name: "Stroomstoringen", level: 1 }).waitFor();
  await s.getByText("De vier cijfers van je postcode gaan naar de kaartdienst van Liander", { exact: false }).waitFor();
  assert.equal(await s.getByText("Outages from Liander").getAttribute("lang"), "en");
  await s.getByText("Hij kan niets versturen, plaatsen of kopen. Hij leest alleen.").waitFor();
  await s.getByRole("button", { name: "Toevoegen" }).click();
  await s.getByText("Toegevoegd").waitFor();
  await s.getByRole("link", { name: "Je bronnen" }).waitFor();
  assert.deepEqual(problems, []);
});

test("every source says what it is for and its road: on its card what it is for in place of its reads, at most two lines, and quiet road chip(s) derived from kind/versions (never free-text via), the about line under its name on its page with the road chip(s) under it, about as the line of an added source without an account, search by about; a site-less source shows the gallery's own icon; in English and Dutch", { timeout: 120_000 }, async (t) => {
  for (const [lang, width, height] of [["en", 1440, 900], ["nl", 1440, 900], ["en", 390, 844]] as const) {
    const en = lang === "en";
    const { page, problems } = await setUp(t, { lang, width, height });
    await page.evaluate(() => void (location.hash = "#/sources/all"));
    const s = sheet(page, en ? "Sources" : "Bronnen");
    const feeds = s.locator(".src-card").filter({ has: page.locator(".open", { hasText: en ? "Feeds" : "Nieuwsfeeds" }) });
    await feeds.waitFor();
    assert.deepEqual(await feeds.locator(".ft .tag.via").allInnerTexts(), ["Via web"]);
    await feeds.locator(".src-ico img").waitFor();
    assert.deepEqual(await s.locator(".src-card").filter({ has: page.locator(".open", { hasText: "Gmail" }) }).locator(".ft .tag.via").allInnerTexts(), ["Via browser"]);
    const prices = s.locator(".src-card").filter({ has: page.locator(".open", { hasText: en ? "Energy prices" : "Energieprijzen" }) });
    assert.deepEqual(await prices.locator(".tag.via").allInnerTexts(), ["Via web"], "derived from kind even without via");
    assert.equal(await prices.locator(".l").innerText(), en ? "Electricity prices hour by hour" : "Stroomprijzen per uur", "its reads where it says nothing");
    const about = en ? "News and posts from any site's RSS or Atom feed." : "Nieuws en berichten uit de RSS- of Atom-feed van elke site.";
    assert.equal(await feeds.locator(".l").innerText(), about);
    const cards = await s.locator(".src-card").evaluateAll((els) => els.map((el) => {
      const r = el.getBoundingClientRect();
      const l = el.querySelector(".l")!;
      const lines = Math.round(l.getBoundingClientRect().height / parseFloat(getComputedStyle(l).lineHeight));
      const out = [...el.querySelectorAll(".ft > *")].some((c) => {
        const b = c.getBoundingClientRect();
        return b.left < r.left - 0.5 || b.right > r.right + 0.5 || b.top < r.top - 0.5 || b.bottom > r.bottom + 0.5 || c.scrollWidth > c.clientWidth + 1;
      });
      return { name: el.querySelector(".open")!.textContent, top: Math.round(r.top), height: Math.round(r.height), lines, out };
    }));
    for (const c of cards) assert.ok(c.lines <= 2 && !c.out, `${width}: the line at most two lines, the footer inside its card: ${JSON.stringify(c)}`);
    const rows = Map.groupBy(cards, (c) => c.top);
    for (const [top, row] of rows) assert.equal(new Set(row.map((c) => c.height)).size, 1, `${width}: one height in the row at ${top}: ${JSON.stringify(row)}`);
    await feeds.locator(".open").click();
    const head = s.locator(".src-page .dh");
    await head.getByRole("heading", { name: en ? "Feeds" : "Nieuwsfeeds", level: 1 }).waitFor();
    assert.equal(await head.locator("p.about").innerText(), about);
    assert.deepEqual(await head.locator("p.about + p .tag.via").allInnerTexts(), ["Via web"], "the road chip under the about line");
    await s.getByRole("button", { name: en ? "Add" : "Toevoegen" }).click();
    await s.getByText(en ? "Added" : "Toegevoegd").waitFor();
    await page.evaluate(() => void (location.hash = "#/sources"));
    const row = s.locator(".src-row", { hasText: en ? "Feeds" : "Nieuwsfeeds" });
    await until(async () => (await row.locator(".src-sub").innerText()) === about);
    const find = s.getByRole("searchbox", { name: en ? "Find a source" : "Een bron zoeken" });
    await find.fill(en ? "map" : "kaart");
    await until(async () => (await s.locator(".src-card .open").allTextContents()).sort().join() === (en ? "Places" : "Plaatsen,Trello"));
    await shot(page, `sources-about-${lang}-${width}`);
    assert.deepEqual(problems, []);
  }
});

test("road chips: Via web, Via browser, Via IMAP, Via MCP, and two-version sources in versions' key order on cards and source pages", { timeout: 120_000 }, async (t) => {
  const mcpVersion = { about: "Own server.", needs: "own-app" as const, url: "https://mail.example/mcp" };
  const browserVersion = { about: "Normal sign-in." };
  const door = (d: StandInFrontDoor) => {
    const at = d.engine.catalogue.sources.findIndex((c) => c.pkg.id === "gmail");
    const gmail = d.engine.catalogue.sources[at]!;
    d.engine.catalogue.sources[at] = { ...gmail, pkg: { ...gmail.pkg, versions: { browser: browserVersion, mcp: mcpVersion } } };
    d.engine.catalogue.sources.push(
      {
        pkg: { id: "imap", name: "Email (IMAP)", kind: "imap", category: "mail", settings: { type: "object", properties: {} }, operations: [] },
        reads: [],
        about: { en: "Read and send mail from any mailbox that supports IMAP.", nl: "Lees en verstuur mail vanuit elke mailbox die IMAP ondersteunt." },
        via: { en: "IMAP and SMTP", nl: "IMAP en SMTP" },
      },
      {
        pkg: { id: "reversed", name: "Reversed", kind: "signed-in", category: "mail", settings: { type: "object", properties: {} }, operations: [], versions: { mcp: mcpVersion, browser: browserVersion } },
        reads: [],
        about: { en: "MCP first.", nl: "MCP eerst." },
        via: { en: "the website", nl: "de website" },
      },
    );
  };
  for (const [lang, width, height] of [["en", 1440, 900], ["nl", 1440, 900], ["en", 390, 844]] as const) {
    const en = lang === "en";
    const { page, problems } = await setUp(t, { lang, width, height, door });
    await page.evaluate(() => void (location.hash = "#/sources/all"));
    const s = sheet(page, en ? "Sources" : "Bronnen");
    const card = (name: string) => s.locator(".src-card").filter({ has: page.locator(".open", { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) }) });
    await card("Gmail").waitFor();
    assert.deepEqual(await card("Tweede Kamer").locator(".ft .tag.via").allInnerTexts(), ["Via web"]);
    assert.deepEqual(await card("Reddit").locator(".ft .tag.via").allInnerTexts(), ["Via browser"]);
    assert.deepEqual(await card("Email (IMAP)").locator(".ft .tag.via").allInnerTexts(), ["Via IMAP"]);
    assert.deepEqual(await card("Gmail").locator(".ft .tag.via").allInnerTexts(), ["Via browser", "Via MCP"]);
    assert.deepEqual(await card("Reversed").locator(".ft .tag.via").allInnerTexts(), ["Via MCP", "Via browser"], "keeps versions' key order");
    assert.deepEqual(await card("Zapier").locator(".ft .tag.via").allInnerTexts(), ["Via MCP"]);

    for (const [id, expected] of [["imap", ["Via IMAP"]], ["gmail", ["Via browser", "Via MCP"]], ["reversed", ["Via MCP", "Via browser"]], ["parliament", ["Via web"]], ["reddit", ["Via browser"]]] as const) {
      await page.evaluate((src) => void (location.hash = `#/sources/source/${src}`), id);
      await s.locator(".src-page .dh .tag.via").first().waitFor();
      assert.deepEqual(await s.locator(".src-page .dh .tag.via").allInnerTexts(), [...expected], `${lang} ${width} ${id}`);
    }
    assert.deepEqual(problems, []);
  }
});

test("a source with many countries says how many on its card, the list in the tag's tip and in full on its page; the tag stays inside its card at 1440 and 390, in English and Dutch", { timeout: 120_000 }, async (t) => {
  const many = ["NL", "BE", "DE", "FR", "AT", "CH", "DK", "NO", "SE", "FI", "PL", "ES", "PT", "IT", "CZ", "EE"];
  for (const [lang, width, height, words] of [["en", 1440, 900, "16 countries"], ["en", 390, 844, "16 countries"], ["nl", 1440, 900, "16 landen"]] as const) {
    const { page, problems } = await setUp(t, { lang, width, height, door: (d) => {
      const prices = d.engine.catalogue.sources.find((c) => c.pkg.id === "energy-prices")!;
      prices.pkg = { ...prices.pkg, countries: many };
    } });
    await page.evaluate(() => void (location.hash = "#/sources/all"));
    const s = sheet(page, lang === "en" ? "Sources" : "Bronnen");
    const card = s.locator(".src-card").filter({ has: page.locator(".open", { hasText: lang === "en" ? "Energy prices" : "Energieprijzen" }) });
    await card.locator(".tag:not(.via)").waitFor();
    const tag = card.locator(".tag:not(.via)");
    const fits = await tag.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const around = el.closest(".src-card")!.getBoundingClientRect();
      return { inside: box.left >= around.left && box.right <= around.right, whole: el.scrollWidth <= el.clientWidth, past: Math.max(0, Math.round(box.right - around.right)) };
    });
    t.diagnostic(`${lang} ${width}: the tag ends ${fits.past}px past its card`);
    assert.deepEqual(fits, { inside: true, whole: true, past: 0 }, `${lang} ${width}: inside its card and read whole`);
    assert.equal(await tag.textContent(), words, `${lang} ${width}`);
    const names = new Intl.DisplayNames([lang], { type: "region" });
    assert.equal(await tag.getAttribute("title"), many.map((c) => names.of(c)).join(" · "), "the whole list as its tip");
    await tag.scrollIntoViewIfNeeded();
    assert.equal(await tag.evaluate((el) => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === el; }), true, "the tag takes the pointer, so its tip shows");
    if (lang === "en") assert.equal(await s.locator(".src-card", { hasText: "Air quality" }).locator(".tag:not(.via)").textContent(), "Netherlands", "one country by its name");
    await shot(page, `sources-countries-${lang}-${width}`);
    await card.locator(".open").click();
    await s.locator(".src-page .dh p").getByText(many.map((c) => names.of(c)).join(" · ")).waitFor();
    assert.deepEqual(problems, []);
  }
});

function galleryActions(d: StandInFrontDoor) {
  const op = (source: string, effect: "read" | "action", id: string, title: string, sendsOut?: true): Operation =>
    ({ source, id, title, description: title, effect, ...(sendsOut ? { sendsOut } : {}), digest: `${source}-${id}`.padEnd(64, "0"), input: { type: "object" }, output: { type: "object" } });
  const sources = d.engine.catalogue.sources;
  const at = sources.findIndex((c) => c.pkg.id === "gmail");
  const reads = [
    ...[["drafts.list", "List drafts"], ["inbox.list", "List inbox"], ["mail.open", "Open a mail"], ["search.list", "Search mail"], ["sent.list", "List sent mail"]].map(([id, title]) => op("gmail", "read", id!, title!)),
    ...([["mail.archive", "Archive a mail"], ["mail.draft", "Write a draft"], ["mail.forward", "Forward a mail", true], ["mail.label", "Label a mail"], ["mail.read", "Mark a mail as read"],
      ["mail.reply.draft", "Reply as a draft"], ["mail.reply", "Reply to a mail", true], ["mail.send", "Send a mail", true], ["mail.star", "Star a mail"], ["mail.trash", "Move a mail to the bin"],
      ["mail.unread", "Mark a mail as unread"], ["mail.unstar", "Take the star off a mail"]] as const).map(([id, title, out]) => op("gmail", "action", id, title, out)),
  ];
  sources[at] = { pkg: { ...sources[at]!.pkg, operations: reads.map((o) => o.id) }, reads };
  const github = [
    ...[["alerts.list", "Dependabot alerts"], ["issues.count", "How many open issues"], ["issues.list", "Your open issues"], ["releases.list", "New releases"],
      ["reviews.list", "Pull requests waiting on your review"], ["runs.failed", "Failed workflow runs"]].map(([id, title]) => op("github", "read", id!, title!)),
    op("github", "action", "issue.close", "Close an issue", true), op("github", "action", "notification.done", "Mark a notification done"),
  ];
  sources.push({ pkg: { id: "github", name: "GitHub", kind: "signed-in", category: "work", settings: { type: "object", properties: {} }, operations: github.map((o) => o.id) }, reads: github });
}

test("a source's page stays readable with many actions: reads and actions as quiet chips with their full titles, what reaches others apart from what stays in your account, both boxes stacked full width, and no line that every action waits for approval (an action may run without asking once allowed); at 1440 and 390, in English and Dutch", { timeout: 180_000 }, async (t) => {
  for (const [lang, width, height] of [["en", 1440, 900], ["en", 390, 844], ["nl", 1440, 900]] as const) {
    const en = lang === "en";
    const { page, problems } = await setUp(t, { lang, width, height, door: galleryActions });
    const s = sheet(page, en ? "Sources" : "Bronnen");
    const groups = (box: ReturnType<typeof s.locator>) => box.evaluate((el) => [...el.children].map((c) => c.tagName === "UL" ? [...c.children].map((li) => li.textContent) : `${c.tagName} ${c.textContent}`));
    const each = en ? "It waits for your approval every time." : "Hij wacht elke keer op je goedkeuring.";

    await page.evaluate(() => void (location.hash = "#/sources/source/gmail"));
    await s.getByRole("heading", { name: "Gmail", level: 1 }).waitFor();
    const boxes = s.locator(".src-page .stack > .box");
    if (en) {
      assert.deepEqual(await groups(boxes.first()), [
        "H2 What it can read", ["List drafts", "List inbox", "Open a mail", "Search mail", "List sent mail"],
        "H2 What it can do",
        "H3 Reaches others", ["Forward a mail", "Reply to a mail", "Send a mail"],
        "H3 In your account", ["Archive a mail", "Write a draft", "Label a mail", "Mark a mail as read", "Reply as a draft", "Star a mail", "Move a mail to the bin", "Mark a mail as unread", "Take the star off a mail"],
      ], "drafts stay in your account; the titles as the account page has them");
    } else {
      await s.getByRole("heading", { name: "Bereikt anderen", level: 3 }).waitFor();
      await s.getByRole("heading", { name: "In je account", level: 3 }).waitFor();
    }
    assert.equal(await s.getByText(each, { exact: true }).count(), 0, "no approval line");
    const chips = s.locator(".src-page .chips li");
    const look = await chips.first().evaluate((el) => ({ title: el.getAttribute("title"), links: el.querySelectorAll("a, button").length, cursor: getComputedStyle(el).cursor, size: parseFloat(getComputedStyle(el).fontSize) }));
    assert.deepEqual(look, { title: null, links: 0, cursor: "auto", size: 14.5 }, "quiet and not clickable, no tip");
    const layout = await boxes.evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { left: Math.round(r.left), width: Math.round(r.width), top: Math.round(r.top), bottom: Math.round(r.bottom) }; }));
    assert.equal(layout.length, 2);
    assert.deepEqual([layout[1]!.left, layout[1]!.width], [layout[0]!.left, layout[0]!.width], "both boxes full width");
    assert.ok(layout[1]!.top >= layout[0]!.bottom, "the sign-in box below what it can read and do");
    assert.equal(await page.evaluate(() => [...document.querySelectorAll(".src-page .chips li")].every((li) => li.scrollWidth <= li.clientWidth && li.getBoundingClientRect().right <= li.closest(".box")!.getBoundingClientRect().right)), true, "every chip whole, inside its box");
    await shot(page, `source-page-gmail-${lang}-${width}`);

    await page.evaluate(() => void (location.hash = "#/sources/source/github"));
    await s.getByRole("heading", { name: "GitHub", level: 1 }).waitFor();
    if (en) {
      assert.deepEqual((await groups(boxes.first())).slice(2), ["H2 What it can do", "H3 Reaches others", ["Close an issue"], "H3 In your account", ["Mark a notification done"]]);
    }
    await shot(page, `source-page-github-${lang}-${width}`);

    await page.evaluate(() => void (location.hash = "#/sources/source/x"));
    await s.getByRole("heading", { name: "X", level: 1 }).waitFor();
    assert.equal(await s.locator(".src-page h3").count(), 0, "one unsplit list when every action is of one kind");
    assert.equal(await s.getByText(each, { exact: true }).count(), 0);

    await page.evaluate(() => void (location.hash = "#/sources/source/air-quality"));
    await s.getByRole("heading", { name: en ? "Air quality" : "Luchtkwaliteit", level: 1 }).waitFor();
    assert.equal(await s.locator(".src-page h3").count(), 0);
    assert.equal(await s.getByText(each, { exact: true }).count(), 0);
    await s.getByText(en ? "It cannot send, post or buy. It only reads." : "Hij kan niets versturen, plaatsen of kopen. Hij leest alleen.").waitFor();
    await shot(page, `source-page-read-only-${lang}-${width}`);
    assert.deepEqual(problems, []);
  }
});

function signedInSources(d: StandInFrontDoor) {
  const at = new Date(Date.now() - 3 * 86_400_000).toISOString();
  for (const id of ["gmail", "x"]) d.engine.packages.push({ ...d.engine.catalogue.sources.find((c) => c.pkg.id === id)!.pkg });
  const weather = d.engine.catalogue.sources.find((c) => c.pkg.id === "weather")!;
  d.engine.catalogue.sources.push({ pkg: { ...weather.pkg, id: "domains", name: "Domeinregistraties", category: "tools" }, reads: weather.reads.map((r) => ({ ...r, source: "domains" })) });
  d.engine.accounts.push(
    { id: "acc-gmail", source: "gmail", name: "anna.devries@gmail.com", settings: {}, addedAt: at, session: { state: "signed-in", since: at, evidence: { kind: "read", at } } },
    { id: "acc-x", source: "x", name: "@annadevries", settings: {}, addedAt: at, session: { state: "signed-out", since: at, evidence: { kind: "read", at } } },
  );
}

test("a card shows only what needs you, by icon and words (an open source nothing, “You sign in” a soft pill with a key, Signed in a quiet green line, Sign in and Sign in again real buttons), and the team's mark “Made by YC” in its corner, named and titled in full; a source's page has “Made by Your Canvas” after its title; at 1440 and 390, in glass and paper, in English and Dutch", { timeout: 300_000 }, async (t) => {
  const runs = [["en", 1440, 900, "glass"], ["en", 1440, 900, "paper"], ["en", 390, 844, "glass"], ["en", 390, 844, "paper"], ["nl", 1440, 900, "paper"], ["nl", 1440, 900, "glass"], ["nl", 1280, 800, "glass"], ["en", 1280, 800, "paper"], ["nl", 390, 844, "paper"], ["nl", 1101, 800, "glass"]] as const;
  for (const [lang, width, height, surface] of runs) {
    const { page, problems } = await setUp(t, { lang, width, height, surface, door: signedInSources });
    const en = lang === "en";
    const made = en ? "Made by Your Canvas" : "Gemaakt door Your Canvas";
    const s = sheet(page, en ? "Sources" : "Bronnen");
    await page.evaluate(() => void (location.hash = "#/sources/all"));
    await s.locator(".src-card").first().waitFor();
    const card = (name: string) => s.locator(".src-card").filter({ has: page.locator(".open", { hasText: new RegExp(`^${name}$`) }) });

    const cards = await s.locator(".src-card").count();
    assert.ok(await s.locator(".src-card--mcp .mk-yc").count() > 0, "a gallery MCP server is an official source too (owner, 9 December 2026)");
    assert.equal(await s.locator(".src-card .hd .mk-yc").count(), cards);
    assert.equal(await s.getByRole("img", { name: made, exact: true }).count(), cards, "named in full for a screen reader");
    const yc = card("Reddit").locator(".mk-yc");
    assert.equal(await yc.innerText(), en ? "Made by YC" : "Gemaakt door YC");
    assert.equal(await yc.getAttribute("title"), made, "its tooltip");
    assert.equal(await yc.locator("svg").count(), 1, "with the team's seal");
    assert.equal(await s.locator(".src-card .by").count(), 0, "the long line is gone from the cards");
    const layout = await s.locator(".src-card").evaluateAll((cards) => cards.map((c) => {
      const box = (el: Element | null) => el!.getBoundingClientRect();
      const [r, m, n, i] = [box(c), box(c.querySelector(".mk-yc")), box(c.querySelector(".open")), box(c.querySelector(".src-ico"))];
      const view = c.closest(".smain")!.getBoundingClientRect();
      const seen = m.top >= Math.max(0, view.top) && m.bottom <= Math.min(innerHeight, view.bottom);
      const hit = !seen || !!document.elementFromPoint(m.left + m.width / 2, m.top + m.height / 2)?.closest(".mk-yc");
      return {
        name: c.querySelector(".open")!.textContent, right: Math.round(r.right - m.right), top: Math.round(m.top - r.top), height: m.height, hit,
        row: Math.abs((m.top + m.bottom) / 2 - (i.top + i.bottom) / 2) <= 2, under: n.top >= Math.max(m.bottom, i.bottom), left: Math.abs(n.left - i.left) <= 1, inside: n.right <= r.right - 14,
      };
    }));
    for (const g of layout) {
      assert.ok(g.right >= 14 && g.right <= 20 && g.top <= 24 && g.height >= 24 && g.hit, `the mark in the corner, 24 px, reached by the pointer: ${JSON.stringify(g)}`);
      assert.ok(g.row && g.under && g.left && g.inside, `icon and mark on one row, the name under them inside its card: ${JSON.stringify(g)}`);
    }
    assert.equal(new Set(layout.map((g) => g.top)).size, 1, "the same in every card, so the grid stays even");

    const weather = card(en ? "Weather" : "Weer");
    assert.deepEqual(await weather.locator(".ft .src-pill, .ft .tag").allInnerTexts(), ["Via web"], "nothing that needs you, only its road");
    await weather.getByRole("button", { name: en ? "Add Weather" : "Weer toevoegen" }).waitFor();
    assert.equal(await card(en ? "Air quality" : "Luchtkwaliteit").locator(".ft .tag:not(.via)").innerText(), en ? "Netherlands" : "Nederland");
    assert.doesNotMatch(await s.locator(".src-cards").innerText(), /No sign-in|Zonder inloggen/);
    const reddit = card("Reddit");
    assert.equal(await reddit.locator(".ft .src-pill").innerText(), en ? "You sign in" : "Je logt in");
    assert.equal(await reddit.locator(".ft .src-pill svg").count(), 1, "with its key");
    await reddit.getByRole("button", { name: en ? "Add Reddit" : "Reddit toevoegen" }).waitFor();
    const gmail = card("Gmail");
    assert.equal(await gmail.locator(".ft .did.ok").innerText(), en ? "Signed in" : "Ingelogd");
    assert.equal(await gmail.locator(".ft .did.ok svg").count(), 1);
    assert.doesNotMatch(await gmail.locator(".ft").innerText(), /Added|Toegevoegd/);
    const again = card("X").getByRole("button", { name: en ? "Sign in again to X" : "Opnieuw inloggen bij X" });
    assert.equal(await again.innerText(), en ? "Sign in again" : "Opnieuw inloggen");
    assert.equal(await again.locator("svg").count(), 1);
    const signIn = card("Webmail").getByRole("button", { name: en ? "Sign in to Webmail" : "Inloggen bij Webmail" });
    assert.equal(await signIn.innerText(), en ? "Sign in" : "Inloggen");
    assert.equal(await card("Webmail").locator(".ft .src-pill").count(), 0, "added: the button, no pill");
    const [pill, ok] = [await reddit.locator(".src-pill").evaluate((el) => getComputedStyle(el).color), await gmail.locator(".did.ok").evaluate((el) => getComputedStyle(el).color)];
    assert.notEqual(pill, ok);
    await shot(page, `v18-all-${lang}-${width}-${surface}`);
    if (width === 1101) {
      await card("Domeinregistraties").scrollIntoViewIfNeeded();
      await shot(page, `v18-all-${lang}-${width}-${surface}-long-word`);
    }
    if (width === 390) {
      await card("X").scrollIntoViewIfNeeded();
      await shot(page, `v18-all-${lang}-${width}-${surface}-x`);
      await reddit.scrollIntoViewIfNeeded();
      await shot(page, `v18-all-${lang}-${width}-${surface}-reddit`);
    }

    await page.evaluate(() => void (location.hash = "#/sources/source/reddit"));
    await s.getByRole("heading", { name: "Reddit", level: 1 }).waitFor();
    assert.equal(await s.locator(".src-page .src-tl .mk-yc").getAttribute("aria-label"), made);
    assert.equal(await s.locator(".src-page .src-tl .mk-yc").innerText(), made, "full name on the source page");
    assert.equal(await s.locator(".src-page .dt .src-pill").innerText(), en ? "You sign in" : "Je logt in");
    await s.locator(".src-page .dh").getByRole("button", { name: en ? "Add" : "Toevoegen", exact: true }).waitFor();
    await shot(page, `v18-page-reddit-${lang}-${width}-${surface}`);
    await page.evaluate(() => void (location.hash = "#/sources/source/x"));
    await s.getByRole("heading", { name: "X", level: 1 }).waitFor();
    await s.locator(".src-page .dh").getByRole("button", { name: en ? "Sign in again to X" : "Opnieuw inloggen bij X" }).waitFor();
    assert.equal(await s.locator(".src-page .dt .src-pill").count(), 0);
    assert.equal(await s.locator(".src-page .src-tl .mk-yc").count(), 1);
    await shot(page, `v18-page-x-${lang}-${width}-${surface}`);
    await page.evaluate(() => void (location.hash = "#/sources/acc-1"));
    await s.locator(".acct-page .dt .by .mk.made", { hasText: made }).waitFor();
    assert.doesNotMatch(await s.innerText(), /Checked by|Gecontroleerd door/i, "the old words are gone");
    assert.deepEqual(problems, []);
  }
});

test("the card's Sign in again opens that account's sign-in; Sign in on an added source asks its settings first, then signs in; a source added from its card gets Sign in, and once signed in says so; the page's Sign in again too", { timeout: 120_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { door: signedInSources });
  const s = sheet(page, "Sources");
  await page.evaluate(() => void (location.hash = "#/sources/all"));
  const card = (name: string) => s.locator(".src-card").filter({ has: page.locator(".open", { hasText: new RegExp(`^${name}$`) }) });
  await card("X").getByRole("button", { name: "Sign in again to X" }).click();
  const x = page.getByRole("dialog", { name: "Sign in as @annadevries" });
  await x.waitFor();
  assert.ok(door.engine.seen.some((r) => r.method === "POST" && r.url === "/accounts/acc-x/sign-in"), "the account's own sign-in");
  await x.getByRole("button", { name: "Close window" }).click();
  await x.waitFor({ state: "detached" });
  await card("Webmail").getByRole("button", { name: "Sign in to Webmail" }).click();
  const webmail = page.getByRole("dialog", { name: "Sign in as anna@webmail.test" });
  await webmail.waitFor();
  await webmail.getByRole("button", { name: "Close window" }).click();
  await webmail.waitFor({ state: "detached" });
  await card("Reddit").getByRole("button", { name: "Add Reddit" }).click();
  await card("Reddit").getByRole("button", { name: "Sign in to Reddit" }).click();
  const reddit = page.getByRole("dialog", { name: "Sign in to Reddit" });
  await reddit.waitFor();
  assert.deepEqual(door.engine.signInsAsked.at(-1), { source: "reddit", settings: {} });
  door.engine.addedBySignIn("u/annadv");
  await reddit.getByText("You're signed in as u/annadv.").waitFor();
  await reddit.getByRole("button", { name: "Done" }).click();
  await card("Reddit").locator(".did.ok", { hasText: "Signed in" }).waitFor();
  assert.equal(await card("Reddit").locator(".src-pill").count(), 0);
  await until(async () => (await focused(page)).startsWith("open|#/sources/source/reddit"));
  await page.evaluate(() => void (location.hash = "#/sources/source/x"));
  await s.locator(".src-page .dh").getByRole("button", { name: "Sign in again to X" }).click();
  await x.waitFor();
  const at = new Date().toISOString();
  door.engine.setSession("acc-x", "signed-in", "sign-in");
  door.engine.emit("sign-in state", { id: "sign-1", source: "x", account: "acc-x", state: "signed in", startedAt: at, endedAt: at });
  await x.getByRole("button", { name: "Done" }).click();
  await x.waitFor({ state: "detached" });
  await s.locator(".src-page .dh .did", { hasText: "Added" }).waitFor();
  await until(async () => (await focused(page)).startsWith("src-view-title"));
  assert.deepEqual(problems, []);

  const second = await setUp(t, { door: (d) => d.engine.accounts.splice(0) });
  await second.page.evaluate(() => void (location.hash = "#/sources/all"));
  await sheet(second.page, "Sources").locator(".src-card").filter({ hasText: "Webmail" }).getByRole("button", { name: "Sign in to Webmail" }).click();
  const ask = second.page.getByRole("dialog", { name: "Add an account" });
  await ask.getByRole("textbox", { name: "server" }).fill("mail.webmail.test");
  await ask.getByRole("button", { name: "Sign in" }).click();
  await second.page.getByRole("dialog", { name: "Sign in to Webmail" }).waitFor();
  assert.deepEqual(second.door.engine.signInsAsked.at(-1), { source: "webmail", settings: { server: "mail.webmail.test" } });
  assert.deepEqual(second.problems, []);
});

test("a source you sign in to: Add, then Add an account opens the sign-in window at once, no name asked; closed, it leaves it under Yours with no account", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await page.evaluate(() => void (location.hash = "#/sources/source/reddit"));
  const s = sheet(page, "Sources");
  await s.getByRole("heading", { name: "Reddit", level: 1 }).waitFor();
  await s.locator(".dt p .src-pill", { hasText: "You sign in" }).waitFor();
  await s.locator(".src-tl .mk-yc[aria-label='Made by Your Canvas']").waitFor();
  await s.getByRole("button", { name: "Add" }).click();
  await s.getByRole("heading", { name: "Your accounts" }).waitFor();
  await s.getByRole("button", { name: "Add an account" }).click();
  const w = page.getByRole("dialog", { name: "Sign in to Reddit" });
  await w.waitFor();
  assert.deepEqual(door.engine.signInsAsked, [{ source: "reddit", settings: {} }], "Reddit has no settings: straight to its sign-in");
  await w.getByRole("button", { name: "Close window" }).click();
  await w.waitFor({ state: "detached" });
  await page.evaluate(() => void (location.hash = "#/sources"));
  const row = s.getByRole("list", { name: "Sites you're signed in to" }).getByRole("link", { name: /Reddit/ });
  await row.getByText("No account yet.").waitFor();
  assert.equal(await row.getAttribute("href"), "#/sources/source/reddit", "a site with no account opens its page");
  await row.click();
  await s.getByRole("button", { name: "Add an account" }).click();
  await w.waitFor();
  assert.equal(await s.getByRole("textbox", { name: "Your name on the site" }).count(), 0, "no name is asked");
  door.engine.addedBySignIn("u/annadv");
  await w.getByText("You're signed in as u/annadv.").waitFor();
  await w.getByRole("button", { name: "Done" }).click();
  await s.locator(".src-who", { hasText: "u/annadv" }).waitFor();
  assert.deepEqual(problems, []);
});

test("removing a source: one confirmation that names its account, saved password and the widgets that read it, on a canvas or only in the Library; refused while an action runs, said why; after it the widget stays, its task off, and says its source was removed", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.tasks.add(task("storm"));
  door.canvases.addTile({ task: "storm", view: figureView("storm warnings") }, { at: Date.now() - 60_000, run: 1, problem: null, running: false, source: [{ account: "acc-1", source: "webmail", name: "anna@webmail.test" }], ...steps({ n: 1 }) });
  door.logins.set("acc-1", { username: "anna", password: "stand-in-pw-0a1b", savedAt: new Date().toISOString() });
  await page.evaluate(() => void (location.hash = "#/sources/source/webmail"));
  const s = sheet(page, "Sources");
  await s.getByRole("heading", { name: "Webmail", level: 1 }).waitFor();
  await s.getByRole("button", { name: "Remove this source" }).click();
  const ask = page.getByRole("dialog", { name: "Remove Webmail?" });
  await ask.getByText("This also removes your account and its session, and a saved password.").waitFor();
  await ask.getByText("Used by “mail” on Morning, “shop” on Morning, and “storm” in your Library. Each widget stays in place, switched off, with a note that its source was removed.").waitFor();
  assert.equal(await focused(page), "yc-button||Keep it", "Keep it has the focus");
  door.engine.actions[0]!.status = "running";
  await ask.getByRole("button", { name: "Remove", exact: true }).click();
  await ask.getByRole("alert").getByText("An action is running on this account. Remove it once that is done.").waitFor();
  assert.ok(door.engine.packages.some((p) => p.id === "webmail"));
  door.engine.actions[0]!.status = "done";
  await ask.getByRole("button", { name: "Remove", exact: true }).click();
  await s.getByRole("status").getByText("Webmail was removed.").waitFor();
  assert.equal(await hash(page), "#/sources");
  assert.equal(door.tasks.tasks.get("mail")?.on, false, "the widget's task is off");
  assert.equal(door.tasks.tasks.get("storm")?.on, false, "so is the task of the one in the Library");
  assert.notEqual(door.tasks.tasks.get("other")?.on, false, "a widget that does not read it is left alone");
  await page.keyboard.press("Escape");
  const layer = page.locator(".cv-tiles .tile", { hasText: "mails today" }).locator(".tile-trouble");
  await layer.getByText("Source removed").waitFor();
  assert.equal(await layer.getByRole("link", { name: "Sources", exact: true }).getAttribute("href"), "#/sources");
  assert.equal(await layer.getByRole("button").count(), 0);
  assert.deepEqual(problems, []);
});

test("said where you are: the catalogue that could not be fetched, a source withdrawn (its reason, no retry); a read on whose test failed on its account's row; Needs you holds them", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.engine.catalogue.problem = { code: "catalogue unreachable", first: false };
  door.engine.packages.push({ id: "bieb", name: "Bibliotheek Utrecht", kind: "signed-in", category: "tools", settings: { type: "object", properties: {} }, operations: [], withdrawn: "This source broke the site's terms." } as never);
  const day = new Date(Date.now() - 24 * 3600_000).toISOString();
  door.engine.accounts[0]!.session = { state: "signed-in", since: day, evidence: { kind: "sign-in", at: day } };
  const inbox = door.engine.operations.find((o) => o.id === "inbox")!;
  inbox.test = { "acc-1": { at: new Date().toISOString(), outcome: "failed", reason: "incomplete" } };
  door.engine.emit("catalogue changed", {});
  door.engine.emit("source withdrawn", { source: "bieb", reason: "This source broke the site's terms." });
  await page.evaluate(() => void (location.hash = "#/sources/all"));
  const s = sheet(page, "Sources");
  await s.getByText("The list of sources couldn't be refreshed. You see the last one. Your own sources keep working.").waitFor();
  await s.getByRole("link", { name: /^Needs you/ }).click();
  await s.getByRole("heading", { name: "Needs you", level: 1 }).waitFor();
  const withdrawn = s.getByRole("note").filter({ hasText: "Bibliotheek Utrecht was taken off the list by Your Canvas" });
  await withdrawn.getByText("This source broke the site's terms. Nothing is read from it until it returns. Your accounts stay as they are.").waitFor();
  assert.equal(await withdrawn.getByRole("button").count(), 0, "no retry");
  assert.equal(await s.getByRole("link", { name: /^Needs you/ }).locator("small").textContent(), "2", "the withdrawn source and the read");
  assert.equal(await s.getByRole("note").count(), 1, "no card for a read");
  const anna = s.locator(".src-group .src-row");
  await anna.locator(".src-state", { hasText: "A test failed" }).waitFor();
  assert.equal(await anna.count(), 1, "the one account that needs you");
  assert.equal(await anna.locator(".src-sub").textContent(), "anna@webmail.test");
  assert.equal(await anna.locator(".src-when").count(), 0, "the row says its account, its state and the one button it asks for");
  await anna.getByRole("button", { name: "Test it again" }).click();
  const testing = page.getByRole("dialog", { name: "Test “Read the inbox”" });
  await testing.getByRole("button", { name: "Test", exact: true }).click();
  await testing.getByRole("status").getByText("It works.", { exact: false }).waitFor();
  await until(async () => (await anna.count()) === 0);
  assert.deepEqual(door.engine.switches, []);
  await testing.getByRole("button", { name: "Close", exact: true }).first().click();
  await until(async () => (await s.locator(".yc-pg-title").evaluate((el) => el === document.activeElement)));
  assert.deepEqual(problems, []);
});

test("the approval in Dutch: its title, what will be sent, its buttons and its close button in the person's language", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { lang: "nl" });
  const id = door.engine.actions.find((a) => a.status === "pending")!.id;
  await page.evaluate((a) => void (location.hash = `#/approvals/${a}`), id);
  const approve = page.getByRole("dialog", { name: "Dit goedkeuren?" });
  await approve.getByText("Precies wat er verstuurd wordt", { exact: true }).waitFor();
  assert.equal(await approve.evaluate((el) => el.closest("[lang]")!.getAttribute("lang")), "nl");
  for (const term of ["Wat", "Waar", "Tijd over"]) await approve.locator("dt", { hasText: new RegExp(`^${term}$`) }).waitFor();
  await approve.getByText("Goedkeuren verstuurt het één keer, precies zoals hier staat.", { exact: false }).waitFor();
  await approve.getByRole("button", { name: "Goedkeuren", exact: true }).waitFor();
  await approve.getByRole("button", { name: "Sluiten", exact: true }).waitFor();
  await approve.getByRole("button", { name: "Afkeuren", exact: true }).click();
  const done = page.getByRole("dialog", { name: "Klaar" });
  await done.getByText("Afgekeurd. Het wordt niet verstuurd.").waitFor();
  assert.equal(await done.getByRole("button", { name: "Sluiten" }).count(), 2, "the close button and the one under it");
  assert.deepEqual(problems, []);
});

test("Approvals: what waits, Tasks and Earlier on the left with their counts; an approval opens over it and Escape closes the approval first", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await setUp(t);
  await openFromMenu(page, /^Approvals/);
  const s = sheet(page, "Approvals");
  const rail = s.getByRole("navigation", { name: "Approvals" });
  await rail.getByRole("link", { name: /^Waiting for you/ }).waitFor();
  assert.deepEqual(await rail.getByRole("link").allTextContents(), ["Waiting for you1", "Tasks", "Earlier"]);
  await s.getByRole("button", { name: "Look at it" }).click();
  const approve = page.getByRole("dialog", { name: "Approve this?" });
  await approve.waitFor();
  await page.keyboard.press("Escape");
  await approve.waitFor({ state: "detached" });
  assert.equal(await s.isVisible(), true, "the sheet stays under it");
  await rail.getByRole("link", { name: "Earlier" }).click();
  await s.getByRole("heading", { name: "Earlier", level: 1 }).waitFor();
  assert.equal(await hash(page), "#/approvals/earlier");
  await page.evaluate(() => void (location.hash = "#/chat"));
  const dock = page.getByRole("dialog", { name: "Your assistant", exact: true });
  await dock.waitFor();
  await until(async () => (await page.locator(".big-sheet").count()) === 0);
  assert.equal(await page.locator("#cv-dock").getAttribute("inert"), null);
  await dock.getByRole("button", { name: "Close" }).click();
  await s.getByRole("heading", { name: "Earlier", level: 1 }).waitFor();
  assert.equal(await hash(page), "#/approvals/earlier");
  await page.evaluate(() => void (location.hash = "#/chat"));
  await page.locator("#cv-dock.open").waitFor();
  await page.goBack();
  await s.getByRole("heading", { name: "Earlier", level: 1 }).waitFor();
  await page.keyboard.press("Escape");
  await until(async () => (await hash(page)) === "#/");
  await page.evaluate(() => void (location.hash = "#/approvals/earlier"));
  await s.getByRole("heading", { name: "Earlier", level: 1 }).waitFor();
  await page.keyboard.press("Escape");
  await until(async () => (await hash(page)) === "#/" && (await page.locator(".big-sheet").count()) === 0);
  await page.evaluate(() => void (location.hash = "#/chat"));
  await page.locator("#cv-dock.open").waitFor();
  await page.evaluate(() => void (location.hash = "#/sources"));
  await sheet(page, "Sources").getByRole("heading", { name: "Your sources", level: 1 }).waitFor();
  await page.keyboard.press("Escape");
  await until(async () => (await hash(page)) === "#/chat");
  await dock.getByRole("button", { name: "Close" }).click();
  await until(async () => (await hash(page)) === "#/");
  await page.waitForTimeout(300);
  assert.equal(await page.locator(".big-sheet").count(), 0, "the sheet does not open again");
  await page.evaluate(() => void (location.hash = "#/approvals"));
  await s.getByRole("heading", { name: "Waiting for you", level: 1 }).waitFor();
  await page.evaluate(() => void (location.hash = "#/chat"));
  await page.locator("#cv-dock.open").waitFor();
  await page.evaluate(() => void (location.hash = "#/sources"));
  await sheet(page, "Sources").getByRole("heading", { name: "Your sources", level: 1 }).waitFor();
  await page.keyboard.press("Escape");
  await until(async () => (await hash(page)) === "#/chat");
  assert.deepEqual(problems, []);
});

test("Approvals never reads every action ever: the shell asks the last 30 days' actions; Earlier shows what became of them, the newest first", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { door: (d) => {
    const send = d.engine.operations.find((o) => o.id === d.engine.actions[0]!.operation)!;
    (send.input as { properties: Record<string, unknown> }).properties.cc = { type: "string", title: "Copy to" };
  } });
  const ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();
  const first = door.engine.actions[0]!;
  door.engine.actions.push(
    { ...first, id: "act-old", status: "done", askedAt: ago(40) },
    { ...first, id: "act-denied", status: "denied", askedAt: ago(2) },
    { ...first, id: "act-failed", status: "failed", reason: "read-back", reasonInput: "cc", detail: "Step 4: the page will send #cc, which the approved input leaves out (the site filled it in).", askedAt: ago(1) },
    { ...first, id: "act-done", status: "done", askedAt: ago(0.1) },
  );
  door.engine.emit("action pending", { id: "act-1", account: "acc-1", operation: "send" });
  await page.evaluate(() => void (location.hash = "#/approvals/earlier"));
  const s = sheet(page, "Approvals");
  await s.getByRole("heading", { name: "Earlier", level: 1 }).waitFor();
  const rows = s.locator(".yc-sheet-row");
  await until(async () => (await rows.count()) === 3);
  assert.deepEqual(await rows.locator(".yc-sheet-sub").allTextContents(), ["Sent", "Approved, but it failed. “Copy to” on the page didn't match what you approved, so nothing was sent.", "Denied"]);
  const asked = door.engine.seen.filter((r) => r.method === "GET" && new URL(r.url, "http://engine").pathname === "/actions").map((r) => new URL(r.url, "http://engine").searchParams);
  assert.ok(asked.length >= 1);
  assert.ok(asked.every((q) => Date.now() - Date.parse(q.get("since") ?? "") < 31 * 86_400_000), "never every action ever");
  door.engine.actions.splice(1);
  door.engine.emit("action pending", { id: "act-1", account: "acc-1", operation: "send" });
  await s.getByText("Nothing in the last 30 days").waitFor();
  assert.deepEqual(problems, []);
});
