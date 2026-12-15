// WCAG AA: large text (24px, or 18.66px bold) needs 3:1, other text 4.5:1, a control's edge 3:1.
import { inflateSync } from "node:zlib";
import type { Page } from "playwright-core";

type Rgba = [number, number, number, number];

/** A PNG as Chromium writes a screenshot: 8 bits per channel, RGB or RGBA, not interlaced. */
export function decodePng(png: Buffer): { width: number; height: number; at: (x: number, y: number) => [number, number, number] } {
  let p = 8, width = 0, height = 0, type = 0;
  const idat: Buffer[] = [];
  while (p < png.length) {
    const len = png.readUInt32BE(p), kind = png.toString("ascii", p + 4, p + 8), data = png.subarray(p + 8, p + 8 + len);
    if (kind === "IHDR") [width, height, type] = [data.readUInt32BE(0), data.readUInt32BE(4), data[9]!];
    if (kind === "IDAT") idat.push(data);
    p += 12 + len;
  }
  const bpp = type === 6 ? 4 : 3, stride = width * bpp, raw = inflateSync(Buffer.concat(idat)), out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)]!, row = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[y * stride + x - bpp]! : 0, b = y > 0 ? out[(y - 1) * stride + x]! : 0, c = x >= bpp && y > 0 ? out[(y - 1) * stride + x - bpp]! : 0;
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
      const pred = f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      out[y * stride + x] = (row[x]! + pred) & 255;
    }
  }
  return { width, height, at: (x, y) => [out[y * stride + x * bpp]!, out[y * stride + x * bpp + 1]!, out[y * stride + x * bpp + 2]!] };
}

const lum = (c: number[]) => c.map((v) => (v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i]!, 0);
export const ratio = (a: number[], b: number[]) => {
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
};
/** The faded parts are drawn as one, then laid over what is under them: the colour adds `dim` × its alpha ×
 * (itself − what is under it in the part), over `full`, not over the faded pixel. */
const over = (c: Rgba, dim: number, drawn: number[], full: number[]) => [0, 1, 2].map((i) => drawn[i]! + dim * c[3] * (c[i]! - full[i]!));

interface Found { what: string; colour: Rgba; dim: number; faded: string; box: { x: number; y: number; w: number; h: number }; large: boolean; edge: boolean }

export interface Measured {
  text: { ratio: number; what: string };
  edge: { ratio: number; what: string };
  failures: string[];
}

export async function measure(page: Page, root: string, skip = ".pv, .stage, .cv-tiles, .where .left, [aria-hidden=true], .yc-sr-only, .yc-btn__label > span + span"): Promise<Measured> {
  await page.evaluate(() => Promise.race([
    Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))),
    new Promise((done) => setTimeout(done, 3000)),
  ]));
  const found = await page.evaluate(([root, skip]) => {
    const parse = (c: string): [number, number, number, number] | undefined => {
      const m = c.match(/rgba?\(([\d.]+),? ([\d.]+),? ([\d.]+)(?:,? \/? ?([\d.]+))?\)/);
      if (m) return [+m[1]!, +m[2]!, +m[3]!, m[4] === undefined ? 1 : +m[4]];
      const s = c.match(/color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)/);
      return s ? [+s[1]! * 255, +s[2]! * 255, +s[3]! * 255, s[4] === undefined ? 1 : +s[4]] : undefined;
    };
    let marks = 0;
    const strength = (el: Element) => {
      let o = 1;
      const faded: string[] = [];
      for (let a: Element | null = el; a; a = a.parentElement) {
        const own = parseFloat(getComputedStyle(a).opacity);
        if (own < 1) {
          if (!a.hasAttribute("data-yc-faded")) a.setAttribute("data-yc-faded", String(marks++));
          faded.push(a.getAttribute("data-yc-faded")!);
        }
        o *= own;
      }
      return { dim: o, faded: faded.join(" ") };
    };
    const out: { what: string; colour: [number, number, number, number]; dim: number; faded: string; box: { x: number; y: number; w: number; h: number }; large: boolean; edge: boolean }[] = [];
    const visible = (el: Element) => el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !el.closest(skip) && !el.closest(":disabled, [aria-disabled=true]");
    const shown = (el: Element, r: DOMRect): DOMRect | undefined => {
      let [l, t, rr, b] = [Math.max(0, r.left), Math.max(0, r.top), Math.min(innerWidth, r.right), Math.min(innerHeight, r.bottom)];
      for (let a: Element | null = el; a; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (cs.overflowX === "visible" && cs.overflowY === "visible") continue;
        const c = a.getBoundingClientRect();
        [l, t, rr, b] = [Math.max(l, c.left), Math.max(t, c.top), Math.min(rr, c.right), Math.min(b, c.bottom)];
      }
      return rr - l > 1 && b - t > 1 ? new DOMRect(l, t, rr - l, b - t) : undefined;
    };
    for (const top of document.querySelectorAll(root)) {
      for (const el of [top, ...top.querySelectorAll("*")]) {
        if (!visible(el)) continue;
        const s = getComputedStyle(el);
        const { dim, faded } = strength(el);
        const colour = parse(s.color);
        for (const n of el.childNodes) {
          if (n.nodeType !== 3 || !n.textContent!.trim() || !colour) continue;
          const range = document.createRange();
          range.selectNodeContents(n);
          for (const all of range.getClientRects()) {
            const r = shown(el, all);
            if (!r) continue;
            const size = parseFloat(s.fontSize), bold = parseInt(s.fontWeight) >= 700;
            out.push({ what: `"${n.textContent!.trim().slice(0, 40)}"`, colour, dim, faded, box: { x: r.left, y: r.top, w: r.width, h: r.height }, large: size >= 24 || (bold && size >= 18.66), edge: false });
          }
        }
        if ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && el.placeholder && !el.value) {
          const pc = parse(getComputedStyle(el, "::placeholder").color);
          const r = shown(el, el.getBoundingClientRect());
          if (pc && r) out.push({ what: `placeholder "${el.placeholder}"`, colour: pc, dim, faded, box: { x: r.left + 4, y: r.top + r.height / 4, w: Math.min(r.width - 8, el.placeholder.length * 7), h: r.height / 2 }, large: false, edge: false });
        }
        if (el.matches("input:not([type=color]), select, textarea, .yc-input, .yc-select, .yc-button, .yc-btn, .yc-switch-track, .find, .dp-field, .field, .tint, .look i, .yc-segmented, .who-pick, .dp-chips > *")) {
          const r = el.getBoundingClientRect();
          const seen = shown(el, r);
          if (!seen || seen.width < r.width - 1 || seen.height < r.height - 1) continue;
          const shadow = s.boxShadow.match(/((?:rgba?|color)\([^)]*\))[^,]*inset/) ?? s.boxShadow.match(/inset[^,]*((?:rgba?|color)\([^)]*\))/);
          const line = shadow?.[1] ?? (parseFloat(s.borderTopWidth) > 0 ? s.borderTopColor : undefined);
          const fill = parse(s.backgroundColor);
          const edge = line ? parse(line) : fill && fill[3] > 0.5 ? fill : undefined;
          if (edge && edge[3] > 0) out.push({ what: `edge of ${el.tagName.toLowerCase()}.${[...el.classList].join(".")}`, colour: edge, dim, faded, box: { x: r.left, y: r.top, w: r.width, h: r.height }, large: false, edge: true });
        }
      }
    }
    return out;
  }, [root, skip] as const) as Found[];

  // will-change keeps a stacking context at full strength, so nothing changes order.
  const hide = await page.addStyleTag({ content: "*, *::before, *::after, *::placeholder { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; caret-color: transparent !important; transition: none !important; } svg { visibility: hidden !important; } [data-yc-full] { opacity: 1 !important; will-change: opacity; }" });
  const drawn = () => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
  let shot: ReturnType<typeof decodePng>;
  const full = new Map<string, ReturnType<typeof decodePng>>();
  try {
    await drawn();
    shot = decodePng(await page.screenshot());
    for (const faded of new Set(found.map((f) => f.faded).filter(Boolean))) {
      await page.evaluate((ids) => ids.forEach((id) => document.querySelector(`[data-yc-faded="${id}"]`)?.setAttribute("data-yc-full", "")), faded.split(" "));
      await drawn();
      full.set(faded, decodePng(await page.screenshot()));
      await page.evaluate(() => document.querySelectorAll("[data-yc-full]").forEach((el) => el.removeAttribute("data-yc-full")));
    }
  } finally {
    await hide.evaluate((el) => (el as Element).remove());
    await page.evaluate(() => document.querySelectorAll("[data-yc-faded], [data-yc-full]").forEach((el) => (el.removeAttribute("data-yc-faded"), el.removeAttribute("data-yc-full"))));
  }

  const result: Measured = { text: { ratio: Infinity, what: "" }, edge: { ratio: Infinity, what: "" }, failures: [] };
  for (const f of found) {
    const ratios: number[] = [];
    const add = (x: number, y: number) => {
      const [px, py] = [Math.round(x), Math.round(y)];
      if (px < 0 || py < 0 || px >= shot.width || py >= shot.height) return;
      const bg = shot.at(px, py);
      ratios.push(ratio(over(f.colour, f.dim, bg, f.faded ? full.get(f.faded)!.at(px, py) : bg), bg));
    };
    if (f.edge) {
      const { x, y, w, h } = f.box;
      for (let i = 0; i <= 20; i++) {
        add(x + (w * i) / 20, y - 2);
        add(x + (w * i) / 20, y + h + 1);
        add(x - 2, y + (h * i) / 20);
        add(x + w + 1, y + (h * i) / 20);
      }
    } else {
      const { x, y, w, h } = f.box;
      const step = Math.max(1, Math.min(w, h) / 6);
      for (let yy = y + 1; yy < y + h - 1; yy += step) for (let xx = x + 1; xx < x + w - 1; xx += step) add(xx, yy);
    }
    if (!ratios.length) continue;
    ratios.sort((a, b) => a - b);
    const r = f.edge ? ratios[Math.floor(ratios.length / 2)]! : ratios[Math.floor(ratios.length / 10)]!;
    const need = f.edge || f.large ? 3 : 4.5;
    const slot = f.edge ? result.edge : result.text;
    if (r < slot.ratio) Object.assign(slot, { ratio: r, what: f.what });
    if (r < need) result.failures.push(`${f.what}: ${r.toFixed(2)} (needs ${need})`);
  }
  return result;
}
