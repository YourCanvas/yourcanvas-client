import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import type { Task } from "../../src/lib/types.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { pairFromLink, settled } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { withIdeas } from "../support/ideas.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const WEBMAIL = "Webmail (anna@webmail.test)";

async function setUp(t: TestContext, o: BrowserContextOptions = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  withIdeas(door);
  Object.assign(door.signIns.find((s) => s.harness === "claude code")!, { state: "present", kind: "subscription" });
  door.assistants.setDefault("claude code");
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", acceptDownloads: true, ...o });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, door.pairingLink());
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor({ state: "attached" });
  return { door, page, problems };
}

const listed = (door: StandInFrontDoor) => (door.memory.handle("memory.list", {})![1] as { facts: { text: string; pinned: boolean; from: string }[]; uses: Record<string, Record<string, boolean>> });
const conversation = (door: StandInFrontDoor, title: string) =>
  (door.conversations.handle("conversation.start", { harness: "claude code", title }) as [number, { conversation: { id: number } }])[1].conversation.id;
const go = (page: Page, hash: string) => page.evaluate((h) => void (location.hash = h), hash);
const settings = (page: Page) => page.getByRole("dialog", { name: "Settings" });
const rail = (page: Page) => settings(page).getByRole("navigation", { name: "Settings" });

test("Settings › Instructions & Memory: a suggestion waiting counts on the part's icon and is answered there; the instructions, who reads them, and every fact's pin, edit, forget, add, export and clear", { timeout: 120_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.memory.seed({ instructions: "Answer in Dutch.", facts: [
    { text: "Joris picks Noor up on Tuesday.", scope: "everywhere", at: Date.now() - 60_000 },
    { text: "Invoices go to the label Receipts.", scope: { account: "acc-1" }, at: Date.now() - 120_000, from: "accepted" },
  ] });
  door.memory.propose(conversation(door, "Mondays at Kade"), { changes: [{ add: "Kade sends its kick-off notes on Mondays.", scope: { account: "acc-1" } }] });

  await go(page, "#/settings/general");
  const part = rail(page).getByRole("link", { name: /^Instructions & Memory\s*, 1 suggestion waiting$/ });
  assert.equal(await part.locator(".menu-count").textContent(), "1", "the count on the part's icon");
  await part.click();
  await settings(page).getByRole("heading", { level: 1, name: "Instructions & Memory" }).waitFor();
  const width = () => settings(page).locator(".srail").evaluate((el) => el.getBoundingClientRect().width);
  await settled(page);
  const withCount = await width();
  await shot(page, "memory-part");

  const card = settings(page).getByRole("group", { name: "Add to your memory" });
  await card.getByText("From your chat “Mondays at Kade”. Just now.", { exact: true }).waitFor();
  await card.getByText(`Your assistant only uses this when working with ${WEBMAIL}.`, { exact: true }).waitFor();
  await card.getByRole("button", { name: "Accept", exact: true }).click();
  await until(async () => (await card.count()) === 0);
  await settings(page).getByText("Pending suggestions").waitFor({ state: "detached" });
  await until(async () => (await rail(page).getByRole("link", { name: "Instructions & Memory", exact: true }).count()) === 1);
  assert.equal(await width(), withCount, "the count changes nothing in the list's width");
  const facts = settings(page).locator(".mem-fact");
  await facts.filter({ hasText: "Kade sends its kick-off notes on Mondays." }).getByText(`When using ${WEBMAIL} · You accepted this`).waitFor();
  await facts.filter({ hasText: "Joris picks Noor up on Tuesday." }).getByText("In any chat or task · You added this").waitFor();

  const text = settings(page).getByRole("textbox", { name: "Your instructions" });
  assert.equal(await text.inputValue(), "Answer in Dutch.");
  const save = settings(page).getByRole("button", { name: "Save", exact: true });
  assert.equal(await save.isDisabled(), true, "nothing to save yet");
  await text.fill("Answer in Dutch.\nKeep it short.");
  await save.click();
  await settings(page).getByRole("status").getByText("Saved.").waitFor();
  assert.equal(door.memory.instructions, "Answer in Dutch.\nKeep it short.");
  await text.fill("My password is hunter2");
  await save.click();
  await settings(page).getByRole("alert").getByText("This looks like a password, a key or a code. Your instructions and memory never keep those.").waitFor();
  assert.equal(door.memory.instructions, "Answer in Dutch.\nKeep it short.");
  await text.fill("Answer in Dutch.\nKeep it very short.");
  door.memory.handle("instructions.set", { text: "Answer in Dutch, from the phone.", base: "Answer in Dutch.\nKeep it short." });
  await page.waitForTimeout(300);
  assert.equal(await text.inputValue(), "Answer in Dutch.\nKeep it very short.", "a refresh keeps what is being typed");
  await save.click();
  await settings(page).getByRole("alert").getByText("Your instructions changed in the meantime. Start again from the text as it is now.").waitFor();
  await until(async () => (await text.inputValue()) === "Answer in Dutch, from the phone.");
  assert.equal(door.memory.instructions, "Answer in Dutch, from the phone.", "the newer text is never overwritten unseen");

  const once = settings(page).getByRole("switch", { name: "Memory, Tasks your AI works through" });
  assert.equal(await once.getAttribute("aria-checked"), "true", "on by default");
  await once.click();
  await until(() => listed(door).uses.memory!.agentRun === false);
  await until(async () => (await once.getAttribute("aria-checked")) === "false");
  assert.equal(listed(door).uses.instructions!.agentRun, true, "only the switch flipped");

  const joris = facts.filter({ hasText: "Joris picks Noor up on Tuesday." });
  await joris.getByRole("button", { name: "Pin" }).click();
  await until(() => listed(door).facts.find((f) => f.text.startsWith("Joris"))?.pinned === true);
  await until(async () => (await facts.first().textContent())?.startsWith("Joris") ?? false);
  await settings(page).getByRole("button", { name: "Unpin" }).waitFor();
  await joris.getByRole("button", { name: "Edit" }).click();
  const form = settings(page).locator(".mem-form");
  await form.getByRole("textbox", { name: "The fact" }).fill("Joris picks Noor up on Tuesday and Thursday.");
  await form.getByRole("combobox", { name: "Your assistant uses it" }).selectOption({ label: WEBMAIL });
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await facts.filter({ hasText: "Joris picks Noor up on Tuesday and Thursday." }).getByText(`When using ${WEBMAIL} · You added this`).waitFor();
  await facts.filter({ hasText: "Invoices go to the label Receipts." }).getByRole("button", { name: "Forget" }).click();
  await until(async () => (await facts.filter({ hasText: "Invoices go to the label Receipts." }).count()) === 0);

  await settings(page).getByRole("button", { name: "Add a fact" }).click();
  await form.getByRole("textbox", { name: "The fact" }).fill("PIN: 4821");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await form.getByRole("alert").getByText("This looks like a password, a key or a code. Your instructions and memory never keep those.").waitFor();
  await form.getByRole("textbox", { name: "The fact" }).fill("Pays invoices in the bank app.");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await facts.filter({ hasText: "Pays invoices in the bank app." }).getByText("In any chat or task · You added this").waitFor();
  await settings(page).getByText("3 facts", { exact: true }).waitFor();

  const [download] = await Promise.all([page.waitForEvent("download"), settings(page).getByRole("button", { name: "Export" }).click()]);
  assert.match(download.suggestedFilename(), /^Your Canvas memory \d{4}-\d\d-\d\d\.json$/);
  const file = JSON.parse(readFileSync((await download.path())!, "utf8"));
  assert.equal(file.instructions, "Answer in Dutch, from the phone.");
  assert.equal(file.facts.length, 3);

  await settings(page).getByRole("button", { name: "Clear all" }).click();
  const ask = page.getByRole("dialog", { name: "Clear your memory?" });
  await ask.getByText("Your assistant forgets all 3 facts. Your instructions stay.").waitFor();
  await ask.getByRole("button", { name: "Clear all" }).click();
  await settings(page).getByText("Nothing kept yet. Add a fact, or ask your assistant to remember something.").waitFor();
  assert.equal(door.memory.instructions, "Answer in Dutch, from the phone.", "the instructions stay");
  assert.deepEqual(problems, []);
});

test("in the chat: remembered at once with Undo; a memory card and an instructions card, only Accept applies them; an out-of-date one only offers Dismiss; a task's card says what it reads when it chose for itself", { timeout: 120_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const talks = door.conversations;
  door.memory.seed({ instructions: "Answer in Dutch.\nMy team is Sanne, Bram and Roy." });
  await page.getByRole("button", { name: /^Ask your assistant/ }).click();
  await page.getByRole("textbox", { name: "Your message" }).fill("Remember that I like short answers.");
  await page.keyboard.press("Enter");
  await until(() => new URL(page.url()).hash === "#/chat/1");

  talks.part(1, { kind: "text", text: "Noted. I keep my answers short from now on." });
  talks.part(1, door.memory.remember(1, "Prefers short answers."));
  const kept = page.getByRole("group", { name: "Saved to your memory." });
  await kept.getByText("Prefers short answers.").waitFor();
  await shot(page, "memory-kept");
  await kept.getByRole("button", { name: "Undo" }).click();
  await page.getByText("Not kept.", { exact: true }).waitFor();
  assert.equal(listed(door).facts.length, 0);

  talks.part(1, door.memory.propose(1, { changes: [{ add: "Invoices go to the label Receipts.", scope: { account: "acc-1" } }] }));
  const memoryCard = page.getByRole("group", { name: "Add to your memory" });
  await memoryCard.getByText(`Your assistant only uses this when working with ${WEBMAIL}.`, { exact: true }).waitFor();
  assert.equal(await memoryCard.getByText("Nothing changes unless you accept it.").count(), 1);
  await shot(page, "memory-card");
  await memoryCard.getByRole("button", { name: "Accept", exact: true }).click();
  await page.getByText("Saved to your memory.", { exact: true }).waitFor();
  assert.deepEqual(listed(door).facts.map((f) => [f.text, f.from]), [["Invoices go to the label Receipts.", "accepted"]]);

  talks.part(1, door.memory.propose(1, { text: "Answer in Dutch.\nMy team is Sanne, Roy and Lotte." }));
  const words = page.getByRole("group", { name: "Change your instructions" });
  await words.locator(".mem-out").getByText("My team is Sanne, Bram and Roy.").waitFor();
  await words.locator(".mem-in").getByText("My team is Sanne, Roy and Lotte.").waitFor();
  assert.deepEqual(await words.locator(".mem-diff li").allTextContents(), ["Answer in Dutch.", "−Removed, My team is Sanne, Bram and Roy.", "+Added, My team is Sanne, Roy and Lotte."]);
  door.memory.handle("instructions.set", { text: "Answer in English.\nMy team is Sanne, Bram and Roy.", base: "Answer in Dutch.\nMy team is Sanne, Bram and Roy." });
  await words.getByText("Out of date. Your instructions changed since this was suggested. Ask again in the chat if you still want it.").waitFor();
  assert.equal(await words.getByRole("button", { name: "Accept" }).count(), 0, "only Dismiss");
  await words.getByRole("button", { name: "Dismiss" }).click();
  await page.getByText("Declined. Nothing changed.", { exact: true }).waitFor();
  assert.equal(door.memory.instructions, "Answer in English.\nMy team is Sanne, Bram and Roy.");

  const task = (personal?: Task["personal"]): Task => ({ name: "morning summary", kind: "one question", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox", input: {} }], prompt: "Sum it up." },
    accounts: ["acc-1"], when: "by hand", ...(personal ? { personal } : {}) });
  talks.proposal({ id: 21, change: "new", name: "morning summary", from: { task: "conversation 1", run: talks.answering(1).run }, at: Date.now(), changedFields: null, tile: null, flows: [], task: task({ memory: false }) });
  talks.part(1, { kind: "proposal", proposal: 21 });
  const offer = page.getByRole("region", { name: "A new task, “morning summary”" });
  await offer.getByText("Uses your instructions. Not your memory.", { exact: true }).waitFor();
  await shot(page, "memory-task-card");
  talks.proposal({ id: 22, change: "new", name: "evening summary", from: { task: "conversation 1", run: talks.answering(1).run }, at: Date.now(), changedFields: null, tile: null, flows: [], task: { ...task({ memory: true }), name: "evening summary" } });
  talks.part(1, { kind: "proposal", proposal: 22 });
  const same = page.getByRole("region", { name: "A new task, “evening summary”" });
  await same.getByRole("button", { name: "Accept", exact: true }).waitFor();
  assert.equal(await same.getByText(/^Uses /).count(), 0, "the same as the default: no line");
  talks.finish(1);
  assert.deepEqual(problems, []);
});

test("a task that uses AI chooses for itself on its page: Default follows Instructions & Memory, On and Off over it; a task without AI has no such choice", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.tasks.add({ name: "morning", kind: "one question", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox", input: {} }], prompt: "What is new?" }, accounts: ["acc-1"], when: "by hand", on: true } as Task);
  door.tasks.add({ name: "list", kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox", input: {} }] }, accounts: ["acc-1"], when: "by hand", on: true } as Task);
  await go(page, "#/tasks/morning");
  const box = settings(page).getByRole("region", { name: "Instructions and memory" });
  await box.getByText("Default. On, as set in Instructions & Memory.").first().waitFor();
  await shot(page, "memory-task-box");
  await box.getByRole("radiogroup", { name: "Your memory" }).getByRole("radio", { name: "Off" }).check();
  await until(() => JSON.stringify((door.tasks.tasks.get("morning") as Task).personal) === JSON.stringify({ memory: false }));
  await box.getByText("Off for this task, whatever the default.").waitFor();
  await box.getByRole("radiogroup", { name: "Your memory" }).getByRole("radio", { name: "Default" }).check();
  await until(() => (door.tasks.tasks.get("morning") as Task).personal === undefined);
  const edited = door.tasks.tasks.get("morning") as Task;
  door.tasks.handle("task.edit", { task: { ...edited, personal: { instructions: false } } });
  door.assistantEvent({ id: "run finished:999", type: "run finished", at: Date.now(), data: { run: 999, task: "morning", outcome: { kind: "done" } } });
  await box.getByText("Off for this task, whatever the default.").waitFor();
  assert.equal(await box.getByRole("radiogroup", { name: "Your memory" }).getByRole("radio", { name: "On" }).isDisabled(), false, "a change made elsewhere leaves the choices free");
  await go(page, "#/tasks/list");
  await settings(page).getByRole("heading", { level: 1, name: "list" }).waitFor();
  assert.equal(await settings(page).getByRole("region", { name: "Instructions and memory" }).count(), 0, "a fixed run reads neither");
  assert.deepEqual(problems, []);
});

test("on a phone: Settings' list in its three groups with the count on the part's icon; the part with its suggestions first, full width", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  door.memory.seed({ facts: [{ text: "Joris picks Noor up on Tuesday.", scope: "everywhere", at: Date.now() }] });
  door.memory.propose(conversation(door, "Bram left the team"), { text: "My team is Sanne, Roy and Lotte." });
  await go(page, "#/settings");
  await rail(page).getByRole("link", { name: /^Instructions & Memory\s*, 1 suggestion waiting$/ }).waitFor();
  assert.deepEqual(await settings(page).locator(".srail .s-ghead").allTextContents(), ["App", "Assistant", "Home & account"]);
  const rows = await rail(page).getByRole("link").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width)));
  assert.equal(new Set(rows).size, 1, `every row as wide: ${rows}`);
  await shot(page, "memory-phone-list");
  await rail(page).getByRole("link", { name: /^Instructions & Memory/ }).click();
  const card = settings(page).getByRole("group", { name: "Change your instructions" });
  await card.waitFor();
  const [cardWidth, view] = await Promise.all([card.evaluate((el) => el.getBoundingClientRect().width), settings(page).locator(".smain .view").evaluate((el) => el.getBoundingClientRect().width)]);
  assert.ok(cardWidth > view - 40, `the card fills the part: ${cardWidth} of ${view}`);
  await shot(page, "memory-phone-part");
  assert.deepEqual(problems, []);
});

test("editing a fact scoped to a removed account sends no scope, an older home without uses hides PersonalBox, and a shared error shows once", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.memory.seed({ facts: [{ text: "Old work note.", scope: { account: "acc-gone" }, at: Date.now() - 60_000 }] });
  await go(page, "#/settings/memory");
  await settings(page).getByText("Old work note.").waitFor();
  await settings(page).getByRole("button", { name: "Edit" }).click();
  await settings(page).getByRole("textbox", { name: "Fact" }).fill("Updated work note.");
  await settings(page).getByRole("listitem").getByRole("button", { name: "Save", exact: true }).click();
  await until(() => door.assistantCalls.some((c) => c.name === "memory.edit"));
  const edit = door.assistantCalls.find((c) => c.name === "memory.edit")!;
  assert.equal(edit.input.text, "Updated work note.");
  assert.equal("scope" in edit.input, false, "unchanged removed-account scope is omitted");

  door.tasks.add({ name: "morning", kind: "one question", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox", input: {} }], prompt: "What is new?" }, accounts: ["acc-1"], when: "by hand", on: true } as Task);
  await page.route("**/assistant/instructions.get", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ text: "", at: null }) }),
  );
  await go(page, "#/tasks/morning");
  await settings(page).getByRole("heading", { level: 1, name: "morning" }).waitFor();
  assert.equal(await settings(page).getByRole("region", { name: "Instructions and memory" }).count(), 0, "hidden on older home without uses");

  await page.unroute("**/assistant/instructions.get");
  const offline = (route: Parameters<Parameters<Page["route"]>[1]>[0]) =>
    route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ code: "engine unreachable", engine: "assistant engine", kind: "unavailable" }) });
  await page.route("**/assistant/memory.list", offline);
  await page.route("**/assistant/instructions.get", offline);
  await go(page, "#/settings/memory");
  const alerts = settings(page).getByRole("alert");
  await alerts.first().waitFor();
  assert.equal(await alerts.count(), 1, "identical list/read error shown once");
  await page.unroute("**/assistant/memory.list");
  await page.unroute("**/assistant/instructions.get");
  assert.deepEqual(problems, []);
});

test("PersonalBox clears its busy state when another device changes task.personal before task.reload returns", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.tasks.add({ name: "morning", kind: "one question", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox", input: {} }], prompt: "What is new?" }, accounts: ["acc-1"], when: "by hand", on: true } as Task);
  await go(page, "#/tasks/morning");
  const box = settings(page).getByRole("region", { name: "Instructions and memory" });
  await box.waitFor();
  const group = box.getByRole("radiogroup", { name: "Instructions" });
  const off = group.getByRole("radio", { name: "Off" });
  const on = group.getByRole("radio", { name: "On" });

  let edited = false;
  await page.route("**/assistant/task.edit", async (route) => {
    const response = await route.fetch();
    const body = await response.text();
    door.tasks.tasks.get("morning")!.personal = { instructions: false };
    edited = true;
    await route.fulfill({ response, body });
  });
  await on.click({ force: true });
  await until(() => edited);
  await until(async () => await off.isChecked());
  await until(async () => !(await off.isDisabled()), 3_000);
  assert.equal(await on.isDisabled(), false, "PersonalBox is no longer stuck busy");
  assert.deepEqual(problems, []);
});

test("PersonalBox stays busy after an unrelated refresh during a pending edit until the post-edit reload settles", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  door.tasks.add({ name: "morning", kind: "one question", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox", input: {} }], prompt: "What is new?" }, accounts: ["acc-1"], when: "by hand", on: true } as Task);
  await go(page, "#/tasks/morning");
  const box = settings(page).getByRole("region", { name: "Instructions and memory" });
  await box.waitFor();
  const instrOn = box.getByRole("radiogroup", { name: "Instructions" }).getByRole("radio", { name: "On" });
  const memOn = box.getByRole("radiogroup", { name: "Memory" }).getByRole("radio", { name: "On" });

  let holdEdit = true;
  let releaseEdit!: () => void;
  const editGate = new Promise<void>((r) => (releaseEdit = r));
  let editStarted = false;
  await page.route("**/assistant/task.edit", async (route) => {
    if (holdEdit) {
      holdEdit = false;
      editStarted = true;
      await editGate;
    }
    await route.continue();
  });

  let taskGets = 0;
  let holdPostSaveGet = false;
  let releasePostSaveGet!: () => void;
  const postSaveGetGate = new Promise<void>((r) => (releasePostSaveGet = r));
  let postSaveGetStarted = false;
  await page.route("**/assistant/task.get", async (route) => {
    taskGets++;
    if (holdPostSaveGet) {
      postSaveGetStarted = true;
      await postSaveGetGate;
    }
    await route.continue();
  });

  await instrOn.click({ force: true });
  await until(() => editStarted);
  const getsBefore = taskGets;
  door.endAssistantStreams();
  await until(() => taskGets > getsBefore, 10_000);
  await page.waitForTimeout(150);

  holdPostSaveGet = true;
  releaseEdit();
  await until(() => postSaveGetStarted, 10_000);
  await page.waitForTimeout(150);
  assert.equal(await memOn.isDisabled(), true, "controls stay busy until post-edit reload settles");

  holdPostSaveGet = false;
  releasePostSaveGet();
  await until(async () => await instrOn.isChecked());
  await until(async () => !(await memOn.isDisabled()), 3_000);

  await memOn.click({ force: true });
  await until(() => door.tasks.saved.length >= 2);
  await until(async () => !(await memOn.isDisabled()), 3_000);
  assert.deepEqual(door.tasks.tasks.get("morning")!.personal, { instructions: true, memory: true }, "both overrides kept");
  assert.deepEqual(problems, []);
});
