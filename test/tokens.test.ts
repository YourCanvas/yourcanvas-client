import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { tokensOf } from "../src/page/canvas/tokens.ts";

test("a widget's tokens follow the person's surface, and its placement's look changes them", () => {
  assert.deepEqual(["glass", "paper", "dark", "tinted"].map((s) => tokensOf(s as never, "standard").className), ["wt-glass", "wt-paper", "wt-dark", "wt-tinted"]);
  assert.deepEqual(["glass", "paper", "dark", "tinted"].map((s) => tokensOf(s as never, "paper").className), ["wt-paper", "wt-paper", "wt-paper", "wt-paper"]);
  assert.equal(tokensOf("dark", "clear").className, "wt-glass wt-clear");
  assert.equal(tokensOf("glass", "standard", "#1c1b18").className, "wt-glass-ink");
  assert.equal(tokensOf("glass", "standard", "#ffffff").className, "wt-glass");
  assert.equal(tokensOf("paper", "clear", "#1c1b18").className, "wt-glass-ink wt-clear");
});

test("every token set names every custom property the renderer reads", () => {
  const view = readFileSync(new URL("../node_modules/@yourcanvas/protocol/src/view/view.css", import.meta.url), "utf8");
  const read = [...new Set([...view.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]!))].filter((v) => !["--cols", "--lines", "--shown", "--rail", "--bad-back", "--bad-inset"].includes(v)).sort();
  const css = readFileSync(new URL("../src/page/styles/canvas.css", import.meta.url), "utf8");
  for (const set of ["wt-glass", "wt-glass-ink", "wt-paper", "wt-dark", "wt-tinted"]) {
    const body = new RegExp(`\\.${set} \\{([^}]*)\\}`).exec(css)?.[1] ?? "";
    const named = new Set([...body.matchAll(/(--[a-z0-9-]+):/g)].map((m) => m[1]!));
    assert.deepEqual(read.filter((v) => !named.has(v)), [], `${set} names every token`);
  }
});

test("red words on glass and on Clear keep 4.5:1 on their backing, over a white wall and over a black one", () => {
  const css = readFileSync(new URL("../src/page/styles/canvas.css", import.meta.url), "utf8");
  const body = /\.wt-glass \{([^}]*)\}/.exec(css)?.[1] ?? "";
  const token = (name: string) => /--[a-z-]+: ([^;]+);/.exec(body.slice(body.indexOf(`${name}:`)))?.[1] ?? "transparent";
  const rgba = (c: string) => {
    const hex = /^#([0-9a-f]{6})$/i.exec(c)?.[1];
    if (hex) return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(1);
    const n = (c.match(/[\d.]+/g) ?? []).map(Number);
    return n.length >= 3 ? [n[0]!, n[1]!, n[2]!, n[3] ?? 1] : [0, 0, 0, 0];
  };
  const over = (top: number[], under: number[]) => [0, 1, 2].map((i) => top[i]! * top[3]! + under[i]! * (1 - top[3]!));
  const lum = (c: number[]) => [0.2126, 0.7152, 0.0722].reduce((s, w, i) => { const v = c[i]! / 255; return s + w * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); }, 0);
  const clear = /--bad-back: ([^;]+);/.exec(/\.wt-glass\.wt-clear \{([^}]*)\}/.exec(css)?.[1] ?? "")?.[1] ?? token("--bad-back");
  for (const wall of [[255, 255, 255], [0, 0, 0]]) {
    for (const [what, behind] of [["glass", over(rgba(token("--bad-back")), over(rgba(token("--w-bg")), wall))], ["clear", over(rgba(clear), wall)]] as const) {
      const ratio = (lum(rgba(token("--bad"))) + 0.05) / (lum(behind) + 0.05);
      assert.ok(ratio >= 4.5, `${what}: ${ratio.toFixed(2)}:1 over ${wall.join(",")}`);
    }
  }
});

test("no :has() in the client's styles reads the attribute hidden: each block fit hides or shows would restyle the whole page", () => {
  const dir = new URL("../src/page/styles/", import.meta.url);
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".css"))) {
    const css = readFileSync(new URL(file, dir), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    for (let at = css.indexOf(":has("); at >= 0; at = css.indexOf(":has(", at + 1)) {
      let depth = 0;
      let end = at + 4;
      do depth += css[end] === "(" ? 1 : css[end] === ")" ? -1 : 0;
      while (depth > 0 && ++end < css.length);
      assert.doesNotMatch(css.slice(at, end + 1), /\[\s*hidden\s*[\]~|^$*=]/i, `${file}: ${css.slice(at, end + 1)}`);
    }
  }
});
