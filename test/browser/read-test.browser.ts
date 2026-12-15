import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type Page } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { pairFromLink } from "../support/intro.ts";
import { testDir, until } from "../support/dir.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";

const real: { source: string; id: string; title: string; description: string; effect: string; input: Record<string, unknown> }[] =
  JSON.parse(readFileSync(new URL("../fixtures/operations.json", import.meta.url), "utf8"));

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function trying(page: Page, address: string, account: string, title: string) {
  await page.goto(`${address}/#/sources/${account}`);
  await page.locator(".acct-page .src-read").filter({ has: page.getByText(title, { exact: true }) }).getByRole("link").click();
  await page.getByRole("heading", { name: title, level: 1 }).waitFor();
  await page.locator(".src-op-page").getByRole("button", { name: "Test", exact: true }).click();
  return page.getByRole("dialog", { name: `Test “${title}”` });
}

async function withReads(t: TestContext) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const e = door.engine;
  e.packages.push(...["reddit", "x", "gmail"].map((id) => ({ id, name: { reddit: "Reddit", x: "X", gmail: "Gmail" }[id]!, kind: "signed-in" as const, category: id === "gmail" ? "mail" as const : "social" as const, settings: { type: "object", properties: {} }, operations: [] })));
  e.accounts.push(
    { id: "acc-reddit", source: "reddit", name: "u/annadv", settings: {}, addedAt: "2026-11-20T09:00:00.000Z" },
    { id: "acc-x", source: "x", name: "@annadevries", settings: {}, addedAt: "2026-11-20T09:00:00.000Z" },
    { id: "acc-gmail", source: "gmail", name: "anna@gmail.test", settings: {}, addedAt: "2026-11-20T09:00:00.000Z" },
  );
  e.operations.push(...real.map((o) => ({ ...o, digest: `${o.source}-${o.id}`.padEnd(64, "0"), output: {}, on: [] as string[], test: {} })));
  e.operations.push({ source: "x", id: "lists.read", title: "Read your lists", description: "Posts of the lists you name.", effect: "read", digest: "l".repeat(64), output: {}, on: [], test: {},
    input: { type: "object", properties: { lists: { type: "array", items: { type: "string" } }, limit: { type: "integer", minimum: 1, maximum: 100 } }, required: ["lists", "limit"], additionalProperties: false } });

  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 } });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (err) => problems.push(err.message));
  await pairFromLink(page, door.pairingLink());
  return { door, page, problems };
}

test("a test's input is a form of the read's fields; a schema beyond it is the JSON box; the engine's refusal is shown", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await withReads(t);
  const e = door.engine;
  const sent = async (n: number) => {
    await until(() => e.tryouts.length === n);
    const { timeZone, ...tried } = e.tryouts.at(-1) as { timeZone?: unknown };
    assert.equal(typeof timeZone, "string", "a test counts its days in the person's zone");
    return tried;
  };

  let dialog = await trying(page, door.address, "acc-x", "List your timeline");
  const limit = dialog.getByRole("spinbutton", { name: "Limit" });
  assert.equal(await limit.inputValue(), "10");
  assert.equal(await limit.evaluate((el) => el === document.activeElement), true, "focus starts on the first field");
  assert.deepEqual([await limit.getAttribute("min"), await limit.getAttribute("max")], ["1", "100"]);
  assert.equal(await dialog.getByRole("textbox").count(), 0, "no JSON box");
  await limit.fill("0");
  await dialog.getByText("Between 1 and 100.").waitFor();
  assert.equal(await limit.getAttribute("aria-invalid"), "true");
  assert.equal(await dialog.getByRole("button", { name: "Test", exact: true }).isDisabled(), true);
  await limit.fill("10");
  await dialog.getByRole("button", { name: "Test", exact: true }).click();
  await dialog.getByRole("status").getByText("It works. This is what it just read from @annadevries.").waitFor();
  assert.deepEqual(await sent(1), { account: "acc-x", operation: "home.list", input: { limit: 10 } });
  assert.deepEqual([e.switches, e.operations.find((o) => o.id === "home.list")!.on], [[], []]);
  const row = page.locator(".src-op-page");
  await row.locator(".yc-pg-end").getByText("Verified").waitFor();
  assert.equal(await row.getByRole("switch", { name: "Use it" }).getAttribute("aria-checked"), "false");
  await dialog.getByRole("button", { name: "Close", exact: true }).last().click();

  dialog = await trying(page, door.address, "acc-x", "List a profile's latest posts");
  assert.equal(await dialog.getByRole("button", { name: "Test", exact: true }).isDisabled(), true);
  await dialog.getByRole("textbox", { name: "Handle" }).fill("@annadevries");
  await dialog.getByText("That is not in the form this read takes.").waitFor();
  assert.equal(await dialog.getByRole("button", { name: "Test", exact: true }).isDisabled(), true);
  await dialog.getByRole("textbox", { name: "Handle" }).fill("annadevries");
  await dialog.getByRole("button", { name: "Test", exact: true }).click();
  assert.deepEqual(await sent(2), { account: "acc-x", operation: "profile.posts", input: { handle: "annadevries", limit: 10 } });
  await dialog.getByRole("button", { name: "Close", exact: true }).last().click();

  dialog = await trying(page, door.address, "acc-reddit", "List a feed");
  const sort = dialog.getByRole("combobox", { name: "Sort" });
  assert.deepEqual(await sort.locator("option").allTextContents(), ["Not set", "hot", "new", "top", "rising"]);
  await dialog.getByText("Optional.").first().waitFor();
  await dialog.getByRole("textbox", { name: "Subreddit" }).fill("Netherlands");
  await sort.selectOption("top");
  await dialog.getByRole("button", { name: "Test", exact: true }).click();
  assert.deepEqual(await sent(3), { account: "acc-reddit", operation: "feed.list", input: { subreddit: "Netherlands", sort: "top", limit: 10 } });
  await dialog.getByRole("button", { name: "Close", exact: true }).last().click();

  dialog = await trying(page, door.address, "acc-reddit", "List a post's comments");
  await dialog.getByText("The post id, as in /comments/<id>/ (without t3_).").waitFor();
  await dialog.getByRole("button", { name: "Close", exact: true }).last().click();

  dialog = await trying(page, door.address, "acc-gmail", "List inbox");
  assert.equal(await dialog.locator("input, select, textarea").count(), 0);
  await dialog.getByRole("button", { name: "Test", exact: true }).click();
  assert.deepEqual(await sent(4), { account: "acc-gmail", operation: "inbox.list", input: {} });
  await dialog.getByRole("button", { name: "Close", exact: true }).last().click();

  dialog = await trying(page, door.address, "acc-x", "Read your lists");
  const box = dialog.getByRole("textbox", { name: "Input" });
  assert.deepEqual(JSON.parse(await box.inputValue()), { lists: null, limit: 10 });
  await box.fill('{ "limit": 10 }');
  await dialog.getByRole("button", { name: "Test", exact: true }).click();
  await dialog.getByRole("alert").getByText("The input does not fit this operation.").waitFor();
  assert.deepEqual(await sent(5), { account: "acc-x", operation: "lists.read", input: { limit: 10 } });
  assert.deepEqual(problems, []);
});

test("a test's read that failed shows its reason and, under it, the engine's detail, whole and selectable", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await withReads(t);
  const detail = "The read stopped at step 2 (wait for the inbox). The page's POST https://mail.google.com/sync/u/0/i/bv?hl=en&c=0&rt=r&pt=ji&some=very-long-query-string-that-goes-on-and-on-without-spaces was refused.";
  door.engine.failing.set("inbox.list", { reason: "refused-request", detail });
  const dialog = await trying(page, door.address, "acc-gmail", "List inbox");
  await dialog.getByRole("button", { name: "Test", exact: true }).click();
  await dialog.getByRole("alert").getByText("It did not work. The page tried to send something while it was only being read, so it was stopped.").waitFor();
  const row = page.locator(".src-op-page");
  await row.locator(".yc-pg-end").getByText("Failed").waitFor();
  await row.locator(".s-sub.wrong").getByText("The page tried to send something", { exact: false }).waitFor();
  assert.deepEqual(door.engine.switches, []);
  const shown = dialog.getByText(detail, { exact: true });
  await shown.waitFor();
  const box = await shown.evaluate((el) => {
    const s = getComputedStyle(el);
    return { select: s.userSelect, fits: el.scrollWidth <= el.clientWidth, inDialog: el.getBoundingClientRect().right <= el.closest("dialog")!.getBoundingClientRect().right };
  });
  assert.deepEqual(box, { select: "text", fits: true, inDialog: true }, "selectable, wrapped inside the dialog");
  assert.deepEqual(problems, []);
});

test("a test whose page asked for addresses off the source's list names them under its result, verified or failed; none, no line", { timeout: 60_000 }, async (t) => {
  const { door, page, problems } = await withReads(t);
  const lead = "Blocked because it isn't on this source's list.";
  door.engine.unlisted.set("inbox.list", ["https://ci3.googleusercontent.com", "https://play.google.com"]);
  let dialog = await trying(page, door.address, "acc-gmail", "List inbox");
  await dialog.getByRole("button", { name: "Test", exact: true }).click();
  await dialog.getByRole("status").getByText("It works.", { exact: false }).waitFor();
  await dialog.getByText(lead, { exact: true }).waitFor();
  assert.deepEqual(await dialog.locator(".read-unlisted li").allTextContents(), ["https://ci3.googleusercontent.com", "https://play.google.com"]);
  assert.equal(await dialog.locator(".read-unlisted").evaluate((el) => getComputedStyle(el).listStyleType), "none");
  await dialog.getByRole("button", { name: "Close", exact: true }).last().click();

  door.engine.failing.set("inbox.list", { reason: "incomplete", detail: "The page was not complete within 30000 ms." });
  dialog = await trying(page, door.address, "acc-gmail", "List inbox");
  await dialog.getByRole("button", { name: "Test", exact: true }).click();
  await dialog.getByRole("alert").waitFor();
  await dialog.getByText(lead, { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "Close", exact: true }).last().click();

  dialog = await trying(page, door.address, "acc-reddit", "List a feed");
  await dialog.getByRole("button", { name: "Test", exact: true }).click();
  await dialog.getByRole("status").getByText("It works.", { exact: false }).waitFor();
  assert.equal(await dialog.getByText(lead).count(), 0);
  assert.equal(await dialog.locator(".read-unlisted").count(), 0);
  assert.deepEqual(problems, []);
});
