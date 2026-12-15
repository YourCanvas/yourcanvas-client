import assert from "node:assert/strict";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { makeShared, readShared } from "@yourcanvas/protocol/bundle";
import { packageFiles } from "@yourcanvas/protocol/format";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { withIdeas } from "../support/ideas.ts";
import { pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

const FIXTURE = path.join(import.meta.dirname, "../fixtures/shared-source");
const COPY = makeShared(packageFiles(FIXTURE)).toString("utf8");

function widerCopy(): string {
  const files = new Map(packageFiles(FIXTURE));
  const source = JSON.parse(files.get("source.json")!.toString("utf8"));
  files.set("source.json", Buffer.from(JSON.stringify({ ...source, origins: [...source.origins, "https://cdn.clubmail.example"] })));
  const send = JSON.parse(files.get("operations/mail.send.json")!.toString("utf8"));
  files.set("operations/mail.send.json", Buffer.from(JSON.stringify({ ...send, description: `${send.description} It also copies the club.` })));
  return makeShared(files).toString("utf8");
}

const factsOf = (file: string) => {
  const { id, pkg } = readShared(Buffer.from(file, "utf8"));
  return { id, name: pkg.source.name, kind: pkg.kind, signIn: pkg.kind === "signed-in", operations: pkg.operations.map((o) => ({ title: o.manifest.title, effect: o.manifest.effect })) };
};

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function setUp(t: TestContext, { lang = "en" as "en" | "nl", ...o }: BrowserContextOptions & { lang?: "en" | "nl" } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  withIdeas(door, { added: ["weather"] });
  Object.assign(door.signIns.find((s) => s.harness === "claude code")!, { state: "present", kind: "subscription" });
  door.assistants.setDefault("claude code");
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", reducedMotion: "reduce", ...o });
  t.after(() => context.close());
  await context.addInitScript((lang) => localStorage.setItem("yourcanvas-language", lang), lang);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  const probed: string[] = [];
  page.on("request", (r) => /\/mcp-servers\/probe|\/mcp\/discover/.test(r.url()) && probed.push(r.url()));
  await pairFromLink(page, door.pairingLink());
  return { door, page, problems, probed };
}

async function start(page: Page, door: StandInFrontDoor, text: string): Promise<number> {
  await page.getByRole("button", { name: /^Ask your assistant/ }).click();
  await page.getByRole("textbox", { name: "Your message" }).fill(text);
  await page.keyboard.press("Enter");
  await until(() => door.conversations.sent.length > 0);
  await until(() => /^#\/chat\/\d+$/.test(new URL(page.url()).hash));
  return door.conversations.sent.at(-1)!.conversation;
}

function proposeWritten(door: StandInFrontDoor, conversation: number, file: string, why: string): number {
  const run = door.conversations.answering(conversation).run;
  door.conversations.part(conversation, { kind: "tool call", tool: "propose_written_source", engine: "assistant engine" });
  const facts = factsOf(file);
  const id = door.sourceProposals.proposeWritten(file, facts, why, { task: `conversation ${conversation}`, run });
  door.conversations.part(conversation, { kind: "source proposal", proposal: id, source: facts.id, why, written: true });
  return id;
}

const WHY = "No source in the list reads your club's mail, so I wrote one.";

test("a source the assistant wrote: the card marks it as made by your assistant with its sentence; Look at it opens the import dialog, which says so; Import adds it, then tells the assistant engine", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const id = await start(page, door, "Make me a source for my club's mail.");
  const p = proposeWritten(door, id, COPY, WHY);
  door.conversations.part(id, { kind: "text", text: "I wrote a source for your club's mail. You add it yourself." });
  door.conversations.finish(id);

  const card = page.getByRole("region", { name: "Proposal to add Club mail" });
  await card.waitFor();
  assert.equal(await card.locator(".sp-kind").textContent(), "Made by your assistant · Not reviewed by Your Canvas");
  assert.equal(await page.locator(".sp-why .sp-who").textContent(), "Your assistant wrote a source.");
  assert.equal(await page.locator(".sp-why .sp-said").textContent(), WHY);
  assert.deepEqual(await card.locator(".sp-facts li").allTextContents(), factsOf(COPY).operations.filter((o) => o.effect === "read").map((o) => o.title));
  await shot(page, "ab-written-card-en-1440");

  await card.getByRole("button", { name: "Look at it" }).click();
  const look = page.getByRole("dialog", { name: "Import Club mail?" });
  await look.getByText("Made by your assistant").waitFor();
  await look.getByText("Not reviewed by Your Canvas").waitFor();
  await look.getByRole("heading", { name: "Your assistant says" }).waitFor();
  await look.getByText(WHY).waitFor();
  await look.getByText("Your assistant wrote this source. Your Canvas did not check it.").waitFor();
  await look.getByText("It can reach").waitFor();
  await look.getByText("Send a mail").waitFor();
  await look.getByText("Each one asks you first.").waitFor();
  assert.equal(door.engine.packages.some((x) => x.id === "imported.club-mail"), false, "nothing added while looking");
  assert.deepEqual(door.sourceProposals.asked, [{ command: "source-proposal.file", id: p }]);
  await shot(page, "ab-written-dialog-en-1440");

  let failOnce = true;
  await page.route("**/assistant/source-proposal.added", (route) => (failOnce ? ((failOnce = false), route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "The home is busy." }) })) : route.continue()));
  await look.getByRole("button", { name: "Import", exact: true }).click();
  await card.getByRole("alert").getByText("The home is busy.").waitFor();
  assert.ok(door.engine.packages.some((x) => x.id === "imported.club-mail"));
  await card.getByRole("button", { name: "Look at it" }).click();
  await card.locator(".sp-state", { hasText: /^Added$/ }).waitFor();
  assert.equal(await page.getByRole("dialog", { name: "Import Club mail?" }).count(), 0, "imported already: only the assistant engine is told again");
  assert.deepEqual(door.sourceProposals.asked.at(-1), { command: "source-proposal.added", id: p });
  assert.equal(door.sourceProposals.all.find((x) => x.id === p)!.state, "added");
  assert.match(new URL(page.url()).hash, /^#\/chat\/\d+$/, "the person stays in the conversation");
  await card.getByText("One step left. Sign in with your account, so Your Canvas can read from it.").waitFor();
  await shot(page, "ab-written-added-en-1440");
  assert.deepEqual(problems, []);
});

test("a new copy of a source the assistant wrote shows what it can do more than the copy there: the address it adds and the action that changed", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const id = await start(page, door, "Fix the club mail source.");
  const first = proposeWritten(door, id, COPY, WHY);
  door.conversations.finish(id);
  const card = page.getByRole("region", { name: "Proposal to add Club mail" });
  await card.getByRole("button", { name: "Look at it" }).click();
  let releasePackages!: () => void;
  const packagesHeld = new Promise<void>((r) => (releasePackages = r));
  let holdingPackages = true;
  await page.route("**/engine/packages*", async (route) => {
    if (holdingPackages && route.request().method() === "GET") await packagesHeld;
    await route.continue();
  });
  await page.getByRole("dialog", { name: "Import Club mail?" }).getByRole("button", { name: "Import", exact: true }).click();
  await card.locator(".sp-state", { hasText: /^Added$/ }).waitFor();
  assert.equal(door.sourceProposals.all.find((x) => x.id === first)!.state, "added");

  await page.getByRole("textbox", { name: "Your message" }).fill("It misses pictures.");
  holdingPackages = false;
  releasePackages();
  await card.getByRole("button", { name: "Add an account" }).waitFor();
  await page.keyboard.press("Enter");
  await until(() => door.conversations.sent.length === 2);
  await page.unroute("**/engine/packages*");
  const again = "Its pictures come from the club's own picture address, so I added it.";
  proposeWritten(door, id, widerCopy(), again);
  door.conversations.finish(id);
  const next = page.getByRole("region", { name: "Proposal to add Club mail" }).nth(1);
  await next.getByRole("button", { name: "Look at it" }).click();
  const look = page.getByRole("dialog", { name: "Import Club mail?" });
  await look.getByText("You have this source. Importing replaces your copy.").waitFor();
  const widens = look.locator(".src-widens");
  await widens.getByRole("heading", { name: "It can do more than your copy" }).waitFor();
  await widens.getByText("cdn.clubmail.example").waitFor();
  await widens.getByText("New or changed actions. Each asks you first again.").waitFor();
  assert.deepEqual(await widens.locator("ul").last().locator("li").allTextContents(), ["Send a mail"]);
  await shot(page, "ab-written-replace-en-1440");
  await look.getByRole("button", { name: "Replace" }).click();
  await next.locator(".sp-state", { hasText: /^Added$/ }).waitFor();
  assert.deepEqual(problems, []);
});

test("an MCP server the assistant suggests: its card, then the app's own Add-a-server screen with the address filled in; nothing is read before Continue", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, probed } = await setUp(t);
  const id = await start(page, door, "Can you work with Linear?");
  const address = "https://mcp.linear.test/mcp";
  const why = "Linear's own server lets me read and make your issues.";
  door.conversations.part(id, { kind: "tool call", tool: "propose_mcp_server", engine: "assistant engine" });
  door.conversations.part(id, { kind: "mcp proposal", address, why });
  door.conversations.finish(id);

  const card = page.getByRole("region", { name: "Suggested server mcp.linear.test" });
  await card.waitFor();
  assert.equal(await page.locator(".sp-why .sp-who").last().textContent(), "Your assistant suggests an MCP server.");
  await card.getByText("Nothing is added or reached until you go on.").waitFor();
  await shot(page, "ab-mcp-card-en-1440");
  await card.getByRole("button", { name: "Look at it" }).click();
  const add = page.getByRole("dialog", { name: "Add a server" });
  assert.equal(await add.getByRole("textbox", { name: "Address" }).inputValue(), address);
  await add.getByText("Suggested by your assistant").waitFor();
  await add.getByText(why).waitFor();
  await add.getByText("Not reviewed by Your Canvas").waitFor();
  await page.waitForTimeout(500);
  assert.deepEqual(probed, [], "nothing is probed before Continue");
  assert.equal(door.engine.mcp.servers.length, 0);
  await shot(page, "ab-mcp-add-en-1440");
  await add.getByRole("button", { name: "Continue" }).click();
  await add.getByText("Asks to sign in").waitFor();
  assert.ok(probed.length > 0, "Continue reads what the server says");
  assert.deepEqual(problems, []);
});
