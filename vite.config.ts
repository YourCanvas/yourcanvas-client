import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const page = (file: string) => fileURLToPath(new URL(file, import.meta.url));

const { version } = JSON.parse(readFileSync(page("package.json"), "utf8")) as { version: string };

const FLOOR = ["safari17.4", "ios17.4", "chrome137", "edge137", "firefox129"];

export default defineConfig(({ mode }) => ({
  base: "/client/",
  plugins: [react()],
  define: { __YC_VERSION__: JSON.stringify(version) },
  build: mode === "demo"
    ? { target: FLOOR, outDir: "dist-demo", emptyOutDir: true, rolldownOptions: { input: { index: page("index.html"), demo: page("demo.html") } } }
    : { target: FLOOR, outDir: "dist", emptyOutDir: true },
}));
