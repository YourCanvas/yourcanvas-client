import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { commandScript, NO_HOME, NO_HOME_HELP, PROFILE_LINES, putCommandOnPath, WINDOWS_COMMAND, WINDOWS_HOME_COMMAND, windowsPath } from "../src/program/command.ts";
import { testDir } from "./support/dir.ts";

const SCRIPT_HASH = "28b8b6ef19849def14c9f3cbf7de13bbd180c61ffebc993275660cd1de861ba7";

test("the app puts yourcanvas on PATH: its help and a no-home line without a home; it renews its own older script, never another", (t) => {
  const user = testDir(t);
  const place = path.join(user, "Library", "Application Support", "yourcanvas", "runtime");
  writeFileSync(path.join(user, ".zprofile"), "eval something\n");
  putCommandOnPath({ place, platform: "darwin", user });
  putCommandOnPath({ place, platform: "darwin", user });
  const file = path.join(user, ".local", "bin", "yourcanvas");
  assert.equal(readFileSync(file, "utf8"), commandScript(place));
  assert.equal(readFileSync(path.join(user, ".zprofile"), "utf8"), `eval something\n${PROFILE_LINES}`, "once");
  assert.throws(() => execFileSync(file, ["status"], { stdio: "pipe" }), (e: { status: number; stderr: Buffer }) => e.status === 3 && String(e.stderr) === `${NO_HOME}\n`);
  const run = (...args: string[]) => {
    const r = spawnSync(file, args, { encoding: "utf8" });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };
  for (const args of [[], ["help"], ["--help"], ["-h"], ["help", "update"], ["update", "--help"]]) assert.deepEqual(run(...args), { code: 0, out: `${NO_HOME_HELP}\n`, err: "" }, args.join(" "));
  assert.deepEqual(run("foo"), { code: 2, out: "", err: 'Unknown command "foo".\nRun "yourcanvas help" to see the available commands.\n' });
  assert.deepEqual(run("--bogus"), { code: 2, out: "", err: 'Unknown option "--bogus".\nRun "yourcanvas help" to see the available options.\n' });
  const older = commandScript(place).replace(/help\(\) \{[\s\S]*\nesac\n/, "").replace(/printf .*/, "echo an older one >&2");
  writeFileSync(file, older);
  putCommandOnPath({ place, platform: "darwin", user });
  assert.equal(readFileSync(file, "utf8"), commandScript(place), "its own older script for this place, renewed");
  const homes = commandScript(path.join(user, "elsewhere"));
  writeFileSync(file, homes);
  putCommandOnPath({ place, platform: "darwin", user });
  assert.equal(readFileSync(file, "utf8"), homes, "never over the home's own, for another place");
  writeFileSync(file, "#!/bin/sh\necho the person's own\n");
  putCommandOnPath({ place, platform: "darwin", user });
  assert.equal(readFileSync(file, "utf8"), "#!/bin/sh\necho the person's own\n", "never over a file that is not ours");
  const linux = testDir(t);
  putCommandOnPath({ place, platform: "linux", user: linux });
  assert.deepEqual([existsSync(path.join(linux, ".local", "bin", "yourcanvas")), existsSync(path.join(linux, ".zprofile"))], [true, false]);
});

test("Windows: a .cmd that says there is no home yet, its folder on the user's Path once, by the registry and not setx", (t) => {
  const local = testDir(t);
  const ran: string[] = [];
  for (let i = 0; i < 2; i++) putCommandOnPath({ place: "unused", platform: "win32", env: { LOCALAPPDATA: local }, powershell: (s) => void ran.push(s) });
  assert.equal(readFileSync(path.join(local, "yourcanvas", "bin", "yourcanvas.cmd"), "utf8"), WINDOWS_COMMAND);
  assert.deepEqual(ran, [windowsPath(path.join(local, "yourcanvas", "bin"))], "once");
  assert.match(ran[0]!, /DoNotExpandEnvironmentNames/);
  assert.match(ran[0]!, /GetValueKind\('Path'\)/);
  assert.doesNotMatch(ran[0]!, /setx/i);
});

test("Windows with a home: the .cmd runs the home's own command in its Linux and passes its exit code; without one again, the no-home text", (t) => {
  const local = testDir(t);
  const file = path.join(local, "yourcanvas", "bin", "yourcanvas.cmd");
  const put = (windowsHome: boolean) => putCommandOnPath({ place: "unused", windowsHome, platform: "win32", env: { LOCALAPPDATA: local }, powershell: () => {} });
  put(true);
  assert.equal(readFileSync(file, "utf8"), "@echo off\r\n\"%SystemRoot%\\System32\\wsl.exe\" -d YourCanvas --cd ~ --exec .local/bin/yourcanvas %*\r\nexit /b %errorlevel%\r\n");
  assert.equal(readFileSync(file, "utf8"), WINDOWS_HOME_COMMAND);
  put(false);
  assert.equal(readFileSync(file, "utf8"), WINDOWS_COMMAND);
});

test("the script is the supervisor's, to the byte", () => {
  assert.equal(createHash("sha256").update(commandScript("/place")).digest("hex"), SCRIPT_HASH);
});

test("Windows: the .cmd prints the same help and lines as the script, with the same exit codes", () => {
  const lines = WINDOWS_COMMAND.split("\r\n");
  const said = (label: string) => {
    const from = lines.indexOf(label) + 1;
    return lines.slice(from, lines.findIndex((line, i) => i >= from && line.startsWith("exit /b")));
  };
  // cmd's echo( prints what follows it; ^ only escapes outside quotes, and %% is one %.
  const printed = (line: string) => line.replace(/^(>&2 )?echo\(/, "").replace(/\^(.)/g, "$1").replace(/%%/g, "%");
  assert.equal(said(":help").map(printed).join("\n"), NO_HOME_HELP);
  assert.ok(said(":help").every((line) => line.startsWith("echo(")), "to stdout");
  assert.equal(said(":nohome").map(printed).join("\n"), NO_HOME);
  assert.ok(said(":nohome").every((line) => line.startsWith(">&2 echo(")), "to stderr");
  assert.deepEqual(said(":unknown").map(printed), ['Unknown command "%first%".', 'Run "yourcanvas help" to see the available commands.']);
  assert.deepEqual(said(":option").map(printed), ['Unknown option "%first%".', 'Run "yourcanvas help" to see the available options.']);
  assert.deepEqual(["help", "known", "unknown", "option", "nohome"].map((label) => lines[lines.indexOf(`:${label}`) + said(`:${label}`).length + 1]), ["exit /b 0", "exit /b 1", "exit /b 2", "exit /b 2", "exit /b 3"]);
  assert.match(WINDOWS_COMMAND, / switch\) do if "%first%"=="%%c" exit \/b 0/);
  assert.ok(lines.every((line) => !/(^|[^^])[<>|&]/.test(line.replace(/"[^"]*"/g, "").replace(/^>&2 /, "").replace(/ exit \/b \d$/, ""))), "< > | & escaped outside quotes");
});
