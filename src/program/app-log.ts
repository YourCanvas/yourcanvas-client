import { appendFileSync, closeSync, existsSync, openSync, readSync, renameSync, statSync } from "node:fs";
import { hostname, userInfo } from "node:os";
import { DIAGNOSIS_LINES, scrubLines } from "@yourcanvas/protocol/diagnosis";
import { homePaths, prepareHome } from "./home.ts";

export const MAX_BYTES = 1024 * 1024;

export function appLog(home: string, { now = () => new Date(), also }: { now?: () => Date; also?: (line: string) => void } = {}): (line: string) => void {
  const file = homePaths(home).log;
  return (line) => {
    const text = `${now().toISOString()} ${line}\n`;
    try {
      prepareHome(home);
      if (existsSync(file) && statSync(file).size + text.length > MAX_BYTES) renameSync(file, `${file}.1`);
      appendFileSync(file, text, { mode: 0o600 });
    } catch {
    }
    also?.(line);
  };
}

export function appLogLines(home: string, names: readonly string[] = []): string[] {
  const file = homePaths(home).log;
  if (!existsSync(file)) return [];
  const size = statSync(file).size;
  const want = Math.min(size, 256 * 1024);
  const buffer = Buffer.alloc(want);
  const handle = openSync(file, "r");
  try {
    readSync(handle, buffer, 0, want, size - want);
  } finally {
    closeSync(handle);
  }
  const lines = buffer.toString("utf8").split("\n").filter(Boolean).slice(want < size ? 1 : 0);
  const own = [hostname(), hostname().replace(/\.local$/i, "")];
  try {
    own.push(userInfo().username);
  } catch {}
  return scrubLines(lines, { names: [...names, ...own] }, DIAGNOSIS_LINES);
}
