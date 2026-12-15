import { app, BrowserWindow, dialog, Menu, nativeImage, Notification, powerMonitor, safeStorage, session, shell, Tray } from "electron";
import { DIAGNOSIS_ITEM, DIAGNOSIS_SCRIPT, macMenu, UPDATE_CHECK_SCRIPT, UPDATE_CHECK_TRAY_ITEM } from "./app-menu.ts";
import { existsSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { keepKeysFor, unlessShut } from "../program/file-keys.ts";
import { defaultHome, homePaths, prepareHome } from "../program/home.ts";
import type { NoticeSender } from "../program/notices.ts";
import { appLog } from "../program/app-log.ts";
import { lookHere, paired } from "../program/paired.ts";
import { standInStore, type SystemStore } from "../program/remembered.ts";
import { serveClient, serveOnKeptPort } from "../program/serve.ts";
import { askRestore, computerName, pairAtStart, machineReporter, sayThisMachine, supervisorHome, supervisorState } from "../program/supervisor.ts";
import { putCommandOnPath } from "../program/command.ts";
import { computerHost, readRelease, takeOverAtStart, thisComputer } from "../program/this-computer.ts";
import { windowsSide, windowsSteps } from "../program/windows-home.ts";
import { inHome, PLACE, SUPERVISOR_HOME, wsl } from "../program/wsl.ts";
import { appUpdate, LOOK_EVERY_MS, quitAfterSwitch, type System, updateByItself } from "../program/app-update.ts";
import { isAppLink } from "../lib/app-link.ts";
import { checkoutRefusal } from "./checkout-homes.ts";
import { onFirst } from "./first-show.ts";
import { AT_LOGIN, linuxDesktop } from "./linux-desktop.ts";
import { keepInDock, markPixels, setKeepInDock, startAtLoginAtStart, type LoginItem } from "./menu-bar.ts";
import { overlay, titleBar } from "./title-bar.ts";

// Electron and Chromium put their own arguments around ours; only ours are read. A bare "--" (which `pnpm desktop --`
// passes on) would end the options, so it is left out.
const { values } = parseArgs({
  args: process.argv.slice(1).filter((a) => a !== "--"), strict: false, allowPositionals: true,
  options: {
    home: { type: "string" }, "supervisor-home": { type: "string" }, files: { type: "string" }, port: { type: "string" }, "stand-in-store": { type: "string" },
    release: { type: "string" }, "runtime-home": { type: "string" }, from: { type: "string" },
    "release-key": { type: "string" },
  },
});
const text = (v: unknown) => (typeof v === "string" ? v : undefined);
const refused = checkoutRefusal(app.isPackaged, {
  home: text(values.home), supervisorHome: text(values["supervisor-home"]), runtimeHome: text(values["runtime-home"]),
});
if (refused) {
  console.error(refused);
  process.exit(1);
}
// The packed app opens no DevTools port or pipe, so no other program drives its approvals.
// Taken off before Chromium reads them, as it starts its DevTools server only once the app is ready.
if (app.isPackaged) for (const name of ["remote-debugging-port", "remote-debugging-pipe"]) app.commandLine.removeSwitch(name);
const home = path.resolve(text(values.home) ?? defaultHome());
const windows = process.platform === "win32";
// On Windows the home's folders are in its own Linux: Linux paths, never resolved against a Windows drive.
const supervisor = text(values["supervisor-home"]) ? path.resolve(text(values["supervisor-home"])!) : windows ? SUPERVISOR_HOME : supervisorHome();
const files = app.isPackaged ? path.join(app.getAppPath(), "dist") : path.resolve(text(values.files) ?? path.join(app.getAppPath(), "dist"));
const port = text(values.port) === undefined ? undefined : Number(values.port);
const standIn = app.isPackaged ? undefined : text(values["stand-in-store"]);
const releaseFolder = app.isPackaged ? path.join(process.resourcesPath, "release") : text(values.release) && path.resolve(text(values.release)!);
const releaseKey = app.isPackaged ? undefined : text(values["release-key"]);
const runtimeHome = text(values["runtime-home"]) ? path.resolve(text(values["runtime-home"])!) : windows ? PLACE
  : process.platform === "darwin" ? path.join(homedir(), "Library", "Application Support", "yourcanvas", "runtime")
  : path.join(homedir(), ".local", "share", "yourcanvas", "runtime");

async function systemStore(): Promise<SystemStore | undefined> {
  if (standIn !== undefined) return standIn === "basic_text" ? undefined : standInStore(standIn === "windows" || standIn === "keyring" ? standIn : "keychain");
  // A Mac always has its keychain. Elsewhere the store is ready once Electron chose it, so it is asked after.
  if (process.platform !== "darwin" && !(await safeStorage.isAsyncEncryptionAvailable())) return undefined;
  if (process.platform === "linux" && safeStorage.getSelectedStorageBackend() === "basic_text") return undefined;
  return {
    kind: process.platform === "darwin" ? "keychain" : process.platform === "win32" ? "windows" : "keyring",
    seal: (text) => safeStorage.encryptStringAsync(text),
    open: async (sealed) => (await safeStorage.decryptStringAsync(sealed)).result,
  };
}
// Each notice is held until it closes, or its click is lost.
function windowNotices(open: (address: string) => void): NoticeSender | undefined {
  if (!Notification.isSupported()) return undefined;
  const shown = new Map<string, Notification>();
  return {
    ask: async () => {},
    post: async (n, opening) => {
      shown.get(n.tag)?.close();
      const note = new Notification({ title: n.title, body: n.body });
      shown.set(n.tag, note);
      note.on("click", () => open(opening));
      note.on("close", () => void (shown.get(n.tag) === note && shown.delete(n.tag)));
      note.show();
    },
  };
}
const fromDeb = app.isPackaged && process.platform === "linux" && !process.env.APPIMAGE && process.execPath.startsWith("/opt/");
const linux = app.isPackaged && process.platform === "linux"
  ? linuxDesktop({ program: process.env.APPIMAGE || (fromDeb ? process.execPath : undefined), deb: fromDeb, icon: path.join(process.resourcesPath, "icon-full.png") })
  : undefined;
// Electron tells a start at login on macOS only (`wasOpenedAtLogin`), so on Windows the login item starts the app with
// an argument of its own that says so.
const login: LoginItem | undefined = !app.isPackaged ? undefined : process.platform === "linux" ? linux?.login : {
  on: () => app.getLoginItemSettings({ args: [AT_LOGIN] }).openAtLogin,
  set: (on) => app.setLoginItemSettings({ openAtLogin: on, args: [AT_LOGIN] }),
  openedAtLogin: () => app.getLoginItemSettings().wasOpenedAtLogin || process.argv.includes(AT_LOGIN),
};

prepareHome(home);
app.setPath("userData", path.join(home, "window"));
// Electron names the device key's entry in the keychain or keyring after the internal name, so a new name would leave
// every device unpaired.
app.setName("yourcanvas");
const NAME = "Your Canvas";

// macOS gives an app link in `open-url` (heard before the app is ready), Windows and Linux in the arguments of this
// start or of a second one.
const appLinks: string[] = process.argv.filter(isAppLink);
let giveLink = (link: string) => void appLinks.push(link);
app.on("open-url", (event, url) => {
  event.preventDefault();
  if (isAppLink(url)) giveLink(url);
});
let showWindow = () => {};
let openDiagnosis = () => {};
let checkForUpdates = () => {};
app.on("second-instance", (_event, argv) => {
  showWindow();
  argv.filter(isAppLink).forEach((link) => giveLink(link));
});

if (!app.requestSingleInstanceLock()) app.quit();
else void start().catch((error) => {
  dialog.showErrorBox(`${NAME} could not start`, error instanceof Error ? error.message : String(error));
  app.exit(1);
});

async function start(): Promise<void> {
  if (port !== undefined && (!Number.isInteger(port) || port < 0 || port > 65535)) throw new Error("The port is a whole number up to 65535.");
  await app.whenReady();
  // Windows shows a notice only for the name on the app's shortcut, which the installer gives the app's id.
  if (process.platform === "win32" && app.isPackaged) app.setAppUserModelId("ai.yourcanvas.client");
  if (process.platform === "darwin") {
    app.setAboutPanelOptions({ applicationName: NAME });
    Menu.setApplicationMenu(Menu.buildFromTemplate(macMenu(NAME, () => openDiagnosis(), () => checkForUpdates())));
  }
  const store = await systemStore();
  keepKeysFor({ store });
  const atLogin = login ? startAtLoginAtStart(home, login) : false;
  if (atLogin && !keepInDock(home)) app.dock?.hide();
  const log = appLog(home, { also: (line) => console.log(line) });
  log(`Your Canvas ${app.getVersion()} starts.`);
  lookHere(home, supervisor);
  const localSupervisor = await pairAtStart({ home, supervisorHome: supervisor, name: computerName(), log });
  const reporter = machineReporter((device) => sayThisMachine({ supervisorHome: supervisor, device, log }));
  const unavailable = () => log("The local supervisor did not answer.");
  const thisMachine = (device: string) => void reporter.paired(device).catch(unavailable);
  const refresh = () => void reporter.refresh().catch(unavailable);
  powerMonitor.on("resume", refresh);
  setInterval(refresh, 60_000).unref();
  const door = await paired(home).catch(unlessShut);
  if (door) thisMachine(door.device.id);
  let openAt = (_address: string) => {};
  const keys = releaseKey ? [releaseKey] : undefined;
  const releases = releaseFolder ? readRelease(releaseFolder, keys) : undefined;
  const windowsHome = windows ? windowsSteps() : undefined;
  const host = windowsHome ? { ...computerHost(), side: () => windowsSide(), windows: windowsHome } : undefined;
  const settingUp = thisComputer({ home, supervisorHome: supervisor, release: releases, place: runtimeHome, from: text(values.from), name: computerName(), log, onPaired: thisMachine, keys, host });
  if (windowsHome) void settingUp.aroundAgain();
  if (app.isPackaged) void (windowsHome?.imported() ?? Promise.resolve(false)).then((there) => putCommandOnPath({ place: runtimeHome, windowsHome: there }));
  const mac = process.platform === "darwin";
  const system: System = mac ? { kind: "mac", app: path.resolve(process.execPath, "..", "..", "..") }
    : process.platform === "win32" ? { kind: "windows", arch: process.arch, installer: path.join(process.env.LOCALAPPDATA ?? "", "yourcanvas-updater", "installer.exe") }
    : { kind: "linux", arch: process.arch, appImage: process.env.APPIMAGE || undefined, deb: fromDeb };
  const ownUpdate = app.isPackaged && releases
    ? appUpdate({ system, version: releases.version, addresses: releases.addresses, from: text(values.from), home, homeFirst: settingUp.homeFirst, quit: () => app.quit(), log })
    : undefined;
  if (ownUpdate) {
    void ownUpdate.look();
    setInterval(() => void ownUpdate.look(), LOOK_EVERY_MS).unref();
  }
  let homeHere: { version?: string; restoredFrom?: string; previous?: { version: string; madeAt: string }; locked?: boolean } | undefined;
  let lookedAtStart = false;
  const lookAtHome = async () => {
    const state = await supervisorState(supervisor, 5_000).catch(() => undefined);
    homeHere = state && { ...(state.supervisor as object), locked: state.lock === "locked" };
    if (homeHere && !lookedAtStart) {
      lookedAtStart = true;
      await takeOverAtStart(settingUp, homeHere);
    }
    if (ownUpdate) await updateByItself(ownUpdate, homeHere).catch((error: Error) => log(`The app could not update by itself: ${error.message}`));
  };
  void lookAtHome();
  setInterval(() => void lookAtHome(), 60_000).unref();
  const showLogs = async () => {
    if (windows) {
      const read = await inHome(wsl, ["cat", path.posix.join(supervisor, "supervisor.log")]);
      if (read.code === 0) {
        const copy = path.join(home, "home-log.txt");
        writeFileSync(copy, read.stdout);
        void shell.openPath(copy);
      }
    } else if (existsSync(supervisor)) void shell.openPath(supervisor);
    if (existsSync(homePaths(home).log)) void shell.openPath(homePaths(home).log);
  };
  const dock = app.dock && {
    on: () => keepInDock(home),
    set: (on: boolean) => {
      setKeepInDock(home, on);
      if (window.isVisible()) return;
      if (on) void app.dock?.show();
      else app.dock?.hide();
    },
  };
  const serving = { home, files, notices: windowNotices((address) => openAt(address)), localSupervisor, store, onPaired: thisMachine, thisMac: settingUp, appUpdate: ownUpdate, login, dock, supervisorHome: supervisor, showLogs, log };
  const served = await (port === undefined ? serveOnKeptPort(serving) : serveClient({ ...serving, port }));
  const own = new URL(served.opening);
  const isOwn = (address: string) => {
    try {
      const url = new URL(address);
      return (url.protocol === "http:" || url.protocol === "ws:") && url.host === own.host;
    } catch {
      return false;
    }
  };
  const outside = (address: string) => {
    if (/^https?:\/\//i.test(address)) void shell.openExternal(address);
  };

  const s = session.defaultSession;
  s.webRequest.onBeforeRequest((details, callback) => callback({ cancel: /^(https?|wss?):/i.test(details.url) && !isOwn(details.url) }));
  const allowed = new Set(["notifications", "clipboard-sanitized-write"]);
  s.setPermissionRequestHandler((contents, permission, callback) => callback(allowed.has(permission) && isOwn(contents.getURL())));
  s.setPermissionCheckHandler((_contents, permission, origin) => allowed.has(permission) && isOwn(origin));

  const window = new BrowserWindow({
    width: 1440, height: 900, minWidth: 960, minHeight: 640, show: false, title: NAME,
    ...titleBar(process.platform),
    backgroundColor: "#2b2631",
    // On Linux a window has no icon unless given; macOS and Windows show the app's own.
    icon: process.platform === "linux" ? path.join(app.isPackaged ? process.resourcesPath : path.join(app.getAppPath(), "src", "desktop"), "icon-full.png") : undefined,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, webviewTag: false, devTools: !app.isPackaged },
  });
  const contents = window.webContents;
  if (process.platform !== "darwin") contents.on("did-change-theme-color", (_event, colour) => window.setTitleBarOverlay(overlay(colour)));
  contents.setWindowOpenHandler(({ url }) => {
    if (!isOwn(url)) outside(url);
    return { action: "deny" };
  });
  contents.on("will-navigate", (event, url) => {
    if (isOwn(url)) return;
    event.preventDefault();
    outside(url);
  });
  contents.on("will-redirect", (event, url) => void (isOwn(url) || event.preventDefault()));
  contents.on("will-attach-webview", (event) => event.preventDefault());
  const show = async () => {
    // Only when it is gone: Electron shows it again a second later even when it is there, over a close meanwhile.
    if (app.dock && !app.dock.isVisible()) await app.dock.show();
    if (window.isMinimized()) window.restore();
    window.show();
    app.focus({ steal: true });
  };
  const hide = () => {
    window.hide();
    if (!keepInDock(home)) app.dock?.hide();
  };
  onFirst([[window, "ready-to-show"], ...(process.platform === "linux" ? [[contents, "did-finish-load"] as const] : [])], () => void (atLogin || show()));
  openAt = (address) => {
    if (!isOwn(address)) return;
    void show();
    void contents.loadURL(address);
  };
  let quitting = false;
  window.on("close", (event) => {
    if (quitting) return;
    event.preventDefault();
    // A full-screen window hidden as it is would leave its empty space behind.
    if (!window.isFullScreen()) return hide();
    window.once("leave-full-screen", hide);
    window.setFullScreen(false);
  });
  app.on("activate", () => void show());
  showWindow = () => void show();
  openDiagnosis = () => void show().then(() => contents.executeJavaScript(DIAGNOSIS_SCRIPT));
  checkForUpdates = () => void show().then(() => contents.executeJavaScript(UPDATE_CHECK_SCRIPT));
  const dispatch = (link: string) => void contents.executeJavaScript(`window.dispatchEvent(new CustomEvent("yourcanvas-app-link", { detail: ${JSON.stringify(link)} }))`);
  giveLink = (link) => {
    void show();
    if (contents.isLoading()) appLinks.push(link);
    else dispatch(link);
  };
  contents.on("did-finish-load", () => appLinks.splice(0).forEach(dispatch));
  // On Linux the default names the menu entry, so that is written first.
  try {
    linux?.place();
  } catch (error) {
    log(`The app could not add itself to the applications menu: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (app.isPackaged) app.setAsDefaultProtocolClient("yourcanvas");
  app.on("before-quit", (event) => {
    if (quitting) return;
    event.preventDefault();
    if (quitAfterSwitch(ownUpdate, () => app.quit())) return;
    quitting = true;
    void served.close().finally(() => app.quit());
  });

  // On macOS a template image, which the system colours to suit a light or a dark menu bar; Windows and Linux have
  // none, so there the mark in its colours.
  const template = process.platform === "darwin";
  const icon = nativeImage.createEmpty();
  for (const scaleFactor of [1, 2]) {
    const size = 16 * scaleFactor;
    icon.addRepresentation({ scaleFactor, width: size, height: size, buffer: markPixels(size, template ? "template" : "coloured") });
  }
  icon.setTemplateImage(template);
  const tray = new Tray(icon);
  tray.setToolTip(NAME);
  if (process.platform === "win32") tray.on("click", () => void show());
  const menu = Menu.buildFromTemplate([
    { label: `Open ${NAME}`, click: () => void show() },
    { type: "separator" },
    {
      id: "login", label: "Start at login", type: "checkbox", checked: login?.on() ?? false, enabled: login !== undefined,
      visible: login !== undefined || process.platform !== "linux", click: (item) => login?.set(item.checked),
    },
    { id: "dock", label: "Keep in Dock", type: "checkbox", checked: keepInDock(home), visible: dock !== undefined, click: (item) => dock?.set(item.checked) },
    { type: "separator" },
    { id: "restart", label: "Restart home", visible: settingUp.canRestart(), click: () => void settingUp.restart().catch(() => {}) },
    { id: "goBack", label: "Go back to the version before…", visible: false, click: () => void goBack() },
    { label: "Show logs", click: showLogs },
    { label: DIAGNOSIS_ITEM, visible: process.platform !== "darwin", click: () => openDiagnosis() },
    { label: UPDATE_CHECK_TRAY_ITEM, visible: process.platform !== "darwin", click: () => checkForUpdates() },
    { type: "separator" },
    { label: `Quit ${NAME}`, click: () => app.quit() },
  ]);
  // System Settings can switch starting at login too, and Settings both: the menu says how they stand each time it opens.
  menu.on("menu-will-show", () => {
    if (login) menu.getMenuItemById("login")!.checked = login.on();
    menu.getMenuItemById("dock")!.checked = keepInDock(home);
    menu.getMenuItemById("restart")!.visible = settingUp.canRestart();
    menu.getMenuItemById("goBack")!.visible = homeHere?.previous !== undefined;
  });
  async function goBack(): Promise<void> {
    const previous = homeHere?.previous;
    if (!previous) return;
    const since = new Intl.DateTimeFormat("en", { day: "numeric", month: "long" }).format(new Date(previous.madeAt));
    const { response } = await dialog.showMessageBox({
      type: "warning", buttons: ["Go back", "Cancel"], defaultId: 1, cancelId: 1,
      message: `Go back to ${previous.version}?`, detail: `Your home goes back to ${previous.version}. Changes since ${since} are undone.`,
    });
    if (response !== 0) return;
    const said = await askRestore(supervisor);
    if (said && "error" in said) void dialog.showMessageBox({ type: "error", message: "Your home couldn't go back.", detail: said.error });
    else log(`Your home goes back to release ${previous.version}, as the person asked in the menu bar.`);
  }
  tray.setContextMenu(menu);
  (globalThis as { yourcanvasMenuBar?: unknown }).yourcanvasMenuBar = { tray, menu, icon };
  await window.loadURL(served.opening);
}
