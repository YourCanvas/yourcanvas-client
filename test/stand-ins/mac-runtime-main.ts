import { appendFileSync, copyFileSync, cpSync, existsSync, linkSync, mkdirSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

const runtime = process.env.YCT_RUNTIME!;
const [command, ...rest] = process.argv.slice(2);
const { values } = parseArgs({ args: rest, options: { home: { type: "string" }, from: { type: "string" }, port: { type: "string" }, "engine-port": { type: "string" }, "fetch-only": { type: "boolean" }, version: { type: "string" } } });
appendFileSync(path.join(runtime, "..", "..", "commands.log"), `${[command, ...rest].join(" ")}\n`);
appendFileSync(path.join(runtime, "..", "..", "env.log"), `${command} ${process.env.XDG_RUNTIME_DIR ?? "-"} ${process.env.PATH} ${process.env.DBUS_SESSION_BUS_ADDRESS ?? "-"}\n`);
const home = values.home!;

function unpack(): void {
  for (const file of values.from ? readdirSync(values.from) : []) {
    const to = file.startsWith("engine-root") ? path.join(runtime, "machine", "engine-root.img") : path.join(runtime, "agentvm", "agent-root.img");
    mkdirSync(path.dirname(to), { recursive: true });
    if (!existsSync(to)) copyFileSync(path.join(values.from!, file), to);
  }
  const place = path.dirname(runtime);
  for (const image of [path.join("machine", "engine-root.img"), path.join("agentvm", "agent-root.img")]) {
    const to = path.join(runtime, image);
    const held = readdirSync(place).find((other) => other !== path.basename(runtime) && existsSync(path.join(place, other, image)));
    if (!existsSync(to) && held) (mkdirSync(path.dirname(to), { recursive: true }), linkSync(path.join(place, held, image), to));
  }
}

if (command === "prepare") {
  unpack();
  console.log("Everything is ready.");
} else if (command === "switch") {
  unpack();
  if (existsSync(path.join(runtime, "..", "switch-fails"))) {
    console.error("Release did not start: back to the old one.");
    process.exit(1);
  }
  const place = path.dirname(runtime);
  rmSync(path.join(place, ".current.new"), { force: true });
  symlinkSync(path.basename(runtime), path.join(place, ".current.new"));
  renameSync(path.join(place, ".current.new"), path.join(place, "current"));
  for (const other of readdirSync(place)) if (other !== path.basename(runtime) && other !== "current") rmSync(path.join(place, other), { recursive: true, force: true });
  console.log("Release runs.");
} else if (command === "update" && values["fetch-only"]) {
  const place = path.dirname(runtime);
  const from = path.join(place, "..", "available", values.version!);
  if (!existsSync(from)) {
    console.error(`The newest release is another, not ${values.version}: look again.`);
    process.exit(1);
  }
  cpSync(from, path.join(place, values.version!), { recursive: true });
  console.log(`Release ${values.version} is ready to take over.`);
} else if (command === "install") {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const file = path.join(home, "supervisor.json");
  if (!existsSync(file)) {
    writeFileSync(file, JSON.stringify({ frontDoor: { port: Number(values.port ?? 7443) }, engineMachine: { port: Number(values["engine-port"] ?? 7110) } }));
  }
  writeFileSync(path.join(home, "installed"), "");
  console.log("Installed the launchd user agent.");
} else if (command === "stop" || command === "start") {
  if (command === "stop" && existsSync(path.join(runtime, "..", "stop-fails"))) {
    console.error("The supervisor still answers. See: logs");
    process.exit(1);
  }
  console.log(command === "stop" ? "Stopped." : "Started.");
} else if (command === "uninstall") {
  rmSync(path.join(home, "installed"), { force: true });
  console.log("Removed the launchd user agent.");
} else {
  console.error(`No command ${command}.`);
  process.exit(2);
}
