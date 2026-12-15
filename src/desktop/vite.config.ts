import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import { plainFs } from "./plain-fs.ts";

export default defineConfig({
  root: fileURLToPath(new URL("../..", import.meta.url)),
  logLevel: "warn",
  plugins: [plainFs()],
  ssr: { noExternal: ["@yourcanvas/protocol"] },
  build: {
    ssr: "src/desktop/main.ts",
    outDir: "build/desktop",
    emptyOutDir: true,
    target: "node24",
    minify: false,
    rollupOptions: { external: ["electron", "original-fs"], output: { format: "es", entryFileNames: "main.mjs" } },
  },
});
