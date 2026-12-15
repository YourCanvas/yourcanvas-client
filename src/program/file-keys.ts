import { createPrivateKey, createPublicKey, generateKeyPairSync, type KeyObject } from "node:crypto";
import { chmodSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { cryptoKeySigner } from "@yourcanvas/protocol/signing";
import type { DeviceKey, DeviceKeys, PairedDevice } from "../lib/device-key.ts";
import { homePaths, prepareHome } from "./home.ts";
import { storeOpens, type SystemStore } from "./remembered.ts";

class FileKey implements DeviceKey {
  readonly privateKey: KeyObject;
  constructor(privateKey: KeyObject) {
    this.privateKey = privateKey;
  }
  async publicKey() {
    return createPublicKey(this.privateKey).export({ format: "jwk" }).x!;
  }
  async sign(bytes: Uint8Array) {
    return cryptoKeySigner(this.privateKey.toCryptoKey("Ed25519", false, ["sign"])).sign(bytes);
  }
}

interface KeyKeeper {
  store?: SystemStore;
}

export class KeyShut extends Error {
  constructor() {
    super("The system's protected store that keeps this device's key does not open now. The key is kept: unlock it, then start the app again.");
    this.name = "KeyShut";
  }
}

export const unlessShut = (error: unknown): undefined => {
  if (error instanceof KeyShut) return undefined;
  throw error;
};

let keeper: KeyKeeper | undefined;
const lost = new Set<string>();

export function keepKeysFor(app: KeyKeeper | undefined): void {
  keeper = app;
}

export const keyKeptBy = (): SystemStore["kind"] | "file" => keeper?.store?.kind ?? "file";

export const keyLost = (home: string): boolean => lost.has(home);

export function fileKeys(home: string, platform: NodeJS.Platform = process.platform): DeviceKeys {
  const paths = homePaths(home);
  const file = paths.device;
  const lose = (read: string) => {
    if (!existsSync(file) || readFileSync(file, "utf8") !== read) return false;
    for (const f of [paths.device, paths.frontDoor, paths.remembered]) rmSync(f, { force: true });
    lost.add(home);
    return true;
  };
  return {
    async load() {
      if (!existsSync(file)) return undefined;
      // On Windows a file's mode says nothing of who reads it: the home is closed by where it is (`defaultHome`).
      if (platform !== "win32" && (statSync(file).mode & 0o077) !== 0) throw new Error(`${file} can be read by others than you. Run: chmod 600 "${file}"`);
      const read = readFileSync(file, "utf8");
      const data = JSON.parse(read);
      let jwk: JsonWebKey | undefined;
      if (typeof data.sealed === "string") {
        if (!keeper) throw new Error(`This device's key is kept by the system for the desktop app, which the command line cannot open. Use the desktop app, or give the command line a home of its own (--home).`);
        if (!keeper.store) throw new KeyShut();
        const store = keeper.store;
        const open = () => store.open(Buffer.from(data.sealed, "base64")).then((text) => JSON.parse(text), () => undefined);
        jwk = await open();
        if (!jwk && !(await storeOpens(store))) throw new KeyShut();
        jwk ??= await open();
        if (!jwk) {
          if (!existsSync(file) || readFileSync(file, "utf8") !== read) return this.load();
          throw new KeyShut();
        }
      } else if (!keeper?.store) jwk = data.privateKey;
      if (!jwk) return lose(read) ? undefined : this.load();
      return { key: new FileKey(createPrivateKey({ key: jwk, format: "jwk" })), device: data.device as PairedDevice };
    },
    async create() {
      return new FileKey(generateKeyPairSync("ed25519").privateKey);
    },
    async keep(key, device) {
      if (!(key instanceof FileKey)) throw new TypeError("The client program keeps only a key it made itself.");
      const jwk = key.privateKey.export({ format: "jwk" });
      const kept = keeper?.store ? { device, sealed: (await keeper.store.seal(JSON.stringify(jwk))).toString("base64") } : { device, privateKey: jwk };
      prepareHome(home);
      writeFileSync(file, `${JSON.stringify(kept, null, 2)}\n`, { mode: 0o600 });
      chmodSync(file, 0o600);
      lost.delete(home);
    },
    async forget() {
      rmSync(file, { force: true });
    },
  };
}
