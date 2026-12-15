import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { FrontDoorError } from "../src/lib/errors.ts";
import { homePaths } from "../src/program/home.ts";
import { lookHere, pairProgram, paired } from "../src/program/paired.ts";
import { pinnedSocket } from "../src/program/pinned.ts";
import { serveClient } from "../src/program/serve.ts";
import type { ThisComputer } from "../src/program/this-computer.ts";
import { testDir } from "./support/dir.ts";
import { standInFrontDoor } from "./stand-ins/front-door.ts";
import { standInSupervisorSocket } from "./stand-ins/supervisor-socket.ts";

async function silent(t: TestContext): Promise<number> {
  const open = new Set<net.Socket>();
  const server = net.createServer((c) => void (open.add(c), c.on("error", () => {})));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => (open.forEach((c) => c.destroy()), server.close(() => resolve()))));
  return (server.address() as net.AddressInfo).port;
}

async function closedPort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as net.AddressInfo;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

async function moved(t: TestContext, kept: (door: { port: number }) => Promise<string>, thisMac?: ThisComputer) {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir);
  t.after(() => door.close());
  const home = path.join(dir, "home");
  const supervisor = path.join(dir, "supervisor");
  await pairProgram(home, door.pairingLink(), "Anna's Mac");
  const file = homePaths(home).frontDoor;
  const saved = JSON.parse(readFileSync(file, "utf8")) as { address: string; certificate: string };
  const port = Number(new URL(saved.address).port);
  const address = await kept({ port });
  writeFileSync(file, `${JSON.stringify({ ...saved, address }, null, 2)}\n`);
  const files = path.join(dir, "dist");
  mkdirSync(files, { recursive: true });
  writeFileSync(path.join(files, "index.html"), '<!doctype html><meta name="yourcanvas-client" content="browser"><title>yourcanvas</title>');
  const lines: string[] = [];
  const served = await serveClient({ home, port: 0, files, supervisorHome: supervisor, log: (l) => void lines.push(l), thisMac });
  t.after(() => served.close());
  const session = new URL(served.opening).hash.slice("#session=".length);
  const page = (target: string) => fetch(`http://127.0.0.1:${served.port}${target.replace(/#post$/, "")}`, {
    method: target.endsWith("#post") ? "POST" : "GET", headers: { "yc-session": session, ...(target.endsWith("#post") ? { "content-type": "application/json" } : {}) }, body: target.endsWith("#post") ? "{}" : undefined,
  });
  return { dir, door, home, supervisor, port, saved, file, address, page, lines };
}

test("a pairing kept at an office's address, which is silent at home; the supervisor here names the pinned certificate, so the home is reached by loopback at once, and the file stays as it was", async (t) => {
  const office = await silent(t);
  const { supervisor, port, saved, file, address, page, door } = await moved(t, async () => `https://127.0.0.1:${office}`);
  const socket = await standInSupervisorSocket(supervisor, () => "silent", undefined, () => ({ ok: true, answer: { frontDoor: { address: `https://192.168.178.202:${port}`, certificate: saved.certificate, connect: null } } }));
  t.after(() => socket.close());
  const began = Date.now();
  const answer = await page("/accounts");
  assert.equal(answer.status, 200);
  assert.ok(Date.now() - began < 5_000, `took ${Date.now() - began} ms`);
  assert.equal(door.engine.seen.at(-1)?.headers.host, `127.0.0.1:${port}`, "with the loopback Host, which the front door always answers to");
  assert.equal(JSON.parse(readFileSync(file, "utf8")).address, address, "the kept address stays, for elsewhere");
  const status = await (await page("/program/status")).json();
  assert.equal(status.here, true);
  assert.equal(status.restart, false, "no restart from a program that did not set the home up");
  assert.equal(status.logs, false);
});

test("with the supervisor here silent (it hangs, or it stopped), its home folder holding the pinned certificate says the home is here, at the port of its configuration", async (t) => {
  const office = await silent(t);
  const { dir, supervisor, port, page } = await moved(t, async () => `https://127.0.0.1:${office}`);
  mkdirSync(supervisor, { recursive: true });
  writeFileSync(path.join(supervisor, "certificate.pem"), readFileSync(path.join(dir, "door-cert.pem")));
  writeFileSync(path.join(supervisor, "supervisor.json"), JSON.stringify({ frontDoor: { port } }));
  const socket = await standInSupervisorSocket(supervisor, () => "silent", undefined, () => "silent" as never);
  t.after(() => socket.close());
  assert.equal((await page("/accounts")).status, 200);
  assert.equal((await (await page("/program/status")).json()).here, true);
});

test("a home here that shows another certificate than the pinned one at its loopback address gets nothing, and is only out of reach: what the device kept is not forgotten", async (t) => {
  const { supervisor, saved, file, page } = await moved(t, async () => `https://127.0.0.1:${await closedPort()}`);
  const other = await standInFrontDoor(testDir(t));
  t.after(() => other.close());
  const otherPort = Number(new URL(other.pairingLink()).port);
  const socket = await standInSupervisorSocket(supervisor, () => "silent", undefined, () => ({ ok: true, answer: { frontDoor: { address: `https://127.0.0.1:${otherPort}`, certificate: saved.certificate, connect: null } } }));
  t.after(() => socket.close());
  const answer = await page("/accounts");
  assert.equal(answer.status, 502);
  assert.equal(answer.headers.get("yc-unreachable"), "1");
  assert.equal(other.engine.seen.length, 0, "nothing was sent to it");
  assert.ok(JSON.parse(readFileSync(file, "utf8")).certificate, "the pairing is kept");
});

test("a home here that is another one (another certificate) is not this device's: requests go to the kept address, and the status says it is elsewhere", async (t) => {
  const { supervisor, page, lines } = await moved(t, async () => `https://127.0.0.1:${await closedPort()}`);
  const socket = await standInSupervisorSocket(supervisor, () => "silent", undefined, () => ({ ok: true, answer: { frontDoor: { address: "https://127.0.0.1:7443", certificate: "0".repeat(64), connect: null } } }));
  t.after(() => socket.close());
  const answer = await page("/accounts");
  assert.equal(answer.headers.get("yc-unreachable"), "1");
  assert.equal((await (await page("/program/status")).json()).here, false);
  assert.equal(lines.filter((l) => l.startsWith("The home cannot be reached")).length, 1);
  await page("/accounts");
  assert.equal(lines.filter((l) => l.startsWith("The home cannot be reached")).length, 1, "said once, not at each request");
});

test("an address that takes the connection and never answers gives way after its time, as out of reach, not a wait for ever", async (t) => {
  const port = await silent(t);
  const began = Date.now();
  await assert.rejects(pinnedSocket({ address: `https://127.0.0.1:${port}`, certificate: "0".repeat(64) }, undefined, { withinMs: 300 }),
    (e: unknown) => e instanceof FrontDoorError && e.status === 0);
  assert.ok(Date.now() - began < 2_000);
});

test("without a look for the home here (no supervisor home given), the program goes to the kept address only, as before", async (t) => {
  const dir = testDir(t);
  const door = await standInFrontDoor(dir);
  t.after(() => door.close());
  const home = path.join(dir, "home");
  await pairProgram(home, door.pairingLink(), "Anna's Mac");
  const p = await paired(home);
  assert.equal(await p!.here(), false);
  lookHere(home, path.join(dir, "no-supervisor"));
  assert.equal(await (await paired(home))!.here(), false, "no supervisor home there: not here");
});

test("a home erased here: another home answers here, the paired one nowhere; the status says so, nothing is forgotten until the person asks, then it pairs with this computer's home at its loopback address", async (t) => {
  const { supervisor, file, page, address } = await moved(t, async () => `https://127.0.0.1:${await closedPort()}`);
  const fresh = await standInFrontDoor(testDir(t));
  t.after(() => fresh.close());
  const link = fresh.pairingLink();
  const freshPort = Number(new URL(link).port);
  const freshPin = new URL(link.replace("/#", "/?")).searchParams.get("certificate");
  const socket = await standInSupervisorSocket(supervisor, () => ({ ok: true, answer: link.replace("127.0.0.1", "192.168.178.202") }), () => ({ ok: true }),
    () => ({ ok: true, answer: { frontDoor: { address: `https://192.168.178.202:${freshPort}`, certificate: freshPin, connect: null } } }));
  t.after(() => socket.close());
  assert.equal((await page("/accounts")).headers.get("yc-unreachable"), "1", "the paired home does not answer");
  const status = await (await page("/program/status")).json();
  assert.equal(status.here, false);
  assert.equal(status.anew, true);
  assert.equal(JSON.parse(readFileSync(file, "utf8")).address, address, "nothing forgotten on its own");
  assert.deepEqual(socket.asked.filter((c) => c === "pairing-link"), [], "no link asked on its own");
  const paired = await fetchPage(page, "/program/home/pair-here");
  assert.equal(paired.status, 201);
  const now = JSON.parse(readFileSync(file, "utf8"));
  assert.deepEqual([now.address, now.certificate], [`https://127.0.0.1:${freshPort}`, freshPin], "paired at the loopback address, with the new pin");
  assert.equal(fresh.devices.length, 1);
  assert.equal((await page("/accounts")).status, 200);
  assert.equal((await (await page("/program/status")).json()).here, true);
});

test("a home here that already has a device gives no link: the program says so by its code, and keeps the pairing it had", async (t) => {
  const { supervisor, file, page, address } = await moved(t, async () => `https://127.0.0.1:${await closedPort()}`);
  const socket = await standInSupervisorSocket(supervisor, () => ({ ok: false, error: "A device is already paired with this host.", coded: { code: "first device only" } }), undefined,
    () => ({ ok: true, answer: { frontDoor: { address: "https://192.168.178.202:7443", certificate: "0".repeat(64), connect: null } } }));
  t.after(() => socket.close());
  const answer = await fetchPage(page, "/program/home/pair-here");
  assert.equal(answer.status, 409);
  assert.deepEqual(await answer.json(), { code: "first device only" });
  assert.equal(JSON.parse(readFileSync(file, "utf8")).address, address);
});

test("no other home here (none, or the paired one): pairing here is refused, and the status says nothing of one", async (t) => {
  const { page } = await moved(t, async () => `https://127.0.0.1:${await closedPort()}`);
  assert.equal((await (await page("/program/status")).json()).anew, false);
  assert.equal((await fetchPage(page, "/program/home/pair-here")).status, 409);
});

const fetchPage = (page: (target: string) => Promise<Response>, target: string) => page(`${target}#post`);

test("paired at this computer's loopback address and set up anew there once more: the other certificate is only out of reach, and the pairing stays until the person asks", async (t) => {
  const fresh = await standInFrontDoor(testDir(t));
  t.after(() => fresh.close());
  const link = fresh.pairingLink();
  const freshPin = new URL(link.replace("/#", "/?")).searchParams.get("certificate");
  const { supervisor, file, page, address } = await moved(t, async () => link.split("/#")[0]!);
  const socket = await standInSupervisorSocket(supervisor, () => "silent", undefined, () => ({ ok: true, answer: { frontDoor: { address: link.split("/#")[0], certificate: freshPin, connect: null } } }));
  t.after(() => socket.close());
  const answer = await page("/accounts");
  assert.equal(answer.headers.get("yc-unreachable"), "1", "no answer, not 'device not paired'");
  assert.equal(JSON.parse(readFileSync(file, "utf8")).address, address, "the pairing stays");
  assert.equal(fresh.engine.seen.length, 0, "nothing was sent to the other home");
});

test("the paired home answers again before the click: pairing here is refused and the pairing stays", async (t) => {
  const { supervisor, file, page, address } = await moved(t, async ({ port }) => `https://127.0.0.1:${port}`);
  const socket = await standInSupervisorSocket(supervisor, () => ({ ok: true, answer: "https://127.0.0.1:7443/#code=X&certificate=" + "1".repeat(64) }), undefined,
    () => ({ ok: true, answer: { frontDoor: { address: "https://192.168.178.202:7443", certificate: "0".repeat(64), connect: null } } }));
  t.after(() => socket.close());
  const answer = await fetchPage(page, "/program/home/pair-here");
  assert.equal(answer.status, 409);
  assert.deepEqual(await answer.json(), { code: "home answers" });
  assert.deepEqual(socket.asked.filter((c) => c === "pairing-link"), [], "no link asked");
  assert.equal(JSON.parse(readFileSync(file, "utf8")).address, address);
});

test("a supervisor home here with a configuration and no certificate yet (erased, not started) offers nothing", async (t) => {
  const { supervisor, page } = await moved(t, async () => `https://127.0.0.1:${await closedPort()}`);
  mkdirSync(supervisor, { recursive: true });
  writeFileSync(path.join(supervisor, "supervisor.json"), JSON.stringify({ frontDoor: { port: 7443 } }));
  assert.equal((await (await page("/program/status")).json()).anew, false);
});

test("a device paired with this computer's own home, which is gone with its data, forgets it and is set up again; a home that is only down, or one elsewhere, stays", async (t) => {
  let gone = false;
  let notSetUp = false;
  const thisMac = { homeGone: async () => gone, notSetUp: async () => notSetUp } as ThisComputer;
  const { home, file, saved, page, lines } = await moved(t, async () => `https://127.0.0.1:${await closedPort()}`, thisMac);
  const status = async () => (await page("/program/status")).json();
  gone = true;
  assert.equal((await status()).paired, true, "a pairing not made with this computer's home is never forgotten here");
  writeFileSync(file, `${JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), ownHome: true }, null, 2)}\n`);
  gone = false;
  assert.deepEqual([(await status()).paired, (await status()).here], [true, false], "down, not gone: the away screen");
  assert.equal(JSON.parse(readFileSync(file, "utf8")).certificate, saved.certificate);
  notSetUp = true;
  assert.deepEqual(await status(), { paired: false, remember: null }, "removed with its data kept: set up again");
  assert.ok(existsSync(file) && existsSync(homePaths(home).device), "its key stays, for the home that keeps it paired");
  notSetUp = false;
  gone = true;
  assert.deepEqual(await status(), { paired: false, remember: null });
  assert.equal(existsSync(file) || existsSync(homePaths(home).device), false);
  assert.match(lines.join("\n"), /forgot its home on this computer, which is gone/);
});
