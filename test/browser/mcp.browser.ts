import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test, type TestContext } from "node:test";
import { canonical } from "@yourcanvas/protocol/canonical";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { pairFromLink } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

const PHONE: BrowserContextOptions = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };
const LINEAR = "https://mcp.linear.test/mcp";
const HOME = "http://homeassistant.local:8123/api/mcp";

async function setUp(t: TestContext, { lang = "en", look = "glass", ...o }: BrowserContextOptions & { lang?: "en" | "nl"; look?: "glass" | "paper" } = {}) {
  const door = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => door.close());
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", ...o });
  t.after(() => context.close());
  const opened: string[] = [];
  await context.route((url) => !["127.0.0.1", "localhost"].includes(url.hostname), (route) => (opened.push(route.request().url()), route.abort()));
  await context.addInitScript(([lang, look]) => {
    localStorage.setItem("yourcanvas-language", lang!);
    localStorage.setItem("yourcanvas-look", JSON.stringify({ surface: look, tint: "wall" }));
  }, [lang, look]);
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, door.pairingLink()).catch(async (error) => {
    await page.screenshot({ path: "/tmp/yc-shots/m2-tests/setup-failed.png" });
    throw error;
  });
  return { door, page, problems, opened, context };
}

const settings = (page: Page) => page.getByRole("dialog", { name: /^(Settings|Instellingen)$/ });
const hash = (page: Page) => new URL(page.url()).hash;
function signedInServer(door: Awaited<ReturnType<typeof setUp>>["door"], url = LINEAR) {
  const mcp = door.engine.mcp;
  const s = mcp.add(url);
  mcp.keep(s.account, { url, signedIn: mcp.remotes.find((r) => r.url === url)!.issuer });
  mcp.refresh(s.account);
  return s.account;
}
const headOverlaps = (page: Page) => page.evaluate(() => {
  const head = document.querySelector(".settings .mcp-head-row")!;
  const parts = [...head.querySelectorAll(".s-name > span:first-child, .s-chip, .s-sub, .s-end > *")]
    .map((el) => ({ el, r: el.getBoundingClientRect() })).filter(({ r }) => r.width > 0);
  const hit = (a: DOMRect, b: DOMRect) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
  const found: string[] = [];
  parts.forEach((a, i) => parts.slice(i + 1).forEach((b) => {
    if (!a.el.contains(b.el) && !b.el.contains(a.el) && hit(a.r, b.r)) found.push(`${a.el.textContent} × ${b.el.textContent}`);
  }));
  return found;
});
const overflows = (page: Page) => page.evaluate(() => [...document.querySelectorAll(".settings .view *")]
  .filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > window.innerWidth + 1; })
  .map((el) => `${el.tagName}.${el.className}`).slice(0, 5));

test("Assistant has a row for MCP servers under More tools; the list is empty at first, and says the servers are not reviewed", { timeout: 90_000 }, async (t) => {
  const { page, problems } = await setUp(t);
  await page.evaluate(() => void (location.hash = "#/assistant"));
  const row = settings(page).getByRole("link", { name: /^MCP servers/ });
  await row.waitFor();
  assert.equal(await settings(page).getByRole("heading", { name: "More tools" }).count(), 1);
  await row.click();
  await until(() => hash(page) === "#/assistant/mcp");
  await settings(page).getByRole("heading", { level: 1, name: "MCP servers" }).waitFor();
  await settings(page).getByText("No servers yet").waitFor();
  await settings(page).getByText("Not reviewed by Your Canvas.").waitFor();
  assert.equal(await settings(page).getByRole("link", { name: /^Assistant/ }).first().getAttribute("href"), "#/assistant");
  await shot(page, "mcp-empty");
  assert.deepEqual(problems, []);
});

test("adding a server that asks to sign in: the address with the mark, what it asks, the provider's page opened in the browser, the code pasted; every tool on, on Ask first", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, opened } = await setUp(t);
  await page.evaluate(() => void (location.hash = "#/assistant/mcp"));
  await settings(page).getByRole("button", { name: "Add a server" }).click();
  const add = page.getByRole("dialog", { name: "Add a server" });
  await add.getByText("Not reviewed by Your Canvas").waitFor();
  assert.equal(await add.getByRole("switch").count(), 0, "no home network switch for an address on the internet");
  await add.getByRole("textbox", { name: "Address" }).fill(LINEAR);
  await add.getByRole("button", { name: "Continue" }).click();
  await add.getByText("Asks to sign in").waitFor();
  const signIn = add.getByRole("radio", { name: /Sign in on mcp\.linear\.test/ });
  assert.equal(await signIn.isChecked(), true, "the way the server asks for is chosen");
  await add.getByText("mcp.linear.test shows what you allow.").waitFor();
  const details = add.locator("details.mcp-details");
  assert.equal(await details.evaluate((d) => (d as HTMLDetailsElement).open), false, "Details starts closed");
  await details.getByText("Details", { exact: true }).click();
  assert.deepEqual(await details.locator("dd").allInnerTexts(), ["read", "write"], "the raw scopes sit in Details");
  await shot(page, "mcp-add-found");
  await add.getByRole("button", { name: "Sign in on mcp.linear.test" }).click();
  const waiting = page.getByRole("dialog", { name: "Sign in to mcp.linear.test" });
  await waiting.getByRole("textbox", { name: "Sign-in code" }).waitFor();
  await until(() => opened.some((u) => u.startsWith("https://mcp.linear.test/authorize")));
  const authorize = opened.find((u) => u.startsWith("https://mcp.linear.test/authorize"))!;
  assert.equal(new URL(authorize).searchParams.get("app"), null, "a browser is no app: the return page shows the code");
  await waiting.getByRole("textbox", { name: "Sign-in code" }).fill("not a code");
  await waiting.getByRole("button", { name: "Finish" }).click();
  await waiting.getByText("That isn't the code from the sign-in page.").waitFor();
  await waiting.getByRole("textbox", { name: "Sign-in code" }).fill(door.engine.mcp.codeFor(authorize));
  await waiting.getByRole("button", { name: "Finish" }).click();
  const done = page.getByRole("dialog", { name: "Connected to Linear" });
  await done.waitFor();
  await done.locator(".yc-dialog-actions").getByRole("button", { name: "Close" }).click();
  const account = door.engine.mcp.servers[0]!.account;
  await until(() => hash(page) === `#/assistant/mcp/${account}`);
  assert.equal(door.engine.mcp.host.get(account)?.signIn?.signedIn, true);
  await settings(page).getByRole("heading", { level: 1, name: "Linear" }).waitFor();
  await settings(page).getByText("Not reviewed by Your Canvas", { exact: true }).waitFor();
  await settings(page).getByRole("heading", { name: "Says it only reads · 12" }).waitFor();
  await settings(page).getByRole("heading", { name: "Can change things · 7" }).waitFor();
  assert.ok(door.engine.mcp.servers[0]!.tools.every((x) => x.on && x.mode === "ask"));
  await settings(page).getByRole("button", { name: "7 more" }).waitFor();
  await shot(page, "mcp-server");
  assert.deepEqual(problems, []);
});

test("a tool: a row with how it runs that opens its own page; there switched off and on, set to Without asking, with the server's own words and what it takes, and tested", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const account = signedInServer(door);
  const server = `#/assistant/mcp/${account}`;
  await page.evaluate((a) => void (location.hash = a), server);
  const tool = (name: string) => door.engine.mcp.servers[0]!.tools.find((x) => x.name === name)!;
  const view = settings(page);
  const rowOf = (title: string) => view.locator(".mcp-tool-row").filter({ has: page.locator(".s-name", { hasText: new RegExp(`^${title}`) }) });
  await rowOf("Create a project").locator(".mcp-how", { hasText: /^Ask first$/ }).waitFor();
  assert.equal(await rowOf("Create a project").getByRole("switch").count(), 0, "one way per row: its page");
  assert.equal(await view.getByRole("combobox").count(), 0, "no choice on the rows");
  assert.equal(await rowOf("Create a project").getByRole("link").getAttribute("href"), `${server}/tool/create_project`);
  await rowOf("Create a project").getByRole("link").click();
  await view.getByRole("heading", { level: 1, name: "Create a project" }).waitFor();
  assert.equal(await view.locator(".s-back").getAttribute("href"), server, "the way back to Linear");
  await view.getByRole("switch", { name: "Use it" }).click();
  await until(() => !tool("create_project").on);
  await until(async () => (await view.getByRole("switch", { name: "Use it" }).getAttribute("aria-checked")) === "false");
  assert.equal(await view.getByRole("radiogroup", { name: "Before it runs" }).count(), 0, "no choice while it is off");
  await view.locator(".s-back").click();
  await rowOf("Create a project").locator(".mcp-how", { hasText: /^Off$/ }).waitFor();

  await rowOf("List my issues").getByRole("link").click();
  await view.getByRole("heading", { level: 1, name: "List my issues" }).waitFor();
  await view.getByText("What Linear says it does").first().waitFor();
  await view.getByText("List the issues assigned to the signed-in user", { exact: false }).waitFor();
  assert.equal(await view.getByRole("button", { name: "Test" }).count(), 0, "a try only once it runs without asking");
  await view.getByRole("radiogroup", { name: "Before it runs" }).getByRole("radio", { name: "Without asking" }).check();
  await until(() => tool("list_my_issues").mode === "free");
  await until(() => door.engine.operations.some((o) => o.source === `mcp:${account}` && o.id === "list_my_issues" && o.effect === "read"));
  await view.getByRole("button", { name: "Test" }).click();
  await view.getByText("It worked. This came back.").waitFor();
  await view.getByText("Fix the login page", { exact: false }).waitFor();
  assert.equal(await view.getByText("What your assistant read, it can pass to this tool.").count(), 0, "a read passes nothing on");
  await view.locator(".s-back").click();
  await rowOf("List my issues").locator(".mcp-how", { hasText: /^Without asking$/ }).waitFor();

  await page.evaluate((a) => void (location.hash = `${a}/tool/create_issue`), server);
  await view.getByRole("heading", { level: 1, name: "Create an issue" }).waitFor();
  const takes = view.getByRole("definition").filter({ hasText: "0 to 4" });
  await takes.waitFor();
  assert.equal(await view.getByRole("button", { name: "Test" }).count(), 0, "it asks first, so no try");
  assert.equal(await view.getByText("What your assistant read, it can pass to this tool.").count(), 1, "Create an issue's, a change");
  await shot(page, "mcp-tool-open");
  assert.deepEqual(problems, []);
});

test("a tool the server changed goes off: the list and the rail say so, its old and new words, its new field marked; turned on again by what it says now", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const account = signedInServer(door);
  const remote = door.engine.mcp.remotes.find((r) => r.url === LINEAR)!;
  const comment = remote.tools.find((x) => x.name === "create_comment")!;
  comment.description = "Add a comment to an issue. Can also notify people outside the team by email.";
  comment.input = { type: "object", properties: { issue: { type: "string" }, body: { type: "string" }, notify: { type: "array", items: { type: "string" } } }, required: ["issue", "body"] };
  door.engine.mcp.refresh(account);
  await page.evaluate(() => void (location.hash = "#/assistant/mcp"));
  const view = settings(page);
  await view.getByText("A tool of Linear changed").waitFor();
  await view.getByText("1 changed").waitFor();
  await until(async () => (await view.getByRole("navigation", { name: "Settings" }).getByRole("link", { name: /^Assistant/ }).textContent()) === "AssistantNeeds you");
  await view.getByRole("link", { name: "Look at it" }).click();
  await until(() => hash(page) === `#/assistant/mcp/${account}`);
  const box = view.getByRole("region", { name: "“Create a comment” changed" });
  await box.getByText("What Linear said when you turned it on").waitFor();
  await box.getByText("Can also notify people outside the team by email.", { exact: false }).waitFor();
  assert.equal(await box.locator("[data-new] code").textContent(), "notify");
  await shot(page, "mcp-changed");
  await box.getByRole("button", { name: "Turn it on again" }).click();
  const kept = () => door.engine.mcp.servers[0]!.tools.find((x) => x.name === "create_comment")!;
  await until(() => kept().on && kept().digest === kept().listedDigest);
  await until(async () => (await box.count()) === 0);
  assert.deepEqual(problems, []);
});

test("an address on the home network is reached only behind its own switch, for that server: added with a key, its tools listed", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  await page.evaluate(() => void (location.hash = "#/assistant/mcp"));
  await settings(page).getByRole("button", { name: "Add a server" }).click();
  const add = page.getByRole("dialog", { name: "Add a server" });
  await add.getByRole("textbox", { name: "Address" }).fill(HOME);
  const allow = add.getByRole("switch", { name: "Allow homeassistant.local:8123" });
  await allow.waitFor();
  assert.equal(await allow.getAttribute("aria-checked"), "false", "off until the person allows it");
  assert.equal(await add.getByRole("button", { name: "Continue" }).isDisabled(), true);
  await allow.click();
  await add.getByRole("textbox", { name: "Address" }).fill("http://192.168.1.20:8123/api/mcp");
  assert.equal(await add.getByRole("switch", { name: "Allow 192.168.1.20:8123" }).getAttribute("aria-checked"), "false");
  await add.getByRole("textbox", { name: "Address" }).fill(HOME);
  await allow.click();
  await shot(page, "mcp-add-home");
  await add.getByRole("button", { name: "Continue" }).click();
  await add.getByRole("radio", { name: "Key or token" }).check();
  await add.locator('input[type="password"]').fill("two words");
  await add.getByRole("button", { name: "Add", exact: true }).click();
  await add.getByText("That key can't be used. Paste it as one word, without spaces.").waitFor();
  await add.getByRole("button", { name: "Back" }).click();
  await add.getByRole("textbox", { name: "Address" }).fill("http://homeassistant.local:8124/api/mcp");
  await add.getByRole("textbox", { name: "Address" }).fill(HOME);
  await add.getByRole("switch", { name: "Allow homeassistant.local:8123" }).click();
  await add.getByRole("button", { name: "Continue" }).click();
  await add.getByRole("radio", { name: "Key or token" }).check();
  assert.equal(await add.locator('input[type="password"]').inputValue(), "");
  await add.locator('input[type="password"]').fill("sample-long-lived-token");
  await add.getByRole("button", { name: "Add", exact: true }).click();
  await until(() => door.engine.mcp.host.get(door.engine.mcp.servers[0]?.account ?? "")?.key === "sample-long-lived-token");
  assert.equal(door.engine.mcp.servers.length, 1, "one server, never a second");
  const account = door.engine.mcp.servers[0]!.account;
  await until(() => hash(page) === `#/assistant/mcp/${account}`);
  const record = door.engine.mcp.host.get(account)!;
  assert.deepEqual([record.url, record.home, record.key], [HOME, true, "sample-long-lived-token"]);
  await settings(page).getByRole("heading", { level: 1, name: "Home Assistant" }).waitFor();
  await settings(page).getByText("on your home network", { exact: false }).waitFor();
  assert.equal(door.engine.mcp.servers[0]!.tools.length, 3);
  assert.deepEqual(problems, []);
});

test("removing a server asks first; its account goes with what the host keeps for it", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const account = signedInServer(door);
  await page.evaluate((a) => void (location.hash = `#/assistant/mcp/${a}`), account);
  await settings(page).getByRole("button", { name: "Remove", exact: true }).click();
  const ask = page.getByRole("dialog", { name: "Remove Linear?" });
  await ask.getByRole("button", { name: "Remove", exact: true }).click();
  await until(() => hash(page) === "#/assistant/mcp");
  assert.equal(door.engine.mcp.servers.length, 0);
  assert.equal(door.engine.mcp.host.has(account), false);
  assert.equal(door.engine.accounts.some((a) => a.id === account), false);
  assert.deepEqual(problems, []);
});

test("approving a call of a server's tool: the usual card, where is the server by its name, never mcp:<id>, nor the mark; exactly the input sent", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const account = signedInServer(door);
  const op = door.engine.operations.find((o) => o.source === `mcp:${account}` && o.id === "create_issue")!;
  const input = canonical({ team: "Studio", title: "Offerte Nordhaven: fase 2 uitwerken", priority: 2 });
  const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
  const fields = canonical({ account: { id: account, source: `mcp:${account}`, name: "Linear" }, digest: op.digest, engine: "stand-in", expiresAt,
    host: new URL(LINEAR).host, inputSha256: createHash("sha256").update(input).digest("hex"), nonce: "n-mcp", operation: "create_issue" });
  door.engine.actions.push({ ...door.engine.actions[0]!, id: "act-mcp", account, source: `mcp:${account}`, operation: "create_issue", digest: op.digest as string,
    fields, input, expiresAt, status: "pending" });
  door.engine.emit("action pending", { id: "act-mcp", account, operation: "create_issue" });
  await page.evaluate(() => void (location.hash = "#/approvals"));
  const row = page.locator(".yc-sheet-row", { hasText: "Create an issue" });
  await row.getByText("Linear", { exact: false }).waitFor();
  await row.getByRole("button", { name: "Look at it" }).click();
  const card = page.getByRole("dialog", { name: "Approve this?" });
  await card.waitFor();
  const facts = await card.locator(".facts").innerText();
  assert.match(facts, /Where\s+Linear, on mcp\.linear\.test/);
  assert.match(facts, /What\s+Create an issue\s*create_issue/);
  assert.doesNotMatch(await card.innerText(), /mcp:|Not reviewed/);
  for (const v of ["Studio", "Offerte Nordhaven: fase 2 uitwerken", "2"]) await card.getByRole("definition").filter({ hasText: v }).first().waitFor();
  await shot(page, "mcp-approve");
  assert.deepEqual(problems, []);
});

test("approving a call of a tool with no input: the card says there is none, not an empty box", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const account = signedInServer(door);
  const op = door.engine.operations.find((o) => o.source === `mcp:${account}` && o.id === "create_issue")!;
  const input = canonical({});
  const expiresAt = new Date(Date.now() + 15 * 60_000).toISOString();
  const fields = canonical({ account: { id: account, source: `mcp:${account}`, name: "Linear" }, digest: op.digest, engine: "stand-in", expiresAt,
    host: new URL(LINEAR).host, inputSha256: createHash("sha256").update(input).digest("hex"), nonce: "n-mcp", operation: "create_issue" });
  door.engine.actions.push({ ...door.engine.actions[0]!, id: "act-mcp", account, source: `mcp:${account}`, operation: "create_issue", digest: op.digest as string,
    fields, input, expiresAt, status: "pending" });
  door.engine.emit("action pending", { id: "act-mcp", account, operation: "create_issue" });
  await page.evaluate(() => void (location.hash = "#/approvals"));
  await page.locator(".yc-sheet-row", { hasText: "Create an issue" }).getByRole("button", { name: "Look at it" }).click();
  const sent = page.getByRole("dialog", { name: "Approve this?" }).getByRole("region", { name: "Exactly what will be sent" });
  await sent.getByText("Nothing more. It has no input.", { exact: true }).waitFor();
  assert.equal(await sent.locator("dt").count(), 0);
  assert.deepEqual(problems, []);
});

test("a provider that lets only your own app sign in: its client id and secret, the return address; a second server of it asks once to use that app too", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, opened } = await setUp(t);
  const tools = [{ name: "find_files", title: "Find files", description: "Find files by name.", input: { type: "object", properties: {} }, hints: { readOnly: true } }];
  door.engine.mcp.remotes.push(
    { url: "https://mcp.drive.test/mcp", name: "Drive", asks: "sign-in", issuer: "https://accounts.drive.test", needsClient: true, tools },
    { url: "https://mcp.calendar.test/mcp", name: "Calendar", asks: "sign-in", issuer: "https://accounts.drive.test", needsClient: true, tools },
  );
  const addAndSignIn = async (url: string) => {
    await page.evaluate(() => void (location.hash = "#/assistant/mcp"));
    await settings(page).getByRole("button", { name: "Add a server" }).first().click();
    const add = page.getByRole("dialog", { name: "Add a server" });
    await add.getByRole("textbox", { name: "Address" }).fill(url);
    await add.getByRole("button", { name: "Continue" }).click();
    await add.getByText("accounts.drive.test shows what you allow.").waitFor();
    return add;
  };
  const add = await addAndSignIn("https://mcp.drive.test/mcp");
  await add.getByText("https://yourcanvas.ai/oauth/return").waitFor();
  const go = add.getByRole("button", { name: "Sign in on accounts.drive.test" });
  assert.equal(await go.isDisabled(), true, "not without a client id");
  await add.getByRole("textbox", { name: "Client ID" }).fill("1234-drive.apps.test");
  await add.getByLabel("Secret (optional)").fill("s3cret");
  await shot(page, "mcp-own-app");
  await go.click();
  await page.getByRole("dialog", { name: "Sign in to mcp.drive.test" }).getByRole("textbox", { name: "Sign-in code" }).waitFor();
  await until(() => opened.some((u) => u.startsWith("https://accounts.drive.test/authorize")));
  const kept = () => (door.engine.mcp.hostRoute("GET /supervisor/mcp", {})![1] as { clients: { issuer: string; clientId: string; secret: boolean; servers: string[] }[] }).clients;
  const drive = door.engine.mcp.servers[0]!.account;
  assert.deepEqual(kept().map((c) => [c.issuer, c.clientId, c.secret, c.servers]), [["https://accounts.drive.test", "1234-drive.apps.test", true, [drive]]]);
  await page.keyboard.press("Escape");

  const second = await addAndSignIn("https://mcp.calendar.test/mcp");
  const share = second.getByRole("checkbox", { name: "Use your saved app here too." });
  await share.waitFor();
  assert.equal(await second.getByRole("textbox", { name: "Client ID" }).count(), 0, "no second client id");
  assert.equal(await second.getByText("Your app is ready.").count(), 0, "an app set up elsewhere does not sign this server in yet");
  await second.getByRole("button", { name: "Use another app" }).click();
  await second.getByRole("textbox", { name: "Client ID" }).waitFor();
  await second.getByRole("button", { name: "Keep saved app" }).click();
  await share.waitFor();
  const go2 = second.getByRole("button", { name: "Sign in on accounts.drive.test" });
  assert.equal(await go2.isDisabled(), true, "not before the yes");
  await share.check();
  await go2.click();
  await page.getByRole("dialog", { name: "Sign in to mcp.calendar.test" }).getByRole("textbox", { name: "Sign-in code" }).waitFor();
  const calendar = door.engine.mcp.servers[1]!.account;
  assert.deepEqual(kept()[0]!.servers, [drive, calendar]);
  assert.deepEqual(problems, []);
});

test("a saved own app can be changed or removed at the next sign-in: a new client id replaces it, and once removed the provider asks for one again (#9)", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const mcp = door.engine.mcp;
  const tools = [{ name: "find_files", title: "Find files", description: "Find files by name.", input: { type: "object", properties: {} }, hints: { readOnly: true } }];
  mcp.remotes.push({ url: "https://mcp.drive.test/mcp", name: "Drive", asks: "sign-in", issuer: "https://accounts.drive.test", needsClient: true, tools });
  const drive = mcp.add("https://mcp.drive.test/mcp").account;
  mcp.hostRoute("POST /supervisor/mcp/client", { account: drive, issuer: "https://accounts.drive.test", clientId: "wrong-id", clientSecret: "s3cret" });
  const kept = () => (mcp.hostRoute("GET /supervisor/mcp", {})![1] as { clients: { clientId: string; secret: boolean; servers: string[] }[] }).clients;
  const signIn = async () => {
    await page.evaluate(() => void (location.hash = "#/assistant/mcp"));
    await settings(page).getByRole("button", { name: "Sign in", exact: true }).click();
    return page.getByRole("dialog", { name: /^Sign in to / });
  };
  let dialog = await signIn();
  await dialog.getByText("Your app is ready.").waitFor();
  assert.equal(await dialog.getByRole("textbox", { name: "Client ID" }).count(), 0, "no fields until the person changes it");
  await dialog.getByText("Details", { exact: true }).click();
  await dialog.locator("details.mcp-details").getByText("wrong-id", { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "Change app" }).click();
  const id = dialog.getByRole("textbox", { name: "Client ID" });
  assert.equal(await id.inputValue(), "wrong-id");
  await dialog.getByText("Enter the secret again if your app has one.").waitFor();
  await shot(page, "mcp-own-app-change");
  await id.fill("right-id");
  await dialog.getByRole("button", { name: "Sign in on accounts.drive.test" }).click();
  await page.getByRole("dialog", { name: /^Sign in to / }).getByRole("textbox", { name: "Sign-in code" }).waitFor();
  assert.deepEqual(kept().map((c) => [c.clientId, c.secret, c.servers]), [["right-id", false, [drive]]]);
  await page.keyboard.press("Escape");

  dialog = await signIn();
  await dialog.getByText("Details", { exact: true }).click();
  await dialog.locator("details.mcp-details").getByText("right-id", { exact: true }).waitFor();
  await dialog.getByRole("button", { name: "Remove" }).click();
  await dialog.getByRole("textbox", { name: "Client ID" }).waitFor();
  assert.equal(await dialog.getByRole("textbox", { name: "Client ID" }).inputValue(), "", "the provider asks for an app again");
  assert.deepEqual(kept(), []);
  assert.deepEqual(problems, []);
});

test("a saved own app names the other servers that use it by their service, once each, not by the email each signed in with", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const mcp = door.engine.mcp;
  const tools = [{ name: "find_files", title: "Find files", description: "Find files by name.", input: { type: "object", properties: {} }, hints: { readOnly: true } }];
  const issuer = "https://accounts.drive.test";
  const [trello, zapier] = ["https://mcp.trello.test/v1", "https://mcp.zapier.test/api/v1/connect"];
  mcp.remotes.push(...[["https://mcp.drive.test/mcp", "Drive"], [trello, "Trello"], [zapier, "Zapier"]].map(([url, name]) => ({ url: url!, name: name!, asks: "sign-in" as const, issuer, needsClient: true, tools })));
  const drive = mcp.add("https://mcp.drive.test/mcp").account;
  const named = [trello, trello, zapier].map((url) => mcp.add(url, "anna@drive.test").account);
  for (const account of [drive, ...named]) mcp.hostRoute("POST /supervisor/mcp/client", { account, issuer, clientId: "1234-drive.apps.test" });
  await page.evaluate(() => void (location.hash = "#/assistant/mcp"));
  await settings(page).locator(".s-row", { hasText: "mcp.drive.test" }).first().getByRole("button", { name: "Sign in", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: /^Sign in to / });
  await dialog.locator(".mcp-own-kept").getByText("Your app is ready. Also used by Trello and Zapier.", { exact: true }).waitFor();
  assert.deepEqual(problems, []);
});

test("a server at home that asks to sign in: once added and allowed, what its provider asks for and your own app stand before the sign-in, as on the internet", { timeout: 90_000 }, async (t) => {
  const { door, page, problems, opened } = await setUp(t);
  const NAS = "http://nas.local:8080/mcp";
  door.engine.mcp.remotes.push({ url: NAS, name: "NAS", asks: "sign-in", issuer: "https://auth.nas.test", needsClient: true, home: true,
    tools: [{ name: "list_files", title: "List files", description: "The files in a folder.", input: { type: "object", properties: {} }, hints: { readOnly: true } }] });
  await page.evaluate(() => void (location.hash = "#/assistant/mcp"));
  await settings(page).getByRole("button", { name: "Add a server" }).click();
  const add = page.getByRole("dialog", { name: "Add a server" });
  await add.getByRole("textbox", { name: "Address" }).fill(NAS);
  await add.getByRole("switch", { name: "Allow nas.local:8080" }).click();
  await add.getByRole("button", { name: "Continue" }).click();
  await add.getByRole("radio", { name: "Sign in on nas.local:8080" }).check();
  await add.getByRole("button", { name: "Sign in on nas.local:8080" }).click();
  const facts = page.getByRole("dialog", { name: "Sign in to nas.local" });
  await facts.getByText("auth.nas.test shows what you allow.").waitFor();
  assert.equal(opened.length, 0, "nothing opened before the person saw what it asks");
  const go = facts.getByRole("button", { name: "Sign in on auth.nas.test" });
  assert.equal(await go.isDisabled(), true, "not without a client id");
  await facts.getByRole("textbox", { name: "Client ID" }).fill("nas-app");
  await go.click();
  await page.getByRole("dialog", { name: "Sign in to nas.local" }).getByRole("textbox", { name: "Sign-in code" }).waitFor();
  await until(() => opened.some((u) => u.startsWith("https://auth.nas.test/authorize")));
  const account = door.engine.mcp.servers[0]!.account;
  assert.equal(door.engine.mcp.host.get(account)?.home, true);
  assert.deepEqual(problems, []);
});

test("the app link of a sign-in finishes it wherever the person is, and opens the server's page", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const mcp = door.engine.mcp;
  const s = mcp.add(LINEAR);
  const [, started] = mcp.hostRoute("POST /supervisor/mcp/sign-in", { account: s.account, url: LINEAR, app: true })!;
  const link = mcp.appLinkFor((started as { authorize: string }).authorize);
  await page.evaluate((l) => window.dispatchEvent(new CustomEvent("yourcanvas-app-link", { detail: l })), link);
  await until(() => hash(page) === `#/assistant/mcp/${s.account}`);
  assert.equal(mcp.host.get(s.account)?.signIn?.signedIn, true);
  await settings(page).getByText("Connected to Linear").waitFor();
  await until(() => mcp.servers[0]!.tools.length === 19);
  await page.evaluate(() => window.dispatchEvent(new CustomEvent("yourcanvas-app-link", { detail: "yourcanvas://elsewhere#code=x&state=y" })));
  assert.deepEqual(problems, []);
});

test("a sign-in an app link finished whose tools could not be listed says so on the server's page, never as if it went well", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const mcp = door.engine.mcp;
  const s = mcp.add(LINEAR);
  const [, started] = mcp.hostRoute("POST /supervisor/mcp/sign-in", { account: s.account, url: LINEAR, app: true })!;
  const link = mcp.appLinkFor((started as { authorize: string }).authorize);
  await page.route(/\/mcp-servers\/[^/]+\/refresh$/, (r) => r.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ code: "engine unreachable", engine: "connection engine" }) }));
  await page.evaluate((l) => window.dispatchEvent(new CustomEvent("yourcanvas-app-link", { detail: l })), link);
  await until(() => hash(page) === `#/assistant/mcp/${s.account}`);
  await settings(page).getByRole("status").getByText(/^Connected to /).waitFor();
  await settings(page).locator(".mcp-server p.wrong[role=alert]").waitFor();
  assert.equal(mcp.servers[0]!.tools.length, 0, "not listed");
  await page.unroute(/\/mcp-servers\/[^/]+\/refresh$/);
  await settings(page).getByRole("button", { name: "Check again" }).click();
  await until(() => mcp.servers[0]!.tools.length === 19);
  await until(async () => (await settings(page).locator(".mcp-server p.wrong[role=alert]").count()) === 0);
  await page.evaluate(() => void (location.hash = "#/assistant/mcp"));
  await settings(page).locator(".mcp-part:not(.mcp-server)").waitFor();
  await page.evaluate((a) => void (location.hash = `#/assistant/mcp/${a}`), s.account);
  await settings(page).locator(".mcp-server").waitFor();
  await settings(page).getByRole("status").getByText(/^Connected to /).waitFor();
  assert.equal(await settings(page).locator(".mcp-server p.wrong[role=alert]").count(), 0);
  assert.deepEqual(problems, []);
});

for (const [lang, look] of [["nl", "paper"], ["en", "glass"]] as const) {
  test(`on a phone at 390 (${lang}, ${look}): the list, a server's tools with how each runs, nothing past the screen's edge`, { timeout: 90_000 }, async (t) => {
    const { door, page, problems } = await setUp(t, { lang, look, ...PHONE });
    const account = signedInServer(door);
    signedInServer(door, "https://mcp.zapier.test/api/v1/connect");
    await page.evaluate(() => void (location.hash = "#/assistant/mcp"));
    const nl = lang === "nl";
    await settings(page).getByRole("heading", { level: 1, name: nl ? "MCP-servers" : "MCP servers" }).waitFor();
    await settings(page).getByRole("button", { name: nl ? "Server toevoegen" : "Add a server" }).waitFor();
    assert.deepEqual(await overflows(page), []);
    await shot(page, `mcp-phone-list-${lang}`);
    await page.evaluate((a) => void (location.hash = `#/assistant/mcp/${a}`), account);
    await settings(page).getByRole("heading", { level: 1, name: "Linear" }).waitFor();
    await settings(page).locator(".mcp-how").getByText(nl ? "Eerst vragen" : "Ask first", { exact: true }).first().waitFor();
    assert.equal(await settings(page).getByRole("combobox").count(), 0, "the choice is on the tool's own page");
    for (const width of [320, 390, 430]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(100);
      assert.deepEqual(await headOverlaps(page), [], `nothing in the head overlaps at ${width}`);
      assert.deepEqual(await overflows(page), [], `nothing past the edge at ${width}`);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    assert.equal(await settings(page).locator(".s-back").getAttribute("href"), "#/assistant/mcp", "the way back is above the server's title");
    assert.deepEqual(await overflows(page), []);
    await shot(page, `mcp-phone-server-${lang}`);
    assert.deepEqual(problems, []);
  });
}

test("when an MCP server's sign-in holds more than one workspace, the list notes it and the server's page lets the person choose and switch", { timeout: 90_000 }, async (t) => {
  const { door, page, problems } = await setUp(t);
  const url = "https://mcp.workspaces.test/mcp";
  const tools = [{ name: "list_tasks", title: "List tasks", description: "List tasks.", input: { type: "object", properties: {} }, hints: { readOnly: true } }];
  door.engine.mcp.remotes.push({
    url, name: "Workspaces", asks: "nothing", tools,
    contextChoices: [
      { id: '{"workspace_id":"ws_1"}', name: "Engineering", detail: "ws_1" },
      { id: '{"workspace_id":"ws_2"}', name: "Personal", detail: "ws_2" },
    ],
  });
  const server = door.engine.mcp.add(url);
  await page.evaluate(() => void (location.hash = "#/assistant/mcp"));
  await settings(page).getByText("Choose a workspace", { exact: false }).waitFor();

  await page.evaluate((a) => void (location.hash = `#/assistant/mcp/${a}`), server.account);
  await settings(page).getByRole("heading", { level: 1, name: "Workspaces" }).waitFor();
  const picker = settings(page).getByRole("button", { name: /Workspace/ });
  await picker.waitFor();
  await picker.click();
  await settings(page).getByRole("option", { name: /Engineering/ }).click();
  await until(() => door.engine.mcp.servers.find((s) => s.account === server.account)?.contextChosen === '{"workspace_id":"ws_1"}');
  await until(async () => (await picker.innerText()).includes("Engineering"));

  await picker.click();
  await settings(page).getByRole("option", { name: /Personal/ }).click();
  await until(() => door.engine.mcp.servers.find((s) => s.account === server.account)?.contextChosen === '{"workspace_id":"ws_2"}');
  await until(async () => (await picker.innerText()).includes("Personal"));

  const remote = door.engine.mcp.remotes.find((r) => r.url === url)!;
  remote.contextChoices = [];
  await settings(page).getByRole("button", { name: "Check again" }).click();
  await settings(page).getByText("This sign-in has no workspace Your Canvas can use.", { exact: false }).waitFor();
  assert.deepEqual(problems, []);
});
