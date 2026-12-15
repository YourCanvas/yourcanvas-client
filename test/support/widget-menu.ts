import type { Locator, Page } from "playwright-core";

async function pointOn(widget: Locator, at?: { x: number; y: number }) {
  await widget.scrollIntoViewIfNeeded();
  const box = (await widget.boundingBox())!;
  return { x: box.x + (at?.x ?? box.width / 2), y: box.y + (at?.y ?? Math.min(box.height / 2, 40)) };
}

export async function rightClick(page: Page, widget: Locator, at?: { x: number; y: number }): Promise<Locator> {
  const p = await pointOn(widget, at);
  await page.mouse.click(p.x, p.y, { button: "right" });
  const menu = page.getByRole("menu");
  await menu.waitFor();
  return menu;
}

export async function hold(page: Page, widget: Locator, at?: { x: number; y: number }): Promise<Locator> {
  const p = await pointOn(widget, at);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [p] });
  const menu = page.getByRole("menu");
  await menu.waitFor();
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
  await page.waitForTimeout(400);
  return menu;
}
