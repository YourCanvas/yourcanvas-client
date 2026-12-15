export interface Made {
  section: string;
  key: string;
  was: string | null;
  set: string;
}

const GIB = 1024 ** 3;

/** WSL gives a distro half the PC's memory; the home's budget wants 8 GiB or more where the PC has room for it. */
export function memoryBudget(total: number): string | undefined {
  return total >= 15 * GIB && total / 2 < 9 * GIB ? "9GB" : undefined;
}

export function wanted(total: number): { section: string; key: string; value: string; ifUnset?: true }[] {
  const memory = memoryBudget(total);
  return [
    { section: "wsl2", key: "networkingMode", value: "mirrored" },
    { section: "general", key: "instanceIdleTimeout", value: "-1" },
    // Mirrored networking alone does not let Windows reach the home at the PC's own address, which a pairing link names.
    { section: "experimental", key: "hostAddressLoopback", value: "true" },
    ...(memory ? [{ section: "wsl2", key: "memory", value: memory, ifUnset: true as const }] : []),
  ];
}

const SECTION = /^\s*\[([^\]]+)\]\s*$/;
const ENTRY = /^(\s*)([A-Za-z0-9_.]+)(\s*=\s*)(.*?)(\s*)$/;

interface Text {
  bom: string;
  eol: string;
  lines: string[];
}

function split(text: string): Text {
  const bom = text.startsWith("﻿") ? "﻿" : "";
  const body = text.slice(bom.length);
  const eol = body.includes("\r\n") ? "\r\n" : "\n";
  const lines = body.split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  return { bom, eol, lines };
}

const join = (t: Text) => (t.lines.length ? `${t.bom}${t.lines.join(t.eol)}${t.eol}` : t.bom);

function find(lines: string[], section: string, key: string): number[] {
  let inside = false;
  const found: number[] = [];
  lines.forEach((line, i) => {
    const s = SECTION.exec(line);
    if (s) inside = s[1]!.trim().toLowerCase() === section.toLowerCase();
    else if (inside && ENTRY.exec(line)?.[2]!.toLowerCase() === key.toLowerCase()) found.push(i);
  });
  return found;
}

const valueAt = (line: string) => ENTRY.exec(line)![4]!;
const withValue = (line: string, value: string) => line.replace(ENTRY, (_m, a, k, eq, _v, z) => `${a}${k}${eq}${value}${z}`);

function insert(lines: string[], section: string, entry: string): void {
  let last = -1;
  let inside = false;
  lines.forEach((line, i) => {
    const s = SECTION.exec(line);
    if (s) inside = s[1]!.trim().toLowerCase() === section.toLowerCase();
    if (inside && (s || line.trim() !== "")) last = i;
  });
  if (last >= 0) return void lines.splice(last + 1, 0, entry);
  if (lines.length && lines.at(-1)!.trim() !== "") lines.push("");
  lines.push(`[${section}]`, entry);
}

export function mergeWslConfig(text: string, total: number): { text: string; made: Made[] } {
  const t = split(text);
  const made: Made[] = [];
  for (const { section, key, value, ifUnset } of wanted(total)) {
    const at = find(t.lines, section, key);
    if (at.length && ifUnset) continue;
    const was = at.length ? valueAt(t.lines[at.at(-1)!]!) : null;
    if (was === value && at.every((i) => valueAt(t.lines[i]!) === value)) continue;
    if (at.length) for (const i of at) t.lines[i] = withValue(t.lines[i]!, value);
    else insert(t.lines, section, `${key}=${value}`);
    made.push({ section, key, was, set: value });
  }
  return { text: join(t), made };
}

export function takeBack(text: string, made: readonly Made[]): string {
  const t = split(text);
  const gone = new Set<number>();
  for (const { section, key, was, set } of made) {
    const at = find(t.lines, section, key);
    if (!at.length || at.some((i) => valueAt(t.lines[i]!) !== set)) continue;
    if (was === null) for (const i of at) gone.add(i);
    else for (const i of at) t.lines[i] = withValue(t.lines[i]!, was);
  }
  const lines: string[] = [];
  let block: string[] = [];
  let emptied = false;
  let dropped = false;
  const flush = () => {
    if (emptied && SECTION.test(block[0] ?? "") && block.slice(1).every((l) => !l.trim())) dropped = true;
    else lines.push(...block);
    block = [];
    emptied = false;
  };
  t.lines.forEach((line, i) => {
    if (SECTION.test(line)) flush();
    if (gone.has(i)) emptied = true;
    else block.push(line);
  });
  flush();
  if (dropped) while (lines.length && !lines.at(-1)!.trim()) lines.pop();
  return join({ ...t, lines });
}

/** A value without a comment after it: WSL reads "false # mine" as false. */
const bare = (value: string) => value.replace(/\s*[#;].*$/, "").trim();

const values = (text: string, section: string, key: string) => {
  const { lines } = split(text);
  return find(lines, section, key).map((i) => bare(valueAt(lines[i]!)));
};

export const nestedOff = (text: string) => values(text, "wsl2", "nestedVirtualization").some((v) => v.toLowerCase() === "false");

export function tooLittle(text: string): boolean {
  const [, n, unit] = /^(\d+(?:\.\d+)?)\s*(GB|MB|G|M)?$/i.exec(values(text, "wsl2", "memory").at(-1) ?? "") ?? [];
  if (n === undefined) return false;
  return Number(n) * (/^m/i.test(unit ?? "") ? 1024 ** 2 : 1024 ** 3) < 4 * 1024 ** 3;
}
