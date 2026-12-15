import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import type { CatalogueServer, Versions } from "@yourcanvas/protocol/contracts/connection-engine";
import { builtClient } from "../support/build.ts";
import { testDir } from "../support/dir.ts";
import { pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const RETURN_ADDRESS = "https://yourcanvas.ai/oauth/return";
const HELP_URL = "https://developers.google.com/workspace/guides/configure-mcp-servers";
const GCAL_URL = "https://calendarmcp.googleapis.test/mcp/v1";

function addGoogleCalendar(d: StandInFrontDoor) {
  const ops = [
    { id: "list_events", title: "List events", effect: "read" as const },
    { id: "create_event", title: "Create event", effect: "action" as const, sendsOut: true as const },
  ];
  const opsNl = [
    { id: "list_events", title: "Afspraken lezen", effect: "read" as const },
    { id: "create_event", title: "Afspraak maken", effect: "action" as const, sendsOut: true as const },
  ];
  d.canvases.canvas({ name: "Morning", wall: { photo: "denali" } });
  d.engine.mcp.remotes.push({
    url: GCAL_URL,
    name: "Google Calendar",
    asks: "sign-in",
    issuer: "https://accounts.google.test",
    needsClient: true,
    tools: [{ name: "list_events", title: "List events", description: "List calendar events.", input: { type: "object", properties: {} }, hints: { readOnly: true } }],
  });
  d.engine.catalogue.servers.push({
    id: "google-calendar",
    name: "Google Calendar",
    category: "work",
    address: GCAL_URL,
    needs: "own-app",
    help: HELP_URL,
    scopes: ["https://www.googleapis.com/auth/calendar.events"],
    words: {
      en: {
        about: "Read, search and manage your Google Calendar events and invitations.",
        note: "Needs your own Google app, set up once.",
      },
      nl: {
        about: "Lees, zoek en beheer je Google Agenda-afspraken en uitnodigingen.",
        note: "Werkt met je eigen Google-app, één keer ingesteld.",
      },
    },
    operations: { en: ops, nl: opsNl },
  } as unknown as CatalogueServer & { words: Record<"en" | "nl", { about: string; note?: string }>; operations: Record<"en" | "nl", typeof ops> });
}

function addTwoVersionOwnApp(d: StandInFrontDoor) {
  const versions: Versions = {
    browser: { about: "Your normal sign-in. Does everything." },
    mcp: {
      about: "Webmail's own server. Much faster reads.",
      limits: "5,000 requests a day.",
      needs: "own-app",
      help: "https://help.webmail.test/own-app",
      url: "https://gmailmcp.googleapis.test/mcp/v1",
      scopes: ["mail.readonly"],
    },
  };
  d.engine.packages[0]!.versions = versions;
  d.engine.catalogue.sources[0]!.pkg.versions = versions;
}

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
    localStorage.setItem("yourcanvas-tour", "seen");
    localStorage.setItem("yourcanvas-widget-menu-told", "seen");
  }, [lang, surface]);
  await page.reload();
  await page.locator("#cv-stage h1").waitFor();
  await page.evaluate(() => document.fonts.ready);
  return { page, problems };
}

const go = (page: Page, hash: string) => page.evaluate((h) => void (location.hash = h), hash);

test("Own-app box on ServerEntryPage and SourcePage, click-to-copy return address (API + fallback), numbered sign-in steps, and custom scrollbars", { timeout: 120_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  addGoogleCalendar(d);
  addTwoVersionOwnApp(d);

  const { page, problems } = await device(t, d, { lang: "en", surface: "glass" });
  await page.evaluate(() => {
    (window as any).__copied = [] as string[];
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          if ((window as any).__refuseClipboard) throw new Error("NotAllowedError");
          (window as any).__copied.push(text);
        },
      },
    });
  });

  await go(page, "#/sources/server/google-calendar");
  const sources = page.getByRole("dialog", { name: "Sources" });
  await sources.getByRole("heading", { name: "Google Calendar", level: 1 }).waitFor();

  const descBullets = await sources.locator(".src-page .box").first().locator("ul li").allInnerTexts();
  assert.deepEqual(descBullets, ["Read, search and manage your Google Calendar events and invitations."], "gallery note moved out of plain bullet list into highlighted box");

  const box = sources.locator(".own-app-box");
  await box.waitFor();
  await box.getByText("Needs your own app").waitFor();
  await box.getByText("Needs your own Google app, set up once.").waitFor();
  assert.equal(await box.getByRole("link", { name: /How to make one/ }).getAttribute("href"), HELP_URL);

  const copyBtn = box.getByRole("button", { name: `Copy return address ${RETURN_ADDRESS}` });
  const copyBox = await copyBtn.boundingBox();
  assert.ok(copyBox && copyBox.height >= 32, `copy button height >= 32px: ${JSON.stringify(copyBox)}`);
  await copyBtn.focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Shift+Tab");
  assert.notEqual(await copyBtn.evaluate((el) => getComputedStyle(el).outlineStyle), "none", "copy button has visible focus");

  await shot(page, "own-app-source-en-1440-glass");

  await copyBtn.click();
  assert.deepEqual(await page.evaluate(() => (window as any).__copied), [RETURN_ADDRESS]);
  await box.getByText("Copied", { exact: true }).waitFor();
  assert.equal(await box.locator('[aria-live="polite"]').innerText(), "Return address copied");

  const scrollStyles = await page.evaluate(() => {
    const srail = document.querySelector(".sheet-sources .srail")!;
    const smain = document.querySelector(".sheet-sources .smain")!;
    const stage = document.querySelector(".cv-stage")!;
    return {
      srailWidth: getComputedStyle(srail).scrollbarWidth,
      srailColor: getComputedStyle(srail).scrollbarColor,
      smainWidth: getComputedStyle(smain).scrollbarWidth,
      stageWidth: getComputedStyle(stage).scrollbarWidth,
    };
  });
  assert.equal(scrollStyles.srailWidth, "thin", "Sources left rail gets thin scrollbar");
  assert.notEqual(scrollStyles.srailColor, "auto", "Sources left rail gets theme scrollbar color");
  assert.equal(scrollStyles.smainWidth, "thin", "Sources main pane gets thin scrollbar");
  assert.equal(scrollStyles.stageWidth, "none", "cv-stage keeps scrollbar hidden");

  await go(page, "#/sources/source/webmail");
  await sources.getByRole("heading", { name: "Webmail", level: 1 }).waitFor();
  const srcBox = sources.locator(".own-app-box");
  await srcBox.getByText("Via MCP needs your own app").waitFor();
  assert.equal(await srcBox.getByRole("link", { name: /How to make one/ }).getAttribute("href"), "https://help.webmail.test/own-app");
  await srcBox.getByRole("button", { name: `Copy return address ${RETURN_ADDRESS}` }).waitFor();

  await go(page, "#/sources/server/google-calendar");
  await sources.getByRole("heading", { name: "Google Calendar", level: 1 }).waitFor();
  await sources.getByRole("button", { name: "Add", exact: true }).click();
  const add = page.getByRole("dialog", { name: "Add a server" });
  await add.getByRole("button", { name: "Continue" }).click();
  const own = add.locator("fieldset.mcp-own");
  await own.waitFor();
  const steps = own.locator(".mcp-own-steps > li");
  assert.equal(await steps.count(), 2, "two numbered steps in own-app sign-in");
  assert.match(await steps.nth(0).innerText(), /Make an app at accounts\.google\.test with this return address\./);
  assert.equal(await steps.nth(0).getByRole("link", { name: "How", exact: true }).getAttribute("href"), HELP_URL);
  assert.match(await steps.nth(1).innerText(), /Paste its Client ID\. Add the secret if it has one\./);
  await steps.nth(1).getByRole("textbox", { name: "Client ID" }).waitFor();
  await steps.nth(1).getByLabel("Secret (optional)").waitFor();
  await own.scrollIntoViewIfNeeded();
  await shot(page, "own-app-signin-steps-en-1440");

  await page.evaluate(() => {
    (window as any).__refuseClipboard = true;
    (window as any).__fallbackCopied = [] as string[];
    const orig = document.execCommand.bind(document);
    document.execCommand = ((cmd: string) => {
      if (cmd === "copy") {
        const active = document.activeElement as HTMLTextAreaElement | null;
        (window as any).__fallbackCopied.push(active?.value ?? "");
        return true;
      }
      return orig(cmd);
    }) as typeof document.execCommand;
  });
  const dialogCopy = steps.nth(0).getByRole("button", { name: `Copy return address ${RETURN_ADDRESS}` });
  await dialogCopy.click();
  assert.deepEqual(await page.evaluate(() => (window as any).__fallbackCopied), [RETURN_ADDRESS], "fallback copied return address inside modal dialog");
  await steps.nth(0).getByText("Copied", { exact: true }).waitFor();
  assert.equal(await steps.nth(0).locator('[aria-live="polite"]').innerText(), "Return address copied");
  assert.deepEqual(problems, []);
});

test("Dutch phone (390x844, paper) + desktop paper scrollbar: own-app box, numbered steps, copy button >= 44px", { timeout: 120_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  addGoogleCalendar(d);

  const desktop = await device(t, d, { lang: "nl", surface: "paper", viewport: { width: 1440, height: 900 } });
  await go(desktop.page, "#/sources/all");
  const dSources = desktop.page.getByRole("dialog", { name: "Bronnen" });
  await dSources.waitFor();
  await shot(desktop.page, "sources-rail-scrollbar-paper-1440");
  assert.deepEqual(desktop.problems, []);

  const { page, problems } = await device(t, d, { lang: "nl", surface: "paper", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await go(page, "#/sources/server/google-calendar");
  const sources = page.getByRole("dialog", { name: "Bronnen" });
  await sources.getByRole("heading", { name: "Google Calendar", level: 1 }).waitFor();

  const box = sources.locator(".own-app-box");
  await box.getByText("Eigen app nodig").waitFor();
  await box.getByText("Werkt met je eigen Google-app, één keer ingesteld.").waitFor();
  const copyBtn = box.getByRole("button", { name: `Terugkeeradres kopiëren ${RETURN_ADDRESS}` });
  const cBox = await copyBtn.boundingBox();
  assert.ok(cBox && cBox.height >= 44, `phone copy target >= 44px: ${JSON.stringify(cBox)}`);
  assert.ok(cBox.x + cBox.width <= 390, "copy button fits within 390px phone viewport");
  await shot(page, "own-app-source-nl-390-paper");

  await sources.getByRole("button", { name: "Toevoegen" }).click();
  const add = page.getByRole("dialog", { name: "Server toevoegen" });
  await add.getByRole("button", { name: "Verder" }).click();
  const own = add.locator("fieldset.mcp-own");
  await own.waitFor();
  const steps = own.locator(".mcp-own-steps > li");
  assert.equal(await steps.count(), 2);
  assert.match(await steps.nth(0).innerText(), /Maak een app bij accounts\.google\.test met dit terugkeeradres\./);
  assert.match(await steps.nth(1).innerText(), /Plak de Client-ID\. Voeg het geheim toe als het er een heeft\./);
  await own.scrollIntoViewIfNeeded();
  await shot(page, "own-app-signin-steps-nl-390");
  assert.deepEqual(problems, []);
});
