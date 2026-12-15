import type { Page } from "playwright-core";
import { until } from "./dir.ts";

const TOUR_SEEN = () => (localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-widget-menu-told", "seen"));

export async function pairFromLink(page: Page, link: string): Promise<void> {
  await page.goto(link);
  const connect = page.locator(".pair-check").getByRole("button", { name: /^(Connect|Verbinden)$/ });
  await page.locator(".intro[data-paired]").or(connect).first().waitFor();
  if (await connect.count()) await connect.click();
  await page.locator(".intro[data-paired]").waitFor();
  await page.evaluate(TOUR_SEEN);
  await page.evaluate(() => void (location.hash = "#/"));
  await onCanvas(page);
}

export async function onCanvas(page: Page): Promise<void> {
  await page.locator("#cv-stage h1").waitFor();
}

export async function openFromMenu(page: Page, name: string | RegExp): Promise<void> {
  await page.getByRole("navigation", { name: "Menu" }).getByRole("link", { name }).click();
}

export async function openUnderSettings(page: Page, part: string, title = part): Promise<void> {
  await openFromMenu(page, "Settings");
  await page.getByRole("dialog", { name: "Settings" }).getByRole("navigation", { name: "Settings" }).getByRole("link", { name: new RegExp(`^${part}`) }).click();
  await page.getByRole("heading", { name: title, exact: true, level: 1 }).waitFor();
}

export async function introDone(page: Page): Promise<void> {
  await page.addInitScript(() => {
    if (location.protocol === "about:") return;
    if (!localStorage.getItem("yourcanvas-first-canvas")) {
      localStorage.setItem("yourcanvas-first-canvas", JSON.stringify({ name: "Morning", city: "", personal: false, business: false, wall: { photo: "lake-mcdonald" }, empty: false }));
      (localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-widget-menu-told", "seen"));
    }
  });
}

export async function openCanvas(page: Page, name: string): Promise<void> {
  if (await page.locator(".yc-shell[data-menu=left]").count()) return page.locator("#rail-canvases").getByRole("link", { name, exact: true }).click();
  await page.locator("#bar-canvases .tab").click();
  await page.getByRole("menuitemradio", { name, exact: true }).click();
}

export async function settled(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  const moving = () => page.evaluate(() => document.getAnimations().some((a) => a.playState === "running" && a.effect?.getComputedTiming().iterations !== Infinity));
  let quiet = 0;
  await until(async () => (quiet = (await moving()) ? 0 : quiet + 1) >= 3, 10_000);
}
