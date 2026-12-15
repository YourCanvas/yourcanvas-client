import { hostname } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { FrontDoorError } from "../lib/errors.ts";
import type { EngineState } from "../lib/types.ts";
import { defaultHome } from "./home.ts";
import { HELPER_APP, systemNotices } from "./notices.ts";
import { pairProgram, paired } from "./paired.ts";
import { DEFAULT_PORT, serveClient } from "./serve.ts";

const USAGE = "Commands: pair <link>, start, status; each takes --home <folder>. See the top of src/program/main.ts.";
const FILES = fileURLToPath(new URL("../../dist", import.meta.url));

function fail(message: string, code = 2): never {
  process.stderr.write(`${message}\n`);
  process.exit(code);
}

const [command, ...rest] = process.argv.slice(2);
let values: { home?: string; name?: string; port?: string; files?: string };
let positionals: string[];
try {
  ({ values, positionals } = parseArgs({
    args: rest, allowPositionals: true,
    options: { home: { type: "string" }, name: { type: "string" }, port: { type: "string" }, files: { type: "string" } },
  }));
} catch (error) {
  fail(`${(error as Error).message}\n${USAGE}`);
}
const home = path.resolve(values.home ?? defaultHome());

const describe = (name: string, e: EngineState) =>
  `${name}: ${e.state} since ${e.since}, ${e.restarts} restart${e.restarts === 1 ? "" : "s"}${e.health?.version ? `, version ${e.health.version}` : ""}${e.lastExit ? `, last stop: ${e.lastExit}` : ""}`;

try {
  if (command === "pair") {
    if (positionals.length !== 1) fail("Give the pairing link: pair <link>. The supervisor's pairing-link command prints one.");
    const { device, frontDoor } = await pairProgram(home, positionals[0]!, values.name ?? `client program on ${hostname()}`);
    console.log(`Paired as “${device.name}” with the front door at ${frontDoor}.`);
  } else if (command === "start") {
    const port = values.port === undefined ? DEFAULT_PORT : Number(values.port);
    if (!Number.isInteger(port) || port < 0 || port > 65535) fail("The port is a whole number up to 65535.");
    const notices = systemNotices();
    const served = await serveClient({ home, port, files: values.files ? path.resolve(values.files) : FILES, notices });
    console.log(`The client is ready. Open it at: ${served.opening}`);
    if (process.platform === "darwin" && !notices) console.log(`No system notices: the helper is not built (${path.relative(process.cwd(), HELPER_APP)}). Build it with: bash tools/build-notices.sh`);
    const stop = () => void served.close().then(() => process.exit(0));
    process.once("SIGTERM", stop);
    process.once("SIGINT", stop);
  } else if (command === "status") {
    const door = await paired(home);
    if (!door) fail("This client program is not paired yet. Pair it: pair <link>", 3);
    console.log(`Paired as “${door.device.name}” with the front door at ${door.address}.`);
    const state = await door.client.state();
    console.log(`The supervisor ${state.supervisor.version} runs, since ${state.supervisor.startedAt}.`);
    console.log(describe("Connection engine", state.connectionEngine));
    console.log(describe("Assistant engine", state.assistantEngine));
  } else {
    fail(USAGE);
  }
} catch (error) {
  if (error instanceof FrontDoorError) fail(error.message, 1);
  fail(error instanceof Error ? error.message : String(error), 1);
}
