import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import { parsePairingLink } from "../../src/lib/pairing.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { withIdeas } from "../support/ideas.ts";
import { onCanvas, pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { testAuthority } from "../support/test-authority.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const NAME = "bcdfghjkmnpq.connect.localhost";
const DAY = 86_400_000;

async function device(t: TestContext, link: string, { lang = "en", width = 1440, height = 900 }: { lang?: "en" | "nl"; width?: number; height?: number } = {}) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height }, locale: "en-US", reducedMotion: "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(link).origin });
  await pairFromLink(page, link);
  if (lang === "nl") {
    await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
    await page.reload();
    await onCanvas(page);
  }
  return { page, problems };
}

async function home(t: TestContext, { connect = false } = {}) {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir, { client: await builtClient(), connect: connect ? { name: NAME, ...testAuthority(dir).issue(NAME) } : null });
  t.after(() => door.close());
  door.flags.assistantRunning = true;
  withIdeas(door);
  door.account.approve();
  return door;
}

const settings = (page: Page) => page.getByRole("dialog", { name: /^(Settings|Instellingen)$/ });
const section = (page: Page) => settings(page).getByRole("region", { name: "Connect", exact: true });
const toggle = (page: Page) => section(page).getByRole("switch", { name: "Connect" });
const chip = async (page: Page) => (await section(page).locator(".s-chip").count()) ? await section(page).locator(".s-chip").textContent() : undefined;
const noRail = async (page: Page) => assert.equal(await settings(page).getByRole("navigation").getByRole("link", { name: /^Connect/ }).count(), 0);
async function openConnect(page: Page) {
  await page.evaluate(() => void (location.hash = "#/settings/connect"));
  await settings(page).getByRole("heading", { level: 1, name: "Account" }).waitFor();
  await section(page).getByRole("heading", { level: 2, name: "Connect" }).waitFor();
}
async function again(page: Page) {
  await page.reload();
  await onCanvas(page).catch(() => {});
  await openConnect(page);
}

test("off, turned on: setting up with Cancel, then on with the address, the day and private; turning off asks first, keeps it on, then turns off", { timeout: 120_000 }, async (t) => {
  const door = await home(t);
  const { page, problems } = await device(t, door.pairingLink());
  await openConnect(page);
  const sheet = settings(page);
  await section(page).getByText("Open your canvas anywhere without setting up a VPN.").waitFor();
  assert.equal(await toggle(page).getAttribute("aria-checked"), "false", "off");
  await section(page).getByText("We pass your canvas along sealed. Only your devices can open it.").waitFor();
  assert.equal(await chip(page), undefined);
  await noRail(page);
  await shot(page, "connect-off");

  await toggle(page).click();
  await section(page).getByText("Setting up… about a minute.").waitFor();
  await section(page).getByRole("button", { name: "Cancel" }).waitFor();
  assert.ok(door.connectPart.asked.includes("POST /supervisor/connect/on"));
  await shot(page, "connect-setup");
  door.connectPart.ready(new Date(Date.parse("2027-02-28T12:00:00.000Z")));
  await until(async () => (await chip(page)) === "On", 10_000);
  assert.equal(await toggle(page).getAttribute("aria-checked"), "true");
  await section(page).getByText("Your home's address").waitFor();
  await section(page).getByText("k7m2x9pq4wtz.connect.yourcanvas.ai", { exact: true }).waitFor();
  await section(page).getByText("Renews by itself before 28 February 2027.").waitFor();
  await section(page).getByText("We pass your canvas along sealed. Only your devices can open it.").waitFor();
  await shot(page, "connect-on");

  await toggle(page).click();
  await sheet.getByRole("heading", { name: "Turn Connect off?" }).waitFor();
  await sheet.getByText("Your devices can still reach your home over your own network or VPN.").waitFor();
  await sheet.getByText("Turn it on later and your home gets a new address.").waitFor();
  assert.equal(await sheet.getByText("This device is using Connect.", { exact: false }).count(), 0, "this browser is at home");
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Keep it on", "the safe choice has the focus");
  await shot(page, "connect-ask");
  await sheet.getByRole("button", { name: "Keep it on" }).click();
  await toggle(page).waitFor();
  assert.equal(await toggle(page).getAttribute("aria-checked"), "true");
  assert.equal(await chip(page), "On");
  assert.ok(!door.connectPart.asked.includes("POST /supervisor/connect/off"), "kept on: nothing asked");

  await toggle(page).click();
  door.connectPart.refuseOff = true;
  await sheet.getByRole("button", { name: "Turn off" }).last().click();
  await sheet.getByRole("alert").getByText("The account site can't be reached right now. Try again in a moment.").waitFor();
  door.connectPart.refuseOff = false;
  await sheet.getByRole("button", { name: "Turn off" }).last().click();
  await until(async () => (await toggle(page).count()) === 1 && (await toggle(page).getAttribute("aria-checked")) === "false");
  assert.equal(door.connectPart.view.state, "off");
  assert.equal(await chip(page), undefined);
  await toggle(page).click();
  await section(page).getByRole("button", { name: "Cancel" }).click();
  await until(async () => (await toggle(page).count()) === 1 && (await toggle(page).getAttribute("aria-checked")) === "false");
  assert.equal(door.connectPart.view.state, "off");
  assert.deepEqual(problems, []);
});

test("turning it on refused: not on for the account (one calm line, no switch), busy (its sentence above the card), not signed in (Sign in just above it)", { timeout: 90_000 }, async (t) => {
  const door = await home(t);
  const { page, problems } = await device(t, door.pairingLink());
  await openConnect(page);
  const sheet = settings(page);
  door.connectPart.refuseOn = { status: 403, coded: { code: "connect off" } };
  await toggle(page).click();
  await section(page).getByText("Coming soon").waitFor();
  await section(page).getByText("Open your canvas anywhere without setting up a VPN.").waitFor();
  assert.equal(await toggle(page).count(), 0, "nothing to do");
  assert.equal(await chip(page), undefined);
  await noRail(page);
  await shot(page, "connect-none");

  await again(page);
  door.connectPart.refuseOn = { status: 503, coded: { code: "connect busy" } };
  await toggle(page).click();
  await section(page).getByText("Connect is busy right now.").waitFor();
  await section(page).getByText("Try again in a moment.").waitFor();
  await until(async () => (await toggle(page).getAttribute("aria-checked")) === "false" && await toggle(page).isEnabled());
  await shot(page, "connect-failed");

  door.connectPart.refuseOn = { status: 409, coded: { code: "account not signed in" } };
  await toggle(page).click();
  await section(page).getByText("By invitation").waitFor();
  assert.equal(await toggle(page).count(), 0, "nothing to do here");
  door.connectPart.refuseOn = undefined;
  door.account.signedOut(null);
  await page.reload();
  await onCanvas(page).catch(() => {});
  await openConnect(page);
  await section(page).getByText("By invitation").waitFor();
  await sheet.getByRole("button", { name: "Sign in" }).click();
  door.account.approve();
  await sheet.getByText("Signed in", { exact: true }).first().waitFor();
  await toggle(page).waitFor();
  assert.equal(await toggle(page).getAttribute("aria-checked"), "false");

  door.account.signedOut(null);
  door.connectPart.refuseOn = undefined;
  await again(page);
  await section(page).getByText("By invitation").waitFor();
  assert.equal(await toggle(page).count(), 0);
  await shot(page, "connect-sign-in");
  assert.deepEqual(problems, []);
});

test("each problem: one line above the box in plain words, the box stays, its chip says Trying, Paused or Stopped; in Dutch too", { timeout: 120_000 }, async (t) => {
  const door = await home(t);
  const { page, problems } = await device(t, door.pairingLink());
  const sheet = settings(page);
  const ends = new Date(Date.now() + 12 * DAY);
  const cases: { name: string; set: () => void; note: string[]; chip: string; under?: string }[] = [
    { name: "renew", set: () => (door.connectPart.ready(ends), door.connectPart.set({ reason: { code: "connect certificate not renewed" } })),
      note: ["Connect couldn't renew itself yet."], chip: "On", under: "Good until" },
    { name: "ended", set: () => (door.connectPart.ready(new Date(Date.now() - 2 * DAY)), door.connectPart.set({ reason: { code: "connect certificate not renewed" } })),
      note: ["It couldn't renew itself in time. Turn it off and on to start again."], chip: "Stopped", under: "Ended on" },
    { name: "relay", set: () => (door.connectPart.ready(), door.connectPart.set({ reason: { code: "connect relay unreachable" } })),
      note: ["Connect can't be reached right now.", "Your home keeps trying. If this stays, check its internet."], chip: "Trying" },
    { name: "paused", set: () => (door.connectPart.ready(), door.connectPart.set({ reason: { code: "connect off" } })),
      note: ["Connect is off for your account.", "Ask us to turn it on again. Your address stays yours for 90 days."], chip: "Paused" },
    { name: "name-gone", set: () => (door.connectPart.ready(), door.connectPart.set({ reason: { code: "connect name gone" } })),
      note: ["Your home's Connect address was removed."], chip: "Stopped" },
  ];
  for (const c of cases) {
    c.set();
    await again(page);
    for (const line of c.note) await sheet.getByText(line).waitFor();
    if (c.chip !== "On") await section(page).getByText("Connect is unavailable. You can still use your own network or VPN.").waitFor();
    else assert.equal(await section(page).getByText("Connect is unavailable.", { exact: false }).count(), 0, c.name);
    if (c.under) await section(page).getByText(c.under, { exact: false }).waitFor();
    await section(page).getByText("k7m2x9pq4wtz.connect.yourcanvas.ai", { exact: true }).waitFor();
    assert.equal(await toggle(page).getAttribute("aria-checked"), "true", c.name);
    assert.equal(await chip(page), c.chip, c.name);
    await shot(page, `connect-${c.name}`);
  }

  await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
  door.connectPart.ready();
  await page.reload();
  await page.evaluate(() => void (location.hash = "#/settings/connect"));
  await settings(page).getByRole("heading", { level: 1, name: "Account" }).waitFor();
  await section(page).getByText("Open je canvas ook onderweg zonder een VPN in te stellen.").waitFor();
  await until(async () => (await chip(page)) === "Aan");
  await section(page).getByText("Het adres van Your Canvas thuis").waitFor();
  await toggle(page).click();
  await sheet.getByRole("heading", { name: "Connect uitzetten?" }).waitFor();
  await shot(page, "connect-nl-ask");
  assert.deepEqual(problems, []);
});

test("the mark: none at home; a browser that came through Connect shows it, says Away from home, and its card leads to Connect in Settings; at 390 wide too", { timeout: 120_000 }, async (t) => {
  const door = await home(t, { connect: true });
  door.connectPart.ready();
  const atHome = await device(t, door.pairingLink("home"));
  await atHome.page.waitForTimeout(500);
  assert.equal(await atHome.page.locator(".away-mark").count(), 0, "at home there is no mark");

  for (const [width, height] of [[1440, 900], [390, 844]] as const) {
    const away = await device(t, door.pairingLink("connect"), { width, height });
    assert.equal(new URL(away.page.url()).hostname, NAME, "this browser is on Connect");
    const mark = away.page.locator("#cv-bar").getByRole("button", { name: "Away from home" });
    await mark.waitFor();
    assert.equal(await mark.getAttribute("title"), "Away from home");
    const order = await away.page.locator("#cv-bar nav.r > :visible").evaluateAll((els) => els.map((e) => e.className));
    assert.match(order[0]!, /away-mark/, order.join(", "));
    await shot(away.page, `mark-${width}`);
    await mark.click();
    const card = away.page.getByRole("region", { name: "Away from home" });
    await card.getByText("You reach your home through Connect. Only your devices can open what passes.").waitFor();
    const box = (await card.boundingBox())!;
    assert.ok(box.x >= 0 && box.x + box.width <= width, "inside the window");
    assert.equal(await away.page.evaluate(() => document.activeElement?.textContent), "Connect in Settings");
    await shot(away.page, `mark-card-${width}`);
    await away.page.keyboard.press("Escape");
    await card.waitFor({ state: "detached" });
    assert.equal(await away.page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "Away from home", "back on the mark");
    await mark.click();
    await card.getByRole("link", { name: "Connect in Settings" }).click();
    await settings(away.page).getByRole("heading", { level: 1, name: "Account" }).waitFor();
    await toggle(away.page).click();
    await settings(away.page).getByText("This device is using Connect. Make sure you have another way to reach your home.").waitFor();
    if (width === 390) await shot(away.page, "connect-ask-390");
    assert.deepEqual(away.problems, []);
  }
  assert.deepEqual(atHome.problems, []);
});

test("at 390 wide the Connect row's switch stands beside its name, off and on; its line wraps under the name", { timeout: 90_000 }, async (t) => {
  const door = await home(t);
  const { page, problems } = await device(t, door.pairingLink(), { width: 390, height: 844 });
  await openConnect(page);
  const beside = async (what: string) => {
    const m = await section(page).locator(".s-row").first().evaluate((row) => {
      const box = (q: string) => row.querySelector(q)!.getBoundingClientRect();
      const name = box(".s-name"), sub = box(".s-sub"), sw = box("[role=switch]");
      return { nameTop: name.top, nameBottom: name.bottom, swTop: sw.top, swBottom: sw.bottom, swLeft: sw.left, txtRight: box(".s-txt").right, subTop: sub.top, subLeft: sub.left, nameLeft: name.left };
    });
    assert.ok(m.swTop < m.nameBottom && m.swBottom > m.nameTop, `${what}: the switch beside the name's line: ${JSON.stringify(m)}`);
    assert.ok(m.swLeft >= m.txtRight - 0.5, `${what}: beside the words, not under them: ${JSON.stringify(m)}`);
    assert.ok(m.subTop >= m.nameBottom - 1 && Math.abs(m.subLeft - m.nameLeft) <= 1, `${what}: the line under the name: ${JSON.stringify(m)}`);
  };
  await toggle(page).waitFor();
  await beside("off");
  await toggle(page).click();
  door.connectPart.ready(new Date(Date.parse("2027-02-28T12:00:00.000Z")));
  await until(async () => (await chip(page)) === "On", 10_000);
  await beside("on");
  await shot(page, "connect-on-390");
  assert.deepEqual(problems, []);
});

test("Add a device with Connect on: one more line, the link carries both ways; for a browser the fold gives the link for away, and Copy link takes it", { timeout: 120_000 }, async (t) => {
  const door = await home(t, { connect: true });
  const connect = door.flags.connect!;
  for (const [from, first] of [["home", "home"], ["connect", "connect"]] as const) {
    const { page, problems } = await device(t, door.pairingLink(from));
    await page.evaluate(() => void (location.hash = "#/devices"));
    await settings(page).getByRole("button", { name: "Add a device" }).click();
    const card = page.getByRole("region", { name: "Add a device" });
    await card.getByText("The phone then works at home and away.").waitFor();
    const link = async () => (await card.locator(".add-device-link").textContent())!;
    const read = parsePairingLink(await link());
    assert.equal(read.address, first === "home" ? door.address : connect.address, from);
    assert.deepEqual(read.connect, { address: connect.address, keys: [connect.keys[0]] });
    assert.equal(read.home.address, door.address);
    await shot(page, `add-${from}`);

    const fold = card.getByRole("button", { name: /Pairing in a browser\?/ });
    assert.equal(await fold.getAttribute("aria-expanded"), "false");
    await fold.click();
    await card.getByText("Where will that browser be?").waitFor();
    await card.getByRole("radio", { name: "Away from home" }).click();
    assert.equal(parsePairingLink(await link()).address, connect.address);
    await card.getByText("The link above is now the one for away. There is nothing to compare. The browser checks the address itself.").waitFor();
    assert.equal(await card.getByText("Certificate", { exact: true }).count(), 0, "nothing to compare away");
    await card.getByRole("button", { name: "Copy link" }).click();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), await link(), "Copy link takes all of it");
    await shot(page, `add-${from}-away`);
    await card.getByRole("radio", { name: "Away from home" }).focus();
    await page.keyboard.press("ArrowLeft");
    assert.equal(await card.getByRole("radio", { name: "At home" }).getAttribute("aria-checked"), "true");
    assert.equal(parsePairingLink(await link()).address, door.address);
    await card.getByText("Certificate", { exact: true }).waitFor();
    assert.deepEqual(problems, []);
  }
});

test("Add a device without Connect: no line, and the fold holds only the fingerprint", { timeout: 60_000 }, async (t) => {
  const door = await home(t);
  const { page, problems } = await device(t, door.pairingLink());
  await page.evaluate(() => void (location.hash = "#/devices"));
  await settings(page).getByRole("button", { name: "Add a device" }).click();
  const card = page.getByRole("region", { name: "Add a device" });
  await card.locator(".add-device-link").waitFor();
  assert.equal(await card.getByText("The phone then works at home and away.").count(), 0);
  const fold = card.getByRole("button", { name: /Pairing in a browser\? It asks you to compare a number first\./ });
  await fold.click();
  assert.equal(await card.getByRole("radiogroup").count(), 0, "no At home / Away from home");
  await card.getByText("Certificate", { exact: true }).waitFor();
  assert.equal(parsePairingLink((await card.locator(".add-device-link").textContent())!).connect, null);
  assert.deepEqual(problems, []);
});
