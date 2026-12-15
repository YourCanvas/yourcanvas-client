import assert from "node:assert/strict";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions } from "playwright-core";
import { makeShared } from "@yourcanvas/protocol/bundle";
import { packageFiles } from "@yourcanvas/protocol/format";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { shot } from "../support/shots.ts";
import { pairFromLink } from "../support/intro.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

const FIXTURE = path.join(import.meta.dirname, "../fixtures/shared-source");
const SHARED = { name: "club-mail.json", mimeType: "application/json", buffer: makeShared(packageFiles(FIXTURE)) };

function atItsOwnSite(sockets: string[]) {
  const files = new Map(packageFiles(FIXTURE));
  const json = (name: string) => JSON.parse(files.get(name)!.toString("utf8"));
  const source = json("source.json");
  files.set("source.json", Buffer.from(JSON.stringify({
    ...source, origins: [...source.origins, "https://mail.club.test"], login: { url: "https://mail.club.test/login" }, sockets: sockets.map((origin) => ({ origin, path: "/live" })),
  })));
  return { name: "club-mail.json", mimeType: "application/json", buffer: makeShared(files) };
}

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function device(t: TestContext, d: StandInFrontDoor, o: BrowserContextOptions & { lang?: "en" | "nl" } = {}) {
  const { lang = "en", ...options } = o;
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", reducedMotion: "reduce", ...options });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, d.pairingLink());
  await page.evaluate((lang) => {
    localStorage.setItem("yourcanvas-language", lang);
    (localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-widget-menu-told", "seen"));
  }, lang);
  await page.reload();
  return { page, problems };
}

async function standIn(t: TestContext) {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  d.canvases.canvas({ name: "Morning" });
  return d;
}

test("a shared file is shown before it is imported, marked as not reviewed; a file that is no source is refused in words", { timeout: 90_000 }, async (t) => {
  const d = await standIn(t);
  const { page, problems } = await device(t, d);
  await page.evaluate(() => void (location.hash = "#/sources/all"));
  await page.getByRole("button", { name: "Import a shared source" }).click();
  const pick = page.getByRole("dialog", { name: "Import a shared source" });
  await pick.getByText("Someone can share a source as a file. Your Canvas did not review it.").waitFor();
  await shot(page, "k4e-import-en-1440");

  await pick.locator("input[type=file]").setInputFiles({ name: "notes.json", mimeType: "application/json", buffer: Buffer.from("{\"id\": \"notes\"}") });
  await pick.getByText("This is not a source Your Canvas can import.").waitFor();
  await pick.getByText("it is not one source with its id, its format and its files").waitFor();

  await pick.locator("input[type=file]").setInputFiles(SHARED);
  const look = page.getByRole("dialog", { name: "Import Club mail?" });
  await look.getByText("Not reviewed by Your Canvas").waitFor();
  await look.getByText("Your Canvas did not check this source. Import it only if you trust who sent it.").waitFor();
  await look.getByText("It signs in at the address you give as “server” in its own browser. It can read everything that account can see.").waitFor();
  await look.getByText("It can reach").waitFor();
  await look.getByText("List inbox").waitFor();
  await look.getByText("Send a mail").waitFor();
  await look.getByRole("heading", { name: "Each may reach others", level: 4 }).waitFor();
  await look.getByText("Each one asks you first.").waitFor();
  await shot(page, "k4e-import-look-en-1440");
  assert.equal(d.engine.packages.some((p) => p.id === "imported.club-mail"), false, "nothing added while looking");

  await look.getByRole("button", { name: "Import", exact: true }).click();
  await until(() => d.engine.packages.some((p) => p.id === "imported.club-mail"));
  await page.waitForURL(/#\/sources\/source\/imported\.club-mail$/);
  const title = page.locator(".src-page .src-tl");
  await title.getByText("Club mail").waitFor();
  await title.getByText("Not reviewed by Your Canvas").waitFor();
  assert.equal(await title.locator(".mk-yc").count(), 0, "never the team's mark");
  await shot(page, "k4e-imported-page-en-1440");

  await page.evaluate(() => void (location.hash = "#/sources"));
  await page.locator(".src-row", { hasText: "Club mail" }).getByText("Not reviewed by Your Canvas").waitFor();
  assert.deepEqual(problems, []);
});

test("the import card names its WebSockets' hosts and that its actions may reach others; a sign-in site the gallery does not use is warned about in the app's own words, the site outside the warning; a replacement says what it adds", { timeout: 90_000 }, async (t) => {
  const d = await standIn(t);
  const { page, problems } = await device(t, d);
  await page.evaluate(() => void (location.hash = "#/sources/all"));
  await page.getByRole("button", { name: "Import a shared source" }).click();
  await page.getByRole("dialog", { name: "Import a shared source" }).locator("input[type=file]").setInputFiles(atItsOwnSite(["wss://push.club.test"]));
  const look = page.getByRole("dialog", { name: "Import Club mail?" });
  const box = look.locator(".mcp-callout");
  await box.getByText("It signs in at a site no source in the gallery uses. Sign in only if you know the site.").waitFor();
  assert.doesNotMatch((await box.textContent())!, /club/i, "nothing of the maker's inside the warning");
  await look.getByText("It signs in at mail.club.test in its own browser. It can read everything that account can see.", { exact: true }).waitFor();
  assert.deepEqual(await look.locator(".src-reach li").allTextContents(), ["mail.club.test", "the address you give as “server”", "wss://push.club.test"]);
  assert.deepEqual(await look.locator("h4").allTextContents(), ["Each may reach others"], "no one reviewed it: an action that does not say may reach others");
  await shot(page, "trust-import-unknown-site-en-1440");
  await look.getByRole("button", { name: "Import", exact: true }).click();
  await page.waitForURL(/#\/sources\/source\/imported\.club-mail$/);
  await page.locator(".src-page .src-tl").getByText("Club mail").waitFor();

  d.engine.gallerySignIns.set("https://mail.club.test", "Club webmail");
  await page.evaluate(() => void (location.hash = "#/sources/all"));
  await page.getByRole("button", { name: "Import a shared source" }).click();
  await page.getByRole("dialog", { name: "Import a shared source" }).locator("input[type=file]").setInputFiles(atItsOwnSite(["wss://push.club.test", "wss://live.other.test"]));
  await look.getByText("It signs in at mail.club.test in its own browser. It can read everything that account can see. Club webmail from the gallery signs in there too.").waitFor();
  assert.equal(await box.getByText(/no source in the gallery/).count(), 0, "a site the gallery uses: no warning about it");
  const widens = look.locator(".src-widens");
  assert.deepEqual(await widens.locator(".src-reach li").allTextContents(), ["wss://live.other.test"]);
  await shot(page, "trust-import-replace-en-1440");
  assert.deepEqual(problems, []);
});

test("an action of an imported source goes on Without asking only after one more dialog; in Dutch on a phone", { timeout: 90_000 }, async (t) => {
  const d = await standIn(t);
  const { page, problems } = await device(t, d, { lang: "nl", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.evaluate(() => void (location.hash = "#/sources/all"));
  await page.getByRole("button", { name: "Een gedeelde bron importeren" }).click();
  await page.getByRole("dialog", { name: "Een gedeelde bron importeren" }).locator("input[type=file]").setInputFiles(SHARED);
  const look = page.getByRole("dialog", { name: "Club mail importeren?" });
  await look.getByText("Niet nagekeken door Your Canvas").waitFor();
  await shot(page, "k4e-import-look-nl-390");
  await look.getByRole("button", { name: "Importeren", exact: true }).click();
  await page.waitForURL(/#\/sources\/source\/imported\.club-mail$/);
  await shot(page, "k4e-imported-page-nl-390");

  d.engine.accounts.push({ id: "acc-club", source: "imported.club-mail", name: "anna@club.test", settings: { server: "https://mail.club.test" }, addedAt: new Date().toISOString(),
    session: { state: "signed-in", since: new Date().toISOString() } });
  for (const o of d.engine.operations.filter((o) => o.source === "imported.club-mail")) o.on = ["acc-club"];
  d.engine.emit("source updated", { source: "imported.club-mail" });
  await page.evaluate(() => void (location.hash = "#/sources/acc-club"));
  await page.locator(".acct-page .dt").getByText("Niet nagekeken door Your Canvas").waitFor();
  await page.locator(".acct-page .src-read", { hasText: "Send a mail" }).getByRole("link").click();
  const send = page.locator(".src-op-page");
  const mode = send.getByRole("radiogroup", { name: "Voor hij draait" });
  const ask1 = mode.getByRole("radio", { name: "Eerst vragen" });
  const free = mode.getByRole("radio", { name: "Zonder vragen" });
  await mode.waitFor();
  assert.equal(await ask1.isChecked(), true, "on Ask first");

  await free.click();
  const ask = page.getByRole("dialog", { name: "“Send a mail” uitvoeren zonder te vragen?" });
  await ask.getByText("Your Canvas heeft deze bron niet nagekeken. Zonder vragen voert je assistent deze actie uit zonder elke keer je goedkeuring.").waitFor();
  await shot(page, "k4e-free-confirm-nl-390");
  await ask.getByRole("button", { name: "Eerst blijven vragen" }).click();
  await until(() => ask1.isChecked());
  assert.equal(d.engine.switches.some((s) => s.mode === "free"), false, "nothing signed while it asks again");

  await free.click();
  await page.getByRole("dialog", { name: "“Send a mail” uitvoeren zonder te vragen?" }).getByRole("button", { name: "Zonder vragen uitvoeren" }).click();
  await until(() => d.engine.switches.some((s) => s.mode === "free"));
  await until(() => free.isChecked());
  assert.deepEqual(problems, []);
});
