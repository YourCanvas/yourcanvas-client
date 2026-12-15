import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { chromium, type Browser, type BrowserContextOptions } from "playwright-core";
import type { Task } from "../../src/lib/types.ts";
import type { ItemRead } from "../../src/page/demo/opened.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { pairFromLink, settled } from "../support/intro.ts";
import { shot } from "../support/shots.ts";
import { standInFrontDoor, type StandInFrontDoor } from "../stand-ins/front-door.ts";

let browser: Browser;
test.before(async () => void (browser = await chromium.launch({ headless: true })));
test.after(() => browser?.close());

const NOW = Date.now();
const id = (n: number) => n.toString(16).padStart(2, "0").repeat(32);
const photo = (file: string) => ({ type: "image/jpeg", bytes: readFileSync(new URL(`../../src/page/wall/${file}.jpg`, import.meta.url)) });
const CLIP = { type: "video/webm", bytes: readFileSync(new URL("../support/clip.webm", import.meta.url)) };
const [FOREST, LAKE, CITY, DENALI, JONAS, NORA, CLIP_ID] = [1, 2, 3, 4, 10, 11, 20].map(id);
const at = (minutesAgo: number) => new Date(NOW - minutesAgo * 60_000).toISOString();
const none = { avatar: null, photos: [], picture: null, clip: null, kind: null, duration: "", link: null };

const MESSAGES = [
  { ...none, sender: "Jonas", text: "Saturday's hike, finally sorted the photos", at: at(190), fromMe: false, avatar: JONAS, photos: [{ picture: FOREST }, { picture: LAKE }, { picture: DENALI }] },
  { ...none, sender: "", text: "", at: at(189), fromMe: false, avatar: JONAS, photos: [{ picture: CITY }] },
  { ...none, sender: "Nora", text: "That view from the top!", at: at(150), fromMe: false, avatar: NORA },
  { ...none, sender: "", text: "", at: at(149), fromMe: false, avatar: NORA, picture: FOREST, clip: CLIP_ID, kind: "gif" },
  { ...none, sender: "", text: "Wind at the summit", at: at(148), fromMe: false, avatar: NORA, picture: LAKE, clip: CLIP_ID, kind: "video", duration: "0:02" },
  { ...none, sender: "", text: "Me too, on the way back", at: at(80), fromMe: true, photos: [{ picture: LAKE }] },
  { ...none, sender: "Jonas", text: "The whole descent, in one go", at: at(40), fromMe: false, avatar: JONAS, picture: DENALI, kind: "video", duration: "3:12", link: "https://t.me/c/1/2" },
  { ...none, sender: "", text: "Same route next month?", at: at(39), fromMe: false, avatar: JONAS },
];

const TILE = {
  task: "chats", label: "Unread", sub: "Telegram",
  view: { type: "repeat", items: { $from: "unread", path: "items" }, fill: true, divide: true, item: { type: "row", gap: "sm", align: "start", tap: "open", children: [
    { type: "avatar", name: { $item: "name" }, picture: { $item: "picture", as: "picture" }, size: "sm" },
    { type: "col", gap: "none", grow: true, children: [{ type: "text", role: "title", value: { $item: "name" }, lines: 1 }, { type: "text", role: "body", value: { $item: "lastMessage" }, lines: 1 }] }] } },
  detail: { open: {
    read: { account: "acc-tg", operation: "chat.messages", input: { chat: { $item: "id" } } },
    view: { type: "col", gap: "md", children: [
      { type: "text", role: "head", value: { $item: "name" }, lines: 2 },
      { type: "thread", items: { $open: "items" }, text: { $item: "text" }, media: "Attachment", at: { $item: "at", as: "time" }, sender: { $item: "sender" }, mine: { $item: "fromMe" },
        avatar: { $item: "avatar", as: "picture" }, pictures: { items: { $item: "photos" }, picture: { $item: "picture", as: "picture" } }, picture: { $item: "picture", as: "picture" },
        clip: { $item: "clip", as: "picture" }, motion: { $item: "kind" }, duration: { $item: "duration" }, link: { $item: "link" }, more: "{n} older", empty: "No messages to show" }] } } },
};

function setup(d: StandInFrontDoor) {
  d.tasks.add({ name: "chats", kind: "fixed run", what: { steps: [{ id: "unread", account: "acc-tg", operation: "unread.list" }] }, accounts: ["acc-tg"], when: "by hand", on: true } as Task);
  d.engine.operations.push({ source: "telegram", id: "chat.messages", title: "Read a chat", description: "One chat's messages.", effect: "read", digest: "c".repeat(64), input: {}, output: {}, on: ["acc-tg"], test: {} });
  for (const [k, file] of [[FOREST, "misty-forest"], [LAKE, "lake-mcdonald"], [CITY, "city-blue-hour"], [DENALI, "denali"], [JONAS, "city-blue-hour"], [NORA, "lake-mcdonald"]] as const) d.engine.pictures.set(k, photo(file));
  d.engine.pictures.set(CLIP_ID, CLIP);
  const c = d.canvases;
  const canvas = c.canvas({ name: "Morning", wall: { photo: "lake-mcdonald" } });
  const items = [{ id: "c-hike", name: "Hiking club", lastMessage: "Same route next month?", picture: FOREST }];
  const tile = c.addTile(TILE as never, { at: NOW - 60_000, run: 1, problem: null, running: false, source: [{ account: "acc-tg", source: "telegram", name: "@annadv" }], json: { steps: { unread: { items } } } } as never);
  c.place(canvas, tile, "tall");
  c.reader = async (read: ItemRead) => (read.operation === "chat.messages" ? { output: { items: MESSAGES } } : { outcome: { kind: "read failed", operation: read.operation, account: read.account, reason: "incomplete" } }) as never;
  return tile;
}

async function device(t: TestContext, d: StandInFrontDoor, o: BrowserContextOptions & { lang: "en" | "nl"; surface: "glass" | "paper" | "dark" }) {
  const { lang, surface, ...options } = o;
  const context = await browser.newContext({ ignoreHTTPSErrors: true, locale: "en-US", ...options });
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
  return { page, problems };
}

test("a chat shows its faces, pictures, a GIF that loops in place, a clip to tap and a long video that opens on the site; a picture opens larger; computer and phone, English and Dutch", { timeout: 180_000 }, async (t) => {
  const d = await standInFrontDoor(testDir(t), { client: await builtClient() });
  t.after(() => d.close());
  const tile = setup(d);
  for (const [surface, viewport, lang] of [["glass", { width: 1440, height: 900 }, "en"], ["paper", { width: 1440, height: 900 }, "nl"], ["glass", { width: 390, height: 844 }, "en"], ["dark", { width: 390, height: 844 }, "nl"]] as const) {
    const phone = viewport.width < 600;
    const { page, problems } = await device(t, d, { lang, surface, viewport, ...(phone ? { isMobile: true, hasTouch: true } : {}) });
    const name = `${surface}-${lang}-${viewport.width}`;
    await page.evaluate((x) => (location.hash = `#/open/${x}`), tile);
    const s = page.getByRole("dialog", { name: "Unread" });
    const row = s.locator(".op-list [data-key]").first();
    await (phone ? row.tap() : row.click());
    const th = s.locator(".op-item .yc-thread");
    await th.locator(".yc-th-m").last().waitFor();
    const loaded = () => th.evaluate((x) => [x.querySelectorAll("img.yc-th-img, .yc-th-pics img, .yc-th-face img").length, ...[...x.querySelectorAll("video")].map((v) => v.readyState)].join(" "));
    await until(async () => (await loaded()) === "11 4 4", 15_000).catch(async (e) => assert.fail(`${name}: ${await loaded()} ${e}`));
    assert.equal(await th.locator(".yc-th-face").count(), 3, `${name}: a face beside each run of theirs`);
    assert.deepEqual(await th.locator(".yc-th-pics").evaluateAll((g) => g.map((x) => (x as HTMLElement).dataset.n)), ["3"], `${name}: an album two by two`);
    assert.equal(await th.locator(".yc-th-media").count(), 0, `${name}: no media words under a picture`);
    await settled(page);
    await shot(page, `chat-media-${name}`);
    // The browser plays a muted looping clip only while it is in sight.
    await th.locator("video.yc-th-clip").first().scrollIntoViewIfNeeded();
    await until(async () => th.locator("video.yc-th-clip").first().evaluate((v: HTMLVideoElement) => !v.paused), 5_000);
    const clips = await th.locator("video.yc-th-clip").evaluateAll((vs) => vs.map((v) => { const x = v as HTMLVideoElement; return [x.controls, x.autoplay, x.muted, x.loop, x.paused, x.src.startsWith("blob:")]; }));
    assert.deepEqual(clips, [[false, true, true, true, false, true], [true, false, false, false, true, true]], `${name}: a GIF loops muted in place, a video's clip waits for a tap with its controls`);
    const long = th.locator(".yc-th-pic[data-tap=link]");
    assert.equal(await long.getAttribute("role"), "link");
    assert.match((await long.textContent()) ?? "", /3:12/);
    await shot(page, `chat-media-${name}-gif`);
    const gif = th.locator("video.yc-th-clip").first();
    await (phone ? gif.tap() : gif.click());
    await until(async () => gif.evaluate((v: HTMLVideoElement) => v.paused && !!(v.parentElement!.querySelector(".yc-th-play") as HTMLElement).checkVisibility()), 5_000)
      .catch(() => assert.fail(`${name}: a GIF paused by a tap says so`));
    await gif.focus();
    await page.keyboard.press("Enter");
    await until(async () => gif.evaluate((v: HTMLVideoElement) => !v.paused), 5_000);
    const larger = th.locator(".yc-th-pics img").first();
    await (phone ? larger.tap() : larger.click());
    const box = page.locator("dialog.op-lightbox[open] img");
    await box.waitFor();
    assert.ok((await box.getAttribute("src"))?.startsWith("blob:"), `${name}: the picture already loaded, larger`);
    await shot(page, `chat-media-${name}-larger`);
    await page.keyboard.press("Escape");
    await page.locator("dialog.op-lightbox").waitFor({ state: "detached" });
    assert.deepEqual(problems, []);
  }
});
