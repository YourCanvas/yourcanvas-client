import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import type { LoginItem } from "./menu-bar.ts";

/** Electron's own name for the app (electron-builder's `desktopName`), which `setAsDefaultProtocolClient` names. */
export const DESKTOP_FILE = "yourcanvas.desktop";
export const AT_LOGIN = "--at-login";
export const SCHEME = "x-scheme-handler/yourcanvas";

// The Desktop Entry spec: an argument with a reserved character goes in double quotes with " ` $ \ escaped, then the
// value's own backslashes are escaped again and a % doubled.
export function execArgument(arg: string): string {
  const quoted = /[\s"'`$\\<>~|&;*?#()]/.test(arg) ? `"${arg.replace(/["`$\\]/g, "\\$&")}"` : arg;
  return quoted.replace(/\\/g, "\\\\").replace(/%/g, "%%");
}
const value = (text: string) => text.replace(/\\/g, "\\\\");

export function desktopEntry(program: string, icon: string, kind: "menu" | "login"): string {
  return [
    "[Desktop Entry]",
    "Type=Application",
    "Name=Your Canvas",
    "Comment=Your own interface to the internet",
    `Exec=${execArgument(program)} ${kind === "menu" ? "%U" : AT_LOGIN}`,
    `TryExec=${value(program)}`,
    `Icon=${value(icon)}`,
    "Terminal=false",
    "StartupWMClass=yourcanvas",
    ...(kind === "menu" ? ["Categories=Utility;", `MimeType=${SCHEME};`] : ["NoDisplay=true", "X-GNOME-Autostart-enabled=true"]),
    "",
  ].join("\n");
}

const write = (file: string, text: string) => {
  mkdirSync(path.dirname(file), { recursive: true });
  if (existsSync(file) && readFileSync(file, "utf8") === text) return false;
  writeFileSync(file, text, { mode: 0o644 });
  return true;
};

export interface LinuxDesktop {
  place(): void;
  login: LoginItem;
}

export function linuxDesktop({ program, deb = false, icon, env = process.env, argv = process.argv, run = runQuietly }: {
  program: string | undefined; deb?: boolean; icon: string; env?: NodeJS.ProcessEnv; argv?: string[]; run?: (command: string, args: string[]) => void;
}): LinuxDesktop | undefined {
  if (!program || !path.isAbsolute(program) || /[\n\r]/.test(program)) return undefined;
  const data = env.XDG_DATA_HOME || path.join(homedir(), ".local", "share");
  const applications = path.join(data, "applications");
  const autostart = path.join(env.XDG_CONFIG_HOME || path.join(homedir(), ".config"), "autostart", DESKTOP_FILE);
  // A copy outside the AppImage, whose own folder is gone once it quits; the .deb's stays where it is.
  const kept = deb ? icon : path.join(data, "icons", "yourcanvas.png");
  const on = () => existsSync(autostart) && !/^(Hidden=true|X-GNOME-Autostart-enabled=false)\s*$/m.test(readFileSync(autostart, "utf8"));
  const set = (to: boolean) => void (to ? write(autostart, desktopEntry(program, kept, "login")) : rmSync(autostart, { force: true }));
  if (on()) set(true);
  return {
    place() {
      if (deb) {
        // An AppImage's entry under the person's own folders would hide the package's own.
        const own = path.join(applications, DESKTOP_FILE);
        if (existsSync(own)) {
          rmSync(own);
          run("update-desktop-database", [applications]);
        }
        return;
      }
      mkdirSync(path.dirname(kept), { recursive: true });
      copyFileSync(icon, kept);
      // The menu's cache of which entry takes which link; the default itself is set by `setAsDefaultProtocolClient`.
      if (write(path.join(applications, DESKTOP_FILE), desktopEntry(program, kept, "menu"))) run("update-desktop-database", [applications]);
    },
    login: { on, set, openedAtLogin: () => argv.includes(AT_LOGIN) },
  };
}

function runQuietly(command: string, args: string[]): void {
  const child = spawn(command, args, { stdio: "ignore", detached: true });
  child.on("error", () => {});
  child.unref();
}
