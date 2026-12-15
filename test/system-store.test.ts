import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { FrontDoorError } from "../src/lib/errors.ts";
import { fileKeys, keepKeysFor, KeyShut } from "../src/program/file-keys.ts";
import { homePaths } from "../src/program/home.ts";
import type { Paired } from "../src/program/paired.ts";
import { rememberedSecret, standInStore, type SystemStore } from "../src/program/remembered.ts";
import { testDir } from "./support/dir.ts";

const refused = (): SystemStore => {
  const no = async (): Promise<never> => {
    throw new Error("The user name or passphrase you entered is not correct.");
  };
  return { kind: "keychain", seal: no, open: no };
};

function standInDoor() {
  const seen: { path: string; body?: string }[] = [];
  const door = {
    sender: {
      async send(_method: string, target: string, body?: string) {
        seen.push({ path: target, body });
        return new Response(JSON.stringify(target === "/supervisor/unlock" ? { lock: "unlocked" } : { secret: "secret-new" }), { status: 200 });
      },
    },
  } as unknown as Paired;
  return { door, seen };
}

async function keptHome(t: TestContext, store: SystemStore) {
  t.after(() => keepKeysFor(undefined));
  const home = path.join(testDir(t), "home");
  keepKeysFor({ store });
  const keys = fileKeys(home, "darwin");
  const key = await keys.create();
  await keys.keep(key, { id: "d1", name: "Anna's Mac", fingerprint: "f" });
  writeFileSync(homePaths(home).frontDoor, `${JSON.stringify({ address: "https://192.168.1.20:7443", certificate: "f" })}\n`, { mode: 0o600 });
  writeFileSync(homePaths(home).remembered, `${(await store.seal("secret-kept")).toString("base64")}\n`, { mode: 0o600 });
  const files = [homePaths(home).device, homePaths(home).frontDoor, homePaths(home).remembered];
  const before = files.map((f) => readFileSync(f, "utf8"));
  return { home, keys, key, unchanged: () => assert.deepEqual(files.map((f) => readFileSync(f, "utf8")), before) };
}

test("a Keychain that refuses access opens nothing and removes nothing: the device key, the front door and the remembered password stay, and open once access is allowed", async (t) => {
  const store = standInStore("keychain");
  const { home, keys, key, unchanged } = await keptHome(t, store);

  keepKeysFor({ store: refused() });
  await assert.rejects(keys.load(), KeyShut);
  unchanged();
  const { door, seen } = standInDoor();
  const shut = await rememberedSecret(home, refused()).unlock(door).then(() => undefined, (error: unknown) => error);
  assert.ok(shut instanceof FrontDoorError && shut.status === 503, String(shut));
  assert.match(shut.message, /password is kept/);
  assert.deepEqual(seen, [], "nothing is sent while the store refuses");
  await assert.rejects(rememberedSecret(home, refused()).remember(door, "correct horse"), (error: unknown) => error instanceof FrontDoorError && error.status === 503);
  unchanged();

  keepKeysFor({ store });
  const loaded = await keys.load();
  assert.equal(await loaded?.key.publicKey(), await key.publicKey());
  assert.equal(loaded?.device.id, "d1");
  seen.length = 0;
  assert.deepEqual(await rememberedSecret(home, store).unlock(door), { lock: "unlocked" });
  assert.deepEqual(seen, [{ path: "/supervisor/unlock", body: JSON.stringify({ secret: "secret-kept" }) }]);
  unchanged();
});

test("a Keychain that refuses once and then allows opens the remembered password on the second try", async (t) => {
  const store = standInStore("keychain");
  const { home, unchanged } = await keptHome(t, store);
  let refusals = 1;
  const once: SystemStore = { ...store, open: (sealed) => (refusals-- > 0 ? Promise.reject(new Error("refused")) : store.open(sealed)) };
  const { door, seen } = standInDoor();
  assert.deepEqual(await rememberedSecret(home, once).unlock(door), { lock: "unlocked" });
  assert.equal(seen[0]?.body, JSON.stringify({ secret: "secret-kept" }));
  unchanged();
});

test("a working store that refuses only previously sealed files cannot erase them", async (t) => {
  const store = standInStore("keychain");
  const { home, keys, unchanged } = await keptHome(t, store);
  const other: SystemStore = { kind: "keychain", seal: async (text) => Buffer.from(`other:${text}`), open: async (sealed) => {
    if (!sealed.toString().startsWith("other:")) throw new Error("not sealed by this store");
    return sealed.toString().slice(6);
  } };
  const { door, seen } = standInDoor();
  await assert.rejects(rememberedSecret(home, other).unlock(door), (error: unknown) => error instanceof FrontDoorError && error.status === 503);
  assert.deepEqual(seen, []);
  keepKeysFor({ store: other });
  await assert.rejects(keys.load(), KeyShut);
  unchanged();
  keepKeysFor({ store });
  assert.equal((await keys.load())?.device.id, "d1");
  assert.deepEqual(await rememberedSecret(home, store).unlock(door), { lock: "unlocked" });
  unchanged();
});
