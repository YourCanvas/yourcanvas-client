import type { Client } from "../lib/client.ts";
import { answer } from "../lib/errors.ts";
import type { Notice, NoticeLang } from "../lib/notices.ts";

const KEY = "yourcanvas-client-notices";
export const NOTICES_WORKER = "/client/notices-worker.js";

export type NoticePermission = "on" | "off" | "blocked" | "unsupported";

interface CapacitorLocalNotifications {
  checkPermissions?(): Promise<{ display: string }>;
  requestPermissions(): Promise<{ display: string }>;
  schedule(o: { notifications: { id: number; title: string; body: string; extra: { place: string }; isExactNotification: false }[] }): Promise<unknown>;
  addListener(event: "localNotificationActionPerformed", on: (a: { notification: { extra?: { place?: unknown } } }) => void): unknown;
}

const inApp = () => (globalThis as { Capacitor?: { Plugins?: { LocalNotifications?: CapacitorLocalNotifications } } }).Capacitor?.Plugins?.LocalNotifications;
export const noticesInApp = () => inApp() !== undefined;
const inBrowser = () => typeof Notification !== "undefined";
const kept = () => localStorage.getItem(KEY) === "on";
let appDisplay: string | undefined;

export function pageNotices(): NoticePermission {
  if (inApp()) {
    if (appDisplay === "denied") return "blocked";
    if (appDisplay !== undefined && appDisplay !== "granted") return "off";
    return kept() ? "on" : "off";
  }
  if (!inBrowser()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  return Notification.permission === "granted" && kept() ? "on" : "off";
}

export async function readPageNotices(): Promise<NoticePermission> {
  const app = inApp();
  if (app?.checkPermissions) {
    try {
      appDisplay = (await app.checkPermissions()).display;
    } catch {
    }
  }
  return pageNotices();
}

export async function switchPageNotices(on: boolean): Promise<NoticePermission> {
  if (!on) {
    localStorage.removeItem(KEY);
    return pageNotices();
  }
  const app = inApp();
  if (app) {
    const { display } = await app.requestPermissions();
    appDisplay = display;
    if (display !== "granted") return "blocked";
  } else if (!inBrowser()) return "unsupported";
  else if ((await Notification.requestPermission()) !== "granted") return pageNotices();
  // Android's browser shows a notice only through a worker, which it refuses from a certificate it does not trust.
  else if (/Android/.test(navigator.userAgent) && !(await noticesWorker())) return "unsupported";
  localStorage.setItem(KEY, "on");
  void noticesWorker();
  return pageNotices();
}

// A phone's browser shows a notice only through a service worker. A browser that refuses one (a certificate it does not
// trust) shows it from the page.
let worker: Promise<ServiceWorkerRegistration | undefined> | undefined;
export function noticesWorker(): Promise<ServiceWorkerRegistration | undefined> {
  if (inApp() || !navigator.serviceWorker) return Promise.resolve(undefined);
  return (worker ??= navigator.serviceWorker.register(NOTICES_WORKER).then(async (r) => {
    const coming = r.installing ?? r.waiting;
    if (!r.active && coming) await new Promise<void>((done) => coming.addEventListener("statechange", () => ["activated", "redundant"].includes(coming.state) && done()));
    if (!r.active) throw new Error("The notices' worker did not start.");
    return r;
  }).catch(() => (worker = undefined)));
}

const placeOf = (place: unknown) => (typeof place === "string" && place.startsWith("#/") ? place : undefined);
const idOf = (tag: string) => [...tag].reduce((h, c) => (h * 31 + c.charCodeAt(0)) | 0, 7) & 0x7fffffff;

const away = () => pageNotices() === "on" && !(document.visibilityState === "visible" && document.hasFocus());

export async function showPageNotice(notice: Notice): Promise<void> {
  if (!away()) return;
  const { title, body, tag, place } = notice;
  const app = inApp();
  // Not an exact alarm: without that permission Android would first open its Alarms & reminders screen, which waits
  // until the app is in front again, so the notice came only then.
  if (app) return void (await app.schedule({ notifications: [{ id: idOf(tag), title, body, extra: { place }, isExactNotification: false }] }));
  const registration = await noticesWorker();
  if (!away()) return;
  if (registration) return registration.showNotification(title, { body, tag, data: { place } });
  const shown = new Notification(title, { body, tag });
  shown.onclick = () => {
    window.focus();
    location.hash = place;
    shown.close();
  };
}

export function followNoticeTaps(): void {
  const go = (place: unknown) => {
    const to = placeOf(place);
    if (to) location.hash = to;
  };
  inApp()?.addListener("localNotificationActionPerformed", (a) => go(a.notification.extra?.place));
  navigator.serviceWorker?.addEventListener("message", (e: MessageEvent<{ place?: unknown } | null>) => go(e.data?.place));
  navigator.serviceWorker?.startMessages();
  if (pageNotices() === "on") void noticesWorker();
}

export interface ProgramNotices {
  system: boolean;
  on: boolean;
}

export async function readProgramNotices(client: Client): Promise<ProgramNotices> {
  return answer(await client.sender.send("GET", "/program/notices"));
}

export async function switchProgramNotices(client: Client, on: boolean, lang?: NoticeLang): Promise<ProgramNotices> {
  return answer(await client.sender.send("PUT", "/program/notices", JSON.stringify({ on, ...(lang ? { lang } : {}) })));
}

export async function setProgramNoticesLang(client: Client, lang: NoticeLang): Promise<void> {
  await client.sender.send("PUT", "/program/notices", JSON.stringify({ lang })).catch(() => {});
}
