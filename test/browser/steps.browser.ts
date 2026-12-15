import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { chromium, type Browser } from "playwright-core";
import type { Proposal, Task } from "../../src/lib/types.ts";
import { builtClient } from "../support/build.ts";
import { pairFromLink } from "../support/intro.ts";
import { testDir, until } from "../support/dir.ts";
import { Refusal } from "../stand-ins/connection-engine.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";
import { flowsOf } from "../../src/page/demo/tasks.ts";

const SOLID = "rgb(22, 26, 36)";
const real: { source: string; id: string; title: string; description: string; effect: string; input: Record<string, unknown> }[] =
  JSON.parse(readFileSync(new URL("../fixtures/operations.json", import.meta.url), "utf8"));
const outputs: { source: string; id: string; sample: Record<string, any> }[] = JSON.parse(readFileSync(new URL("../fixtures/read-outputs.json", import.meta.url), "utf8"));
const sample = (source: string, id: string) => structuredClone(outputs.find((o) => o.source === source && o.id === id)!.sample);

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function paired(t: TestContext) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const e = door.engine;
  e.packages.push(...["reddit", "gmail"].map((id) => ({ id, name: { reddit: "Reddit", gmail: "Gmail" }[id]!, kind: "signed-in" as const, category: id === "gmail" ? "mail" as const : "social" as const, settings: { type: "object", properties: {} }, operations: [] })));
  e.accounts.push(
    { id: "acc-reddit", source: "reddit", name: "u/annadv", settings: {}, addedAt: "2026-11-20T09:00:00.000Z" },
    { id: "acc-gmail", source: "gmail", name: "anna@gmail.test", settings: {}, addedAt: "2026-11-20T09:00:00.000Z" },
  );
  e.operations.push(...real.map((o) => ({ ...o, digest: `${o.source}-${o.id}`.padEnd(64, "0"), output: {}, switchedOn: [] })));
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, colorScheme: "dark" });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (err) => problems.push(err.message));
  await pairFromLink(page, door.pairingLink());
  return { door, page, problems };
}

const thanks: Task = {
  name: "invoice thanks", kind: "fixed run", accounts: ["acc-1"], when: "by hand",
  what: { steps: [
    { id: "inbox", account: "acc-1", operation: "inbox", input: {} },
    { id: "thanks", account: "acc-1", operation: "send", input: { to: { $item: "fromAddress" }, body: "Thank you, paid today." },
      each: { $from: "inbox", items: "items", limit: 3, where: { field: "subject", contains: "Invoice" } } },
  ] },
};

const reviews = (name: string, input = "query"): Task => ({
  name, kind: "one question", accounts: ["acc-gmail", "acc-reddit"], when: "by hand",
  what: { steps: [
    { id: "orders", account: "acc-gmail", operation: "inbox.list", input: {} },
    { id: "reviews", account: "acc-reddit", operation: "search.list", input: { [input]: { $item: "subject" } }, each: { $from: "orders", items: "items", limit: 3 } },
  ], prompt: "What does Reddit say about what I ordered?" },
});
const proposal = (id: number, task: Task): Proposal =>
  ({ id, change: "new", name: task.name, task, from: { task: "conversation 1", run: 3 }, at: Date.now(), changedFields: null, tile: null, flows: flowsOf(task) });

test("a task's steps are a chain of plain lines; its chained result shows each step under its line; a result kept with reads still shows; a run that waits for an approval says so and leads to it", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await paired(t);
  const inbox = sample("gmail", "inbox.list");
  inbox.items[0].subject = "Invoice November";
  inbox.items[1].subject = "Invoice October";
  door.tasks.add(thanks, {
    runs: [
      { id: 51, outcome: null, approvals: [{ id: "act-1", run: 51, account: "acc-1", operation: "send", expiresAt: Date.now() + 10 * 60_000, status: "pending", askedAt: Date.now(), statusAt: null }] },
      { id: 47, outcome: { kind: "done" }, startedAt: Date.now() - 86_400_000 },
    ],
    result: { run: 47, at: Date.now() - 86_400_000, markdown: "A fixed run of 2 steps:\n- Read the inbox on anna@webmail.test\n- Send an email on anna@webmail.test, 1 time, 1 skipped", json: {
      steps: { inbox, thanks: [{ item: inbox.items[0].id, output: null }] },
      skipped: { thanks: [{ item: inbox.items[1].id, reason: { kind: "action not done", action: "act-0", status: "denied" } }] },
    } },
  });
  door.tasks.add({ name: "old inbox", kind: "fixed run", accounts: ["acc-gmail"], when: "by hand", what: { steps: [{ id: "read1", account: "acc-gmail", operation: "inbox.list" }] } }, {
    result: { run: 9, at: Date.now() - 3_600_000, markdown: "A fixed run of 1 read:\n- List inbox on anna@gmail.test", json: { reads: [{ account: "acc-gmail", operation: "inbox.list", input: {}, output: sample("gmail", "inbox.list") }] } },
  });

  await page.goto(`${door.address}/#/tasks`);
  const row = page.locator(".yc-pg-main .s-row", { hasText: "invoice thanks" });
  await row.getByText("Waiting for your approval", { exact: true }).waitFor();
  assert.equal(await page.getByRole("region", { name: "Now" }).count(), 0, "the row says it; no Now sheet repeats it");
  await row.getByRole("link", { name: "Look at it" }).click();
  await until(() => new URL(page.url()).hash === "#/approvals/act-1");
  await page.getByRole("dialog", { name: "Approve this?" }).getByText("See you at ten.").waitFor();
  await page.getByRole("dialog", { name: "Approve this?" }).getByRole("button", { name: "Close" }).first().click();

  await page.goto(`${door.address}/#/tasks/invoice%20thanks`);
  const chain = page.getByRole("list", { name: "What it does, step by step" });
  await chain.getByText("Read the inbox on anna@webmail.test").waitFor();
  assert.deepEqual(await chain.locator(".step-what").allTextContents(), ["Read the inbox on anna@webmail.test", "Send an email on anna@webmail.test"]);
  assert.deepEqual(await chain.locator(".step-how").allTextContents(), ["For each of the first 3 items of step 1 whose subject has “Invoice”. With its from address as to, and body “Thank you, paid today.”."]);
  assert.equal(await chain.locator(".step-line").nth(1).getByText("Asks for your approval each time").count(), 1);
  assert.equal(await chain.locator(".step-line").first().getByText("Asks for your approval each time").count(), 0);
  assert.doesNotMatch((await chain.textContent())!, /\$from|\$item|\{|acc-1/, "no JSON, no reference, no id");
  const runs = page.locator("section", { has: page.getByRole("heading", { name: "Runs" }) });
  await runs.locator(".yc-sheet-row", { hasText: "Run 51" }).getByText("Waiting for your approval").waitFor();
  assert.equal(await runs.locator(".yc-sheet-row", { hasText: "Run 51" }).getByRole("link", { name: "Look at it" }).getAttribute("href"), "#/approvals/act-1");

  const latest = page.locator("section", { has: page.getByRole("heading", { name: "Latest result" }) });
  await latest.getByRole("heading", { name: "1. Read the inbox on anna@webmail.test" }).waitFor();
  await latest.getByRole("heading", { name: "2. Send an email on anna@webmail.test" }).waitFor();
  assert.equal(await latest.locator(".read-row").count(), 2, "the inbox, one row per mail");
  const item = latest.getByRole("region", { name: "Invoice November" });
  await item.getByText("Approved and done.").waitFor();
  await latest.getByText("1 of 2 skipped. You declined its action, so nothing was sent.").waitFor();
  assert.doesNotMatch((await latest.textContent())!, /act-0|19a4|\{|\$/, "no id, no JSON");

  await page.goto(`${door.address}/#/tasks/old%20inbox`);
  await latest.locator(".read-row").first().getByText("Boiler service on Thursday").waitFor();
  assert.deepEqual(problems, []);
});

test("in Dutch: a task's page speaks Dutch: its parts, its runs, its buttons and the dialog that edits it", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await paired(t);
  door.tasks.add(thanks, {
    runs: [
      { id: 51, outcome: null, approvals: [{ id: "act-1", run: 51, account: "acc-1", operation: "send", expiresAt: Date.now() + 10 * 60_000, status: "pending", askedAt: Date.now(), statusAt: null }] },
      { id: 47, outcome: { kind: "done" }, startedAt: Date.now() - 86_400_000 },
    ],
    result: { run: 47, at: Date.now() - 86_400_000, markdown: "A fixed run of 1 step:\n- Read the inbox on anna@webmail.test", json: { steps: { inbox: sample("gmail", "inbox.list") } } },
  });
  await page.evaluate(() => (localStorage.setItem("yourcanvas-language", "nl"), window.dispatchEvent(new Event("yourcanvas-language"))));
  await page.goto(`${door.address}/#/tasks/invoice%20thanks`);
  const main = page.locator(".yc-pg");
  assert.equal(await main.getAttribute("lang"), "nl", "read out as Dutch");
  for (const name of ["Deze taak", "Wat hij doet", "Laatste resultaat", "Verversingen", "Notities"]) await main.getByRole("heading", { name, exact: true }).waitFor();
  await main.getByText("Alleen met de hand.").waitFor();
  await main.getByText("Een taak met de hand draait alleen als jij hem start.").waitFor();
  await main.getByText("Van verversing 47, gisteren").waitFor();
  const run = main.locator(".yc-sheet-row", { hasText: "Verversing 51" });
  await run.getByText("Wacht op je goedkeuring").waitFor();
  await run.getByRole("link", { name: "Bekijken" }).waitFor();
  await main.getByText("Nog geen notities").waitFor();
  await main.getByRole("button", { name: "Verversing 47" }).click();
  await main.locator("pre.log").waitFor();
  assert.equal(await main.locator("pre.log").getAttribute("aria-label"), "Het logboek van verversing 47");
  const english = /Latest result|\bRuns\b|\bNotes\b|No run yet|No notes yet|This task|On its schedule|Accounts it may use|Run now|By you|On schedule|Look at it|\bEdit\b/;
  assert.doesNotMatch((await main.textContent())!, english);
  await main.getByRole("button", { name: "Bewerken" }).click();
  const dialog = page.getByRole("dialog", { name: "“invoice thanks” bewerken" });
  await dialog.getByText("De taak als tekst, voorlopig.", { exact: false }).waitFor();
  await dialog.getByRole("textbox", { name: "De taak" }).fill("{");
  await dialog.getByRole("button", { name: "Bewaren" }).click();
  await dialog.getByText("Dit is nog geen geldige JSON.", { exact: false }).waitFor();
  await dialog.getByRole("button", { name: "Sluiten" }).waitFor();
  await dialog.getByRole("button", { name: "Annuleren" }).click();
  assert.deepEqual(problems, []);
});

test("a task accepted after a try says its result came from the try, never a run it does not list; a result of its own run asks the log nothing", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await paired(t);
  const ask = (task: string): Task => ({ name: task, kind: "fixed run", accounts: ["acc-1"], when: "by hand", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox", input: {} }] } });
  door.tasks.add(ask("new mail"), { result: { run: 608, at: Date.now() - 3_600_000, markdown: "Three new mails." } });
  door.tasks.log({ id: 608, task: "task proposal 3", trigger: "person", outcome: { kind: "done" }, resultSet: true, startedAt: Date.now() - 3_600_000 });
  door.tasks.add(ask("mail digest"), { runs: [{ id: 47, outcome: { kind: "done" }, startedAt: Date.now() - 86_400_000, resultSet: true }], result: { run: 47, at: Date.now() - 86_400_000, markdown: "Two mails worth reading." } });
  door.tasks.add(ask("old digest"), { result: { run: 700, at: Date.now() - 86_400_000, markdown: "One mail worth reading." } });
  const main = page.locator(".yc-pg");
  const latest = page.locator("section", { has: page.getByRole("heading", { name: "Latest result" }) });

  let release!: () => void;
  const held = new Promise<void>((done) => (release = done));
  door.answers.before = async (command) => { if (command === "run.get") await held; };
  await page.goto(`${door.address}/#/tasks/new%20mail`);
  await latest.getByText("Three new mails.").waitFor();
  await main.getByText("No run yet").waitFor();
  await until(() => door.requests.includes("POST /assistant/run.get"));
  assert.equal(await latest.getByText(/^From run/).count(), 0, "no run the task does not list");
  release();
  door.answers.before = undefined;
  await latest.getByText("From your try, 1 hour ago").waitFor();
  assert.equal(await main.getByText("Run 608").count(), 0);
  door.answers.before = async (command) => { if (command === "run.get") throw new Refusal(404, "There is no run 608."); };
  const asked = door.requests.filter((r) => r === "POST /assistant/run.get").length;
  await main.getByRole("switch", { name: "On its schedule" }).click();
  await until(() => door.requests.filter((r) => r === "POST /assistant/run.get").length > asked);
  await page.waitForTimeout(300);
  await latest.getByText("From your try, 1 hour ago").waitFor();
  assert.equal(await latest.getByText(/^From run/).count(), 0);
  door.answers.before = undefined;

  const before = door.requests.length;
  await page.goto(`${door.address}/#/tasks/mail%20digest`);
  await latest.getByText("From run 47, yesterday").waitFor();
  assert.equal(door.requests.slice(before).filter((r) => r === "POST /assistant/run.get").length, 0, "no read of the log");

  door.answers.before = async (command) => { if (command === "run.get") throw new Refusal(404, "There is no run 700."); };
  await page.goto(`${door.address}/#/tasks/old%20digest`);
  await latest.getByText("From run 700, yesterday").waitFor();
  door.tasks.add(ask("old digest"), { result: { run: 701, at: Date.now() - 3_600_000, markdown: "Four mails worth reading." } });
  door.tasks.log({ id: 701, task: "task proposal 4", trigger: "person", outcome: { kind: "done" }, resultSet: true });
  let let_go!: () => void;
  const holding = new Promise<void>((done) => (let_go = done));
  door.answers.before = async (command) => { if (command === "run.list" || command === "run.get") await holding; };
  await main.getByRole("switch", { name: "On its schedule" }).click();
  await latest.getByText("Four mails worth reading.").waitFor();
  await page.waitForTimeout(300);
  assert.equal(await latest.getByText(/^From run/).count(), 0, "no number while run 701 is asked");
  let_go();
  door.answers.before = undefined;
  await latest.getByText("From your try, 1 hour ago").waitFor();

  await page.evaluate(() => (localStorage.setItem("yourcanvas-language", "nl"), window.dispatchEvent(new Event("yourcanvas-language"))));
  await page.goto(`${door.address}/#/tasks/new%20mail`);
  await main.getByText("Van je proef, 1 uur geleden").waitFor();
  assert.equal(await main.getByText(/Van verversing/).count(), 0);
  await main.getByText("Nog niet ververst").waitFor();
  assert.deepEqual(problems, []);
});

test("a task proposal with flows: a solid consent says each flow in a sentence; going back sends nothing; accepting sends them as shown; changed flows are shown again, never sent by itself; a try asks too, and leaves its action free to approve", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await paired(t);
  const p5 = proposal(5, reviews("reviews of what I order"));
  door.conversations.proposal(p5);
  door.conversations.proposal(proposal(6, reviews("reviews to try")));

  await page.goto(`${door.address}/#/approvals/tasks`);
  const row = page.locator("#approvals-tasks > div", { hasText: "reviews of what I order" });
  await row.getByText("Search posts on u/annadv").waitFor();
  await row.getByText("For each of the first 3 items of step 1. With its subject as query.").waitFor();

  await row.getByRole("button", { name: "Accept" }).click();
  const consent = page.getByRole("dialog", { name: "What goes from one site to another" });
  await consent.getByText("What your assistant reads on anna@gmail.test (the subject of each item in “List inbox”) is sent to Reddit (u/annadv) as the query for “Search posts”.").waitFor();
  assert.equal(await consent.evaluate((el) => getComputedStyle(el).backgroundColor), SOLID, "a consent is a trusted surface");
  await consent.getByRole("button", { name: "Go back" }).click();
  await until(async () => (await consent.count()) === 0);
  assert.deepEqual(door.conversations.decided, []);

  await row.getByRole("button", { name: "Accept" }).click();
  await consent.getByText("as the query for “Search posts”").waitFor();
  const changed = reviews("reviews of what I order", "subreddit");
  Object.assign(p5, { task: changed, flows: flowsOf(changed) });
  await consent.getByRole("button", { name: "Accept" }).click();
  await consent.getByText("The task changed since you looked. This is what it sends now.").waitFor();
  await consent.getByText("as the subreddit for “Search posts”").waitFor();
  assert.deepEqual(door.conversations.decided, [], "a refusal is not sent again by itself");
  await consent.getByRole("button", { name: "Accept" }).click();
  await until(() => door.conversations.decided.length === 1);
  assert.deepEqual(door.conversations.decided, [{ id: 5, how: "yes", flows: flowsOf(changed) }], "the flows exactly as shown");
  await until(async () => (await consent.count()) === 0);

  let release = () => {};
  door.conversations.holding = new Promise<void>((resolve) => (release = resolve));
  await page.locator("#approvals-tasks > div", { hasText: "reviews to try" }).getByRole("button", { name: "Try it" }).click();
  await consent.getByRole("button", { name: "Accept and try it" }).click();
  await until(async () => (await consent.count()) === 0);
  await page.getByRole("button", { name: "Trying…" }).waitFor();
  await page.getByRole("dialog", { name: "Approvals" }).getByRole("link", { name: /^Waiting for you/ }).click();
  await page.getByRole("button", { name: "Look at it" }).click();
  await page.getByRole("dialog", { name: "Approve this?" }).getByRole("button", { name: "Approve", exact: true }).click();
  await until(() => door.engine.actions[0]!.approvedBy !== null);
  await page.getByRole("button", { name: "Close", exact: true }).last().click();
  door.conversations.holding = undefined;
  release();
  await page.getByRole("dialog", { name: "How it went" }).getByText("It ran as proposed.").waitFor();
  assert.deepEqual(door.conversations.decided.at(-1), { id: 6, how: "run", flows: flowsOf(reviews("reviews to try")) });
  assert.deepEqual(problems, []);
});

test("in Dutch: a proposal's steps, the assistant that answers it, the consent's flows and a try's result speak Dutch; only the engine's own summary is marked English", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await paired(t);
  door.assistants.setDefault("codex");
  door.conversations.proposal(proposal(5, reviews("reviews of what I order")));
  door.conversations.proposal(proposal(6, { name: "my inbox", kind: "fixed run", accounts: ["acc-1"], when: "by hand", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox", input: {} }] } }));
  await page.evaluate(() => (localStorage.setItem("yourcanvas-language", "nl"), window.dispatchEvent(new Event("yourcanvas-language"))));
  await page.goto(`${door.address}/#/approvals/tasks`);
  const row = page.locator("#approvals-tasks > div", { hasText: "reviews of what I order" });
  const chain = row.getByRole("list", { name: "Wat hij doet, stap voor stap" });
  await chain.getByText("Search posts op u/annadv").waitFor();
  await chain.getByText("Daarna beantwoordt Codex", { exact: false }).waitFor();
  assert.deepEqual(await chain.locator(".step-how").allTextContents(), [
    "Voor elk van de eerste 3 items van stap 1. Met de subject ervan als query.",
    "Daarna beantwoordt Codex met wat de stappen lazen: “What does Reddit say about what I ordered?”",
  ]);
  assert.equal(await chain.locator("[lang]").count(), 0, "nothing in the chain is marked English");
  assert.doesNotMatch((await page.getByRole("dialog", { name: "Goedkeuringen" }).textContent())!, /[Ll]ezing/);

  await row.getByRole("button", { name: "Accepteren" }).click();
  const consent = page.getByRole("dialog", { name: "Wat er van de ene site naar de andere gaat" });
  await consent.getByText("Wat je assistent leest op anna@gmail.test (de subject van ieder item in “Je inbox bekijken”) gaat naar Reddit (u/annadv) als de query voor “Search posts”.").waitFor();
  assert.equal(await consent.locator("[lang]").count(), 0, "nothing in the consent is marked English");
  assert.equal(await consent.evaluate((el) => el.closest("[lang]")?.getAttribute("lang")), "nl", "nor what it is in");
  await consent.getByRole("button", { name: "Terug" }).click();
  await until(async () => (await consent.count()) === 0);

  const inbox = sample("gmail", "inbox.list");
  await page.route("**/assistant/proposal.run", async (route) => {
    const answer = await route.fetch();
    const body = await answer.json();
    const ran = body.data ?? body;
    ran.result = { ...ran.result, markdown: "A fixed run of 1 step:\n- Read the inbox on anna@webmail.test", json: { steps: { inbox: { items: [inbox.items[0], { ...inbox.items[1], unread: false }] } } } };
    await route.fulfill({ response: answer, json: body });
  });
  await page.locator("#approvals-tasks > div", { hasText: "my inbox" }).getByRole("button", { name: "Probeer het" }).click();
  const went = page.getByRole("dialog", { name: "Hoe het ging" });
  await went.getByRole("heading", { name: /^1\. .+ op anna@webmail\.test$/ }).waitFor();
  assert.equal(await went.locator("[lang]").count(), 0, "nothing in the result is marked English");
  assert.equal(await went.locator(".read-row").count(), 2);
  await went.locator(".read-row").nth(1).getByText("Ongelezen: nee").waitFor();
  assert.equal(await went.locator(".read-summary").textContent(), "Een vaste reeks van 1 stap.");
  assert.deepEqual(problems, []);
});

test("a task saved by hand: with new flows the consent first, then saved with them; an edit that keeps them is saved without asking; one without flows as before", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await paired(t);
  await page.goto(`${door.address}/#/tasks`);
  await page.getByRole("button", { name: "Add" }).click();
  const text = page.getByRole("textbox", { name: "The task" });
  assert.match(await text.inputValue(), /"steps"/, "a new task starts with steps");
  await text.fill(JSON.stringify(reviews("my reviews")));
  await page.getByRole("button", { name: "Save" }).click();
  const consent = page.getByRole("dialog", { name: "What goes from one site to another" });
  await consent.getByText("is sent to Reddit (u/annadv) as the query for “Search posts”").waitFor();
  assert.equal(door.tasks.saved.length, 0, "nothing saved before the consent");
  await consent.getByRole("button", { name: "Accept and save" }).click();
  await until(() => new URL(page.url()).hash === "#/tasks/my%20reviews");
  assert.deepEqual(door.tasks.saved.map((s) => [s.command, s.flows]), [["task.add", flowsOf(reviews("my reviews"))]]);

  await page.getByRole("button", { name: "Edit" }).click();
  await text.fill((await text.inputValue()).replace("What does Reddit say", "What do people say"));
  await page.getByRole("button", { name: "Save" }).click();
  await until(() => door.tasks.saved.length === 2);
  assert.deepEqual(door.tasks.saved[1]!.flows, flowsOf(reviews("my reviews")));

  await page.goto(`${door.address}/#/tasks`);
  await page.getByRole("button", { name: "Add" }).click();
  await text.fill(JSON.stringify(thanks));
  await page.getByRole("button", { name: "Save" }).click();
  await until(() => door.tasks.saved.length === 3);
  assert.deepEqual(door.tasks.saved[2], { command: "task.add", task: thanks });
  assert.deepEqual(problems, []);
});
