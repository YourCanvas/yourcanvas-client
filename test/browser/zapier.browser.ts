import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";

const ZAPIER = "https://mcp.zapier.test/api/v1/connect";
const NOTE = "In Zapier's Agentic mode one write switch covers every connected app. For a switch per action, choose Managed mode at mcp.zapier.com.";
const COSTS = "Uses tasks from your Zapier plan.";
const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function setUp(t: TestContext, { lang = "en" as "en" | "nl", look = "glass" as "glass" | "paper", ...o }: BrowserContextOptions & { lang?: "en" | "nl"; look?: "glass" | "paper" } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", reducedMotion: "reduce", ...o });
  t.after(() => context.close());
  await context.addInitScript(([lang, look]) => {
    localStorage.setItem("yourcanvas-language", lang!);
    localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: look, tint: "wall" }));
  }, [lang, look]);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  const probed: string[] = [];
  page.on("request", (r) => /\/mcp-servers\/probe|\/mcp\/discover|\/mcp-servers$/.test(r.url()) && r.method() === "POST" && probed.push(r.url()));
  await pairFromLink(page, door.pairingLink());
  return { door, page, problems, probed };
}

const card = (page: Page) => page.locator("article.src-card--mcp", { hasText: "Zapier" });
const overflows = (page: Page) => page.evaluate(() => [...document.querySelectorAll(".sheet-sources .smain *, .mcp-add *")]
  .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > window.innerWidth + 1; })
  .map((el) => `${el.tagName}.${el.className}`).slice(0, 5));

const LISTED = "Zapier runs this server. Your Canvas has not reviewed its tools. Each one asks you first.";

test("Zapier is in Add a source as an official source: Made by YC in its corner, a quiet Via MCP tag at the bottom left, its words and what it costs; its card opens its own page, whose Add opens the app's own Add-a-server screen with its address fixed and a calm Listed line, and nothing is read before Continue", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, probed } = await setUp(t);
  await page.evaluate(() => void (location.hash = "#/sources/all"));
  const zapier = card(page);
  await zapier.waitFor();
  await zapier.getByText("Connects your assistant to thousands of apps through your Zapier account.").waitFor();
  await zapier.getByText(COSTS).waitFor();
  assert.equal(await zapier.locator(".mk-yc").innerText(), "Made by YC");
  assert.equal(await zapier.locator(".mk-yc").getAttribute("aria-label"), "Made by Your Canvas");
  assert.equal(await zapier.locator(".mk-yc").getAttribute("title"), "Made by Your Canvas");
  assert.equal(await zapier.locator(".ft .tag").textContent(), "Via MCP");
  const [box, icon, mark, name, via, button] = await Promise.all(["", ".src-ico", ".mk-yc", ".open", ".via", ".add"].map((sel) => (sel ? zapier.locator(sel) : zapier).boundingBox()));
  assert.ok(Math.abs(icon!.y + icon!.height / 2 - (mark!.y + mark!.height / 2)) <= 2 && name!.y >= icon!.y + icon!.height, "as every card: icon and mark on one row, the name under them");
  assert.ok(box!.x + box!.width - (mark!.x + mark!.width) <= 20, "the mark top right");
  assert.ok(via!.x - box!.x <= 20 && Math.abs(via!.y + via!.height / 2 - (button!.y + button!.height / 2)) <= 2 && via!.y > name!.y, "Via MCP at the bottom left, beside Add");
  assert.equal(await zapier.getByText(NOTE).count(), 0, "the card stays clean");
  await zapier.scrollIntoViewIfNeeded();
  await shot(page, "card-en-1440");
  await page.getByRole("link", { name: /^Tools/ }).first().click();
  await zapier.waitFor();
  await page.getByRole("searchbox").fill("zapier");
  await zapier.waitFor();
  await page.getByRole("searchbox").fill("");

  await zapier.getByRole("link", { name: "Zapier" }).click();
  await until(() => new URL(page.url()).hash === "#/sources/server/zapier");
  const sheet = page.getByRole("dialog", { name: "Sources" });
  await sheet.getByRole("heading", { name: "Zapier", level: 1 }).waitFor();
  await sheet.getByRole("heading", { name: "What it connects" }).waitFor();
  for (const line of ["Connects your assistant to thousands of apps through your Zapier account.", NOTE, COSTS, "Run by Zapier", "Connects at mcp.zapier.test.",
    "Sign-in", "In your browser or with a key.", "Tools not reviewed", "Tools come from Zapier. Each one asks you first."]) await sheet.getByText(line, { exact: true }).waitFor();
  assert.equal(await sheet.locator(".src-page .mk-yc").count(), 1, "Made by Your Canvas after its title");
  assert.equal(await sheet.locator(".src-page .mk-yc").innerText(), "Made by Your Canvas");
  assert.deepEqual(await sheet.locator(".src-page .dh .tag.via").allInnerTexts(), ["Via MCP"]);
  assert.equal(await sheet.getByRole("link", { name: "All sources" }).first().getAttribute("aria-current"), "page");
  assert.doesNotMatch(await sheet.locator(".src-page").innerText(), /[:;]/, "no colon on the page");
  await shot(page, "page-en-1440");

  await sheet.getByRole("button", { name: "Add" }).click();
  const add = page.getByRole("dialog", { name: "Add a server" });
  const address = add.getByRole("textbox", { name: "Address" });
  assert.equal(await address.inputValue(), ZAPIER);
  assert.equal(await address.getAttribute("readonly"), "", "its own address, fixed");
  await add.getByText("The address Zapier gives for its MCP server.").waitFor();
  await add.getByText(NOTE).waitFor();
  await add.getByText(COSTS).waitFor();
  await add.getByText("Listed by Your Canvas", { exact: true }).waitFor();
  await add.getByText(LISTED).waitFor();
  assert.equal(await add.locator(".mcp-callout").count(), 0, "a calm line, not the warning");
  assert.equal(await add.getByText("Not reviewed by Your Canvas").count(), 0);
  assert.equal(await add.getByText("Suggested by your assistant").count(), 0);
  await page.waitForTimeout(500);
  assert.deepEqual(probed, [], "nothing is read before Continue");
  await shot(page, "add-en-1440");
  await add.getByRole("button", { name: "Continue" }).click();
  await add.getByText("Asks to sign in").waitFor();
  assert.ok(probed.length > 0, "Continue reads what the server says");
  assert.equal(await add.getByRole("textbox", { name: "Name" }).inputValue(), "Zapier", "named as the gallery names it");
  await add.getByText(NOTE).waitFor();
  await add.getByRole("radio", { name: /^Sign in on / }).waitFor();
  assert.equal(door.engine.mcp.servers.length, 0, "nothing is added before Add");
  await add.getByRole("button", { name: "Back" }).click();
  await page.keyboard.press("Escape");
  await until(async () => (await page.evaluate(() => document.activeElement?.textContent)) === "Add");
  assert.deepEqual(problems, []);
});

test("once Zapier is added its card says so and opens its page, whose Open in Settings leads to the server; that page says who runs it and that its tools are not reviewed; a key in an address is refused before anything is read", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, probed } = await setUp(t);
  const mcp = door.engine.mcp;
  const s = mcp.add(ZAPIER);
  mcp.keep(s.account, { url: ZAPIER, signedIn: mcp.remotes.find((r) => r.url === ZAPIER)!.issuer });
  mcp.refresh(s.account);
  await page.evaluate(() => void (location.hash = "#/sources/all"));
  await card(page).getByText("Added").waitFor();
  await card(page).getByRole("link", { name: "Zapier" }).click();
  await until(() => new URL(page.url()).hash === "#/sources/server/zapier");
  const sources = page.getByRole("dialog", { name: "Sources" });
  await sources.getByRole("link", { name: "Open in Settings" }).click();
  await until(() => new URL(page.url()).hash === `#/assistant/mcp/${s.account}`);
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.getByText(NOTE).waitFor();
  await settings.getByText("Zapier runs this server. Your Canvas has not reviewed its tools. Turn off any tool the assistant should not use.").waitFor();
  await settings.locator(".mcp-head").getByText("Tools not reviewed", { exact: true }).waitFor();
  assert.equal(await settings.getByText("You added this server yourself.", { exact: false }).count(), 0);
  await shot(page, "server-en-1440");

  await page.evaluate(() => void (location.hash = "#/assistant/mcp"));
  await settings.getByRole("button", { name: "Add a server" }).first().click();
  const add = page.getByRole("dialog", { name: "Add a server" });
  await add.getByText("Not reviewed by Your Canvas").waitFor();
  await add.getByRole("textbox", { name: "Address" }).fill("https://mcp.linear.test/mcp?token=abc123");
  await add.getByRole("button", { name: "Continue" }).click();
  await add.getByText("This address holds a key or password. Give the address without it, and paste the key in the next step.").waitFor();
  await page.waitForTimeout(300);
  assert.deepEqual(probed, [], "the address with a key went nowhere");
  await add.getByRole("textbox", { name: "Address" }).fill(`${ZAPIER}/`);
  await add.getByText(NOTE).waitFor();
  await add.getByText(COSTS).waitFor();
  await add.getByText(LISTED).waitFor();
  assert.deepEqual(problems, []);
});

for (const [lang, look] of [["nl", "paper"], ["en", "glass"]] as const) {
  test(`on a phone at 390 (${lang}, ${look}): Zapier's card, its page, its Add screen and its server page in the person's language, nothing past the edge`, { timeout: 90_000 }, async (t) => {
    const { door, page, problems } = await setUp(t, { lang, look, ...PHONE });
    await page.evaluate(() => void (location.hash = "#/sources/all"));
    const nl = lang === "nl";
    const zapier = card(page);
    await zapier.waitFor();
    await zapier.getByText(nl ? "Gebruikt taken van je Zapier-abonnement." : COSTS).waitFor();
    assert.equal(await zapier.locator(".mk-yc").innerText(), nl ? "Gemaakt door YC" : "Made by YC");
    assert.equal(await zapier.locator(".mk-yc").getAttribute("aria-label"), nl ? "Gemaakt door Your Canvas" : "Made by Your Canvas");
    await zapier.scrollIntoViewIfNeeded();
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(100);
      assert.deepEqual(await overflows(page), [], `nothing past the edge at ${width}`);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await shot(page, `card-phone-${lang}`);

    await page.evaluate(() => void (location.hash = "#/sources/server/zapier"));
    const sheet = page.getByRole("dialog", { name: nl ? "Bronnen" : "Sources" });
    await sheet.getByRole("heading", { name: nl ? "Wat het verbindt" : "What it connects" }).waitFor();
    for (const line of nl ? ["Draait bij Zapier", "Verbindt met mcp.zapier.test.", "Inloggen", "In je browser of met een sleutel.", "Tools niet nagekeken", "De tools komen van Zapier. Elke tool vraagt het je eerst."]
      : ["Run by Zapier", "Tools not reviewed"]) await sheet.getByText(line, { exact: true }).waitFor();
    assert.deepEqual(await sheet.locator(".src-page .dh .tag.via").allInnerTexts(), ["Via MCP"]);
    assert.deepEqual(await overflows(page), []);
    await shot(page, `page-phone-${lang}`);

    await sheet.getByRole("button", { name: nl ? "Toevoegen" : "Add" }).click();
    const add = page.getByRole("dialog", { name: nl ? "Server toevoegen" : "Add a server" });
    await add.getByText(nl ? "In de Agentic-modus van Zapier geldt één schakelaar voor schrijven voor alle gekoppelde apps. Kies Managed-modus op mcp.zapier.com voor een schakelaar per actie." : NOTE).waitFor();
    await add.getByText(nl ? "In de lijst van Your Canvas" : "Listed by Your Canvas", { exact: true }).waitFor();
    await add.getByText(nl ? "Zapier draait deze server. Your Canvas heeft de tools niet nagekeken. Elke tool vraagt het je eerst." : LISTED).waitFor();
    assert.deepEqual(await overflows(page), []);
    await shot(page, `add-phone-${lang}`);
    await page.keyboard.press("Escape");

    const mcp = door.engine.mcp;
    const s = mcp.add(ZAPIER);
    mcp.keep(s.account, { url: ZAPIER, signedIn: mcp.remotes.find((r) => r.url === ZAPIER)!.issuer });
    mcp.refresh(s.account);
    await page.evaluate((account) => void (location.hash = `#/assistant/mcp/${account}`), s.account);
    const settings = page.getByRole("dialog", { name: nl ? "Instellingen" : "Settings" });
    await settings.getByText(nl ? "Zapier draait deze server. Your Canvas heeft de tools niet nagekeken. Zet elke tool uit die de assistent niet mag gebruiken."
      : "Zapier runs this server. Your Canvas has not reviewed its tools. Turn off any tool the assistant should not use.").waitFor();
    await settings.getByText(nl ? "Tools niet nagekeken" : "Tools not reviewed", { exact: true }).waitFor();
    await shot(page, `server-phone-${lang}`);
    assert.deepEqual(problems, []);
  });
}
