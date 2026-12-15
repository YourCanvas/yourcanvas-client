import { greetingLine } from "../../src/page/canvas/text.ts";
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import type { Harness } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { Task } from "../../src/lib/types.ts";
import { clock } from "../../src/page/assistant/assistant.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { withIdeas } from "../support/ideas.ts";
import { measure } from "../support/contrast.ts";
import { onCanvas, pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const TZ = "Europe/Amsterdam";
const question = (name: string): Task => ({ name, kind: "one question", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox" }], prompt: "What is new?" }, accounts: ["acc-1"], when: { rrule: "FREQ=DAILY;BYHOUR=7;BYMINUTE=30", timeZone: TZ }, on: true });

async function device(t: TestContext, door: StandInFrontDoor, lang: "en" | "nl" = "en") {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, door.pairingLink());
  if (lang === "nl") {
    await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
    await page.reload();
    await onCanvas(page);
  }
  return { page, problems };
}

async function setUp(t: TestContext, { signedIn = ["claude code"] as Harness[], lang = "en" as "en" | "nl" } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  door.flags.assistantRunning = true;
  withIdeas(door);
  for (const h of signedIn) Object.assign(door.signIns.find((s) => s.harness === h)!, { state: "present", kind: "subscription" });
  return { door, ...(await device(t, door, lang)) };
}

async function both(t: TestContext, lang: "en" | "nl" = "en") {
  const set = await setUp(t, { signedIn: ["claude code", "codex"], lang });
  set.door.assistants.setDefault("claude code");
  set.door.assistants.choose("claude code", { model: "opus", effort: "high" });
  set.door.assistants.choose("codex", { model: "gpt-6.2-codex", effort: "medium" });
  return set;
}

const go = (page: Page, hash: string) => page.evaluate((h) => void (location.hash = h), hash);
const hash = (page: Page) => new URL(page.url()).hash;
const sheet = (page: Page) => page.getByRole("dialog", { name: /^(Settings|Instellingen)$/ });
const sent = (door: StandInFrontDoor, from = 0) => door.assistants.set.slice(from).map((s) => ({ [s.command]: s.input }));
const row = (page: Page, name: string) => sheet(page).locator(".arow", { has: page.locator(".yc-sheet-name", { hasText: new RegExp(`^${name}$`) }) });
const card = (page: Page, name: string) => sheet(page).locator(".hcard", { has: page.locator(".hcard-name", { hasText: new RegExp(`^${name}`) }) });
async function open(page: Page, name: string) {
  if (!/^#\/assistant\/?$/.test(hash(page))) await go(page, "#/assistant");
  await card(page, name).locator(".s-open").click();
  await sheet(page).getByRole("heading", { name, exact: true, level: 1 }).waitFor();
}
const line = (page: Page) => page.locator(".home-line");
const told = (door: StandInFrontDoor, harness: Harness = "claude code") => door.assistants.told(harness);

test("Settings › Assistant: a row per harness that opens its own page, the default's with its badge, one not signed in says so and its page offers Sign in; an assistant's own model and effort never ask; a model typed by its name in a dialog", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.assistants.setDefault("claude code");
  await go(page, "#/assistant");
  await sheet(page).getByRole("heading", { name: "Assistant", exact: true, level: 1 }).waitFor();
  await row(page, "Assistant").getByRole("button", { name: "Default: Claude Code" }).waitFor();
  assert.equal(await row(page, "Assistant").locator(".yc-sheet-sub").textContent(), "New conversations and tasks run on it.", "it can run: what it does, no warning");
  assert.equal(await row(page, "Assistant").locator(".yc-sheet-sub.wrong").count(), 0);
  assert.equal(await sheet(page).getByText("When it cannot run").count(), 1);
  assert.equal(await row(page, "Model").count(), 0, "no model or effort rows beside the default");
  await sheet(page).getByRole("heading", { name: "Your assistants" }).waitFor();
  assert.equal(await sheet(page).locator(".hcards .hcard").count(), 3, "Claude Code, Codex and OpenCode");
  await until(async () => (await sheet(page).getByRole("navigation").getByRole("link", { name: /^Assistant/ }).textContent()) === "AssistantClaude Code");

  const claude = card(page, "Claude Code");
  assert.equal(await claude.locator(".hcard-badge").textContent(), "Default");
  await claude.locator(".hcard-state").getByText("Signed in", { exact: true }).waitFor();
  await claude.locator(".hcard-line").getByText(/· your Claude plan$/).waitFor();
  await claude.locator(".hcard-line").getByText("Claude Code's own choice").waitFor({ state: "attached" });
  const codex = sheet(page).locator(".hcard-none", { hasText: "Codex" });
  await codex.getByText("Not signed in").waitFor();
  assert.equal(await codex.getByRole("button").count(), 0, "one way in: its row opens its page");
  assert.equal(await claude.getByRole("link").getAttribute("href"), "#/assistant/claude-code");
  await claude.locator(".s-open").click();
  await until(() => hash(page) === "#/assistant/claude-code");
  await sheet(page).getByRole("heading", { name: "Claude Code", exact: true, level: 1 }).waitFor();
  await sheet(page).getByText("Your default assistant", { exact: true }).waitFor();
  await sheet(page).locator(".yc-pg-end .hcard-state").getByText("Signed in", { exact: true }).waitFor();
  const model = row(page, "Model");
  const effort = row(page, "Effort");
  await model.getByText("Claude Code's own choice").waitFor();
  assert.equal(await model.locator(".yc-sheet-sub").count(), 0, "the note is in the list, not under the row");
  assert.deepEqual(await effort.getByRole("radio").evaluateAll((r) => r.map((x) => x.parentElement!.textContent)), ["Auto", "low", "medium", "high", "xhigh", "max"]);
  assert.equal(await effort.getByRole("radio", { name: "Claude Code's own choice" }).isChecked(), true, "the short segment keeps its full name");
  const box = async (l: import("playwright-core").Locator) => (await l.boundingBox())!;
  const seg = await box(effort.locator(".yc-segmented")), rowBox = await box(effort);
  const modelBox = await box(model.locator(".achoice-value"));
  assert.ok(seg.height >= modelBox.height - 0.5, "the segments no lower than the list's value");
  assert.ok(seg.x + seg.width <= rowBox.x + rowBox.width + 0.5, "the segments do not run out of the row");
  for (const s of await effort.locator(".yc-segment span").all()) assert.ok((await box(s)).height < seg.height, "no segment wraps onto a second line");
  await effort.getByText("Higher is slower and uses more of your plan.").waitFor();
  const signIn = row(page, "Your Claude plan");
  await signIn.getByText("Your home has its own sign-in and renews it itself.").waitFor();
  assert.deepEqual(await signIn.getByRole("button", { name: "Use another account" }).evaluate((el) => [el.classList.contains("yc-button"), el.classList.contains("yc-button--primary")]), [true, false], "fine: a quiet button, not the primary one");

  await model.getByRole("button").click();
  const list = page.getByRole("listbox", { name: "Model" });
  assert.deepEqual(await list.getByRole("option").evaluateAll((o) => o.map((x) => x.querySelector(".achoice-text")!.textContent)),
    ["Claude Code's own choice", "OpusAlways the newest", "SonnetAlways the newest", "HaikuAlways the newest"]);
  const note = model.locator(".achoice-list > p.ocm-note");
  assert.equal(await note.textContent(), "Your plan may not include every model in this list.");
  assert.equal(await list.getAttribute("aria-describedby"), await note.getAttribute("id"));
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await until(() => door.assistants.set.length === 1);
  assert.deepEqual(sent(door), [{ "harness.choose": { harness: "claude code", model: "opus", effort: "high" } }]);
  await model.getByText("Opus · always the newest").waitFor();
  await until(() => effort.getByRole("radio", { name: "high", exact: true }).isChecked());
  assert.equal(await page.getByRole("dialog", { name: "Change your assistant?" }).count(), 0, "a model never asks");
  await effort.getByRole("radio", { name: "max" }).check();
  await until(() => door.assistants.set.length === 2);
  assert.deepEqual(sent(door, 1), [{ "harness.choose": { harness: "claude code", model: "opus", effort: "max" } }]);
  await go(page, "#/assistant");
  await claude.locator(".hcard-line").getByText("opus · max").waitFor({ state: "attached" });
  await row(page, "Assistant").getByRole("button", { name: "Default: Claude Code" }).waitFor();
  await open(page, "Claude Code");
  await model.getByRole("button").click();
  await list.getByRole("option", { name: /^Sonnet/ }).click();
  await until(() => door.assistants.set.length === 3);
  assert.deepEqual(sent(door, 2), [{ "harness.choose": { harness: "claude code", model: "sonnet", effort: "max" } }]);
  await until(() => effort.getByRole("radio", { name: "max", exact: true }).isChecked());
  await model.getByRole("button").click();
  await list.getByRole("option", { name: /^Haiku/ }).click();
  await until(() => door.assistants.set.length === 4);
  assert.deepEqual(sent(door, 3), [{ "harness.choose": { harness: "claude code", model: "haiku" } }]);
  await until(async () => (await effort.count()) === 0);
  await model.getByRole("button").click();
  await list.waitFor();
  await page.keyboard.press("Escape");
  await until(async () => (await list.count()) === 0);
  assert.equal(await sheet(page).count(), 1);
  assert.equal(await page.evaluate(() => document.activeElement?.getAttribute("aria-haspopup")), "listbox", "the focus back on its button");

  const custom = row(page, "Custom model");
  await custom.getByText("A model you type by name. It isn't checked first.").waitFor();
  await custom.getByRole("button", { name: "Set" }).click();
  const typed = page.getByRole("dialog", { name: "Custom model for Claude Code" });
  await typed.getByText("It isn't checked first.", { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement?.closest("label")?.textContent), "Model", "the focus in its field");
  await typed.getByRole("textbox", { name: "Model" }).fill("claude-opus-4-6");
  await typed.getByRole("textbox", { name: "Effort, if any" }).fill("turbo");
  await typed.getByRole("button", { name: "Use it" }).click();
  await until(() => door.assistants.set.length === 5);
  assert.deepEqual(sent(door, 4), [{ "harness.choose": { harness: "claude code", model: "claude-opus-4-6", effort: "turbo", typed: true } }]);
  await model.getByText("claude-opus-4-6 · typed by hand").waitFor();
  await effort.getByText("turbo").waitFor();
  await typed.waitFor({ state: "detached" });

  await open(page, "Codex");
  assert.equal(await row(page, "Model").count(), 0, "no model to choose before it signs in");
  const codexIn = sheet(page).getByRole("button", { name: "Sign in: Codex" });
  assert.equal(await codexIn.evaluate((el) => el.classList.contains("yc-button--primary")), true, "missing: a full button");
  await codexIn.click();
  await page.getByRole("dialog", { name: "Sign in Codex" }).waitFor();
  await page.waitForTimeout(2_200);
  assert.deepEqual(problems, []);
});

test("more effort levels than fit a row are a list, not segments that run out of the row; the list sets the effort", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await both(t);
  door.assistants.choose("codex", {});
  await open(page, "Codex");
  const effort = row(page, "Effort");
  assert.equal(await effort.getByRole("radio").count(), 0);
  await effort.getByRole("button", { name: "Effort: Codex's own choice" }).click();
  const list = page.getByRole("listbox", { name: "Effort" });
  assert.deepEqual(await list.getByRole("option").evaluateAll((o) => o.map((x) => x.querySelector(".achoice-name")!.textContent)),
    ["Codex's own choice", "none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"]);
  const from = door.assistants.set.length;
  await list.getByRole("option", { name: /^xhigh/ }).click();
  await effort.getByRole("button", { name: "Effort: xhigh" }).waitFor();
  assert.deepEqual(sent(door, from), [{ "harness.choose": { harness: "codex", effort: "xhigh" } }]);
  const end = (await effort.locator(".achoice-value").boundingBox())!, whole = (await effort.boundingBox())!;
  assert.ok(end.x + end.width <= whole.x + whole.width + 8.5, "inside its row, its fill reaching no further than its hover");
  assert.deepEqual(problems, []);
});

test("a signed-out harness: its row says so in the problem colour, with Sign in again on its page; the default's list leads to its sign-in", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { signedIn: ["claude code"] });
  door.assistants.setDefault("claude code");
  Object.assign(door.signIns.find((s) => s.harness === "codex")!, { state: "refused", kind: "subscription", refusedAt: Date.now() - 60_000 });
  await go(page, "#/assistant");
  const codex = card(page, "Codex");
  await codex.locator(".hcard-state.wrong").getByText("Signed out").waitFor();
  await open(page, "Codex");
  await row(page, "Your ChatGPT plan").getByRole("button", { name: "Sign in again" }).waitFor();
  await row(page, "Your ChatGPT plan").locator(".yc-sheet-sub.wrong").getByText("Signed out").waitFor();
  await go(page, "#/assistant");
  await row(page, "Assistant").getByRole("button").click();
  const list = page.getByRole("listbox", { name: "Default" });
  assert.deepEqual(await list.getByRole("option").evaluateAll((o) => o.map((x) => x.querySelector(".achoice-text")!.textContent)), ["Claude CodeClaude Code's own choice", "CodexSigned out", "OpenCodeType a model for OpenCode first"]);
  await list.getByRole("option", { name: /^Codex/ }).click();
  await page.getByRole("dialog", { name: "Sign in Codex" }).waitFor();
  assert.deepEqual(sent(door), [], "nothing chosen");
  assert.deepEqual(problems, []);
});

test("another default asks first, with what follows it and where what it reads goes; Keep sends nothing; the list says each one's model and effort", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await both(t);
  door.tasks.add(question("morning"));
  door.tasks.add(question("evening"));
  door.tasks.add({ ...question("weather"), kind: "fixed run" });
  door.conversations.handle("conversation.start", { harness: "claude code" });
  door.conversations.handle("conversation.start", { harness: "codex" });
  await go(page, "#/assistant");
  await row(page, "Assistant").getByRole("button", { name: "Default: Claude Code" }).click();
  const list = page.getByRole("listbox", { name: "Default" });
  assert.deepEqual(await list.getByRole("option").evaluateAll((o) => o.map((x) => x.querySelector(".achoice-text")!.textContent)),
    ["Claude Codeopus · high", "Codexgpt-6.2-codex · medium", "OpenCodeType a model for OpenCode first"]);
  await list.getByRole("option", { name: /^Codex/ }).click();
  const ask = page.getByRole("dialog", { name: "Change your assistant?" });
  await ask.getByText("From now on, new conversations and 2 tasks run on Codex with your ChatGPT plan.").waitFor();
  await ask.getByText("Your existing conversation stays with Claude Code.").waitFor();
  await ask.getByText("What they read will go to OpenAI instead of Anthropic.").waitFor();
  await ask.getByRole("button", { name: "Keep Claude Code" }).click();
  await until(async () => (await ask.count()) === 0);
  assert.deepEqual(sent(door), [], "keeping sends nothing");
  await row(page, "Assistant").getByRole("button").click();
  await list.getByRole("option", { name: /^Codex/ }).click();
  await ask.getByRole("button", { name: "Change" }).click();
  await until(() => door.assistants.set.length === 1);
  assert.deepEqual(sent(door), [{ "default.set": { harness: "codex", cannotRun: "wait" } }]);
  await row(page, "Assistant").getByRole("button", { name: "Default: Codex" }).waitFor();
  await card(page, "Codex").locator(".hcard-badge", { hasText: "Default" }).waitFor();
  assert.equal(await card(page, "Claude Code").locator(".hcard-badge").count(), 0);
  assert.deepEqual(problems, []);
});

test("when it cannot run: wait, or switch to the other, named with its own model and effort and where what is read goes; its row says it is the one; wait again drops it", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await both(t);
  await go(page, "#/assistant");
  const fallback = row(page, "When it cannot run");
  await fallback.getByRole("radio", { name: "Wait and tell me" }).waitFor();
  assert.equal(await fallback.locator(".yc-sheet-sub").count(), 0, "the choices say it");
  assert.equal(await fallback.getByRole("radio", { name: "Wait and tell me" }).isChecked(), true);
  assert.equal(await row(page, "Then use").count(), 0);
  await fallback.getByRole("radio", { name: "Switch" }).check();
  await until(() => door.assistants.set.length === 1);
  assert.deepEqual(sent(door), [{ "default.set": { harness: "claude code", cannotRun: "switch", switchTo: "codex" } }]);
  await row(page, "Then use").getByText("Codex · gpt-6.2-codex · medium").waitFor();
  await row(page, "Then use").getByText("What your tasks read will go to OpenAI instead.").waitFor();
  await card(page, "Codex").locator(".hcard-badge", { hasText: "Used when the default can't run" }).waitFor();
  await open(page, "Codex");
  await sheet(page).getByText("Used when your default can't run", { exact: true }).waitFor();
  await row(page, "Model").getByRole("button", { name: /^Model/ }).click();
  await page.getByRole("listbox", { name: "Model" }).getByRole("option", { name: /^GPT-6.2 Codex Mini/ }).click();
  await until(() => door.assistants.set.length === 2);
  assert.deepEqual(sent(door, 1), [{ "harness.choose": { harness: "codex", model: "gpt-6.2-codex-mini", effort: "medium" } }]);
  await go(page, "#/assistant");
  await row(page, "Then use").getByText("Codex · gpt-6.2-codex-mini · medium").waitFor();
  await fallback.getByRole("radio", { name: "Wait and tell me" }).check();
  await until(() => door.assistants.set.length === 3);
  assert.deepEqual(sent(door, 2), [{ "default.set": { harness: "claude code", cannotRun: "wait" } }]);
  await until(async () => (await row(page, "Then use").count()) === 0);
  assert.equal(await card(page, "Codex").locator(".hcard-badge").count(), 0);
  await fallback.getByRole("radio", { name: "Switch" }).check();
  await until(() => door.assistants.set.length === 4);
  await row(page, "Assistant").getByRole("button").click();
  await page.getByRole("listbox", { name: "Default" }).getByRole("option", { name: /^Codex/ }).click();
  await until(() => door.assistants.set.length === 5);
  assert.deepEqual(sent(door, 4), [{ "default.set": { harness: "codex", cannotRun: "switch", switchTo: "claude code" } }]);
  await row(page, "Then use").getByText("Claude Code · opus · high").waitFor();
  await row(page, "Then use").getByText("What your tasks read will go to Anthropic instead.").waitFor();
  assert.deepEqual(problems, []);
});

test("the default that cannot run, in its row and on the home server's line: each reason, with and without a time, how many tasks wait; no way to another by hand, the line leads to where the default is chosen", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await both(t);
  door.tasks.add(question("morning"));
  const at = Date.now() + 2 * 3_600_000;
  const time = clock(at, "en");
  const back = time.includes(" ") ? `on ${time.replace(" ", " at ")}` : `at ${time}`;
  door.assistants.limit("claude code", at);
  await line(page).getByText(`Claude Code reached its limit. It's back ${back}. 1 task is waiting.`).waitFor();
  assert.equal(await line(page).evaluate((el) => el.classList.contains("wrong")), true);
  assert.equal(await line(page).getAttribute("href"), "#/assistant");
  assert.equal(await line(page).getByRole("button").count(), 0, "no way to another by hand: the person changes the default");
  assert.equal(await page.getByRole("button", { name: /^Use Codex/ }).count(), 0);
  await go(page, "#/assistant");
  const first = row(page, "Assistant");
  await first.locator(".yc-sheet-sub.wrong").getByText(`It reached its limit. It's back ${back}. 1 task is waiting.`).waitFor();
  assert.deepEqual(await first.locator(".arow-end > *").evaluateAll((els) => els.map((e) => e.className)), ["achoice"]);
  await card(page, "Claude Code").locator(".hcard-state.wrong").getByText(`Limit reached, back ${back}`).waitFor();
  await go(page, "#/settings/home");
  await page.locator(".home-part .s-needs").getByText(`Claude Code reached its limit. It's back ${back}. 1 task is waiting.`).waitFor();
  assert.equal(await page.locator(".home-part .s-needs").getByRole("link", { name: "Assistant" }).getAttribute("href"), "#/assistant");
  await until(async () => (await sheet(page).getByRole("navigation").getByRole("link", { name: /^Home & devices/ }).locator("small[data-needs]").textContent()) === "Needs you");
  door.assistants.limit("claude code", null);
  await go(page, "#/assistant");
  await first.getByText("It reached its limit. 1 task is waiting.").waitFor();
  await card(page, "Claude Code").locator(".hcard-state").getByText("Limit reached", { exact: true }).waitFor();
  await go(page, "#/");
  await line(page).getByText("Claude Code reached its limit. 1 task is waiting.", { exact: true }).waitFor();
  await line(page).click();
  await until(() => hash(page) === "#/assistant");
  await row(page, "Assistant").getByRole("button").click();
  await page.getByRole("listbox", { name: "Default" }).getByRole("option", { name: /^Codex/ }).click();
  await page.getByRole("dialog", { name: "Change your assistant?" }).getByRole("button", { name: "Change" }).click();
  await until(() => door.assistants.set.length === 1);
  assert.deepEqual(sent(door), [{ "default.set": { harness: "codex", cannotRun: "wait" } }]);
  await until(async () => (await first.locator(".yc-sheet-sub.wrong").count()) === 0);
  door.assistants.setDefault("claude code");
  Object.assign(door.signIns.find((s) => s.harness === "claude code")!, { state: "refused", refusedAt: Date.now() });
  door.assistants.limit("claude code", undefined);
  await go(page, "#/");
  await line(page).getByText("Claude Code is signed out. 1 task is waiting.", { exact: true }).waitFor();
  await go(page, "#/assistant");
  await first.getByText("It is signed out. 1 task is waiting.").waitFor();
  await open(page, "Claude Code");
  await row(page, "Your Claude plan").getByRole("button", { name: "Sign in again" }).waitFor();
  Object.assign(door.signIns.find((s) => s.harness === "claude code")!, { state: "none", kind: null });
  told(door);
  await sheet(page).getByRole("button", { name: "Sign in: Claude Code" }).waitFor();
  await go(page, "#/assistant");
  await first.getByText("It is not signed in. 1 task is waiting.").waitFor();
  await sheet(page).locator(".hcard-none", { hasText: "Claude Code" }).locator(".hcard-state").getByText("Not signed in", { exact: true }).waitFor();
  assert.deepEqual(problems, []);
});

test("the default assistant's sign-in ended: the whole screen once for each ending, with Later; another harness signed out keeps the small line; Switch, a key and Dutch", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await both(t);
  const signIn = (h: Harness) => door.signIns.find((s) => s.harness === h)!;
  Object.assign(signIn("codex"), { state: "refused", refusedAt: Date.now() - 60_000 });
  told(door, "codex");
  await line(page).getByText("Codex is signed out", { exact: true }).waitFor();
  await page.waitForTimeout(500);
  assert.equal(await page.locator("dialog.ai-out").count(), 0);
  Object.assign(signIn("claude code"), { state: "refused", refusedAt: Date.now() });
  told(door);
  const out = page.getByRole("dialog", { name: "Your Claude Code session ended" });
  await out.waitFor();
  await out.getByText("It happens now and then. Sign in again to use your assistant and build widgets.").waitFor();
  assert.deepEqual(await out.locator(".ao-list li").allTextContents(), ["Widgets that don't need AI keep refreshing.", "Your assistant and the builder are waiting for you.", "Tasks that use AI are waiting too."]);
  const again = out.getByRole("link", { name: "Sign in again" });
  assert.equal(await again.getAttribute("href"), "#/assistant");
  assert.ok(await again.evaluate((el) => el === document.activeElement));
  assert.equal(await page.evaluate(() => document.querySelector("dialog.ai-out")!.matches(":modal")), true, "the canvas under it is out of reach");
  await page.waitForTimeout(400);
  const m = await measure(page, "dialog.ai-out");
  assert.deepEqual(m.failures, [], `${m.text.ratio.toFixed(2)} ${m.text.what}; ${m.edge.ratio.toFixed(2)} ${m.edge.what}`);
  await shot(page, "w128-ai-out");
  await out.getByRole("button", { name: "Later" }).click();
  await out.waitFor({ state: "detached" });
  await until(async () => (await page.evaluate(() => document.activeElement?.id)) === "dock-open");
  await line(page).getByText("Claude Code is signed out.", { exact: false }).waitFor();
  await page.reload();
  await onCanvas(page);
  await page.waitForTimeout(1000);
  assert.equal(await page.locator("dialog.ai-out").count(), 0);
  Object.assign(signIn("codex"), { state: "present", refusedAt: null });
  door.assistants.setDefault("claude code", "switch", "codex");
  Object.assign(signIn("claude code"), { refusedAt: Date.now() + 1 });
  told(door);
  await out.getByText("Until then your assistant and tasks that use AI run on Codex.").waitFor();
  assert.equal(await out.locator(".ao-list li").count(), 2);
  await page.keyboard.press("Escape");
  await out.waitFor({ state: "detached" });
  await page.evaluate(() => localStorage.setItem("yourcanvas-language", "nl"));
  Object.assign(signIn("opencode"), { state: "refused", kind: "key", provider: "openrouter", refusedAt: Date.now() });
  door.assistants.setDefault("opencode");
  await page.reload();
  await onCanvas(page);
  const uit = page.getByRole("dialog", { name: "Je sleutel van OpenRouter werkt niet meer" });
  await uit.getByText("OpenRouter accepteert je sleutel niet meer. Voeg een nieuwe toe om je assistent te gebruiken en widgets te bouwen.").waitFor();
  assert.deepEqual(await uit.locator(".ao-list li").allTextContents(), ["Widgets zonder AI blijven verversen.", "Je assistent en de bouwer wachten op jou.", "Taken met AI wachten ook."]);
  await uit.getByRole("link", { name: "Nieuwe sleutel toevoegen" }).click();
  await until(() => hash(page) === "#/assistant");
  await uit.waitFor({ state: "detached" });
  await go(page, "#/");
  await page.waitForTimeout(800);
  assert.equal(await page.locator("dialog.ai-out").count(), 0, "once, also when the person went to sign in");
  door.assistants.setDefault("claude code", "switch", "codex");
  told(door);
  await page.reload();
  await onCanvas(page);
  await page.waitForTimeout(1000);
  assert.equal(await page.locator("dialog.ai-out").count(), 0, "each harness's ending once");
  assert.deepEqual(problems, []);
});

test("Claude Code not on the home server yet: the default's row, its row on the list and the home server's line say so in the app's own sentence, in English and in Dutch", { timeout: 90_000 }, async (t) => {
  for (const lang of ["en", "nl"] as const) {
    const { door, page, problems } = await both(t, lang);
    door.assistants.notHere("claude code", true);
    const said = lang === "nl" ? "Claude Code staat thuis nog niet klaar. Installeer Your Canvas thuis opnieuw om het op te halen." : "Your home doesn't have Claude Code yet. Set up your home again to get it.";
    await line(page).getByText(said, { exact: true }).waitFor();
    await go(page, "#/assistant");
    await row(page, lang === "nl" ? "Assistent" : "Assistant").locator(".yc-sheet-sub.wrong").getByText(said, { exact: true }).waitFor();
    await card(page, "Claude Code").locator(".hcard-state.wrong").getByText(said, { exact: true }).waitFor();
    assert.equal(await sheet(page).getByText(/Cannot run|Kan niet draaien/).count(), 0, "not the general words");
    door.assistants.notHere("claude code", false);
    await until(async () => (await card(page, "Claude Code").locator(".hcard-state.wrong").count()) === 0);
    Object.assign(door.signIns.find((s) => s.harness === "claude code")!, { state: "none", kind: null });
    door.assistants.setDefault("codex");
    door.assistants.notHere("claude code", true);
    await sheet(page).locator(".hcard-none", { hasText: "Claude Code" }).locator(".hcard-state.wrong").getByText(said, { exact: true }).waitFor();
    assert.deepEqual(problems, []);
  }
});

test("Then use offers only the others that can run, each with its model and effort and account; the one set that can no longer run says so; OpenCode with a model is one of them, on OpenRouter with no word of cost", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await both(t);
  door.assistants.setDefault("claude code", "switch", "codex");
  await go(page, "#/assistant");
  const then = row(page, "Then use");
  await then.getByText("Codex · gpt-6.2-codex · medium").waitFor();
  assert.equal(await then.getByRole("button").count(), 0);
  Object.assign(door.signIns.find((s) => s.harness === "opencode")!, { state: "present", kind: "key", provider: "openrouter" });
  door.assistants.choose("opencode", { model: "moonshotai/kimi-k2", effort: "high", typed: true });
  told(door, "opencode");
  await then.getByRole("button", { name: "Then use: Codex · gpt-6.2-codex · medium" }).click();
  const list = page.getByRole("listbox", { name: "Then use" });
  assert.deepEqual(await list.getByRole("option").evaluateAll((o) => o.map((x) => x.querySelector(".achoice-text")!.textContent)),
    ["Codexgpt-6.2-codex · medium · your ChatGPT plan", "OpenCodemoonshotai/kimi-k2 · high · your OpenRouter key"]);
  await list.getByRole("option", { name: /^OpenCode/ }).click();
  await until(() => door.assistants.set.length === 1);
  assert.deepEqual(sent(door), [{ "default.set": { harness: "claude code", cannotRun: "switch", switchTo: "opencode" } }]);
  await then.getByText("What your tasks read will go to OpenRouter instead.", { exact: true }).waitFor();
  Object.assign(door.signIns.find((s) => s.harness === "opencode")!, { provider: "go" });
  told(door, "opencode");
  await then.locator(".yc-sheet-sub").getByText("What your tasks read will go to OpenCode Go instead.", { exact: true }).waitFor();
  Object.assign(door.signIns.find((s) => s.harness === "opencode")!, { provider: "openrouter" });
  await card(page, "OpenCode").locator(".hcard-badge", { hasText: "Used when the default can't run" }).waitFor();
  door.assistants.setDefault("claude code", "switch", "codex");
  door.assistants.choose("opencode", {});
  told(door, "opencode");
  await then.getByText("Codex · gpt-6.2-codex · medium").waitFor();
  assert.equal(await then.getByRole("button").count(), 0, "only Codex can take the runs");
  Object.assign(door.signIns.find((s) => s.harness === "codex")!, { state: "refused" });
  told(door, "codex");
  await then.locator(".yc-sheet-sub.wrong").getByText("Codex is signed out.").waitFor();
  const from = door.assistants.set.length;
  door.assistants.setDefault("claude code");
  await until(async () => (await then.count()) === 0);
  const switching = row(page, "When it cannot run").getByRole("radio", { name: "Switch" });
  await switching.click();
  await sheet(page).getByRole("alert").getByText("No other assistant can run right now.").waitFor();
  await switching.click();
  assert.ok(await row(page, "When it cannot run").getByRole("radio", { name: "Wait and tell me" }).isChecked(), "a second try leaves Wait as it is");
  assert.ok(!(await switching.isChecked()));
  assert.equal(door.assistants.set.length, from, "nothing sent");
  assert.deepEqual(problems, []);
});

test("by keyboard: Tab reaches each assistant's row, Enter opens its page, its rows follow in order, and the way back is the first stop before them", { timeout: 60_000 }, async (t) => {
  const { page, problems } = await both(t);
  await go(page, "#/assistant");
  const claude = card(page, "Claude Code");
  await claude.locator(".s-open").focus();
  await page.keyboard.press("Tab");
  await until(async () => (await page.evaluate(() => document.activeElement?.closest(".hcard")?.querySelector(".hcard-name")?.textContent)) === "Codex");
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement!, "::after").outlineStyle), "none", "a ring on the row");
  await page.keyboard.press("Enter");
  await until(() => hash(page) === "#/assistant/codex");
  await sheet(page).getByRole("heading", { name: "Codex", exact: true, level: 1 }).and(page.locator(":focus")).waitFor();
  await until(() => row(page, "Model").locator(".achoice-value").first().isEnabled());
  const stops: string[] = [];
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Tab");
    stops.push(await page.evaluate(() => document.activeElement?.closest(".arow")?.querySelector(".yc-sheet-name")?.textContent ?? ""));
  }
  assert.deepEqual(stops, ["Model", "Effort", "Your ChatGPT plan", "Custom model"]);
  await page.keyboard.down("Shift");
  for (let i = 0; i < 4; i++) await page.keyboard.press("Tab");
  await page.keyboard.up("Shift");
  assert.equal(await page.evaluate(() => document.activeElement?.classList.contains("s-back")), true, "the way back to Assistant");
  assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle), "none");
  await page.keyboard.press("Enter");
  await until(() => hash(page) === "#/assistant");
  assert.deepEqual(problems, []);
});

test("without a default: chat, the builder and the home line say so in one sentence and lead to Settings › Assistant, whose list leads to signing in", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { signedIn: [] });
  await line(page).getByText("Choose your assistant in Settings").waitFor();
  assert.equal(await line(page).getAttribute("href"), "#/assistant");
  assert.equal(await line(page).evaluate((el) => el.classList.contains("wrong")), false, "calm, not a warning");
  assert.notEqual(await line(page).locator(".dot").evaluate((el) => getComputedStyle(el).backgroundColor), "rgb(122, 211, 154)");
  await go(page, "#/chat");
  const chat = page.getByRole("dialog", { name: "Assistant" });
  await chat.locator(".no-default").getByText("Choose your assistant in Settings first.", { exact: false }).waitFor();
  assert.equal(await chat.getByRole("textbox", { name: "Your message" }).isDisabled(), true);
  assert.equal(await chat.getByRole("textbox", { name: "Your message" }).getAttribute("placeholder"), null);
  assert.equal(await chat.getByRole("link", { name: "Settings › Assistant" }).getAttribute("href"), "#/assistant");
  assert.equal(await chat.getByRole("region", { name: "Or put a widget on your canvas" }).count(), 0);
  await go(page, "#/");
  await line(page).click();
  await until(() => hash(page) === "#/assistant");
  await row(page, "Assistant").getByText("No default yet. Nothing that needs AI runs until you choose one.").waitFor();
  assert.equal(await sheet(page).getByText("When it cannot run").count(), 0);
  assert.equal(await sheet(page).locator(".hcard-none").count(), 2);
  await row(page, "Assistant").getByRole("button", { name: "Default: Choose one" }).click();
  const list = page.getByRole("listbox", { name: "Default" });
  assert.deepEqual(await list.getByRole("option").evaluateAll((o) => o.map((x) => x.querySelector(".achoice-text")!.textContent)),
    ["Claude CodeNot signed in", "CodexNot signed in", "OpenCodeType a model for OpenCode first"]);
  await list.getByRole("option", { name: /^Claude Code/ }).click();
  const signing = page.getByRole("dialog", { name: "Sign in Claude Code" });
  await signing.waitFor();
  assert.deepEqual(sent(door), [], "nothing chosen for the person");
  await signing.getByRole("textbox").fill("stand-in-code#s1");
  await signing.getByRole("button", { name: "Sign in", exact: true }).click();
  const done = page.getByRole("dialog", { name: "Claude Code is signed in" });
  await done.waitFor();
  await done.getByRole("button", { name: "Close", exact: true }).last().click();
  await until(() => door.assistants.state.harness === "claude code");
  assert.deepEqual(sent(door).map((s) => Object.keys(s)[0]), ["default.set"]);
  assert.deepEqual(problems, []);
});

test("without a default, Home & devices says so where the rail says Needs you, not that everything runs", { timeout: 60_000 }, async (t) => {
  const { page, problems } = await setUp(t, { signedIn: [] });
  await go(page, "#/settings/home");
  await until(async () => (await sheet(page).getByRole("navigation").getByRole("link", { name: /^Home & devices/ }).locator("small[data-needs]").textContent()) === "Needs you");
  await page.locator(".home-part .s-needs").getByText("Choose your assistant in Settings", { exact: false }).waitFor({ timeout: 5_000 });
  assert.deepEqual(problems, []);
});

test("a conversation starts on the default, with your assistant by model and effort in the head; an open one names its harness's own choice; another device sees a change at once", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await both(t);
  await go(page, "#/chat");
  const chat = page.getByRole("dialog", { name: "Your assistant" });
  await until(async () => (await chat.locator(".dp-who").getAttribute("title")) === "Your assistant: Opus · high");
  await chat.getByRole("textbox", { name: "Your message" }).fill("Hello");
  await page.keyboard.press("Enter");
  await until(() => hash(page) === "#/chat/1");
  await until(async () => (await chat.locator(".dp-who").getAttribute("title")) === "Your assistant: Opus · high");
  assert.equal(door.conversations.sent.length, 1);

  const other = await device(t, door);
  await go(other.page, "#/assistant");
  await row(other.page, "Assistant").getByRole("button", { name: /Claude Code/ }).waitFor();
  await go(page, "#/assistant");
  await row(page, "Assistant").getByRole("button").click();
  await page.getByRole("listbox", { name: "Default" }).getByRole("option", { name: /^Codex/ }).click();
  await page.getByRole("dialog", { name: "Change your assistant?" }).getByRole("button", { name: "Change" }).click();
  await row(other.page, "Assistant").getByRole("button", { name: /Codex/ }).waitFor();
  await until(async () => (await sheet(other.page).getByRole("navigation").getByRole("link", { name: /^Assistant/ }).textContent()) === "AssistantCodex");
  await open(page, "Claude Code");
  await row(page, "Effort").getByRole("radio", { name: "low" }).check();
  await card(other.page, "Claude Code").locator(".hcard-line").getByText("opus · low").waitFor({ state: "attached" });
  await go(page, "#/chat/1");
  await until(async () => (await chat.locator(".dp-who").getAttribute("title")) === "Your assistant: Opus · low");
  assert.deepEqual(problems, []);
  assert.deepEqual(other.problems, []);
});

test("a task's own advanced part: it follows the default, is pinned to an assistant of its own, and follows again; under Switch it says what answers while the default cannot run; a fixed run has none", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await both(t);
  door.tasks.add(question("morning"));
  door.tasks.add({ ...question("weather"), kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox" }] } });
  await go(page, "#/tasks/morning");
  await sheet(page).getByRole("heading", { name: "morning", exact: true, level: 1 }).waitFor();
  const part = sheet(page).locator(".yc-sheet.pin");
  await part.getByRole("heading", { name: "Advanced" }).waitFor();
  await part.getByText("Follows your default, Claude Code · opus · high.").waitFor();
  await part.getByRole("radio", { name: "Its own" }).check();
  await until(() => door.assistants.set.length === 1);
  assert.deepEqual(sent(door), [{ "task.pin": { name: "morning", pin: { harness: "claude code", model: "opus", effort: "high" } } }]);
  await part.getByText("Pinned to Claude Code · opus · high. It never switches.").waitFor();
  await part.getByRole("button", { name: /^Assistant: Claude Code/ }).click();
  await page.getByRole("listbox", { name: "Assistant" }).getByRole("option", { name: /^Codex/ }).click();
  await until(() => door.assistants.set.length === 2);
  assert.deepEqual(sent(door, 1), [{ "task.pin": { name: "morning", pin: { harness: "codex" } } }]);
  assert.equal(await page.getByRole("dialog", { name: "Change your assistant?" }).count(), 0, "a pin asks nothing: only this task goes");
  await part.getByRole("radio", { name: "Follow my default" }).check();
  await until(() => door.assistants.set.length === 3);
  assert.deepEqual(sent(door, 2), [{ "task.pin": { name: "morning", pin: null } }]);
  door.assistants.limit("claude code", null);
  door.assistants.handle("default.set", { harness: "claude code", cannotRun: "switch", switchTo: "codex" });
  await part.getByText("Follows your default, Claude Code · opus · high. Codex takes over until Claude Code is back.").waitFor();
  door.assistants.handle("default.set", { harness: "claude code", cannotRun: "wait" });
  await part.getByText("Follows your default, Claude Code · opus · high.", { exact: true }).waitFor();
  await go(page, "#/tasks/weather");
  await sheet(page).getByRole("heading", { name: "weather", exact: true, level: 1 }).waitFor();
  assert.equal(await sheet(page).locator(".yc-sheet.pin").count(), 0);
  assert.deepEqual(problems, []);
});

test("a task pinned to OpenCode: offered in its list, with the model OpenCode has in Settings; its model typed by its name and its effort, as on its own page; not signed in, the list leads to Settings › Assistant", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await both(t);
  door.tasks.add(question("morning"));
  await go(page, "#/tasks/morning");
  await sheet(page).getByRole("heading", { name: "morning", exact: true, level: 1 }).waitFor();
  const part = sheet(page).locator(".yc-sheet.pin");
  await part.getByRole("heading", { name: "Advanced" }).waitFor();
  await part.getByRole("radio", { name: "Its own" }).check();
  await until(() => door.assistants.set.length === 1);
  const pick = async (from: RegExp) => {
    await part.getByRole("button", { name: from }).click();
    await page.getByRole("listbox", { name: "Assistant" }).getByRole("option", { name: /^OpenCode/ }).click();
  };
  await pick(/^Assistant: Claude Code/);
  await until(() => hash(page) === "#/assistant");
  assert.equal(door.assistants.set.length, 1, "nothing pinned");
  Object.assign(door.signIns.find((s) => s.harness === "opencode")!, { state: "present", kind: "key", provider: "openrouter" });
  door.assistants.choose("opencode", { model: "moonshotai/kimi-k2", effort: "medium", typed: true });
  told(door, "opencode");
  await go(page, "#/tasks/morning");
  await sheet(page).getByRole("heading", { name: "morning", exact: true, level: 1 }).waitFor();
  await pick(/^Assistant: Claude Code/);
  await until(() => door.assistants.set.length === 2);
  assert.deepEqual(sent(door, 1), [{ "task.pin": { name: "morning", pin: { harness: "opencode", model: "moonshotai/kimi-k2", effort: "medium", typed: true } } }]);
  await part.getByText("Pinned to OpenCode · moonshotai/kimi-k2 · medium. It never switches.").waitFor();
  assert.equal(await part.getByRole("button", { name: /^Model:/ }).count(), 0);
  const field = part.getByRole("combobox", { name: "Model, by its name" });
  assert.equal(await field.inputValue(), "moonshotai/kimi-k2");
  await field.fill("qwen/qwen3-coder");
  await field.press("Enter");
  await part.getByRole("radio", { name: "high", exact: true }).check();
  await until(() => door.assistants.set.length === 4);
  assert.deepEqual(sent(door, 2), [
    { "task.pin": { name: "morning", pin: { harness: "opencode", model: "qwen/qwen3-coder", effort: "medium", typed: true } } },
    { "task.pin": { name: "morning", pin: { harness: "opencode", model: "qwen/qwen3-coder", effort: "high", typed: true } } },
  ]);
  await part.getByText("Pinned to OpenCode · qwen/qwen3-coder · high. It never switches.").waitFor();
  door.assistants.handle("task.pin", { name: "morning", pin: { harness: "opencode" } });
  told(door, "opencode");
  await part.getByText("Pinned to OpenCode. It never switches.").waitFor();
  await part.getByRole("radio", { name: "low", exact: true }).check();
  await until(() => door.assistants.set.length === 6);
  assert.deepEqual(sent(door, 5), [{ "task.pin": { name: "morning", pin: { harness: "opencode", effort: "low", typed: true } } }]);
  assert.deepEqual(problems, []);
});

test("at 390 wide, the effort segments with xhigh stay inside their part: on OpenCode's page and on a task pinned to OpenCode", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await both(t);
  Object.assign(door.signIns.find((s) => s.harness === "opencode")!, { state: "present", kind: "key", provider: "openrouter" });
  door.assistants.choose("opencode", { model: "qwen/qwen3-coder", effort: "xhigh", typed: true });
  door.tasks.add(question("morning"));
  door.assistants.handle("task.pin", { name: "morning", pin: { harness: "opencode", model: "qwen/qwen3-coder", effort: "xhigh", typed: true } });
  await page.setViewportSize({ width: 390, height: 844 });
  const inside = () => page.evaluate(() => [...document.querySelectorAll(".arow .yc-segmented")].filter((s) => (s as HTMLElement).offsetParent).map((s) => {
    const seg = s.getBoundingClientRect(), row = s.closest(".arow")!.getBoundingClientRect(), part = s.closest(".yc-sheet, .s-box")!.getBoundingClientRect();
    return { labels: s.textContent, fits: seg.right <= row.right + 0.5 && row.right <= part.right + 0.5 && part.right <= innerWidth + 0.5 };
  }).filter((x) => !x.fits));
  await go(page, "#/tasks/morning");
  const part = sheet(page).locator(".yc-sheet.pin");
  await part.getByText("Pinned to OpenCode · qwen/qwen3-coder · xhigh. It never switches.").waitFor();
  await part.getByRole("radio", { name: "xhigh", exact: true }).waitFor();
  assert.deepEqual(await inside(), []);
  await open(page, "OpenCode");
  await row(page, "Effort").getByRole("radio", { name: "xhigh", exact: true }).waitFor();
  assert.deepEqual(await inside(), []);
  await shot(page, "c-nl3-effort-390");
  assert.deepEqual(problems, []);
});

for (const lang of ["nl", "en"] as const) test(`at 390 wide, a task pinned to Claude Code with Auto (${lang}): the effort's six segments on one line, and the assistant's choice on one line in its box, as in Settings`, { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await both(t, lang);
  door.tasks.add(question("morning"));
  door.assistants.handle("task.pin", { name: "morning", pin: { harness: "claude code" } });
  await page.setViewportSize({ width: 390, height: 844 });
  await go(page, "#/tasks/morning");
  const part = page.locator(".yc-sheet.pin");
  await part.locator(".then .yc-segmented").waitFor();
  const lines = await part.evaluate((p) => {
    const tops = new Set([...p.querySelectorAll(".then .yc-segment")].map((s) => Math.round(s.getBoundingClientRect().top)));
    const value = p.querySelector<HTMLElement>(".then .achoice-value")!;
    const text = value.querySelector(".achoice-shown")!;
    return { segments: p.querySelectorAll(".then .yc-segment").length, segmentLines: tops.size, choice: value.textContent, choiceLines: Math.round(text.getBoundingClientRect().height / parseFloat(getComputedStyle(text).lineHeight)) };
  });
  assert.deepEqual({ ...lines, choice: undefined }, { segments: 6, segmentLines: 1, choice: undefined, choiceLines: 1 }, JSON.stringify(lines));
  await part.locator(".then .yc-segmented").scrollIntoViewIfNeeded();
  await shot(page, `f25-pin-claude-${lang}-390`);
  assert.deepEqual(problems, []);
});

test("a run that switched, and one whose model took another effort, in plain words on its task; each switch is told with the way to it", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { signedIn: ["claude code", "codex"] });
  door.tasks.add(question("morning"), { runs: [
    { id: 31, outcome: { kind: "done" }, endedAt: Date.now(), harness: "codex", switchedFrom: { harness: "claude code", reason: "harness sign-in refused" } },
    { id: 30, outcome: { kind: "done" }, endedAt: Date.now(), harness: "claude code", model: "opus", effort: "xhigh", effortSent: "high" },
    { id: 29, outcome: { kind: "no assistant" }, endedAt: Date.now(), harness: null },
  ] });
  await go(page, "#/tasks/morning");
  const runs = sheet(page).locator(".yc-sheet", { has: page.getByRole("heading", { name: "Runs" }) });
  await runs.getByText("This ran on Codex because Claude Code couldn't run (signed out).").waitFor();
  await runs.getByText("The model used the effort “high” instead of “xhigh”.").waitFor();
  assert.deepEqual(await runs.locator(".yc-sheet-open .yc-sheet-sub:not(.run-note)").allTextContents(), ["Done.", "Done.", "Choose your assistant in Settings first."]);
  assert.equal(await runs.getByRole("link", { name: "Settings › Assistant" }).getAttribute("href"), "#/assistant");
  await go(page, "#/");
  door.assistantEvent({ id: "run switched:32", type: "run switched", at: Date.now(), data: { run: 32, task: "morning", from: "claude code", to: "codex", reason: "waits for limit" } });
  const toast = page.locator(".toast");
  await toast.getByText("“morning” ran on Codex because Claude Code couldn't run.").waitFor();
  await toast.getByRole("button", { name: "Look" }).click();
  await until(() => hash(page) === "#/tasks/morning");
  door.assistantEvent({ id: "run switched:33", type: "run switched", at: Date.now(), data: { run: 33, task: "conversation 4", from: "claude code", to: "codex", reason: "waits for limit" } });
  await toast.getByText("Your conversation went to Codex because Claude Code couldn't run.").waitFor();
  door.assistantEvent({ id: "run switched:34", type: "run switched", at: Date.now(), data: { run: 34, task: "task proposal 4", from: "claude code", to: "codex", reason: "waits for limit" } });
  await toast.getByText("Your test run used Codex because Claude Code couldn't run.").waitFor();
  await toast.getByRole("button", { name: "Look" }).click();
  await until(() => hash(page) === "#/approvals/tasks");
  assert.deepEqual(problems, []);
});

test("in Dutch, and in every look: the part, its assistants' rows and pages with their sign-in rows, the default that cannot run and the question before another speak the chosen language; names of models and efforts stay their own", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await both(t, "nl");
  door.assistants.setDefault("claude code", "switch", "codex");
  door.tasks.add(question("ochtend"));
  await go(page, "#/assistant");
  await sheet(page).getByRole("heading", { name: "Assistent", exact: true, level: 1 }).waitFor();
  await row(page, "Assistent").getByRole("button", { name: "Standaard: Claude Code" }).waitFor();
  await row(page, "Gebruik dan").getByText("Wat je taken lezen, gaat dan naar OpenAI.").waitFor();
  await sheet(page).getByRole("heading", { name: "Je assistenten" }).waitFor();
  const claude = card(page, "Claude Code");
  await claude.locator(".hcard-badge").getByText("Standaard").waitFor();
  await claude.locator(".hcard-state").getByText("Ingelogd", { exact: true }).waitFor();
  await claude.locator(".hcard-line").getByText(/· je Claude-abonnement$/).waitFor();
  await card(page, "Codex").locator(".hcard-badge").getByText("Valt in als de standaard niet kan draaien").waitFor();
  await open(page, "Claude Code");
  await sheet(page).getByRole("link", { name: "Assistent" }).first().waitFor();
  await sheet(page).getByText("Je standaardassistent", { exact: true }).waitFor();
  await sheet(page).getByRole("heading", { name: "Model en effort" }).waitFor();
  await row(page, "Model").getByText("Opus · altijd de nieuwste").waitFor();
  await row(page, "Model").getByRole("button", { name: /^Model/ }).click();
  await row(page, "Model").locator(".achoice-list > p.ocm-note").getByText("Je abonnement bevat misschien niet elk model in deze lijst.", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await row(page, "Effort").getByText("Hoger is trager en gebruikt meer van je abonnement.").waitFor();
  assert.deepEqual(await row(page, "Effort").getByRole("radio").evaluateAll((r) => r.map((x) => x.parentElement!.textContent)), ["low", "medium", "high", "xhigh", "max"]);
  await sheet(page).getByRole("heading", { name: "Inloggen" }).waitFor();
  await row(page, "Je Claude-abonnement").getByRole("button", { name: "Ander account gebruiken" }).waitFor();
  await row(page, "Je Claude-abonnement").getByText("Your Canvas thuis heeft een eigen login en vernieuwt die zelf.").waitFor();
  await row(page, "Eigen model").getByRole("button", { name: "Instellen" }).waitFor();
  await sheet(page).locator(".adv-box").getByRole("heading", { name: /^Technisch/ }).waitFor();
  assert.equal(await sheet(page).locator(".view").getAttribute("lang"), null);
  assert.equal(await sheet(page).locator(".view [lang=en]").count(), 0, "no English sheet left inside it");
  await go(page, "#/assistant");
  assert.equal(await sheet(page).locator(".view [lang=en]").count(), 0, "none on the list either");
  const at = Date.now() + 2 * 3_600_000;
  door.assistants.setDefault("claude code", "wait", null);
  door.assistants.limit("claude code", at);
  await row(page, "Assistent").getByText(`De limiet is bereikt. Vanaf ${clock(at, "nl")} kan hij weer. 1 taak wacht.`).waitFor();
  await row(page, "Assistent").getByRole("button", { name: /^Standaard: / }).click();
  await page.getByRole("listbox", { name: "Standaard" }).getByRole("option", { name: /^Codex/ }).click();
  const change = page.getByRole("dialog", { name: "Je assistent veranderen?" });
  await change.getByText("Vanaf nu draaien nieuwe gesprekken en 1 taak op Codex met je ChatGPT-abonnement.").waitFor();
  await change.getByRole("button", { name: "Claude Code houden" }).click();
  await go(page, "#/assistant/claude-code");
  for (const look of ["dark", "paper", "glass", "tinted"]) {
    await page.evaluate((l) => localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: l, tint: "wall" })), look);
    await page.reload();
    await sheet(page).getByRole("heading", { name: "Claude Code", exact: true, level: 1 }).waitFor();
    assert.equal(await page.locator(".yc-shell").getAttribute("data-look"), look);
    assert.ok(await page.locator(".big-sheet.settings").evaluate((el) => { const c = getComputedStyle(el); return c.backgroundImage !== "none" || c.backgroundColor !== "rgba(0, 0, 0, 0)"; }), `${look}: the sheet is the one surface`);
    await row(page, "Model").getByRole("button", { name: /^Model/ }).click();
    const list = page.getByRole("listbox", { name: "Model" });
    await list.waitFor();
    assert.notEqual(await list.evaluate((el) => getComputedStyle(el.closest(".achoice-list")!).backgroundColor), "rgba(0, 0, 0, 0)", look);
    await page.keyboard.press("Escape");
  }
  assert.deepEqual(problems, []);
});

test("Your name in Settings › General: Not set, then set, changed and cleared in its own small field; the canvas greets with it and follows another device's change", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const day = greetingLine("en", null).slice(0, -1);
  const greeting = page.locator("#cv-stage .tile.is-text .yc-r-display");
  await greeting.getByText(`${day}.`, { exact: true }).waitFor();
  await go(page, "#/settings/general");
  const name = sheet(page).locator(".general-part .s-row", { has: page.locator(".s-name", { hasText: /^Your name$/ }) });
  await name.getByText("Your assistant uses it when it writes to you.").waitFor();
  const field = name.getByRole("textbox", { name: "Your name" });
  await until(() => field.isEnabled());
  assert.equal(await field.inputValue(), "");
  assert.equal(await field.getAttribute("placeholder"), "Not set");
  assert.equal(await sheet(page).getByRole("button", { name: /^(Save|Clear)$/ }).count(), 0, "no buttons: the field keeps what you type");
  await field.fill("  Robin ");
  await shot(page, "w1-04-settings-name-en");
  await field.press("Enter");
  await until(() => door.person.name === "Robin");
  await until(async () => (await field.inputValue()) === "Robin");
  assert.deepEqual((await measure(page, ".general-part")).failures, []);

  await field.fill("Sam");
  await field.evaluate((el) => (el as HTMLInputElement).blur());
  await until(() => door.person.name === "Sam");
  await field.fill("Kim");
  await field.press("Escape");
  await until(async () => (await field.inputValue()) === "Sam");
  assert.equal(await sheet(page).count(), 1, "Escape in a changed field puts it back, it does not close Settings");
  assert.equal(door.person.name, "Sam");
  await field.fill("");
  await field.press("Enter");
  await until(() => door.person.name === null);
  assert.equal(await field.inputValue(), "");

  door.person.set("Robin");
  await until(async () => (await field.inputValue()) === "Robin");
  await page.keyboard.press("Escape");
  await greeting.getByText(`${day}, Robin.`, { exact: true }).waitFor();
  door.person.set(null);
  await greeting.getByText(`${day}.`, { exact: true }).waitFor();
  assert.deepEqual(problems, []);
});
