import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { DIAGNOSIS_ITEM, DIAGNOSIS_SCRIPT, macMenu, UPDATE_CHECK_ITEM, UPDATE_CHECK_SCRIPT } from "../src/desktop/app-menu.ts";
import { DIAGNOSIS_EVENT } from "../src/lib/diagnosis-event.ts";
import { UPDATE_CHECK_EVENT } from "../src/lib/update-check-event.ts";

test("on macOS the menu bar's Help holds Export diagnosis, which asks the page for it", () => {
  let asked = 0;
  const menu = macMenu("Your Canvas", () => void asked++, () => {});
  const help = menu.find((m) => m.role === "help")!;
  assert.equal(menu.at(-1), help, "Help comes last, as on every Mac");
  const [item] = help.submenu as { label: string; click: () => void }[];
  assert.equal(item!.label, DIAGNOSIS_ITEM);
  item!.click();
  assert.equal(asked, 1);
  assert.deepEqual(menu.slice(0, -1).map((m) => m.role ?? m.label), ["Your Canvas", "fileMenu", "editMenu", "viewMenu", "windowMenu"], "the rest as it was");
});

test("on macOS the app's own menu holds Check for Updates under About, as on every Mac", () => {
  let checked = 0;
  const [own] = macMenu("Your Canvas", () => {}, () => void checked++);
  const items = own!.submenu as { role?: string; label?: string; click?: () => void }[];
  assert.deepEqual(items.slice(0, 2).map((i) => i.role ?? i.label), ["about", UPDATE_CHECK_ITEM]);
  items[1]!.click!();
  assert.equal(checked, 1);
});

test("the page hears the events the native menu sends", () => {
  for (const [event, script] of [[DIAGNOSIS_EVENT, DIAGNOSIS_SCRIPT], [UPDATE_CHECK_EVENT, UPDATE_CHECK_SCRIPT]]) {
    let heard = 0;
    const target = new EventTarget();
    target.addEventListener(event!, () => void heard++);
    new Function("window", "CustomEvent", script!)(target, Event);
    assert.equal(heard, 1, event);
  }
});

test("on Windows and Linux the app's menu holds Export diagnosis and Check for updates after Show logs; on macOS they are in the menu bar instead", () => {
  const main = readFileSync(new URL("../src/desktop/main.ts", import.meta.url), "utf8");
  assert.match(main, /\{ label: "Show logs", click: showLogs \},\n\s*\{ label: DIAGNOSIS_ITEM, visible: process\.platform !== "darwin", click: \(\) => openDiagnosis\(\) \},\n\s*\{ label: UPDATE_CHECK_TRAY_ITEM, visible: process\.platform !== "darwin", click: \(\) => checkForUpdates\(\) \},/);
  assert.match(main, /Menu\.setApplicationMenu\(Menu\.buildFromTemplate\(macMenu\(NAME, \(\) => openDiagnosis\(\), \(\) => checkForUpdates\(\)\)\)\)/);
});
