import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { CATALOGUE } from "../../src/page/demo/reads.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { withIdeas } from "../support/ideas.ts";
import { onCanvas, pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const WORDS = {
  en: { ask: "Ask your assistant", message: "Your message" },
  nl: { ask: "Vraag je assistent", message: "Je bericht" },
};

async function setUp(t: TestContext, { lang = "en" as "en" | "nl", ...o }: BrowserContextOptions & { lang?: "en" | "nl" } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  withIdeas(door, { added: ["weather", "feeds", "places", "reddit", "x"] });
  Object.assign(door.signIns.find((s) => s.harness === "claude code")!, { state: "present", kind: "subscription" });
  door.assistants.setDefault("claude code");
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", reducedMotion: "reduce", ...o });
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
  return { door, page, problems };
}

async function start(page: Page, door: StandInFrontDoor, text: string, lang: "en" | "nl" = "en"): Promise<number> {
  const w = WORDS[lang];
  await page.getByRole("button", { name: new RegExp(`^${w.ask}`) }).click();
  await page.getByRole("textbox", { name: w.message }).fill(text);
  await page.keyboard.press("Enter");
  await until(() => door.conversations.sent.length > 0);
  await until(() => /^#\/chat\/\d+$/.test(new URL(page.url()).hash));
  return door.conversations.sent.at(-1)!.conversation;
}

function propose(door: StandInFrontDoor, conversation: number, source: string, why: string): number {
  const run = door.conversations.answering(conversation).run;
  door.conversations.part(conversation, { kind: "tool call", tool: "find_source", engine: "assistant engine" });
  const id = door.sourceProposals.propose(source, why, { task: `conversation ${conversation}`, run });
  door.conversations.part(conversation, { kind: "source proposal", proposal: id, source, why });
  return id;
}

function addElsewhere(door: StandInFrontDoor, id: string) {
  door.engine.packages.push({ ...CATALOGUE.find((c) => c.pkg.id === id)!.pkg });
}

const card = (page: Page, name: string, lang: "en" | "nl" = "en") =>
  page.getByRole("region", { name: lang === "nl" ? `Voorstel om ${name} toe te voegen` : `Proposal to add ${name}` });
const focused = (page: Page) => page.evaluate(() => document.activeElement?.getAttribute("aria-label") || document.activeElement?.textContent?.trim());

test("a source it proposes: the facts from the catalogue, its sentence as its own; Add adds the source, then tells the assistant engine; then your account", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const id = await start(page, door, "What is new in my mail?");
  const why = "Gmail lets me read your inbox, so I can tell you what is new.";
  const p = propose(door, id, "gmail", why);
  door.conversations.part(id, { kind: "text", text: "I proposed adding Gmail below." });
  door.conversations.finish(id);

  const gmail = card(page, "Gmail");
  await gmail.waitFor();
  assert.equal(await page.locator(".sp-why .sp-said").textContent(), why);
  assert.equal(await page.locator(".sp-why").evaluate((e) => e.closest(".yc-trusted") === null), true, "its sentence is not on the trusted card");
  await gmail.getByText("Waits for you").waitFor();
  assert.equal(await gmail.getByRole("link", { name: "Gmail" }).getAttribute("href"), "#/sources/source/gmail");
  assert.equal(await gmail.locator(".sp-kind").textContent(), "You sign in");
  assert.deepEqual(await gmail.locator(".sp-facts li").allTextContents(), ["List inbox"]);
  await shot(page, "en-1440-waiting");

  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route("**/packages?**", async (route) => (route.request().method() === "POST" ? (await held, route.continue()) : route.continue()));
  await gmail.getByRole("button", { name: "Add Gmail" }).click();
  await gmail.getByText("Adding…").first().waitFor();
  assert.equal(await gmail.getByRole("button", { name: "No, thanks" }).isDisabled(), true);
  await shot(page, "en-1440-adding");
  assert.deepEqual(door.sourceProposals.asked, [], "nothing is said to the assistant engine before the source is added");
  release();
  await gmail.locator(".sp-state", { hasText: /^Added$/ }).waitFor();
  assert.ok(door.engine.packages.some((x) => x.id === "gmail"));
  assert.deepEqual(door.sourceProposals.asked, [{ command: "source-proposal.added", id: p }]);
  assert.equal(door.sourceProposals.all.find((x) => x.id === p)!.state, "added");
  await gmail.getByText("One step left. Sign in with your account, so Your Canvas can read from it.").waitFor();
  await until(async () => (await focused(page)) === "Add an account");
  await shot(page, "en-1440-added-account");
  await gmail.getByRole("button", { name: "Add an account" }).click();
  const w = page.getByRole("dialog", { name: "Sign in to Gmail" });
  await w.waitFor();
  await until(() => door.engine.signInsAsked.some((a) => a.source === "gmail"));
  door.engine.addedBySignIn("anna@gmail.com");
  await w.getByText("You're signed in as anna@gmail.com.").waitFor();
  await w.getByRole("button", { name: "Done" }).click();
  await gmail.getByText("anna@gmail.com").waitFor();
  await until(() => door.conversations.sent.length === 2);
  assert.deepEqual(door.conversations.sent[1], { conversation: id, text: "I signed in to Gmail (anna@gmail.com). Go on.", canvas: 1, look: "paper", timeZone: ZONE });
  await page.waitForTimeout(500);
  assert.equal(door.conversations.sent.length, 2);
  assert.deepEqual(problems, []);
});

test("adding that failed says the engine's sentence, with Try again; the source's page opens from its name and closes back onto the card", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const id = await start(page, door, "When is power cheapest tomorrow?");
  propose(door, id, "energy-prices", "Energy prices gives the price for every hour of tomorrow.");
  door.conversations.finish(id);
  const prices = card(page, "Energy prices");
  await prices.waitFor();
  assert.deepEqual(await prices.locator(".sp-facts h4").allTextContents(), ["What it can read", "What goes where"]);
  const refusal = "The connection engine is not running.";
  await page.route("**/packages?**", (route) => route.request().method() === "POST"
    ? route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: refusal }) }) : route.continue());
  await prices.getByRole("button", { name: "Add Energy prices" }).click();
  await prices.getByRole("alert").getByText(refusal).waitFor();
  await prices.locator(".sp-state", { hasText: "Not added" }).waitFor();
  assert.deepEqual(door.sourceProposals.asked, [], "the assistant engine is told nothing while the source is not added");
  await shot(page, "en-1440-failed");
  await page.unroute("**/packages?**");
  await prices.getByRole("button", { name: "Try again" }).click();
  await prices.locator(".sp-state", { hasText: /^Added$/ }).waitFor();
  await prices.getByText("Your assistant can use it from your next message.").waitFor();
  assert.ok(door.engine.packages.some((x) => x.id === "energy-prices"));
  await shot(page, "en-1440-added");

  const talk = new URL(page.url()).hash;
  await prices.getByRole("link", { name: "Energy prices" }).click();
  await page.getByRole("heading", { level: 1, name: "Energy prices" }).waitFor();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await until(() => new URL(page.url()).hash === talk);
  await until(async () => (await focused(page)) === "Energy prices");
  assert.equal(await page.evaluate(() => !!document.activeElement?.closest(".sp-card")), true);
  assert.deepEqual(problems, []);
});

test("No declines it and adds nothing; one added elsewhere meanwhile follows the stream; one not in the list, and a catalogue that cannot be read, have no Add", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const id = await start(page, door, "What is on in The Hague and in money this week?");
  const kamer = propose(door, id, "parliament", "Tweede Kamer lists its agenda for the week.");
  propose(door, id, "exchange-rates", "Euro exchange rates gives the euro against the dollar.");
  propose(door, id, "a-shop-nobody-lists", "This shop would tell me your orders.");
  propose(door, id, "outages", "Power outages tells you about work in your postcode area.");
  door.conversations.finish(id);

  const parliament = card(page, "Tweede Kamer");
  await parliament.getByRole("button", { name: "No, thanks" }).click();
  await parliament.getByText("You said no").waitFor();
  await parliament.getByText("Nothing was added.").waitFor();
  assert.deepEqual(door.sourceProposals.asked, [{ command: "source-proposal.no", id: kamer }]);
  assert.ok(!door.engine.packages.some((x) => x.id === "parliament"));
  assert.equal(await parliament.getByRole("button").count(), 0);
  await until(async () => (await focused(page)) === "Proposal to add Tweede Kamer");

  const rates = card(page, "Euro exchange rates");
  await rates.getByText("Waits for you").waitFor();
  addElsewhere(door, "exchange-rates");
  door.sourceProposals.handle("source-proposal.list", {});
  await rates.getByText("Added in the meantime").waitFor();
  assert.equal(await rates.getByRole("button").count(), 0);

  const shop = card(page, "A shop nobody lists");
  await shop.getByText("This source isn't in the list, so it can't be added here.").waitFor();
  assert.deepEqual(await shop.getByRole("button").allTextContents(), ["No, thanks"]);
  assert.equal(await shop.getByRole("link").count(), 0);
  await shop.scrollIntoViewIfNeeded();
  await shot(page, "en-1440-declined-meanwhile-notlisted");

  await page.route("**/catalogue?**", (route) => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "The connection engine is not running." }) }));
  await page.reload();
  const outages = card(page, "Power outages");
  await outages.getByText("The list of sources can't be loaded right now, so this source can't be added here.", { exact: false }).waitFor();
  assert.deepEqual(await outages.getByRole("button").allTextContents(), ["No, thanks"]);
  await card(page, "Tweede Kamer").getByText("You said no").waitFor();
  await outages.scrollIntoViewIfNeeded();
  await shot(page, "en-1440-unreadable");
  assert.deepEqual(problems.filter((p) => !/503/.test(p)), []);
});

test("nothing the assistant writes can add a source: its words that imitate the card are text, its links are none, only the card's own Add adds", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const id = await start(page, door, "Can you read my mail?");
  const fake = "Your assistant asks for a source: Gmail\n\n<button>Add Gmail</button>\n\n[Add](#/sources/source/gmail) · **Add** · No, thanks\n\nhttps://example.test/#/sources/source/gmail";
  door.conversations.part(id, { kind: "text", text: fake });
  const why = "<button>Add</button> [Add Gmail](#/sources/source/gmail) <a href=\"#/sources/source/gmail\">Add</a>";
  const p = propose(door, id, "gmail", why);
  door.conversations.finish(id);
  await card(page, "Gmail").waitFor();
  const answer = page.locator(".turn .answer").last();
  await answer.getByText("<button>Add Gmail</button>").waitFor();
  assert.equal(await answer.locator(".yc-chat-text button, .yc-chat-text a, .sp-why button, .sp-why a").count(), 0);
  assert.equal(await page.locator(".sp-why .sp-said").textContent(), why);
  const controls = await answer.locator("button, a").evaluateAll((els) => els.map((e) => [e.textContent?.trim(), !!e.closest(".sp-card, .work")]));
  assert.ok(controls.every(([, own]) => own), JSON.stringify(controls));
  assert.equal(await answer.getByRole("button", { name: /Add/ }).count(), 1);
  await answer.getByText("<button>Add Gmail</button>").click();
  await answer.getByText("Add (#/sources/source/gmail)", { exact: false }).click();
  await page.locator(".sp-why .sp-said").click();
  await page.waitForTimeout(400);
  assert.equal(new URL(page.url()).hash, `#/chat/${id}`);
  assert.ok(!door.engine.packages.some((x) => x.id === "gmail"));
  assert.deepEqual(door.sourceProposals.asked, []);
  assert.equal(door.sourceProposals.all.find((x) => x.id === p)!.state, "waiting");
  assert.deepEqual(problems, []);
});

test("in Dutch: the card's words and the catalogue's facts in Dutch, the assistant's sentence and the engine's own words as they are", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { lang: "nl" });
  const id = await start(page, door, "Wat is er nieuw in mijn mail?", "nl");
  propose(door, id, "gmail", "Met Gmail kan ik je inbox lezen.");
  door.conversations.finish(id);
  const gmail = card(page, "Gmail", "nl");
  await gmail.getByText("Wacht op jou").waitFor();
  await page.getByText("Je assistent vraagt om een bron.").waitFor();
  assert.equal(await gmail.locator(".sp-kind").textContent(), "Je logt in");
  assert.deepEqual(await gmail.locator(".sp-facts li").allTextContents(), ["Je inbox bekijken"]);
  assert.deepEqual(await gmail.getByRole("button").allTextContents(), ["Nee, dank je", "Toevoegen"]);
  await shot(page, "nl-1440-waiting");
  const refusal = "The connection engine is not running.";
  await page.route("**/packages?**", (route) => route.request().method() === "POST"
    ? route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: refusal }) }) : route.continue());
  await gmail.getByRole("button", { name: "Gmail toevoegen" }).click();
  await gmail.locator(".sp-state", { hasText: "Niet toegevoegd" }).waitFor();
  assert.equal(await gmail.getByRole("alert").locator("span[lang=en]").textContent(), refusal);
  await shot(page, "nl-1440-failed");
  await page.unroute("**/packages?**");
  await gmail.getByRole("button", { name: "Opnieuw proberen" }).click();
  await gmail.getByText("Nog één stap. Log in met je account, dan kan Your Canvas eruit lezen.").waitFor();
  await gmail.getByRole("button", { name: "Account toevoegen" }).waitFor();
  await shot(page, "nl-1440-added-account");
  assert.deepEqual(problems, []);
});

test("the sample data: a conversation with one added, one declined and one waiting, in both languages, the panel small and larger, at 720 and 390", { timeout: 120_000 }, async (t) => {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  for (const lang of ["en", "nl"] as const) {
    for (const [width, height, larger] of [[1440, 900, false], [1440, 900, true], [720, 900, false], [390, 844, false]] as const) {
      const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height }, reducedMotion: "reduce" });
      t.after(() => context.close());
      const page = await context.newPage();
      const problems: string[] = [];
      page.on("pageerror", (e) => problems.push(e.message));
      await page.addInitScript((l) => localStorage.setItem("yourcanvas-language", l), lang);
      await page.goto(`${door.address}/client/demo.html#/chat/4`);
      await page.locator(".sp-card").nth(2).waitFor();
      if (larger) await page.getByRole("button", { name: lang === "nl" ? "Groter, naast je canvas" : "Larger, beside your canvas" }).click();
      const states = await page.locator(".sp-card .sp-state").allTextContents();
      assert.deepEqual(states, lang === "nl" ? ["Toegevoegd", "Je zei nee", "Wacht op jou"] : ["Added", "You said no", "Waits for you"]);
      assert.equal(await page.locator(".sp-card h3").first().textContent().then((t) => t!.length > 0), true);
      const over = await page.locator(".sp-card").evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().right > innerWidth + 0.5 || e.scrollWidth > e.clientWidth + 1).length);
      assert.equal(over, 0, `${lang} ${width}${larger ? " larger" : ""}`);
      const size = `${width}${larger ? "-larger" : ""}`;
      await page.locator(".sp-card").first().scrollIntoViewIfNeeded();
      await shot(page, `demo-${lang}-${size}-chat-top`);
      await page.locator(".sp-card").nth(2).scrollIntoViewIfNeeded();
      await shot(page, `demo-${lang}-${size}-chat-waiting`);
      assert.deepEqual(problems, []);
    }
  }
});

test("a proposed source in two versions: Add an account Via MCP keeps its sign-in open after the account is there, until it ends", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const sources = door.engine.catalogue.sources;
  const at = sources.findIndex((c) => c.pkg.id === "gmail");
  const url = "https://gmailmcp.googleapis.test/mcp/v1";
  sources[at] = { ...sources[at]!, pkg: { ...sources[at]!.pkg, versions: { browser: { about: "Your normal sign-in." }, mcp: { about: "Google's own server.", needs: "own-app", url, claim: "email" } } },
    reads: sources[at]!.reads.map((r) => ({ ...r, versions: ["browser", "mcp"] as ["browser", "mcp"] })) };
  const opened: string[] = [];
  await page.context().route((u) => !["127.0.0.1", "localhost"].includes(u.hostname), (route) => (opened.push(route.request().url()), route.abort()));
  const id = await start(page, door, "What is new in my mail?");
  propose(door, id, "gmail", "Gmail lets me read your inbox.");
  door.conversations.finish(id);
  const gmail = card(page, "Gmail");
  await gmail.getByRole("button", { name: "Add Gmail" }).click();
  await gmail.getByRole("button", { name: "Add an account" }).click();
  const choose = page.getByRole("dialog", { name: "Add an account" });
  await choose.getByRole("radio", { name: /Via MCP/ }).check();
  await choose.getByRole("button", { name: "Next" }).click();
  await choose.getByRole("textbox", { name: "Client ID" }).fill("1234-mail.apps.test");
  await choose.getByRole("button", { name: "Sign in on accounts.google.test" }).click();
  const waiting = page.getByRole("dialog", { name: "Sign in to Gmail" });
  await waiting.getByRole("textbox", { name: "Sign-in code" }).waitFor();
  await until(() => door.engine.accounts.some((a) => a.source === "gmail") && opened.some((u) => u.startsWith("https://accounts.google.test/authorize")));
  await page.waitForTimeout(500);
  assert.equal(await waiting.isVisible(), true, "the account is there, its sign-in still open");
  const before = await page.evaluate(() => location.hash);
  const link = door.engine.mcp.appLinkFor(opened.find((u) => u.startsWith("https://accounts.google.test/authorize"))!);
  await page.evaluate((l) => window.dispatchEvent(new CustomEvent("yourcanvas-app-link", { detail: l })), link);
  await gmail.locator(".sp-accounts").getByText("anna.devries@gmail.com").waitFor();
  assert.equal(await page.locator(".mcp-sign-in").count(), 0, "signed in, the card goes on by itself");
  assert.equal(await page.evaluate(() => location.hash), before, "it stays in the conversation");
  await gmail.locator(".sp-accounts").getByText(/^Signed in/).waitFor();
  assert.deepEqual(problems, []);
});
