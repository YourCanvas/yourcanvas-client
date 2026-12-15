import { readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { run } from "node:test";
import { spec } from "node:test/reporters";
import { fileURLToPath } from "node:url";
import { buildClient } from "../support/build.ts";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const LONGEST = [
  "visual/look.browser.ts",
  "visual/intro.browser.ts",
  "canvas.browser.ts",
  "visual/chat.browser.ts",
  "visual/shell.browser.ts",
  "intro.browser.ts",
  "chat.browser.ts",
  "shell.browser.ts",
];

const TIERS = { dev: ["."], visual: ["visual"], full: [".", "visual"] } as const;
const [tier = "dev", ...named] = process.argv.slice(2);
if (!(tier in TIERS)) throw new Error(`Usage: node test/browser/run.ts [${Object.keys(TIERS).join("|")}] [file…]`);
const files = named.length ? named.map((f) => path.resolve(f)) : TIERS[tier as keyof typeof TIERS]
  .flatMap((dir) => readdirSync(path.join(HERE, dir)).filter((f) => f.endsWith(".browser.ts")).map((f) => path.join(dir, f)))
  .sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  .map((f) => path.join(HERE, f));

function rank(file: string): number {
  const i = LONGEST.indexOf(file);
  return i === -1 ? LONGEST.length : i;
}

const built = (process.env.YC_BUILT_CLIENT = await buildClient());
process.once("exit", () => rmSync(built, { recursive: true, force: true }));
run({ files, concurrency: 4 })
  .on("test:fail", () => void (process.exitCode = 1))
  .compose(spec)
  .pipe(process.stdout);
