import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const DESKTOP = new URL("../src/desktop/", import.meta.url);
const read = (file: string) => readFileSync(new URL(file, DESKTOP), "utf8");
const main = read("main.ts");
const sources = readdirSync(DESKTOP).filter((f) => f.endsWith(".ts")).map(read).join("\n");

test("one window, with Node off, isolated, sandboxed, without a webview, and DevTools only from the checkout", () => {
  assert.equal(sources.match(/new BrowserWindow\(/g)?.length, 1, "one BrowserWindow in src/desktop");
  const prefs = [...main.matchAll(/webPreferences:\s*(\{[^}]*\})/g)].map((m) => m[1]!.replace(/\s+/g, " "));
  assert.deepEqual(prefs, ["{ nodeIntegration: false, contextIsolation: true, sandbox: true, webviewTag: false, devTools: !app.isPackaged }"]);
  assert.doesNotMatch(sources, /\bpreload\b|webSecurity|allowRunningInsecureContent|nodeIntegrationIn|experimentalFeatures/);
});

test("only the program's own address: other requests cancelled, other addresses and new windows refused, no webview", () => {
  assert.match(main, /onBeforeRequest\(\(details, callback\) => callback\(\{ cancel: \/\^\(https\?\|wss\?\):\/i\.test\(details\.url\) && !isOwn\(details\.url\) \}\)\)/);
  assert.match(main, /setWindowOpenHandler\([\s\S]*?return \{ action: "deny" \};/);
  assert.match(main, /on\("will-navigate", \(event, url\) => \{\s*if \(isOwn\(url\)\) return;\s*event\.preventDefault\(\);/);
  assert.match(main, /on\("will-redirect", \(event, url\) => void \(isOwn\(url\) \|\| event\.preventDefault\(\)\)\)/);
  assert.match(main, /on\("will-attach-webview", \(event\) => event\.preventDefault\(\)\)/);
});

test("permissions: notifications and copying, for the program's own page only", () => {
  assert.deepEqual([...main.matchAll(/const allowed = new Set\((\[[^\]]*\])\)/g)].map((m) => JSON.parse(m[1]!)), [["notifications", "clipboard-sanitized-write"]]);
  assert.match(main, /setPermissionRequestHandler\(\(contents, permission, callback\) => callback\(allowed\.has\(permission\) && isOwn\(contents\.getURL\(\)\)\)\)/);
  assert.match(main, /setPermissionCheckHandler\(\(_contents, permission, origin\) => allowed\.has\(permission\) && isOwn\(origin\)\)/);
});

test("the packed app's fuses: no run as Node, no NODE_OPTIONS, no inspector, app.asar only and checked", () => {
  const block = /^electronFuses:\n((?: {2}.*\n)+)/m.exec(read("builder.yml"));
  assert.ok(block, "builder.yml has electronFuses");
  const fuses = Object.fromEntries(block[1]!.trim().split("\n").map((l) => l.trim().split(/:\s*/)).map(([k, v]) => [k, v]));
  assert.deepEqual(fuses, {
    runAsNode: "false",
    enableNodeOptionsEnvironmentVariable: "false",
    enableNodeCliInspectArguments: "false",
    enableEmbeddedAsarIntegrityValidation: "true",
    onlyLoadAppFromAsar: "true",
    grantFileProtocolExtraPrivileges: "false",
    enableCookieEncryption: "false",
  });
});

test("on Windows the uninstaller takes away the start at login under the name Electron gives it: the app id", () => {
  const appId = /^appId: (\S+)$/m.exec(read("builder.yml"))?.[1];
  assert.equal(/app\.setAppUserModelId\("([^"]+)"\)/.exec(main)?.[1], appId, "main.ts sets builder.yml's appId as the AppUserModelId");
  const deleted = [...read("installer.nsh").matchAll(/DeleteRegValue HKCU "([^"]+)" "([^"]+)"/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(deleted, [
    ["Software\\Microsoft\\Windows\\CurrentVersion\\Run", "${APP_ID}"],
    ["Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run", "${APP_ID}"],
  ]);
});
