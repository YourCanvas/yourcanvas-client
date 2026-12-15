import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DOCS = ["AGENTS.md", "GLOSSARY.md", ...readdirSync(`${ROOT}docs`).filter((f) => f.endsWith(".md")).map((f) => `docs/${f}`)]
  .filter((doc) => existsSync(`${ROOT}${doc}`));

const MADE = /^(dist|dist-demo|build|node_modules)\//;

const FILE = /^[\w.-]+\.(md|ts|tsx|js|json|ya?ml|html|css|sh|txt|svg|png|plist)$/;

function pathsIn(text: string): string[] {
  return [...text.matchAll(/`([^`\s]+)`/g)]
    .map((m) => m[1]!.replace(/:\d+(-\d+)?$/, ""))
    .filter((p) => (p.includes("/") || FILE.test(p)) && !/^(\.\.\/|\/|~|@|#)/.test(p) && !/[:<>*…|]/.test(p) && !MADE.test(p));
}

test("every backticked repo path in the agent docs exists", () => {
  const missing = DOCS.flatMap((doc) => pathsIn(readFileSync(`${ROOT}${doc}`, "utf8")).filter((p) => !existsSync(`${ROOT}${p}`)).map((p) => `${doc}: ${p}`));
  assert.deepEqual(missing, []);
});
