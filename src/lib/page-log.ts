import { DIAGNOSIS_LINES, scrub } from "@yourcanvas/protocol/diagnosis";

const KEY = "yourcanvas-page-log";

declare const __YC_VERSION__: string | undefined;

export const PAGE_VERSION: string = typeof __YC_VERSION__ === "string" ? __YC_VERSION__ : "0.0.0";

function read(store: Storage | undefined): string[] {
  try {
    const kept = JSON.parse(store?.getItem(KEY) ?? "[]");
    return Array.isArray(kept) ? kept.filter((l): l is string => typeof l === "string") : [];
  } catch {
    return [];
  }
}

export function pageLog(line: string, { store = globalThis.localStorage, now = () => new Date() }: { store?: Storage; now?: () => Date } = {}): void {
  try {
    store?.setItem(KEY, JSON.stringify([...read(store), `${now().toISOString()} ${scrub(line)}`].slice(-DIAGNOSIS_LINES)));
  } catch {}
}

export const pageLines = (store: Storage | undefined = globalThis.localStorage): string[] => read(store);

export function keepPageLog(): void {
  pageLog("The page is open.");
  addEventListener("error", (e) => pageLog(`Something went wrong on the page: ${e.message}`));
  addEventListener("unhandledrejection", (e) => pageLog(`Something went wrong on the page: ${e.reason instanceof Error ? e.reason.message : String(e.reason)}`));
}
