import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { parsePairingLink } from "../src/lib/pairing.ts";
import { homePaths } from "../src/program/home.ts";
import { testDir } from "./support/dir.ts";
import { testAuthority } from "./support/test-authority.ts";
import { standInFrontDoor } from "./stand-ins/front-door.ts";

const MAIN = fileURLToPath(new URL("../src/program/main.ts", import.meta.url));

async function cli(env: NodeJS.ProcessEnv, ...args: string[]) {
  try {
    const { stdout, stderr } = await promisify(execFile)(process.execPath, [MAIN, ...args], { env: { ...process.env, ...env } });
    return { stdout, stderr, code: 0 };
  } catch (error) {
    const e = error as { stdout: string; stderr: string; code: number };
    return { stdout: e.stdout, stderr: e.stderr, code: e.code };
  }
}

async function ownDoor(t: TestContext, name = "localhost") {
  const dir = testDir(t);
  const authority = testAuthority(dir);
  const door = await standInFrontDoor(dir, { own: authority.issue(name) });
  t.after(() => door.close());
  return { dir, authority, door, home: path.join(dir, "home"), trusted: { NODE_EXTRA_CA_CERTS: authority.file } };
}

test("a pairing link says how to trust the home: a fingerprint, or trust=ca with a host name", () => {
  assert.deepEqual(parsePairingLink("https://home.example.com:7443/#code=ABCDE&trust=ca"), {
    address: "https://home.example.com:7443", host: "home.example.com:7443", code: "ABCDE", certificate: null,
    home: { address: "https://home.example.com:7443", certificate: null }, connect: null,
  });
  assert.equal(parsePairingLink(`https://127.0.0.1:7443/#code=ABCDE&certificate=${"A".repeat(64)}`).certificate, "a".repeat(64));
  assert.throws(() => parsePairingLink("https://192.168.1.20:7443/#code=ABCDE&trust=ca"), /trusted by its name, and this link names an address/);
  assert.throws(() => parsePairingLink("https://home.example.com:7443/#code=ABCDE&trust=other"), /That is not a pairing link/);
  assert.throws(() => parsePairingLink("https://home.example.com:7443/#code=ABCDE"), /That is not a pairing link/);
});

test("with trust=ca the program checks the chain and the name, keeps no fingerprint, and a renewed certificate needs no new pairing", async (t) => {
  const { authority, door, home, trusted } = await ownDoor(t);
  const paired = await cli(trusted, "pair", door.pairingLink(), "--home", home, "--name", "Anna's Mac");
  assert.equal(paired.code, 0, paired.stderr);
  assert.equal(paired.stdout, `Paired as “Anna's Mac” with the front door at ${door.address}.\n`);
  assert.deepEqual(JSON.parse(readFileSync(homePaths(home).frontDoor, "utf8")), { address: door.address, certificate: null });

  door.renew(authority.issue("localhost"));
  const status = await cli(trusted, "status", "--home", home);
  assert.equal(status.code, 0, status.stderr);
  assert.match(status.stdout, /^Paired as “Anna's Mac” with the front door at https:\/\/localhost:\d+\./);
});

test("with trust=ca a certificate of an authority this computer does not know gets nothing, not even the pairing request", async (t) => {
  const { door, home } = await ownDoor(t);
  const paired = await cli({}, "pair", door.pairingLink(), "--home", home);
  assert.equal(paired.code, 1);
  assert.match(paired.stderr, /shows a certificate this computer does not trust for localhost, so nothing was sent/);
  assert.equal(door.devices.length, 0);
});

test("with trust=ca a certificate for another name gets nothing, also once paired", async (t) => {
  const { authority, door, home, trusted } = await ownDoor(t);
  assert.equal((await cli(trusted, "pair", door.pairingLink(), "--home", home)).code, 0);
  door.renew(authority.issue("elsewhere.test"));
  const status = await cli(trusted, "status", "--home", home);
  assert.notEqual(status.code, 0);
  assert.match(status.stderr, /shows a certificate this computer does not trust for localhost, so nothing was sent/);
});
