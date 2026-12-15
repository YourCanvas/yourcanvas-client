import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright-core";
import type { Task } from "../../src/lib/types.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { shot } from "../support/shots.ts";
import { pairFromLink, settled } from "../support/intro.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";
import { inboxResult, inboxTile, type ItemRead, type ItemReadAnswer, type ListPager, sampleItemRead, sampleMails, subredditResult, subredditTile, telegramResult, telegramTile, whatsappResult, whatsappTile } from "../../src/page/demo/opened.ts";

let browser: Browser;
test.before(async () => {
  browser = await chromium.launch({ headless: true });
});
test.after(() => browser?.close());

async function door(t: TestContext) {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  return d;
}

async function device(t: TestContext, d: StandInFrontDoor, o: BrowserContextOptions & { lang?: "en" | "nl"; surface?: "glass" | "paper" | "dark" } = {}) {
  const { lang = "en", surface = "glass", ...options } = o;
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1440, height: 900 }, locale: "en-US", ...options });
  t.after(() => context.close());
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  await pairFromLink(page, d.pairingLink());
  await page.evaluate(([lang, surface]) => {
    localStorage.setItem("yourcanvas-language", lang);
    localStorage.setItem("yourcanvas-look", JSON.stringify({ surface, tint: "wall" }));
    (localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-widget-menu-told", "seen"));
  }, [lang, surface]);
  await page.reload();
  await page.getByRole("heading", { level: 1, name: "Morning" }).waitFor();
  await page.evaluate(() => document.fonts.ready);
  return { page, problems };
}

const task = (name: string): Task => ({ name, kind: "fixed run", what: { steps: [{ id: "inbox", account: "acc-1", operation: "inbox" }] }, accounts: ["acc-1"], when: "by hand", on: true });
const mail = [{ account: "acc-1", source: "webmail", name: "anna@webmail.test" }];
const ok = (more: Record<string, unknown> = {}) => ({ at: Date.now() - 12 * 60_000, run: 4, problem: null, running: false, source: mail, ...more });

function morning(d: StandInFrontDoor) {
  d.tasks.add(task("mail"));
  d.engine.operations.push({ source: "webmail", id: "mail.open", title: "Open a mail", description: "One mail's whole text.", effect: "read", digest: "o".repeat(64), input: {}, output: {}, on: ["acc-1"], test: {} });
  d.engine.operations.push({ source: "webmail", id: "post.comments", title: "Open a post", description: "A post with its comments.", effect: "read", digest: "p".repeat(64), input: {}, output: {}, on: ["acc-1"], test: {} });
  const c = d.canvases;
  const id = c.canvas({ name: "Morning", wall: { photo: "lake-mcdonald" } });
  const inbox = c.addTile(inboxTile("mail", "acc-1"), { ...ok(), json: inboxResult() });
  c.place(id, inbox, "tall");
  const reddit = c.addTile(subredditTile(null, "acc-1"), { ...ok({ source: [] }), json: subredditResult() });
  c.place(id, reddit, "square");
  return { inbox, reddit };
}

function held(answer: (read: ItemRead) => Promise<ItemReadAnswer>) {
  const reads: ItemRead[] = [];
  let release: () => void = () => {};
  let gate = new Promise<void>((done) => (release = done));
  return {
    reads,
    reader: async (read: ItemRead) => {
      reads.push(read);
      await gate;
      return answer(read);
    },
    release: () => release(),
    hold: () => void (gate = new Promise<void>((done) => (release = done))),
  };
}

const sheet = (page: Page) => page.getByRole("dialog", { name: /Inbox|Reddit/ });

async function badly(page: Page): Promise<string[]> {
  await settled(page);
  return page.locator(".big-sheet.opened").evaluate((s) => {
    const out: string[] = [];
    const box = s.getBoundingClientRect();
    const shown = (el: Element) => (el as HTMLElement).offsetParent !== null && getComputedStyle(el).visibility !== "hidden";
    for (const el of s.querySelectorAll<HTMLElement>(".op-head *, .op-view *, .op-state *")) {
      if (!shown(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width && (r.right > box.right + 1 || r.left < box.left - 1)) out.push(`${el.className || el.tagName} outside the sheet`);
    }
    for (const t of s.querySelectorAll<HTMLElement>(".yc-t, .op-ht h1, .op-ht p, .op-state b, .op-state p")) {
      if (!shown(t)) continue;
      if (t.scrollWidth > t.clientWidth + 1 && getComputedStyle(t).textOverflow !== "ellipsis") out.push(`"${t.textContent?.slice(0, 30)}" cut`);
    }
    const head = [...s.querySelectorAll<HTMLElement>(".op-head > *")].filter(shown).map((e) => e.getBoundingClientRect());
    for (let i = 0; i < head.length; i++) for (let j = i + 1; j < head.length; j++) {
      const [a, b] = [head[i]!, head[j]!];
      if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push("the head's parts overlap");
    }
    return out;
  });
}

test("the inbox opened: from the widget and Show all, a mail read at that moment with its paragraphs, waiting, each refusal with its way on, Escape gives the focus back", { timeout: 120_000 }, async (t) => {
  const d = await door(t);
  const { inbox } = morning(d);
  const r = held(sampleItemRead(0));
  d.canvases.reader = r.reader;
  const { page, problems } = await device(t, d);

  await page.locator(`.tile[data-tile="${inbox}"] .yc-w-hd`).click();
  await until(async () => (await page.evaluate(() => location.hash)) === `#/open/${inbox}`);
  const s = sheet(page);
  await s.getByRole("heading", { level: 1, name: "Inbox" }).waitFor();
  await s.getByText("Pick one to read it here.").waitFor();
  const rows = s.locator(".op-list [data-key]");
  await until(async () => (await rows.count()) === 7);
  assert.equal(await s.locator(".op-head p").textContent(), "Webmail · anna@webmail.test · Updated 12 min ago");
  assert.equal(r.reads.length, 0, "nothing opens by itself");
  await shot(page, "b2b-inbox-en-1440");

  await rows.nth(0).click();
  await s.getByRole("status").getByText("Waiting for Webmail…").waitFor();
  await shot(page, "b2b-waiting-en-1440");
  assert.deepEqual(r.reads.at(-1), { account: "acc-1", operation: "mail.open", input: { id: "m1" } });
  assert.match(await page.evaluate(() => location.hash), new RegExp(`^#/open/${inbox}/[0-9a-f]{16}$`));
  assert.equal(await rows.nth(0).getAttribute("aria-current"), "true");
  r.release();
  const body = s.locator(".op-item .op-view:not(.op-peek) .yc-r-body");
  await body.getByText(/Zoals beloofd/).waitFor();
  assert.match((await body.textContent())!, /^Hoi Anna,\n\nZoals beloofd/);
  assert.equal(await body.evaluate((el) => getComputedStyle(el).whiteSpace), "pre-line", "its paragraphs kept");
  await s.locator(".op-item .yc-r-head").getByText("Offerte keuken").waitFor();
  assert.deepEqual(await badly(page), []);
  await shot(page, "b2b-mail-en-1440");

  const free = (answer: ItemReadAnswer) => {
    const h = held(async () => answer);
    h.release();
    return h;
  };
  d.canvases.reader = free({ outcome: { kind: "signed out", account: "anna@webmail.test" } }).reader;
  await rows.nth(1).click();
  await s.getByRole("alert").getByText("You're signed out of Webmail").waitFor();
  assert.equal(await s.getByRole("alert").getByRole("link", { name: "Sign in again" }).getAttribute("href"), "#/sources/acc-1");
  await s.locator(".op-item .op-peek").getByText("Invoice 2026-114", { exact: true }).waitFor();
  await shot(page, "b2b-signed-out-en-1440");
  d.canvases.reader = free({ outcome: { kind: "site check", account: "anna@webmail.test" } }).reader;
  await rows.nth(2).click();
  await s.getByRole("alert").getByText("Webmail wants a check").waitFor();
  d.engine.operations.find((o) => o.id === "mail.open")!.on = [];
  d.engine.emit("read switched", { account: "acc-1", operation: "mail.open", on: false });
  d.canvases.reader = free({ outcome: { kind: "connection engine refused", detail: "mail.open on acc-1: This read is switched off for this account." } }).reader;
  await rows.nth(3).click();
  await s.getByRole("alert").getByText("Opening is turned off").waitFor();
  await s.getByRole("alert").getByText("Turn on “Open a mail” for anna@webmail.test, and this opens here.").waitFor();
  assert.equal(await s.getByRole("alert").getByRole("link", { name: "Turn on in Sources" }).getAttribute("href"), "#/sources/acc-1");
  await shot(page, "b2b-off-en-1440");
  d.engine.operations.find((o) => o.id === "mail.open")!.on = ["acc-1"];
  d.engine.emit("read switched", { account: "acc-1", operation: "mail.open", on: true });
  const flaky = free({ outcome: { kind: "read failed", operation: "mail.open", account: "anna@webmail.test", reason: "incomplete" } });
  d.canvases.reader = flaky.reader;
  await rows.nth(4).click();
  await until(() => flaky.reads.length === 1);
  await s.getByRole("alert").getByText("This couldn't be opened").waitFor();
  await s.getByRole("alert").getByText("Reading on anna@webmail.test didn't work. The site may have changed.", { exact: true }).waitFor();
  const again = free({ output: { subject: "Je afspraak op 9 december", from: "Gemeente Utrecht", fromAddress: "noreply@utrecht.nl", sentAt: new Date().toISOString(), text: "Neem uw oude paspoort mee." } });
  d.canvases.reader = again.reader;
  await s.getByRole("alert").getByRole("button", { name: "Try again" }).click();
  await s.locator(".op-item .op-view:not(.op-peek) .yc-r-body").getByText("Neem uw oude paspoort mee.").waitFor();
  const slow = held(sampleItemRead(0));
  d.canvases.reader = slow.reader;
  await rows.nth(0).click();
  await s.locator(".op-item .op-view:not(.op-peek) .yc-r-body").getByText(/Zoals beloofd/).waitFor();
  assert.equal(await s.getByRole("status").getByText("Waiting for Webmail…").count(), 0, "a mail opened before shows at once");
  await until(() => slow.reads.length === 1);
  slow.release();
  d.canvases.draw(inbox, { json: { steps: { inbox: { items: inboxResult().steps.inbox.items.slice(0, 5) } } } }, { quiet: true });
  await rows.nth(6).click();
  await s.getByRole("alert").getByText("This is no longer here").waitFor();
  assert.equal(d.canvases.sent.filter((x) => x.command === "tile.open" && x.input.item).length, 8, "also one shown before is asked for again");

  d.canvases.draw(inbox, { run: 9, at: Date.now() });
  await s.getByRole("status").getByText("Something new since you opened this").waitFor();
  assert.equal(await rows.count(), 7, "the list does not move under the finger");
  await s.getByRole("button", { name: "Show" }).click();
  await until(async () => (await rows.count()) === 5);

  await page.keyboard.press("Escape");
  await until(async () => (await page.evaluate(() => location.hash)) === "#/");
  await until(async () => page.evaluate((id) => document.activeElement?.closest(".tile")?.getAttribute("data-tile") === String(id), inbox));
  await page.locator(`.tile[data-tile="${inbox}"] .tile-more`).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Show all" }).click();
  await s.getByRole("heading", { level: 1, name: "Inbox" }).waitFor();
  await s.getByRole("button", { name: "Close" }).click();
  await until(async () => (await page.evaluate(() => location.hash)) === "#/");
  assert.deepEqual(problems, []);
});

test("behind an open sheet the canvas's widgets are not drawn anew while their task runs, and catch up once when it closes, a widget placed meanwhile too", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const { inbox, reddit } = morning(d);
  const r = held(sampleItemRead(0));
  d.canvases.reader = r.reader;
  const { page, problems } = await device(t, d);
  await page.locator(`#cv-stage .cv-tiles .tile[data-tile="${reddit}"] .yc-w`).waitFor();
  await page.locator(`.tile[data-tile="${inbox}"] .yc-w-hd`).click();
  const s = sheet(page);
  await s.getByRole("heading", { level: 1, name: "Inbox" }).waitFor();
  await s.locator(".op-list [data-key]").nth(0).click();
  await s.getByRole("status").getByText("Waiting for Webmail…").waitFor();
  await page.evaluate(() => {
    const w = window as unknown as { drawn: string[] };
    w.drawn = [];
    new MutationObserver((ms) => {
      for (const m of ms) for (const n of m.addedNodes) if (n instanceof HTMLElement && n.classList.contains("yc-w")) w.drawn.push(n.closest(".tile")?.getAttribute("data-tile") ?? "");
    }).observe(document.querySelector("#cv-stage .cv-tiles")!, { childList: true, subtree: true });
  });
  const drawn = () => page.evaluate(() => (window as unknown as { drawn: string[] }).drawn);
  const from = Date.now();

  d.canvases.draw(reddit, { running: true });
  await page.waitForTimeout(800);
  d.canvases.draw(reddit, { running: false, at: Date.now(), run: 5 });
  const extra = d.canvases.addTile(subredditTile(null, "acc-1"), { ...ok({ source: [] }), json: subredditResult() });
  d.canvases.place(d.canvases.canvases()[0]!.id, extra, "square");
  d.canvases.draw(extra, {});
  await page.locator(`#cv-stage .tile[data-tile="${extra}"]`).waitFor({ state: "attached" });
  await page.waitForTimeout(600);
  assert.deepEqual(await drawn(), [], "nothing drawn anew behind the sheet");
  assert.equal(await page.locator(`#cv-stage .tile[data-tile="${extra}"] .yc-w`).count(), 0, "placed meanwhile, drawn once the sheet closes");

  r.release();
  await page.keyboard.press("Escape");
  await until(async () => (await page.evaluate(() => location.hash)) === "#/");
  await page.locator(".big-sheet").waitFor({ state: "detached" });
  await page.locator(`#cv-stage .tile[data-tile="${extra}"] .yc-w`).waitFor();
  await page.waitForTimeout(400);
  const after = await drawn();
  const minute = Math.floor(from / 60_000) === Math.floor(Date.now() / 60_000) ? 0 : 1;
  assert.deepEqual([reddit, extra, inbox].map((id) => after.filter((x) => x === String(id)).length), [1, 1, minute], "the changed widget and the new one once each; the unchanged inbox not again");
  assert.ok(after.length <= 4, "the greeting, whose count changed, at most once more");
  assert.equal(await page.locator(`#cv-stage .tile[data-tile="${reddit}"] .yc-fr.running`).count(), 0);
  assert.deepEqual(problems, []);
});

test("a subreddit's post opened with its comments; in Dutch on paper", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const { reddit } = morning(d);
  d.canvases.reader = sampleItemRead(0);
  for (const [lang, surface] of [["en", "glass"], ["nl", "paper"]] as const) {
    const { page, problems } = await device(t, d, { lang, surface });
    await page.locator(`.tile[data-tile="${reddit}"] [data-key]`).first().click();
    const s = page.getByRole("dialog", { name: "Reddit" });
    await s.locator(".op-item .yc-r-head").getByText("Nieuwe fietsenstalling bij Vredenburg is eindelijk open").waitFor();
    await s.locator(".op-item").getByText("Klopt, de eerste 24 uur zijn gratis. Daarna € 1,35 per dag.").waitFor();
    await s.locator(".op-item").getByText(lang === "nl" ? "412 points" : "412 points").waitFor();
    await s.locator(".op-item [data-tap=link]").click();
    await page.getByRole("menuitem", { name: /old\.reddit\.com/ }).waitFor();
    await page.keyboard.press("Escape");
    assert.deepEqual(await badly(page), [], lang);
    await shot(page, `b2b-post-${lang}-${surface}-1440`);
    assert.deepEqual(problems, []);
  }
});

test("on a phone: the whole screen, an item over the list with the way back, Back to the list where it was; glass and paper, English and Dutch", { timeout: 120_000 }, async (t) => {
  const d = await door(t);
  const { inbox } = morning(d);
  d.canvases.reader = sampleItemRead(0);
  for (const [lang, surface] of [["en", "glass"], ["nl", "paper"]] as const) {
    const { page, problems } = await device(t, d, { lang, surface, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await page.evaluate((id) => (location.hash = `#/open/${id}`), inbox);
    const s = sheet(page);
    await s.getByRole("heading", { level: 1, name: "Inbox" }).waitFor();
    await until(async () => JSON.stringify(await s.boundingBox()) === JSON.stringify({ x: 0, y: 0, width: 390, height: 844 }));
    const rows = s.locator(".op-list [data-key]");
    await until(async () => (await rows.count()) === 7);
    assert.deepEqual(await badly(page), [], `${lang} list`);
    await shot(page, `b2b-phone-list-${lang}-${surface}`);
    await rows.nth(1).tap();
    const back = s.getByRole("button", { name: lang === "nl" ? "Terug naar Inbox" : "Back to Inbox" });
    await back.waitFor();
    await s.locator(".op-item .yc-r-head").getByText("Invoice 2026-114").waitFor();
    await until(async () => page.evaluate(() => document.activeElement?.classList.contains("op-back") ?? false));
    assert.equal(await s.locator(".op-list").evaluate((el) => getComputedStyle(el).visibility), "hidden");
    assert.deepEqual(await badly(page), [], `${lang} item`);
    await shot(page, `b2b-phone-mail-${lang}-${surface}`);
    await page.keyboard.press("Escape");
    await until(async () => (await page.evaluate(() => location.hash)) === `#/open/${inbox}`);
    await until(async () => page.evaluate(() => document.activeElement?.matches(".op-list [data-key]") ?? false));
    await page.keyboard.press("Escape");
    await until(async () => (await page.evaluate(() => location.hash)) === "#/");
    await page.locator(`.tile[data-tile="${inbox}"] [data-key]`).first().tap();
    await s.locator(".op-item .yc-r-head").getByText("Offerte keuken").waitFor();
    await page.goBack();
    await until(async () => (await page.evaluate(() => location.hash)) === `#/open/${inbox}`);
    await page.goBack();
    await until(async () => (await page.evaluate(() => location.hash)) === "#/");
    await until(async () => page.evaluate((id) => document.activeElement?.closest(".tile")?.getAttribute("data-tile") === String(id), inbox));
    assert.deepEqual(problems, []);
  }
});

test("a chat opened is a thread: yours on the right, the newest in sight at the bottom, a name over each run in a group only, a line for each day; computer and phone, glass, paper and dark", { timeout: 180_000 }, async (t) => {
  const d = await door(t);
  d.tasks.add({ ...task("chats"), accounts: ["acc-wa", "acc-tg"], what: { steps: [{ id: "picked", account: "acc-wa", operation: "chats.list" }, { id: "unread", account: "acc-tg", operation: "unread.list" }] } });
  for (const [source, account] of [["whatsapp", "acc-wa"], ["telegram", "acc-tg"]]) {
    d.engine.operations.push({ source, id: "chat.messages", title: "Read a chat", description: "One chat's messages.", effect: "read", digest: "c".repeat(64), input: {}, output: {}, on: [account], test: {} });
  }
  const c = d.canvases;
  const id = c.canvas({ name: "Morning", wall: { photo: "lake-mcdonald" } });
  const wa = c.addTile(whatsappTile("chats", "acc-wa"), { ...ok({ source: [{ account: "acc-wa", source: "whatsapp", name: "Anna de Vries" }] }), json: whatsappResult() });
  c.place(id, wa, "tall");
  const tg = c.addTile(telegramTile("chats", "acc-tg"), { ...ok({ source: [{ account: "acc-tg", source: "telegram", name: "@annadv" }] }), json: telegramResult() });
  c.place(id, tg, "tall");
  d.canvases.reader = sampleItemRead(0);
  const bottom = (s: ReturnType<typeof sheet>) => s.locator(".op-item-scroll").evaluate((box) => ({ over: box.scrollHeight > box.clientHeight + 1, end: box.scrollTop + box.clientHeight >= box.scrollHeight - 2 }));
  const sides = (s: ReturnType<typeof sheet>) => s.locator(".op-item .yc-thread").evaluate((th) => {
    const box = th.getBoundingClientRect();
    return [...th.querySelectorAll<HTMLElement>(".yc-th-b")].map((b) => {
      const r = b.getBoundingClientRect();
      const mine = b.parentElement!.classList.contains("yc-th-mine");
      return mine ? Math.abs(r.right - box.right) < 1.5 && r.left > box.left + box.width * 0.2 : Math.abs(r.left - box.left) < 1.5 && r.right < box.right - box.width * 0.2;
    });
  });
  for (const [surface, viewport, lang] of [["glass", { width: 1440, height: 900 }, "en"], ["paper", { width: 1440, height: 900 }, "nl"], ["dark", { width: 1440, height: 900 }, "en"], ["glass", { width: 390, height: 844 }, "en"], ["paper", { width: 390, height: 844 }, "en"], ["dark", { width: 390, height: 844 }, "nl"]] as const) {
    const phone = viewport.width < 600;
    const { page, problems } = await device(t, d, { lang, surface, viewport, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
    const name = `${surface}-${lang}-${viewport.width}`;
    for (const [tile, chat, label] of [[wa, "Priya Shah", "Chats"], [tg, "Book club", "Unread"]] as const) {
      await page.evaluate((x) => (location.hash = `#/open/${x}`), tile);
      const s = page.getByRole("dialog", { name: label });
      const row = s.locator(".op-list [data-key]").filter({ hasText: chat });
      await (phone ? row.tap() : row.click());
      await s.locator(".op-item .yc-thread .yc-th-m").last().waitFor();
      const at = await bottom(s);
      assert.ok(at.end, `${name} ${chat}: the newest message in sight`);
      assert.ok(at.over, `${name} ${chat}: a thread longer than the pane`);
      const titleBox = await s.locator(".op-thread-title").boundingBox();
      assert.equal(await s.locator(".op-thread-title").textContent(), chat, `${name} ${chat}: conversation name in fixed header`);
      assert.ok(titleBox && titleBox.y >= 0 && titleBox.y + titleBox.height <= viewport.height, `${name} ${chat}: conversation name stays in sight at the top`);
      if (phone) {
        const backBox = await s.locator(".op-back").boundingBox();
        assert.ok(backBox && backBox.y >= 0 && backBox.y + backBox.height <= viewport.height, `${name} ${chat}: back button stays in sight at the top`);
      }
      assert.ok((await sides(s)).every(Boolean), `${name} ${chat}: yours right, theirs left`);
      const names = await s.locator(".op-item .yc-th-who").allTextContents();
      assert.deepEqual(names, chat === "Priya Shah" ? [] : ["Hanna", "Jonas", "Marloes", "Hanna", "Jonas", "Marloes"], `${name} ${chat}: names in a group only`);
      const days = await s.locator(".op-item .yc-th-day").allTextContents();
      assert.equal(days.length, chat === "Priya Shah" ? 2 : 3, `${name} ${chat}: ${days.join(", ")}`);
      const you = lang === "nl" ? "Jij" : "You";
      assert.match((await s.locator(".op-item .yc-th-mine").first().getAttribute("aria-label")) ?? "", new RegExp(`^${you}, `));
      assert.match((await s.locator(".op-item .yc-th-theirs").first().getAttribute("aria-label")) ?? "", chat === "Priya Shah" ? /^Priya Shah, / : /^Hanna, /);
      assert.ok((await s.locator(".op-item .yc-th-media").allTextContents()).length === 1, `${name} ${chat}: the message without words says what it is`);
      assert.deepEqual(await badly(page), [], `${name} ${chat}`);
      await shot(page, `thread-${chat === "Priya Shah" ? "whatsapp" : "telegram"}-${name}`);
      await page.keyboard.press("Escape");
      if (phone) {
        await until(async () => (await page.evaluate(() => location.hash)) === `#/open/${tile}`);
        await until(async () => page.evaluate(() => document.activeElement?.matches(".op-list [data-key]") ?? false));
        await page.keyboard.press("Escape");
      }
      await until(async () => (await page.evaluate(() => location.hash)) === "#/");
    }
    assert.deepEqual(problems, []);
  }
});

test("a direct Telegram chat names incoming messages by the conversation peer, and a late picture keeps the thread at the bottom", { timeout: 60_000 }, async (t) => {
  const d = await door(t);
  const picId = "c".repeat(64);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII=", "base64");
  d.tasks.add({ ...task("dm"), accounts: ["acc-tg"], what: { steps: [{ id: "unread", account: "acc-tg", operation: "unread.list" }] } });
  d.engine.operations.push({ source: "telegram", id: "chat.messages", title: "Read a chat", description: "One chat's messages.", effect: "read", digest: "c".repeat(64), input: {}, output: {}, on: ["acc-tg"], test: {} });
  const c = d.canvases;
  const id = c.canvas({ name: "Morning", wall: { photo: "lake-mcdonald" } });
  const base = telegramTile("dm", "acc-tg");
  const withPic = {
    ...base,
    detail: {
      open: {
        ...base.detail!.open!,
        view: {
          type: "col" as const, gap: "md" as const, children: [
            { type: "text" as const, role: "head" as const, value: { $item: "name" }, lines: 2 },
            { type: "thread" as const, items: { $open: "items" }, text: { $item: "text" }, media: "Attachment", at: { $item: "at", as: "time" as const }, sender: { $item: "sender" }, mine: { $item: "fromMe" }, picture: { $item: "photo", as: "picture" as const }, more: "{n} older", empty: "No messages to show" },
          ],
        },
      },
    },
  };
  const now = Date.now();
  const tg = c.addTile(withPic, {
    ...ok({ source: [{ account: "acc-tg", source: "telegram", name: "@annadv" }] }),
    json: { steps: { unread: { items: [{ id: "c-nora", name: "Nora", lastMessage: "See you soon", lastSender: "", lastAt: new Date(now).toISOString(), unread: 1 }] } } },
  });
  c.place(id, tg, "tall");
  d.canvases.reader = async () => ({
    output: {
      items: Array.from({ length: 18 }, (_, i) => ({
        id: `m-${i}`, sender: "", text: i === 17 ? "Here is the route" : `Quick note ${i + 1}`,
        at: new Date(now - (18 - i) * 60_000).toISOString(), fromMe: i % 3 === 1, media: false,
        photo: i === 17 ? picId : null,
      })),
    },
  });
  const { page, problems } = await device(t, d, { lang: "en", surface: "glass", viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  let release!: () => void;
  const hold = new Promise<void>((r) => (release = r));
  await page.route(`**/pictures/${picId}`, async (route) => {
    await hold;
    await route.fulfill({ status: 200, contentType: "image/png", body: png });
  });
  await page.evaluate((x) => (location.hash = `#/open/${x}`), tg);
  const s = page.getByRole("dialog", { name: "Unread" });
  await s.locator(".op-list [data-key]").filter({ hasText: "Nora" }).tap();
  await s.locator(".op-item .yc-thread .yc-th-m").last().waitFor();
  assert.deepEqual(await s.locator(".op-item .yc-th-who").allTextContents(), [], "direct chat has no sender headings");
  assert.match((await s.locator(".op-item .yc-th-theirs").first().getAttribute("aria-label")) ?? "", /^Nora, /, "incoming message uses peer for accessible name");
  const atBottom = () => s.locator(".op-item-scroll").evaluate((box) => box.scrollTop + box.clientHeight >= box.scrollHeight - 2);
  assert.equal(await atBottom(), true, "at bottom before picture loads");
  release();
  await s.locator(".op-item .yc-th-img[src]").waitFor();
  await until(atBottom);
  assert.equal(await atBottom(), true, "stays at bottom after late picture redraws thread");
  assert.deepEqual(problems, []);
});

function euro95(d: StandInFrontDoor) {
  d.tasks.add({ ...task("fuel"), what: { steps: [{ id: "fuel", account: "acc-1", operation: "inbox" }] } });
  const days = Array.from({ length: 14 }, (_, i) => ({ day: new Date(Date.UTC(2026, 11, 4 - i)).toISOString().slice(0, 10), price: [1.94, 1.94, 1.96, 1.95, 1.95, 1.96, 1.96, 1.98, 1.97, 1.97, 1.98, 1.99, 1.98, 1.98][i] }));
  const price = (at: "first" | "last") => ({ $from: "line", path: "items", [at]: "price", as: "amount", currency: "EUR" });
  const view = { type: "col", gap: "sm", children: [{ type: "text", role: "figure", value: price("last") }, { type: "spark", items: { $from: "line", path: "items" }, value: { $item: "price", as: "amount", currency: "EUR" }, grow: true }] };
  const detail = { view: { type: "col", gap: "md", children: [
    { type: "row", gap: "sm", align: "base", children: [{ type: "text", role: "figure", value: price("last") }, { type: "text", role: "meta", value: "per litre", lines: 1 }] },
    { type: "spark", items: { $from: "line", path: "items" }, value: { $item: "price", as: "amount", currency: "EUR" } },
    { type: "table", items: { $from: "fuel", path: "days" }, limit: 31, divide: true, more: "{n} more", empty: "No prices yet", columns: [{ header: "Day", value: { $item: "day", as: "time" } }, { header: "Price", value: { $item: "price", as: "amount", currency: "EUR" } }] },
  ] } };
  const c = d.canvases;
  const id = c.canvas({ name: "Morning", wall: { photo: "lake-mcdonald" } });
  const tile = c.addTile({ task: "fuel", label: "Euro95", sub: "national average", view, detail } as never, { ...ok({ source: [] }), json: { steps: { fuel: { days }, line: { items: [...days].reverse() } } } });
  c.place(id, tile, "wide");
  return tile;
}

test("Euro95 opened: its figure, chart and table header start where its rows do, on a computer and a phone, English and Dutch", { timeout: 120_000 }, async (t) => {
  const d = await door(t);
  const tile = euro95(d);
  for (const [lang, surface, width, height] of [["en", "glass", 1440, 900], ["nl", "paper", 1440, 900], ["en", "paper", 390, 844], ["nl", "glass", 390, 844]] as const) {
    const phone = width === 390 ? { isMobile: true, hasTouch: true } : {};
    const { page, problems } = await device(t, d, { lang, surface, viewport: { width, height }, ...phone });
    await page.evaluate((id) => (location.hash = `#/open/${id}`), tile);
    const s = page.getByRole("dialog", { name: /Euro95/ });
    await s.getByRole("heading", { level: 1, name: "Euro95" }).waitFor();
    await until(async () => (await s.locator(".yc-table .yc-items > .yc-it").count()) === 14);
    assert.deepEqual(await badly(page), [], `${lang} ${width}`);
    const lefts = await s.locator(".op-list").evaluate((list) => {
      const left = (q: string) => Math.round(list.querySelector(q)!.getBoundingClientRect().left);
      return { figure: left(".yc-r-figure"), chart: left(".yc-spark"), header: left(".yc-th .yc-td"), row: left(".yc-table .yc-items > .yc-it .yc-td"), sheet: Math.round(list.closest(".opened")!.getBoundingClientRect().left) };
    });
    const where = `${lang} ${width}: ${JSON.stringify(lefts)}`;
    assert.equal(lefts.figure, lefts.row, where);
    assert.equal(lefts.chart, lefts.row, where);
    assert.equal(lefts.header, lefts.row, where);
    assert.ok(lefts.figure - lefts.sheet >= 16, `clear of the sheet's edge: ${where}`);
    await shot(page, `f25b-euro95-open-${lang}-${surface}-${width}`);
    assert.deepEqual(problems, []);
  }
});

function week(d: StandInFrontDoor) {
  d.tasks.add({ ...task("week"), what: { steps: [{ id: "days", account: "acc-1", operation: "inbox" }] } });
  const start = Date.now() - 86_400_000;
  const days = Array.from({ length: 7 }, (_, i) => ({ day: new Date(start + i * 86_400_000).toISOString().slice(0, 10), temp: [6.5, 8, 9, 9.6, 9.6, 9.6, 9.6][i] }));
  const view = { type: "timeline", items: { $from: "days", path: "items" }, time: { $item: "day", as: "time" }, item: { type: "text", role: "body", value: { $item: "temp", as: "number", unit: "celsius" }, lines: 1 } };
  const c = d.canvases;
  const id = c.canvas({ name: "Morning", wall: { photo: "lake-mcdonald" } });
  const tile = c.addTile({ task: "week", label: "Week", sub: "Utrecht", view } as never, { ...ok({ source: [] }), json: { steps: { days: { items: days } } } });
  c.place(id, tile, "tall");
  return tile;
}

test("a timeline opened: every day's dot and the line drawn as on the canvas, no row divider in their place, on a computer and a phone", { timeout: 120_000 }, async (t) => {
  const d = await door(t);
  const tile = week(d);
  for (const [lang, surface, width, height] of [["en", "glass", 1440, 900], ["nl", "paper", 390, 844]] as const) {
    const phone = width === 390 ? { isMobile: true, hasTouch: true } : {};
    const { page, problems } = await device(t, d, { lang, surface, viewport: { width, height }, ...phone });
    const marks = (root: string) => page.locator(root).first().evaluate((r) => [...r.querySelectorAll<HTMLElement>(".yc-tl .yc-it")].map((it) => {
      const [b, a] = [getComputedStyle(it, "::before"), getComputedStyle(it, "::after")];
      const dot = [b.content, b.left, b.top, b.width, b.height, b.borderTopWidth, b.borderRadius, b.opacity].join(" ");
      const end = it.matches(":last-child") ? `stub ${a.height}` : `past ${Math.round(parseFloat(a.top) + parseFloat(a.height) - it.offsetHeight)}px`;
      const line = [a.content, a.left, a.top, end, a.width, a.borderTopWidth, a.opacity].join(" ");
      return { dot, line, pad: getComputedStyle(it).paddingLeft };
    }));
    const canvas = await marks(`.tile[data-tile="${tile}"]`);
    assert.equal(canvas.length, 7);
    await page.evaluate((id) => (location.hash = `#/open/${id}`), tile);
    const s = page.getByRole("dialog", { name: /Week/ });
    await s.getByRole("heading", { level: 1, name: "Week" }).waitFor();
    await until(async () => (await s.locator(".yc-tl .yc-it").count()) === 7);
    assert.deepEqual(await badly(page), [], `${lang} ${width}`);
    assert.deepEqual(await marks(".big-sheet.opened .op-list"), canvas, `${lang} ${width}: the dots and the line as on the canvas`);
    const lefts = await s.locator(".op-list").evaluate((list) => {
      const sheet = list.closest(".opened")!.getBoundingClientRect().left;
      return [...list.querySelectorAll(".yc-tl .yc-it")].map((it) => Math.round(it.getBoundingClientRect().left - sheet));
    });
    assert.equal(new Set(lefts).size, 1, `${lang} ${width}: ${lefts}`);
    assert.ok(lefts[0]! >= 16, `clear of the sheet's edge: ${lefts}`);
    await shot(page, `f26-week-open-${lang}-${surface}-${width}`);
    assert.deepEqual(problems, []);
  }
});


function mailbox(now = Date.now()) {
  const base = sampleMails(now);
  return Array.from({ length: 137 }, (_, i) => {
    const { text: _t, fromAddress: _f, ...m } = base[i % base.length]!;
    return { ...m, id: `m${i + 1}`, unread: i % 9 === 1, receivedAt: new Date(now - (i * 7 + 1) * 3_600_000).toISOString() };
  });
}

function pagingMorning(d: StandInFrontDoor, o: { most?: number } = {}) {
  const all = mailbox();
  const first = { steps: { inbox: { items: all.slice(0, 50) } } };
  d.tasks.add(task("mail"));
  d.engine.operations.push({ source: "webmail", id: "mail.open", title: "Open a mail", description: "One mail's whole text.", effect: "read", digest: "o".repeat(64), input: {}, output: {}, on: ["acc-1"], test: {} });
  const id = d.canvases.canvas({ name: "Morning", wall: { photo: "lake-mcdonald" } });
  const inbox = d.canvases.addTile(inboxTile("mail", "acc-1"), { ...ok(), json: first });
  d.canvases.place(id, inbox, "tall");
  const reddit = d.canvases.addTile(subredditTile(null, "acc-1"), { ...ok({ source: [] }), json: subredditResult() });
  d.canvases.place(id, reddit, "square");
  const c = d.canvases as unknown as { pager?: ListPager };
  const reads: number[] = [];
  let answer: (limit: number) => { output: unknown; end?: boolean } | { outcome: any } = (limit) => ({ output: { items: all.slice(0, limit) }, end: limit >= all.length });
  let gate: Promise<void> = Promise.resolve();
  let release = () => {};
  c.pager = {
    pages: (tile) => (tile === inbox ? { most: o.most ?? 500, step: 50, asked: 50 } : undefined),
    read: async (_tile, limit) => (reads.push(limit), await gate, answer(limit)),
  };
  return {
    inbox, reddit, all, reads,
    hold: () => void (gate = new Promise<void>((done) => (release = done))),
    release: () => release(),
    answer: (a: typeof answer) => void (answer = a),
  };
}

test("a list that reads further: near its end, or on Show 50 more, the next page comes under the list, reading, the end with how many, a mail of a later page opens; the row keeps its place and size; glass and paper, English and Dutch", { timeout: 180_000 }, async (t) => {
  const d = await door(t);
  const m = pagingMorning(d);
  d.canvases.reader = async (read) => ({ output: { subject: `Mail ${read.input.id}`, from: "Jan Smit", sentAt: new Date().toISOString(), text: `De tekst van ${read.input.id}.` } });
  const say = {
    en: { more: "Show 50 more", shown: (n: number) => `${n} shown`, reading: "Reading 50 more from Webmail…", end: "That's everything", failed: "Couldn't read more.", again: "Try again", sign: "Sign in again" },
    nl: { more: "Nog 50 tonen", shown: (n: number) => `${n} getoond`, reading: "Nog 50 ophalen uit Webmail…", end: "Dat is alles", failed: "Meer ophalen lukte niet.", again: "Opnieuw proberen", sign: "Opnieuw inloggen" },
  };
  for (const [lang, surface, width, height] of [["en", "glass", 1440, 900], ["nl", "paper", 390, 844], ["en", "paper", 1440, 900], ["nl", "glass", 390, 844]] as const) {
    const w = say[lang];
    const phone = width < 800;
    const { page, problems } = await device(t, d, { lang, surface, viewport: { width, height }, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
    const name = `w-page-${lang}-${surface}-${width}`;
    await page.evaluate((id) => (location.hash = `#/open/${id}`), m.inbox);
    const s = sheet(page);
    const rows = s.locator(".op-list [data-key]");
    const row = s.locator(".op-more");
    const box = async () => row.evaluate((el) => { const r = el.getBoundingClientRect(); const list = el.closest(".op-list")!.getBoundingClientRect(); return { h: Math.round(r.height), left: Math.round(r.left - list.left), w: Math.round(r.width) }; });
    const end = () => s.locator(".op-list").evaluate((el) => (el.scrollTop = el.scrollHeight));
    await until(async () => (await rows.count()) === 50);
    await row.getByText(w.more).waitFor();
    assert.equal(await row.locator(".n").textContent(), w.shown(50));
    await settled(page);
    const at = await box();
    assert.equal(at.h, 48);
    if (!phone && lang === "en" && surface === "glass") {
      m.hold();
      await row.focus();
      await page.keyboard.press("Enter");
      await row.getByText(w.reading).waitFor();
      await s.locator(".op-head .sx").focus();
      m.release();
      await until(async () => (await rows.count()) === 100);
      await page.waitForTimeout(100);
      assert.equal(await page.evaluate(() => document.activeElement?.classList.contains("sx")), true, "the focus stays on Close");
      m.hold();
      await row.click();
      await row.getByText(w.reading).waitFor();
      await rows.nth(40).focus();
      const key = await rows.nth(40).getAttribute("data-key");
      m.release();
      await until(async () => (await rows.count()) === 137);
      await page.waitForTimeout(100);
      assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.key), key, "the focus stays on that mail");
      await page.evaluate(() => (location.hash = "#/"));
      await page.evaluate((id) => (location.hash = `#/open/${id}`), m.inbox);
      await until(async () => (await rows.count()) === 50);
      await settled(page);
    }
    await shot(page, `${name}-offer`);

    m.hold();
    await end();
    await row.getByText(w.reading).waitFor();
    assert.deepEqual(await badly(page), [], `${name}: the end of the list, reading by itself`);
    assert.deepEqual(await box(), at, "reading: the same place and size");
    assert.equal(await rows.count(), 50, "the rows stay usable while it reads");
    await shot(page, `${name}-reading`);
    m.release();
    await until(async () => (await rows.count()) === 100);
    assert.equal(m.reads.at(-1), 100);
    assert.equal(await row.locator(".n").textContent(), w.shown(100));

    await row.click();
    await until(async () => (await rows.count()) === 137);
    await row.getByText(w.end).waitFor();
    assert.equal(await row.locator(".n").textContent(), w.shown(137));
    assert.deepEqual(await box(), at, "the end: the same place and size");
    await end();
    assert.deepEqual(await badly(page), [], `${name}: the end`);
    await shot(page, `${name}-end`);

    await rows.nth(120).click();
    await s.locator(".op-item .yc-r-head").getByText("Mail m121").waitFor();
    if (phone) await page.keyboard.press("Escape");

    await page.evaluate(() => (location.hash = "#/"));
    await page.evaluate((id) => (location.hash = `#/open/${id}`), m.inbox);
    await until(async () => (await rows.count()) === 50);
    m.answer(() => ({ outcome: { kind: "signed out", account: "anna@webmail.test" } }));
    await row.click();
    await row.getByText(w.sign).waitFor();
    assert.equal(await s.getByRole("link", { name: new RegExp(w.sign) }).getAttribute("href"), "#/sources/acc-1");
    assert.deepEqual(await box(), at, "signed out: the same place and size");
    assert.equal(await row.locator(".op-more-t").evaluate((el) => el.scrollWidth <= el.clientWidth), true, "its words whole");
    await shot(page, `${name}-signed-out`);
    m.answer(() => ({ outcome: { kind: "read failed", operation: "inbox", account: "anna@webmail.test", reason: "incomplete" } }));
    await page.evaluate(() => (location.hash = "#/"));
    await page.evaluate((id) => (location.hash = `#/open/${id}`), m.inbox);
    await until(async () => (await rows.count()) === 50);
    await row.click();
    await row.getByText(w.failed).waitFor();
    assert.deepEqual(await box(), at, "failed: the same place and size");
    await end();
    await shot(page, `${name}-failed`);
    m.answer((limit) => ({ output: { items: m.all.slice(0, limit) }, end: limit >= m.all.length }));
    await row.getByText(w.again).click();
    await until(async () => (await rows.count()) === 100);
    assert.deepEqual(problems, []);
    await page.close();
  }
});

test("a list read to its most says so, without a count; a widget whose read does not page has no row", { timeout: 90_000 }, async (t) => {
  const d = await door(t);
  const m = pagingMorning(d, { most: 100 });
  const { page, problems } = await device(t, d);
  await page.evaluate((id) => (location.hash = `#/open/${id}`), m.inbox);
  const s = sheet(page);
  const rows = s.locator(".op-list [data-key]");
  await until(async () => (await rows.count()) === 50);
  await s.locator(".op-more").click();
  await until(async () => (await rows.count()) === 100);
  await s.locator(".op-more").getByText("Showing the first 100").waitFor();
  assert.equal(await s.locator(".op-more .n").count(), 0);
  await page.evaluate(() => (location.hash = "#/"));
  await page.evaluate((id) => (location.hash = `#/open/${id}`), m.reddit);
  await page.getByRole("dialog", { name: /Reddit/ }).locator(".op-list [data-key]").first().waitFor();
  assert.equal(await page.locator(".op-more").count(), 0);
  assert.deepEqual(problems, []);
});
