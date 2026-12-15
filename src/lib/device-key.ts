import { base64url, cryptoKeySigner } from "@yourcanvas/protocol/signing";

export interface DeviceKey {
  publicKey(): Promise<string>;
  sign(bytes: Uint8Array): Promise<string>;
}

export interface PairedDevice {
  id: string;
  name: string;
  fingerprint: string;
}

export interface DeviceKeys {
  load(): Promise<{ key: DeviceKey; device: PairedDevice } | undefined>;
  create(): Promise<DeviceKey>;
  keep(key: DeviceKey, device: PairedDevice): Promise<void>;
  forget(): Promise<void>;
}

class WebCryptoKey implements DeviceKey {
  readonly pair: CryptoKeyPair;
  constructor(pair: CryptoKeyPair) {
    this.pair = pair;
  }
  async publicKey() {
    return base64url(await crypto.subtle.exportKey("raw", this.pair.publicKey));
  }
  async sign(bytes: Uint8Array) {
    return cryptoKeySigner(this.pair.privateKey).sign(bytes);
  }
}

const DB = "yourcanvas-client";
const STORE = "device";

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = work(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

export const browserKeys = (): DeviceKeys => ({
  async load() {
    const saved = await withStore("readonly", (s) => s.get("this") as IDBRequest<{ pair: CryptoKeyPair; device: PairedDevice } | undefined>);
    return saved ? { key: new WebCryptoKey(saved.pair), device: saved.device } : undefined;
  },
  async create() {
    return new WebCryptoKey((await crypto.subtle.generateKey({ name: "Ed25519" }, false, ["sign", "verify"])) as CryptoKeyPair);
  },
  async keep(key, device) {
    if (!(key instanceof WebCryptoKey)) throw new TypeError("The browser keeps only a key it made itself.");
    await withStore("readwrite", (s) => s.put({ pair: key.pair, device }, "this"));
  },
  async forget() {
    await withStore("readwrite", (s) => s.delete("this"));
  },
});
