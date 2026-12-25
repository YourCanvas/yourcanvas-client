import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import { networkInterfaces, tmpdir } from "node:os";
import path from "node:path";

const own = (ip: string) => Object.values(networkInterfaces()).flat().some((i) => i?.address === ip);
const local = (address: string) => {
  const ip = address.replace(/^::ffff:/i, "");
  return /^127\./.test(ip) || ip === "::1" || ip === "0.0.0.0" || ip === "::" || own(ip);
};
const refuse = (to: string) => new Error(`A test reaches only this computer, and ${to} is another one. Use a stand-in.`);
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (this: net.Socket, ...args: unknown[]) {
  const first = Array.isArray(args[0]) ? args[0][0] : args[0];
  const to = typeof first === "number" ? { host: typeof args[1] === "string" ? args[1] : undefined } : first;
  if (to && typeof to === "object" && !("path" in to && to.path)) {
    const host = "host" in to && typeof to.host === "string" && to.host ? to.host : "localhost";
    if (net.isIP(host)) {
      if (!local(host)) throw refuse(host);
    } else if (host !== "localhost") {
      this.on("lookup", (error: Error | null, address: string) => void (!error && !local(address) && this.destroy(refuse(`${host} (${address})`))));
    }
  }
  return connect.apply(this, args as never);
} as typeof net.Socket.prototype.connect;

if (!process.env.YC_TEST_SANDBOX) {
  const root = mkdtempSync(path.join(tmpdir(), "yct-sandbox-"));
  const home = path.join(root, "home");
  const bin = path.join(root, "bin");
  mkdirSync(home);
  mkdirSync(bin);
  for (const tool of process.platform === "win32" ? [] : ["security", "docker", "launchctl", "systemctl"]) {
    writeFileSync(path.join(bin, tool), `#!/bin/sh\necho "${tool} is not for tests (test/support/sandbox.ts)" >&2\nexit 1\n`);
    chmodSync(path.join(bin, tool), 0o755);
  }
  Object.assign(process.env, {
    YC_TEST_SANDBOX: root,
    HOME: home,
    USERPROFILE: home,
    XDG_DATA_HOME: path.join(home, ".local", "share"),
    XDG_CONFIG_HOME: path.join(home, ".config"),
    XDG_CACHE_HOME: path.join(home, ".cache"),
    XDG_STATE_HOME: path.join(home, ".local", "state"),
    APPDATA: path.join(home, "AppData", "Roaming"),
    LOCALAPPDATA: path.join(home, "AppData", "Local"),
    PATH: `${bin}${path.delimiter}${process.env.PATH ?? ""}`,
    NODE_COMPILE_CACHE: path.join(root, "compile-cache"),
  });
  process.on("exit", () => rmSync(root, { recursive: true, force: true }));
}
