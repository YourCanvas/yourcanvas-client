import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { Stopped } from "../src/program/this-computer.ts";
import { adminScript, AdminDeclined, CHECK_TASK, encoded, inLinux, REMOVE_SCRIPT, REPORT_ADDRESSES, TAKE_BACK_SCRIPT, windowsSide, windowsSteps, type WindowsPc } from "../src/program/windows-home.ts";
import type { Ran } from "../src/program/wsl.ts";
import { testDir } from "./support/dir.ts";

const GIB = 1024 ** 3;
const ran = (stdout = "", code = 0): Ran => ({ code, stdout: Buffer.from(stdout), stderr: "" });

function pc(t: TestContext, more: Partial<WindowsPc> & { distros?: string[]; others?: string[] } = {}) {
  const dir = testDir(t);
  const env = { LOCALAPPDATA: path.join(dir, "Local"), USERPROFILE: path.join(dir, "anna") };
  mkdirSync(env.USERPROFILE, { recursive: true });
  const calls: string[][] = [];
  const admin: string[] = [];
  const commands: boolean[] = [];
  const distros = more.distros ?? [];
  const fake: WindowsPc = {
    build: 22631, arch: "x64", memory: 15.8 * GIB, user: "PC\\anna", drive: "/mnt/c",
    virtualisation: async () => true, policyOff: async () => false, wslVersion: async () => "3.0.5", othersRunning: async () => more.others ?? [],
    taskThere: async () => true,
    elevated: async (script) => (admin.push(script), 0),
    command: (withHome) => void commands.push(withHome),
    run: async (args) => {
      calls.push(args);
      if (args[0] === "--list") return ran(distros.join("\r\n"));
      if (args[0] === "--import") distros.push(args[1]!);
      if (args[0] === "--unregister") distros.splice(distros.indexOf(args[1]!), 1);
      return ran();
    },
    env, ...more,
  };
  return { fake, calls, admin, commands, env, config: path.join(env.USERPROFILE, ".wslconfig"), made: path.join(env.LOCALAPPDATA, "yourcanvas", "home", "made.json") };
}

test("a PC that cannot run a home says why before any download, one reason per row of the design", async (t) => {
  const cases: [Partial<WindowsPc>, string | undefined][] = [
    [{}, undefined],
    [{ build: 19045 }, "windows10"],
    [{ build: 22000 }, "windows10"],
    [{ arch: "arm64" }, "windowsArm"],
    [{ memory: 7.4 * GIB }, "windowsMemory"],
    [{ virtualisation: async () => false }, "kvm"],
    [{ policyOff: async () => true }, "wslPolicy"],
  ];
  for (const [more, why] of cases) assert.deepEqual(await windowsSteps(pc(t, more).fake).notHere(), why && { why }, why ?? "none");
  const p = pc(t);
  writeFileSync(p.config, "[wsl2]\r\nnestedVirtualization=false # mine\r\n");
  assert.deepEqual(await windowsSteps(p.fake).notHere(), { why: "wslNested" });
  writeFileSync(p.config, "[wsl2]\r\nmemory=2GB\r\n");
  assert.deepEqual(await windowsSteps(p.fake).notHere(), { why: "wslMemory" }, "the person's own budget, under the home's floor");
  writeFileSync(p.config, "[wsl2]\r\nmemory=6144MB\r\n");
  assert.equal(await windowsSteps(p.fake).notHere(), undefined);
});

test("around the home: one administrator prompt with the port and the user, the .wslconfig merged and what it held kept, then WSL starts again", async (t) => {
  const p = pc(t);
  writeFileSync(p.config, "[wsl2]\r\nguiApplications=false\r\n");
  const lines: string[] = [];
  await windowsSteps(p.fake).around({ port: 7443, log: (l) => void lines.push(l) });
  assert.deepEqual(p.admin, [adminScript({ port: 7443, user: "PC\\anna", wsl: "none" })]);
  assert.match(p.admin[0]!, /-LocalPorts 7443 -Action Allow -Profiles Any/);
  assert.match(p.admin[0]!, /FromBase64String\('UENcYW5uYQ=='\)\)\n.*-AtLogOn -User \$user.*\n.*\n.*-UserId \$user -LogonType S4U/);
  assert.equal(readFileSync(p.config, "utf8"), "[wsl2]\r\nguiApplications=false\r\nnetworkingMode=mirrored\r\nmemory=9GB\r\n\r\n[general]\r\ninstanceIdleTimeout=-1\r\n\r\n[experimental]\r\nhostAddressLoopback=true\r\n");
  assert.equal(JSON.parse(readFileSync(p.made, "utf8")).length, 4);
  assert.deepEqual(p.calls.at(-1), ["--shutdown"]);
  const stuck = pc(t, { run: async (args) => (args[0] === "--shutdown" ? ran("", 1) : ran()) });
  await assert.rejects(windowsSteps(stuck.fake).around({ port: 7443, log: () => {} }), /WSL did not stop/);
  assert.equal(existsSync(stuck.config), false, "a stop that fails writes nothing, so the next try stops it again");
  const again = pc(t);
  writeFileSync(again.config, readFileSync(p.config));
  await windowsSteps(again.fake).around({ port: 7443, log: () => {} });
  assert.equal(again.calls.some((c) => c[0] === "--shutdown"), false, "nothing to change: no restart of WSL");
});

test("around the home: no WSL installs it, an old one updates; a WSL that needs a restart, a declined prompt and other running Linux systems stop it with what only the person can do", async (t) => {
  const none = pc(t, { wslVersion: async () => undefined });
  await assert.rejects(windowsSteps(none.fake).around({ port: 7443, log: () => {} }), (e: Stopped) => e instanceof Stopped && e.need.need === "restart");
  assert.match(none.admin[0]!, /^& "\$env:SystemRoot\\System32\\wsl\.exe" --install --no-distribution/m, "System32's own wsl.exe");
  const old = pc(t, { wslVersion: async () => "2.4.13" });
  await windowsSteps(old.fake).around({ port: 7443, log: () => {} });
  assert.match(old.admin[0]!, /^& "\$env:SystemRoot\\System32\\wsl\.exe" --update/m);
  assert.doesNotMatch(adminScript({ port: 7443, user: "PC\\anna’; Remove-Item", wsl: "none" }), /Remove-Item/, "a name is data, never the script's text");
  assert.throws(() => adminScript({ port: 7443, user: "anna", wsl: "none" }), /the administrator step got/);
  assert.match(none.admin[0]!, /--no-distribution.*\nexit 0\n/, "after installing WSL, nothing more until the restart");
  const declined = pc(t, { elevated: async () => Promise.reject(new AdminDeclined("no")) });
  await assert.rejects(windowsSteps(declined.fake).around({ port: 7543, log: () => {} }), (e: Stopped) => {
    assert.equal(e.need.need, "root");
    assert.deepEqual((e.need as { commands: string[] }).commands, adminScript({ port: 7543, user: "PC\\anna", wsl: "none" }).split("\n"), "by hand, the same script");
    return true;
  });
  const others = pc(t, { others: ["Ubuntu"] });
  const steps = windowsSteps(others.fake);
  await assert.rejects(steps.around({ port: 7443, log: () => {} }), (e: Stopped) => e.need.need === "otherLinux");
  assert.equal(existsSync(others.config), false, "nothing written before the person agreed");
  steps.consent();
  await steps.around({ port: 7443, log: () => {} });
  assert.deepEqual(others.calls.at(-1), ["--shutdown"]);
});

test("the home's own Linux: imported once from its root image into the app's folder, told the drive its disk is on", async (t) => {
  const p = pc(t);
  const steps = windowsSteps(p.fake);
  await assert.rejects(steps.ownLinux(undefined, () => {}), /root image of the home's Linux is not there/);
  await steps.ownLinux("C:\\dl\\root.tar.gz", () => {});
  const folder = path.join(p.env.LOCALAPPDATA, "yourcanvas", "home");
  assert.deepEqual(p.calls.find((c) => c[0] === "--import"), ["--import", "YourCanvas", folder, "C:\\dl\\root.tar.gz", "--version", "2"]);
  const hostDisk = p.calls.at(-1)!;
  assert.deepEqual(hostDisk.slice(0, 6), ["-d", "YourCanvas", "-u", "root", "--cd", "~"]);
  assert.deepEqual(hostDisk.slice(-2), ["/mnt/c", "/etc"]);
  assert.equal(inLinux("D:\\Users\\anna\\AppData\\Local\\yourcanvas\\home"), "/mnt/d/Users/anna/AppData/Local/yourcanvas/home");
  assert.deepEqual(p.commands, [true], "the command on the Path runs the home's from now on");
  const imports = p.calls.filter((c) => c[0] === "--import").length;
  await steps.ownLinux("C:\\dl\\root.tar.gz", () => {});
  assert.equal(p.calls.filter((c) => c[0] === "--import").length, imports, "not twice");
});

test("the home's own Linux has WSLg off in its wsl.conf, added once to a Linux imported without it", async (t) => {
  const p = pc(t, { distros: ["YourCanvas"] });
  await windowsSteps(p.fake).ownLinux(undefined, () => {});
  const [script, , drive] = p.calls.at(-1)!.slice(-4);
  const etc = path.join(testDir(t), "etc");
  mkdirSync(etc);
  const before = "[boot]\nsystemd=true\n\n[user]\ndefault=yc\n\n[interop]\nenabled=false\nappendWindowsPath=false\n";
  writeFileSync(path.join(etc, "wsl.conf"), before);
  for (let i = 0; i < 2; i++) execFileSync("sh", ["-c", script!, "sh", drive!, etc]);
  assert.equal(readFileSync(path.join(etc, "wsl.conf"), "utf8"), `${before}\n[general]\nguiApplications=false\n`);
  assert.equal(readFileSync(path.join(etc, "yourcanvas", "host-disk"), "utf8"), "/mnt/c\n");
  const image = "[boot]\nsystemd=true\n\n[general]\nguiApplications=false\n\n[user]\ndefault=yc\n";
  writeFileSync(path.join(etc, "wsl.conf"), image);
  execFileSync("sh", ["-c", script!, "sh", drive!, etc]);
  assert.equal(readFileSync(path.join(etc, "wsl.conf"), "utf8"), image, "a root image that has it stays as it is");
});

test("removing: without its data the Linux stops and stays; with it, it goes; the app's .wslconfig keys go back, the rule and the task go by one prompt", async (t) => {
  for (const data of [false, true]) {
    const p = pc(t, { distros: ["YourCanvas"] });
    writeFileSync(p.config, "[general]\ninstanceIdleTimeout=60000\n");
    const steps = windowsSteps(p.fake);
    await steps.around({ port: 7443, log: () => {} });
    await steps.removed({ data, log: () => {} });
    assert.deepEqual(p.calls.find((c) => c[0] === "--unregister" || c[0] === "--terminate"), [data ? "--unregister" : "--terminate", "YourCanvas"]);
    assert.equal(readFileSync(p.config, "utf8"), "[general]\ninstanceIdleTimeout=60000\n");
    assert.equal(p.admin.at(-1), REMOVE_SCRIPT);
    assert.equal(existsSync(path.join(p.env.LOCALAPPDATA, "yourcanvas", "home")), !data);
    assert.deepEqual(p.commands, [!data]);
  }
  const none = pc(t, { distros: ["YourCanvas"] });
  const noneSteps = windowsSteps(none.fake);
  await noneSteps.around({ port: 7443, log: () => {} });
  assert.equal(existsSync(none.config), true);
  await noneSteps.removed({ data: false, log: () => {} });
  assert.equal(existsSync(none.config), false, "a .wslconfig the app made goes");
  const stuck = pc(t, { distros: ["YourCanvas"], run: async (args) => (args[0] === "--list" ? ran("YourCanvas") : args[0] === "--unregister" ? ran("", 1) : ran()) });
  mkdirSync(path.join(stuck.env.LOCALAPPDATA, "yourcanvas", "home"), { recursive: true });
  const lines: string[] = [];
  await windowsSteps(stuck.fake).removed({ data: true, log: (l) => void lines.push(l) });
  assert.equal(existsSync(path.join(stuck.env.LOCALAPPDATA, "yourcanvas", "home")), true, "a Linux that did not go keeps its disk");
  assert.match(lines.join("\n"), /could not be removed/);
  const silent = pc(t, { run: async (args) => (args[0] === "--list" || args[0] === "--unregister" ? ran("", 1) : ran()), elevated: async () => Promise.reject(new Error("no prompt")) });
  mkdirSync(path.join(silent.env.LOCALAPPDATA, "yourcanvas", "home"), { recursive: true });
  await windowsSteps(silent.fake).removed({ data: true, log: () => {} });
  assert.equal(existsSync(path.join(silent.env.LOCALAPPDATA, "yourcanvas", "home")), true, "WSL that says nothing is no proof the Linux went");
  assert.deepEqual(silent.commands, [false], "the local clean-up goes on when the elevated step fails");
});

test("the uninstaller carries the app's own remove and take-back scripts, encoded", () => {
  const nsh = readFileSync(new URL("../src/desktop/installer.nsh", import.meta.url), "utf8");
  assert.ok(nsh.includes(`-EncodedCommand ${encoded(REMOVE_SCRIPT)}'`), "the rule and the task");
  assert.ok(nsh.includes(`-EncodedCommand ${encoded(TAKE_BACK_SCRIPT)}\``), "the .wslconfig keys");
  assert.doesNotMatch(nsh, /\$\{Silent\}\s*$/m, "the one-click uninstaller is always silent by then: only /S counts");
  assert.match(nsh, /\$\{GetOptions\} \$1 "\/S" \$2\n\s*\$\{If\} \$\{Errors\}/);
  assert.deepEqual([...nsh.matchAll(/nsExec::Exec `"?([^ `"]*(?:wsl|powershell)\.exe)/g)].map((m) => m[1]).filter((exe) => !exe.startsWith("$SYSDIR\\")), ["powershell.exe"], "the Path line only; every home step calls the 64-bit programs");
  assert.ok(nsh.indexOf("${DisableX64FSRedirection}") < nsh.indexOf("--terminate") && nsh.indexOf("yc_home_stays:") < nsh.indexOf("${EnableX64FSRedirection}"));
});

test("the home's side on Windows: its downloads in the app's folder named as /mnt/<drive>; every file question and command through wsl.exe in the home's Linux", async (t) => {
  const seen: string[][] = [];
  const side = windowsSide(async (args) => (seen.push(args), args.includes("readlink") ? ran("0.0.50\n") : args.includes("test") ? ran("", 1) : ran("out\n")), { LOCALAPPDATA: "C:\\Users\\anna\\AppData\\Local" });
  assert.deepEqual(side.downloads("0.0.50"), { here: path.join("C:\\Users\\anna\\AppData\\Local", "yourcanvas", "home", "downloads", "0.0.50"), there: "/mnt/c/Users/anna/AppData/Local/yourcanvas/home/downloads/0.0.50" });
  assert.equal(await side.readlink("/r/current"), "0.0.50");
  assert.equal(await side.exists("/r/current"), false);
  assert.equal(await side.run("/r/0.0.50/yourcanvas", ["install", "--home", "/s"], { LANG: "nl_NL.UTF-8" }, () => {}), "out\n");
  assert.deepEqual(seen.at(-1), ["-d", "YourCanvas", "--cd", "~", "--exec", "env", "LANG=nl_NL.UTF-8", "/r/0.0.50/yourcanvas", "install", "--home", "/s"]);
});

test("the existing limited task wakes WSL and reports only private interface addresses after the desktop quits", () => {
  const script = adminScript({ port: 7443, user: "PC\\anna", wsl: "none" });
  assert.match(script, /-LogonType S4U -RunLevel Limited/);
  assert.match(script, /-RepetitionInterval \(New-TimeSpan -Minutes 1\)/);
  assert.match(script, /Register-ScheduledTask -TaskName 'Your Canvas home' -Action @\(\$wake, \$report\)/);
  for (const body of [script, CHECK_TASK]) {
    assert.ok(body.includes("-d YourCanvas --exec /bin/true"));
    assert.ok(body.includes(`-EncodedCommand ${encoded(REPORT_ADDRESSES)}'`));
  }
  assert.ok(REPORT_ADDRESSES.includes("command = 'windows-addresses'; addresses = $ips"));
  assert.match(REPORT_ADDRESSES, /\$body \| & .*?wsl\.exe" -d YourCanvas .*?--exec \/home\/yc\/\.local\/bin\/yourcanvas ask --home \/home\/yc\/\.local\/share\/yourcanvas-supervisor \| Out-Null/);
  assert.doesNotMatch(CHECK_TASK + REPORT_ADDRESSES, /-Verb RunAs|Register-ScheduledTask|Unregister-ScheduledTask|NetFirewall|Invoke-Expression|this-machine|-u root/i);
  const allowed = new RegExp(REPORT_ADDRESSES.match(/-match '([^']+)'/)![1]!);
  for (const ip of ["10.1.1.3", "172.16.0.1", "172.31.5.7", "192.168.10.11", "100.64.0.3", "100.127.1.2"]) assert.ok(allowed.test(ip), ip);
  for (const ip of ["127.0.0.1", "169.254.1.4", "172.15.0.1", "172.32.0.1", "192.169.1.1", "100.63.1.1", "100.128.1.2", "203.0.113.1"]) assert.ok(!allowed.test(ip), ip);
});

test("an older task Windows will not change stays in place without asking to elevate", async (t) => {
  const p = pc(t, { taskThere: async () => "legacy" });
  const log: string[] = [];
  assert.equal(await windowsSteps(p.fake).startsItself((line) => log.push(line)), true);
  assert.deepEqual(p.admin, []);
  assert.match(log[0]!, /Keep the desktop app running/);
});

test("the Windows setup scripts parse and only the old home task is upgraded, where there is PowerShell", (t) => {
  const shell = ["pwsh", "powershell.exe"].find((s) => {
    try {
      return execFileSync(s, ["-NoProfile", "-Command", "1"], { stdio: "pipe" }) !== undefined;
    } catch {
      return false;
    }
  });
  if (!shell) return t.skip("no PowerShell here");
  const dir = testDir(t);
  const scripts = [adminScript({ port: 7443, user: "PC\\anna", wsl: "install" }), CHECK_TASK, REPORT_ADDRESSES, REMOVE_SCRIPT, TAKE_BACK_SCRIPT];
  const parse = scripts.map((script, i) => {
    const file = path.join(dir, `script-${i}.ps1`);
    writeFileSync(file, script);
    return `$e = $null; [void][System.Management.Automation.Language.Parser]::ParseFile('${file}', [ref]$null, [ref]$e); $e.Count`;
  });
  const parsed = execFileSync(shell, ["-NoProfile", "-Command", parse.join("; ")], { encoding: "utf8" }).trim().split(/\r?\n/);
  assert.equal(parsed.length, scripts.length);
  for (const [i, script] of scripts.entries()) assert.equal(parsed[i], "0", script);
  const upgrade = CHECK_TASK.replace("[Security.Principal.WindowsIdentity]::GetCurrent()", "[pscustomobject]@{Name='PC\\anna';User=@{Value='own-id'}}")
    .replace("Get-ScheduledTask ", "Read-TestTask ").replaceAll("New-ScheduledTaskAction ", "New-TestAction ")
    .replace("Set-ScheduledTask ", "Set-TestTask ");
  assert.doesNotMatch(upgrade, /\b(?:Get|New|Set)-ScheduledTask/);
  const fake = [
    "$env:SystemRoot = 'C:\\Windows'",
    "function Read-TestTask { if ($mode -eq 'missing') { return }; return $item }",
    "function New-TestAction { param ($Execute, $Argument) return [pscustomobject]@{Execute=$Execute;Arguments=$Argument} }",
    "function Set-TestTask { param ($TaskName, $TaskPath, $Action, $Trigger)",
    "  if ($mode -eq 'denied') { throw 'not writable' }",
    "  if ($TaskName -ne 'Your Canvas home' -or $Action.Count -ne 2 -or $Trigger[0].Repetition.Interval -ne 'PT1M') { throw 'unexpected edit' }",
    "  $script:updated++",
    "}",
    "foreach ($mode in @('old','denied','missing','other','highest','custom')) {",
    "$script:updated = 0",
    "$item = [pscustomobject]@{Principal=@{UserId='own-id';LogonType='S4U';RunLevel='Limited'};Actions=@(@{Execute='C:\\Windows\\System32\\wsl.exe';Arguments='-d YourCanvas --exec /bin/true'});Triggers=@(@{Repetition=@{Interval='PT10M'}})}",
    "if ($mode -eq 'other') { $item.Principal.UserId = 'another' }",
    "if ($mode -eq 'highest') { $item.Principal.RunLevel = 'Highest' }",
    "if ($mode -eq 'custom') { $item.Actions[0].Arguments = '-d Other' }",
    "$outcome = & {", upgrade, "}",
    "'{0} {1} {2}' -f $mode, $outcome, $script:updated",
    "}",
  ].join("\n");
  const output = execFileSync(shell, ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded(fake)], { encoding: "utf8" });
  assert.deepEqual(output.trim().split(/\r?\n/), ["old present 1", "denied legacy 0", "missing missing 0", "other present 0", "highest present 0", "custom present 0"]);
  const report = REPORT_ADDRESSES.split("\n$body |")[0]!.replace("[Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()", "$adapters");
  assert.doesNotMatch(report, /GetAllNetworkInterfaces|wsl\.exe/);
  const sample = [
    "$adapters = @([pscustomobject]@{ OperationalStatus='Up'; NetworkInterfaceType='Ethernet' })",
    "$adapters[0] | Add-Member -MemberType ScriptMethod -Name GetIPProperties -Value {",
    "  [pscustomobject]@{ UnicastAddresses = @($inputs | ForEach-Object { [pscustomobject]@{Address=[ipaddress]$_} }) }",
    "}",
    "foreach ($inputs in @(@('192.168.10.11','100.64.0.3','100.64.0.3','203.0.113.1','::1'),@('10.0.0.1'),@('127.0.0.1'))) {",
    report,
    "$body",
    "}",
  ].join("\n");
  const reports = execFileSync(shell, ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded(sample)], { encoding: "utf8" });
  assert.deepEqual(reports.trim().split(/\r?\n/).map((line) => JSON.parse(line)), [
    { command: "windows-addresses", addresses: ["100.64.0.3", "192.168.10.11"] },
    { command: "windows-addresses", addresses: ["10.0.0.1"] },
    { command: "windows-addresses", addresses: [] },
  ]);
});

test("the home starts itself while its task is there; a task Windows says is gone sets it up again, one it did not say about does not", async (t) => {
  for (const [there, starts] of [[true, true], [false, false], [undefined, true]] as const) {
    assert.equal(await windowsSteps(pc(t, { taskThere: async () => there }).fake).startsItself(), starts, String(there));
  }
});
