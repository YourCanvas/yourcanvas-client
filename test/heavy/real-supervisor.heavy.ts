import assert from "node:assert/strict";
import { execFile, execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { chromium, type Page } from "playwright-core";
import { serveClient } from "../../src/program/serve.ts";
import { pairAtStart } from "../../src/program/supervisor.ts";
import { builtClient } from "../support/build.ts";
import { testDir, until } from "../support/dir.ts";
import { introDone } from "../support/intro.ts";

const SUPERVISOR_REPO = process.env.YCE_SUPERVISOR_REPO ? path.resolve(process.env.YCE_SUPERVISOR_REPO) : fileURLToPath(new URL("../../../yourcanvas-supervisor", import.meta.url));
const SUPERVISOR_REF = process.env.YCE_SUPERVISOR_REF ?? "main";
const ENGINE = fileURLToPath(new URL("../stand-ins/connection-engine-main.ts", import.meta.url));
const MAIN = fileURLToPath(new URL("../../src/program/main.ts", import.meta.url));

function standInMachine(dir: string) {
  let n = 0;
  return {
    kind: "stand-in",
    async start(request: { hostKey?: string } | undefined, signal: AbortSignal) {
      const portFile = path.join(dir, `engine-port-${n++}`);
      const args = [ENGINE, "--port-file", portFile, ...(request?.hostKey ? [`--host-key=${request.hostKey}`] : [])];
      const child = spawn(process.execPath, args, { stdio: "inherit" });
      const exited = new Promise<string>((resolve) => child.once("exit", (code, sig) => resolve(sig ? `It was ended by ${sig}.` : `It exited with code ${code}.`)));
      while (!existsSync(portFile)) {
        if (signal.aborted) throw (child.kill("SIGKILL"), new Error("The stand-in machine gave up starting."));
        await sleep(20);
      }
      const address = `http://127.0.0.1:${readFileSync(portFile, "utf8")}`;
      return {
        address, exited,
        async stop() {
          if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
          await exited;
        },
      };
    },
  };
}

async function homeRuns(page: Page) {
  const home = page.locator(".home-row");
  await home.locator(".s-chip").getByText("Runs", { exact: true }).waitFor();
  await home.locator("button[aria-controls=dev-home]").click();
}

test("the real supervisor's front door: the client program and a browser each pair from its link and see both engines", { timeout: 300_000 }, async (t) => {
  const dir = testDir(t);
  const code = path.join(dir, "supervisor");
  mkdirSync(code);
  execFileSync("sh", ["-c", `git -C "$0" archive "$1" | tar -x -C "$2"`, SUPERVISOR_REPO, SUPERVISOR_REF, code]);
  symlinkSync(path.join(SUPERVISOR_REPO, "node_modules"), path.join(code, "node_modules"));
  const { parseConfiguration } = await import(path.join(code, "src/configuration.ts"));
  const { startSupervisor } = await import(path.join(code, "src/supervisor.ts"));
  const home = path.join(dir, "sv");
  const port = 21_000 + Math.floor(Math.random() * 30_000);
  const configuration = parseConfiguration({
    engineMachine: { kind: "stand-in" },
    assistantEngine: { code: path.join(code, "test/stand-ins/assistant-engine"), home: path.join(dir, "ae") },
    frontDoor: { port, client: await builtClient() },
  }, home);
  const supervisor = await startSupervisor({ home, configuration, machine: standInMachine(dir) });
  t.after(() => supervisor.stop());
  await until(async () => (await supervisor.state()).assistantEngine.state === "running", 60_000);
  await until(() => readFileSync(path.join(home, "supervisor.log"), "utf8").includes("The assistant engine's key is on the connection engine's key list."), 30_000);

  const programHome = path.join(dir, "program");
  const run = (...args: string[]) => promisify(execFile)(process.execPath, [MAIN, ...args, "--home", programHome]);
  const said: string[] = [];
  assert.equal(await pairAtStart({ home: programHome, supervisorHome: home, name: "Anna's Mac", log: (l) => void said.push(l) }), "paired");
  assert.equal(await pairAtStart({ home: path.join(dir, "program-2"), supervisorHome: home, name: "Anna's other Mac", log: (l) => void said.push(l) }), "none");
  assert.deepEqual(said, ["Paired with the supervisor on this computer.", "The supervisor on this computer pairs its first device only; this one pairs with a link from a paired device (Add a device)."]);
  const status = await run("status");
  assert.match(status.stdout, /Connection engine: running since .+, 0 restarts, version 0\.1\.0\nAssistant engine: running since .+, 0 restarts, version 8\.8\.8\n$/);

  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const served = await serveClient({ home: programHome, port: 0, files: await builtClient() });
  t.after(() => served.close());
  const viaProgram = await (await browser.newContext()).newPage();
  await introDone(viaProgram);
  await viaProgram.goto(served.opening);
  await viaProgram.evaluate(() => void (location.hash = "#/settings/home"));
  await homeRuns(viaProgram);
  await viaProgram.getByText("version 8.8.8").waitFor();
  await viaProgram.goto(`http://127.0.0.1:${served.port}/#/sources`);
  await viaProgram.getByText("anna@webmail.test").first().waitFor();

  await assert.rejects(supervisor.pairingLink(), /A device is already paired with this host/);
  await viaProgram.goto(`http://127.0.0.1:${served.port}/#/devices`);
  await viaProgram.getByRole("button", { name: "Add a device" }).click();
  const link = (await viaProgram.locator(".add-device-link").textContent())!;
  assert.equal(new URL(link).origin, `https://127.0.0.1:${port}`);
  assert.equal(new URLSearchParams(new URL(link).hash.slice(1)).get("certificate"), (await supervisor.state()).frontDoor.certificate);
  const inBrowser = await (await browser.newContext({ ignoreHTTPSErrors: true })).newPage();
  await inBrowser.goto(link);
  await inBrowser.locator(".intro[data-paired]").waitFor();
  await inBrowser.evaluate(() => { (localStorage.setItem("yourcanvas-tour", "seen"), localStorage.setItem("yourcanvas-widget-menu-told", "seen")); location.hash = "#/"; });
  await viaProgram.getByText(/^“This browser” is paired and now in the list above\.$/).waitFor({ timeout: 10_000 });
  await inBrowser.evaluate(() => void (location.hash = "#/settings/home"));
  await inBrowser.locator(".home-part").getByText("This browser", { exact: true }).waitFor();
  await homeRuns(inBrowser);
  await inBrowser.getByText("version 0.1.0").waitFor();
  await inBrowser.goto(`https://127.0.0.1:${port}/#/sources`);
  await inBrowser.getByText("anna@webmail.test").first().waitFor();
  const drifts = readdirSync(dir).filter((f) => f.endsWith(".drift"));
  assert.deepEqual(drifts.map((f) => readFileSync(path.join(dir, f), "utf8")), []);
});
