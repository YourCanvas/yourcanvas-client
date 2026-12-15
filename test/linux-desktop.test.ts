import assert from "node:assert/strict";
import { existsSync, readFileSync, statSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { desktopEntry, execArgument, linuxDesktop } from "../src/desktop/linux-desktop.ts";
import { testDir } from "./support/dir.ts";

function place(t: Parameters<typeof testDir>[0], appImage = "/home/ana/Apps/yourcanvas-0.0.39-linux-x64.AppImage", argv: string[] = []) {
  const dir = testDir(t);
  const env = { XDG_DATA_HOME: path.join(dir, "data"), XDG_CONFIG_HOME: path.join(dir, "config") };
  const icon = path.join(dir, "icon-full.png");
  writeFileSync(icon, "png");
  const ran: string[][] = [];
  const linux = linuxDesktop({ program: appImage, icon, env, argv, run: (command, args) => void ran.push([command, ...args]) })!;
  return {
    linux, ran, appImage,
    menu: path.join(env.XDG_DATA_HOME, "applications", "yourcanvas.desktop"),
    autostart: path.join(env.XDG_CONFIG_HOME, "autostart", "yourcanvas.desktop"),
    icon: path.join(env.XDG_DATA_HOME, "icons", "yourcanvas.png"),
  };
}

test("a path with a space or a reserved character is quoted and escaped as the Desktop Entry spec says; a plain one stays bare", () => {
  assert.equal(execArgument("/opt/yc.AppImage"), "/opt/yc.AppImage");
  assert.equal(execArgument("/home/ana/My Apps/yc.AppImage"), '"/home/ana/My Apps/yc.AppImage"');
  // In the file: \\" for a quote, \\$ for a dollar, \\\\ for one backslash, %% for a percent.
  assert.equal(execArgument('/a "b"/$x\\y%'), '"/a \\\\"b\\\\"/\\\\$x\\\\\\\\y%%"');
});

test("the menu entry starts the AppImage with the link and takes yourcanvas:// links; the icon is a copy outside the AppImage", (t) => {
  const p = place(t);
  p.linux.place();
  const entry = readFileSync(p.menu, "utf8");
  assert.equal(entry, desktopEntry(p.appImage, p.icon, "menu"));
  assert.match(entry, /^Exec=\/home\/ana\/Apps\/yourcanvas-0\.0\.39-linux-x64\.AppImage %U$/m);
  assert.match(entry, /^TryExec=\/home\/ana\/Apps\/yourcanvas-0\.0\.39-linux-x64\.AppImage$/m, "gone from the menu once the AppImage is");
  assert.match(entry, /^MimeType=x-scheme-handler\/yourcanvas;$/m);
  assert.match(entry, /^Name=Your Canvas$/m);
  assert.equal(statSync(p.menu).mode & 0o777, 0o644);
  assert.equal(readFileSync(p.icon, "utf8"), "png");
  assert.deepEqual(p.ran, [["update-desktop-database", path.dirname(p.menu)]]);

  p.linux.place();
  assert.equal(p.ran.length, 1, "unchanged, so the menu's cache is left alone");
  assert.equal(existsSync(p.autostart), false, "placing the menu entry starts nothing at login");
});

test("a moved AppImage gets its entries rewritten at its next start", (t) => {
  const p = place(t);
  p.linux.place();
  p.linux.login.set(true);
  const dir = path.dirname(path.dirname(path.dirname(p.menu)));
  const moved = linuxDesktop({
    program: "/home/ana/yc.AppImage", icon: path.join(dir, "icon-full.png"), argv: [],
    env: { XDG_DATA_HOME: path.join(dir, "data"), XDG_CONFIG_HOME: path.join(dir, "config") }, run: () => {},
  })!;
  assert.match(readFileSync(p.autostart, "utf8"), /^Exec=\/home\/ana\/yc\.AppImage --at-login$/m, "autostart, at once");
  moved.place();
  assert.match(readFileSync(p.menu, "utf8"), /^Exec=\/home\/ana\/yc\.AppImage %U$/m);
});

test("start at login is an XDG autostart entry with the app's own argument; off removes it; a desktop's own switch-off counts", (t) => {
  const p = place(t);
  assert.equal(p.linux.login.on(), false);
  p.linux.login.set(true);
  assert.equal(p.linux.login.on(), true);
  assert.match(readFileSync(p.autostart, "utf8"), /^Exec=\/home\/ana\/Apps\/yourcanvas-0\.0\.39-linux-x64\.AppImage --at-login$/m);
  p.linux.login.set(false);
  assert.equal(existsSync(p.autostart), false);
  mkdirSync(path.dirname(p.autostart), { recursive: true });
  writeFileSync(p.autostart, `${desktopEntry(p.appImage, p.icon, "login").replace("X-GNOME-Autostart-enabled=true", "X-GNOME-Autostart-enabled=false")}`);
  assert.equal(p.linux.login.on(), false, "switched off in the desktop's own settings");
  assert.equal(p.linux.login.openedAtLogin(), false);
  assert.equal(place(t, undefined, ["/x.AppImage", "--at-login"]).linux.login.openedAtLogin(), true);
});

test("without an AppImage (extracted, or from the checkout), or with a path a desktop entry cannot hold, nothing is written", () => {
  for (const program of [undefined, "", "relative.AppImage", "/a\nb.AppImage"]) {
    assert.equal(linuxDesktop({ program, icon: "/nowhere.png", env: {}, run: () => assert.fail("ran") }), undefined);
  }
});

test("installed from the .deb: autostart starts the program under /opt with its own icon; the package's menu entry stays the one, so an AppImage's own entry goes", (t) => {
  const p = place(t);
  p.linux.place();
  const dir = path.dirname(path.dirname(path.dirname(p.menu)));
  const ran: string[][] = [];
  const deb = linuxDesktop({
    program: "/opt/Your Canvas/yourcanvas", deb: true, icon: "/opt/Your Canvas/resources/icon-full.png", argv: [],
    env: { XDG_DATA_HOME: path.join(dir, "data"), XDG_CONFIG_HOME: path.join(dir, "config") }, run: (command, args) => void ran.push([command, ...args]),
  })!;
  deb.login.set(true);
  const login = readFileSync(p.autostart, "utf8");
  assert.match(login, /^Exec="\/opt\/Your Canvas\/yourcanvas" --at-login$/m);
  assert.match(login, /^TryExec=\/opt\/Your Canvas\/yourcanvas$/m);
  assert.match(login, /^Icon=\/opt\/Your Canvas\/resources\/icon-full\.png$/m);
  deb.place();
  assert.equal(existsSync(p.menu), false, "the AppImage's entry would hide the package's");
  assert.deepEqual(ran, [["update-desktop-database", path.dirname(p.menu)]]);
  deb.place();
  assert.equal(ran.length, 1, "nothing to remove the next time");
});
