import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

export function testDir(t: TestContext): string {
  const dir = mkdtempSync(path.join(tmpdir(), "yct-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export async function until(check: () => boolean | Promise<boolean>, ms = 5_000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error("waited too long");
    await sleep(20);
  }
}

export function memoryKeys() {
  let kept: { key: import("../../src/lib/device-key.ts").DeviceKey; device: import("../../src/lib/device-key.ts").PairedDevice } | undefined;
  const keys: import("../../src/lib/device-key.ts").DeviceKeys = {
    load: async () => kept,
    async create() {
      const pair = (await crypto.subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"])) as CryptoKeyPair;
      const { base64url } = await import("@yourcanvas/protocol/signing");
      return {
        publicKey: async () => base64url(await crypto.subtle.exportKey("raw", pair.publicKey)),
        sign: async (bytes: Uint8Array) => base64url(await crypto.subtle.sign("Ed25519", pair.privateKey, bytes as BufferSource)),
      };
    },
    keep: async (key, device) => void (kept = { key, device }),
    forget: async () => void (kept = undefined),
  };
  return keys;
}
