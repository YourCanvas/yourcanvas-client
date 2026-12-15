import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type Locator, type Page } from "playwright-core";
import type { Session } from "@yourcanvas/protocol/contracts/connection-engine";
import { STAND_IN_ICONS } from "../../src/page/demo/reads.ts";
import { builtClient } from "../support/build.ts";
import { measure } from "../support/contrast.ts";
import { testDir, until } from "../support/dir.ts";
import { introDone, pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const SOLID = /^rgb\(/;
const PASSWORD = "stand-in-pw-7c41e9a2d0";
const NEW_PASSWORD = "stand-in-pw-new-3b88f015";
const FAVICON = STAND_IN_ICONS.weather!.sha256;
const iconOf = (id: string, sha256 = FAVICON) => `/supervisor/gallery/icon/${id}?v=${sha256}`;

function icons(door: StandInFrontDoor, sources: Record<string, unknown>) {
  door.gallery.answer = { ...door.gallery.answer, index: { ...(door.gallery.answer.index as object), sources: Object.entries(sources).map(([id, icon]) => ({ id, icon })) } };
}
const MIN = 60_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const session = (state: Session["state"], ms?: number, kind: "read" | "sign-in" = "read"): Session =>
  ({ state, since: ago(ms ?? MIN), ...(ms === undefined ? {} : { evidence: { kind, at: ago(ms) } }) });
const empty = { type: "object", properties: {} };

function world(door: StandInFrontDoor, { many = false } = {}) {
  const e = door.engine;
  Object.assign(e.packages[0]!, { name: "Webmail", kind: "signed-in" });
  icons(door, { webmail: FAVICON });
  e.packages.push(
    { id: "bieb", name: "Bibliotheek Utrecht", kind: "signed-in", category: "tools", settings: empty, operations: [] },
    { id: "forum", name: "Forum", kind: "signed-in", category: "social", settings: empty, operations: [] },
    { id: "weather", name: "Weather", kind: "open", category: "weather", settings: empty, operations: [] },
  );
  const add = (id: string, source: string, name: string, s: Session) => e.accounts.push({ id, source, name, settings: {}, addedAt: ago(9 * 24 * 60 * MIN), session: s });
  e.accounts[0]!.session = session("signed-in", 12 * MIN);
  add("acc-2", "webmail", "anna.devries@ontwerpstudio-devries-en-vanleeuwen-en-partners.nl", session("signed-out", 2 * 24 * 60 * MIN));
  add("acc-3", "bieb", "S. de Vries", session("challenge", 5 * MIN));
  add("acc-4", "bieb", "sdevries", session("never-signed-in"));
  if (many) {
    add("acc-5", "webmail", "werk@webmail.test", session("signed-in", 3 * 24 * 60 * MIN, "sign-in"));
    add("acc-6", "webmail", "club@webmail.test", session("signed-in", 40 * MIN));
    add("acc-7", "bieb", "kinderen", session("never-signed-in"));
    add("acc-8", "bieb", "S. de Vries (werk)", session("other-account", 3 * 60 * MIN));
    add("acc-9", "forum", "sanne_dv", session("signed-in", 2 * 7 * 24 * 60 * MIN, "sign-in"));
    add("acc-10", "forum", "sanne_dv_2", session("signed-in", 25 * MIN));
  }
}

async function setUp(t: TestContext, { lang = "en" as "en" | "nl", look = "dark", many = false } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  world(door, { many });
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", reducedMotion: "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  const console: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("console", (m) => console.push(m.text()));
  await pairFromLink(page, door.pairingLink());
  await page.evaluate(({ l, s }) => (localStorage.setItem("yourcanvas-language", l), localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: s, tint: "wall" }))), { l: lang, s: look });
  await page.goto(`${door.address}/#/sources`);
  await page.reload();
  await page.getByRole("dialog", { name: lang === "nl" ? "Bronnen" : "Sources" }).getByRole("heading", { name: lang === "nl" ? "Je bronnen" : "Your sources", exact: true, level: 1 }).waitFor();
  return { door, page, problems, console };
}

const lists = (page: Page) => page.locator(".src-group").getByRole("list");
const row = (page: Page, name: string) => page.locator(".src-group .src-row").filter({ has: page.locator(`a.src-open[title="${name}"]`) });
const said = (rows: Locator) => rows.evaluateAll((els) => els.map((el) => [el.querySelector(".src-who")?.textContent, el.querySelector(".src-sub")?.textContent ?? "",
  el.querySelector(".src-state")?.textContent ?? "", el.querySelector(".src-act")?.textContent ?? "", el.querySelector(".src-when")?.textContent ?? ""]));
async function passwordOf(page: Page, account: string): Promise<Locator> {
  await page.evaluate((id) => void (location.hash = `#/sources/${id}`), account);
  await page.locator(".acct-page").waitFor();
  return page.locator(".acct-page .src-pw");
}
const dialog = (page: Page, name: string | RegExp) => page.getByRole("dialog", { name });

async function nowhere(page: Page, door: StandInFrontDoor, console: string[], password: string) {
  const kept = await page.evaluate(() => [location.href, document.cookie, JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }),
    document.documentElement.outerHTML, [...document.querySelectorAll("input")].map((i) => i.value).join("\n")].join("\n"));
  assert.ok(!kept.includes(password), "not in the page, its fields, its address or its storage");
  assert.ok(!console.some((l) => l.includes(password)), "not in the console");
  assert.ok(!door.requests.some((r) => r.includes(password)), "not in a request's address");
  assert.ok(!JSON.stringify(door.engine.seen.map((s) => [s.url, s.headers])).includes(password), "nothing of it reached the connection engine");
}

async function contrast(page: Page, root: string, what: string) {
  await page.waitForTimeout(300);
  const m = await measure(page, root);
  assert.deepEqual(m.failures, [], `${what}: ${m.text.ratio.toFixed(2)} ${m.text.what}; ${m.edge.ratio.toFixed(2)} ${m.edge.what}`);
}

test("two groups: a row per account with the source's name and the account's, and its label as a dot and a word; the button its state asks for under Needs you; a site with no account and an open source in a row of their own; no password on the list", { timeout: 60_000 }, async (t) => {
  const { page, problems } = await setUp(t);
  await row(page, "anna@webmail.test").waitFor();
  assert.deepEqual(await page.locator(".src-group-head").allTextContents(), ["Sites you're signed in to with your own account", "Open sources nothing to sign in to"]);
  assert.deepEqual(await lists(page).evaluateAll((els) => els.map((el) => el.getAttribute("aria-labelledby") && document.getElementById(el.getAttribute("aria-labelledby")!)?.textContent)),
    ["Sites you're signed in to", "Open sources"], "each list named by its heading");
  assert.deepEqual(await said(lists(page).first().getByRole("listitem")), [
    ["Webmail", "anna@webmail.test", "Works", "", ""],
    ["Webmail", "anna.devries@ontwerpstudio-devries-en-vanleeuwen-en-partners.nl", "Signed out", "", ""],
    ["Bibliotheek Utrecht", "S. de Vries", "Robot check", "", ""],
    ["Bibliotheek Utrecht", "sdevries", "Not signed in", "", ""],
    ["Forum", "No account yet.", "", "", ""],
  ], "one row, one way: what to do is on the account's page and under Needs you");
  const weather = "The weather now and in the coming hours, with sunrise and sunset.";
  await lists(page).nth(1).locator(".src-sub", { hasText: weather }).waitFor();
  assert.deepEqual(await said(lists(page).nth(1).getByRole("listitem")), [["Weather", weather, "", "", ""]], "what it is for in place of No account needed; Forum, which says nothing, keeps its line");
  const tones = await page.locator(".src-group .src-state .s-chip").evaluateAll((els) => els.map((el) => el.getAttribute("data-tone")));
  assert.deepEqual(tones, ["ok", "wait", "wait", null], "works is green, a sign-in that needs you calls for attention, never signed in is plain");
  const heights = await page.locator(".src-group .src-row").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().height)));
  assert.ok(heights.every((h) => h === 56), `the rows: ${heights}`);
  const long = row(page, "anna.devries@ontwerpstudio-devries-en-vanleeuwen-en-partners.nl");
  assert.equal(await long.locator(".src-sub").evaluate((el) => el.scrollWidth <= el.clientWidth || getComputedStyle(el).textOverflow === "ellipsis"), true, "a long name is whole, or ends in an ellipsis where it does not fit");
  assert.equal(await long.getByRole("link").getAttribute("title"), "anna.devries@ontwerpstudio-devries-en-vanleeuwen-en-partners.nl", "and can be read whole");

  const icon = row(page, "anna@webmail.test").locator(".src-ico");
  assert.equal(await icon.locator("img").getAttribute("src"), iconOf("webmail"));
  assert.deepEqual(await icon.evaluate((el) => [el.getBoundingClientRect().width, el.getBoundingClientRect().height]), [28, 28], "the site's own icon, bare");
  assert.equal(await icon.locator("img").evaluate((el) => (el as HTMLImageElement).naturalWidth > 0), true, "the favicon is drawn");
  assert.equal(await row(page, "S. de Vries").locator(".src-ico").textContent(), "B");
  assert.equal(await row(page, "Weather").locator(".src-ico").textContent(), "W");

  assert.equal(await page.locator(".src-group .src-pwc").count(), 0);
  assert.equal(await page.getByRole("button", { name: /password/i }).count(), 0);
  for (const [name, id] of [["Forum", "forum"], ["Weather", "weather"]]) {
    assert.equal(await row(page, name!).getByRole("link").getAttribute("href"), `#/sources/source/${id}`, `${name}: opens the source's page (26 November 2026)`);
  }
  assert.equal(await page.getByRole("combobox", { name: "Site" }).count(), 0);
  assert.equal(await page.getByRole("textbox", { name: "Your name on the site" }).count(), 0);
  await shot(page, "s1-list");

  await page.evaluate(() => void (location.hash = "#/sources/needs"));
  await page.getByRole("heading", { name: "Needs you", level: 1 }).waitFor();
  assert.deepEqual(await said(lists(page).first().getByRole("listitem")), [
    ["Webmail", "anna.devries@ontwerpstudio-devries-en-vanleeuwen-en-partners.nl", "Signed out", "Sign in again", ""],
    ["Bibliotheek Utrecht", "S. de Vries", "Robot check", "Sign in again", ""],
  ], "Needs you keeps the one button each state asks for");
  const again = long.getByRole("button", { name: "Sign in again" });
  const by = await again.getAttribute("aria-describedby");
  assert.equal(await page.locator(`[id="${by}"]`).textContent(), "Webmail anna.devries@ontwerpstudio-devries-en-vanleeuwen-en-partners.nl", "described by its row");
  await again.click();
  const signIn = page.getByRole("dialog", { name: "Sign in as anna.devries@ontwerpstudio-devries-en-vanleeuwen-en-partners.nl" });
  await signIn.waitFor();
  assert.equal(await page.evaluate(() => location.hash), "#/sources/needs");
  await signIn.getByRole("button", { name: "Close window" }).click();
  await signIn.waitFor({ state: "detached" });
  await page.evaluate(() => void (location.hash = "#/sources"));
  await row(page, "S. de Vries").locator(".src-text").click();
  await page.getByRole("heading", { name: "Bibliotheek Utrecht", level: 1 }).waitFor();
  await page.locator(".acct-page .dh").getByText(/^S\. de Vries\.$/).waitFor();
  assert.equal(await page.evaluate(() => location.hash), "#/sources/acc-3");
  assert.deepEqual(problems, []);
});

test("a password saved, replaced and removed on the account's page, on a trusted surface, never shown again; refusals in the supervisor's sentences", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, console } = await setUp(t);
  await page.clock.install();
  await page.reload();
  const anna = await passwordOf(page, "acc-1");
  await anna.getByRole("button", { name: "Save a password" }).click();
  const save = dialog(page, "Save a password for Webmail");
  await save.waitFor();
  assert.match(await save.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID, "a solid, trusted surface");
  assert.equal(await save.getByLabel("Username").inputValue(), "anna@webmail.test", "the account's name to start from");
  const field = save.getByLabel("Password");
  assert.equal(await field.getAttribute("type"), "password");
  assert.equal(await field.getAttribute("autocomplete"), "off");
  assert.equal(await field.evaluate((el) => el === document.activeElement), true, "the password's field has the focus");
  assert.equal(await save.getByRole("button", { name: "Save", exact: true }).isDisabled(), true, "nothing to save yet");
  await save.getByText("Next time you sign in to Webmail, Your Canvas can fill in your password. Your home keeps it and never shows it again, not even to you or your assistant.").waitFor();
  await field.fill(PASSWORD);
  await shot(page, "w84-save");
  await save.getByRole("button", { name: "Save", exact: true }).click();
  await save.waitFor({ state: "detached" });
  assert.deepEqual(door.logins.get("acc-1") && { ...door.logins.get("acc-1"), savedAt: "" }, { username: "anna@webmail.test", password: PASSWORD, savedAt: "" }, "the supervisor has it");
  await anna.getByText("Saved. It is never shown.").waitFor();
  const control = anna.getByRole("button", { name: "Password saved" });
  await control.waitFor();
  assert.equal(await control.evaluate((el) => el === document.activeElement), true, "the focus stays on its control");
  assert.equal(await control.getAttribute("aria-haspopup"), "menu");
  await shot(page, "w84-saved");
  await nowhere(page, door, console, PASSWORD);
  await anna.getByText("Saved. It is never shown.").waitFor({ state: "detached", timeout: 8000 });

  await control.click();
  const menu = page.getByRole("menu", { name: "The saved password of anna@webmail.test" });
  await menu.waitFor();
  assert.equal(await control.getAttribute("aria-expanded"), "true");
  assert.equal(await menu.getByRole("menuitem", { name: "Replace" }).evaluate((el) => el === document.activeElement), true);
  await shot(page, "w84-menu");
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "detached" });
  assert.equal(await control.evaluate((el) => el === document.activeElement), true);
  await control.click();
  await menu.getByRole("menuitem", { name: "Replace" }).click();
  const replace = dialog(page, "Replace the password for Webmail");
  await replace.getByLabel("Username").fill("anna");
  await replace.getByLabel("Password").fill(NEW_PASSWORD);
  await shot(page, "w84-replace");
  await replace.getByRole("button", { name: "Replace" }).click();
  await replace.waitFor({ state: "detached" });
  await anna.getByText("Replaced. It is never shown.").waitFor();
  assert.equal(door.logins.get("acc-1")?.password, NEW_PASSWORD);
  assert.equal(door.logins.get("acc-1")?.username, "anna");
  await nowhere(page, door, console, NEW_PASSWORD);

  await control.click();
  await menu.getByRole("menuitem", { name: "Remove" }).click();
  const remove = dialog(page, "Remove the saved password?");
  await remove.getByText("You stay signed in for now. Next time you sign in to Webmail, you type the password yourself.").waitFor();
  assert.match(await remove.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID);
  assert.equal(await remove.getByRole("button", { name: "Keep it" }).evaluate((el) => el === document.activeElement), true, "Keep it has the focus");
  await shot(page, "w84-remove");
  await remove.getByRole("button", { name: "Keep it" }).click();
  assert.ok(door.logins.has("acc-1"), "kept");
  await control.click();
  await menu.getByRole("menuitem", { name: "Remove" }).click();
  await remove.getByRole("button", { name: "Remove" }).click();
  await remove.waitFor({ state: "detached" });
  await anna.getByText("Removed.").waitFor();
  assert.equal(door.logins.has("acc-1"), false);
  const again = anna.getByRole("button", { name: "Save a password" });
  assert.equal(await again.evaluate((el) => el === document.activeElement), true, "the focus stays on its control");
  await shot(page, "w84-removed");

  door.logins.set("acc-1", { username: "anna", password: "from-the-terminal", savedAt: new Date().toISOString() });
  await again.click();
  await save.getByLabel("Password").fill(PASSWORD);
  await save.getByRole("button", { name: "Save", exact: true }).click();
  await save.getByRole("alert").getByText("A password is saved for this account already. Replace it, or remove it first.").waitFor();
  assert.equal(await save.getByLabel("Password").inputValue(), "", "the field is emptied once sent, whatever the answer");
  await shot(page, "w84-save-refused");
  await save.getByRole("button", { name: "Cancel" }).click();
  await page.clock.fastForward(30_000);
  await anna.getByRole("button", { name: "Password saved" }).waitFor();
  door.flags.loginsEngineDown = true;
  await anna.getByRole("button", { name: "Password saved" }).click();
  await menu.getByRole("menuitem", { name: "Replace" }).click();
  await replace.getByLabel("Password").fill(PASSWORD);
  await replace.getByRole("button", { name: "Replace" }).click();
  await replace.getByRole("alert").getByText("Your connections can't be reached right now. Try again in a moment.").waitFor();
  await replace.getByRole("button", { name: "Cancel" }).click();
  assert.equal(door.logins.get("acc-1")?.password, "from-the-terminal", "nothing changed");
  await nowhere(page, door, console, PASSWORD);

  door.flags.loginsUnread = true;
  door.engine.emit("session state", { account: "acc-1", state: "signed-in", since: new Date().toISOString() });
  await page.getByRole("alert").getByText("Your home can't tell right now which passwords are saved. Your home ran into a problem. Try again in a moment.").waitFor();
  await until(async () => (await page.locator(".acct-page .src-pwc").count()) === 0);
  await shot(page, "w84-unread");
  assert.deepEqual(problems, []);
});

test("ten accounts: one row each, 56px, the labels and the chevrons lined up; the favicon comes with the gallery's list, and one that does not load is the letter", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { many: true });
  await row(page, "sanne_dv_2").waitFor();
  const rows = page.locator(".src-group .src-row");
  assert.equal(await rows.count(), 11, "ten accounts and the open source");
  const shape = await rows.evaluateAll((els) => els.map((el) => ({
    h: Math.round(el.getBoundingClientRect().height),
    state: el.querySelector(".src-state") && Math.round(el.querySelector(".src-state")!.getBoundingClientRect().right),
    chevron: Math.round(el.querySelector(".src-chevron")!.getBoundingClientRect().right),
  })));
  assert.ok(shape.every((r) => r.h === 56), `56px: ${JSON.stringify(shape)}`);
  assert.equal(new Set(shape.map((r) => r.state).filter(Boolean)).size, 1, "the accounts' labels end in one line");
  assert.equal(new Set(shape.map((r) => r.chevron)).size, 1, "the chevrons too");
  assert.deepEqual(await said(row(page, "S. de Vries (werk)")), [["Bibliotheek Utrecht", "S. de Vries (werk)", "Another account", "", ""]]);
  assert.deepEqual(await said(row(page, "kinderen")), [["Bibliotheek Utrecht", "kinderen", "Not signed in", "", ""]]);
  assert.deepEqual(await said(row(page, "werk@webmail.test")), [["Webmail", "werk@webmail.test", "Works", "", ""]], "a sign-in is no read");
  await shot(page, "s1-ten");

  assert.equal(await row(page, "sanne_dv").locator(".src-ico").textContent(), "F");
  icons(door, { webmail: FAVICON, forum: FAVICON, bieb: "0".repeat(64), weather: "javascript:alert(1)" });
  const asked = door.gallery.asked;
  await page.evaluate(() => void (location.hash = "#/ideas"));
  await until(async () => door.gallery.asked > asked);
  await page.evaluate(() => void (location.hash = "#/sources"));
  await row(page, "sanne_dv").locator(".src-ico img").waitFor();
  assert.equal(await row(page, "sanne_dv").locator(".src-ico img").getAttribute("src"), iconOf("forum"));
  await until(async () => (await row(page, "kinderen").locator(".src-ico").textContent()) === "B");
  assert.equal(await row(page, "kinderen").locator(".src-ico img").count(), 0);
  assert.equal(await row(page, "Weather").locator(".src-ico img").count(), 0);
  assert.equal(await row(page, "Weather").locator(".src-ico").textContent(), "W");
  assert.deepEqual(problems, []);
});

for (const lang of ["en", "nl"] as const) test(`on a phone (${lang}): every row on one line, its label beside the names and its chevron at the row's end, nothing past the edge; under Needs you the button goes under the names, never at the row's edge`, { timeout: 60_000 }, async (t) => {
  const { page, problems } = await setUp(t, { lang });
  await page.setViewportSize({ width: 390, height: 844 });
  const rows = page.locator(".src-group .src-row");
  await until(async () => (await rows.count()) > 2);
  await page.waitForTimeout(300);
  const shapeOf = () => rows.evaluateAll((els) => els.map((el) => {
    const [main, chevron, box] = [el.querySelector(".src-main")!.getBoundingClientRect(), el.querySelector(".src-chevron")!.getBoundingClientRect(), el.getBoundingClientRect()];
    const state = el.querySelector(".src-state")?.getBoundingClientRect();
    const text = el.querySelector(".src-text")!.getBoundingClientRect();
    const act = el.querySelector(".src-act")?.getBoundingClientRect();
    return {
      name: el.querySelector(".src-who")!.textContent, right: Math.round(chevron.right), onNames: chevron.top >= main.top - 1 && chevron.bottom <= main.bottom + 1,
      beside: !state || (state.top < main.bottom && state.left >= text.left && state.right <= chevron.left + 1), inside: box.right <= innerWidth,
      under: !act || (act.top >= main.bottom - 1 && act.left >= text.left - 1),
    };
  }));
  const shape = await shapeOf();
  await shot(page, `f27-sources-phone-${lang}`);
  const where = JSON.stringify(shape);
  assert.equal(new Set(shape.map((r) => r.right)).size, 1, `the chevrons end in one line: ${where}`);
  assert.ok(shape.every((r) => r.onNames), `on the names' line: ${where}`);
  assert.ok(shape.every((r) => r.beside), `the label beside the names, before the chevron: ${where}`);
  assert.ok(shape.every((r) => r.inside), `nothing past the screen's edge: ${where}`);
  assert.equal(await row(page, "anna.devries@ontwerpstudio-devries-en-vanleeuwen-en-partners.nl").locator(".src-sub")
    .evaluate((el) => getComputedStyle(el).textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth), true, "a long name ends in an ellipsis where it does not fit");
  await page.evaluate(() => void (location.hash = "#/sources/needs"));
  await page.locator(".src-group .src-act").first().waitFor();
  const needs = await shapeOf();
  assert.ok(needs.every((r) => r.under && r.inside), `the button under the names, from their left: ${JSON.stringify(needs)}`);
  assert.deepEqual(problems, []);
});

test("in Dutch and in every look: the list, and on the account's page the password's menu and trusted surfaces, speak Dutch, solid, with AA contrast", { timeout: 150_000 }, async (t) => {
  const { door, page, problems, console } = await setUp(t, { lang: "nl" });
  door.logins.set("acc-2", { username: "anna", password: "z", savedAt: new Date().toISOString() });
  for (const look of ["dark", "paper", "glass", "tinted"]) {
    await page.evaluate((l) => (localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: l, tint: "wall" })), location.hash = "#/sources"), look);
    await page.reload();
    await page.getByRole("heading", { name: "Bronnen", exact: true }).waitFor();
    assert.equal(await page.locator(".yc-shell").getAttribute("data-look"), look);
    assert.equal(await page.locator(".yc-pg").getAttribute("lang"), "nl", "read out in Dutch");
    await row(page, "anna@webmail.test").locator(".src-state", { hasText: "Werkt" }).waitFor();
    assert.deepEqual(await page.locator(".src-group-head").allTextContents(), ["Sites waar je bent ingelogd met je eigen account", "Open bronnen niets om in te loggen"]);
    assert.deepEqual(await said(row(page, "anna@webmail.test")), [["Webmail", "anna@webmail.test", "Werkt", "", ""]]);
    assert.deepEqual(await said(row(page, "anna.devries@ontwerpstudio-devries-en-vanleeuwen-en-partners.nl")),
      [["Webmail", "anna.devries@ontwerpstudio-devries-en-vanleeuwen-en-partners.nl", "Uitgelogd", "", ""]]);
    assert.deepEqual(await said(row(page, "S. de Vries")), [["Bibliotheek Utrecht", "S. de Vries", "Robotcontrole", "", ""]]);
    assert.deepEqual(await said(row(page, "sdevries")), [["Bibliotheek Utrecht", "sdevries", "Niet ingelogd", "", ""]]);
    assert.equal(await row(page, "Forum").locator(".src-sub").textContent(), "Nog geen account.");
    await row(page, "Weer").locator(".src-sub", { hasText: "Het weer nu en de komende uren, met zonsopkomst en zonsondergang." }).waitFor();
    await page.getByRole("link", { name: "Een bron toevoegen" }).waitFor();
    await contrast(page, ".yc-pg", `${look}, the list`);
    await shot(page, `s1-nl-${look}`);

    await (await passwordOf(page, "acc-2")).getByRole("button", { name: "Wachtwoord bewaard" }).click();
    const menu = page.getByRole("menu", { name: /^Het bewaarde wachtwoord van/ });
    await menu.getByRole("menuitem", { name: "Vervangen" }).waitFor();
    await contrast(page, ".pop", `${look}, the menu`);
    await page.keyboard.press("Escape");

    const anna = await passwordOf(page, "acc-1");
    await anna.getByRole("button", { name: "Wachtwoord bewaren" }).click();
    const save = dialog(page, "Een wachtwoord bewaren voor Webmail");
    await save.getByLabel("Wachtwoord").fill(PASSWORD);
    assert.match(await save.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID, `${look}: solid`);
    await contrast(page, "dialog[open].src-pw-dialog", `${look}, saving`);
    await shot(page, `w84-nl-save-${look}`);
    if (look !== "tinted") {
      await save.getByRole("button", { name: "Annuleren" }).click();
      continue;
    }
    await save.getByRole("button", { name: "Bewaren", exact: true }).click();
    await anna.getByText("Bewaard. Het wordt nooit getoond.").waitFor();
    await anna.getByRole("button", { name: "Wachtwoord bewaard" }).click();
    await page.getByRole("menu").getByRole("menuitem", { name: "Verwijderen" }).click();
    const remove = dialog(page, "Het bewaarde wachtwoord verwijderen?");
    await remove.getByText("Je blijft voorlopig ingelogd. Als je weer inlogt bij Webmail, typ je het wachtwoord zelf.").waitFor();
    await contrast(page, "dialog[open].src-pw-dialog", `${look}, removing`);
    await remove.getByRole("button", { name: "Verwijderen" }).click();
    await anna.getByText("Verwijderd.").waitFor();
  }
  await nowhere(page, door, console, PASSWORD);
  assert.deepEqual(problems, []);
});

async function signInOn(page: Page, address: string, account: string): Promise<Locator> {
  await page.goto(`${address}/client/demo.html#/sources/${account}`);
  await page.getByRole("button", { name: /^Sign in/ }).last().click();
  const w = page.getByRole("dialog", { name: /^Sign in as/ });
  await w.locator(".yc-signin-said").getByText("All Your Canvas sees is that you're signed in, not what you type.").waitFor();
  return w;
}

test("the sources are asked in the person's language, and asked again when it changes", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { lang: "nl" });
  await row(page, "Weer").waitFor();
  const asked = (url: string) => door.engine.seen.some((s) => s.method === "GET" && s.url === url);
  assert.ok(asked("/packages?language=nl") && asked("/operations?language=nl"), "in Dutch");
  assert.ok(!asked("/packages") && !asked("/operations"), "never without a language");
  await page.evaluate(() => (localStorage.setItem("yourcanvas-language", "en"), window.dispatchEvent(new Event("yourcanvas-language"))));
  await row(page, "Weather").waitFor();
  assert.ok(asked("/packages?language=en") && asked("/operations?language=en"), "in English");
  assert.deepEqual(problems, []);
});

test("the guided fill is offered only for an account with a saved password, and names the account; saved on its page, it is offered", { timeout: 90_000 }, async (t) => {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await introDone(page);

  let w = await signInOn(page, door.address, "acc-reddit");
  assert.equal(await w.getByRole("button", { name: /^Fill/ }).count(), 0);
  await w.getByRole("button", { name: "Close window" }).click();

  const pw = await passwordOf(page, "acc-reddit");
  await pw.getByRole("button", { name: "Save a password" }).click();
  const save = dialog(page, "Save a password for Reddit");
  await save.getByLabel("Password").fill(PASSWORD);
  await save.getByRole("button", { name: "Save", exact: true }).click();
  await pw.getByRole("button", { name: "Password saved" }).waitFor();
  await page.getByRole("button", { name: /^Sign in/ }).last().click();
  w = page.getByRole("dialog", { name: "Sign in as u/annadv" });
  await w.locator(".yc-signin-said").getByText("All Your Canvas sees is that you're signed in, not what you type.").waitFor();
  await w.locator(".stand-in-site").getByLabel("Email or username").click();
  await w.getByRole("button", { name: "Fill username" }).click();
  await page.waitForFunction(() => (document.querySelector("#si-name") as HTMLInputElement | null)?.value === "u/annadv");
  assert.deepEqual(problems, []);
});
