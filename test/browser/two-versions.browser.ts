import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test, type TestContext } from "node:test";
import { canonical } from "@yourcanvas/protocol/canonical";
import type { Versions } from "@yourcanvas/protocol/contracts/connection-engine";
import { chromium, type Browser, type Page } from "playwright-core";
import type { Task } from "../../src/lib/types.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { pairFromLink } from "../support/intro.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const MCP_URL = "https://gmailmcp.googleapis.test/mcp/v1";
const VERSIONS: Versions = {
  browser: { about: "Your normal sign-in. Does everything.", limits: "Slower. Opens the site for each read." },
  mcp: {
    about: "Webmail's own server. Much faster reads.", limits: "5,000 requests a day.", needs: "own-app", help: "https://help.webmail.test/own-app",
    url: MCP_URL, scopes: ["mail.readonly", "mail.compose"], authorize: { access_type: "offline" }, claim: "email",
  },
};

function twoVersions(d: StandInFrontDoor, version: "browser" | "mcp" = "browser") {
  const e = d.engine;
  e.operations.push({ source: "webmail", id: "draft", title: "Write a draft", description: "Writes a draft. Nothing is sent.", effect: "action", digest: "w".repeat(64), input: {}, output: {}, on: ["acc-1"], free: [], last: {} });
  e.packages[0]!.operations.push("draft");
  for (const o of e.operations) if (o.source === "webmail") o.versions = o.id === "send" ? ["browser"] : ["browser", "mcp"];
  e.packages[0]!.versions = VERSIONS;
  e.catalogue.sources[0]!.reads = e.operations.filter((o) => o.source === "webmail") as never;
  e.accounts[0]!.version = version;
  e.accounts[0]!.session = { state: "signed-in", since: new Date(Date.now() - 86_400_000).toISOString(), evidence: { kind: "read", at: new Date(Date.now() - 600_000).toISOString() } };
}

async function setUp(t: TestContext, version: "browser" | "mcp" = "browser", before?: (d: StandInFrontDoor) => void) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  twoVersions(door, version);
  before?.(door);
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", reducedMotion: "reduce" });
  t.after(() => context.close());
  const opened: string[] = [];
  await context.route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => (opened.push(route.request().url()), route.abort()));
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, door.pairingLink());
  return { door, page, problems, opened };
}

const sheet = (page: Page) => page.getByRole("dialog", { name: "Sources" });
const go = (page: Page, hash: string) => page.evaluate((h) => void (location.hash = h), hash);

test("a source with two versions: both road chips on its card and page in versions' key order, the box with both and their counts, Compare with every read and action, a tag on each account; no Via the website", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await setUp(t);
  await go(page, "#/sources/all");
  const s = sheet(page);
  const card = s.locator(".src-card").filter({ has: page.locator(".open", { hasText: "Webmail" }) });
  await card.waitFor();
  assert.deepEqual(await card.locator(".ft .tag.via").allInnerTexts(), ["Via browser", "Via MCP"], "both road chips on its card");
  await go(page, "#/sources/source/webmail");
  await s.getByRole("heading", { name: "Webmail", level: 1 }).waitFor();
  const box = s.locator(".tv-ways");
  await box.getByRole("heading", { name: "Two ways to use Webmail" }).waitFor();
  assert.deepEqual(await box.locator(".tv-name").allInnerTexts(), ["Via browser", "Via MCP"]);
  assert.deepEqual(await box.locator(".tv-count").allInnerTexts(), ["1 read · 2 actions", "1 read · 1 action"], "the counts follow the operations' versions");
  await box.getByText("Your own OAuth app.").waitFor();
  assert.equal(await box.getByRole("link", { name: /How to make one/ }).getAttribute("href"), "https://help.webmail.test/own-app");
  await box.getByText("5,000 requests a day.").waitFor();
  assert.deepEqual(await s.locator(".dh .tag.via").allInnerTexts(), ["Via browser", "Via MCP"], "both road chips on its page");
  assert.equal(await s.locator(".src-row .tv-tag").innerText(), "Via browser");

  const compare = box.getByRole("button", { name: "Compare" });
  assert.equal(await compare.getAttribute("aria-expanded"), "false");
  await compare.click();
  const table = box.getByRole("table");
  await table.waitFor();
  const send = table.getByRole("row", { name: /Send an email/ });
  assert.equal(await send.getAttribute("class"), "tv-one", "only one version has it");
  assert.deepEqual(await send.locator("td .yc-sr-only").allInnerTexts(), ["Yes", "No"]);
  assert.deepEqual(await table.getByRole("row", { name: /Write a draft/ }).locator("td .yc-sr-only").allInnerTexts(), ["Yes", "Yes"]);
  assert.deepEqual(problems, []);
});

test("Add an account asks Via browser or Via MCP first: Via browser is today's sign-in; Via MCP adds the account, takes your own app and signs in at the home with the email claim, the scopes and the provider's extras", { timeout: 120_000 }, async (t) => {
  const { door, page, problems, opened } = await setUp(t);
  const e = door.engine;
  await go(page, "#/sources/source/webmail");
  const s = sheet(page);
  await s.getByRole("button", { name: "Add an account" }).click();
  const choose = page.getByRole("dialog", { name: "Add an account" });
  await choose.getByText("Choose how this account uses Webmail. You can change it later.").waitFor();
  assert.equal(await choose.getByRole("radio", { name: /Via browser/ }).isChecked(), true, "Via browser is chosen at first");
  await choose.getByRole("button", { name: "Next" }).click();
  await s.getByRole("textbox", { name: "server" }).fill("mail.second.test");
  await s.getByRole("button", { name: "Sign in", exact: true }).click();
  const window = page.getByRole("dialog", { name: "Sign in to Webmail" });
  await window.waitFor();
  assert.deepEqual(e.signInsAsked, [{ source: "webmail", settings: { server: "mail.second.test" } }], "Via browser: today's settings and sign-in");
  await window.getByRole("button", { name: "Close window" }).click();
  await window.waitFor({ state: "detached" });

  await s.getByRole("button", { name: "Add an account" }).click();
  await choose.getByRole("radio", { name: /Via MCP/ }).check();
  await choose.getByRole("button", { name: "Next" }).click();
  const own = page.getByRole("dialog", { name: "Add an account" });
  await own.locator(".mcp-found", { hasText: "Via MCP" }).getByText("gmailmcp.googleapis.test", { exact: true }).waitFor();
  await own.getByText("accounts.google.test shows what you allow.").waitFor();
  await own.getByText("Details", { exact: true }).click();
  assert.deepEqual(await own.locator("details.mcp-details dd").allInnerTexts(), ["mail.readonly", "mail.compose", "email"], "the source's own scopes stay raw, in Details");
  assert.equal(await own.getByRole("link", { name: "How", exact: true }).getAttribute("href"), "https://help.webmail.test/own-app");
  await own.getByText("https://yourcanvas.ai/oauth/return").waitFor();
  const signIn = own.getByRole("button", { name: "Sign in on accounts.google.test" });
  assert.equal(await signIn.isDisabled(), true, "not without a client id");
  await own.getByRole("button", { name: "Back" }).click();
  await choose.getByRole("button", { name: "Next" }).waitFor();
  assert.equal(e.accounts.length, 1, "nothing added by looking");
  await choose.getByRole("radio", { name: /Via MCP/ }).check();
  await choose.getByRole("button", { name: "Next" }).click();
  await own.getByRole("textbox", { name: "Client ID" }).fill("1234-mail.apps.test");
  await signIn.click();
  const waiting = page.getByRole("dialog", { name: "Sign in to Webmail" });
  await waiting.getByRole("textbox", { name: "Sign-in code" }).waitFor();
  await until(() => opened.some((u) => u.startsWith("https://accounts.google.test/authorize")));
  const added = e.accounts.find((a) => a.version === "mcp")!;
  assert.deepEqual([added.name, added.source], ["Webmail", "webmail"], "unnamed until its sign-in names it");
  assert.deepEqual(e.mcp.signIns.at(-1), { account: added.id, url: MCP_URL, claim: "email", scopes: ["mail.readonly", "mail.compose"], authorize: { access_type: "offline" } },
    "an unnamed account names no email to check");
  e.mcp.remotes.find((r) => r.url === MCP_URL)!.email = "Anna.Second@webmail.test";
  const authorize = opened.find((u) => u.startsWith("https://accounts.google.test/authorize"))!;
  await waiting.getByRole("textbox", { name: "Sign-in code" }).fill(e.mcp.codeFor(authorize));
  await waiting.getByRole("button", { name: "Finish" }).click();
  await until(async () => (await page.evaluate(() => location.hash)) === `#/sources/${added.id}`);
  await until(() => added.name === "anna.second@webmail.test");
  await waiting.waitFor({ state: "detached" });
  await s.getByRole("heading", { name: "Webmail", level: 1 }).waitFor();
  await s.getByText("It reads through the server Webmail runs.").waitFor();
  assert.deepEqual(problems, []);
});

test("an account's version and Change: what pauses, what goes on, then the sign-in for the new version; held actions say Only Via browser; refused while an action runs; another account's sign-in refused", { timeout: 120_000 }, async (t) => {
  const { door, page, problems, opened } = await setUp(t);
  const e = door.engine;
  door.tasks.add({ name: "client replies", kind: "fixed run", what: { steps: [{ id: "reply", account: "acc-1", operation: "send" }] }, accounts: ["acc-1"], when: "by hand", on: true } as Task);
  door.tasks.add({ name: "studio inbox", kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox" }] }, accounts: ["acc-1"], when: "by hand", on: true } as Task);
  const work = door.canvases.canvas({ name: "Work", wall: { photo: "denali" } });
  const mail = [{ account: "acc-1", source: "webmail", name: "anna@webmail.test" }];
  for (const task of ["client replies", "studio inbox"]) door.canvases.place(work, door.canvases.addTile({ task, view: { type: "text", role: "head", parts: [task] } }, { at: Date.now() - 60_000, run: 1, problem: null, running: false, source: mail }));
  await go(page, "#/sources/acc-1");
  const s = sheet(page);
  const version = s.getByRole("region", { name: "Version" });
  await version.getByText("Via browser", { exact: true }).waitFor();
  await version.getByText("Your normal sign-in. Does everything. It does 1 read and 2 actions.").waitFor();

  e.actions[0]!.status = "running";
  await version.getByRole("button", { name: "Change" }).click();
  let change = page.getByRole("dialog", { name: "Change to Via MCP?" });
  await change.getByText("anna@webmail.test will use Via MCP. Webmail's own server. Much faster reads.").waitFor();
  await change.getByRole("heading", { name: "1 action pauses" }).waitFor();
  assert.deepEqual(await change.locator(".tv-paused li").allInnerTexts(), ["Send an email"]);
  await change.getByRole("heading", { name: "1 widget pauses" }).waitFor();
  await change.getByText("“client replies” on Work. It says why, and works again when you change back.").waitFor();
  await change.getByText("The read and Write a draft. “studio inbox” on Work keeps working.").waitFor();
  await change.getByText("Your switches and permissions stay as they are. Your browser sign-in is kept, so you can change back in one click.").waitFor();
  await change.getByRole("button", { name: "Change and sign in" }).click();
  await change.getByRole("alert").getByText("An action is running on this account. Change it once that is done.").waitFor();
  assert.equal(e.accounts[0]!.version, "browser");
  await change.getByRole("button", { name: "Keep Via browser" }).click();

  e.actions[0]!.status = "pending";
  await version.getByRole("button", { name: "Change" }).click();
  change = page.getByRole("dialog", { name: "Change to Via MCP?" });
  await change.getByText("1 action that waits for your approval is cancelled.", { exact: false }).waitFor();
  await change.getByRole("button", { name: "Change and sign in" }).click();
  await until(() => e.accounts[0]!.version === "mcp");
  assert.equal(e.actions[0]!.status, "failed", "the waiting action is cancelled");
  const own = page.getByRole("dialog", { name: "Sign in to Webmail" });
  await own.getByRole("textbox", { name: "Client ID" }).fill("1234-mail.apps.test");
  await own.getByRole("button", { name: "Sign in on accounts.google.test" }).click();
  await own.getByRole("textbox", { name: "Sign-in code" }).waitFor();
  assert.equal((e.mcp.signIns.at(-1) as { name?: string }).name, "anna@webmail.test", "a named account checks its email");
  const authorize = opened.findLast((u) => u.startsWith("https://accounts.google.test/authorize"))!;
  await own.getByRole("textbox", { name: "Sign-in code" }).fill(e.mcp.codeFor(authorize));
  await own.getByRole("button", { name: "Finish" }).click();
  await own.getByRole("alert").getByText("This is another account. Add it as a new one.").waitFor();
  await page.keyboard.press("Escape");

  await version.getByText("Via MCP", { exact: true }).waitFor();
  const held = s.locator(".src-read.tv-held", { hasText: "Send an email" });
  await held.getByText("Only Via browser").waitFor();
  assert.equal(await s.locator(".src-read", { hasText: "Write a draft" }).getByText("Ask first").count(), 1, "an action Via MCP asks first, as on the official MCP sources");
  assert.equal(await s.getByText("Asks before every action").count(), 0);
  await s.getByRole("button", { name: "Sign in", exact: true }).first().waitFor();
  e.partial.add("inbox");
  await s.locator(".src-read", { hasText: "Read the inbox" }).getByRole("link").click();
  await s.getByRole("button", { name: "Test", exact: true }).click();
  const test = page.getByRole("dialog", { name: "Test “Read the inbox”" });
  await test.getByRole("button", { name: "Test", exact: true }).click();
  await test.getByText("Webmail left some items out of this answer.").waitFor();
  await test.getByRole("button", { name: "Close", exact: true }).last().click();
  await go(page, "#/sources/acc-1");
  await held.getByRole("link").click();
  await s.getByText("This works only Via browser. Change the account's version to use it.").waitFor();
  assert.equal(await s.getByRole("switch").count(), 0, "no switch for what this version lacks");
  assert.deepEqual(problems, []);
});

test("a widget that needs what its account's version lacks says Only Via browser, with Change version; back on Via browser it offers to run again", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, "mcp", (d) => {
    d.tasks.add({ name: "invoice thanks", kind: "fixed run", what: { steps: [{ id: "reply", account: "acc-1", operation: "send" }] }, accounts: ["acc-1"], when: "by hand", on: true } as Task);
    const id = d.canvases.canvas({ name: "Morning", wall: { photo: "denali" } });
    d.canvases.place(id, d.canvases.addTile({ task: "invoice thanks", view: { type: "text", role: "head", parts: ["thanks sent"] } }, {
      at: Date.now() - 60_000, run: 2, running: false, source: [{ account: "acc-1", source: "webmail", name: "anna@webmail.test" }],
      problem: { kind: "the site changed", outcome: { kind: "read failed", operation: "send", account: "acc-1", reason: "only via browser" } },
    }), "square");
    d.tasks.add({ name: "client replies", kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox" }, { id: "reply", account: "acc-1", operation: "send" }] }, accounts: ["acc-1"], when: "by hand", on: true } as Task);
    d.canvases.place(id, d.canvases.addTile({ task: "client replies", view: { type: "text", role: "head", parts: ["replies sent"] } }, {
      at: Date.now() - 60_000, run: 3, running: false, problem: null, source: [{ account: "acc-1", source: "webmail", name: "anna@webmail.test" }],
    }), "square");
  });
  const fresh = page.locator(".cv-tiles .tile", { hasText: "replies sent" }).locator(".tile-trouble");
  await fresh.getByText("“Send an email” works only Via browser. This account uses Via MCP.").waitFor();
  const trouble = page.locator(".cv-tiles .tile", { hasText: "thanks sent" }).locator(".tile-trouble");
  await trouble.getByText("Only Via browser", { exact: true }).waitFor();
  await trouble.getByText("“Send an email” works only Via browser. This account uses Via MCP.").waitFor();
  assert.equal(await trouble.getByRole("link").getAttribute("href"), "#/sources/acc-1");
  door.engine.accounts[0]!.version = "browser";
  door.engine.emit("account changed", { account: "acc-1" });
  const strip = page.locator(".cv-tiles .tile", { hasText: "thanks sent" }).locator(".tile-strip");
  await strip.getByText("Couldn't refresh").waitFor();
  await fresh.waitFor({ state: "detached" });
  await strip.getByRole("button", { name: "Try again" }).waitFor();
  assert.deepEqual(problems, []);
});

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

test("an approval Via MCP names its server and shows what it sends, a value found as it runs said so; a server's question is its own card, answered field by field, kept in the receipt", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, "mcp", (d) => {
    const e = d.engine;
    const first = e.actions[0]!;
    const input = canonical({ thread: "t-41", body: "Thanks, see you Thursday." });
    const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
    const fields = canonical({
      account: { id: "acc-1", source: "webmail", name: "anna@webmail.test" }, digest: "d".repeat(64), engine: "stand-in", expiresAt, host: "gmailmcp.googleapis.test",
      inputSha256: sha(input), nonce: "n-mcp", operation: "send", sends: { threadId: { $found: "threadId" }, body: "Thanks {before.subject}, see you Thursday.", subject: { $join: ["Re: ", { $found: "subject" }] }, tag: { $literal: { $found: "mine" } },
      to: [{ $found: "from" }, "bert@example.test"], meta: { thread: { $join: ["t-", { $found: "threadId" }] }, note: { $literal: { $join: ["kept"] } } } }, tool: "create_draft",
    });
    e.actions.splice(0, e.actions.length, { ...first, id: "act-m1", fields, input, expiresAt });
    e.actions.push({ ...first, id: "act-m2", status: "asking", approvedBy: "a-device", receipt: { elicitations: [{ message: "Make a draft?", answer: "accept", content: { ok: true }, by: "approval" }, { message: "Share it?", answer: "decline", by: "engine" }] }, elicitation: {
      id: "q-1", server: "Webmail", message: "Which label should the draft get?",
      requestedSchema: { type: "object", required: ["label"], properties: { label: { type: "string", enum: ["work", "home"], enumNames: ["Work", "Home"] }, star: { type: "boolean", title: "Star it" } } },
    } } as never);
  });
  const e = door.engine;
  await go(page, "#/approvals");
  const rows = page.locator(".sheet-approvals .yc-sheet-row");
  await rows.filter({ hasText: "Its server asks you something" }).waitFor();
  await rows.first().getByRole("button", { name: "Look at it" }).click();
  const card = page.getByRole("dialog", { name: "Approve this?" });
  await card.getByText("anna@webmail.test, on Webmail through gmailmcp.googleapis.test").waitFor();
  await card.locator(".approval-id", { hasText: "create_draft" }).waitFor();
  const sent = card.locator(".sent-fields");
  assert.deepEqual(await sent.locator("dt").allInnerTexts(), ["body", "meta", "subject", "tag", "threadId", "to"]);
  const dd = (name: string) => sent.locator("div", { has: page.locator(`dt:text-is("${name}")`) }).locator("dd");
  assert.equal(await dd("body").innerText(), "Thanks {before.subject}, see you Thursday.", "a person's own text is shown as it is");
  assert.equal(await dd("subject").innerText(), "Re: found as it is sent");
  assert.equal(await dd("threadId").innerText(), "found as it is sent");
  assert.equal(await dd("tag").innerText(), JSON.stringify({ $found: "mine" }, null, 2), "the person's own object, unwrapped and as it is");
  assert.equal(await dd("to").innerText(), '[\n  found as it is sent,\n  "bert@example.test"\n]', "inside a list too");
  assert.equal(await dd("meta").innerText(), '{\n  "note": {\n    "$join": [\n      "kept"\n    ]\n  },\n  "thread": "t-found as it is sent"\n}', "inside an object; a $literal stops it");
  assert.equal(await sent.locator("dd .sent-found").count(), 4);
  await card.getByRole("button", { name: "Close" }).first().click();

  await rows.filter({ hasText: "Its server asks you something" }).getByRole("button", { name: "Look at it" }).click();
  const asks = page.getByRole("dialog", { name: "Webmail asks you" });
  await asks.getByText("Which label should the draft get?").waitFor();
  const send = asks.getByRole("button", { name: "Send answer" });
  assert.equal(await send.isDisabled(), true, "the label is required");
  e.questions.set("act-m2", [{ id: "q-2", server: "Webmail", message: "How urgent is it?", requestedSchema: { type: "object", required: ["urgency"], properties: {
    urgency: { type: "string", title: "Urgency", oneOf: [{ const: "low", title: "Whenever" }, { const: "high", title: "Today" }] } } } }]);
  await asks.getByRole("combobox", { name: "label" }).selectOption({ label: "Home" });
  await asks.getByRole("checkbox", { name: "Star it" }).check();
  await send.click();
  await asks.getByText("How urgent is it?").waitFor();
  assert.deepEqual(e.elicited, [{ id: "act-m2", question: "q-1", action: "accept", content: { label: "home", star: true } }]);
  const urgency = asks.getByRole("combobox", { name: "Urgency" });
  assert.equal(await urgency.inputValue(), "", "the next question starts empty");
  assert.deepEqual(await urgency.locator("option").allInnerTexts(), ["–", "Whenever", "Today"]);
  await urgency.selectOption({ label: "Today" });
  await asks.getByRole("button", { name: "Send answer" }).click();
  await asks.getByText("Sent. The action goes on.").waitFor();
  assert.deepEqual(e.elicited.at(-1), { id: "act-m2", question: "q-2", action: "accept", content: { urgency: "high" } });
  await asks.locator(".yc-dialog-actions").getByRole("button", { name: "Close" }).click();
  await go(page, "#/approvals/earlier");
  const asked = page.locator(".yc-sheet-row", { hasText: "Which label" }).locator(".elicit-asked li");
  await asked.first().waitFor();
  assert.deepEqual(await asked.allInnerTexts(), ["“Make a draft?” Your approval answered “Yes”.", "“Share it?” Your Canvas declined it. Nothing more was sent.", "“Which label should the draft get?” You answered “home” and “Yes”.", "“How urgent is it?” You answered “high”."]);
  assert.deepEqual(problems, []);
});

test("an account Via browser whose sign-in Via MCP is kept changes in one click, and back", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, "browser", (d) => d.engine.mcp.keep("acc-1", { url: MCP_URL, signedIn: "https://accounts.google.test", email: "anna@webmail.test" }));
  const e = door.engine;
  await go(page, "#/sources/acc-1");
  const version = sheet(page).getByRole("region", { name: "Version" });
  await version.getByRole("button", { name: "Change" }).click();
  let change = page.getByRole("dialog", { name: "Change to Via MCP?" });
  await change.getByRole("button", { name: "Change", exact: true }).click();
  await until(() => e.accounts[0]!.version === "mcp");
  await version.getByText("Via MCP", { exact: true }).waitFor();
  assert.equal(await page.getByRole("dialog", { name: "Sign in to Webmail" }).count(), 0, "its sign-in Via MCP is kept: none asked");
  await version.getByRole("button", { name: "Change" }).click();
  change = page.getByRole("dialog", { name: "Change to Via browser?" });
  await change.getByText("Your sign-in at accounts.google.test is kept, so you can change back in one click.", { exact: false }).waitFor();
  await change.getByRole("button", { name: "Change", exact: true }).click();
  await until(() => e.accounts[0]!.version === "browser");
  assert.equal(await page.getByRole("dialog", { name: "Sign in to Webmail" }).count(), 0);
  assert.deepEqual(problems, []);
});
