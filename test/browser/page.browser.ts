import assert from "node:assert/strict";
import { createHash, X509Certificate } from "node:crypto";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import { canonical } from "@yourcanvas/protocol/canonical";
import type { Session } from "@yourcanvas/protocol/contracts/connection-engine";
import { pairProgram } from "../../src/program/paired.ts";
import { STAND_IN_ICONS } from "../../src/page/demo/reads.ts";
import { serveClient } from "../../src/program/serve.ts";
import { builtClient } from "../support/build.ts";
import { introDone, onCanvas, openUnderSettings, pairFromLink } from "../support/intro.ts";
import { testDir, until } from "../support/dir.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";
import { Refusal } from "../stand-ins/connection-engine.ts";

const SOLID = "rgb(22, 26, 36)";

const MOCK_NOTIFICATIONS = `
  window.notices = { asked: 0, shown: [] };
  class MockNotification {
    // Kept across a reload, as a browser keeps it.
    static permission = sessionStorage.getItem("mock-permission") ?? "default";
    static async requestPermission() { window.notices.asked++; sessionStorage.setItem("mock-permission", "granted"); MockNotification.permission = "granted"; return "granted"; }
    constructor(title, options) { this.title = title; this.body = options.body; this.tag = options.tag; window.notices.shown.push(this); }
    close() {}
  }
  window.Notification = MockNotification;
  document.hasFocus = () => false;
`;
type Notices = { asked: number; shown: { title: string; body: string; tag: string; onclick(): void }[] };
const notices = (page: Page) => page.evaluate(() => {
  const n = (window as unknown as { notices: Notices }).notices;
  return { asked: n.asked, shown: n.shown.map(({ title, body, tag }) => ({ title, body, tag })) };
});

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function pageIn(t: TestContext, o: { ignoreHTTPSErrors?: boolean; notifications?: boolean } = {}) {
  const context = await browser.newContext({ ignoreHTTPSErrors: o.ignoreHTTPSErrors ?? false, viewport: { width: 1440, height: 900 }, colorScheme: "dark" });
  t.after(() => context.close());
  if (o.notifications) await context.addInitScript(MOCK_NOTIFICATIONS);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  return { page, problems };
}

async function approveFromApprovals(page: Page, door: StandInFrontDoor) {
  if (await page.locator(".big-sheet").count()) await page.keyboard.press("Escape");
  const approvals = page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: /^Approvals/ });
  await until(async () => (await approvals.getAttribute("aria-label")) === "Approvals: An action is waiting for your approval");
  await approvals.click();
  await page.getByRole("button", { name: "Look at it" }).click();
  const dialog = page.getByRole("dialog", { name: "Approve this?" });
  await dialog.getByText("bert@webmail.test").waitFor();
  await dialog.getByText("See you at ten.").waitFor();
  await dialog.getByText("Send an email", { exact: true }).waitFor();
  assert.deepEqual(await dialog.locator(".sent-fields dt").allTextContents(), ["To", "Subject", "Body"], "in the operation's order, each key in words");
  assert.equal(await dialog.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID);
  await dialog.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByText("Approved. It is being sent now, once.").waitFor();
  await until(() => door.engine.actions[0]!.approvedBy !== null);
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  return door.engine.actions[0]!.approvedBy;
}

test("in a browser: the link pairs, the key stays in the browser unexportable, plain words for an engine that is down, an approval", { timeout: 60_000 }, async (t) => {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir, { client: await builtClient() });
  t.after(() => door.close());
  const { page, problems } = await pageIn(t, { ignoreHTTPSErrors: true });
  await pairFromLink(page, door.pairingLink());
  assert.doesNotMatch(page.url(), /code=|certificate=/, "the code leaves the address bar");
  await page.getByRole("link", { name: "The assistant isn't running right now" }).click();
  const home = page.locator(".home-part");
  await home.locator(".home-row .s-chip").getByText("Not everything runs", { exact: true }).waitFor();
  await home.getByRole("region", { name: "Devices" }).getByText("This browser", { exact: true }).waitFor();
  const engines = home.getByRole("link", { name: /^Engines/ });
  await engines.locator(".s-sub.wrong").getByText(/n't answer\.$/).waitFor();
  await engines.click();
  await page.locator(".engines-part .s-row", { hasText: "Assistant" }).locator(".s-sub.wrong").getByText(/· Last stop\. It exited with code 1\.$/).waitFor();
  const kept = await page.evaluate(() => new Promise<{ extractable: boolean; type: string }>((resolve) => {
    indexedDB.open("yourcanvas-client").onsuccess = (e) => {
      const db = (e.target as IDBOpenDBRequest).result;
      const get = db.transaction("device").objectStore("device").get("this");
      get.onsuccess = () => resolve({ extractable: get.result.pair.privateKey.extractable, type: get.result.pair.privateKey.algorithm.name });
    };
  }));
  assert.deepEqual(kept, { extractable: false, type: "Ed25519" });
  const device = door.devices[0]!;
  assert.equal(device.addedBy, "host");

  await page.goto(`${door.address}/#/sources`);
  await page.getByText("anna@webmail.test").first().waitFor();
  assert.ok(door.engine.seen.some((s) => s.url.startsWith("/accounts?language=") && s.device === device.id), "signed in the browser");
  assert.equal(await approveFromApprovals(page, door), device.id);
  assert.equal(door.devices.length, 1, "opened again, it is still this device");

  door.revoke(device.id);
  await page.goto(door.pairingLink());
  await until(() => door.devices.length === 2);
  await page.getByRole("heading", { name: "Your own interface to the internet." }).waitFor();
  assert.deepEqual(problems, []);
});

test("in a browser: a harness signs in on a trusted surface, a closed one is cancelled, and a refused one shows at home", { timeout: 60_000 }, async (t) => {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir, { client: await builtClient() });
  t.after(() => door.close());
  const { page, problems } = await pageIn(t, { ignoreHTTPSErrors: true });
  await page.clock.install();
  await pairFromLink(page, door.pairingLink());
  assert.equal(await page.getByText("Needs you").count(), 0);

  await openUnderSettings(page, "Assistant");
  const claude = page.locator(".hcard-none", { hasText: "Claude Code" });
  await claude.locator(".hcard-state").getByText("Not signed in", { exact: true }).waitFor();
  await claude.getByRole("link").click();
  await page.getByRole("heading", { name: "Claude Code", exact: true, level: 1 }).waitFor();
  await page.getByRole("button", { name: /^Sign in/ }).click();
  const dialog = page.getByRole("dialog", { name: "Sign in Claude Code" });
  await dialog.getByText("Paste all of it here").waitFor();
  assert.equal(await dialog.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID, "the sign-in is a trusted surface");
  assert.equal(await dialog.getByRole("link").getAttribute("href"), "https://claude.stand-in.invalid/oauth/authorize?code=true&state=s1");
  await dialog.getByRole("textbox").fill("123456");
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
  await dialog.getByText("with the #,", { exact: false }).waitFor();
  await dialog.getByRole("textbox").fill("stand-in-code#s1");
  await dialog.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("dialog", { name: "Claude Code is signed in" }).waitFor();
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  const view = page.locator(".view");
  await view.locator(".yc-pg-end .hcard-state").getByText("Signed in", { exact: true }).waitFor();
  assert.equal(await view.getByRole("button", { name: /^Sign in/ }).count(), 0);
  assert.equal(await view.getByRole("button", { name: "Use another account" }).evaluate((el) => el.classList.contains("yc-button--primary")), false, "a quiet way to another account");
  await page.getByRole("link", { name: "Assistant", exact: true }).click();
  const card = page.locator(".hcard", { hasText: "Claude Code" });
  await card.locator(".hcard-state").getByText("Signed in", { exact: true }).waitFor();
  await card.locator(".hcard-line").getByText(/· your Claude plan$/).waitFor();
  assert.equal(door.assistants.state.harness, null);
  await page.getByRole("button", { name: "Default: Choose one" }).click();
  await page.getByRole("listbox", { name: "Default" }).getByRole("option", { name: /^Claude Code/ }).click();
  await until(() => door.assistants.state.harness === "claude code");
  await card.locator(".hcard-badge").getByText("Default", { exact: true }).waitFor();

  await page.locator(".hcard-none", { hasText: "Codex" }).getByRole("link").click();
  await page.getByRole("heading", { name: "Codex", exact: true, level: 1 }).waitFor();
  const codex = page.locator(".view");
  await codex.getByRole("button", { name: /^Sign in/ }).click();
  const codexIn = page.getByRole("dialog", { name: "Sign in Codex" });
  assert.equal(await codexIn.getByLabel("The one-time code").textContent(), "STND-4X7QK");
  assert.equal(await codexIn.getByRole("textbox").count(), 0);
  await codexIn.getByRole("button", { name: "Close" }).click();
  await until(async () => door.signInFlows().find((f) => f.harness === "codex")?.state === "cancelled");
  door.flags.slowSignInStart = true;
  await codex.getByRole("button", { name: /^Sign in/ }).click();
  await page.getByRole("dialog", { name: "Sign in Codex" }).getByRole("button", { name: "Close" }).first().click();
  await until(async () => door.signInFlows().find((f) => f.harness === "codex")?.state === "cancelled" && door.signInFlows().length === 2 && door.engine.seen.filter((x) => x.url === "/assistant/sign-in.cancel").length === 2);
  door.flags.slowSignInStart = false;

  Object.assign(door.signIns.find((s) => s.harness === "codex")!, { state: "refused", kind: "subscription", provider: "openai", refusedAt: Date.now() - 60_000 });
  door.flags.assistantRunning = true;
  await page.goto(`${door.address}/#/settings/home`);
  await page.clock.fastForward(30_000);
  const needs = page.getByRole("region", { name: "Needs you" });
  await needs.getByText(/OpenAI didn't renew your sign-in .*\. Tasks that use Codex wait until you sign in again\./).waitFor();
  await needs.locator(".s-name").getByText("Codex's sign-in", { exact: true }).waitFor();
  await until(async () => (await page.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: /^Home & devices/ }).locator("small[data-needs]").textContent()) === "Needs you");
  await needs.getByRole("link", { name: "Sign in again" }).click();
  await page.getByRole("heading", { name: "Codex", exact: true, level: 1 }).waitFor();
  assert.equal(new URL(page.url()).hash, "#/assistant/codex", "straight to Codex's own page");
  assert.deepEqual(problems, []);
});

test("through the client program: its session once, the program signs for the page, an approval and a sign-in", { timeout: 60_000 }, async (t) => {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir);
  t.after(() => door.close());
  const home = path.join(dir, "home");
  (door.gallery.answer.index as { sources: { id: string; icon: string }[] }).sources.push({ id: "webmail", icon: STAND_IN_ICONS.gmail!.sha256 });
  await pairProgram(home, door.pairingLink(), "Anna's Mac");
  const served = await serveClient({ home, port: 0, files: await builtClient() });
  t.after(() => served.close());
  const { page, problems } = await pageIn(t);
  await introDone(page);
  await page.goto(served.opening);
  await onCanvas(page);
  assert.equal(new URL(page.url()).hash, "", "the session leaves the address bar");
  await page.evaluate(() => void (location.hash = "#/settings/home"));
  await page.locator(".home-part").getByText("Anna's Mac", { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name)), [], "no key in this browser");
  const programDevice = door.devices[0]!.id;
  assert.equal(await approveFromApprovals(page, door), programDevice);

  const asked: string[] = [];
  page.on("request", (r) => asked.push(new URL(r.url()).pathname));
  await page.goto(`http://127.0.0.1:${served.port}/#/sources/acc-1`);
  const head = page.locator(".acct-page .dh .src-ico img");
  assert.equal(await head.getAttribute("src"), `/supervisor/gallery/icon/webmail?v=${STAND_IN_ICONS.gmail!.sha256}`);
  await until(() => head.evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const layer = page.getByRole("dialog", { name: "Sign in as anna@webmail.test" });
  await layer.waitFor();
  assert.equal(await layer.evaluate((el) => el.matches(":modal") && getComputedStyle(el).backgroundColor), SOLID, "a solid modal: the page behind it is out of reach");
  await until(() => door.engine.seen.some((s) => s.url.startsWith("/view-socket/")));
  assert.ok(asked.some((p) => /^\/client\/assets\/view-[\w-]+\.js$/.test(p)), "the client's own view, loaded as a sign-in opens");
  assert.deepEqual(asked.filter((p) => p.startsWith("/view/")), [], "nothing of the engine's view");
  assert.ok(!door.engine.seen.some((s) => s.url.startsWith("/view/")));
  await layer.getByRole("button", { name: "Close window" }).click();
  await until(() => door.engine.seen.some((s) => s.method === "DELETE" && s.url === "/sign-ins/sign-1"));
  assert.deepEqual(problems, []);
});

test("in a browser: script runs only from the page's own files, and the sign-in view is the client's own, never the engine's", { timeout: 60_000 }, async (t) => {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir, { client: await builtClient() });
  t.after(() => door.close());
  const { page, problems } = await pageIn(t, { ignoreHTTPSErrors: true });
  const asked: string[] = [];
  page.on("request", (r) => asked.push(new URL(r.url()).pathname));
  const blocked: string[] = [];
  page.on("requestfailed", (r) => void (/csp/i.test(r.failure()?.errorText ?? "") && blocked.push(r.url())));
  await pairFromLink(page, door.pairingLink());
  const refused = await page.evaluate(async () => {
    const seen: string[] = [];
    document.addEventListener("securitypolicyviolation", (e) => seen.push(e.violatedDirective));
    const w = window as unknown as { ran?: string[] };
    w.ran = [];
    document.head.append(Object.assign(document.createElement("script"), { textContent: "window.ran.push('inline')" }));
    (setTimeout as (code: string) => number)("window.ran.push('string')");
    const away = Object.assign(document.createElement("script"), { src: "https://scripts.stand-in.invalid/x.js" });
    await new Promise((resolve) => ((away.onerror = resolve), document.head.append(away)));
    await new Promise((resolve) => setTimeout(resolve, 100));
    return { ran: w.ran, seen };
  });
  assert.deepEqual(refused.ran, []);
  assert.ok(refused.seen.length >= 3 && refused.seen.every((d) => d.startsWith("script-src")), refused.seen.join(", "));
  assert.deepEqual(blocked, ["https://scripts.stand-in.invalid/x.js"], "refused before it was asked for");

  await page.evaluate(() => void (location.hash = "#/sources/acc-1"));
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("dialog", { name: "Sign in as anna@webmail.test" }).waitFor();
  await until(() => door.engine.seen.some((s) => s.url.startsWith("/view-socket/")));
  assert.ok(asked.some((p) => /^\/client\/assets\/view-[\w-]+\.js$/.test(p)), "the client's own view, loaded as a sign-in opens");
  assert.deepEqual(asked.filter((p) => p.startsWith("/view/")), [], "nothing of the engine's view");
  assert.deepEqual(problems, []);
});

test("through the client program, a page without its session is told where to open the client", { timeout: 60_000 }, async (t) => {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir);
  t.after(() => door.close());
  const home = path.join(dir, "home");
  await pairProgram(home, door.pairingLink(), "Anna's Mac");
  const served = await serveClient({ home, port: 0, files: await builtClient() });
  t.after(() => served.close());
  const { page } = await pageIn(t);
  await page.goto(`http://127.0.0.1:${served.port}/`);
  await page.getByText("Open the client at the address the client program printed when it started.").waitFor();
});

test("every screen shows its sample data, and the sample approval goes through the same display", { timeout: 60_000 }, async (t) => {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir, { client: await builtClient() });
  t.after(() => door.close());
  const { page, problems } = await pageIn(t, { ignoreHTTPSErrors: true });
  const screens: [string, string][] = [
    ["settings/home", "Home & devices."], ["tasks", "Tasks."], ["tasks/morning%20mail", "morning mail."], ["approvals", "Approvals."],
    ["sources", "Sources."], ["sources/acc-x", "X."], ["approvals/tasks", "Approvals."], ["devices", "Home & devices."],
    ["settings", "General."], ["assistant", "Assistant."], ["settings/notices", "General."], ["settings/look", "Appearance."],
    ["settings/security", "Security."], ["settings/account", "Account."], ["settings/connect", "Account."],
  ];
  await introDone(page);
  for (const [route, title] of screens) {
    await page.goto(`${door.address}/client/demo.html#/${route}`);
    await page.getByRole("heading", { name: title.replace(/\.$/, ""), exact: true }).waitFor();
  }
  await page.goto(`${door.address}/client/demo.html#/sources`);
  const x = page.locator(".src-group .src-row", { hasText: "@annadevries" });
  await x.locator(".src-state").getByText("Signed out", { exact: true }).waitFor();
  assert.equal(await x.getByRole("button").count(), 0, "on Yours a row only says how it stands");
  await page.goto(`${door.address}/client/demo.html#/sources/needs`);
  await x.getByRole("button", { name: "Sign in again" }).waitFor();
  await page.goto(`${door.address}/client/demo.html#/ideas`);
  await page.locator(".card", { hasText: "Your X timeline" }).locator(".need").getByText("Sign in again", { exact: true }).waitFor();
  await page.goto(`${door.address}/client/demo.html#/sources/acc-reddit`);
  await until(() => page.locator(".acct-page .dh .src-ico img").evaluate((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0));

  await page.goto(`${door.address}/client/demo.html#/tasks/morning%20mail`);
  await page.getByRole("button", { name: "Edit" }).click();
  const text = page.getByRole("textbox", { name: "The task" });
  await text.fill((await text.inputValue()).replace('"morning mail"', '"reddit digest"'));
  await page.getByRole("button", { name: "Save" }).click();
  await page.getByText("The name stays “morning mail” when you edit this task.").waitFor();
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.goto(`${door.address}/client/demo.html#/approvals`);
  await page.getByText("A new task, “train news”").waitFor();
  assert.deepEqual(await page.locator(".yc-sheet-title").allTextContents(), ["Actions to approve", "Not sure it went through", "Tasks to accept"]);
  await page.goto(`${door.address}/client/demo.html#/tasks`);
  assert.equal(await page.getByRole("link", { name: "Approvals: 2 actions are waiting for your approval, and 8 tasks are waiting to be accepted" }).locator(".menu-count").textContent(), "10");
  const thanks = page.locator(".yc-pg-main .s-row", { hasText: "invoice thanks" });
  await thanks.getByText("Waiting for your approval", { exact: true }).waitFor();
  assert.equal(await thanks.getByRole("link", { name: "Look at it" }).getAttribute("href"), "#/approvals/act-8");
  await page.goto(`${door.address}/client/demo.html#/tasks/invoice%20thanks`);
  const inSettings = page.getByRole("dialog", { name: "Settings" });
  await inSettings.getByRole("list", { name: "What it does, step by step" }).getByText("Asks for your approval each time").waitFor();
  await page.goto(`${door.address}/client/demo.html#/tasks/what%20r%2FUtrecht%20talks%20about`);
  const chain = inSettings.getByRole("list", { name: "What it does, step by step" });
  await chain.getByText("For each of the 3 items of step 1 with the most comments. With its id as post, and limit 20.").waitFor();
  await chain.getByText("Then Codex answers over what the steps read:", { exact: false }).waitFor();
  await page.goto(`${door.address}/client/demo.html#/approvals/tasks`);
  await page.locator("#approvals-tasks > div", { hasText: "reviews of what I order" }).getByRole("button", { name: "Accept" }).click();
  await page.getByRole("dialog", { name: "What goes from one site to another" })
    .getByText("What your assistant reads on anna.devries@gmail.com (the subject of each item in “Read the inbox”) is sent to Reddit (u/annadv) as the search words for “Search posts”.").waitFor();
  await page.getByRole("button", { name: "Go back" }).click();

  await page.goto(`${door.address}/client/demo.html?pairing=1#/welcome/pair`);
  await page.getByRole("heading", { name: "Connect this device" }).waitFor();
  assert.equal(await page.locator(".pairing").evaluate((el) => getComputedStyle(el).backgroundColor), SOLID, "pairing is a trusted surface");
  await page.goto(`${door.address}/client/demo.html#/approvals`);
  await page.getByRole("button", { name: "Look at it" }).first().click();
  await page.getByRole("dialog", { name: "Approve this?" }).getByText("jan@verhuurutrecht.nl").waitFor();
  assert.deepEqual(problems, []);
  assert.equal(door.devices.length, 0, "the sample data pairs nothing");
});

test("in the sample data, each said once and in line: an open source needs no account, Home & devices says what needs you, one form of a device's code on its page, a revoked device by its name, Tasks' columns, an approval's time", { timeout: 60_000 }, async (t) => {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const { page, problems } = await pageIn(t, { ignoreHTTPSErrors: true });
  await introDone(page);
  const wrong: string[] = [];
  const check = (what: string, ok: boolean, seen: unknown) => void (ok || wrong.push(`${what}: ${JSON.stringify(seen)}`));
  await page.goto(`${door.address}/client/demo.html#/sources`);
  const places = page.getByRole("list", { name: "Open sources" }).getByRole("listitem").filter({ has: page.locator(".src-who", { hasText: /^Places$/ }) });
  await places.waitFor();
  const placesWords = await places.locator(".src-sub").allTextContents();
  check("Places' row", JSON.stringify(placesWords) === JSON.stringify(["Finds addresses and places on the map."]), placesWords);
  await page.goto(`${door.address}/client/demo.html#/settings/home`);
  const sheet = page.getByRole("dialog", { name: "Settings" });
  const needs = sheet.getByRole("region", { name: "Needs you" });
  await needs.waitFor();
  const needsNames = await needs.locator(".s-name").allTextContents();
  check("what needs you", JSON.stringify(needsNames) === JSON.stringify(["Codex's sign-in"]), needsNames);
  const railHome = await sheet.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: /^Home & devices/ }).locator("small").textContent();
  check("the rail says Needs you", railHome === "Needs you", railHome);
  await page.goto(`${door.address}/client/demo.html#/devices`);
  const box = sheet.getByRole("region", { name: "Devices" });
  const mineSub = box.locator(".s-row").first().locator(".s-sub");
  await until(async () => ((await mineSub.textContent()) ?? "").startsWith("Paired"));
  const mine = await mineSub.textContent();
  check("this device, by when it was paired", mine === "Paired 12 days ago", mine);
  check("this device marked so", (await box.locator(".s-row").first().locator(".s-chip").allTextContents()).includes("This device"), "chip");
  const listed = await box.locator(":scope > .s-rows > .s-row").evaluateAll((rows) => rows.map((r) => r.querySelector(".s-name > span")?.textContent));
  check("the devices listed, then the revoked ones and the log", JSON.stringify(listed) === JSON.stringify(["Anna's MacBook", "Kitchen iPad", "Revoked devices", "Device log"]), listed);
  check("the revoked device on its own page", (await sheet.getByText("Old phone").count()) === 0, "shown");
  await box.locator(".s-row").first().getByRole("link").click();
  await sheet.getByRole("heading", { name: "Anna's MacBook", exact: true, level: 1 }).waitFor();
  const code = await sheet.locator(".device-part .s-row", { hasText: "Its code" }).locator("code").textContent();
  check("its code, on its page", code === "7f3a-91c2-4d0e-b815", code);
  check("its code once", (await sheet.getByText("7f3a-91c2-4d0e-b815").count()) === 1, "count");
  await sheet.getByRole("link", { name: "Home & devices", exact: true }).click();
  await box.getByRole("link", { name: /^Revoked devices/ }).click();
  const old = sheet.locator(".devices-revoked .s-row", { hasText: "Old phone" });
  const oldWords = [await old.locator(".s-name").textContent(), await old.locator(".s-value").textContent()];
  check("the revoked device", JSON.stringify(oldWords) === JSON.stringify(["Old phone", "Revoked 8 days ago"]), oldWords);
  await page.goto(`${door.address}/client/demo.html#/tasks`);
  await page.locator(".yc-pg-main .s-row", { hasText: "invoice thanks" }).getByRole("link", { name: "Look at it" }).waitFor();
  const ends = await page.locator(".yc-pg-main .s-row .s-chev").evaluateAll((e) => e.map((x) => Math.round(x.getBoundingClientRect().left)));
  check("the tasks' chevrons", new Set(ends).size === 1 && ends.length === 9, ends);
  await until(async () => (await page.locator(".yc-pg-main .s-row .s-switch").count()) === 6);
  check("the tasks in the Library", (await page.locator(".yc-pg-main .s-row a.s-chip").allTextContents()).join() === "In your library,In your library,In your library", "chips");
  const switches = await page.locator(".yc-pg-main .s-row .s-switch").evaluateAll((e) => e.map((x) => Math.round(x.getBoundingClientRect().right)));
  check("the tasks' switches", new Set(switches).size === 1 && switches.length === 6, switches);
  const nowSheet = await page.getByRole("region", { name: "Now" }).count();
  check("no Now sheet on Tasks", nowSheet === 0, nowSheet);
  await page.goto(`${door.address}/client/demo.html#/approvals`);
  await page.getByRole("button", { name: "Look at it" }).first().click();
  const time = await page.getByRole("dialog", { name: "Approve this?" }).locator("dt:text-is('Time left') + dd").textContent();
  check("the approval's time left", /^\d+ min \d\d s$/.test(time ?? ""), time);
  assert.deepEqual(wrong, []);
  assert.deepEqual(problems, []);
});

test("a fixed run's latest result shows what its read returned, as plain rows; another kind's result is its text only", { timeout: 60_000 }, async (t) => {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir, { client: await builtClient() });
  t.after(() => door.close());
  const { page, problems } = await pageIn(t, { ignoreHTTPSErrors: true });
  await page.goto(`${door.address}/client/demo.html#/tasks/new%20mail`);
  const latest = page.locator("section", { has: page.getByRole("heading", { name: "Latest result" }) });
  await latest.getByText("inbox on anna.devries@gmail.com").waitFor();
  const rows = latest.locator(".read-row");
  await until(async () => (await rows.count()) === 10);
  assert.equal(await rows.first().locator(".read-lead").textContent(), "Boiler service on Thursday");
  assert.match((await rows.first().locator(".read-quiet").textContent())!, /^Jan de Vries · jan@verhuurutrecht\.nl · .+ · Unread: yes$/);
  await rows.first().getByText("Which suits you better? Jan").waitFor();
  const words = (await latest.textContent())!;
  assert.doesNotMatch(words, /acc-gmail|19a4|true|false|receivedAt|\{/, "no id, no field's own name, no JSON");
  assert.equal(await latest.evaluate((el) => el.scrollWidth <= el.clientWidth), true, "nothing scrolls sideways");
  await latest.getByRole("button", { name: "Show all 12" }).click();
  await until(async () => (await rows.count()) === 12);
  assert.equal(await latest.getByRole("button", { name: /^Show all/ }).count(), 0);

  await page.goto(`${door.address}/client/demo.html#/tasks/morning%20mail`);
  await latest.getByText("Two mails need you today:").waitFor();
  assert.equal(await latest.locator(".read-output").count(), 0);
  assert.deepEqual(problems, []);
});

test("in a browser: Approvals holds what waits; a task is accepted with a plain button, an action on the signing dialog; the old address leads there; the menu counts both", { timeout: 60_000 }, async (t) => {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir, { client: await builtClient() });
  t.after(() => door.close());
  const { page, problems } = await pageIn(t, { ignoreHTTPSErrors: true });
  await pairFromLink(page, door.pairingLink());
  const menu = page.getByRole("navigation", { name: "Menu" });
  assert.equal(await menu.getByRole("link", { name: "Proposals" }).count(), 0, "no place of its own");

  const approvals = menu.getByRole("link", { name: /^Approvals/ });
  await until(async () => (await approvals.getAttribute("aria-label")) === "Approvals: An action is waiting for your approval");
  assert.equal(await approvals.locator(".menu-count").textContent(), "1");
  door.conversations.proposal({ id: 4, change: "new", name: "invoice reminder", from: { task: "morning mail", run: 11 }, at: Date.now(), changedFields: null, tile: null, flows: [],
    task: { name: "invoice reminder", kind: "one question", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox" }], prompt: "Which invoices wait?" }, accounts: ["acc-1"], when: "by hand" } });
  await until(async () => (await approvals.getAttribute("aria-label")) === "Approvals: An action is waiting for your approval, and a task is waiting to be accepted");
  assert.equal(await approvals.getAttribute("title"), "An action is waiting for your approval, and a task is waiting to be accepted");
  assert.equal(await approvals.locator(".menu-count").textContent(), "2");
  await approvals.click();
  await until(() => new URL(page.url()).hash === "#/approvals");
  await page.getByText("A new task, “invoice reminder”").waitFor();
  assert.deepEqual(await page.locator(".yc-sheet-title").allTextContents(), ["Actions to approve", "Tasks to accept"], "each kind its own group, only when it has something; the settled under Earlier");
  assert.equal(await approvals.getAttribute("aria-current"), "page");

  await page.goto(`${door.address}/#/proposals`);
  await until(() => new URL(page.url()).hash === "#/approvals/tasks");
  await page.getByRole("heading", { name: "Tasks to accept" }).waitFor();
  assert.equal(await page.locator("dialog[open]").count(), 0, "a group is not an approval");

  const tasks = page.locator("section", { has: page.getByRole("heading", { name: "Tasks to accept" }) });
  assert.notEqual(await tasks.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID);
  await tasks.getByRole("button", { name: "Accept" }).click();
  await until(() => door.conversations.decided.length === 1);
  assert.deepEqual(door.conversations.decided, [{ id: 4, how: "yes" }]);
  assert.equal(await page.locator("dialog[open]").count(), 0);
  await until(async () => (await page.getByRole("heading", { name: "Tasks to accept" }).count()) === 0);

  await page.getByRole("dialog", { name: "Approvals" }).getByRole("link", { name: /^Waiting for you/ }).click();
  await page.getByRole("button", { name: "Look at it" }).click();
  const dialog = page.getByRole("dialog", { name: "Approve this?" });
  await dialog.getByText("See you at ten.").waitFor();
  assert.equal(await dialog.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID);
  await dialog.getByRole("button", { name: "Close" }).first().click();
  assert.deepEqual(problems, []);
});

test("in a browser: while the task proposals cannot be read, Approvals says so and never that no task waits", { timeout: 60_000 }, async (t) => {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir, { client: await builtClient() });
  t.after(() => door.close());
  door.answers.before = async (command) => {
    if (command === "proposal.list") throw new Refusal(503, { code: "engine unreachable", engine: "assistant engine" });
  };
  const { page, problems } = await pageIn(t, { ignoreHTTPSErrors: true });
  await pairFromLink(page, door.pairingLink());
  await page.goto(`${door.address}/#/approvals`);
  await page.getByRole("button", { name: "Look at it" }).waitFor();
  await page.getByText(/^The tasks your assistant proposes could not be read just now\. /).waitFor();
  await page.goto(`${door.address}/#/approvals/tasks`);
  await page.getByText(/^The tasks your assistant proposes could not be read just now\. /).waitFor();
  assert.equal(await page.getByText("No task waits to be accepted.").count(), 0);
  door.answers.before = undefined;
  door.conversations.proposal({ id: 5, change: "new", name: "invoice reminder", from: { task: "morning mail", run: 11 }, at: Date.now(), changedFields: null, tile: null, flows: [],
    task: { name: "invoice reminder", kind: "one question", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox" }], prompt: "Which invoices wait?" }, accounts: ["acc-1"], when: "by hand" } });
  await page.getByText("A new task, “invoice reminder”").waitFor();
  assert.equal(await page.getByText(/could not be read just now/).count(), 0);
  assert.deepEqual(problems, []);
});

test("in a browser: settings set the approval expiry; notices are asked for only when switched on, and one opens its approval", { timeout: 60_000 }, async (t) => {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir, { client: await builtClient() });
  t.after(() => door.close());
  const { page, problems } = await pageIn(t, { ignoreHTTPSErrors: true, notifications: true });
  await pairFromLink(page, door.pairingLink());
  await openUnderSettings(page, "General");

  const waits = page.getByRole("spinbutton", { name: "Cancel unapproved actions after" });
  await until(async () => (await waits.inputValue()) === "15");
  assert.equal(await waits.locator("xpath=..").textContent(), "min", "its unit beside it");
  await waits.fill("120");
  await waits.press("Enter");
  await until(() => door.engine.settings.approvalExpiryMs === 120 * 60_000);
  await page.getByText("Actions already waiting keep their own time.", { exact: true }).waitFor();
  await waits.fill("400");
  await waits.press("Enter");
  await page.getByText("A whole number of minutes, from 1 to 360.").waitFor();
  assert.equal(await waits.getAttribute("aria-invalid"), "true");
  assert.equal(door.engine.settings.approvalExpiryMs, 120 * 60_000, "out of range, nothing sent");
  door.engine.settings.approvalExpiryMs = 90 * 60_000;
  await page.getByRole("link", { name: /^Appearance/ }).click();
  await page.getByRole("link", { name: /^General/ }).click();
  await until(async () => (await waits.inputValue()) === "90");
  await waits.fill("360");
  await waits.blur();
  await until(() => door.engine.settings.approvalExpiryMs === 360 * 60_000);

  await page.getByRole("link", { name: /^Home & devices/ }).click();
  await page.getByRole("region", { name: "Devices" }).locator(".s-row").first().getByRole("link").click();
  const mine = page.locator(".device-part");
  await mine.getByText("In this browser. Clearing this site's data disconnects this device.").waitFor();
  await mine.getByText(door.devices[0]!.fingerprint, { exact: true }).waitFor();
  await page.getByRole("link", { name: /^General/ }).click();

  const pending = { id: "act-1", account: "acc-1", operation: "send" };
  door.engine.emit("action pending", pending);
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(await notices(page), { asked: 0, shown: [] });
  const notify = page.getByRole("switch", { name: "Notifications while this page is open" });
  assert.equal(await notify.getAttribute("aria-checked"), "false");
  await page.getByText("Never shows what would be sent.", { exact: true }).waitFor();
  await notify.click();
  assert.equal(await notify.getAttribute("aria-checked"), "true");
  assert.equal((await notices(page)).asked, 1, "the browser asks when the person switches them on");

  door.engine.emit("action pending", pending);
  await until(async () => (await notices(page)).shown.length === 1);
  assert.deepEqual((await notices(page)).shown, [{ title: "Waiting for your approval", body: "Send an email, on anna@webmail.test.", tag: "action:act-1" }]);
  await page.evaluate(() => (window as unknown as { notices: Notices }).notices.shown[0]!.onclick());
  const dialog = page.getByRole("dialog", { name: "Approve this?" });
  await dialog.getByText("See you at ten.").waitFor();
  assert.equal(new URL(page.url()).hash, "#/approvals/act-1");
  await dialog.getByRole("button", { name: "Close" }).first().click();
  await until(() => new URL(page.url()).hash === "#/approvals");

  await page.reload();
  await page.getByRole("dialog", { name: "Approvals" }).waitFor();
  await page.keyboard.press("Escape");
  await onCanvas(page);
  await openUnderSettings(page, "General");
  assert.equal(await page.getByRole("switch", { name: /^Notifications/ }).getAttribute("aria-checked"), "true");
  await page.getByRole("switch", { name: /^Notifications/ }).click();
  assert.equal(await page.getByRole("switch", { name: /^Notifications/ }).getAttribute("aria-checked"), "false");
  assert.deepEqual(problems, []);
});

test("through the client program on a Mac: its system notices are switched on in Settings, and the page shows none of its own", { timeout: 60_000 }, async (t) => {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir);
  t.after(() => door.close());
  const home = path.join(dir, "home");
  await pairProgram(home, door.pairingLink(), "Anna's Mac");
  let asked = 0;
  const posted: string[] = [];
  const served = await serveClient({ home, port: 0, files: await builtClient(), notices: { ask: async () => void asked++, post: async (n) => void posted.push(n.title) } });
  t.after(() => served.close());
  const { page, problems } = await pageIn(t, { notifications: true });
  await introDone(page);
  await page.goto(served.opening);
  await onCanvas(page);
  await openUnderSettings(page, "Home & devices");
  await page.getByRole("region", { name: "Devices" }).locator(".s-row").first().getByRole("link").click();
  await page.locator(".device-part").getByText("Kept by the app on this computer, in a file only you can read (", { exact: false }).waitFor();
  await page.getByRole("link", { name: /^General/ }).click();
  await page.getByText("Never shows what would be sent.", { exact: true }).waitFor();
  assert.equal(await page.getByRole("switch", { name: process.platform === "darwin" ? "Notifications on this Mac" : "Notifications on this computer" }).count(), 1);
  await page.getByRole("switch", { name: /^Notifications/ }).click();
  await until(async () => (await page.getByRole("switch", { name: /^Notifications/ }).getAttribute("aria-checked")) === "true");
  assert.equal(asked, 1);
  await until(() => {
    door.engine.emit("action pending", { id: "act-1", account: "acc-1", operation: "send" });
    return posted.length > 0;
  });
  assert.deepEqual(posted.slice(0, 1), ["Waiting for your approval"]);
  assert.deepEqual(await notices(page), { asked: 0, shown: [] }, "the program posts; the page does not post again");
  assert.deepEqual(problems, []);
});

test("in a browser: an account's sign-in is the engine's kept state with its time, calm for a state of another version, changed by its event", { timeout: 60_000 }, async (t) => {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir, { client: await builtClient() });
  t.after(() => door.close());
  door.engine.accounts[0]!.session = { state: "not-known" as Session["state"], since: "2026-11-24T08:00:00.000Z" };
  for (let i = 0; i < 600; i++) door.engine.log.push({ id: i + 1, at: new Date().toISOString(), who: "engine", event: "refused", detail: { account: "acc-1" } });
  const { page, problems } = await pageIn(t, { ignoreHTTPSErrors: true });
  await pairFromLink(page, door.pairingLink());
  await page.evaluate(() => void (location.hash = "#/sources"));
  const row = page.locator(".src-group .src-row", { hasText: "anna@webmail.test" });
  await row.locator(".src-state").getByText("Not signed in", { exact: true }).waitFor();
  assert.equal(await row.locator(".s-chip").getAttribute("data-tone"), null, "no warning look");
  assert.equal(await row.getByRole("button").count(), 0, "on Yours a row only says how it stands; signing in is on its page");
  await page.evaluate(() => void (location.hash = "#/sources/acc-1"));
  await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
  await page.locator(".acct-page .s-chip").getByText("Not signed in", { exact: true }).waitFor();
  const lead = page.getByText("Not signed in.", { exact: true });
  assert.equal(await lead.evaluate((el) => el.classList.contains("wrong")), false, "no warning look here either");

  door.engine.setSession("acc-1", "signed-out", "read");
  await page.getByText("Signed out just now. Sign in again.").waitFor();
  assert.equal(await page.getByRole("button", { name: "Sign in again", exact: true }).evaluate((el) => el.classList.contains("yc-button--primary")), true);
  door.engine.setSession("acc-1", "signed-in", "read");
  await page.getByText("Signed in. The last read worked just now.").waitFor();
  await until(async () => (await page.getByRole("button", { name: "Sign in again", exact: true }).evaluate((el) => !el.classList.contains("yc-button--primary"))));
  assert.ok(!door.engine.seen.some((s) => s.url.startsWith("/log")), "the log is not read for it");
  assert.deepEqual(problems, []);
  const drift = door.engine.drift.found.splice(0);
  assert.ok(drift.every((x) => x.includes("session/state must be equal to one of the allowed values")), `only the older engine's state is off the contract:\n${drift.join("\n")}`);
});

test("the approval card shows a direction override and a zero-width character as marks with their code, never acting on the text", { timeout: 60_000 }, async (t) => {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir, { client: await builtClient() });
  t.after(() => door.close());
  const action = door.engine.actions[0]!;
  action.input = canonical({ to: "bert@webmail.test", subject: "Invoice\u200B 12", body: "Open \u202Eexe.fdp\u202C now" });
  action.fields = canonical({ ...JSON.parse(action.fields), inputSha256: createHash("sha256").update(action.input).digest("hex") });
  const { page, problems } = await pageIn(t, { ignoreHTTPSErrors: true });
  await pairFromLink(page, door.pairingLink());
  await page.goto(`${door.address}/#/approvals/act-1`);
  const dialog = page.getByRole("dialog", { name: "Approve this?" });
  await dialog.getByText("This holds characters you cannot see. Each is shown as a mark with its code.").waitFor();
  const body = dialog.locator(".sent-fields dt:text-is('Body') + dd");
  assert.deepEqual(await body.locator(".hidden-mark").allTextContents(), ["U+202E", "U+202C"]);
  assert.equal(await body.innerText(), "Open U+202Eexe.fdpU+202C now", "in the order it is sent, nothing turned around");
  assert.deepEqual(await dialog.locator(".sent-fields dt:text-is('Subject') + dd .hidden-mark").allTextContents(), ["U+200B"]);
  assert.equal(await dialog.evaluate((el) => /[\u200B\u202A-\u202E]/.test(el.textContent ?? "")), false, "no hidden character left in the card");
  await dialog.getByRole("button", { name: "Approve", exact: true }).waitFor();
  await shot(page, "d6-hidden-marks");
  assert.deepEqual(problems, []);
});

test("in a phone's browser a notice goes through the client's own service worker, with its place", { timeout: 60_000 }, async (t) => {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  // A browser registers a worker only from a certificate it trusts, as a home's own certificate or Connect's is.
  const spki = createHash("sha256").update(new X509Certificate(door.cert).publicKey.export({ type: "spki", format: "der" })).digest("base64");
  const trusting = await chromium.launch({ headless: true, args: [`--ignore-certificate-errors-spki-list=${spki}`] });
  t.after(() => trusting.close());
  const context = await trusting.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  // A headless browser shows no notices: its answers are the ones a phone gives once allowed, and what the worker
  // would show is kept.
  await context.addInitScript(() => {
    Object.defineProperty(Notification, "permission", { get: () => "granted" });
    Notification.requestPermission = async () => "granted";
    document.hasFocus = () => false;
    const kept: unknown[] = (window as unknown as { byWorker: unknown[] }).byWorker = [];
    ServiceWorkerRegistration.prototype.showNotification = async function (title, options) {
      kept.push({ worker: this.active?.scriptURL, title, ...options });
    };
  });
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await introDone(page);
  await pairFromLink(page, door.pairingLink());
  await page.evaluate(() => void (location.hash = "#/settings/general"));
  await page.getByRole("switch", { name: "Notifications while this page is open" }).click();
  door.engine.emit("action pending", { id: "act-1", account: "acc-1", operation: "send" });
  const shown = () => page.evaluate(() => (window as unknown as { byWorker: unknown[] }).byWorker);
  await until(async () => (await shown()).length === 1);
  assert.deepEqual(await shown(), [{ worker: `${door.address}/client/notices-worker.js`, title: "Waiting for your approval", body: "Send an email, on anna@webmail.test.", tag: "action:act-1", data: { place: "#/approvals/act-1" } }]);
  assert.deepEqual(problems, []);
});
