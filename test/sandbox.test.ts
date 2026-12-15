import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import net, { type AddressInfo } from "node:net";
import { homedir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const root = process.env.YC_TEST_SANDBOX;

test("the home and the app data folders are the run's own", () => {
  assert.ok(root, "pnpm test loads test/support/sandbox.ts with --import");
  for (const folder of [homedir(), process.env.XDG_DATA_HOME, process.env.APPDATA, process.env.LOCALAPPDATA]) {
    assert.ok(folder?.startsWith(root + path.sep), `${folder} is inside ${root}`);
  }
});

test("security, docker, launchctl and systemctl refuse", { skip: process.platform === "win32" && "the stand-ins are shell scripts" }, () => {
  for (const tool of ["security", "docker", "launchctl", "systemctl"]) {
    assert.throws(() => execFileSync(tool, ["list-keychains"], { stdio: "pipe" }), (e: { stderr?: Buffer }) => /is not for tests/.test(String(e.stderr)), tool);
  }
});

test("a socket reaches only this computer", async () => {
  await assert.rejects(fetch("https://example.com/"), (e: Error) => /example\.com .*is another one\. Use a stand-in\./.test(String((e.cause as Error)?.message ?? e.message)));
  assert.throws(() => net.connect(443, "93.184.215.14"), /93\.184\.215\.14 is another one/);
  const server = createServer((_req, res) => res.end("here")).listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  try {
    for (const host of ["127.0.0.1", "localhost"]) assert.equal(await (await fetch(`http://${host}:${port}/`)).text(), "here");
  } finally {
    server.close();
  }
});
