// A packed app is driven by test/browser/packed.browser.ts, as its fuses keep Playwright's Electron launch out.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import electronPath from "electron";
import { _electron, type ElectronApplication } from "playwright-core";
import { build } from "vite";
import { computerName } from "../../src/program/supervisor.ts";
import { builtClient } from "../support/build.ts";
import { withIdeas } from "../support/ideas.ts";
import { onCanvas, openUnderSettings } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { until } from "../support/dir.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";
import { KEYS, standInImageSource, standInJob, standInRelease, standInRuntime, VERSION } from "../stand-ins/mac-runtime.ts";
import { standInSupervisorSocket } from "../stand-ins/supervisor-socket.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
let main: Promise<string> | undefined;
const builtMain = () => (main ??= (async () => {
  const outDir = mkdtempSync(path.join(tmpdir(), "yct-desktop-"));
  process.once("exit", () => rmSync(outDir, { recursive: true, force: true }));
  await build({ configFile: path.join(ROOT, "src/desktop/vite.config.ts"), logLevel: "silent", build: { outDir } });
  return path.join(outDir, "main.mjs");
})());

async function desktop(t: TestContext, { link = false, store, setUp }: { link?: boolean; store?: "keychain" | "windows" | "basic_text"; setUp?: boolean } = {}) {
  // Windows removes no file a running program holds.
  const dir = mkdtempSync(path.join(tmpdir(), "yct-"));
  let running: ElectronApplication | undefined;
  t.after(async () => {
    await running?.close().catch(() => {});
    rmSync(dir, { recursive: true, force: true, maxRetries: 10 });
  });
  const door = await standInFrontDoor(dir);
  t.after(() => door.close());
  const supervisorHome = path.join(dir, "supervisor");
  let socket: Awaited<ReturnType<typeof standInSupervisorSocket>> | undefined;
  if (link) {
    socket = await standInSupervisorSocket(supervisorHome, () => ({ ok: true, answer: door.pairingLink() }), (device) => {
      if (!door.devices.some((d) => d.id === device && d.revokedAt === null)) return { ok: false, error: "There is no paired device with this id." };
      door.thisMachine.add(device as string);
      return { ok: true, answer: `The device ${device} runs on this host.` };
    });
    t.after(() => socket!.close());
  }
  const place = path.join(dir, "place");
  const setting: string[] = [];
  let download = () => {};
  if (setUp) {
    const source = await standInImageSource(standInRelease(dir), { held: new Promise<void>((resolve) => (download = resolve)) });
    t.after(() => source.close());
    const job = standInJob(supervisorHome, () => door.pairingLink());
    t.after(() => job.close());
    setting.push("--release", standInRuntime(path.join(dir, "app-release")), "--from", source.address, "--release-key", KEYS[0]!);
  }
  const output: string[] = [];
  const home = path.join(dir, "home");
  const own = ["--home", home, "--supervisor-home", supervisorHome, "--runtime-home", place, "--use-mock-keychain", ...(store ? ["--stand-in-store", store] : []), ...setting];
  const args = [await builtMain(), ...own, "--files", await builtClient()];
  const app = (running = await _electron.launch({ executablePath: electronPath as unknown as string, args, timeout: 30_000 }));
  app.process().stdout?.on("data", (d) => output.push(String(d)));
  app.process().stderr?.on("data", (d) => output.push(String(d)));
  const page = await app.firstWindow();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  return { app, door, page, output, problems, home, args, socket, place, supervisorHome, download: () => download() };
}

const said = (page: Awaited<ReturnType<typeof desktop>>["page"]) =>
  page.evaluate(() => document.querySelector('meta[name="yourcanvas-client"]')!.getAttribute("data-local-supervisor"));

test("the desktop app pairs by itself with the supervisor on this computer and opens the introduction, connected: it never sees the pairing step", { timeout: 90_000 }, async (t) => {
  const { door, page, output, problems } = await desktop(t, { link: true });
  await page.getByRole("link", { name: "Create canvas" }).waitFor();
  assert.equal(await page.getByRole("link", { name: "Connect to your home" }).count(), 0);
  await page.getByRole("link", { name: "Create canvas" }).click();
  await page.getByRole("link", { name: "Skip for now" }).click();
  await page.getByRole("heading", { name: "Your first canvas" }).waitFor();
  await page.getByRole("link", { name: "Next" }).click();
  await page.getByRole("heading", { name: "Unlock more possibilities" }).waitFor();
  await page.evaluate(() => void (location.hash = "#/"));
  await onCanvas(page);
  assert.equal(await said(page), "paired");
  assert.equal(door.devices.length, 1);
  assert.equal(door.devices[0]!.name, computerName());
  assert.match(new URL(page.url()).origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(new URL(page.url()).hash, "#/", "the session secret left the address");
  assert.equal(await page.evaluate(() => typeof (globalThis as { require?: unknown }).require + typeof (globalThis as { process?: unknown }).process), "undefinedundefined", "no Node in the window");
  assert.equal(await page.evaluate(async () => {
    const w = window as unknown as { ran?: boolean };
    document.head.append(Object.assign(document.createElement("script"), { textContent: "window.ran = true" }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    return w.ran ?? false;
  }), false, "no inline script");
  assert.doesNotMatch(output.join(""), /#code=|#session=|PAIRS-WITHA/, "never the link, its code or the session secret");
  assert.deepEqual(problems, []);
});

test("the desktop app sets this Mac up after the welcome, shows how far it is after the first canvas, pairs by itself, and removes it again from Settings › Home & devices", { timeout: 120_000 }, async (t) => {
  const { door, page, output, problems, place, supervisorHome, download } = await desktop(t, { setUp: true });
  await page.getByRole("link", { name: "Create canvas" }).click();
  await page.getByRole("link", { name: "Skip for now" }).click();
  await page.getByRole("heading", { name: "Your first canvas" }).waitFor();
  await page.getByRole("link", { name: "Next" }).click();
  await page.getByRole("heading", { name: "Setting up this Mac" }).waitFor();
  assert.equal(await page.getByRole("heading", { name: "Connect this device" }).count(), 0, "no pairing step");
  await page.locator('.setup-step li[aria-current="step"] b', { hasText: "Downloading what it needs (1 MB)" }).waitFor();
  await shot(page, "setup-progress");
  assert.deepEqual(await page.locator(".setup-bar span").evaluate((el) => [(el as HTMLElement).style.width, getComputedStyle(el).transitionProperty]), ["", "transform"]);
  const card = page.locator(".setup-step .pairing");
  const look = () => card.evaluate((el) => [el, el.querySelector(".setup-bar span")!].map((e) => getComputedStyle(e).backgroundColor));
  const turned = async (colorScheme: "light" | "dark", colours: string[]) => {
    await page.emulateMedia({ colorScheme });
    await until(async () => (await look()).join() === colours.join(), 2_000).catch(() => {});
    assert.deepEqual(await look(), colours, colorScheme);
  };
  await turned("light", ["rgb(251, 250, 246)", "rgb(28, 27, 24)"]);
  await shot(page, "setup-progress-light");
  await turned("dark", ["rgb(22, 26, 36)", "rgb(255, 255, 255)"]);
  await shot(page, "setup-progress-dark");
  const bar = page.getByRole("progressbar", { name: "Setting up this Mac" });
  assert.ok(Number(await bar.getAttribute("aria-valuenow")) < 100);
  download();
  await page.getByRole("heading", { name: "Unlock more possibilities" }).waitFor({ timeout: 60_000 });
  assert.equal(door.devices.length, 1);
  assert.equal(door.devices[0]!.name, computerName());
  assert.ok(existsSync(path.join(place, VERSION, "machine", "engine-root.img")));
  assert.ok(existsSync(path.join(supervisorHome, "installed")));

  await page.evaluate(() => ((localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-widget-menu-told", "seen")), void (location.hash = "#/")));
  await onCanvas(page);
  await openUnderSettings(page, "Home & devices");
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  const confirm = page.getByRole("dialog", { name: "Remove Your Canvas from this Mac?" });
  await confirm.waitFor();
  assert.equal(await confirm.getByRole("checkbox", { name: "Also remove my data" }).isChecked(), false);
  await shot(page, "setup-remove");
  await confirm.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByRole("link", { name: "Create canvas" }).waitFor({ timeout: 30_000 });
  assert.equal(existsSync(place), false, "the runtime and its images went");
  assert.equal(existsSync(path.join(supervisorHome, "installed")), false, "the job went");
  assert.ok(existsSync(supervisorHome), "the home stays");
  assert.doesNotMatch(output.join(""), /#code=|#session=|PAIRS-WITHA/, "never the link, its code or the session secret");
  assert.deepEqual(problems, []);
});

const band = (page: Awaited<ReturnType<typeof desktop>>["page"]) => page.evaluate(() => {
  const at = (el: Element, pseudo?: string) => (getComputedStyle(el, pseudo) as unknown as Record<string, string>)["appRegion"];
  const bar = document.querySelector(".cv-bar, .intro .top")!;
  const first = bar.querySelector("a, button")!;
  return {
    height: getComputedStyle(document.documentElement).getPropertyValue("--tb-h"), strip: getComputedStyle(document.body, "::before").height,
    moves: at(document.body, "::before"), control: at(first), firstLeft: parseFloat(getComputedStyle(bar).paddingLeft), innerHeight,
  };
});

test("the desktop window has no system title bar: the page runs to its top edge, the traffic lights stand in the menu's band at the left and the page leaves them room; the band moves the window, its buttons do not; full screen gives the room back", { timeout: 90_000, skip: process.platform !== "darwin" && "the traffic lights are macOS's" }, async (t) => {
  const { app, page, problems } = await desktop(t, { link: true });
  const window = () => app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0]!;
    return { bounds: w.getBounds(), content: w.getContentBounds(), lights: w.getWindowButtonPosition() };
  });
  await page.getByRole("link", { name: "Create canvas" }).waitFor();
  const w = await window();
  assert.equal(w.content.height, w.bounds.height, "no system title bar above the page");
  assert.deepEqual(w.lights, { x: 20, y: 31 });
  let seen = await band(page);
  assert.equal(seen.innerHeight, w.bounds.height);
  assert.deepEqual([seen.height, seen.strip, seen.moves, seen.control], ["76px", "76px", "drag", "no-drag"]);
  assert.ok(seen.firstLeft >= 90, `the top's edge at ${seen.firstLeft}, right of the lights`);
  await page.evaluate(() => (localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-widget-menu-told", "seen")));
  await page.evaluate(() => void (location.hash = "#/"));
  await onCanvas(page);
  seen = await band(page);
  assert.ok(seen.firstLeft >= 90, `the menu's edge at ${seen.firstLeft}, right of the lights`);
  assert.equal(seen.control, "no-drag");
  await page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: "Settings" }).click();
  await page.getByRole("heading", { name: "Settings", exact: true }).waitFor();
  assert.equal(await page.locator(".big-sheet").evaluate((el) => getComputedStyle(el).top), "76px", "the sheet below the band");
  await page.keyboard.press("Escape");
  assert.deepEqual(await page.evaluate(() => {
    const dialog = document.body.appendChild(Object.assign(document.createElement("dialog"), { textContent: "A window" }));
    dialog.showModal();
    const top = dialog.getBoundingClientRect().top;
    dialog.remove();
    const inside = ["approval", "yc-dialog wide"].every((className) => {
      const long = document.body.appendChild(Object.assign(document.createElement("dialog"), { className, innerHTML: "<p>A long window</p>".repeat(80) }));
      long.showModal();
      const bottom = long.getBoundingClientRect().bottom;
      long.remove();
      return bottom <= innerHeight;
    });
    const mark = document.body.appendChild(Object.assign(document.createElement("div"), { className: "lock-mark" }));
    const left = getComputedStyle(mark).left;
    mark.remove();
    return { below: top >= 76, inside, left };
  }), { below: true, inside: true, left: "100px" });
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setFullScreen(true));
  await until(async () => (await band(page)).height === "0px", 10_000);
  assert.ok((await band(page)).firstLeft < 90);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setFullScreen(false));
  await until(async () => (await band(page)).height === "76px", 10_000);
  assert.deepEqual(problems, []);
});

test("without a supervisor on this computer, the desktop app's introduction asks for a pairing link", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await desktop(t);
  await page.getByRole("link", { name: "Connect to your home" }).click();
  await page.getByRole("heading", { name: "Connect this device" }).waitFor();
  assert.equal(await said(page), "none");
  assert.equal(door.devices.length, 0);
  assert.deepEqual(problems, []);
});

test("another address never opens in the desktop app's window: a link goes to the person's browser, a new window is refused, nothing loads from it", { timeout: 90_000 }, async (t) => {
  const { app, page } = await desktop(t, { link: true });
  await page.getByRole("link", { name: "Create canvas" }).waitFor();
  await page.evaluate(() => void (location.hash = "#/"));
  await onCanvas(page);
  let hits = 0;
  const other = http.createServer((_req, res) => (hits++, res.end("<title>elsewhere</title>")));
  await new Promise<void>((resolve) => other.listen(0, "127.0.0.1", resolve));
  t.after(() => other.close());
  const elsewhere = `http://127.0.0.1:${(other.address() as AddressInfo).port}/`;
  await app.evaluate(({ shell }) => {
    const opened: string[] = [];
    (globalThis as { opened?: string[] }).opened = opened;
    shell.openExternal = async (url: string) => void opened.push(url);
  });
  const own = page.url();
  await page.evaluate((href) => {
    const a = Object.assign(document.createElement("a"), { href, textContent: "elsewhere" });
    document.body.append(a);
    a.click();
  }, `${elsewhere}link`);
  await page.evaluate((href) => {
    const a = Object.assign(document.createElement("a"), { href, target: "_blank", textContent: "elsewhere" });
    document.body.append(a);
    a.click();
  }, `${elsewhere}blank`);
  assert.equal(await page.evaluate((href) => globalThis.open(href), `${elsewhere}open`), null);
  assert.equal(await page.evaluate(() => globalThis.open("/client/", "_blank")), null, "not even a window of its own");
  const fetched = await page.evaluate((href) => fetch(href).then(() => "loaded", () => "refused"), `${elsewhere}fetch`);
  const opened = async () => app.evaluate(() => (globalThis as { opened?: string[] }).opened ?? []);
  for (let i = 0; i < 100 && (await opened()).length < 3; i++) await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(await opened(), [`${elsewhere}link`, `${elsewhere}blank`, `${elsewhere}open`], "in the person's browser");
  assert.equal(fetched, "refused");
  assert.equal(hits, 0, "nothing in the window reached the other site");
  assert.equal(app.windows().length, 1);
  assert.equal(page.url(), own);
});

type App = Awaited<ReturnType<typeof desktop>>["app"];
const windowState = (app: App) => app.evaluate(({ app, BrowserWindow }) => ({
  windows: BrowserWindow.getAllWindows().map((w) => w.isVisible()), dock: app.dock?.isVisible(),
}));
const menuBar = (app: App) => app.evaluate(() => {
  const { tray, menu, icon } = (globalThis as unknown as { yourcanvasMenuBar: { tray: Electron.Tray; menu: Electron.Menu; icon: Electron.NativeImage } }).yourcanvasMenuBar;
  const items = menu.items.filter((i) => i.type !== "separator" && i.visible)
    .map((i) => `${i.label}${i.type === "checkbox" ? (i.checked ? " [x]" : " [ ]") : ""}${i.enabled ? "" : " (disabled)"}`);
  return { present: !tray.isDestroyed(), items, template: icon.isTemplateImage(), scales: icon.getScaleFactors(), size: icon.getSize() };
});
const choose = (app: App, label: string) => app.evaluate((_electron, label) => {
  const { menu } = (globalThis as unknown as { yourcanvasMenuBar: { menu: Electron.Menu } }).yourcanvasMenuBar;
  menu.items.find((i) => i.label === label)!.click();
}, label);
const closeWindow = (app: App) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
const throughProgram = (page: Awaited<ReturnType<typeof desktop>>["page"], home: string) =>
  fetch(`${new URL(page.url()).origin}/supervisor/state`, { headers: { "yc-session": readFileSync(path.join(home, "session"), "utf8").trim() } }).then((r) => r.status, () => 0);
/** `quit` does not return to the test once quitting starts; under the tests' debugger Node waits for it to let go. */
async function quitBy(app: App, quit: (app: App) => Promise<unknown>) {
  const child = app.process();
  const exit = new Promise((resolve) => child.once("exit", resolve));
  const end = new Promise((resolve) => {
    child.stderr?.on("data", (d) => String(d).includes("Waiting for the debugger to disconnect") && resolve(undefined));
  });
  void quit(app).catch(() => {});
  await Promise.race([exit, end]);
  child.kill();
  await exit;
}

test("closing the window leaves the program running, with its icon in the menu bar; Open shows the same window again, still signed in", { timeout: 90_000 }, async (t) => {
  const { app, door, page, home, problems } = await desktop(t, { link: true });
  await page.getByRole("link", { name: "Create canvas" }).waitFor();
  assert.deepEqual(await menuBar(app), {
    present: true, template: true, scales: [1, 2], size: { width: 16, height: 16 },
    items: ["Open Your Canvas", "Start at login [ ] (disabled)", "Keep in Dock [ ]", "Show logs", "Quit Your Canvas"],
  });
  const own = page.url();

  await closeWindow(app);
  await until(async () => (await windowState(app)).windows[0] === false);
  assert.deepEqual(await windowState(app), { windows: [false], dock: false }, "hidden, and the Dock icon gone with it");
  assert.equal((await menuBar(app)).present, true);
  const seen = door.engine.seen.length;
  assert.equal(await throughProgram(page, home), 200, "the program still serves, signing with its device key");
  assert.ok(door.engine.seen.length > seen);

  await choose(app, "Open Your Canvas");
  await until(async () => (await windowState(app)).windows[0] === true);
  assert.deepEqual(await windowState(app), { windows: [true], dock: true });
  assert.equal(page.url(), own, "the same page");
  await page.getByRole("link", { name: "Create canvas" }).waitFor();
  assert.equal(door.devices.length, 1, "not paired again");
  assert.deepEqual(problems, []);
});

test("Quit in the menu bar's menu ends the program", { timeout: 90_000 }, async (t) => {
  const { app, page, home } = await desktop(t, { link: true });
  await page.getByRole("link", { name: "Create canvas" }).waitFor();
  await closeWindow(app);
  await until(async () => (await windowState(app)).windows[0] === false);
  await quitBy(app, (app) => choose(app, "Quit Your Canvas"));
  assert.equal(await throughProgram(page, home), 0, "nothing answers on its address");
});

// A script cannot send Cmd+Q or the app menu's Quit to an app that is not in front, which the tests' app never is.
test("quitting the app (Cmd+Q, the app menu's Quit) ends the program with its window open, not only the window", { timeout: 90_000 }, async (t) => {
  const { app, page, home } = await desktop(t, { link: true });
  await page.getByRole("link", { name: "Create canvas" }).waitFor();
  await quitBy(app, (app) => app.evaluate(({ app }) => app.quit()));
  assert.equal(await throughProgram(page, home), 0);
});

test("a second start hands over to the first and ends: the window shows again, and one program runs", { timeout: 90_000 }, async (t) => {
  const { app, door, page, args, home } = await desktop(t, { link: true });
  await page.getByRole("link", { name: "Create canvas" }).waitFor();
  await closeWindow(app);
  await until(async () => (await windowState(app)).windows[0] === false);
  const second = spawn(electronPath as unknown as string, args, { stdio: "ignore" });
  const code = await new Promise<number | null>((resolve) => second.once("exit", resolve));
  assert.equal(code, 0, "the second start ends by itself");
  await until(async () => (await windowState(app)).windows[0] === true);
  assert.deepEqual(await windowState(app), { windows: [true], dock: true });
  assert.equal(await throughProgram(page, home), 200);
  assert.equal(door.devices.length, 1);
});

test("the app link of a sign-in at an MCP server's provider reaches the window, from a second start's arguments and from macOS's open-url: it finishes the sign-in and opens the server's page", { timeout: 120_000 }, async (t) => {
  const { app, door, page, args, problems } = await desktop(t, { link: true });
  await page.getByRole("link", { name: "Create canvas" }).click();
  await page.getByRole("link", { name: "Skip for now" }).click();
  await page.getByRole("link", { name: "Next" }).click();
  await page.evaluate(() => void (location.hash = "#/"));
  await onCanvas(page);
  const mcp = door.engine.mcp;
  const url = "https://mcp.linear.test/mcp";
  const server = mcp.add(url);
  const signIn = () => mcp.appLinkFor((mcp.hostRoute("POST /supervisor/mcp/sign-in", { account: server.account, url, app: true })![1] as { authorize: string }).authorize);
  // Windows and Linux: the system starts the app again with the address.
  const second = spawn(electronPath as unknown as string, [...args, signIn()], { stdio: "ignore" });
  assert.equal(await new Promise<number | null>((resolve) => second.once("exit", resolve)), 0);
  await until(() => mcp.host.get(server.account)?.signIn?.signedIn === true);
  await until(() => new URL(page.url()).hash === `#/assistant/mcp/${server.account}`);
  await page.getByText("Connected to Linear", { exact: true }).waitFor();
  mcp.hostRoute("POST /supervisor/mcp/sign-out", { account: server.account });
  await page.evaluate(() => void (location.hash = "#/"));
  const link = signIn();
  await app.evaluate(({ app }, l) => void app.emit("open-url", { preventDefault() {} }, l), link);
  await until(() => mcp.host.get(server.account)?.signIn?.signedIn === true);
  await until(() => new URL(page.url()).hash === `#/assistant/mcp/${server.account}`);
  await app.evaluate(({ app }) => void app.emit("open-url", { preventDefault() {} }, "yourcanvas://elsewhere#x"));
  assert.deepEqual(problems, []);
});

test("a gallery link from the website reaches the window, from macOS's open-url and from a second start's arguments: it opens the widget's page in Discover, nothing added; a malformed one is not taken", { timeout: 120_000 }, async (t) => {
  const { app, door, page, args, problems } = await desktop(t, { link: true });
  await page.getByRole("link", { name: "Create canvas" }).click();
  await page.getByRole("link", { name: "Skip for now" }).click();
  await page.getByRole("link", { name: "Next" }).click();
  await page.evaluate(() => void (location.hash = "#/"));
  await onCanvas(page);
  withIdeas(door);
  await until(() => door.tasks.tasks.size > 0, 15_000);
  const tasks = [...door.tasks.tasks.keys()];
  const ideas = page.getByRole("dialog", { name: "Discover" });
  await app.evaluate(({ app }) => void app.emit("open-url", { preventDefault() {} }, "yourcanvas://gallery/weather"));
  await until(() => new URL(page.url()).hash === "#/ideas/weather");
  await ideas.getByRole("heading", { name: "Weather" }).waitFor();
  await page.evaluate(() => void (location.hash = "#/"));
  const second = spawn(electronPath as unknown as string, [...args, "yourcanvas://gallery/inbox"], { stdio: "ignore" });
  assert.equal(await new Promise<number | null>((resolve) => second.once("exit", resolve)), 0);
  await until(() => new URL(page.url()).hash === "#/ideas/inbox");
  await ideas.getByRole("heading", { name: "Your inbox" }).waitFor();
  await app.evaluate(({ app }) => void app.emit("open-url", { preventDefault() {} }, "yourcanvas://gallery/Weather?x=1"));
  await page.waitForTimeout(500);
  assert.equal(new URL(page.url()).hash, "#/ideas/inbox");
  assert.deepEqual([...door.tasks.tasks.keys()], tasks, "nothing was added");
  assert.deepEqual(problems, []);
});

test("Keep in Dock keeps the Dock icon while the window is closed, and the home remembers it", { timeout: 90_000 }, async (t) => {
  const { app, page, home } = await desktop(t, { link: true });
  await page.getByRole("link", { name: "Create canvas" }).waitFor();
  await choose(app, "Keep in Dock");
  assert.ok((await menuBar(app)).items.includes("Keep in Dock [x]"));
  assert.equal(JSON.parse(readFileSync(path.join(home, "menu-bar.json"), "utf8")).keepInDock, true);
  await closeWindow(app);
  await until(async () => (await windowState(app)).windows[0] === false);
  assert.deepEqual(await windowState(app), { windows: [false], dock: true });
  await choose(app, "Keep in Dock");
  await until(async () => (await windowState(app)).dock === false);
  assert.equal(JSON.parse(readFileSync(path.join(home, "menu-bar.json"), "utf8")).keepInDock, false);
});

const PASSWORD = "four calm words here";

async function onItsCanvas(page: Awaited<ReturnType<typeof desktop>>["page"]) {
  await page.locator(".intro[data-paired]").waitFor();
  await page.evaluate(() => ((localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-widget-menu-told", "seen")), void (location.hash = "#/")));
  await onCanvas(page);
}

test("the desktop app seals its device key with the system's store: Devices says so, it signs an approval, a restart opens it again; the app preserves its pairing when the store refuses access", { timeout: 150_000 }, async (t) => {
  const { app, page, home, args, socket, door, problems } = await desktop(t, { link: true });
  await onItsCanvas(page);
  const file = path.join(home, "device-key.json");
  const kept = JSON.parse(readFileSync(file, "utf8"));
  assert.equal(kept.privateKey, undefined, "no key in the clear");
  assert.equal(typeof kept.sealed, "string");
  await openUnderSettings(page, "Home & devices");
  const mine = page.getByRole("region", { name: "Devices" }).locator(".s-open").first();
  await until(async () => (await mine.locator(".s-chip").allTextContents()).join() === "This device,Home");
  await mine.click();
  await page.locator(".device-part").getByText("In this Mac's keychain. A copied disk or backup can't use it.", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  const approvals = page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name: /^Approvals/ });
  await until(async () => (await approvals.getAttribute("aria-label")) === "Approvals: An action is waiting for your approval");
  await approvals.click();
  await page.getByRole("button", { name: "Look at it" }).click();
  await page.getByRole("dialog", { name: "Approve this?" }).getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByText("Approved. It is being sent now, once.").waitFor();
  await until(() => door.engine.actions[0]!.approvedBy === door.devices[0]!.id);
  await app.close();
  const relaunch = async () => {
    const again = await _electron.launch({ executablePath: electronPath as unknown as string, args, timeout: 30_000 });
    t.after(() => again.close().catch(() => {}));
    const window = await again.firstWindow();
    window.on("pageerror", (e) => problems.push(e.message));
    return { again, window };
  };
  const first = await relaunch();
  await first.window.locator(".intro[data-paired]").waitFor();
  assert.equal(door.devices.length, 1);
  await first.again.close();
  const inaccessible = JSON.stringify({ ...kept, sealed: Buffer.from("not this store's").toString("base64") });
  writeFileSync(file, inaccessible, { mode: 0o600 });
  const second = await relaunch();
  const p = second.window;
  await p.getByRole("heading", { name: "Can’t open this device’s key" }).waitFor();
  assert.ok(existsSync(file), "the key survives a Keychain refusal");
  assert.equal(await p.getByLabel("Pairing link").count(), 0, "no pairing while the key is inaccessible");
  await p.getByRole("button", { name: "Try again" }).click();
  await p.getByRole("alert").filter({ hasText: "The key is still unavailable" }).waitFor();
  assert.ok(readFileSync(file, "utf8") === inaccessible);
  await p.getByRole("button", { name: "Pair again", exact: true }).click();
  const confirm = p.getByRole("dialog", { name: "Replace this pairing?" });
  await confirm.getByText(/old device will still be listed on your home/).waitFor();
  assert.ok(await confirm.evaluate((d) => d.classList.contains("yc-trusted")));
  assert.ok(await confirm.getByRole("button", { name: "Keep pairing" }).evaluate((el) => el === document.activeElement));
  await shot(p, "key-recovery-confirm");
  await p.keyboard.press("Escape");
  await confirm.waitFor({ state: "detached" });
  assert.ok(readFileSync(file, "utf8") === inaccessible && existsSync(path.join(home, "front-door.json")));
  writeFileSync(file, JSON.stringify(kept), { mode: 0o600 });
  await p.getByRole("button", { name: "Try again" }).click();
  await p.locator(".intro[data-paired]").waitFor();
  assert.equal(door.devices.length, 1, "retry keeps the original pairing");
  await second.again.close();
  writeFileSync(file, inaccessible, { mode: 0o600 });
  await socket!.close();
  const third = await relaunch();
  const recovery = third.window;
  await recovery.getByRole("button", { name: "Language: English" }).click();
  await recovery.getByRole("option", { name: "Nederlands" }).click();
  await recovery.getByRole("heading", { name: "De sleutel is niet beschikbaar" }).waitFor();
  await shot(recovery, "key-recovery-nl");
  await recovery.getByRole("button", { name: "Opnieuw koppelen" }).click();
  const forget = recovery.getByRole("button", { name: "Vergeten en opnieuw koppelen" });
  await recovery.route("**/program/unpaired", (r) => r.fulfill({ status: 409, json: { error: "busy" } }), { times: 1 });
  await forget.click();
  await recovery.getByText("De koppeling kon niet worden gewist. Probeer het opnieuw.").waitFor();
  assert.ok(readFileSync(file, "utf8") === inaccessible);
  await forget.click();
  const link = recovery.getByLabel("Koppellink", { exact: true });
  await link.waitFor();
  assert.ok(!existsSync(file) && !existsSync(path.join(home, "front-door.json")));
  assert.equal(door.devices.length, 1);
  assert.equal(door.devices[0]!.revokedAt, null, "forgetting locally does not revoke the old device on the home");
  await link.fill(door.pairingLink());
  await recovery.getByRole("button", { name: "Verbinden", exact: true }).click();
  await recovery.getByText("Dit apparaat is met Your Canvas thuis verbonden.").waitFor();
  assert.equal(door.devices.length, 2);
  assert.deepEqual(problems, []);
});

test("the desktop app keeps the page's choices between launches: the same address, so its language and its tour stay", { timeout: 120_000 }, async (t) => {
  const { app, page, args } = await desktop(t, { link: true });
  await onItsCanvas(page);
  await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
  const origin = new URL(page.url()).origin;
  await app.close();
  const again = await _electron.launch({ executablePath: electronPath as unknown as string, args, timeout: 30_000 });
  t.after(() => again.close().catch(() => {}));
  const window = await again.firstWindow();
  await until(async () => (await window.evaluate(() => document.documentElement.lang)) === "nl");
  assert.equal(new URL(window.url()).origin, origin);
  assert.equal(await window.evaluate(() => localStorage.getItem("yourcanvas-tour")), "seen", "no tour again");
});

test("the desktop app's notices are Electron's own: a click shows the app's window on the notice's place, never the person's browser", { timeout: 90_000 }, async (t) => {
  const { app, door, page, home, problems } = await desktop(t, { link: true });
  await onItsCanvas(page);
  await app.evaluate(({ Notification, shell }) => {
    const g = globalThis as unknown as { shown: Electron.Notification[]; opened: string[] };
    Object.assign(g, { shown: [], opened: [] });
    Notification.prototype.show = function (this: Electron.Notification) {
      g.shown.push(this);
    };
    shell.openExternal = async (url: string) => void g.opened.push(url);
  });
  const session = readFileSync(path.join(home, "session"), "utf8").trim();
  const on = await fetch(`${new URL(page.url()).origin}/program/notices`, { method: "PUT", headers: { "yc-session": session, "content-type": "application/json" }, body: JSON.stringify({ on: true }) });
  assert.deepEqual(await on.json(), { system: true, on: true });
  await closeWindow(app);
  await until(async () => (await windowState(app)).windows[0] === false);
  await until(async () => {
    door.engine.emit("action pending", { id: "act-1", account: "acc-1", operation: "send" });
    return (await app.evaluate(() => (globalThis as unknown as { shown: unknown[] }).shown.length)) > 0;
  });
  assert.equal(await app.evaluate(() => (globalThis as unknown as { shown: Electron.Notification[] }).shown[0]!.title), "Waiting for your approval");
  await app.evaluate(() => (globalThis as unknown as { shown: Electron.Notification[] }).shown[0]!.emit("click"));
  await until(async () => (await windowState(app)).windows[0] === true);
  await until(() => new URL(page.url()).hash === "#/approvals/act-1");
  assert.deepEqual(await app.evaluate(() => (globalThis as unknown as { opened: string[] }).opened), [], "nothing in the person's browser");
  await page.waitForTimeout(500);
  assert.equal(await page.getByText("Open the client at the address", { exact: false }).count(), 0, "still with its session");
  assert.deepEqual(problems, []);
});

test("Remember on this device in the desktop app: the tick on the locked surface; after a restart of the host the app unlocks it by itself and says so; a revoked device no longer unlocks", { timeout: 120_000 }, async (t) => {
  const { door, page, output, problems, home, socket } = await desktop(t, { link: true, store: "keychain" });
  await onItsCanvas(page);
  const device = door.devices[0]!.id;
  await until(() => socket!.machines.includes(device));
  assert.ok(door.thisMachine.has(device));

  door.encryption.turnOn(PASSWORD);
  door.encryption.state.startingMs = 300;
  door.restart();
  const locked = page.getByRole("dialog", { name: "Your home is locked" });
  const tick = locked.getByRole("checkbox", { name: "Remember on this device" });
  await tick.waitFor({ timeout: 15_000 });
  assert.equal(await tick.isChecked(), true, "ticked by default in the desktop app");
  await locked.getByText("This Mac stores it in its keychain and unlocks your home automatically.").waitFor();
  await locked.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await locked.getByRole("button", { name: "Unlock" }).click();
  await locked.waitFor({ state: "detached", timeout: 15_000 });
  await until(() => door.encryption.state.rememberers.has(device));
  const secret = door.encryption.state.rememberers.get(device)!;
  const file = path.join(home, "remembered");
  assert.ok(existsSync(file));
  assert.ok(!readFileSync(file, "utf8").includes(secret), "sealed by the store, not in the clear");

  door.restart();
  const note = page.locator(".yc-unlocked-note");
  await note.getByText("This Mac unlocked your home.").waitFor({ timeout: 15_000 });
  assert.equal(door.encryption.lock(), "unlocked");
  await shot(page, "w88-desktop-unlocked-by-itself");
  await note.getByRole("button", { name: "Close" }).click();

  door.revoke(device);
  door.restart();
  await page.waitForTimeout(3_000);
  assert.equal(door.encryption.lock(), "locked");
  const kept = await page.evaluate(() => [location.href, JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage })].join("\n"));
  for (const words of [secret, PASSWORD]) {
    assert.ok(!kept.includes(words), "not in the page's address or storage");
    assert.ok(!output.join("").includes(words), "never logged");
  }
  assert.deepEqual(problems, []);
});

test("Remember on this device on Windows: offered as on a Mac, and the tick says other programs of the same person can still reach it", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await desktop(t, { link: true, store: "windows" });
  await onItsCanvas(page);
  door.encryption.turnOn(PASSWORD);
  door.encryption.state.startingMs = 300;
  door.restart();
  const locked = page.getByRole("dialog", { name: "Your home is locked" });
  const tick = locked.getByRole("checkbox", { name: "Remember on this device" });
  await tick.waitFor({ timeout: 15_000 });
  assert.equal(await tick.isChecked(), true);
  await locked.getByText("Windows locks it for you, and this computer unlocks your home automatically. Other programs you run can still reach it.").waitFor();
  assert.deepEqual(problems, []);
});

test("where the system's store is only basic_text, the desktop app offers no tick and remembers nothing", { timeout: 90_000 }, async (t) => {
  const { door, page, home, problems } = await desktop(t, { link: true, store: "basic_text" });
  await onItsCanvas(page);
  door.encryption.turnOn(PASSWORD);
  door.encryption.state.startingMs = 300;
  door.restart();
  const locked = page.getByRole("dialog", { name: "Your home is locked" });
  await locked.getByLabel("Password", { exact: true }).waitFor({ timeout: 15_000 });
  assert.equal(await page.getByRole("checkbox").count(), 0);
  await locked.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await locked.getByRole("button", { name: "Unlock" }).click();
  await locked.waitFor({ state: "detached", timeout: 15_000 });
  assert.equal(door.encryption.state.rememberers.size, 0);
  assert.equal(existsSync(path.join(home, "remembered")), false);
  assert.deepEqual(problems, []);
});
