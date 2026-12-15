import { spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Client } from "../lib/client.ts";
import { noticeFor, type EngineStream, type Notice, type NoticeLang } from "../lib/notices.ts";
import { homePaths, prepareHome } from "./home.ts";

export interface NoticeSender {
  ask(): Promise<void>;
  post(notice: Notice, opening: string): Promise<void>;
}

export const HELPER_APP = fileURLToPath(new URL("../../build/yourcanvas-notices.app", import.meta.url));

/** The helper app, run with one request as JSON on its standard input (never in its arguments, which `ps` shows). */
function helperNotices(app: string, timeoutMs = 15_000): NoticeSender {
  const run = (request: Record<string, unknown>, ms: number, refused: string) => new Promise<void>((resolve, reject) => {
    const child = spawn(path.join(app, "Contents", "MacOS", "yourcanvas-notices"), [], { stdio: ["pipe", "ignore", "ignore"] });
    const timer = setTimeout(() => child.kill(), ms);
    child.on("error", (error) => (clearTimeout(timer), reject(error)));
    child.on("exit", (code) => (clearTimeout(timer), code === 0 ? resolve() : reject(new Error(refused))));
    child.stdin.end(JSON.stringify(request));
  });
  return {
    // The system asks the person once; give them time to answer.
    ask: () => run({ ask: true }, 120_000, "This Mac does not allow notices from Your Canvas. Allow them in System Settings, under Notifications, then switch them on here again."),
    post: (n, opening) => run({ tag: n.tag, title: n.title, body: n.body, open: opening }, timeoutMs, "The system did not take the notice."),
  };
}

export function systemNotices(platform: NodeJS.Platform = process.platform, app = HELPER_APP): NoticeSender | undefined {
  return platform === "darwin" && existsSync(app) ? helperNotices(app) : undefined;
}

function readNoticesFile(home: string): { on?: boolean; lang?: NoticeLang } {
  const file = homePaths(home).notices;
  if (!existsSync(file)) return {};
  try {
    return JSON.parse(readFileSync(file, "utf8")) as { on?: boolean; lang?: NoticeLang };
  } catch {
    return {};
  }
}

export function noticesOn(home: string): boolean {
  return readNoticesFile(home).on === true;
}

export function noticesLang(home: string): NoticeLang {
  const kept = readNoticesFile(home).lang;
  if (kept === "en" || kept === "nl") return kept;
  const sys = Intl.DateTimeFormat().resolvedOptions().locale.toLowerCase().split("-")[0];
  return sys === "nl" ? "nl" : "en";
}

export function setNoticesOn(home: string, on: boolean, lang?: NoticeLang): void {
  prepareHome(home);
  const before = readNoticesFile(home);
  const next = { on, ...(lang ? { lang } : before.lang ? { lang: before.lang } : {}) };
  writeFileSync(homePaths(home).notices, `${JSON.stringify(next)}\n`, { mode: 0o600 });
}

export function setNoticesLang(home: string, lang: NoticeLang): void {
  prepareHome(home);
  const before = readNoticesFile(home);
  writeFileSync(homePaths(home).notices, `${JSON.stringify({ on: before.on === true, lang })}\n`, { mode: 0o600 });
}

export function followNotices(client: Client, sender: NoticeSender, base: string, lang: () => NoticeLang = () => "en") {
  let closed = false;
  const on = (stream: EngineStream) => ({
    onEvent: (event: Parameters<typeof noticeFor>[1]) => {
      void noticeFor(stream, event, client, lang()).then((n) => (n && !closed ? sender.post(n, `${base}/${n.place}`) : undefined)).catch(() => {});
    },
    onEnd: () => close(),
  });
  const streams = [client.connectionEvents(on("connection")), client.assistantEvents(on("assistant"))];
  const close = () => {
    closed = true;
    for (const s of streams) s.close();
  };
  return { close };
}
