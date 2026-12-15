import { execFile } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { DISTRO } from "./wsl.ts";

export const NO_HOME_HELP = `Your Canvas home runs your connections and assistant on this computer.

There is no Your Canvas home on this computer yet. Set one up in the
Your Canvas app, or pair the app with a home on another computer.

Once a home is set up here, these commands manage it.

Everyday
  status           Show whether your home is running and check both engines
  logs             Show recent lines from the home log (-f to follow live)
  start            Start the background service
  stop             Stop the background service cleanly
  update           Check for a newer release and update this home
  restore          Go back to the previous release and its data copy
  pairing-link     Print a one-time link to pair your first device
  addresses        List or change the home addresses for your devices

Setting up
  setup            Set up a Linux server from a release package (Linux only)
  install          Write a first configuration and install the service
  uninstall        Remove the background service and keep your data
  prepare          Check and fetch or build what this home needs

Security
  encrypt          Turn sign-in encryption on or off, or check its status
  unlock           Unlock an encrypted home after a restart
  reset-pairing    Revoke all paired devices so you can pair again
  erase            Permanently delete all Your Canvas data on this host
  save-login       Save a site username and password on this host

Advanced
  run              Run in the foreground (normally run by the service)
  ask              Send one request to the running home (internal, for the app)
  switch           Switch to a downloaded release (internal, used by update)

Detailed command help ("yourcanvas help <command>") works once a home is set up.`;

export const NO_HOME = "There is no Your Canvas home on this computer. Set one up in the app, or pair\nwith a home elsewhere.";
const COMMANDS = ["help", "status", "logs", "start", "stop", "update", "restore", "pairing-link", "addresses", "setup", "install", "uninstall", "prepare", "encrypt", "unlock", "reset-pairing", "erase", "save-login", "ask", "run", "switch"];
const MARK = "# Your Canvas: its command, yourcanvas";
const quote = (s: string) => `'${s.replace(/'/g, "'\\''")}'`;

const placeLine = (place: string) => `release=${quote(path.join(place, "current", "yourcanvas"))}`;

export function commandScript(place: string): string {
  return [
    "#!/bin/sh",
    MARK,
    placeLine(place),
    '[ -x "$release" ] && exec "$release" "$@"',
    `known() { case ' ${COMMANDS.join(" ")} ' in *" $1 "*) return 0 ;; esac; return 1; }`,
    "help() {",
    "  cat << 'HELP'",
    NO_HOME_HELP,
    "HELP",
    "  exit 0",
    "}",
    `unknown() { printf '%s\\n' "Unknown command \\"$1\\"." 'Run "yourcanvas help" to see the available commands.' >&2; exit 2; }`,
    "case $1 in",
    '  "" | -h | --help) help ;;',
    '  help) [ $# -lt 2 ] || known "$2" || unknown "$2"; help ;;',
    "  --home | --home=*) ;;",
    `  -*) printf '%s\\n' "Unknown option \\"$1\\"." 'Run "yourcanvas help" to see the available options.' >&2; exit 2 ;;`,
    '  *) known "$1" || unknown "$1"; for arg in "$@"; do case $arg in -h | --help) help ;; esac; done ;;',
    "esac",
    `printf '%s\\n' ${NO_HOME.split("\n").map(quote).join(" ")} >&2`,
    "exit 3",
    "",
  ].join("\n");
}

export const PROFILE_LINES = `\n${MARK}\ncase ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) export PATH="$HOME/.local/bin:$PATH" ;; esac\n`;

/** A line for cmd's echo: ^ & | < > escaped outside quotes, % doubled everywhere. */
const cmdText = (line: string) => {
  let quoted = false;
  return [...line].map((c) => {
    if (c === '"') quoted = !quoted;
    return c === "%" ? "%%" : !quoted && "^&|<>".includes(c) ? `^${c}` : c;
  }).join("");
};
const echo = (text: string, err = false) => text.split("\n").map((line) => `${err ? ">&2 " : ""}echo(${cmdText(line)}`);

/** cmd splits arguments at = too. */
export const WINDOWS_COMMAND = [
  "@echo off",
  "setlocal",
  'set "first=%~1"',
  'if "%first%"=="" goto help',
  'if "%first%"=="-h" goto help',
  'if "%first%"=="--help" goto help',
  'if "%first%"=="help" (',
  '  if "%~2"=="" goto help',
  '  set "first=%~2"',
  "  goto about",
  ")",
  'if "%first%"=="--home" goto nohome',
  'if "%first:~0,1%"=="-" goto option',
  "call :known",
  "if errorlevel 1 goto unknown",
  ":each",
  'if "%~1"=="" goto nohome',
  'if "%~1"=="-h" goto help',
  'if "%~1"=="--help" goto help',
  "shift",
  "goto each",
  ":about",
  "call :known",
  "if errorlevel 1 goto unknown",
  ":help",
  ...echo(NO_HOME_HELP),
  "exit /b 0",
  ":known",
  `for %%c in (${COMMANDS.join(" ")}) do if "%first%"=="%%c" exit /b 0`,
  "exit /b 1",
  ":unknown",
  '>&2 echo(Unknown command "%first%".',
  '>&2 echo(Run "yourcanvas help" to see the available commands.',
  "exit /b 2",
  ":option",
  '>&2 echo(Unknown option "%first%".',
  '>&2 echo(Run "yourcanvas help" to see the available options.',
  "exit /b 2",
  ":nohome",
  ...echo(NO_HOME, true),
  "exit /b 3",
  "",
].join("\r\n");

export const WINDOWS_HOME_COMMAND = [
  "@echo off",
  // System32's own: a Store WSL's old alias in WindowsApps may still be on the Path and no longer start.
  `"%SystemRoot%\\System32\\wsl.exe" -d ${DISTRO} --cd ~ --exec .local/bin/yourcanvas %*`,
  "exit /b %errorlevel%",
  "",
].join("\r\n");

/**
 * The user's Path in the registry kept as it is (its type too: %USERPROFILE% in an expandable one), the folder added
 * once; the empty change after tells Windows, so a new terminal has it.
 */
export const windowsPath = (dir: string) => [
  `$d = '${dir.replace(/'/g, "''")}'`,
  "$k = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)",
  "$p = [string]$k.GetValue('Path', '', [Microsoft.Win32.RegistryValueOptions]::DoNotExpandEnvironmentNames)",
  "$kind = if ($k.GetValueNames() -contains 'Path') { $k.GetValueKind('Path') } else { [Microsoft.Win32.RegistryValueKind]::ExpandString }",
  "if (-not (($p -split ';') -contains $d)) { $k.SetValue('Path', ((@($p.TrimEnd(';'), $d) | Where-Object { $_ }) -join ';'), $kind) }",
  "$k.Close()",
  "[Environment]::SetEnvironmentVariable('YOURCANVAS_PATH_SET', $null, 'User')",
].join("; ");

export function putCommandOnPath({ place, windowsHome = false, platform = process.platform, user = homedir(), env = process.env, powershell = (script: string) => void execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { windowsHide: true }, () => {}) }: {
  place: string;
  windowsHome?: boolean;
  platform?: NodeJS.Platform;
  user?: string;
  env?: NodeJS.ProcessEnv;
  powershell?: (script: string) => void;
}): void {
  try {
    if (platform === "win32") {
      const bin = path.join(env.LOCALAPPDATA ?? path.join(user, "AppData", "Local"), "yourcanvas", "bin");
      const file = path.join(bin, "yourcanvas.cmd");
      const text = windowsHome ? WINDOWS_HOME_COMMAND : WINDOWS_COMMAND;
      if (existsSync(file) && readFileSync(file, "utf8") === text) return;
      mkdirSync(bin, { recursive: true });
      writeFileSync(file, text);
      return powershell(windowsPath(bin));
    }
    const bin = path.join(user, ".local", "bin");
    const file = path.join(bin, "yourcanvas");
    const script = commandScript(place);
    const was = existsSync(file) ? readFileSync(file, "utf8") : undefined;
    if (was === undefined || (was !== script && was.includes(MARK) && was.includes(placeLine(place)))) {
      mkdirSync(bin, { recursive: true });
      writeFileSync(`${file}.new`, script, { mode: 0o755 });
      renameSync(`${file}.new`, file);
    }
    if (platform !== "darwin") return;
    for (const name of [".zprofile", ".bash_profile"]) {
      const profile = path.join(user, name);
      if (name !== ".zprofile" && !existsSync(profile)) continue;
      if (!existsSync(profile) || !readFileSync(profile, "utf8").includes(MARK)) appendFileSync(profile, PROFILE_LINES);
    }
  } catch {
  }
}
