import { execFile } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { readReleaseList, ListRefused } from "@yourcanvas/protocol/release";
import { Stopped, type HomeSide, type NotHere, type WindowsSteps } from "./this-computer.ts";
import { putCommandOnPath } from "./command.ts";
import { mergeWslConfig, nestedOff, takeBack, tooLittle, type Made } from "./wsl-config.ts";
import { DISTRO, HOME_IN_LINUX, inHome, PLACE, SUPERVISOR_HOME, wsl, type Ran, type Wsl } from "./wsl.ts";

/** Mirrored networking and nested virtualisation came with Windows 11 22H2. */
const BUILD_FLOOR = 22621;
const MEMORY_FLOOR = 7.5 * 1024 ** 3;
const TASK = "Your Canvas home";
/** The firewall rule is for WSL's own virtual machines, by the id Hyper-V gives WSL. */
const WSL_VM_CREATOR = "{40E0AC32-46A5-438A-A0B2-2B479E8F2E90}";
const RULE = "YourCanvas-Home";


export const ownFolder = (env: NodeJS.ProcessEnv = process.env) => path.join(env.LOCALAPPDATA ?? path.join(os.homedir(), "AppData", "Local"), "yourcanvas", "home");

export const inLinux = (windowsPath: string) => {
  const [, drive, rest] = /^([A-Za-z]):[\\/]?(.*)$/.exec(windowsPath) ?? [];
  if (!drive) throw new Error(`${windowsPath} is not on a drive`);
  return `/mnt/${drive.toLowerCase()}/${rest!.replace(/\\/g, "/")}`.replace(/\/$/, "");
};

const said = (r: Ran) => `${r.stdout.toString("utf8")}${r.stderr}`.trim();

export function windowsSide(run: Wsl = wsl, env: NodeJS.ProcessEnv = process.env): HomeSide {
  const ok = async (argv: string[]) => (await inHome(run, argv)).code === 0;
  const text = async (argv: string[]) => {
    const r = await inHome(run, argv);
    return r.code === 0 ? r.stdout.toString("utf8") : undefined;
  };
  return {
    downloads: (version) => {
      const here = path.join(ownFolder(env), "downloads", version);
      return { here, there: inLinux(here) };
    },
    exists: (file) => ok(["test", "-e", file]),
    readlink: async (link) => (await text(["readlink", link]))?.trim() || undefined,
    release: async (dir, keys) => {
      const list = await inHome(run, ["cat", `${dir}/manifest.json`]);
      if (list.code !== 0) return undefined;
      const sig = await inHome(run, ["cat", `${dir}/manifest.json.sig`]);
      try {
        return readReleaseList(list.stdout, sig.code === 0 ? sig.stdout : Buffer.alloc(0), keys);
      } catch (error) {
        if (error instanceof ListRefused) return undefined;
        throw error;
      }
    },
    folders: async (dir) => ((await text(["find", dir, "-mindepth", "1", "-maxdepth", "1", "-type", "d", "-printf", "%f\\n"])) ?? "").split("\n").filter(Boolean),
    point: async (place, version) => {
      const r = await inHome(run, ["sh", "-c", 'cd "$1" && rm -f .current.new && ln -s "$2" .current.new && mv -T .current.new current', "sh", place, version]);
      if (r.code !== 0) throw new Error(`current could not point to ${version}: ${said(r)}`);
    },
    move: async (from, to) => {
      const r = await inHome(run, ["sh", "-c", 'rm -rf "$2" && mv "$1" "$2"', "sh", from, to]);
      if (r.code !== 0) throw new Error(`${from} could not be moved: ${said(r)}`);
    },
    remove: async (file) => void (await inHome(run, ["rm", "-rf", file])),
    run: async (command, args, vars, log) => {
      const r = await inHome(run, ["env", ...Object.entries(vars).map(([k, v]) => `${k}=${v}`), command, ...args]);
      for (const line of said(r).split("\n").slice(-20)) if (line) log(`  ${line}`);
      if (r.code !== 0) throw new Error(`${path.posix.basename(command)} ${args[0]} ended with code ${r.code}`);
      return r.stdout.toString("utf8");
    },
  };
}

export interface AdminStep {
  port: number;
  user: string;
  wsl: "none" | "install" | "update";
}

const USER_NAME = /^[^\\\r\n]+\\[^\\\r\n]+$/;

export const encoded = (script: string) => Buffer.from(script, "utf16le").toString("base64");

// WSL interop is disabled. The limited Windows task sends interface data to the private control socket on stdin.
export const REPORT_ADDRESSES = [
  "$ErrorActionPreference = 'Stop'",
  "$ips = @([Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() |",
  "  Where-Object { $_.OperationalStatus -eq 'Up' -and $_.NetworkInterfaceType -ne 'Loopback' } |",
  "  ForEach-Object { $_.GetIPProperties().UnicastAddresses } |",
  "  ForEach-Object { $_.Address } | Where-Object { $_.AddressFamily -eq 'InterNetwork' } |",
  "  ForEach-Object { $_.ToString() } |",
  "  Where-Object { $_ -match '^(10|192\\.168|172\\.(1[6-9]|2[0-9]|3[01])|100\\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7]))\\.' } |",
  "  Sort-Object -Unique | Select-Object -First 128)",
  "$body = @{ command = 'windows-addresses'; addresses = $ips } | ConvertTo-Json -Compress",
  `$body | & "$env:SystemRoot\\System32\\wsl.exe" -d ${DISTRO} --cd '~' --exec ${HOME_IN_LINUX}/.local/bin/yourcanvas ask --home ${SUPERVISOR_HOME} | Out-Null`,
  "exit $LASTEXITCODE",
].join("\n");

const WAKE = `-d ${DISTRO} --exec /bin/true`;
const TASK_ACTIONS = [
  `$wake = New-ScheduledTaskAction -Execute "$env:SystemRoot\\System32\\wsl.exe" -Argument '${WAKE}'`,
  `$report = New-ScheduledTaskAction -Execute "$env:SystemRoot\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Argument '-NoProfile -NonInteractive -WindowStyle Hidden -EncodedCommand ${encoded(REPORT_ADDRESSES)}'`,
].join("\n");

export const CHECK_TASK = [
  "$ErrorActionPreference = 'Stop'",
  `try { $task = Get-ScheduledTask -TaskPath '\\' -TaskName '${TASK}' -ErrorAction Stop } catch {`,
  "  if ($_.FullyQualifiedErrorId -like 'CmdletizationQuery_NotFound*') { 'missing'; return }; throw",
  "}",
  "if (!$task) { 'missing'; return }",
  "$me = [Security.Principal.WindowsIdentity]::GetCurrent()",
  "if ($task.Principal.UserId -notin @($me.Name, $me.User.Value) -or $task.Principal.LogonType -ne 'S4U' -or $task.Principal.RunLevel -ne 'Limited') { 'present'; return }",
  `if ($task.Actions.Count -ne 1 -or $task.Actions[0].Execute -ne "$env:SystemRoot\\System32\\wsl.exe" -or $task.Actions[0].Arguments -ne '${WAKE}') { 'present'; return }`,
  "$timer = @($task.Triggers | Where-Object { $_.Repetition.Interval -eq 'PT10M' })",
  "if ($timer.Count -ne 1) { 'present'; return }",
  "try {",
  TASK_ACTIONS,
  "  $timer[0].Repetition.Interval = 'PT1M'",
  `  Set-ScheduledTask -TaskPath '\\' -TaskName '${TASK}' -Action @($wake, $report) -Trigger $task.Triggers -ErrorAction Stop | Out-Null`,
  "} catch { 'legacy'; return }",
  "'present'",
].join("\n");

export function adminScript({ port, user, wsl: step }: AdminStep): string {
  if (!Number.isInteger(port) || port < 1 || port > 65535 || !USER_NAME.test(user)) throw new Error(`the administrator step got ${port} and ${user}`);
  // The name as data: PowerShell takes curly quotes as quotes too, so no name is ever part of the script's text.
  const name = Buffer.from(user, "utf8").toString("base64");
  return [
    "$ErrorActionPreference = 'Stop'",
    // A new WSL needs a restart first; the rule and the task come at the next setup, after it.
    ...(step === "install" ? ['& "$env:SystemRoot\\System32\\wsl.exe" --install --no-distribution; if ($LASTEXITCODE -ne 0) { exit 20 }', "exit 0"] : []),
    ...(step === "update" ? ['& "$env:SystemRoot\\System32\\wsl.exe" --update; if ($LASTEXITCODE -ne 0) { exit 21 }'] : []),
    `Remove-NetFirewallHyperVRule -Name '${RULE}' -ErrorAction SilentlyContinue`,
    `New-NetFirewallHyperVRule -Name '${RULE}' -DisplayName 'Your Canvas home' -Direction Inbound -VMCreatorId '${WSL_VM_CREATOR}' -Protocol TCP -LocalPorts ${port} -Action Allow -Profiles Any | Out-Null`,
    TASK_ACTIONS,
    "$every = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)",
    `$user = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${name}'))`,
    "$triggers = @((New-ScheduledTaskTrigger -AtStartup), (New-ScheduledTaskTrigger -AtLogOn -User $user), $every)",
    "$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -StartWhenAvailable",
    "$principal = New-ScheduledTaskPrincipal -UserId $user -LogonType S4U -RunLevel Limited",
    `Register-ScheduledTask -TaskName '${TASK}' -Action @($wake, $report) -Trigger $triggers -Settings $settings -Principal $principal -Force | Out-Null`,
  ].join("\n");
}

export const REMOVE_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  `if (Get-NetFirewallHyperVRule -Name '${RULE}' -ErrorAction SilentlyContinue) { Remove-NetFirewallHyperVRule -Name '${RULE}' }`,
  `if (Get-ScheduledTask -TaskName '${TASK}' -ErrorAction SilentlyContinue) { Unregister-ScheduledTask -TaskName '${TASK}' -Confirm:$false }`,
].join("\n");

export const TAKE_BACK_SCRIPT = [
  "$f = Join-Path $env:USERPROFILE '.wslconfig'; $m = Join-Path $env:LOCALAPPDATA 'yourcanvas\\home\\made.json'",
  "if ((Test-Path $f) -and (Test-Path $m)) { $made = Get-Content -LiteralPath $m -Raw -Encoding UTF8 | ConvertFrom-Json; $t = [IO.File]::ReadAllText($f); $s = ''",
  "$out = foreach ($l in [regex]::Split($t, '(?<=\\n)')) { if ($l -match '^[ \\t]*\\[([^\\]]+)\\][ \\t]*\\r?\\n?$') { $s = $Matches[1].Trim() }; $keep = $l",
  "foreach ($x in $made) { if ($s -eq $x.section -and $l -match ('^([ \\t]*' + [regex]::Escape($x.key) + '[ \\t]*=[ \\t]*)' + [regex]::Escape($x.set) + '([ \\t]*\\r?\\n?)$')) {",
  "$keep = if ($null -eq $x.was) { [string][char]0 } else { $Matches[1] + $x.was + $Matches[2] } } }; $keep }",
  "$r = -join $out; $d = $r -replace '(?<=\\A|\\n|\\x00)[ \\t]*\\[[^\\]\\r\\n]+\\][ \\t]*(?:\\r?\\n|\\z)(?:[ \\t]*\\r?\\n|\\x00)*\\x00(?:[ \\t]*\\r?\\n|\\x00)*(?=[ \\t]*(?:\\[|\\z))', ''",
  "$e = $d -cne $r; $d = $d -replace '\\x00', ''; if ($e) { $d = $d -replace '(?<=\\n)(?:[ \\t]*\\r?\\n)+\\z', '' }",
  "if ($d -match '\\S') { $bom = [IO.File]::ReadAllBytes($f)[0] -eq 0xEF; [IO.File]::WriteAllText($f, $d, (New-Object Text.UTF8Encoding($bom))) } else { Remove-Item -LiteralPath $f } }",
].join("\n");

export const byHand = (step: AdminStep) => adminScript(step).split("\n");

export class AdminDeclined extends Error {}

export interface WindowsPc {
  build: number;
  arch: string;
  memory: number;
  user: string;
  drive: string;
  virtualisation: () => Promise<boolean>;
  policyOff: () => Promise<boolean>;
  wslVersion: () => Promise<string | undefined>;
  othersRunning: () => Promise<string[]>;
  taskThere: () => Promise<boolean | "legacy" | undefined>;
  elevated: (script: string) => Promise<number>;
  command: (withHome: boolean) => void;
  run: Wsl;
  env: NodeJS.ProcessEnv;
}

const powershell = (command: string, timeout = 30_000) => new Promise<string | undefined>((resolve) => {
  execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", command], { windowsHide: true, timeout }, (error, stdout) => resolve(error ? undefined : stdout.trim()));
});

/** The first WSL with instanceIdleTimeout, which keeps the home's Linux running with no window open. */
const WSL_FLOOR = "2.5.0";
/** Installing WSL may take a while, and the person may take their time at the prompt. */
const ELEVATED_MS = 30 * 60_000;

const once = <T>(ask: () => Promise<T>) => {
  let asked: Promise<T> | undefined;
  return () => (asked ??= ask());
};

export const windowsPc = (): WindowsPc => ({
  build: Number(os.release().split(".")[2] ?? 0),
  arch: process.arch,
  memory: os.totalmem(),
  user: `${process.env.USERDOMAIN ?? os.hostname()}\\${os.userInfo().username}`,
  drive: inLinux(ownFolder()).split("/").slice(0, 3).join("/"),
  virtualisation: once(async () => (await powershell("[bool]((Get-CimInstance Win32_ComputerSystem).HypervisorPresent -or (Get-CimInstance Win32_Processor | Select-Object -First 1).VirtualizationFirmwareEnabled)")) !== "False"),
  policyOff: once(async () => /AllowWSL\s+REG_DWORD\s+0x0\b/.test((await powershell("reg query HKLM\\SOFTWARE\\Policies\\WSL /v AllowWSL 2>$null")) ?? "")),
  wslVersion: async () => {
    const r = await wsl(["--version"], { timeoutMs: 30_000 });
    return r.code === 0 ? /(\d+\.\d+\.\d+)/.exec(r.stdout.toString("utf8"))?.[1] : undefined;
  },
  taskThere: async () => {
    const said = await powershell(CHECK_TASK);
    return said === "present" ? true : said === "missing" ? false : said === "legacy" ? "legacy" : undefined;
  },
  othersRunning: async () => {
    const r = await wsl(["--list", "--running", "--quiet"], { timeoutMs: 30_000 });
    return r.code === 0 ? r.stdout.toString("utf8").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && l !== DISTRO) : [];
  },
  elevated: async (script) => {
    const out = await powershell(`try { $p = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList '-NoProfile -NonInteractive -EncodedCommand ${encoded(script)}'; "exit $($p.ExitCode)" } catch { $e = $_.Exception; $no = $false; while ($e) { if ($e.NativeErrorCode -eq 1223) { $no = $true }; $e = $e.InnerException }; if ($no) { 'declined' } else { "failed $($_.Exception.Message)" } }`, ELEVATED_MS);
    if (out === "declined") throw new AdminDeclined("the administrator prompt was declined");
    const code = /^exit (-?\d+)$/.exec(out ?? "")?.[1];
    if (code === undefined) throw new Error(out?.startsWith("failed ") ? `the administrator step did not start: ${out.slice(7)}` : "the administrator step did not say how it ended");
    return Number(code);
  },
  command: (withHome) => putCommandOnPath({ place: PLACE, windowsHome: withHome, platform: "win32" }),
  run: wsl,
  env: process.env,
});

const older = (have: string, need: string) => have.split(".").map(Number).reduce((c, n, i) => c || n - (need.split(".").map(Number)[i] ?? 0), 0) < 0;

export function windowsSteps(pc: WindowsPc = windowsPc()): WindowsSteps {
  const folder = ownFolder(pc.env);
  const config = path.join(pc.env.USERPROFILE ?? os.homedir(), ".wslconfig");
  const madeFile = path.join(folder, "made.json");
  let mayRestartLinux = false;
  const readConfig = () => (existsSync(config) ? readFileSync(config, "utf8") : "");
  const listed = async () => {
    const r = await pc.run(["--list", "--quiet"], { timeoutMs: 30_000 });
    return r.code === 0 ? r.stdout.toString("utf8").split(/\r?\n/).some((l) => l.trim() === DISTRO) : undefined;
  };
  const imported = async () => (await listed()) === true;

  return {
    consent: () => void (mayRestartLinux = true),
    root: (version) => `yourcanvas-home-root-${version}-x64.tar.gz`,
    imported,
    gone: async () => (await listed()) === false,
    startsItself: async (log) => {
      const state = await pc.taskThere();
      if (state === "legacy") log?.("Windows kept the old home task. Keep the desktop app running to refresh VPN addresses.");
      return state !== false;
    },
    async notHere(): Promise<{ why: NotHere } | undefined> {
      if (pc.build < BUILD_FLOOR) return { why: "windows10" };
      if (pc.arch !== "x64") return { why: "windowsArm" };
      if (pc.memory < MEMORY_FLOOR) return { why: "windowsMemory" };
      if (tooLittle(readConfig())) return { why: "wslMemory" };
      if (!(await pc.virtualisation())) return { why: "kvm" };
      if (await pc.policyOff()) return { why: "wslPolicy" };
      if (nestedOff(readConfig())) return { why: "wslNested" };
      return undefined;
    },
    async around({ port, log }) {
      const version = await pc.wslVersion();
      const step: AdminStep = { port, user: pc.user, wsl: version === undefined ? "install" : older(version, WSL_FLOOR) ? "update" : "none" };
      log(`Setting up this computer: one administrator prompt for ${step.wsl === "none" ? "" : `WSL (${step.wsl}), `}the front door's firewall rule (port ${port}) and the task that keeps the home running.`);
      let code: number;
      try {
        code = await pc.elevated(adminScript(step));
      } catch (error) {
        if (!(error instanceof AdminDeclined)) throw error;
        throw new Stopped("the administrator prompt was declined", { need: "root", commands: byHand(step) });
      }
      if (code !== 0) throw new Error(`the administrator step ended with code ${code}`);
      // A new WSL turns on Windows' virtual machine platform, which works only after a restart.
      if (step.wsl === "install") throw new Stopped("WSL was installed, and Windows needs a restart", { need: "restart" });
      if (!mergeWslConfig(readConfig(), pc.memory).made.length) return;
      const others = await pc.othersRunning();
      if (others.length && !mayRestartLinux) throw new Stopped(`other Linux systems run (${others.join(", ")}), and the new settings restart them`, { need: "otherLinux" });
      // Stopped first, then written: WSL reads the file at its next start, and a stop that fails changes nothing.
      const stop = await pc.run(["--shutdown"], { timeoutMs: 120_000 });
      if (stop.code !== 0) throw new Error(`WSL did not stop to take the new settings: ${said(stop)}`);
      const now = mergeWslConfig(readConfig(), pc.memory);
      mkdirSync(folder, { recursive: true });
      const kept: Made[] = existsSync(madeFile) ? JSON.parse(readFileSync(madeFile, "utf8")) : [];
      for (const m of now.made) {
        const i = kept.findIndex((k) => k.section === m.section && k.key === m.key);
        if (i < 0) kept.push(m);
        else kept[i] = { ...m, was: kept[i]!.was };
      }
      writeFileSync(madeFile, `${JSON.stringify(kept, null, 2)}\n`);
      writeFileSync(config, now.text);
      log(`Setting up this computer: ${now.made.map((m) => `${m.key}=${m.set}`).join(", ")} in ${config}.`);
    },
    async ownLinux(image, log) {
      if (!(await imported())) {
        if (!image) throw new Error("the root image of the home's Linux is not there");
        const r = await pc.run(["--import", DISTRO, folder, image, "--version", "2"], { timeoutMs: 600_000 });
        if (r.code !== 0) throw new Error(`the home's Linux could not be imported: ${said(r)}`);
        log("Setting up this computer: the home's own Linux is in place.");
      }
      // WSLg off in the home's own Linux: started with nobody signed in, its weston crash-loops (microsoft/WSL#41110).
      // Linux reads its wsl.conf when it starts, so this counts from its next start.
      const r = await inHome(pc.run, ["sh", "-c", 'mkdir -p "$2/yourcanvas" && printf "%s\\n" "$1" > "$2/yourcanvas/host-disk" && { grep -qx guiApplications=false "$2/wsl.conf" || printf "\\n[general]\\nguiApplications=false\\n" >> "$2/wsl.conf"; }', "sh", pc.drive, "/etc"], { root: true });
      if (r.code !== 0) throw new Error(`the home's Linux did not start: ${said(r)}`);
      pc.command(true);
    },
    async removed({ data, log }) {
      const r = await pc.run(data ? ["--unregister", DISTRO] : ["--terminate", DISTRO], { timeoutMs: 120_000 });
      const gone = data && (r.code === 0 || (await listed()) === false);
      if (data && !gone) log(`The home's Linux could not be removed (${said(r)}); its disk stays in ${folder}.`);
      if (existsSync(madeFile)) {
        const back = takeBack(readConfig(), JSON.parse(readFileSync(madeFile, "utf8")));
        if (/\S/.test(back)) writeFileSync(config, back);
        else rmSync(config, { force: true });
        rmSync(madeFile, { force: true });
      }
      try {
        await pc.elevated(REMOVE_SCRIPT);
      } catch (error) {
        log(`The firewall rule and the task stay (${(error as Error).message}). The rule lets nothing in while no home runs.`);
      }
      if (gone) rmSync(folder, { recursive: true, force: true });
      pc.command(!gone && (await imported()));
    },
  };
}
