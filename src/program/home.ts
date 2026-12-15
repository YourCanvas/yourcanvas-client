import { chmodSync, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

interface HomePaths {
  device: string;
  frontDoor: string;
  session: string;
  notices: string;
  menuBar: string;
  port: string;
  remembered: string;
  log: string;
}

export const homePaths = (home: string): HomePaths => ({
  device: path.join(home, "device-key.json"),
  frontDoor: path.join(home, "front-door.json"),
  session: path.join(home, "session"),
  notices: path.join(home, "notices.json"),
  menuBar: path.join(home, "menu-bar.json"),
  port: path.join(home, "port.json"),
  remembered: path.join(home, "remembered"),
  log: path.join(home, "app.log"),
});

/** On Windows the person's local application data, which stays on this computer (a device key is this computer's). */
export function defaultHome(platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): string {
  if (platform === "darwin") return path.join(homedir(), "Library", "Application Support", "yourcanvas-client");
  if (platform === "win32") return path.join(env.LOCALAPPDATA!, "yourcanvas-client");
  return path.join(env.XDG_DATA_HOME || path.join(homedir(), ".local", "share"), "yourcanvas-client");
}

/** On Windows a mode closes nothing: the home is closed by where it is (`defaultHome`). */
export function prepareHome(home: string, platform: NodeJS.Platform = process.platform): void {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  if (platform !== "win32") chmodSync(home, 0o700);
}
