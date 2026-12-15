import { greetingLine } from "../../src/page/canvas/text.ts";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Locator, type Page } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { measure } from "../support/contrast.ts";
import { introDone, onCanvas, pairFromLink } from "../support/intro.ts";
import { nowhere } from "../support/key.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

const SOLID = "rgb(22, 26, 36)";
const WHITE = "rgb(255, 255, 255)";
const PAPER = "rgb(251, 250, 246)";
const INK = "rgb(28, 27, 24)";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function setUp(t: TestContext, o: BrowserContextOptions = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", colorScheme: "dark", ...o });
  t.after(() => context.close());
  await context.route(/stand-in\.invalid/, (r) => r.fulfill({ body: "the provider's page" }));
  const page = await context.newPage();
  const problems: string[] = [];
  const console: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => console.push(m.text()));
  return { door, page, problems, context, console };
}

const defaults = (door: StandInFrontDoor) => door.assistants.set.filter((s) => s.command === "default.set").map((s) => s.input);

const hash = (page: Page) => new URL(page.url()).hash;
const DAY = new Intl.DateTimeFormat("en", { weekday: "long" }).format(new Date());
const DAG = (([d, ...r]) => `${d!.toUpperCase()}${r.join("")}`)([...new Intl.DateTimeFormat("nl", { weekday: "long" }).format(new Date())]);
const HELLO = greetingLine("en", null).slice(0, -1);
const lang = (page: Page) => page.evaluate(() => document.documentElement.lang);
const kept = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("yourcanvas-first-canvas") ?? "null"));

const photo = async (page: Page, w: number, h: number) => Buffer.from((await page.evaluate(([w, h]) => {
  const c = document.createElement("canvas");
  c.width = w!;
  c.height = h!;
  const g = c.getContext("2d")!;
  g.fillStyle = "#3a6";
  g.fillRect(0, 0, w!, h!);
  return c.toDataURL("image/png");
}, [w, h])).split(",")[1]!, "base64");

test("in English: the welcome, pairing with a pasted link, the first canvas kept with its own photo, a harness signed in, then the shell; the wall stays", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, context } = await setUp(t);
  await page.goto(`${door.address}/`);
  await page.getByRole("heading", { name: "Your own interface to the internet." }).waitFor();
  assert.equal(hash(page), "#/welcome", "a device not paired gets the introduction");
  assert.equal(await lang(page), "en");
  assert.equal(await page.getByRole("button", { name: "Language: English" }).count(), 1);
  assert.equal(await page.getByRole("button", { name: "Upload canvas" }).count(), 0, "not in this package");
  const wall = await page.$(".intro .wall");
  assert.equal(await wall!.evaluate((el) => el.classList.contains("soft")), false, "sharp on the welcome");

  assert.equal(await page.getByRole("link", { name: "Connect to your home" }).getAttribute("href"), "#/welcome/pair");
  await page.getByRole("link", { name: "Create canvas" }).click();
  await until(() => hash(page) === "#/welcome/name");
  await page.getByRole("heading", { name: "What should I call you?", level: 1 }).waitFor();
  const field = page.getByRole("textbox", { name: "Your name" });
  assert.equal(await page.locator(`#${await field.getAttribute("aria-describedby")}`).textContent(), "Your assistant and your canvas use it.", "the hint describes the field");
  await page.locator(".intro .cv-hero h2").getByText(`${DAY}.`, { exact: true }).waitFor();
  await field.fill("  Robin ");
  await page.locator(".intro .cv-hero h2").getByText(`${DAY}, Robin.`, { exact: true }).waitFor();
  if (process.env.YC_SHOTS) await page.waitForTimeout(1500);
  await shot(page, "w1-01-name-en");
  assert.equal(await wall!.evaluate((el) => el.isConnected && el.classList.contains("soft")), true, "the same wall, soft behind the form");
  await page.getByRole("link", { name: "Next" }).click();
  await page.getByRole("heading", { name: "Your first canvas" }).waitFor();
  assert.equal(hash(page), "#/welcome/canvas");
  assert.equal(await page.evaluate(() => localStorage.getItem("yourcanvas-name")), "Robin", "kept on the device until it is paired");
  assert.equal(door.person.name, null);

  const preview = page.getByRole("img", { name: "Preview of your canvas “Morning”" });
  await preview.waitFor();
  await page.getByTitle("Ocean").click();
  assert.equal(await page.getByRole("radio", { name: "Ocean" }).isChecked(), true);
  await until(async () => (await page.locator(".intro .wall-soft i").last().evaluate((el) => getComputedStyle(el).backgroundColor)) === "rgb(45, 74, 94)");
  await until(async () => (await page.locator(".intro .cv .wallset i").last().evaluate((el) => getComputedStyle(el).backgroundColor)) === "rgb(45, 74, 94)");
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("heading", { name: "What should I call you?" }).waitFor();
  assert.equal(await field.inputValue(), "Robin");
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("link", { name: "Create canvas" }).click();
  await page.getByRole("link", { name: "Next" }).click();
  await page.getByRole("heading", { name: "Your first canvas" }).waitFor();
  await page.locator(".intro .cv-hero h2").getByText(`${DAY}, Robin.`, { exact: true }).waitFor();
  assert.equal(await page.getByRole("radio", { name: "Ocean" }).isChecked(), true);
  assert.equal(await page.locator(".intro .wall-soft i").last().evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(45, 74, 94)");
  assert.equal(await wall!.evaluate((el) => el.isConnected), true, "the same wall all along");

  await page.getByRole("textbox", { name: "Where do you wake up?" }).fill("Utrecht");
  await preview.getByText("Clear in Utrecht until this evening. Your first call is at eleven.").waitFor();
  await page.getByRole("button", { name: /^Business/ }).click();
  await page.getByRole("img", { name: "Preview of your canvas “My day”" }).waitFor();
  assert.equal(await page.getByRole("textbox", { name: "Canvas name" }).inputValue(), "My day");
  await page.getByRole("button", { name: /^Personal/ }).click();
  await page.getByRole("button", { name: /^Business/ }).click();
  assert.equal(await page.getByRole("button", { name: /^Business/ }).getAttribute("aria-pressed"), "true", "at least one stays on");
  await page.getByRole("button", { name: /^Personal/ }).click();
  const file = page.locator("input[type=file]");
  await file.setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("not a photo") });
  await page.getByRole("alert").getByText("That file is not a photo.", { exact: false }).waitFor();
  await file.setInputFiles({ name: "trip.png", mimeType: "image/png", buffer: await photo(page, 3000, 2000) });
  await page.getByRole("button", { name: "Change", exact: true }).waitFor();
  assert.equal(await page.getByRole("button", { name: "Change", exact: true }).getAttribute("aria-pressed"), "true");
  await until(async () => /^url\("data:image\/jpeg/.test(await page.locator(".intro .wall-soft i").last().evaluate((el) => el.style.backgroundImage)));
  assert.equal(await page.getByRole("alert").count(), 0);
  await page.getByRole("link", { name: "Next" }).click();

  await until(() => hash(page) === "#/welcome/pair");
  const card = page.locator(".pairing");
  await card.getByRole("heading", { name: "Connect this device" }).waitFor();
  assert.equal(await card.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID, "pairing is a trusted surface");
  assert.equal(await card.evaluate((el) => getComputedStyle(el).backdropFilter), "none");
  assert.equal(await page.getByRole("link", { name: "Back" }).getAttribute("href"), "#/welcome/canvas", "Back goes to the step before");
  await card.getByText("Paste the pairing link from your home. A device that's connected makes one in Settings › Home & devices › Add a device.").waitFor();
  await card.getByRole("textbox", { name: "Pairing link" }).fill(door.pairingLink());
  await card.getByText("Check that the certificate has this fingerprint.", { exact: false }).waitFor();
  await card.getByRole("button", { name: "Connect" }).click();
  await card.getByText("This device is connected to your home.").waitFor();
  assert.equal(door.devices[0]!.name, "This browser");
  await page.getByRole("heading", { name: "Unlock more possibilities" }).waitFor();
  assert.equal(hash(page), "#/welcome/ai");
  await until(() => door.person.name === "Robin");
  await until(async () => (await page.evaluate(() => localStorage.getItem("yourcanvas-name"))) === null);
  const canvas = await kept(page);
  assert.deepEqual({ ...canvas, wall: undefined }, { name: "My day", city: "Utrecht", personal: true, business: true, empty: false, wall: undefined });
  const size = await page.evaluate((src) => new Promise<number[]>((resolve) => {
    const img = new Image();
    img.onload = () => resolve([img.naturalWidth, img.naturalHeight]);
    img.src = src;
  }), canvas.wall.own as string);
  assert.deepEqual(size, [1920, 1280], "scaled to 1920 on its longest side");
  assert.equal(await wall!.evaluate((el) => el.isConnected), true);

  await page.goBack();
  await page.getByRole("heading", { name: "Your first canvas" }).waitFor();
  await page.goBack();
  await page.getByRole("heading", { name: "What should I call you?" }).waitFor();
  await page.goForward();
  await page.getByRole("heading", { name: "Your first canvas" }).waitFor();
  assert.equal(await page.getByRole("textbox", { name: "Canvas name" }).inputValue(), "My day", "what was kept fills the form");
  await page.goForward();
  await page.getByRole("heading", { name: "Unlock more possibilities" }).waitFor();

  await page.getByRole("link", { name: /^Claude/ }).waitFor();
  assert.deepEqual(await page.locator(".ai-row b").allTextContents(), ["ChatGPT", "Claude", "OpenCode"]);
  assert.deepEqual(await page.locator(".ai-row small").allTextContents(), ["A free account works", "Needs Claude Pro or higher", "Free to start, or use your own key"]);
  assert.equal(await page.locator(".ai-step .badge").count(), 0);
  await page.locator(".ai-skip").getByText("Widgets that read sites work without it.", { exact: true }).waitFor();
  await page.getByText("Local model or your own address? Set it later in Settings › Assistant › Advanced.", { exact: true }).waitFor();
  await page.getByRole("button", { name: "See what's possible" }).click();
  const about = page.getByRole("dialog", { name: "What your AI does here" });
  await about.getByText("Makes widgets from a sentence").waitFor();
  await page.keyboard.press("Escape");
  await about.waitFor({ state: "hidden" });
  await until(() => page.getByRole("button", { name: "See what's possible" }).evaluate((el) => el === document.activeElement));

  await page.getByRole("link", { name: /^Claude/ }).click();
  await page.getByRole("heading", { name: "Sign in with Claude" }).waitFor();
  assert.equal(hash(page), "#/welcome/sign-in/claude-code");
  const open = page.getByRole("link", { name: "Open the page" });
  assert.equal(await open.getAttribute("href"), "https://claude.stand-in.invalid/oauth/authorize?code=true&state=s1");
  assert.equal(await page.locator(".frame").getAttribute("aria-hidden"), "true", "the provider's page is a picture");
  assert.equal(await page.locator(".frame").evaluate((el) => el.querySelectorAll("a, button, input, [tabindex]").length), 0, "nothing in it can be clicked");
  await page.locator(".browser-picture .url").getByText("claude.stand-in.invalid/oauth/authorize").waitFor();
  const [tab] = await Promise.all([context.waitForEvent("page"), open.click()]);
  await tab!.close();
  await page.getByText("Sign-in page opened in your browser").waitFor();
  const code = page.getByRole("textbox", { name: "Paste the code" });
  await code.fill("123456");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByRole("alert").getByText("with the #,", { exact: false }).waitFor();
  await code.fill("stand-in-code#s1");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.getByText("Claude is connected to Your Canvas.").waitFor();
  await page.getByText("Authorized").waitFor();
  const next = page.getByRole("link", { name: "Open my canvas" });
  await until(() => next.evaluate((el) => el === document.activeElement));
  assert.equal(door.signIns.find((s) => s.harness === "claude code")!.state, "present");
  await until(() => door.assistants.state.harness === "claude code");
  assert.deepEqual(defaults(door), [{ harness: "claude code", cannotRun: "wait" }]);
  await next.click();
  await onCanvas(page);
  assert.equal(await page.locator("#encrypt-title").count(), 0);
  assert.equal(hash(page), "#/");
  await page.locator("#cv-stage .tile.is-text .yc-r-display").getByText(`${HELLO}, Robin.`, { exact: true }).waitFor();
  assert.equal(await lang(page), "en");
  await shot(page, "w1-03-greeting-en");
  await page.getByRole("dialog", { name: "Where do you want your menu?" }).waitFor();
  assert.deepEqual(problems, []);
});

test("Connect to your home has a Back to the welcome, on a computer and on a phone; it goes once the device connects", { timeout: 60_000 }, async (t) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const { door, page, problems } = await setUp(t, { viewport });
    await page.goto(`${door.address}/`);
    await page.getByRole("link", { name: "Connect to your home" }).click();
    const card = page.locator(".pairing");
    await card.getByRole("heading", { name: "Connect this device" }).waitFor();
    const back = page.getByRole("link", { name: "Back" });
    assert.equal(await back.getAttribute("href"), "#/welcome");
    const [b, c] = await Promise.all([back.boundingBox(), card.boundingBox()]);
    assert.ok(b!.y + b!.height <= c!.y, `Back stands above the card at ${viewport.width}`);
    assert.ok(b!.height >= 32, "a target of at least 32px");
    await back.click();
    await page.getByRole("heading", { name: "Your own interface to the internet." }).waitFor();
    assert.equal(hash(page), "#/welcome");
    await page.getByRole("link", { name: "Connect to your home" }).click();
    await card.getByRole("textbox", { name: "Pairing link" }).fill(door.pairingLink());
    await card.getByRole("button", { name: "Connect" }).click();
    await card.getByText("This device is connected to your home.").waitFor();
    assert.equal(await back.count(), 0, "no way back once connected");
    assert.deepEqual(problems, []);
  }
});

test("in Dutch, the system's language: a pairing link pairs in the background, so no pairing step; the name goes to the home at once; the choice of language is kept", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { locale: "nl-NL" });
  await page.goto(door.pairingLink());
  await page.getByRole("heading", { name: "Het internet, zoals jij het wilt." }).waitFor();
  assert.equal(await lang(page), "nl");
  assert.doesNotMatch(page.url(), /code=|certificate=/, "the code leaves the address bar");
  await until(() => door.devices.length === 1);
  assert.equal(door.devices[0]!.name, "Deze browser");
  assert.equal(await page.getByRole("link", { name: "Verbinden met Your Canvas thuis" }).count(), 0);
  await page.getByRole("link", { name: "Maak een canvas" }).click();
  await page.getByRole("heading", { name: "Hoe mag ik je noemen?" }).waitFor();
  await page.getByText("Zo spreken je assistent en je canvas je aan.").waitFor();
  await page.getByRole("textbox", { name: "Je naam" }).fill("Robin");
  await page.locator(".intro .cv-hero h2").getByText(`${DAG}, Robin.`, { exact: true }).waitFor();
  if (process.env.YC_SHOTS) await page.waitForTimeout(1500);
  await shot(page, "w1-02-name-nl");
  await page.getByRole("link", { name: "Volgende stap" }).click();
  await page.getByRole("heading", { name: "Je eerste canvas" }).waitFor();
  await until(() => door.person.name === "Robin");
  await page.getByTitle("Oceaan").click();
  await page.locator(".intro .cv-hero h2").getByText(`${DAG}, Robin.`, { exact: true }).waitFor();
  assert.equal(await page.getByRole("textbox", { name: "Waar word je wakker?" }).getAttribute("placeholder"), "Amsterdam", "the sample is the placeholder, never a city kept");
  await page.getByRole("img", { name: "Voorbeeld van je canvas “Ochtend”" }).waitFor();
  await page.getByRole("link", { name: "Begin met een leeg canvas" }).click();
  await page.getByRole("heading", { name: "Ontdek meer mogelijkheden" }).waitFor();
  assert.equal(hash(page), "#/welcome/ai", "no pairing step: this device paired by itself");
  assert.equal((await kept(page)).empty, true);

  await page.getByRole("button", { name: "Taal: Nederlands" }).click();
  await page.getByRole("option", { name: "English" }).click();
  await page.getByRole("heading", { name: "Unlock more possibilities" }).waitFor();
  assert.equal(await lang(page), "en");
  await page.reload();
  await page.getByRole("heading", { name: "Unlock more possibilities" }).waitFor();

  await page.goto(`${door.address}/#/settings/language`);
  await page.getByRole("heading", { name: "General", exact: true, level: 1 }).waitFor();
  assert.equal(await lang(page), "en");
  const language = page.getByRole("combobox", { name: "Language", exact: true });
  assert.equal(await language.inputValue(), "en");
  assert.deepEqual(await language.locator("option").allTextContents(), ["English", "Nederlands"]);
  await language.selectOption("nl");
  await page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: "Instellingen" }).waitFor();
  assert.equal(await lang(page), "nl");
  await page.getByRole("heading", { name: "Algemeen", exact: true, level: 1 }).waitFor();
  assert.equal(await page.locator(".settings .view").getAttribute("lang"), null);
  assert.equal(await page.getByRole("combobox", { name: "Taal", exact: true }).inputValue(), "nl");
  await until(async () => (await page.getByRole("navigation", { name: "Instellingen" }).getByRole("link", { name: /^Algemeen/ }).textContent()) === "AlgemeenNederlands");
  await page.goto(`${door.address}/#/welcome`);
  await page.getByRole("heading", { name: "Het internet, zoals jij het wilt." }).waitFor();
  assert.equal(await lang(page), "nl");
  assert.deepEqual(problems, []);
});

test("a paired device with its first canvas goes to the shell, one without starts at the introduction, and either opens it at #/welcome; a harness already signed in shows so; leaving a sign-in cancels it", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  Object.assign(door.signIns.find((s) => s.harness === "claude code")!, { state: "present", kind: "subscription" });
  await pairFromLink(page, door.pairingLink());
  await page.reload();
  await page.getByRole("link", { name: "Create canvas" }).waitFor();
  await introDone(page);
  await page.goto("about:blank");
  await page.goto(`${door.address}/`);
  await onCanvas(page);

  await page.goto(`${door.address}/#/welcome/ai`);
  await page.getByText("Claude is connected").waitFor();
  await page.getByRole("link", { name: "Open my canvas" }).waitFor();
  await page.getByRole("button", { name: "Change", exact: true }).click();
  const claude = page.getByRole("link", { name: /^Claude/ });
  assert.match((await claude.textContent())!, /Signed in/);
  assert.match((await page.getByRole("link", { name: /^ChatGPT/ }).textContent())!, /A free account works/);

  await page.getByRole("link", { name: /^ChatGPT/ }).click();
  await page.getByRole("heading", { name: "Sign in with ChatGPT" }).waitFor();
  await page.getByRole("button", { name: "Copy link" }).click();
  await page.getByText("STND-4X7QK").waitFor();
  await page.getByRole("link", { name: "Back" }).click();
  await page.getByRole("heading", { name: "Unlock more possibilities" }).waitFor();
  await until(() => door.signInFlows().find((f) => f.harness === "codex")?.state === "cancelled");
  await page.getByRole("button", { name: "Change", exact: true }).click();
  await page.getByRole("link", { name: /^ChatGPT/ }).click();
  await page.getByRole("button", { name: "Copy link" }).waitFor();
  await page.goBack();
  await page.getByRole("heading", { name: "Unlock more possibilities" }).waitFor();
  await until(() => door.signInFlows().filter((f) => f.harness === "codex").every((f) => f.state === "cancelled") && door.engine.seen.filter((x) => x.url === "/assistant/sign-in.cancel").length === 2);

  await page.getByRole("link", { name: "Open my canvas" }).click();
  await onCanvas(page);
  assert.deepEqual(problems, []);
});

async function connectFirst(page: Page, door: StandInFrontDoor) {
  await page.goto(`${door.address}/`);
  await page.getByRole("link", { name: "Connect to your home" }).click();
  await page.getByRole("heading", { name: "Connect this device" }).waitFor();
  await page.getByRole("textbox", { name: "Pairing link" }).fill(door.pairingLink());
  await page.getByRole("button", { name: "Connect" }).click();
  await page.getByText("This device is connected to your home.").waitFor();
}

test("Connect to your home: a home that has a canvas opens it, with its name in the greeting; nothing else is asked", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.canvases.canvas({ name: "Thuis", wall: { photo: "denali" } });
  door.person.name = "Sam";
  await page.addInitScript(() => (localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-widget-menu-told", "seen")));
  await connectFirst(page, door);
  await onCanvas(page);
  assert.equal(hash(page), "#/");
  await page.locator("#cv-stage .tile.is-text .yc-r-display").getByText(`${HELLO}, Sam.`, { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("yourcanvas-first-canvas")), null, "no first canvas chosen");
  assert.deepEqual(problems, []);
});

test("Connect to your home: an empty home goes on with the name, the first canvas and the AI; never the pairing step again", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await connectFirst(page, door);
  await page.getByRole("heading", { name: "What should I call you?" }).waitFor();
  assert.equal(hash(page), "#/welcome/name");
  await page.getByRole("textbox", { name: "Your name" }).fill("Robin");
  await page.getByRole("link", { name: "Next" }).click();
  await page.getByRole("heading", { name: "Your first canvas" }).waitFor();
  await until(() => door.person.name === "Robin");
  await page.getByRole("link", { name: "Next" }).click();
  await page.getByRole("heading", { name: "Unlock more possibilities" }).waitFor();
  assert.equal(hash(page), "#/welcome/ai");
  assert.deepEqual(problems, []);
});

test("a home that cannot list its canvases for a moment (restarting) is not taken for an empty one: after Connect, and when a paired device opens, the canvas shows, not the introduction", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.canvases.canvas({ name: "Thuis", wall: { photo: "denali" } });
  await page.addInitScript(() => (localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-widget-menu-told", "seen")));
  const restarting = () => page.route(/\/assistant\/canvas\.list$/, (r) => r.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ code: "engine starting" }) }), { times: 1 });
  await restarting();
  await connectFirst(page, door);
  await onCanvas(page);
  assert.equal(hash(page), "#/");
  await restarting();
  await page.reload();
  await onCanvas(page);
  assert.equal(hash(page), "#/");
  assert.equal(await page.locator(".intro").count(), 0);
  assert.deepEqual(problems, []);
});

test("the name on a paired device whose home has one: the field starts with it, and a change typed here does not overwrite it", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.person.name = "Sam";
  await page.goto(door.pairingLink());
  await page.locator(".intro[data-paired]").waitFor();
  await page.getByRole("link", { name: "Create canvas" }).click();
  const field = page.getByRole("textbox", { name: "Your name" });
  await until(async () => (await field.inputValue()) === "Sam");
  await field.fill("Robin");
  await page.getByRole("link", { name: "Next" }).click();
  await page.getByRole("heading", { name: "Your first canvas" }).waitFor();
  await until(async () => (await page.evaluate(() => localStorage.getItem("yourcanvas-name"))) === null);
  assert.equal(door.person.name, "Sam", "a second device never overwrites the home's name");
  assert.deepEqual(problems, []);
});

const moving = (page: Page) => page.evaluate(() => document.getAnimations()
  .map((a) => (a as CSSAnimation).animationName)
  .filter((name) => name && !["fade-in", "fade-out", "m-fade-in", "m-fade-out"].includes(name)));

test("with reduced motion nothing drifts, slides or rises: short fades only, and a step changes at once", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { reducedMotion: "reduce" });
  await page.goto(`${door.address}/client/demo.html#/welcome`);
  await page.getByRole("heading", { name: "Your own interface to the internet." }).waitFor();
  assert.deepEqual(await moving(page), []);
  assert.equal(await page.locator(".belt.up .row").evaluate((el) => getComputedStyle(el).animationName), "none", "the rows stand still");
  await page.getByRole("link", { name: "Create canvas" }).click();
  assert.equal(await page.locator(".intro.m-leave").count(), 0, "no leaving first");
  await until(() => hash(page) === "#/welcome/name", 300);
  await page.getByRole("heading", { name: "What should I call you?" }).waitFor();
  assert.deepEqual(await moving(page), []);
  await page.getByRole("link", { name: "Skip for now" }).click();
  await page.getByRole("heading", { name: "Your first canvas" }).waitFor();
  assert.deepEqual(await moving(page), []);
  await page.getByRole("button", { name: /^Business/ }).click();
  assert.deepEqual(await moving(page), []);
  await page.getByRole("link", { name: "Next" }).click();
  await page.getByRole("heading", { name: "Unlock more possibilities" }).waitFor();
  assert.deepEqual(await moving(page), []);
  assert.equal(await page.locator(".ask span").first().textContent(), "Surf at Bondi, hour by hour", "the example stands still");
  await page.getByRole("button", { name: "Change", exact: true }).click();
  await page.getByRole("button", { name: /^OpenCode/ }).click();
  await page.getByRole("dialog", { name: "Use OpenCode" }).waitFor();
  assert.deepEqual(await moving(page), []);
  await page.keyboard.press("Escape");
  assert.equal(await page.getByRole("dialog", { name: "Use OpenCode" }).count(), 0, "gone at once");
  assert.deepEqual(problems, []);
});

async function stepTimes(page: Page, link: Locator, to: string): Promise<{ going: number; coming: number }> {
  const start = Date.now();
  await link.click();
  await until(() => hash(page) === to, 3000);
  const going = Date.now() - start;
  await page.locator(".intro main h1").waitFor();
  const coming = await page.evaluate(() => {
    const ends = [];
    for (let el: Element | null = document.querySelector(".intro main h1"); el; el = el.parentElement) {
      for (const a of el.getAnimations()) ends.push(Number(a.effect!.getComputedTiming().endTime));
    }
    return Math.max(0, ...ends);
  });
  return { going, coming };
}

test("a step never keeps you waiting: the next one shows within half a second; a new photo on the wall fades in only once it is decoded", { timeout: 60_000 }, async (t) => {
  const { door, page, problems, context } = await setUp(t);
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await context.route(/city-blue-hour[^/]*\.webp/, async (r) => (await held, r.continue()));
  await page.goto(`${door.address}/client/demo.html#/welcome`);
  await page.getByRole("heading", { name: "Your own interface to the internet." }).waitFor();
  for (const [name, to] of [["Create canvas", "#/welcome/name"], ["Skip for now", "#/welcome/canvas"]]) {
    const { going, coming } = await stepTimes(page, page.getByRole("link", { name }), to!);
    assert.ok(going < 400, `${name}: gone in ${going} ms`);
    assert.ok(coming <= 500, `${name}: the next heading in within ${coming} ms`);
  }
  const layers = () => page.locator(".intro .wall-sharp i").count();
  await page.getByTitle("City at blue hour").click();
  await page.waitForTimeout(400);
  assert.equal(await layers(), 1, "the old photo stays while the new one loads");
  release();
  await until(async () => (await layers()) === 2 || (await page.locator(".intro .wall-sharp i").first().evaluate((el) => el.style.background.includes("city-blue-hour"))));
  assert.deepEqual(problems, []);
});

test("by keyboard alone, with a white focus ring on the wall: the language, the steps, the swatches", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await page.goto(`${door.address}/client/demo.html?pairing=1`);
  await page.getByRole("heading", { name: "Your own interface to the internet." }).waitFor();
  const ring = () => page.evaluate(() => {
    const s = getComputedStyle(document.activeElement!);
    return { label: document.activeElement!.textContent!.trim() || document.activeElement!.getAttribute("aria-label"), outline: `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor}` };
  });

  await page.keyboard.press("Tab");
  assert.deepEqual(await ring(), { label: "English", outline: `solid 2px ${WHITE}` });
  await page.keyboard.press("Enter");
  const list = page.getByRole("listbox", { name: "Language" });
  await list.waitFor();
  assert.equal(await list.evaluate((el) => el === document.activeElement), true);
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Het internet, zoals jij het wilt." }).waitFor();
  assert.equal(await list.count(), 0);
  assert.equal((await ring()).label, "Nederlands", "focus is back on the picker");
  await page.keyboard.press("ArrowDown");
  const lijst = page.getByRole("listbox", { name: "Taal" });
  await lijst.waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await lijst.count(), 0);
  assert.equal(await lang(page), "nl");

  await page.keyboard.press("Tab");
  assert.deepEqual(await ring(), { label: "Maak een canvasMaak een canvas", outline: `solid 2px ${WHITE}` });
  await page.keyboard.press("Tab");
  assert.deepEqual(await ring(), { label: "Verbinden met Your Canvas thuis", outline: `solid 2px ${WHITE}` }, "the quiet way to pair first");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await until(() => page.getByRole("heading", { name: "Hoe mag ik je noemen?" }).evaluate((el) => el === document.activeElement));
  await page.keyboard.press("Tab");
  assert.equal(await page.getByRole("textbox", { name: "Je naam" }).evaluate((el) => el === document.activeElement), true);
  await until(async () => /rgb\(255, 255, 255\) 0px 0px 0px 2px inset/.test(await page.evaluate(() => getComputedStyle(document.activeElement!).boxShadow)));
  await page.keyboard.type("Robin");
  await page.keyboard.press("Enter");
  await until(() => page.getByRole("heading", { name: "Je eerste canvas" }).evaluate((el) => el === document.activeElement));
  await page.getByRole("radio", { name: "Meer" }).focus();
  await page.keyboard.press("ArrowRight");
  assert.equal(await page.getByRole("radio", { name: "Boven de wolken" }).isChecked(), true);
  const swatch = page.locator("label", { has: page.getByRole("radio", { name: "Boven de wolken" }) });
  assert.equal(await swatch.evaluate((el) => `${getComputedStyle(el).outlineStyle} ${getComputedStyle(el).outlineColor}`), `solid ${WHITE}`);
  await page.getByRole("link", { name: "Volgende stap" }).focus();
  await page.keyboard.press("Enter");

  await until(() => page.getByRole("heading", { name: "Verbind dit apparaat" }).evaluate((el) => el === document.activeElement));
  await page.keyboard.press("Tab");
  assert.equal(await page.getByRole("textbox", { name: "Koppellink" }).evaluate((el) => el === document.activeElement), true);
  await page.keyboard.type("https://sample.invalid/#code=1&certificate=" + "a".repeat(64));
  await page.keyboard.press("Enter");
  await until(() => page.getByRole("heading", { name: "Ontdek meer mogelijkheden" }).evaluate((el) => el === document.activeElement));
  await page.getByRole("link", { name: "Open mijn canvas" }).focus();
  await page.keyboard.press("Enter");
  await onCanvas(page);
  assert.deepEqual(problems, []);
});

test("a device whose storage keeps nothing still gets through the name and the first canvas", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await page.goto(door.pairingLink());
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException("no room", "QuotaExceededError");
    };
  });
  await page.getByRole("link", { name: "Create canvas" }).click();
  await page.getByRole("textbox", { name: "Your name" }).fill("Robin");
  await page.getByRole("link", { name: "Next" }).click();
  await page.getByRole("heading", { name: "Your first canvas" }).waitFor();
  await page.getByRole("link", { name: "Next" }).click();
  await page.getByRole("heading", { name: "Unlock more possibilities" }).waitFor();
  assert.equal(await kept(page), null);
  assert.equal(door.person.name, null, "a name it could not keep is not sent");
  assert.deepEqual(problems, []);
});

test("the first canvas offers how the widgets look: glass on the photo or light cards, the device's look (Settings › Appearance later); the preview and the canvas follow it, in English and Dutch", { timeout: 60_000 }, async (t) => {
  for (const lang of ["en", "nl"] as const) {
    const { door, page, problems } = await setUp(t, { colorScheme: "light", ...(lang === "nl" ? { locale: "nl-NL" } : {}) });
    await page.goto(door.pairingLink());
    await page.getByRole("link", { name: lang === "en" ? "Create canvas" : "Maak een canvas" }).click();
    await page.getByRole("textbox", { name: lang === "en" ? "Your name" : "Je naam" }).fill("Robin");
    await page.getByRole("link", { name: lang === "en" ? "Next" : "Volgende stap" }).click();
    const group = page.getByRole("group", { name: lang === "en" ? "How your widgets look" : "Hoe je widgets eruitzien" });
    const [glass, paper] = [group.getByRole("button", { name: lang === "en" ? "Glass on your photo" : "Glas op je foto" }), group.getByRole("button", { name: lang === "en" ? "Light cards" : "Lichte kaarten" })];
    assert.deepEqual([await glass.getAttribute("aria-pressed"), await paper.getAttribute("aria-pressed")], ["false", "true"]);
    await glass.click();
    await until(async () => (await glass.getAttribute("aria-pressed")) === "true");
    assert.deepEqual(JSON.parse(await page.evaluate(() => localStorage.getItem("yourcanvas-look") ?? "null")), { surface: "glass", tint: "wall" }, "kept as the device's look");
    assert.equal(await page.locator(".frame .cv").getAttribute("data-widgets"), "glass");
    await paper.click();
    await until(async () => (await page.locator(".frame .cv").getAttribute("data-widgets")) === "paper");
    const bg = await page.locator(".frame .cv .cv-tiles .tile").first().evaluate((el) => getComputedStyle(el).backgroundColor);
    assert.equal(bg, "rgb(255, 254, 250)");
    const foot = await page.locator("main.left .next-row").evaluate((r) => r.getBoundingClientRect().bottom);
    assert.ok(foot <= 900, `the step fits the window: ${foot}`);
    await shot(page, `b2a-intro-look-${lang}`);
    assert.deepEqual(problems, []);
  }
});

async function atAi(page: Page, door: StandInFrontDoor) {
  await introDone(page);
  await pairFromLink(page, door.pairingLink());
  await page.goto(`${door.address}/#/welcome/ai`);
}

test("Connect your AI and the default: start without AI sets none; the one signed in that a person goes on with becomes it; a home that has one keeps it; with two signed in none is chosen for the person", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const claude = door.signIns.find((s) => s.harness === "claude code")!;
  await atAi(page, door);
  await page.getByRole("link", { name: /Start without AI/ }).click();
  await onCanvas(page);
  assert.deepEqual(defaults(door), [], "none set");

  Object.assign(claude, { state: "present", kind: "subscription", provider: "anthropic" });
  await page.goto(`${door.address}/#/welcome/ai`);
  await page.getByText("Claude is connected").waitFor();
  await page.getByRole("link", { name: "Open my canvas" }).click();
  await onCanvas(page);
  assert.deepEqual(defaults(door), [{ harness: "claude code", cannotRun: "wait" }]);

  await page.goto(`${door.address}/#/welcome/ai`);
  await page.getByRole("button", { name: "Change", exact: true }).click();
  await page.getByRole("link", { name: /^ChatGPT/ }).click();
  await page.getByRole("button", { name: "Copy link" }).click();
  await page.getByText("STND-4X7QK").waitFor();
  door.codexEntered();
  await page.getByText("ChatGPT is connected to Your Canvas.").waitFor();
  await page.getByRole("link", { name: "Open my canvas" }).click();
  await onCanvas(page);
  assert.equal(door.assistants.state.harness, "claude code");
  assert.equal(defaults(door).length, 1, "nothing more sent");

  door.assistants.state.harness = null;
  await page.goto(`${door.address}/#/welcome/ai`);
  await page.getByText("ChatGPT is connected").waitFor();
  await page.getByText("Claude is connected").waitFor();
  await page.getByRole("link", { name: "Open my canvas" }).click();
  await onCanvas(page);
  assert.equal(door.assistants.state.harness, null);
  assert.equal(defaults(door).length, 1);
  assert.deepEqual(problems, []);
});

test("Connect another AI: under the connected ones, naming the ways not connected yet, it opens every way as Change does; gone once every way is connected", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const signIn = (h: "claude code" | "codex" | "opencode", provider: string) =>
    Object.assign(door.signIns.find((s) => s.harness === h)!, { state: "present", kind: h === "opencode" ? "key" : "subscription", provider });
  const another = page.getByRole("button", { name: /Connect another AI/ });

  signIn("claude code", "anthropic");
  await atAi(page, door);
  await page.getByText("Claude is connected").waitFor();
  assert.equal(await another.locator("small").textContent(), "ChatGPT, OpenCode");
  const card = await page.locator(".done .card").boundingBox(), row = await another.boundingBox(), on = await page.getByRole("link", { name: "Open my canvas" }).boundingBox();
  assert.ok(card!.y + card!.height <= row!.y && row!.y + row!.height <= on!.y, "between the card and the way on");
  assert.equal(Math.round(row!.width), Math.round(card!.width), "as wide as the card");
  assert.deepEqual((await measure(page, ".intro main")).failures, []);
  await shot(page, "oc-01-another-claude-en");
  await another.focus();
  await page.keyboard.press("Enter");
  await until(() => page.getByRole("link", { name: /^ChatGPT/ }).evaluate((el) => el === document.activeElement));
  assert.deepEqual(await page.locator(".ai-row b").allTextContents(), ["ChatGPT", "Claude", "OpenCode"]);
  await page.getByRole("button", { name: /^OpenCode/ }).click();
  await page.getByRole("dialog", { name: "Use OpenCode" }).waitFor();

  signIn("codex", "openai");
  await page.reload();
  await page.getByText("ChatGPT is connected").waitFor();
  assert.equal(await another.locator("small").textContent(), "OpenCode");
  await shot(page, "oc-02-another-two-en");

  signIn("opencode", "go");
  await page.reload();
  await page.getByText("ChatGPT is connected").waitFor();
  assert.equal(await another.locator("small").textContent(), "OpenCode");
  door.assistants.choose("opencode", { model: "kimi-k2" });
  await page.reload();
  await page.getByText("OpenCode is connected").waitFor();
  assert.equal(await another.count(), 0);
  await shot(page, "oc-03-another-none-en");
  assert.deepEqual(problems, []);
});

test("Connect another AI in Dutch, 390 wide: one line, the names on the right", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { viewport: { width: 390, height: 844 }, locale: "nl-NL" });
  Object.assign(door.signIns.find((s) => s.harness === "codex")!, { state: "present", kind: "subscription", provider: "openai" });
  await atAi(page, door);
  const another = page.getByRole("button", { name: /Nog een AI verbinden/ });
  await another.waitFor();
  assert.equal(await another.locator("small").textContent(), "Claude, OpenCode");
  const box = await another.boundingBox();
  assert.ok(box!.height < 64 && box!.x + box!.width <= 390, "one line, inside the screen");
  assert.deepEqual((await measure(page, ".intro main")).failures, []);
  await shot(page, "oc-04-another-390-nl");
  assert.deepEqual(problems, []);
});

const KEY = "sk-refused-stand-in-7c1e40a9";

async function ownLogo(where: Locator) {
  assert.equal(await where.locator(".glyph").count(), 0, "no key glyph");
  const tile = await where.locator(".logo").boundingBox();
  const logo = await where.locator(".logo svg svg").boundingBox();
  assert.deepEqual([tile!.width, tile!.height], [34, 34], "the tile of Claude's and ChatGPT's marks");
  assert.deepEqual([logo!.width, logo!.height], [16, 20], "4:5, whole pixels, at least 16 by 20");
  assert.ok(logo!.x - tile!.x >= 6 && logo!.y - tile!.y >= 6, "clear space around it");
  assert.deepEqual(await where.locator(".logo svg svg path").evaluateAll((ps) => ps.map((p) => p.getAttribute("fill"))), ["#4B4B4B", "#EEEEEE"]);
}
const GO_KEY = "go-stand-in-3b8f62d1e5";

const FREE_LINE = "A free model's provider may keep what it reads.";

test("OpenCode without a key in English: its free model preselected with the line that its provider may keep what it reads, and Use this model makes it the default; the step is the list as the mock-up, 1440 and 390", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await atAi(page, door);
  const way = page.getByRole("button", { name: /^OpenCode/ });
  await way.waitFor();
  assert.equal(await way.locator("small").textContent(), "Free to start, or use your own key");
  await ownLogo(way);
  await page.waitForTimeout(700);
  const rows = await page.locator(".ai-row").evaluateAll((els) => els.map((el) => {
    const r = el.getBoundingClientRect(), line = el.querySelector("small")!.getBoundingClientRect();
    return { height: Math.round(r.height), oneLine: line.height < 24 };
  }));
  assert.deepEqual(rows.map((r) => r.oneLine), [true, true, true], "each line on one line");
  const list = await page.locator(".ai-list").boundingBox(), skip = await page.getByRole("link", { name: /Start without AI/ }).boundingBox();
  assert.ok(skip!.y > list!.y + list!.height, "Start without AI under the list");
  assert.equal(await page.getByRole("link", { name: /Start without AI/ }).textContent(), "Start without AI", "its reason is not in the link");
  const note = await page.locator(".ai-note").boundingBox(), trust = await page.locator(".trust").boundingBox();
  assert.ok(note!.y >= trust!.y + trust!.height, "the advanced note under the trust line");
  assert.equal(await page.locator(".ai-note").evaluate((el) => getComputedStyle(el).fontSize), "13px");
  assert.ok(note!.y + note!.height <= 900, "everything in the window, no scrolling");
  assert.deepEqual((await measure(page, ".intro main")).failures, []);
  await shot(page, "v19-01-list-1440-glass-en");

  await way.click();
  const block = page.getByRole("dialog", { name: "Use OpenCode" });
  await block.getByText("Start with a free model. Or add your own key for more.").waitFor();
  assert.equal(await block.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID, "a trusted surface");
  const model = block.getByRole("combobox", { name: "Free model" });
  await until(async () => (await model.inputValue()) === "big-pickle");
  await block.getByText(FREE_LINE, { exact: true }).waitFor();
  assert.equal(await block.getByLabel("Key", { exact: true }).count(), 0, "no key asked for");
  assert.deepEqual((await measure(page, ".intro dialog.oc")).failures, []);
  await shot(page, "v19-02-free-1440-en");
  await model.click();
  await block.getByRole("listbox", { name: "Models" }).getByText("deepseek-v4.1-flash-free", { exact: true }).click();
  await until(async () => (await model.inputValue()) === "deepseek-v4.1-flash-free");
  await block.getByText(FREE_LINE, { exact: true }).waitFor();
  await block.getByRole("button", { name: "Use this model" }).click();
  await block.waitFor({ state: "hidden" });
  assert.deepEqual(door.assistants.set.filter((s) => s.command === "harness.choose").map((s) => s.input), [{ harness: "opencode", model: "deepseek-v4.1-flash-free", typed: true }]);
  assert.deepEqual(defaults(door), [{ harness: "opencode", cannotRun: "wait" }]);
  await page.getByText("OpenCode is connected").waitFor();
  assert.equal(await page.getByText(FREE_LINE).count(), 0, "the line is the window's only");
  assert.equal(await another(page).locator("small").textContent(), "ChatGPT, Claude");
  await shot(page, "v19-03-connected-1440-en");
  assert.deepEqual(problems, []);
});

const another = (page: Page) => page.getByRole("button", { name: /Connect another AI/ });

for (const [look, lang] of [["glass", "en"], ["paper", "nl"], ["paper", "en"], ["glass", "nl"]] as const) {
  test(`the AI step at 390 wide in ${look}, in ${lang === "en" ? "English" : "Dutch"}: the list, the link and the notes fit one screen without scrolling, each line on one line`, { timeout: 60_000 }, async (t) => {
    const { door, page, problems } = await setUp(t, { viewport: { width: 390, height: 844 }, locale: lang === "nl" ? "nl-NL" : "en-US", isMobile: true, hasTouch: true });
    await atAi(page, door);
    await page.evaluate((l) => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: l, tint: "wall" })), look);
    await page.reload();
    await page.locator(".ai-row").first().waitFor();
    await page.waitForTimeout(700);
    const lines = await page.locator(".ai-row small").evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height < 24));
    assert.deepEqual(lines, [true, true, true], "each line on one line");
    const note = await page.locator(".ai-note").boundingBox();
    assert.ok(note!.y + note!.height <= 844, "the note in the first screen");
    assert.deepEqual((await measure(page, ".intro main")).failures, []);
    await shot(page, `v19-04-list-390-${look}-${lang}`);
    await page.getByRole("button", { name: /^OpenCode/ }).click();
    const block = page.locator("dialog.oc");
    await block.getByText(lang === "nl" ? "De aanbieder van een gratis model kan bewaren wat het leest." : FREE_LINE, { exact: true }).waitFor();
    const box = await block.boundingBox();
    assert.ok(box!.x >= 0 && box!.x + box!.width <= 390, "inside the screen");
    assert.deepEqual((await measure(page, ".intro dialog.oc")).failures, []);
    await shot(page, `v19-05-free-390-${look}-${lang}`);
    assert.deepEqual(problems, []);
  });
}

test("OpenCode's block in English: the key on a trusted surface, a refused one said at once, leaving keeps the key without a default, another provider replaces it, a model from the list makes it the default; the key is nowhere after", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, console } = await setUp(t);
  await atAi(page, door);
  const way = page.getByRole("button", { name: /^OpenCode/ });
  await way.waitFor();
  await shot(page, "w87-01-ways-en");

  await way.click();
  const block = page.getByRole("dialog", { name: "Use OpenCode" });
  await block.getByRole("button", { name: "Use your own key" }).click();
  assert.equal(await block.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID, "a trusted surface");
  assert.equal(await block.evaluate((el) => getComputedStyle(el).backdropFilter), "none");
  assert.equal(await block.getByRole("radio", { name: "OpenRouter" }).isChecked(), true);
  await block.getByRole("radio", { name: "OpenCode Go" }).waitFor();
  const field = block.getByLabel("Key", { exact: true });
  assert.equal(await field.evaluate((el) => el === document.activeElement), true, "the focus starts in the key's field");
  assert.equal(await field.getAttribute("type"), "password");
  assert.equal(await field.getAttribute("autocomplete"), "off");
  await block.getByText("Paste it once. It goes to your home and is never shown again, not even to you or your assistant.").waitFor();
  assert.equal(await block.getByText(/spending limit|costs? money/).count(), 0, "no cost, not even for OpenRouter");
  assert.equal(await block.getByText(/Personal API keys/).count(), 0, "the subscription's words only for OpenCode Go");
  assert.equal(await block.getByRole("button", { name: "Add key" }).isDisabled(), true);
  assert.deepEqual((await measure(page, ".intro dialog.oc")).failures, []);
  await shot(page, "w87-02-key-en");

  await field.fill(KEY);
  await block.getByRole("button", { name: "Add key" }).click();
  await block.getByRole("alert").getByText("Refused. Tasks that use it wait until you replace it.", { exact: true }).waitFor();
  assert.equal(await block.getByText(/could not be read|HTTP 401/).count(), 0, "never the engine's own sentence");
  assert.equal(await block.getByRole("combobox").count(), 0, "no model for a refused key");
  assert.equal(await block.getByLabel("Key", { exact: true }).count(), 0, "the field is gone, and its key with it");
  await shot(page, "w87-03-key-refused-en");
  await nowhere(page, door, console, KEY);

  await block.getByRole("button", { name: "Close" }).click();
  await block.waitFor({ state: "hidden" });
  await until(() => way.evaluate((el) => el === document.activeElement));
  await way.getByText("Key refused").waitFor();
  assert.equal(await page.getByText("OpenCode is connected").count(), 0);
  assert.deepEqual(defaults(door), []);
  assert.equal(door.signIns.find((s) => s.harness === "opencode")!.provider, "openrouter");
  await shot(page, "w87-04-key-no-model-en");

  await way.click();
  await block.getByRole("alert").getByText("Refused. Tasks that use it wait until you replace it.", { exact: true }).waitFor();
  await block.getByRole("button", { name: "Replace" }).click();
  await until(() => block.getByLabel("Key", { exact: true }).evaluate((el) => el === document.activeElement));
  await block.getByRole("radio", { name: "OpenCode Go" }).check();
  await block.getByText("This replaces your OpenRouter key. OpenCode uses one key at a time.").waitFor();
  await block.getByText("Use a personal API key from your OpenCode account, under Account › Personal API keys. It uses your Go subscription.").waitFor();
  await shot(page, "w87-05-replace-en");
  await block.getByLabel("Key", { exact: true }).fill(GO_KEY);
  await block.getByRole("button", { name: "Replace key" }).click();
  await block.getByText("Key added · OpenCode Go").waitFor();
  const model = block.getByRole("combobox", { name: "Model" });
  await until(() => model.evaluate((el) => el === document.activeElement));
  const list = block.getByRole("listbox", { name: "Models" });
  await list.getByText("kimi-k2", { exact: true }).waitFor();
  await block.getByText("OpenCode Go's models that speak Google's API", { exact: false }).waitFor();
  await block.getByText("Type a model to use OpenCode").waitFor();
  assert.deepEqual(defaults(door), [], "no default without a model");
  assert.deepEqual((await measure(page, ".intro dialog.oc")).failures, []);
  await shot(page, "w87-06-model-list-en");

  assert.equal(await block.getByText(FREE_LINE).count(), 0, "no free model's line for OpenCode Go");
  await list.getByText("kimi-k2", { exact: true }).click();
  await block.getByRole("button", { name: "Use this model" }).click();
  await block.waitFor({ state: "hidden" });
  assert.deepEqual(door.assistants.set.filter((s) => s.command === "harness.choose").map((s) => s.input), [{ harness: "opencode", model: "kimi-k2", typed: true }]);
  assert.deepEqual(defaults(door), [{ harness: "opencode", cannotRun: "wait" }]);
  await page.getByText("OpenCode is connected").waitFor();
  await ownLogo(page.locator(".done .card"));
  const next = page.getByRole("link", { name: "Open my canvas" });
  await until(() => next.evaluate((el) => el === document.activeElement));
  assert.deepEqual((await measure(page, ".intro main")).failures, []);
  await shot(page, "w87-07-ready-en");
  await nowhere(page, door, console, KEY);
  await nowhere(page, door, console, GO_KEY);
  await next.click();
  await onCanvas(page);
  assert.equal(door.assistants.state.harness, "opencode");
  assert.deepEqual(problems, []);
});

test("OpenCode's block in Dutch: the card's own words; a model outside the list, typed; a home that has a default keeps it", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, console } = await setUp(t);
  Object.assign(door.signIns.find((s) => s.harness === "claude code")!, { state: "present", kind: "subscription", provider: "anthropic" });
  door.assistants.setDefault("claude code");
  await atAi(page, door);
  await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
  await page.reload();
  await page.getByText("Claude is verbonden").waitFor();
  await page.getByRole("button", { name: "Wijzigen", exact: true }).click();
  const way = page.getByRole("button", { name: /^OpenCode/ });
  assert.equal(await way.locator("small").textContent(), "Gratis starten, of met je eigen sleutel");
  await shot(page, "w87-08-ways-nl");
  await way.click();
  const block = page.getByRole("dialog", { name: "Gebruik OpenCode" });
  await block.getByText("Begin met een gratis model. Of voeg je eigen sleutel toe voor meer.").waitFor();
  await block.getByText("Gratis model", { exact: true }).waitFor();
  await block.getByRole("button", { name: "Gebruik je eigen sleutel" }).click();
  await block.getByText("Aanbieder", { exact: true }).waitFor();
  await block.getByText("Plak hem één keer. Hij wordt thuis bewaard en nooit meer getoond, ook niet aan jou of je assistent.").waitFor();
  assert.equal(await block.getByText(/bestedingslimiet|kost geld|geld kosten/).count(), 0, "no cost, not even for OpenRouter");
  assert.deepEqual((await measure(page, ".intro dialog.oc")).failures, []);
  await shot(page, "w87-09-key-nl");
  await block.getByLabel("Sleutel", { exact: true }).fill(GO_KEY);
  await block.getByRole("button", { name: "Sleutel toevoegen" }).click();
  await block.getByText("Sleutel toegevoegd · OpenRouter").waitFor();
  const model = block.getByRole("combobox", { name: "Model" });
  await block.getByRole("listbox", { name: "Modellen" }).getByText("anthropic/claude-sonnet-4.5").waitFor();
  await block.getByText("Van OpenRouter. Een andere modelnaam mag ook.").waitFor();
  await block.getByText("Typ een model om OpenCode te gebruiken").waitFor();
  assert.equal(await block.getByText(/kost geld|geld kosten/).count(), 0);
  await model.fill("mijn/eigen-model");
  await block.getByText("Niet in de lijst. Gebruik het zoals getypt.").waitFor();
  await shot(page, "w87-10-model-typed-nl");
  await page.keyboard.press("Enter");
  await model.fill("meta-llama/llama-3.3-70b-instruct:free");
  await page.keyboard.press("Enter");
  await block.getByText("De aanbieder van een gratis model kan bewaren wat het leest.", { exact: true }).waitFor();
  await model.fill("mijn/eigen-model");
  await page.keyboard.press("Enter");
  await until(async () => (await block.getByText("De aanbieder van een gratis model kan bewaren wat het leest.").count()) === 0);
  await block.getByRole("button", { name: "Gebruik dit model" }).click();
  await block.waitFor({ state: "hidden" });
  await page.getByText("OpenCode is verbonden").waitFor();
  assert.equal(await page.locator(".done").getByText(/kost geld|geld kosten/).count(), 0, "no cost on its card either");
  assert.equal(door.assistants.choices.opencode.model, "mijn/eigen-model");
  assert.equal(door.assistants.state.harness, "claude code", "the home's default stays");
  assert.deepEqual(defaults(door), []);
  assert.deepEqual((await measure(page, ".intro main")).failures, []);
  await shot(page, "w87-11-ready-nl");
  await page.getByRole("link", { name: "Open mijn canvas" }).click();
  await onCanvas(page);
  assert.equal(door.assistants.state.harness, "claude code");
  await nowhere(page, door, console, GO_KEY);
  assert.deepEqual(problems, []);
});

for (const scheme of ["light", "dark"] as const) {
  test(`a computer set to ${scheme}: ${scheme === "light" ? "the solid cards turn Paper, solid, with ink words and an ink main button; where you ask the assistant turns Paper in the picture; the wall, its words, the canvas and its tiles stay" : "the cards and pictures as built before"}`, { timeout: 90_000 }, async (t) => {
    const { door, page, problems } = await setUp(t, { colorScheme: scheme });
    const light = scheme === "light";
    const [cardBg, cardInk, mainBtn] = light ? [PAPER, INK, INK] : [SOLID, WHITE, WHITE];
    const style = (l: Locator, p: "backgroundColor" | "color" | "backdropFilter") => l.evaluate((el, p) => getComputedStyle(el)[p], p);
    const still = () => process.env.YC_SHOTS ? page.waitForTimeout(1200) : undefined;
    const solid = async (l: Locator, what: string) => {
      assert.equal(await style(l, "backgroundColor"), cardBg, `${what}: solid`);
      assert.equal(await style(l, "backdropFilter"), "none", `${what}: never see-through`);
      assert.equal(await style(l, "color"), cardInk, `${what}: its words`);
    };

    await page.goto(`${door.address}/`);
    await page.getByRole("heading", { name: "Your own interface to the internet." }).waitFor();
    assert.equal(await style(page.locator(".intro .mid h1"), "color"), WHITE);
    assert.equal(await style(page.locator(".intro .lang-field"), "color"), WHITE, "the language stays on the wall");
    await shot(page, `w2-01-welcome-${scheme}`);
    await page.getByRole("link", { name: "Create canvas" }).click();
    const name = page.getByRole("textbox", { name: "Your name" });
    await name.fill("Robin");
    assert.equal(await style(name, "color"), WHITE, "a field on the wall stays white");
    assert.equal(await style(page.locator(".intro .cv-tiles .tile").first(), "backgroundColor"), "rgba(26, 32, 44, 0.4)", "the canvas's tiles have no light form");
    await shot(page, `w2-02-name-${scheme}`);
    await still();
    await page.locator(".intro .left").evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).filter((a) => a.effect?.getComputedTiming().endTime !== Infinity).map((a) => a.finished.catch(() => undefined))));
    assert.deepEqual((await measure(page, ".intro .left")).failures, [], "the name field's edge and its words on the wall");

    await page.goto(`${door.address}/#/welcome/pair`);
    const pairing = page.locator(".pairing");
    await pairing.getByRole("heading", { name: "Connect this device" }).waitFor();
    await solid(pairing, "pairing");
    assert.equal(await style(pairing.getByRole("button", { name: "Connect" }), "backgroundColor"), mainBtn);
    await pairing.getByRole("textbox", { name: "Pairing link" }).fill(door.pairingLink());
    await pairing.getByText("Check that the certificate has this fingerprint.", { exact: false }).waitFor();
    assert.deepEqual((await measure(page, ".intro main")).failures, []);
    await still();
    await shot(page, `w2-03-pairing-${scheme}`);
    await pairing.getByRole("button", { name: "Connect" }).click();
    await page.locator(".intro[data-paired]").waitFor();

    await page.goto(`${door.address}/#/welcome/ai`);
    await page.getByRole("heading", { name: "Unlock more possibilities" }).waitFor();
    assert.equal(await style(page.locator(".intro .ask"), "backgroundColor"), light ? PAPER : "rgba(22, 26, 36, 0.78)", "where you ask");
    assert.equal(await style(page.locator(".intro .ask"), "color"), light ? INK : WHITE);
    assert.equal(await style(page.locator(".intro .chips span").first(), "color"), light ? INK : "rgba(255, 255, 255, 0.92)", "the examples");
    assert.equal(await style(page.locator(".intro .made .tile"), "backgroundColor"), "rgba(26, 32, 44, 0.45)", "the tile on the canvas stays");
    assert.equal(await style(page.locator(".intro .ai-row").first(), "color"), WHITE, "the ways stay on the wall");
    assert.deepEqual((await measure(page, ".intro main")).failures, []);
    if (process.env.YC_SHOTS) await page.waitForTimeout(3000);
    await shot(page, `w2-04-ai-${scheme}`);
    await page.getByRole("button", { name: "See what's possible" }).click();
    const about = page.getByRole("dialog", { name: "What your AI does here" });
    await about.getByText("Makes widgets from a sentence").waitFor();
    if (light) await solid(about, "what the AI does");
    assert.deepEqual((await measure(page, ".intro dialog.about")).failures, []);
    await still();
    await shot(page, `w2-05-about-${scheme}`);
    await page.keyboard.press("Escape");
    await about.waitFor({ state: "hidden" });
    await page.getByRole("button", { name: /^OpenCode/ }).click();
    const block = page.getByRole("dialog", { name: "Use OpenCode" });
    await block.getByRole("button", { name: "Use this model" }).waitFor();
    await solid(block, "OpenCode's block");
    assert.deepEqual((await measure(page, ".intro dialog.oc")).failures, []);
    await still();
    await shot(page, `w2-06-opencode-${scheme}`);
    await page.keyboard.press("Escape");
    await block.waitFor({ state: "hidden" });

    await page.getByRole("link", { name: /^Claude/ }).click();
    await page.getByRole("heading", { name: "Sign in with Claude" }).waitFor();
    await page.locator(".browser-picture .url").getByText("claude.stand-in.invalid/oauth/authorize").waitFor();
    assert.equal(await style(page.locator(".intro .browser"), "backgroundColor"), WHITE);
    if (process.env.YC_SHOTS) await page.waitForTimeout(1000);
    await shot(page, `w2-07-sign-in-${scheme}`);
    await still();
    assert.deepEqual((await measure(page, ".intro .left")).failures, [], "the sign-in's steps on the wall, the one still to come too");
    assert.deepEqual(problems, []);
  });
}

test("a look chosen on this device wins over the computer: cards light in Paper and Glass, the pictures in Paper; Dark and Tinted dark; none chosen, the computer's", { timeout: 120_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await page.goto(`${door.address}/#/welcome/pair`);
  const pairing = page.locator(".pairing");
  await pairing.getByRole("textbox", { name: "Pairing link" }).fill(door.pairingLink());
  await pairing.getByRole("button", { name: "Connect" }).click();
  await page.locator(".intro[data-paired]").waitFor();
  const style = (l: Locator, p: "backgroundColor" | "backdropFilter") => l.evaluate((el, p) => getComputedStyle(el)[p], p);
  const cases = [
    [undefined, "light", true, true],
    [undefined, "dark", false, false],
    ["paper", "dark", true, true],
    ["glass", "dark", true, false],
    ["dark", "light", false, false],
    ["tinted", "light", false, false],
    ["computer", "dark", false, false],
  ] as const;
  for (const [look, scheme, cards, pictures] of cases) {
    const name = `${look ?? "none"}, the computer ${scheme}`;
    await page.emulateMedia({ colorScheme: scheme });
    await page.evaluate((l) => (l ? localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: l, tint: "wall" })) : localStorage.removeItem("yourcanvas-look")), look);
    await page.goto(`${door.address}/#/welcome/ai`);
    await page.reload();
    await page.getByRole("heading", { name: "Unlock more possibilities" }).waitFor();
    assert.equal(await style(page.locator(".intro .ask"), "backgroundColor"), pictures ? PAPER : "rgba(22, 26, 36, 0.78)", `${name}: where you ask`);
    await page.getByRole("button", { name: /^OpenCode/ }).click();
    const block = page.getByRole("dialog", { name: "Use OpenCode" });
    await block.getByRole("button", { name: "Use this model" }).waitFor();
    assert.equal(await style(block, "backgroundColor"), cards ? PAPER : SOLID, `${name}: the card`);
    assert.equal(await style(block, "backdropFilter"), "none", `${name}: never see-through`);
    assert.deepEqual((await measure(page, ".intro dialog.oc")).failures, [], name);
    await page.keyboard.press("Escape");
    await block.waitFor({ state: "hidden" });
  }
  await page.evaluate(() => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: "glass", tint: "wall" })));
  await page.emulateMedia({ colorScheme: "light" });
  await page.reload();
  await page.getByRole("heading", { name: "Unlock more possibilities" }).waitFor();
  await shot(page, "l2-wizard-ai-glass");
  assert.deepEqual(problems, []);
});

test("OpenCode's block with OpenCode Go signs in with its OpenCode account in the same block: its page and one-time code, then on to its model as after a key; leaving it cancels the sign-in", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await atAi(page, door);
  await page.getByRole("button", { name: /^OpenCode/ }).click();
  const block = page.getByRole("dialog", { name: "Use OpenCode" });
  await block.getByRole("button", { name: "Use your own key" }).click();
  assert.equal(await block.getByRole("button", { name: "Sign in with OpenCode" }).count(), 0, "OpenRouter: a key only");
  await block.getByRole("radio", { name: "OpenCode Go" }).check();
  await block.getByText("Or paste a key").waitFor();
  await shot(page, "ocb-04-intro-go-en");

  await block.getByRole("button", { name: "Sign in with OpenCode" }).click();
  await block.getByText("OCST-7KQ2").waitFor();
  await until(() => block.getByRole("link", { name: "Open the page" }).evaluate((el) => el === document.activeElement));
  await block.getByRole("button", { name: "Cancel" }).click();
  await until(() => door.signInFlows().find((f) => f.harness === "opencode")?.state === "cancelled");
  await block.getByLabel("Key", { exact: true }).waitFor();
  await until(() => block.getByRole("button", { name: "Sign in with OpenCode" }).evaluate((el) => el === document.activeElement));

  await block.getByRole("button", { name: "Sign in with OpenCode" }).click();
  await block.getByText("Open this page and sign in with your OpenCode account. Choose the workspace that has OpenCode Go.").waitFor();
  assert.equal(await block.getByRole("link", { name: "Open the page" }).getAttribute("href"), "https://console.stand-in.invalid/device?user_code=OCST-7KQ2");
  await block.getByRole("button", { name: "Copy the code" }).waitFor();
  assert.deepEqual((await measure(page, ".intro dialog.oc")).failures, []);
  await shot(page, "ocb-05-intro-sign-in-en");
  door.openCodeEntered();
  await block.getByText("Signed in with your OpenCode account").waitFor();
  const model = block.getByRole("combobox", { name: "Model" });
  await until(() => model.evaluate((el) => el === document.activeElement));
  await block.getByRole("listbox", { name: "Models" }).getByText("kimi-k2", { exact: true }).click();
  await block.getByRole("button", { name: "Use this model" }).click();
  await block.waitFor({ state: "hidden" });
  await page.getByText("OpenCode is connected").waitFor();
  assert.deepEqual(defaults(door), [{ harness: "opencode", cannotRun: "wait" }]);
  assert.deepEqual([door.signIns.find((s) => s.harness === "opencode")!.kind, door.signIns.find((s) => s.harness === "opencode")!.provider], ["subscription", "go"]);
  assert.deepEqual(problems, []);
});

test("OpenCode's sign-in in Dutch, 390 wide: the block fits, its words Dutch", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { viewport: { width: 390, height: 844 }, locale: "nl-NL" });
  await atAi(page, door);
  await page.getByRole("button", { name: /^OpenCode/ }).click();
  const block = page.getByRole("dialog", { name: "Gebruik OpenCode" });
  await block.getByRole("button", { name: "Gebruik je eigen sleutel" }).click();
  await block.getByRole("radio", { name: "OpenCode Go" }).check();
  await block.getByRole("button", { name: "Inloggen met OpenCode" }).click();
  await block.getByText("Open deze pagina en log in met je OpenCode-account. Kies de werkruimte met OpenCode Go.").waitFor();
  await block.getByText("OCST-7KQ2").waitFor();
  const box = await block.boundingBox();
  assert.ok(box!.x >= 0 && box!.x + box!.width <= 390, "inside the screen");
  assert.deepEqual((await measure(page, ".intro dialog.oc")).failures, []);
  await shot(page, "ocb-06-intro-sign-in-390-nl");
  assert.deepEqual(problems, []);
});

test("on a touch screen the quiet links take a tap 44 pixels high and keep their look (UX-20)", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await page.goto(`${door.address}/client/demo.html#/welcome/name`);
  await page.getByRole("heading", { name: "What should I call you?" }).waitFor();
  const tap = async (name: string) => (await page.getByRole("link", { name }).evaluate((a) => a.scrollIntoView({ block: "center" })), await page.waitForTimeout(700), page.getByRole("link", { name })).evaluate((a) => {
    const r = a.getBoundingClientRect();
    const at = (y: number) => a.contains(document.elementFromPoint(r.left + r.width / 2, y));
    return { small: r.height < 44, above: at(r.top - 7), below: at(r.bottom + 7) };
  });
  assert.deepEqual(await tap("Skip for now"), { small: true, above: true, below: true });
  await page.getByRole("link", { name: "Skip for now" }).click();
  await page.getByRole("heading", { name: "Your first canvas" }).waitFor();
  assert.deepEqual(await tap("Start with an empty canvas"), { small: true, above: true, below: true });
  assert.deepEqual(problems, []);
});

test("welcome steps at 1280x752 and 1280x800 (Windows maximised 1280x800) fit with no scrollbars", { timeout: 60_000 }, async (t) => {
  for (const [width, height] of [[1280, 752], [1280, 800]] as const) {
    const { door, page, problems } = await setUp(t, { viewport: { width, height }, reducedMotion: "reduce" });
    await page.goto(door.address);
    await page.getByRole("link", { name: "Create canvas" }).waitFor();
    for (const hash of ["#/welcome", "#/welcome/name", "#/welcome/canvas", "#/welcome/pair"]) {
      await page.evaluate((h) => void (location.hash = h), hash);
      await page.waitForTimeout(150);
      const fit = await page.evaluate(() => {
        const de = document.documentElement;
        const intro = document.querySelector<HTMLElement>(".intro")!;
        const left = document.querySelector<HTMLElement>(".intro .left");
        return {
          docX: de.scrollWidth - de.clientWidth, docY: de.scrollHeight - de.clientHeight,
          introX: intro.scrollWidth - intro.clientWidth, introY: intro.scrollHeight - intro.clientHeight,
          leftBottom: left ? Math.round(left.getBoundingClientRect().bottom) : 0,
        };
      });
      assert.deepEqual([fit.docX, fit.docY, fit.introX, fit.introY], [0, 0, 0, 0], `${hash} at ${width}x${height}: ${JSON.stringify(fit)}`);
      assert.ok(fit.leftBottom <= height, `${hash} at ${width}x${height} fits vertically: ${fit.leftBottom} <= ${height}`);
    }
    assert.deepEqual(problems, []);
  }
});

test("on a 360px phone, Your first canvas Next never overlaps Upload or Start with an empty canvas, and Sources headings keep their subtitle clean", { timeout: 60_000 }, async (t) => {
  for (const lang of ["en", "nl"] as const) {
    const { door, page, problems } = await setUp(t, {
      viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true,
      locale: lang === "nl" ? "nl-NL" : "en-US", reducedMotion: "reduce",
    });
    await page.goto(door.address);
    await page.getByRole("link", { name: lang === "en" ? "Create canvas" : "Maak een canvas" }).waitFor();
    await page.evaluate(() => void (location.hash = "#/welcome/canvas"));
    await page.getByRole("heading", { name: lang === "en" ? "Your first canvas" : "Je eerste canvas" }).waitFor();
    const layout = await page.evaluate(() => {
      const r = (sel: string) => document.querySelector<HTMLElement>(sel)!.getBoundingClientRect();
      const hit = (a: DOMRect, b: DOMRect) => !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
      const next = r(".intro .next-row .yc-btn");
      const alt = r(".intro .next-row .alt");
      const up = r(".intro .sw .up");
      const colours = r(".intro .sw.colours");
      return {
        docX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        overlapsUp: hit(next, up) || hit(alt, up),
        overlapsColours: hit(next, colours) || hit(alt, colours),
        overlapsAlt: hit(next, alt),
        altRight: Math.round(alt.right),
      };
    });
    assert.equal(layout.docX, 0, `${lang} 360px no horizontal overflow`);
    assert.equal(layout.overlapsUp, false, `${lang} 360px Next/alt must not overlap Upload`);
    assert.equal(layout.overlapsColours, false, `${lang} 360px Next/alt must not overlap colour swatches`);
    assert.equal(layout.overlapsAlt, false, `${lang} 360px Next must not overlap empty-canvas link`);
    assert.ok(layout.altRight <= 360, `${lang} 360px empty-canvas link fits inside 360px (${layout.altRight})`);

    await page.goto("about:blank");
    await pairFromLink(page, door.pairingLink());
    await page.evaluate(() => void (location.hash = "#/sources"));
    const head = page.locator(".src-group-head").first();
    await head.waitFor();
    const heading = await head.evaluate((h) => {
      const span = h.querySelector("span")!.getBoundingClientRect();
      const small = h.querySelector("small")!.getBoundingClientRect();
      return { spanTop: Math.round(span.top), spanBottom: Math.round(span.bottom), smallTop: Math.round(small.top), smallLeft: Math.round(small.left), spanLeft: Math.round(span.left) };
    });
    assert.ok(heading.smallTop >= heading.spanBottom || heading.smallTop >= heading.spanTop, `${lang} 360px Sources heading subtitle aligns cleanly`);
    assert.equal(heading.smallLeft, heading.spanLeft, `${lang} 360px Sources signed-in subtitle sits cleanly below heading`);
    assert.deepEqual(problems, []);
  }
});
