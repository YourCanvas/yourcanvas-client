import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../src/", import.meta.url));

type Import = { file: string; spec: string; typeOnly: boolean; part?: string };

function importsOf(part: string): Import[] {
  const files = readdirSync(path.join(SRC, part), { recursive: true, encoding: "utf8" }).filter((f) => /\.(ts|tsx|js)$/.test(f));
  return files.flatMap((f) => {
    const file = path.join(SRC, part, f);
    const text = readFileSync(file, "utf8");
    const found: Import[] = [];
    for (const m of text.matchAll(/^\s*(?:import|export)\s+(type\s+)?(?:[^;=()"']*?\bfrom\s*)?["']([^"']+)["']/gm)) {
      found.push({ file, spec: m[2]!, typeOnly: !!m[1] });
    }
    for (const m of text.matchAll(/\bimport\(\s*["']([^"']+)["']/g)) found.push({ file, spec: m[1]!, typeOnly: false });
    return found.map((i) => {
      if (!i.spec.startsWith(".")) return i;
      const to = path.relative(SRC, path.resolve(path.dirname(file), i.spec));
      return { ...i, part: to.startsWith("..") ? undefined : to.split(path.sep)[0] };
    });
  });
}

const said = (i: Import) => `${path.relative(SRC, i.file)}: ${i.spec}`;
const bare = (spec: string, names: string[]) => names.some((n) => spec === n || spec.startsWith(`${n}/`));

test("src/lib: no node:, no React, no screens or desktop app, and only types from the client program", () => {
  const wrong = importsOf("lib").filter((i) =>
    i.spec.startsWith("node:") || bare(i.spec, ["react", "react-dom", "electron"]) ||
    i.part === "page" || i.part === "desktop" || (i.part === "program" && !i.typeOnly));
  assert.deepEqual(wrong.map(said), []);
});

test("src/page: nothing from the client program, the desktop app or node:", () => {
  const wrong = importsOf("page").filter((i) => i.spec.startsWith("node:") || bare(i.spec, ["electron"]) || i.part === "program" || i.part === "desktop");
  assert.deepEqual(wrong.map(said), []);
});

test("src/program: no React and no Electron, no screens", () => {
  const wrong = importsOf("program").filter((i) => bare(i.spec, ["react", "react-dom", "electron"]) || i.part === "page" || i.part === "desktop");
  assert.deepEqual(wrong.map(said), []);
});

test("the import reader sees imports, re-exports and type-only ones", () => {
  const lib = importsOf("lib");
  assert.ok(lib.some((i) => i.spec === "../program/this-computer.ts" && i.typeOnly && i.part === "program"));
  assert.ok(lib.some((i) => i.spec === "@yourcanvas/protocol/signing"));
  assert.ok(importsOf("page").some((i) => i.spec === "react"));
});
