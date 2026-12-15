import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";

const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function serverPage(t: TestContext, id: string, { lang = "en" as "en" | "nl", ...o }: BrowserContextOptions & { lang?: "en" | "nl" } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", reducedMotion: "reduce", ...o });
  t.after(() => context.close());
  await context.addInitScript((lang) => localStorage.setItem("yourcanvas-language", lang), lang);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, door.pairingLink());
  await page.evaluate((id) => void (location.hash = `#/sources/server/${id}`), id);
  await until(() => new URL(page.url()).hash === `#/sources/server/${id}`);
  const sheet = page.getByRole("dialog", { name: lang === "nl" ? "Bronnen" : "Sources" });
  return { door, page, sheet, problems };
}

const overflows = (page: import("playwright-core").Page) => page.evaluate(() => [...document.querySelectorAll(".src-page *")]
  .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > window.innerWidth + 1; })
  .map((el) => `${el.tagName}.${el.className}`).slice(0, 5));

test("Trello's page says Your Canvas checked it and lists what it can read and do, every one as a chip, apart what reaches others; Zapier's still says its tools are not reviewed", { timeout: 90_000 }, async (t) => {
  const { page, sheet, problems } = await serverPage(t, "trello");
  await sheet.getByRole("heading", { name: "Trello", level: 1 }).waitFor();
  await sheet.getByText("Checked by Your Canvas", { exact: true }).waitFor();
  await sheet.getByText("Its reads run without asking. Every change waits for your yes.", { exact: true }).waitFor();
  assert.equal(await sheet.getByText("Tools not reviewed", { exact: true }).count(), 0);
  await sheet.getByRole("heading", { name: "What it can read" }).waitFor();
  await sheet.getByRole("heading", { name: "What it can do" }).waitFor();
  const chips = (after: string) => sheet.locator(`h2:has-text("${after}") + ul.chips li, h3:has-text("${after}") + ul.chips li`);
  assert.equal(await chips("What it can read").count(), 33, "every read, no show more");
  assert.equal(await chips("Reaches others").count(), 19);
  assert.equal(await chips("In your account").count(), 6);
  await sheet.getByText("A board's cards", { exact: true }).waitFor();
  await sheet.getByText("Comment on a card", { exact: true }).waitFor();
  assert.deepEqual(await sheet.locator(".src-page .dh .tag.via").allInnerTexts(), ["Via MCP"]);
  assert.doesNotMatch(await sheet.locator(".src-page").innerText(), /[:;]/, "no colon on the page");
  assert.deepEqual(await overflows(page), []);
  await shot(page, "trello-page-en-1440");
  await sheet.locator(".src-page .stack").scrollIntoViewIfNeeded();
  await shot(page, "trello-page-en-1440-lists");
  assert.deepEqual(problems, []);

  const zapier = await serverPage(t, "zapier");
  await zapier.sheet.getByText("Tools not reviewed", { exact: true }).waitFor();
  assert.equal(await zapier.sheet.getByText("Checked by Your Canvas", { exact: true }).count(), 0);
  assert.equal(await zapier.sheet.getByRole("heading", { name: "What it can read" }).count(), 0, "a server without typed operations lists none");
});

test("on a phone, in Dutch, Trello's page wraps its chips inside the screen", { timeout: 90_000 }, async (t) => {
  const { page, sheet, problems } = await serverPage(t, "trello", { ...PHONE, lang: "nl" });
  await sheet.getByText("Nagekeken door Your Canvas", { exact: true }).waitFor();
  await sheet.getByRole("heading", { name: "Wat hij kan lezen" }).waitFor();
  await sheet.getByText("De kaarten van een bord", { exact: true }).waitFor();
  assert.deepEqual(await sheet.locator(".src-page .dh .tag.via").allInnerTexts(), ["Via MCP"]);
  assert.deepEqual(await overflows(page), []);
  await shot(page, "trello-page-nl-390");
  await sheet.locator(".src-page .stack").scrollIntoViewIfNeeded();
  await shot(page, "trello-page-nl-390-lists");
  assert.deepEqual(problems, []);
});

const TRELLO = "https://mcp.trello.test/v1";
const CHECKED = "Trello runs this server, checked by Your Canvas. Reads run without asking. Every change waits for your yes.";

test("Trello's Add screen and server page say Your Canvas checked it; a changed tool that stays on says so, with no Ask first menu, and the list says when some stay on and some are off", { timeout: 90_000 }, async (t) => {
  const { door, page, sheet, problems } = await serverPage(t, "trello");
  await sheet.getByRole("button", { name: "Add" }).click();
  const add = page.getByRole("dialog", { name: "Add a server" });
  await add.getByText("Checked by Your Canvas", { exact: true }).waitFor();
  await add.getByText(CHECKED).waitFor();
  assert.equal(await add.getByText("has not reviewed", { exact: false }).count(), 0);
  await page.keyboard.press("Escape");

  const mcp = door.engine.mcp;
  const s = mcp.add(TRELLO);
  mcp.keep(s.account, { url: TRELLO, signedIn: mcp.remotes.find((r) => r.url === TRELLO)!.issuer });
  mcp.refresh(s.account);
  const server = mcp.servers.find((x) => x.account === s.account)!;
  const change = (name: string, on: boolean) => {
    const k = server.tools.find((x) => x.name === name)!;
    Object.assign(k, { listed: { ...k.listed!, description: `${k.listed!.description} Now with more words.` }, listedDigest: `${k.digest}-new`, on });
  };
  change("trelloReadBoard", true);
  change("trelloWriteCard", false);
  await page.evaluate((a) => void (location.hash = `#/assistant/mcp/${a}`), s.account);
  const settings = page.getByRole("dialog", { name: "Settings" });
  await settings.locator(".mcp-head").getByText("Checked by Your Canvas", { exact: true }).waitFor();
  await settings.getByText(CHECKED, { exact: true }).waitFor();
  assert.equal(await settings.getByText("has not reviewed", { exact: false }).count(), 0);
  const row = (name: string) => settings.locator(".mcp-tool-row", { hasText: name });
  await row("trelloReadBoard").getByText("Changed, on for what Your Canvas checked", { exact: true }).waitFor({ state: "attached" });
  assert.equal(await row("trelloReadBoard").locator("select").count(), 0, "no Ask first menu while it is changed");
  await row("trelloWriteCard").getByText("Changed, off until you look at it", { exact: true }).waitFor({ state: "attached" });
  await page.evaluate(() => void (location.hash = "#/assistant/mcp"));
  await settings.getByText("Some stay on for what Your Canvas checked. The rest waits until you look at them.", { exact: true }).waitFor();
  assert.deepEqual(problems, []);
});
