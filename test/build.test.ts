import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build, type Rolldown } from "vite";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

async function built(mode: string) {
  const out = (await build({ root: ROOT, configFile: `${ROOT}vite.config.ts`, mode, logLevel: "silent", build: { write: false } })) as Rolldown.RolldownOutput;
  return {
    files: out.output.map((o) => o.fileName), modules: out.output.flatMap((o) => (o.type === "chunk" ? o.moduleIds : [])),
    sizes: new Map(out.output.map((o) => [o.fileName, o.type === "asset" ? (typeof o.source === "string" ? o.source.length : o.source.byteLength) : o.code.length])),
  };
}

test("pnpm build holds only the page: no demo.html, no module of the sample data; its wall photos are WebP, each at most 150 KB, for a slow line", { timeout: 60_000 }, async () => {
  const { files, modules, sizes } = await built("production");
  const walls = files.filter((f) => /\/(lake-mcdonald|sea-of-cloud|city-blue-hour|misty-forest|valley-cloud|denali)-[^/]*$/.test(f));
  assert.equal(walls.length, 6, walls.join(" "));
  for (const f of walls) assert.ok(f.endsWith(".webp") && sizes.get(f)! <= 150_000, `${f}: ${sizes.get(f)} bytes`);
  assert.ok(files.includes("index.html"));
  assert.ok(!files.includes("demo.html"));
  assert.ok(modules.some((m) => m.includes("/src/page/App.tsx")));
  assert.deepEqual(modules.filter((m) => m.includes("/src/page/demo/") || m.includes("/test/")), []);
});

test("the demo build adds demo.html and the sample data beside the page", { timeout: 60_000 }, async () => {
  const { files, modules } = await built("demo");
  assert.ok(files.includes("index.html") && files.includes("demo.html"));
  assert.ok(modules.some((m) => m.includes("/src/page/demo/sample.ts")));
});

test("the desktop bundle gives the protocol's sync module Electron's original-fs, which reads app.asar as a plain file, and the rest the fs that reads the app's own files", { timeout: 60_000 }, async () => {
  const out = (await build({ root: ROOT, configFile: `${ROOT}src/desktop/vite.config.ts`, logLevel: "silent", build: { write: false } })) as Rolldown.RolldownOutput;
  const chunks = out.output.flatMap((o) => (o.type === "chunk" ? [o] : []));
  const modules = chunks.flatMap((c) => c.moduleIds);
  assert.ok(modules.some((m) => /@yourcanvas\/protocol\/dist\/sync\.js$/.test(m)));
  assert.ok(modules.includes("\0plain-fs:node:fs") && modules.includes("\0plain-fs:node:fs/promises"));
  const code = chunks.map((c) => c.code).join("\n");
  assert.match(code, /^import \w+ from "original-fs";$/m);
  assert.match(code, /^import \{[^}]*\breadFileSync\b[^}]*\} from "node:fs";$/m);
});
