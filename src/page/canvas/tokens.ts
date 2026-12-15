import type { Surface } from "../shell/look.ts";

const dark = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! < 0.5;
};

export function tokensOf(surface: Surface, look: string, text = "#ffffff"): { className: string } {
  const glass = /^#[0-9a-f]{6}$/i.test(text) && dark(text) ? "wt-glass-ink" : "wt-glass";
  if (look === "paper") return { className: "wt-paper" };
  if (look === "clear") return { className: `${glass} wt-clear` };
  if (surface === "glass") return { className: glass };
  return { className: `wt-${surface}` };
}
