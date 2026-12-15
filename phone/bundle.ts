import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

/** `.invalid` never resolves, so no site can be on it. Capacitor's one `server.hostname` would move iOS too, whose
 * `capacitor://localhost` stays, as Capacitor advises for the web APIs that need a secure context. */
export const ANDROID_HOSTNAME = "app.yourcanvas.invalid";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const ROOT = path.join(HERE, "..");
const WWW = path.join(HERE, "www");

rmSync(WWW, { recursive: true, force: true });
mkdirSync(WWW);
await build({ root: ROOT, configFile: path.join(ROOT, "vite.config.ts"), logLevel: "warn", build: { outDir: path.join(WWW, "client"), emptyOutDir: true } });
const index = readFileSync(path.join(WWW, "client/index.html"), "utf8")
  .replace('<meta name="yourcanvas-client" content="browser">', '<meta name="yourcanvas-client" content="phone">')
  .replace("connect-src 'self'", "connect-src 'self' https: wss:");
if (!index.includes('content="phone"') || !index.includes("wss:")) throw new Error("The built index.html changed: its mark or its policy was not found.");
writeFileSync(path.join(WWW, "index.html"), index);
rmSync(path.join(WWW, "client/index.html"));

execFileSync("npx", ["cap", "sync"], { cwd: HERE, stdio: ["ignore", "ignore", "inherit"] });
const android = path.join(HERE, "android/app/src/main/assets/capacitor.config.json");
const config = JSON.parse(readFileSync(android, "utf8"));
writeFileSync(android, `${JSON.stringify({ ...config, server: { ...config.server, hostname: ANDROID_HOSTNAME } }, null, "\t")}\n`);
console.log("www/ is ready, and synced to both apps.");
