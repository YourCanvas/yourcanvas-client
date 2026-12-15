// Nothing drives the packed window (its fuses), so the test reads the app's log.
import assert from "node:assert/strict";
import { spawn, execFileSync, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { until } from "../support/dir.ts";

const PACKED = process.env.YC_DESKTOP_APP ? path.resolve(process.env.YC_DESKTOP_APP) : undefined;

type Started = { child: ChildProcess; exited: Promise<number | null>; output: () => string; home: string };

/** Windows removes no file a running program holds. */
function ownDir(t: TestContext) {
  const dir = mkdtempSync(path.join(tmpdir(), "yct-"));
  const apps: Started[] = [];
  t.after(async () => {
    for (const { child, exited } of apps) {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      await exited;
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 10 });
  });
  return { dir, apps };
}

function start(own: { apps: Started[] }, program: string, dir: string, { env = {}, args = [] as string[] } = {}): Started {
  const home = path.join(dir, "home");
  mkdirSync(home, { recursive: true, mode: 0o700 });
  writeFileSync(path.join(home, "menu-bar.json"), JSON.stringify({ startAtLoginSet: true }));
  const child: ChildProcess = spawn(program, [...args, "--home", home, "--supervisor-home", path.join(dir, "supervisor"), "--use-mock-keychain"], {
    env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout!.on("data", (d) => (output += d));
  child.stderr!.on("data", (d) => (output += d));
  const exited = new Promise<number | null>((resolve) => child.once("exit", (code) => resolve(code)));
  const started = { child, exited, output: () => output, home };
  own.apps.push(started);
  return started;
}

function logged(app: Started): string {
  try {
    return readFileSync(path.join(app.home, "app.log"), "utf8");
  } catch {
    return "";
  }
}

async function opened(app: Started): Promise<void> {
  await until(() => logged(app).includes("The page is open."), 30_000).catch(() => {
    const ended = app.child.exitCode ?? app.child.signalCode;
    throw new Error(`the window opened no screens in 30 s (${ended === null ? "still running" : `ended: ${ended}`}); it said: ${app.output().slice(-1500)}`);
  });
}

async function served(app: Started): Promise<string> {
  const { port } = JSON.parse(readFileSync(path.join(app.home, "port.json"), "utf8"));
  return (await fetch(`http://127.0.0.1:${port}/`)).text();
}

async function end(app: Started): Promise<void> {
  app.child.kill("SIGKILL");
  await app.exited;
}

test("the packed app starts and its window opens its screens, with no DevTools port", { skip: !PACKED, timeout: 90_000 }, async (t) => {
  const own = ownDir(t);
  const app = start(own, PACKED!, own.dir, { args: ["--remote-debugging-port=0"] });
  await opened(app);
  assert.match(await served(app), /<meta name="yourcanvas-client" content="program"/);
  assert.equal(existsSync(path.join(app.home, "window", "DevToolsActivePort")), false, "no DevTools port");
  assert.doesNotMatch(app.output(), /DevTools listening/, "no DevTools port");
});

test("the packed app is no tool: ELECTRON_RUN_AS_NODE, NODE_OPTIONS, --inspect, --remote-debugging-port and --files do nothing, and it opens its own screens", { skip: !PACKED, timeout: 90_000 }, async (t) => {
  const own = ownDir(t);
  const { dir } = own;
  const marker = path.join(dir, "ran");
  writeFileSync(path.join(dir, "load.cjs"), `require("fs").writeFileSync(process.env.YC_RAN, "NODE_OPTIONS")`);
  mkdirSync(path.join(dir, "pages"));
  writeFileSync(path.join(dir, "pages", "index.html"), "<!doctype html><title>other</title><p>Not yours</p>");
  const app = start(own, PACKED!, dir, {
    // No colon in the script: on Windows one that looks like an address ends Electron before the app runs.
    env: { ELECTRON_RUN_AS_NODE: "1", NODE_OPTIONS: `--require ${path.join(dir, "load.cjs")}`, YC_RAN: marker },
    args: ["-e", `require("fs").writeFileSync(process.env.YC_RAN, "ELECTRON_RUN_AS_NODE")`, "--inspect=0", "--remote-debugging-port=0", "--files", path.join(dir, "pages")],
  });
  await opened(app);
  const page = await served(app);
  assert.doesNotMatch(page, /Not yours/, "only its own screens");
  assert.match(page, /<meta name="yourcanvas-client" content="program"/);
  assert.equal(existsSync(marker), false, existsSync(marker) ? `a script ran: ${readFileSync(marker, "utf8")}` : "");
  assert.doesNotMatch(app.output(), /Debugger listening|DevTools listening/, "no Node inspector or DevTools port");
  assert.equal(existsSync(path.join(app.home, "window", "DevToolsActivePort")), false, "no DevTools port");
  assert.equal(app.child.exitCode, null, "it runs as the app");
});

test("a copy of the packed app whose app.asar was changed, in its code or in a screen, does not start; the copy as it was does", { skip: !PACKED || process.platform !== "darwin", timeout: 120_000 }, async (t) => {
  const own = ownDir(t);
  const { dir } = own;
  const bundle = path.resolve(PACKED!, "../../..");
  const copy = path.join(dir, path.basename(bundle));
  execFileSync("ditto", [bundle, copy]);
  const program = path.join(copy, path.relative(bundle, PACKED!));
  const before = start(own, program, path.join(dir, "before"));
  await opened(before);
  await end(before);
  const asar = path.join(copy, "Contents", "Resources", "app.asar");
  const original = readFileSync(asar);
  const header = JSON.parse(original.subarray(16, 16 + original.readUInt32LE(12)).toString("utf8"));
  const files = 8 + original.readUInt32LE(4);
  for (const [what, place] of [["code", ["build", "desktop", "main.mjs"]], ["screen", ["dist", "index.html"]]] as const) {
    const entry = place.reduce((dir, name) => dir?.files?.[name], header);
    assert.ok(entry?.offset !== undefined, `the ${what} is in the archive`);
    const bytes = Buffer.from(original);
    const at = files + Number(entry.offset) + Math.floor(entry.size / 2);
    bytes[at] = bytes[at] ^ 1;
    writeFileSync(asar, bytes);
    const app = start(own, program, path.join(dir, what));
    const code = await Promise.race([app.exited, new Promise<"runs">((resolve) => setTimeout(() => resolve("runs"), 20_000))]);
    assert.notEqual(code, "runs", `with its ${what} changed it should not start: ${app.output().slice(-400)}`);
    assert.notEqual(code, 0);
    assert.doesNotMatch(logged(app), /The page is open\./, "it ended before its window opened");
  }
});
