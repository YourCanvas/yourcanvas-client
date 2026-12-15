import type { Outcome } from "@yourcanvas/protocol/codes";
import type { Binding, Block } from "@yourcanvas/protocol/widget/blocks";
import type { TileGiven } from "../../lib/canvases.ts";

export interface ItemRead {
  account: string;
  operation: string;
  input: Record<string, unknown>;
}
export type ItemReadAnswer = { output: unknown } | { outcome: Outcome };
export interface ListPager {
  pages(tile: number): { most: number; step: number; asked: number; key?: string } | undefined;
  read(tile: number, limit: number): Promise<{ output: unknown; end?: boolean } | { outcome: Outcome }>;
}

const mailRow = (lines: number): Block => ({
  type: "row", gap: "sm", align: "start", tap: "open", children: [
    { type: "avatar", name: { $item: "from" }, picture: { $item: "picture", as: "picture" }, size: "sm", priority: "low", slot: "Faces" },
    { type: "col", gap: "none", grow: true, children: [
      { type: "row", gap: "sm", align: "base", children: [
        { type: "dot", tone: "hi", when: { on: { $item: "unread" }, is: { equals: true } } },
        { type: "text", role: "title", value: { $item: "from" }, lines: 2, grow: true },
        { type: "text", role: "meta", value: { $item: "receivedAt", as: "time" } }] },
      { type: "text", role: "body", value: { $item: "subject" }, lines: 1 },
      { type: "text", role: "meta", value: { $item: "snippet" }, lines, priority: "low", slot: "Start of the text" }] }] });

export const inboxTile = (task: string | null, account: string, open = "mail.open"): TileGiven => ({
  task, label: "Inbox",
  view: { type: "col", gap: "sm", children: [
    { type: "text", role: "kicker", parts: [{ count: { $from: "inbox", path: "items", where: { field: "unread" } } }, " unread"], lines: 1, key: "value", slot: "Unread count" },
    { type: "repeat", items: { $from: "inbox", path: "items" }, fill: true, divide: true, more: "{n} more", empty: "Nothing in your inbox", item: mailRow(1) }] },
  detail: {
    view: { type: "repeat", items: { $from: "inbox", path: "items" }, divide: true, more: "{n} more", empty: "Nothing in your inbox", item: mailRow(2) },
    open: {
      read: { account, operation: open, input: { id: { $item: "id" } } },
      view: { type: "col", gap: "md", children: [
        { type: "text", role: "head", value: { $open: "subject" }, lines: 3 },
        { type: "row", gap: "sm", align: "center", children: [
          { type: "avatar", name: { $open: "from" }, picture: { $item: "picture", as: "picture" }, size: "md" },
          { type: "col", gap: "none", grow: true, children: [
            { type: "text", role: "title", value: { $open: "from" }, lines: 2 },
            { type: "text", role: "meta", value: { $open: "fromAddress" }, lines: 1 }] },
          { type: "text", role: "meta", value: { $open: "sentAt", as: "time" } }] },
        { type: "text", role: "body", value: { $open: "text" } }] },
    },
  },
});

const postRow = (body: boolean): Block => ({
  type: "row", gap: "sm", align: "start", tap: "open", children: [
    { type: "col", gap: "xs", grow: true, children: [
      { type: "text", role: "meta", parts: ["u/", { $item: "author" }, " · ", { $item: "created", as: "relative" }], lines: 2, priority: "low", slot: "Who and when" },
      { type: "text", role: "title", value: { $item: "title" }, lines: 3, key: "text" },
      ...(body ? [{ type: "text", role: "body", value: { $item: "text" }, lines: 3, when: { on: { $item: "text" }, is: { matches: "\\S" } } } as Block] : []),
      { type: "row", gap: "sm", wrap: true, slot: "Points and comments", children: [
        { type: "text", role: "meta", parts: [{ $item: "score", as: "number" }, " points"], lines: 1 },
        { type: "text", role: "meta", parts: [{ $item: "comments", as: "number" }, " comments"], lines: 1 }] }] },
    { type: "image", picture: { $item: "thumbnail", as: "picture" }, fit: "square", priority: "low", slot: "Pictures", when: { on: { $item: "thumbnail" }, is: { matches: "\\S" } } }] });

export const subredditTile = (task: string | null, account: string): TileGiven => ({
  task, label: "Reddit", sub: "r/Utrecht",
  view: { type: "repeat", items: { $from: "posts", path: "items" }, fill: true, divide: true, more: "{n} more", empty: "No posts yet", item: postRow(false) },
  detail: {
    view: { type: "repeat", items: { $from: "posts", path: "items" }, divide: true, more: "{n} more", empty: "No posts yet", item: postRow(true) },
    open: {
      read: { account, operation: "post.comments", input: { post: { $item: "post" }, limit: 50 } },
      view: { type: "col", gap: "md", children: [
        { type: "text", role: "meta", parts: ["r/", { $open: "subreddit" }, " · u/", { $open: "author" }, " · ", { $open: "created", as: "time" }], lines: 2 },
        { type: "text", role: "head", value: { $open: "title" }, lines: 4, tap: { link: { $open: "link" } } },
        { type: "image", picture: { $open: "picture", as: "picture" }, fit: "wide", when: { on: { $open: "picture" }, is: { matches: "\\S" } } },
        { type: "text", role: "body", value: { $open: "text" }, when: { on: { $open: "text" }, is: { matches: "\\S" } } },
        { type: "row", gap: "sm", wrap: true, children: [
          { type: "text", role: "meta", parts: [{ $open: "score", as: "number" }, " points"], lines: 1 },
          { type: "text", role: "meta", parts: [{ $open: "commentCount", as: "number" }, " comments"], lines: 1 }] },
        { type: "repeat", items: { $open: "comments" }, divide: true, more: "{n} more", empty: "No comments yet", item: { type: "col", gap: "xs", children: [
          { type: "text", role: "meta", parts: [{ $item: "author" }, " · ", { $item: "created", as: "relative" }], lines: 2 },
          { type: "text", role: "body", value: { $item: "text" } }] } }] },
    },
  },
});

const at = (now: number, h: number, m: number, daysAgo = 0) => new Date(new Date(now - daysAgo * 86_400_000).setHours(h, m, 0, 0)).toISOString();

export function sampleMails(now = Date.now()) {
  const mails = [
    { id: "m1", from: "Jan Smit", fromAddress: "jan@smitkeukens.nl", subject: "Offerte keuken", receivedAt: at(now, 8, 15), unread: false,
      text: "Hoi Anna,\n\nZoals beloofd de offerte voor de keuken. Ik heb de variant met het eiken werkblad genomen, en de inductieplaat van 80 cm waar we het over hadden.\n\nTotaal komt het op € 14.860 inclusief montage. De levertijd is nu zes weken; als je voor 15 december akkoord geeft, kunnen we half januari beginnen.\n\nKom je volgende week nog even langs in de showroom? Dan kiezen we samen de grepen. Donderdag na vier uur ben ik er.\n\nGroet,\nJan Smit\nSmit Keukens, Houten" },
    { id: "m2", from: "Studio Haven", fromAddress: "facturen@studiohaven.nl", subject: "Invoice 2026-114", receivedAt: at(now, 7, 40), unread: true,
      text: "Dear Anna,\n\nPlease find invoice 2026-114 for the November work attached. The amount of € 2.400 is due within 30 days.\n\nThank you for the good work together this year.\n\nKind regards,\nStudio Haven" },
    { id: "m3", from: "NS", fromAddress: "nieuws@ns.nl", subject: "Je reis naar Amersfoort op zondag", receivedAt: at(now, 18, 2, 1), unread: true,
      text: "Vanaf zondag rijden er twee extra intercity's per uur tussen Utrecht en Amersfoort.\n\nPlan je reis in de app voor de actuele tijden." },
    { id: "m4", from: "Marieke de Boer", fromAddress: "marieke.deboer@ziggo.nl", subject: "Re: Verjaardag zaterdag", receivedAt: at(now, 16, 40, 1), unread: false,
      text: "Leuk! Wij nemen de taart mee, neem jij de slingers?\n\nOm half drie bij ons, dan kunnen we nog even buiten zitten als het droog is." },
    { id: "m5", from: "Gemeente Utrecht", fromAddress: "noreply@utrecht.nl", subject: "Je afspraak op 9 december", receivedAt: at(now, 14, 12, 1), unread: false,
      text: "U heeft een afspraak gemaakt voor het ophalen van uw paspoort op 9 december om 10:20, Stadskantoor, Stadsplateau 1.\n\nNeem uw oude paspoort mee." },
    { id: "m6", from: "bol", fromAddress: "service@bol.com", subject: "Je bestelling is onderweg", receivedAt: at(now, 11, 5, 2), unread: false,
      text: "Goed nieuws! Je pakket wordt morgen tussen 10:00 en 13:00 bezorgd." },
    { id: "m7", from: "Thomas Visser", fromAddress: "thomas@vvevredenburg.nl", subject: "Notulen bewonersoverleg", receivedAt: at(now, 9, 30, 3), unread: false,
      text: "Hierbij de notulen van dinsdag. Volgende keer op 14 januari, bij Thomas thuis." },
  ];
  return mails.map(({ text, fromAddress, ...m }) => ({ ...m, snippet: ((t) => (t.length > 110 ? `${t.slice(0, 110).replace(/\s+\S*$/, "")}…` : t))(text.replace(/\s+/g, " ")), picture: null, fromAddress, text }));
}

export function samplePosts(now = Date.now(), pictures: (string | null)[] = []) {
  const ago = (h: number) => new Date(now - h * 3_600_000).toISOString();
  const posts = [
    { post: "t3_vredenburg", author: "fietsfan030", title: "Nieuwe fietsenstalling bij Vredenburg is eindelijk open", score: 412, comments: 87, created: ago(3),
      text: "", comment: [
        { author: "u/stadsfietser", created: ago(3), text: "Eindelijk. 4.000 plekken en je kunt er direct vanaf de Catharijnesingel in. Wel opletten: na 24 uur betaal je." },
        { author: "u/fietsfan030", created: ago(2), text: "Klopt, de eerste 24 uur zijn gratis. Daarna € 1,35 per dag." },
        { author: "u/marloes_u", created: ago(2), text: "Is er ook plek voor bakfietsen? Bij Jaarbeursplein is het altijd vol." }] },
    { post: "t3_kat", author: "oudegracht_bewoner", title: "Gevonden: grijze kat bij de Oudegracht, wie mist hem?", score: 230, comments: 19, created: ago(5),
      text: "Zat vanochtend bij de Weerdsluis, heel lief, met een blauw bandje zonder penning.", comment: [
        { author: "u/kattenmens", created: ago(4), text: "Al bij de dierenambulance gemeld? Die houden een lijst bij." }] },
    { post: "t3_lombok", author: "nieuwinutrecht", title: "Waar kan ik zondagochtend goed ontbijten in Lombok?", score: 156, comments: 64, created: ago(6), text: "", comment: [] },
    { post: "t3_singel", author: "030nieuws", title: "Werkzaamheden Catharijnesingel: brug dicht tot februari", score: 98, comments: 41, created: ago(8), text: "", comment: [] },
  ];
  return posts.map((p, i) => ({ ...p, thumbnail: pictures[i % Math.max(1, pictures.length)] ?? null }));
}

export const inboxResult = (now = Date.now()) => ({ steps: { inbox: { items: sampleMails(now).map(({ text: _t, fromAddress: _f, ...m }) => m) } } });
export const subredditResult = (now = Date.now(), pictures: (string | null)[] = []) =>
  ({ steps: { posts: { items: samplePosts(now, pictures).map(({ comment: _c, ...p }) => p) } } });

const chatRow: Block = {
  type: "row", gap: "sm", align: "start", tap: "open", children: [
    { type: "avatar", name: { $item: "name" }, size: "sm", priority: "low", slot: "Faces" },
    { type: "col", gap: "none", grow: true, children: [
      { type: "row", gap: "sm", align: "base", children: [
        { type: "text", role: "title", value: { $item: "name" }, lines: 1, grow: true },
        { type: "text", role: "meta", value: { $item: "lastAt", as: "time" } }] },
      { type: "row", gap: "sm", align: "center", children: [
        { type: "text", role: "body", parts: [{ $item: "lastSender" }, { cases: { on: { $item: "lastSender" }, when: [{ is: { matches: "\\S" }, value: " · " }], otherwise: "" } }, { $item: "lastMessage" }], lines: 2, grow: true },
        { type: "badge", value: { $item: "unread", as: "number" }, tone: "hi", when: { on: { $item: "unread" }, is: { above: 0 } } }] }] }],
};
const chatOpened = (items: string, media: Binding): Block => ({
  type: "col", gap: "md", children: [
    { type: "text", role: "head", value: { $item: "name" }, lines: 2 },
    { type: "thread", items: { $open: items }, text: { $item: "text" }, media, at: { $item: "at", as: "time" }, sender: { $item: "sender" }, mine: { $item: "fromMe" }, more: "{n} older", empty: "No messages to show" }],
});
const chatList = (from: string, empty: string): Block => ({ type: "repeat", items: { $from: from, path: "items" }, fill: true, divide: true, more: "{n} more", empty, item: chatRow });

export const whatsappTile = (task: string | null, account: string): TileGiven => ({
  task, label: "Chats",
  view: chatList("picked", "No recent messages from them"),
  detail: {
    open: {
      read: { account, operation: "chat.messages", input: { chat: { $item: "name" } } },
      view: chatOpened("messages", { cases: { on: { $item: "media" }, when: [{ is: { equals: "image" }, value: "Photo" }, { is: { equals: "video" }, value: "Video" }, { is: { equals: "sticker" }, value: "Sticker" }], otherwise: "Attachment" } }),
    },
  },
});

export const telegramTile = (task: string | null, account: string): TileGiven => ({
  task, label: "Unread", sub: "Telegram",
  view: chatList("unread", "All caught up"),
  detail: { open: { read: { account, operation: "chat.messages", input: { chat: { $item: "id" } } }, view: chatOpened("items", "Attachment") } },
});

const clock = (now: number, h: number, m: number, daysAgo = 0) => at(now, h, m, daysAgo);
export function sampleChats(now = Date.now()) {
  const me = "Anna de Vries";
  const whatsapp: Record<string, Array<Record<string, unknown>>> = {
    "Priya Shah": [
      { sender: "Priya Shah", text: "Hi! Are we still on for Saturday?", at: clock(now, 18, 2, 1), fromMe: false, media: null },
      { sender: "Priya Shah", text: "I can bring the board games", at: clock(now, 18, 3, 1), fromMe: false, media: null },
      { sender: me, text: "Yes, 7 pm at mine. Bring the one with the trains!", at: clock(now, 18, 20, 1), fromMe: true, media: null },
      { sender: me, text: "Tom is coming too", at: clock(now, 18, 21, 1), fromMe: true, media: null },
      { sender: "Priya Shah", text: "Great, see you then", at: clock(now, 18, 40, 1), fromMe: false, media: null },
      { sender: "Priya Shah", text: "Should I pick up anything for dinner on the way?", at: clock(now, 18, 42, 1), fromMe: false, media: null },
      { sender: me, text: "We're making pasta and a big salad, so just yourselves", at: clock(now, 18, 55, 1), fromMe: true, media: null },
      { sender: me, text: "Actually, maybe some sparkling water if you pass the shop", at: clock(now, 18, 56, 1), fromMe: true, media: null },
      { sender: "Priya Shah", text: "Will do! And I'm testing a lemon cake recipe tonight", at: clock(now, 19, 10, 1), fromMe: false, media: null },
      { sender: "", text: "", at: null, fromMe: false, media: "image" },
      { sender: "Priya Shah", text: "The cake for Saturday. Practice round, it did not survive the evening", at: clock(now, 9, 12), fromMe: false, media: null },
      { sender: me, text: "That looks amazing. Save me a piece of the real one", at: clock(now, 9, 30), fromMe: true, media: null },
      { sender: me, text: "Do we need extra chairs from the balcony?", at: clock(now, 10, 5), fromMe: true, media: null },
      { sender: "Priya Shah", text: "Four is plenty, Sam is out of town this weekend", at: clock(now, 10, 18), fromMe: false, media: null },
      { sender: "Priya Shah", text: "Is it still on? I'll bring the games and the cake", at: clock(now, 11, 52), fromMe: false, media: null },
    ],
    "Climbing crew": [
      { sender: "Jonas", text: "Thursday evening bouldering again?", at: clock(now, 19, 15, 1), fromMe: false, media: null },
      { sender: "Nora", text: "Yes, I want another go at the yellow overhang", at: clock(now, 19, 22, 1), fromMe: false, media: null },
      { sender: me, text: "Count me in, I can be there by 19:30", at: clock(now, 19, 40, 1), fromMe: true, media: null },
      { sender: "Jonas", text: "The wall is booked for Thursday at 19:30, who is in?", at: clock(now, 11, 40), fromMe: false, media: null },
    ],
    Mum: [
      { sender: "Mum", text: "We made it home before the rain started", at: clock(now, 17, 30, 1), fromMe: false, media: null },
      { sender: me, text: "Good timing! Thanks for coming over", at: clock(now, 17, 45, 1), fromMe: true, media: null },
      { sender: "Mum", text: "Did you get the photos from Sunday?", at: clock(now, 10, 15), fromMe: false, media: null },
    ],
  };
  const telegram: Record<string, Array<Record<string, unknown>>> = {
    "c-bookclub": [
      { sender: "Hanna", text: "Next book is The Overstory. Plenty of time to read it", at: clock(now, 20, 10, 2), fromMe: false, media: false },
      { sender: "", text: "We meet on the 18th, at my place", at: clock(now, 20, 11, 2), fromMe: false, media: false },
      { sender: "", text: "Doors open from 19:30, tea and cake ready", at: clock(now, 20, 12, 2), fromMe: false, media: false },
      { sender: "Jonas", text: "Count me in", at: clock(now, 20, 30, 2), fromMe: false, media: false },
      { sender: "", text: "Been meaning to read that one all year", at: clock(now, 20, 31, 2), fromMe: false, media: false },
      { sender: "", text: "Me too. I'll bring snacks", at: clock(now, 20, 45, 2), fromMe: true, media: false },
      { sender: "", text: "Olives and some sourdough crackers", at: clock(now, 20, 46, 2), fromMe: true, media: false },
      { sender: "Marloes", text: "Can someone lend me a copy?", at: clock(now, 8, 5, 1), fromMe: false, media: false },
      { sender: "", text: "", at: clock(now, 8, 6, 1), fromMe: false, media: true },
      { sender: "Hanna", text: "I have a spare one, I'll drop it off on Thursday", at: clock(now, 9, 0, 1), fromMe: false, media: false },
      { sender: "", text: "Around five if you're home", at: clock(now, 9, 1, 1), fromMe: false, media: false },
      { sender: "Jonas", text: "Halfway through. The first chapter about the chestnut tree is beautiful", at: clock(now, 7, 55), fromMe: false, media: false },
      { sender: "", text: "You can tell he spent years researching botany", at: clock(now, 7, 56), fromMe: false, media: false },
      { sender: "Marloes", text: "Don't spoil it, I'm only on page 40!", at: clock(now, 7, 58), fromMe: false, media: false },
    ],
    "c-family": [
      { sender: "Dad", text: "Anyone bringing dessert this week?", at: clock(now, 18, 10, 1), fromMe: false, media: false },
      { sender: me, text: "I can bake an apple crumble", at: clock(now, 18, 30, 1), fromMe: true, media: false },
      { sender: "Dad", text: "Dinner at 6 on Sunday", at: clock(now, 7, 20), fromMe: false, media: false },
    ],
  };
  const withIds = (chat: string, list: Array<Record<string, unknown>>) => list.map((m, i) => ({ id: `${chat}-${i}`, ...m }));
  const picked = [
    { name: "Priya Shah", lastMessage: "Is it still on? I'll bring the games and the cake", lastSender: "", lastAt: clock(now, 11, 52), unread: 2, muted: false, pinned: true },
    { name: "Climbing crew", lastMessage: "The wall is booked for Thursday at 19:30, who is in?", lastSender: "Jonas", lastAt: clock(now, 11, 40), unread: 7, muted: false, pinned: false },
    { name: "Mum", lastMessage: "Did you get the photos from Sunday?", lastSender: "", lastAt: clock(now, 10, 15), unread: 1, muted: false, pinned: false },
  ];
  const unread = [
    { id: "c-bookclub", name: "Book club", lastMessage: "Don't spoil it, I'm only on page 40!", lastSender: "Marloes", lastAt: clock(now, 7, 58), unread: 5 },
    { id: "c-family", name: "Family", lastMessage: "Dinner at 6 on Sunday", lastSender: "Dad", lastAt: clock(now, 7, 20), unread: 2 },
  ];
  return {
    picked, unread,
    whatsapp: (chat: string) => (whatsapp[chat] ? withIds(chat, whatsapp[chat]) : undefined),
    telegram: (chat: string) => (telegram[chat] ? withIds(chat, telegram[chat]) : undefined),
  };
}
export const whatsappResult = (now = Date.now()) => ({ steps: { picked: { items: sampleChats(now).picked } } });
export const telegramResult = (now = Date.now()) => ({ steps: { unread: { items: sampleChats(now).unread } } });

export function sampleItemRead(wait = 900, now = Date.now(), pictures: (string | null)[] = []) {
  return async (read: ItemRead): Promise<ItemReadAnswer> => {
    await new Promise((done) => setTimeout(done, wait));
    if (read.operation === "mail.open") {
      const m = sampleMails(now).find((x) => x.id === read.input.id);
      if (m) return { output: { subject: m.subject, from: m.from, fromAddress: m.fromAddress, sentAt: m.receivedAt, text: m.text } };
    }
    if (read.operation === "post.comments") {
      const p = samplePosts(now, pictures).find((x) => x.post === read.input.post);
      if (p) {
        return { output: { subreddit: "Utrecht", author: p.author, created: p.created, title: p.title, link: `https://old.reddit.com/r/Utrecht/comments/${p.post.slice(3)}/`,
          picture: p.thumbnail, text: p.text, score: p.score, commentCount: p.comments, comments: p.comment } };
      }
    }
    if (read.operation === "chat.messages") {
      const chats = sampleChats(now);
      const chat = String(read.input.chat);
      const telegram = chats.telegram(chat);
      if (telegram) return { output: { items: telegram } };
      const whatsapp = chats.whatsapp(chat);
      if (whatsapp) return { output: { messages: whatsapp } };
    }
    return { outcome: { kind: "read failed", operation: read.operation, account: read.account, reason: "incomplete" } };
  };
}
