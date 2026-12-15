import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import jsQRModule from "jsqr";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { cameraSeeing } from "../support/camera.ts";
import { testDir, until } from "../support/dir.ts";
import { introDone, onCanvas, pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";

const jsQR = jsQRModule as unknown as typeof jsQRModule.default;

const browsers: Browser[] = [];
test.after(() => Promise.all(browsers.map((b) => b.close())));

async function launch(camera?: string): Promise<Browser> {
  const args = camera ? ["--use-fake-device-for-media-stream", `--use-file-for-fake-video-capture=${camera}`, "--use-fake-ui-for-media-stream"] : [];
  const browser = await chromium.launch({ headless: true, args });
  browsers.push(browser);
  return browser;
}

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

async function open(t: TestContext, browser: Browser, o: Parameters<Browser["newContext"]>[0] = {}): Promise<{ context: BrowserContext; page: Page; problems: string[] }> {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, locale: "en-US", reducedMotion: "reduce", ...o });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  return { context, page, problems };
}

async function door(t: TestContext) {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  d.flags.assistantRunning = true;
  return d;
}

const noSideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.body.scrollWidth <= innerWidth);

test("Add a device: the QR code beside the link and the code reads back as exactly the link; the certificate folds behind one line; at 390 the code above the words", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const { page, problems } = await open(t, await launch(), { viewport: { width: 1440, height: 900 } });
  await pairFromLink(page, d.pairingLink());
  await page.evaluate(() => void (location.hash = "#/devices"));
  await page.getByRole("button", { name: "Add a device" }).click();
  const card = page.getByRole("region", { name: "Add a device" });
  const qr = card.getByRole("img", { name: "The link as a code to scan" });
  await qr.waitFor();
  const link = await card.locator(".add-device-link").textContent();
  assert.match(link!, /^https:\/\/127\.0\.0\.1:\d+\/#code=.+&certificate=[0-9a-f]{64}$/);
  const png = (await qr.screenshot()).toString("base64");
  const { data, width, height } = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height });
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height);
    return { data: [...d.data], width: d.width, height: d.height };
  }, png);
  assert.equal(jsQR(Uint8ClampedArray.from(data), width, height)?.data, link);
  await card.getByText("Works once, until").waitFor();
  assert.match(await card.textContent() ?? "", /Keep it to yourself\. It lets a device in\./);
  assert.equal(await card.getByText("Certificate", { exact: true }).count(), 0);
  await card.getByRole("button", { name: /^Pairing in a browser\?/ }).click();
  await card.getByText("Certificate", { exact: true }).waitFor();
  await shot(page, "p1b-add-device-1440");
  await page.setViewportSize({ width: 390, height: 844 });
  const [q, words] = [await qr.boundingBox(), await card.locator(".add-device-lead").boundingBox()];
  assert.ok(q && words && q.y + q.height <= words.y, "the code above the words");
  assert.equal(await noSideways(page), true);
  assert.deepEqual(problems, []);
});

test("a phone's browser pairs by its camera: Connect to your home, Scan the code instead, what it found, one tap on Connect, the canvas", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const camera = cameraSeeing(testDir(t), "link", d.pairingLink());
  const { page, problems } = await open(t, await launch(camera), PHONE);
  await page.goto(`${d.address}/`);
  await page.getByRole("link", { name: "Connect to your home" }).click();
  await page.getByRole("link", { name: "Scan the code instead" }).click();
  const found = page.locator(".pair-found");
  await found.waitFor({ timeout: 15_000 });
  assert.match(await found.textContent() ?? "", /Your home.*127\.0\.0\.1.*Found/);
  assert.equal(await page.getByRole("textbox", { name: "Pairing link" }).count(), 0);
  assert.equal(await page.getByRole("textbox", { name: "Name of this device" }).inputValue(), "This browser");
  await page.getByRole("link", { name: "Scan again" }).waitFor();
  assert.equal(await noSideways(page), true);
  await shot(page, "p1b-found-390");
  await page.getByRole("link", { name: "Scan again" }).click();
  await page.getByRole("link", { name: "Paste a link instead" }).click();
  await page.getByRole("textbox", { name: "Pairing link" }).waitFor();
  assert.equal(await page.locator(".pair-found").count(), 0);
  await page.getByRole("link", { name: "Scan the code instead" }).click();
  await found.waitFor({ timeout: 15_000 });
  await page.getByRole("button", { name: "Connect" }).click();
  await page.getByText("This device is connected to your home.").waitFor();
  await until(() => page.evaluate(() => location.hash === "#/" || location.hash.startsWith("#/welcome/name")), 10_000);
  await until(() => d.devices.some((x) => x.name === "This browser" && x.revokedAt === null));
  assert.deepEqual(problems, []);
});

test("a code that is not ours: the frame turns and one card says so while the camera keeps looking; a refused camera gets its card", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const other = cameraSeeing(testDir(t), "other", "https://example.com/menu");
  const looking = await open(t, await launch(other), PHONE);
  await looking.page.goto(`${d.address}/#/welcome/scan`);
  await looking.page.getByText("That's not a Your Canvas code.").waitFor({ timeout: 15_000 });
  await looking.page.locator(".scan-aim.wrong").waitFor();
  assert.equal(await looking.page.locator("video.scan-video").evaluate((v) => !(v as HTMLVideoElement).paused), true, "still looking");
  await shot(looking.page, "p1b-not-ours-390");
  await looking.page.getByRole("link", { name: "Paste a link instead" }).click();
  await looking.page.getByRole("textbox", { name: "Pairing link" }).waitFor();
  assert.equal(await looking.page.locator("video").count(), 0, "the camera is off once it is left");

  // Headless Chromium never asks, so the refusal is the page's own answer.
  const refused = await open(t, await launch(), PHONE);
  await refused.page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
  });
  await refused.page.goto(`${d.address}/#/welcome/scan`);
  await refused.page.getByRole("heading", { name: "Your Canvas can't use the camera." }).waitFor({ timeout: 15_000 });
  await refused.page.getByText("Allow the camera in your phone's settings. Or paste a link instead.").waitFor();
  await refused.page.getByRole("button", { name: "Try again" }).waitFor();
  assert.equal(await noSideways(refused.page), true);
  await shot(refused.page, "p1b-camera-refused-390");
  assert.deepEqual([...looking.problems, ...refused.problems], []);
});

test("the phone app's first screen: scan, or paste a link, and where the code is; in Dutch too", { timeout: 60_000 }, async (t) => {
  const d = await door(t);
  const { page, problems } = await open(t, await launch(), PHONE);
  await page.goto(`${d.address}/client/demo.html?pairing=1&phone=1#/welcome`);
  await page.getByRole("heading", { name: "Your canvas, on your phone." }).waitFor();
  await page.getByRole("link", { name: "Scan the code on your computer" }).waitFor();
  await page.getByRole("link", { name: "Paste a link instead" }).waitFor();
  assert.match(await page.locator(".where-code").textContent() ?? "", /Then go to Settings › Home & devices › Add a device\./);
  assert.equal(await page.getByRole("link", { name: "Create canvas" }).count(), 0, "the canvas lives at home");
  assert.equal(await noSideways(page), true);
  await shot(page, "p1b-phone-first-390");
  await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
  await page.reload();
  await page.getByRole("link", { name: "Scan de code op je computer" }).waitFor();
  assert.deepEqual(problems, []);
});

test("the introduction at 390 wide: one column, nothing off the screen to the side, Next in reach; the pairing card fits", { timeout: 60_000 }, async (t) => {
  const d = await door(t);
  const { page, problems } = await open(t, await launch(), PHONE);
  for (const step of ["", "/name", "/canvas", "/pair"]) {
    await page.goto(`${d.address}/client/demo.html?pairing=1#/welcome${step}`);
    await page.locator(".intro h1").first().waitFor();
    await page.waitForTimeout(300);
    assert.equal(await noSideways(page), true, `#/welcome${step}`);
    await shot(page, `p1b-intro${step.replace("/", "-") || "-welcome"}-390`);
  }
  await page.goto(`${d.address}/client/demo.html?pairing=1#/welcome/canvas`);
  const next = page.getByRole("link", { name: "Next" });
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const box = await next.boundingBox();
  const colours = await page.locator(".intro .sw.colours").boundingBox();
  assert.ok(box && colours && box.y >= colours.y + colours.height && box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844, `Next in reach at the end: ${JSON.stringify(box)}`);
  await next.click({ timeout: 5_000 });
  await until(() => page.evaluate(() => location.hash === "#/welcome/pair"));
  await page.goto(`${d.address}/client/demo.html?pairing=1#/welcome/pair`);
  const pairing = await page.locator(".pairing").boundingBox();
  assert.ok(pairing && pairing.x >= 0 && pairing.x + pairing.width <= 390, "the pairing card on the screen");
  assert.deepEqual(problems, []);
});

test("the introduction between 821 and 1279 wide (a tablet, a narrow window): one column as on a phone, nothing off the screen, Next in sight; from 1280 the two columns", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const { page, problems } = await open(t, await launch());
  for (const [width, height] of [[834, 1194], [1024, 768], [1279, 800], [1280, 800]] as const) {
    await page.setViewportSize({ width, height });
    for (const step of ["", "/name", "/canvas", "/pair"]) {
      await page.goto(`${d.address}/client/demo.html?pairing=1#/welcome${step}`);
      await page.locator(".intro h1").first().waitFor();
      await page.waitForTimeout(300);
      assert.equal(await noSideways(page), true, `${width}: #/welcome${step}`);
    }
    await page.goto(`${d.address}/client/demo.html?pairing=1#/welcome/canvas`);
    if (width < 1280) await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    const box = await page.getByRole("link", { name: "Next" }).boundingBox();
    assert.ok(box && box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= height, `${width}: Next in sight: ${JSON.stringify(box)}`);
    const column = await page.locator(".intro .left").evaluate((el) => getComputedStyle(el).position);
    assert.equal(column, width < 1280 ? "relative" : "absolute", `${width}: ${width < 1280 ? "one column" : "two columns"}`);
  }
  assert.deepEqual(problems, []);
});

test("Settings at 390: the list of parts, a part with its way back; at 1440 still the first part beside the list",{ timeout: 60_000 }, async (t) => {
  const d = await door(t);
  const { page, problems } = await open(t, await launch(), PHONE);
  await introDone(page);
  await page.goto(`${d.address}/client/demo.html?codex=1#/settings`);
  const sheet = page.getByRole("dialog", { name: "Settings" });
  const list = sheet.getByRole("navigation", { name: "Settings" });
  await list.getByRole("link", { name: /^Home & devices/ }).waitFor();
  assert.equal(await list.getByRole("link").count(), 8, "eight parts");
  assert.equal(await sheet.getByRole("heading", { name: "General", level: 1 }).isVisible().catch(() => false), false, "no part beside the list");
  await shot(page, "p1b-settings-390");
  await list.getByRole("link", { name: /^Home & devices/ }).click();
  await sheet.getByRole("heading", { name: "Home & devices", level: 1 }).waitFor();
  assert.equal(await list.isVisible(), false, "the part on its own");
  await shot(page, "p1b-settings-devices-390");
  await sheet.getByRole("link", { name: "Settings" }).click();
  await list.getByRole("link", { name: /^Home & devices/ }).waitFor();
  assert.equal(await noSideways(page), true);
  await list.getByRole("link", { name: /^Home & devices/ }).focus();
  await page.keyboard.press("Enter");
  const title = (name: string) => page.evaluate((n) => document.activeElement?.matches(".view h1") === true && document.activeElement.textContent!.startsWith(n), name);
  await until(() => title("Home & devices"));
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.closest(".big-sheet") !== null), true, "Tab stays in the sheet");
  await sheet.getByRole("link", { name: "Settings" }).focus();
  await page.keyboard.press("Enter");
  await until(() => page.evaluate(() => document.activeElement?.getAttribute("href") === "#/settings/home"));
  await list.getByRole("link", { name: /^General/ }).focus();
  await page.keyboard.press("Enter");
  await until(() => title("General"));
  await sheet.getByRole("link", { name: "Settings" }).click();
  await page.setViewportSize({ width: 1440, height: 900 });
  await sheet.getByRole("heading", { name: "General", level: 1 }).waitFor();
  assert.equal(await list.isVisible(), true);
  assert.equal(await sheet.getByRole("link", { name: "Settings" }).isVisible(), false, "no way back beside the list");
  assert.deepEqual(problems, []);
});

test("Approvals at 390: a task's buttons under its words; Approve this? keeps Decline and Approve in sight", { timeout: 60_000 }, async (t) => {
  const d = await door(t);
  const { page, problems } = await open(t, await launch(), PHONE);
  await introDone(page);
  await page.goto(`${d.address}/client/demo.html#/approvals`);
  const row = page.locator(".yc-sheet-row", { hasText: "A new task, “train news”" });
  await row.waitFor();
  const [words, buttons] = [await row.locator(".yc-sheet-text").boundingBox(), await row.locator(".yc-actions").boundingBox()];
  assert.ok(words && buttons && buttons.y >= words.y + words.height - 1, "the buttons under the words");
  assert.ok(words.width > 300, `the words keep the width: ${words.width}`);
  await shot(page, "p1b-approvals-390");
  await page.getByRole("button", { name: "Look at it" }).first().click();
  const approve = page.getByRole("dialog", { name: "Approve this?" });
  await approve.getByRole("button", { name: "Approve" }).waitFor();
  for (const name of ["Decline", "Approve"]) {
    const b = await approve.getByRole("button", { name, exact: true }).boundingBox();
    assert.ok(b && b.y >= 0 && b.y + b.height <= 844, `${name} in sight`);
  }
  await approve.locator(".sent-fields").evaluate((el) => el.append(...Array.from({ length: 30 }, () => Object.assign(document.createElement("p"), { textContent: "A long message line." }))));
  await approve.locator(".yc-dialog-inner").evaluate((el) => el.scrollTo({ top: 0 }));
  const b = await approve.getByRole("button", { name: "Approve", exact: true }).boundingBox();
  assert.ok(b && b.y + b.height <= 844, "Approve still in sight");
  await shot(page, "p1b-approve-390");
  assert.deepEqual(problems, []);
});

test("a home out of reach: when the app opens, one card with Try again and Scan a new code; while it is used, the line with Try again and the widgets as they last read", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const { page, problems } = await open(t, await launch(), PHONE);
  await introDone(page);
  await page.goto(`${d.address}/client/demo.html?away=open&phone=1#/`);
  const card = page.getByRole("region", { name: "Can't reach your home." });
  await card.waitFor();
  await card.getByText("Check your home Wi-Fi or VPN. If you’re away, make sure your VPN lets this phone reach your home.").waitFor();
  await card.getByRole("button", { name: "Try again" }).waitFor();
  assert.equal(await page.locator(".home-line").count(), 0, "the card says it, not the line too");
  await shot(page, "p1b-away-open-390");
  await card.getByRole("button", { name: "Scan a new code instead" }).click();
  await until(() => page.evaluate(() => location.hash === "#/welcome/scan"));

  await page.goto(`${d.address}/client/demo.html?away=first#/`);
  await page.getByRole("region", { name: "Can't reach your home." }).waitFor();
  await page.locator(".cv-away").waitFor({ state: "detached", timeout: 20_000 });
  await page.locator("#cv-stage .tile.is-text").waitFor();

  const used = await open(t, await launch(), PHONE);
  await pairFromLink(used.page, d.pairingLink());
  await onCanvas(used.page);
  d.endAssistantStreams();
  await d.close();
  const line = used.page.locator(".home-line.away");
  await line.getByText("Your Canvas on this Mac isn't answering").waitFor({ timeout: 40_000 });
  await line.getByRole("button", { name: "Try again" }).waitFor();
  assert.equal(await used.page.getByRole("button", { name: "New canvas" }).count(), 0);
  await until(async () => (await used.page.locator("#bar-approvals .menu-count").count()) === 0);
  await used.page.getByText("Back once Your Canvas answers").waitFor();
  await shot(used.page, "p1b-away-while-390");
  assert.deepEqual([...problems, ...used.problems], []);
});

const INSETS = { top: 47, bottom: 34, left: 0, right: 0 };

async function withInsets(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: INSETS });
}

const underBars = (page: Page, top: number, bottom: number, scope = "body") =>
  page.evaluate(({ top, bottom, scope }) => {
    const out: string[] = [];
    for (const el of document.querySelectorAll(`${scope} :is(a, button, input, select, h1, h2, p, label, .yc-logo, [role="img"])`)) {
      const box = el.getBoundingClientRect();
      if (box.width === 0 || box.height === 0 || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const r = { top: box.top, bottom: box.bottom };
      for (let up = el.parentElement; up; up = up.parentElement) {
        if (!/auto|scroll|hidden/.test(getComputedStyle(up).overflowY)) continue;
        const c = up.getBoundingClientRect();
        r.top = Math.max(r.top, c.top);
        r.bottom = Math.min(r.bottom, c.bottom);
      }
      if (r.bottom <= Math.max(0, r.top) || r.top >= innerHeight) continue;
      if (r.top < top - 0.5 || r.bottom > bottom + 0.5) out.push(`${el.tagName.toLowerCase()}.${el.className} "${(el.textContent ?? "").trim().slice(0, 30)}" ${Math.round(r.top)}–${Math.round(r.bottom)}`);
    }
    return out;
  }, { top, bottom, scope });

const endsBelow = (page: Page, bottom: number) =>
  page.evaluate(async (bottom) => {
    const parts = [...document.querySelectorAll(".big-sheet, .big-sheet *")].filter(
      (s): s is HTMLElement => s instanceof HTMLElement && s.scrollHeight > s.clientHeight + 1 && getComputedStyle(s).overflowY !== "visible",
    );
    for (const s of parts) s.scrollTop = s.scrollHeight;
    await new Promise((r) => setTimeout(r, 200));
    const out: string[] = [];
    for (const s of parts) {
      const last = [...s.querySelectorAll(":is(a, button, input, h1, h2, p, label)")].filter((k) => k.getBoundingClientRect().height > 0).at(-1);
      const r = last?.getBoundingClientRect();
      if (r && r.bottom > bottom + 0.5) out.push(`${last!.tagName.toLowerCase()} "${(last!.textContent ?? "").trim().slice(0, 30)}" ${Math.round(r.bottom)}`);
    }
    return out;
  }, bottom);

test("edge to edge at 390: the wall runs under the status bar and the home indicator, each sheet runs under them or, as Settings, stands 10px inside them; the words and controls keep clear of them", { timeout: 120_000 }, async (t) => {
  const d = await door(t);
  const { page, problems } = await open(t, await launch(), PHONE);
  await withInsets(page);
  const [top, bottom] = [INSETS.top, 844 - INSETS.bottom];
  const cover = () => page.evaluate(() => document.querySelector('meta[name="viewport"]')?.getAttribute("content") ?? "");

  for (const at of ["", "/pair"]) {
    await page.goto(`${d.address}/client/demo.html?pairing=1&phone=1#/welcome${at}`);
    await page.locator(".intro h1").first().waitFor();
    await page.waitForTimeout(300);
    assert.match(await cover(), /viewport-fit=cover/);
    assert.deepEqual(await underBars(page, top, Infinity, ".intro"), [], `#/welcome${at}: nothing under the status bar`);
    await shot(page, `ps-welcome${at.replace("/", "-")}-390`);
  }

  await introDone(page);
  await page.goto(`${d.address}/client/demo.html#/`);
  await onCanvas(page);
  const wall = await page.locator(".yc-shell .wall").boundingBox();
  assert.ok(wall && wall.y <= 0 && wall.y + wall.height >= 844, `the wall covers the screen: ${JSON.stringify(wall)}`);
  assert.deepEqual(await underBars(page, top, Infinity, ".cv-bar"), [], "the menu below the status bar");
  for (const sel of [".cv-dock", ".home-line"]) {
    const b = await page.locator(sel).first().boundingBox();
    assert.ok(b && b.y + b.height <= bottom, `${sel} above the home indicator: ${JSON.stringify(b)}`);
  }
  await shot(page, "ps-canvas-390");

  for (const at of ["ideas", "sources", "approvals", "settings", "devices"]) {
    await page.goto(`${d.address}/client/demo.html#/${at}`);
    const sheet = page.locator(".big-sheet");
    await sheet.waitFor();
    await page.waitForTimeout(400);
    const s = await sheet.boundingBox();
    if (await sheet.evaluate((el) => el.classList.contains("flat"))) {
      assert.ok(s && Math.round(s.y) === top + 10 && Math.round(s.y + s.height) === bottom - 10 && Math.round(s.x) === 10 && Math.round(s.width) === 370,
        `#/${at}: the sheet stands 10px inside the status bar, the home indicator and the sides: ${JSON.stringify(s)}`);
    } else assert.ok(s && s.y <= 0 && s.y + s.height >= 844, `#/${at}: the sheet covers the screen: ${JSON.stringify(s)}`);
    assert.deepEqual(await underBars(page, top, Infinity, ".big-sheet"), [], `#/${at}: nothing under the status bar`);
    await shot(page, `ps-${at}-390`);
    assert.deepEqual(await endsBelow(page, bottom), [], `#/${at}: its end above the home indicator`);
    await shot(page, `ps-${at}-end-390`);
  }

  await page.goto(`${d.address}/client/demo.html#/`);
  await onCanvas(page);
  const tile = await page.locator(".cv-tiles .tile:not(.is-text)[data-tile]").first().getAttribute("data-tile");
  await page.goto(`${d.address}/client/demo.html#/where/${tile}`);
  await page.locator(".where").waitFor();
  await page.waitForTimeout(400);
  assert.deepEqual(await underBars(page, top, Infinity, ".where"), [], "the Where sheet below the status bar");
  assert.deepEqual(await endsBelow(page, bottom), [], "the Where sheet's end above the home indicator");
  await shot(page, "ps-where-390");

  await page.goto(`${d.address}/client/demo.html#/approvals`);
  await page.getByRole("button", { name: "Look at it" }).first().click();
  const approve = page.getByRole("dialog", { name: "Approve this?" });
  await approve.getByRole("button", { name: "Approve" }).waitFor();
  await approve.locator(".sent-fields").evaluate((el) => el.append(...Array.from({ length: 30 }, () => Object.assign(document.createElement("p"), { textContent: "A long message line." }))));
  await approve.locator(".yc-dialog-inner").evaluate((el) => el.scrollTo({ top: 0 }));
  const card = await approve.boundingBox();
  assert.ok(card && card.y >= top && card.y + card.height <= bottom, `the card between the bars: ${JSON.stringify(card)}`);
  await shot(page, "ps-approve-390");

  await page.goto(`${d.address}/client/demo.html#/chat`);
  const panel = page.locator(".dock-panel");
  await panel.waitFor();
  await page.waitForTimeout(500);
  const p = await panel.boundingBox();
  assert.ok(p && p.y <= 0 && p.y + p.height >= 844, `the panel covers the screen: ${JSON.stringify(p)}`);
  assert.deepEqual(await underBars(page, top, bottom, ".dock-panel"), [], "the panel's words between the bars");
  await shot(page, "ps-chat-390");

  await page.goto(`${d.address}/client/demo.html?away=open&phone=1#/`);
  await page.getByRole("region", { name: "Can't reach your home." }).waitFor();
  assert.deepEqual(await underBars(page, top, bottom), [], "the card between the bars");
  await shot(page, "ps-away-390");
  assert.deepEqual(problems, []);
});

test("the assistant at a phone's width: a sheet over the whole screen, no keyboard by itself, the field above the keyboard, a named way back to the canvas; at 1440 the panel as it was", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const { page, problems } = await open(t, await launch(), PHONE);
  await withInsets(page);
  await introDone(page);
  await page.goto(`${d.address}/client/demo.html#/`);
  await onCanvas(page);
  const panel = page.locator("#dock-panel");
  const back = panel.getByRole("button", { name: "Back to Morning" });
  const keyboard = (kb: number) => page.evaluate((kb) => {
    Object.defineProperty(visualViewport, "height", { configurable: true, get: () => innerHeight - kb });
    visualViewport!.dispatchEvent(new Event("resize"));
  }, kb);
  for (const [w, h] of [[390, 844], [360, 800]] as const) {
    await page.setViewportSize({ width: w, height: h });
    const [top, bottom] = [INSETS.top, h - INSETS.bottom];
    await page.getByRole("button", { name: /^Ask your assistant/ }).click();
    await back.waitFor();
    await page.waitForTimeout(400);
    const p = await panel.boundingBox();
    assert.ok(p && p.x <= 0 && p.y <= 0 && p.width >= w && p.y + p.height >= h, `${w}: the sheet covers the screen: ${JSON.stringify(p)}`);
    assert.deepEqual(await underBars(page, top, bottom, "#dock-panel"), [], `${w}: its words and controls between the bars`);
    assert.equal(await page.evaluate(() => document.activeElement?.matches("input, textarea") ?? false), false, `${w}: no field takes the focus, so no keyboard comes by itself`);
    assert.equal(await panel.getByRole("button", { name: "Close" }).isVisible(), false, `${w}: the way back, not a bare ×`);
    assert.equal(await panel.locator(".dp-who b").evaluate((el) => el.scrollWidth <= el.clientWidth), true, `${w}: your assistant, in full`);
    assert.equal(await noSideways(page), true);
    await shot(page, `mb-chat-${w}`);
    {
      const field = panel.locator(".talk-foot textarea");
      await field.waitFor();
      await keyboard(320);
      await page.waitForTimeout(200);
      const f = await field.boundingBox();
      assert.ok(f && f.y + f.height <= h - 320, `${w}: the field above the keyboard: ${JSON.stringify(f)}`);
      await shot(page, `mb-assistant-keyboard-${w}`);
      await keyboard(0);
    }
    if (w === 390) {
      {
        const field = panel.getByRole("textbox", { name: "Your message" });
        const send = panel.locator(".talk-foot .field-send[type=submit]");
        await field.tap();
        await field.fill("Hello");
        await send.tap();
        await until(() => page.evaluate(() => /^#\/chat\/\d+$/.test(location.hash)));
        await page.waitForTimeout(300);
        assert.equal(await field.evaluate((el) => el === document.activeElement), true, "the new conversation's field has the focus");
        await until(async () => (await field.inputValue()) === "" && (await field.getAttribute("aria-readonly")) === null);
        await field.fill("And the weather");
        await send.tap();
        await until(async () => (await panel.getByText("And the weather").count()) > 0);
        await page.waitForTimeout(300);
        assert.equal(await field.evaluate((el) => el === document.activeElement), true, "the field keeps the focus");
        await page.evaluate(() => void (location.hash = "#/chat"));
        await page.waitForTimeout(300);
        assert.equal(await page.evaluate(() => document.activeElement?.matches("input, textarea") ?? false), false, "no field takes the focus after");
      }
    }
    await back.click();
    await until(() => new URL(page.url()).hash === "#/");
    await onCanvas(page);
  }
  await page.setViewportSize({ width: 844, height: 390 });
  await page.getByRole("button", { name: /^Ask your assistant/ }).click();
  await back.waitFor();
  {
    const field = panel.locator(".talk-foot textarea");
    await field.waitFor();
    await keyboard(210);
    await page.waitForTimeout(200);
    for (const sel of [".talk-foot textarea", ".field-send"]) {
      const f = await panel.locator(sel).boundingBox();
      assert.ok(f && f.y >= 0 && f.y + f.height <= 180, `844: ${sel} above the keyboard: ${JSON.stringify(f)}`);
    }
    await shot(page, `mb-assistant-keyboard-844`);
    await keyboard(0);
  }
  await back.click();
  await until(() => new URL(page.url()).hash === "#/");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: /^Ask your assistant/ }).click();
  await panel.getByRole("button", { name: "Close" }).waitFor();
  await page.waitForTimeout(500);
  const p = await panel.boundingBox();
  assert.ok(p && p.width === 460 && p.y > 0, `the panel as it was: ${JSON.stringify(p)}`);
  assert.equal(await back.isVisible(), false);
  assert.deepEqual(problems, []);
});

test("the keyboard in the phone app: the sheet keeps its height and lifts its field as the keyboard starts, on iOS in step with it", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  for (const platform of ["ios", "android"]) {
    const { page, problems } = await open(t, await launch(), { ...PHONE, reducedMotion: "no-preference" });
    await page.addInitScript((platform) => {
      const on = new Map<string, (info?: unknown) => void>();
      const w = window as unknown as { Capacitor: unknown; keyboard: (event: string, info?: unknown) => void; asked: string[] };
      w.asked = [];
      const Sheet = { keyboardOver: ({ over }: { over: boolean }) => (w.asked.push(`over ${over}`), Promise.resolve()) };
      const Keyboard = {
        addListener: (event: string, f: (info?: unknown) => void) => (on.set(event, f), Promise.resolve({ remove: () => on.delete(event) })),
        setResizeMode: ({ mode }: { mode: string }) => (w.asked.push(mode), Promise.resolve()),
        setScroll: ({ isDisabled }: { isDisabled: boolean }) => (w.asked.push(isDisabled ? "still" : "scroll"), Promise.resolve()),
      };
      w.Capacitor = { getPlatform: () => platform, Plugins: { Sheet, Keyboard } };
      w.keyboard = (event, info) => on.get(event)?.(info);
    }, platform);
    await withInsets(page);
    await introDone(page);
    await page.goto(`${d.address}/client/demo.html#/`);
    await onCanvas(page);
    await until(async () => !(await page.locator(".yc-shell").getAttribute("class"))?.includes("enter"));
    const panel = page.locator("#dock-panel");
    const fire = (event: string, info?: unknown) => page.evaluate(([e, i]) => (window as unknown as { keyboard: (e: string, i: unknown) => void }).keyboard(e as string, i), [event, info] as const);
    const asked = () => page.evaluate(() => (window as unknown as { asked: string[] }).asked.join());
    const set = () => page.locator(".yc-shell").evaluate((el) => (el as HTMLElement).style.getPropertyValue("--vv-h"));
    for (const [w, h, kb] of [[390, 844, 320], [844, 390, 210]] as const) {
      await page.setViewportSize({ width: w, height: h });
      await page.getByRole("button", { name: /^Ask your assistant/ }).click();
      const field = panel.locator(".talk-foot textarea");
      await field.waitFor();
      await page.waitForTimeout(400);
      const glide = await panel.evaluate((el) => getComputedStyle(el).transitionProperty);
      assert.equal(glide.includes("padding-bottom"), platform === "ios", `${platform} ${w}: the lift glides on iOS only: ${glide}`);
      await fire("keyboardWillShow", { keyboardHeight: kb });
      await page.waitForTimeout(400);
      const p = await panel.boundingBox();
      const f = await field.boundingBox();
      assert.equal(await set(), "", `${platform} ${w}: no height from the page`);
      assert.ok(p && p.y <= 0 && p.y + p.height >= h, `${platform} ${w}: the sheet keeps its height: ${JSON.stringify(p)}`);
      assert.ok(f && f.y >= 0 && f.y + f.height <= h - kb, `${platform} ${w}: the field above the keyboard: ${JSON.stringify(f)}`);
      assert.equal(await panel.locator(".dp-head").isVisible(), w < h, `${platform} ${w}: on its side the head steps away`);
      await shot(page, `kb-${platform}-${w}`);
      await fire("keyboardWillHide");
      await page.waitForTimeout(400);
      const down = await field.boundingBox();
      assert.ok(down && down.y + down.height > h - kb && down.y + down.height <= h - (w < h ? INSETS.bottom : 0), `${platform} ${w}: the field back at the foot: ${JSON.stringify(down)}`);
      assert.equal(await panel.locator(".dp-head").isVisible(), true, `${platform} ${w}: the head back`);
      await page.getByRole("button", { name: /^Back to/ }).click();
      await until(() => new URL(page.url()).hash === "#/");
    }
    const twice = platform === "android" ? "over true,over false,over true,over false" : "none,still,native,scroll,none,still,native,scroll";
    await until(async () => (await asked()) === twice);
    if (platform === "ios") {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.evaluate(() => {
        const input = document.body.appendChild(document.createElement("input"));
        input.id = "elsewhere";
        input.focus();
        // A tap on iOS leaves the focus where it was, as Chromium's click would not.
        location.hash = "#/chat";
      });
      await panel.locator(".talk-foot textarea").waitFor();
      assert.equal(await page.evaluate(() => document.activeElement?.id), "", "the field elsewhere lets go");
      assert.equal(await asked(), twice, "not over the page while the keyboard is still going down");
      await fire("keyboardDidHide");
      await until(async () => (await asked()) === `${twice},none,still`);
    }
    assert.deepEqual(problems, []);
  }
});

test("the phone app's status bar: light icons over the wall and a dark sheet, dark icons over a sheet on Paper", { timeout: 60_000 }, async (t) => {
  const d = await door(t);
  const { page, problems } = await open(t, await launch(), PHONE);
  await page.addInitScript(() => {
    const w = window as unknown as { Capacitor: unknown; bars?: string };
    w.Capacitor = { Plugins: { SystemBars: { setStyle: ({ style }: { style: string }) => ((w.bars = style), Promise.resolve()) } } };
  });
  await introDone(page);
  const bars = () => page.evaluate(() => (window as unknown as { bars?: string }).bars);
  const look = (surface: string) => page.evaluate((surface) => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface, tint: "wall" })), surface);

  await page.goto(`${d.address}/client/demo.html#/`);
  await look("paper");
  await page.reload();
  await onCanvas(page);
  await until(async () => (await bars()) === "DARK");
  await page.evaluate(() => void (location.hash = "#/settings"));
  await until(async () => (await bars()) === "LIGHT");
  await page.evaluate(() => void (location.hash = "#/chat"));
  await until(async () => (await bars()) === "LIGHT");
  await page.evaluate(() => void (location.hash = "#/"));
  await until(async () => (await bars()) === "DARK");
  await page.evaluate(() => void (location.hash = "#/sources"));
  await until(async () => (await bars()) === "LIGHT");
  const tile = await page.locator(".cv-tiles .tile:not(.is-text)[data-tile]").first().getAttribute("data-tile");
  await page.evaluate((tile) => void (location.hash = `#/where/${tile}`), tile);
  await until(async () => (await bars()) === "DARK");
  await page.locator(".where").evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await until(async () => (await bars()) === "LIGHT");
  await page.evaluate(() => void (location.hash = "#/sources"));
  await until(async () => (await bars()) === "LIGHT");
  await page.setViewportSize({ width: 900, height: 844 });
  await until(async () => (await bars()) === "DARK");
  await page.setViewportSize({ width: 390, height: 844 });
  await look("dark");
  await page.reload();
  await page.locator(".big-sheet").waitFor();
  await page.waitForTimeout(300);
  assert.equal(await bars(), "DARK", "a dark sheet keeps the light icons");
  assert.deepEqual(problems, []);
});

test("Android's back button closes what is open first: a dialog over a sheet, the sheet, the assistant's panel; on the canvas the app leaves", { timeout: 60_000 }, async (t) => {
  const d = await door(t);
  const { page, problems } = await open(t, await launch(), PHONE);
  await introDone(page);
  await page.goto(`${d.address}/client/demo.html#/`);
  await onCanvas(page);
  const back = () => page.evaluate(() => (window as unknown as { ycBack(): boolean }).ycBack());
  assert.equal(await back(), false, "nothing open on the canvas: the app leaves");
  await page.evaluate(() => void (location.hash = "#/sources"));
  await page.locator(".big-sheet").waitFor();
  assert.equal(await back(), true);
  await until(async () => (await page.evaluate(() => location.hash)) === "#/");
  await page.getByRole("button", { name: /^Ask your assistant/ }).click();
  await page.locator("#dock-panel").getByRole("button", { name: "Back to Morning" }).waitFor();
  assert.equal(await back(), true);
  await until(async () => (await page.evaluate(() => location.hash)) === "#/");
  await page.evaluate(() => void (location.hash = "#/settings"));
  const sheet = page.getByRole("dialog", { name: "Settings" });
  await sheet.waitFor();
  await page.evaluate(() => {
    const dialog = document.createElement("dialog");
    dialog.id = "over";
    document.body.append(dialog);
    dialog.showModal();
  });
  assert.equal(await back(), true);
  assert.equal(await page.evaluate(() => (document.getElementById("over") as HTMLDialogElement).open), false, "the dialog closed");
  assert.equal(await page.evaluate(() => location.hash), "#/settings", "the sheet stays");
  assert.equal(await back(), true);
  await until(async () => (await page.evaluate(() => location.hash)) === "#/");
  assert.equal(await back(), false);
  assert.deepEqual(problems, []);
});

test("a pasted link that is not one to pair with says why in Dutch, at 390 and at 1440", { timeout: 60_000 }, async (t) => {
  const d = await door(t);
  const browser = await launch();
  for (const [size, o] of [["390", PHONE], ["1440", { viewport: { width: 1440, height: 900 } }]] as const) {
    const { page, problems } = await open(t, browser, { ...o, locale: "nl-NL" });
    await page.goto(`${d.address}/#/welcome/pair`);
    await page.getByRole("heading", { name: "Verbind dit apparaat" }).waitFor();
    await page.getByLabel("Koppellink").fill("https://192.168.1.20:7443/#code=ABCDE&trust=ca");
    await page.getByRole("button", { name: "Verbinden" }).click();
    await page.getByRole("alert").getByText("Your Canvas thuis wordt herkend aan zijn naam, maar deze link noemt een adres. Vraag een link met de naam.").waitFor();
    await page.getByLabel("Koppellink").fill("pi4.local");
    await page.getByRole("button", { name: "Verbinden" }).click();
    await page.getByRole("alert").getByText("Dat is geen koppellink. Kopieer de koppellink van Your Canvas thuis opnieuw.").waitFor();
    assert.equal(await noSideways(page), true);
    await shot(page, `c-nl1-pair-fault-${size}-nl`);
    await page.getByRole("button", { name: "Taal: Nederlands" }).click();
    await page.getByRole("option", { name: "English" }).click();
    await page.getByRole("alert").getByText("That is not a pairing link. Copy the pairing link from your home again.").waitFor();
    assert.deepEqual(problems, []);
  }
});

test("a home out of reach in Dutch: the home row of Home & devices says so in Dutch, at 1440 and at 390", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const { page, problems } = await open(t, await launch(), { viewport: { width: 1440, height: 900 }, locale: "nl-NL" });
  await pairFromLink(page, d.pairingLink());
  await page.evaluate(() => void (location.hash = "#/devices"));
  await page.getByRole("heading", { name: "Thuis en apparaten", exact: true, level: 1 }).waitFor();
  d.endAssistantStreams();
  await d.close();
  const said = page.getByText("Your Canvas op deze Mac antwoordt niet.");
  await said.first().waitFor({ timeout: 40_000 });
  assert.equal(await page.getByText("isn't answering", { exact: false }).count(), 0);
  assert.equal(await page.getByText("netwerk", { exact: false }).count(), 0);
  await shot(page, "c-nl1-home-away-1440-nl");
  await page.setViewportSize({ width: 390, height: 844 });
  await said.first().waitFor();
  await shot(page, "c-nl1-home-away-390-nl");
  assert.deepEqual(problems, []);
});
