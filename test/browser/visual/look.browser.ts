import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type Page, type Request } from "playwright-core";
import { PHOTO_IDS } from "../../../src/lib/canvases.ts";
import { builtClient } from "../../support/build.ts";
import { decodePng, measure, ratio } from "../../support/contrast.ts";
import { testDir, until } from "../../support/dir.ts";
import { withIdeas } from "../../support/ideas.ts";
import { onCanvas, pairFromLink, settled } from "../../support/intro.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const COLOURS = ["#2b423c", "#1f2c44", "#2d4a5e", "#4b3242", "#6b3a2a", "#14151a"];
const WALLS = [...PHOTO_IDS.map((photo) => ({ photo })), ...COLOURS.map((colour) => ({ colour }))];

async function setUp(t: TestContext, width: number, height: number) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const canvas = withIdeas(door);
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height }, locale: "en-US", reducedMotion: "reduce" });
  t.after(() => context.close());
  const page = await context.newPage();
  followRequests(page);
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, door.pairingLink());
  return { door, page, problems, canvas };
}

const unanswered = new WeakMap<Page, Set<Request>>();
function followRequests(page: Page) {
  const open = new Set<Request>();
  unanswered.set(page, open);
  page.on("request", (r) => void open.add(r));
  page.on("requestfinished", (r) => void open.delete(r));
  page.on("requestfailed", (r) => void open.delete(r));
  page.on("response", (r) => void (r.headers()["content-type"]?.startsWith("text/event-stream") && open.delete(r.request())));
}

async function atRest(page: Page) {
  let last = "", same = 0;
  await until(async () => {
    const now = await page.evaluate(() => document.body.innerText);
    same = now === last && unanswered.get(page)!.size === 0 ? same + 1 : 0;
    last = now;
    return same >= 2;
  }, 10_000);
  await settled(page);
}

async function measureAll(page: Page, what: string, door: StandInFrontDoor): Promise<{ text: [number, string]; edge: [number, string]; failures: string[] }> {
  const all = { text: [Infinity, ""] as [number, string], edge: [Infinity, ""] as [number, string], failures: [] as string[] };
  const take = (where: string, m: Awaited<ReturnType<typeof measure>>) => {
    if (m.text.ratio < all.text[0]) all.text = [m.text.ratio, `${where} ${m.text.what}`];
    if (m.edge.ratio < all.edge[0]) all.edge = [m.edge.ratio, `${where} ${m.edge.what}`];
    all.failures.push(...m.failures.map((f) => `${what}, ${where}: ${f}`));
  };
  for (const s of door.signIns) if (s.harness !== "opencode") Object.assign(s, { state: "present", kind: "subscription" });
  door.assistants.setDefault("claude code", "switch", "codex");
  door.assistants.choose("claude code", { model: "opus", effort: "high" });
  door.assistants.choose("codex", { model: "gpt-6.2-codex", effort: "medium" });
  for (const [address, heading] of [["#/settings/look", "Appearance"], ["#/tasks", "Tasks"], ["#/settings/home", "Home & devices"], ["#/settings/general", "General"], ["#/assistant", "Assistant"]]) {
    await page.evaluate((a) => void (location.hash = a), address);
    await page.getByRole("dialog", { name: "Settings" }).getByRole("heading", { name: heading, exact: true, level: 1 }).waitFor();
    if (heading === "Assistant") await page.getByRole("dialog", { name: "Settings" }).getByText("What your tasks read will go to OpenAI instead.").waitFor();
    await atRest(page);
    take(`Settings ${heading}`, await measure(page, ".big-sheet"));
  }
  door.assistants.setDefault("claude code", "wait", null);
  door.assistants.limit("claude code", Date.now() + 3_600_000);
  await page.getByRole("dialog", { name: "Settings" }).getByText(/^It reached its limit/).waitFor();
  await atRest(page);
  take("Settings Assistant, the default cannot run", await measure(page, ".big-sheet"));
  door.assistants.limit("claude code", undefined);
  door.assistants.handle("sign-in.take", { harness: "opencode", signIn: { provider: "openrouter", key: "sk-or-v1-look" } });
  door.assistants.choose("opencode", { model: "moonshotai/kimi-k2", effort: "medium", typed: true });
  door.assistantEvent({ id: `look:${Date.now()}`, type: "choice changed", at: Date.now(), data: { harness: "opencode" } });
  await page.locator(".hcard-oc .hcard-state").getByText("Ready · your OpenRouter key").waitFor();
  await page.evaluate(() => void (location.hash = "#/assistant/opencode"));
  const oc = page.locator(".assistant-page");
  await oc.getByRole("heading", { name: "OpenCode", level: 1 }).waitFor();
  await atRest(page);
  take("OpenCode's page", await measure(page, ".big-sheet"));
  await oc.getByRole("button", { name: "Replace" }).click();
  await page.getByRole("dialog", { name: "Replace your OpenRouter key" }).waitFor();
  await atRest(page);
  take("the key's surface", await measure(page, ".oc-key"));
  await page.keyboard.press("Escape");
  await oc.getByRole("combobox").click();
  await page.locator(".ocm-list").waitFor();
  await atRest(page);
  take("the provider's list", await measure(page, ".ocm-list"));
  await page.keyboard.press("Escape");
  await page.evaluate(() => void (location.hash = "#/assistant/claude-code"));
  await page.getByRole("dialog", { name: "Settings" }).getByRole("heading", { name: "Claude Code", level: 1 }).waitFor();
  await atRest(page);
  take("Claude Code's page", await measure(page, ".big-sheet"));
  await page.getByRole("button", { name: /^Model: Opus/ }).click();
  await page.getByRole("listbox", { name: "Model" }).waitFor();
  await atRest(page);
  take("the list of models", await measure(page, ".achoice-list"));
  await page.keyboard.press("Escape");
  for (const s of door.signIns) Object.assign(s, { state: "none", kind: null });
  door.assistants.setDefault(null);
  await page.evaluate(() => void (location.hash = "#/ideas"));
  await page.getByRole("dialog", { name: "Discover" }).getByRole("heading", { name: "For your day" }).waitFor();
  await atRest(page);
  take("Discover", await measure(page, ".big-sheet"));
  await page.evaluate(() => void (location.hash = "#/sources"));
  await page.getByRole("dialog", { name: "Sources" }).getByRole("heading", { name: "Your sources", exact: true, level: 1 }).waitFor();
  await page.mouse.move(1, 1);
  await atRest(page);
  take("Sources", await measure(page, ".big-sheet"));
  await page.evaluate(() => void (location.hash = "#/sources/acc-1"));
  await page.locator(".acct-page .src-reads").waitFor();
  await atRest(page);
  take("a source's account", await measure(page, ".big-sheet"));
  await page.evaluate(() => void (location.hash = "#/chat"));
  await page.getByRole("dialog", { name: "Your assistant", exact: true }).getByText("Choose your assistant in Settings first.", { exact: false }).first().waitFor();
  await atRest(page);
  take("the panel", await measure(page, ".dock-panel"));
  await page.evaluate(() => void (location.hash = "#/"));
  await onCanvas(page);
  await until(async () => (await page.locator(".big-sheet").count()) === 0);
  await page.getByRole("navigation", { name: "Menu" }).getByRole("button", { name: "Help" }).click();
  await page.getByRole("menu", { name: "Help" }).waitFor();
  await atRest(page);
  take("small menu", await measure(page, ".pop"));
  await page.keyboard.press("Escape");
  await page.getByRole("navigation", { name: "Canvases" }).getByRole("button", { name: "More for Morning" }).click();
  await page.getByRole("menuitem", { name: /^Remove/ }).click();
  await page.getByRole("dialog", { name: /^Remove/ }).waitFor();
  await atRest(page);
  take("dialog", await measure(page, ".yc-dialog"));
  await page.getByRole("dialog", { name: /^Remove/ }).getByRole("button", { name: "Keep it" }).click();
  await page.getByRole("navigation", { name: "Canvases" }).getByRole("button", { name: "New canvas" }).click();
  await page.getByRole("dialog", { name: "A new canvas" }).waitFor();
  await atRest(page);
  take("the canvas's form", await measure(page, ".yc-dialog"));
  await page.keyboard.press("Escape");
  return all;
}

async function inLook(page: Page, door: StandInFrontDoor, surface: string) {
  await page.evaluate((s) => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: s, tint: "wall" })), surface);
  await page.goto(`${door.address}/#/`);
  await page.reload();
  await onCanvas(page);
}

const said = (look: string, m: Awaited<ReturnType<typeof measureAll>>) =>
  `${look}: text ${m.text[0].toFixed(2)} (${m.text[1]}), edges ${m.edge[0].toFixed(2)} (${m.edge[1]})`;

for (const [width, height] of [[1440, 900]] as const) {
  test(`at ${width}×${height}: in Dark and Paper, every word and control edge meets AA on Settings, Ideas, Sources, the panel, a small menu, a dialog and the canvas's form`, { timeout: 240_000 }, async (t) => {
    const { door, page, problems } = await setUp(t, width, height);
    const failures: string[] = [];
    for (const surface of ["dark", "paper"]) {
      await inLook(page, door, surface);
      const m = await measureAll(page, `${surface} at ${width}×${height}`, door);
      t.diagnostic(said(surface, m));
      failures.push(...m.failures);
    }
    assert.deepEqual(failures, []);
    assert.deepEqual(problems, []);
  });
}

for (const surface of ["glass", "tinted"]) {
  test(`${surface === "glass" ? "Glass" : "Tinted"} over every bundled wall: every word and control edge meets AA`, { timeout: 600_000 }, async (t) => {
    const { door, page, problems, canvas } = await setUp(t, 1440, 900);
    await inLook(page, door, surface);
    const failures: string[] = [];
    let lowest = { text: [Infinity, ""], edge: [Infinity, ""] } as Awaited<ReturnType<typeof measureAll>>;
    for (const wall of WALLS) {
      door.canvases.handle("canvas.style", { id: canvas, wall });
      const name = "photo" in wall ? wall.photo : wall.colour;
      await until(() => page.locator(".yc-shell .wall i").last().evaluate((el, w) => getComputedStyle(el).background.includes(w), "photo" in wall ? wall.photo : (wall.colour.match(/\w\w/g)!.map((h) => parseInt(h, 16)).join(", "))));
      await page.evaluate(() => Promise.all([...document.querySelectorAll(".yc-shell .wall i")].map((i) => {
        const url = /url\("(.+?)"\)/.exec(getComputedStyle(i).backgroundImage)?.[1];
        return url && Object.assign(new Image(), { src: url }).decode();
      })));
      await settled(page);
      const m = await measureAll(page, `${surface} on ${name}`, door);
      t.diagnostic(said(`${surface} on ${name}`, m));
      if (m.text[0] < lowest.text[0]) lowest = { ...lowest, text: m.text };
      if (m.edge[0] < lowest.edge[0]) lowest = { ...lowest, edge: m.edge };
      failures.push(...m.failures);
    }
    t.diagnostic(said(`${surface}, lowest over every wall`, lowest));
    assert.deepEqual(failures, []);
    assert.deepEqual(problems, []);
  });
}

test("the chosen segment stands out from the others at 3:1 at least, in every look: an assistant's effort on its page, when it cannot run, a task's pin, the menu's place", { timeout: 120_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, 1440, 900);
  for (const s of door.signIns) if (s.harness !== "opencode") Object.assign(s, { state: "present", kind: "subscription" });
  door.assistants.setDefault("claude code", "switch", "codex");
  door.assistants.choose("claude code", { model: "opus", effort: "high" });
  door.assistants.choose("codex", { model: "gpt-6.2-codex", effort: "medium" });
  door.tasks.add({ name: "morning", kind: "one question", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox" }], prompt: "What is new?" }, accounts: ["acc-1"], when: "by hand", on: true });
  const fills = async () => {
    const boxes = await page.locator(".big-sheet .yc-segmented").evaluateAll((groups) => groups.flatMap((g) => {
      const r = g.getBoundingClientRect();
      if (r.bottom > innerHeight || r.top < 0 || !g.checkVisibility()) return [];
      return [[...g.querySelectorAll(".yc-segment")].map((s) => {
        const b = s.querySelector("span")!.getBoundingClientRect();
        return { on: s.querySelector("input")!.checked, x: b.x, y: b.y, w: b.width, h: b.height };
      })];
    }));
    const shot = decodePng(await page.screenshot());
    const fill = (b: { x: number; y: number; w: number; h: number }) => {
      const count = new Map<string, number>();
      for (let y = Math.ceil(b.y) + 3; y < b.y + b.h - 3; y++) for (let x = Math.ceil(b.x) + 3; x < b.x + b.w - 3; x++) {
        const k = shot.at(x, y).join();
        count.set(k, (count.get(k) ?? 0) + 1);
      }
      return [...count].sort((a, b) => b[1] - a[1])[0]![0].split(",").map(Number);
    };
    return boxes.map((g) => {
      const on = g.find((b) => b.on)!;
      return Math.min(...g.filter((b) => !b.on).map((b) => ratio(fill(on), fill(b))));
    });
  };
  const failures: string[] = [];
  for (const surface of ["dark", "paper", "glass", "tinted"]) {
    await inLook(page, door, surface);
    const seen: number[] = [];
    for (const [address, heading] of [["#/assistant", "Assistant"], ["#/assistant/claude-code", "Claude Code"], ["#/tasks/morning", "morning"], ["#/settings/look", "Appearance"]]) {
      await page.evaluate((a) => void (location.hash = a), address);
      await page.getByRole("dialog", { name: "Settings" }).getByRole("heading", { name: heading, exact: true, level: 1 }).waitFor();
      if (heading === "morning") {
        await page.locator(".pin").getByRole("radio", { name: "Its own" }).check();
        await page.locator(".pin").getByRole("radio", { name: "high", exact: true }).waitFor();
        await page.locator(".smain").evaluate((el) => el.scrollTo(0, el.scrollHeight));
      }
      if (heading === "Claude Code") await page.getByRole("dialog", { name: "Settings" }).getByRole("radio", { name: "high", exact: true }).waitFor();
      await settled(page);
      seen.push(...await fills());
    }
    t.diagnostic(`${surface}: chosen against the others ${seen.map((r) => r.toFixed(2)).join(", ")}`);
    assert.ok(seen.length >= 4, `${surface}: ${seen.length} controls measured`);
    failures.push(...seen.filter((r) => r < 3).map((r) => `${surface}: ${r.toFixed(2)}`));
  }
  assert.deepEqual(failures, []);
  assert.deepEqual(problems, []);
});
