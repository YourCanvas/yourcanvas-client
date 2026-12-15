import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "vite";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
let built: Promise<string> | undefined;

export async function buildClient(): Promise<string> {
  const outDir = mkdtempSync(path.join(tmpdir(), "yct-dist-"));
  await build({ root: ROOT, configFile: path.join(ROOT, "vite.config.ts"), mode: "demo", logLevel: "silent", build: { outDir, emptyOutDir: true } });
  return outDir;
}

export function builtClient(): Promise<string> {
  const shared = process.env.YC_BUILT_CLIENT;
  return (built ??= shared ? Promise.resolve(shared) : buildClient().then((outDir) => {
    process.once("exit", () => rmSync(outDir, { recursive: true, force: true }));
    return outDir;
  }));
}
