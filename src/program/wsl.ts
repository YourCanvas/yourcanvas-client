import { spawn } from "node:child_process";

export const DISTRO = "YourCanvas";
const USER = "yc";

export const HOME_IN_LINUX = `/home/${USER}`;
export const SUPERVISOR_HOME = `${HOME_IN_LINUX}/.local/share/yourcanvas-supervisor`;
export const PLACE = `${HOME_IN_LINUX}/.local/share/yourcanvas/runtime`;

export interface Ran {
  code: number;
  stdout: Buffer;
  stderr: string;
}

export type Wsl = (args: string[], o?: { input?: string; timeoutMs?: number }) => Promise<Ran>;

/** System32's own: a Store WSL's old alias in WindowsApps may still be on the Path and no longer start. */
const WSL_EXE = process.platform === "win32" ? `${process.env.SystemRoot ?? "C:\\Windows"}\\System32\\wsl.exe` : "wsl.exe";

/** wsl.exe with UTF-8 output; never \\wsl.localhost, which wakes a stopped Linux and does not follow its links. */
export const wsl: Wsl = (args, o = {}) => new Promise((resolve) => {
  const child = spawn(WSL_EXE, args, { env: { ...process.env, WSL_UTF8: "1" }, windowsHide: true });
  const out: Buffer[] = [];
  let err = "";
  const late = o.timeoutMs ? setTimeout(() => child.kill(), o.timeoutMs) : undefined;
  child.stdout.on("data", (d: Buffer) => out.push(d));
  child.stderr.setEncoding("utf8").on("data", (d: string) => (err += d));
  child.on("error", (error) => (clearTimeout(late), resolve({ code: -1, stdout: Buffer.alloc(0), stderr: error.message })));
  child.on("close", (code) => (clearTimeout(late), resolve({ code: code ?? -1, stdout: Buffer.concat(out), stderr: err })));
  child.stdin.on("error", () => {});
  child.stdin.end(o.input ?? "");
});

export const inHome = (run: Wsl, argv: string[], o: { root?: boolean; input?: string; timeoutMs?: number } = {}) =>
  run(["-d", DISTRO, ...(o.root ? ["-u", "root"] : []), "--cd", "~", "--exec", ...argv], o);
