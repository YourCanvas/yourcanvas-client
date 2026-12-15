import type { MenuItemConstructorOptions } from "electron";
import { DIAGNOSIS_EVENT } from "../lib/diagnosis-event.ts";
import { UPDATE_CHECK_EVENT } from "../lib/update-check-event.ts";

export const DIAGNOSIS_ITEM = "Export diagnosis…";

export const DIAGNOSIS_SCRIPT = `window.dispatchEvent(new CustomEvent(${JSON.stringify(DIAGNOSIS_EVENT)}))`;

export const UPDATE_CHECK_ITEM = "Check for Updates…";
export const UPDATE_CHECK_TRAY_ITEM = "Check for updates…";

export const UPDATE_CHECK_SCRIPT = `window.dispatchEvent(new CustomEvent(${JSON.stringify(UPDATE_CHECK_EVENT)}))`;

export function macMenu(name: string, diagnosis: () => void, check: () => void): MenuItemConstructorOptions[] {
  return [
    { label: name, submenu: [
      { role: "about", label: `About ${name}` }, { label: UPDATE_CHECK_ITEM, click: check }, { type: "separator" }, { role: "services" }, { type: "separator" },
      { role: "hide", label: `Hide ${name}` }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" },
      { role: "quit", label: `Quit ${name}` },
    ] },
    { role: "fileMenu" }, { role: "editMenu" }, { role: "viewMenu" }, { role: "windowMenu" },
    { role: "help", submenu: [{ label: DIAGNOSIS_ITEM, click: diagnosis }] },
  ];
}
