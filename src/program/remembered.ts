import { chmodSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { answer, FrontDoorError } from "../lib/errors.ts";
import type { Lock } from "../lib/types.ts";
import { homePaths, prepareHome } from "./home.ts";
import type { Paired } from "./paired.ts";

export interface SystemStore {
  kind: "keychain" | "windows" | "keyring";
  seal(text: string): Promise<Buffer>;
  open(sealed: Buffer): Promise<string>;
}

export const storeOpens = (store: SystemStore): Promise<boolean> => store.seal("yourcanvas").then((sealed) => store.open(sealed)).then((text) => text === "yourcanvas", () => false);

const shut = () => new FrontDoorError("The system's protected store does not open now. Your remembered password is kept. Allow access, then try again.", 503);

export function rememberedSecret(home: string, store: SystemStore) {
  const file = homePaths(home).remembered;
  const read = async (): Promise<string | undefined> => {
    if (!existsSync(file)) return undefined;
    const sealed = Buffer.from(readFileSync(file, "utf8").trim(), "base64");
    const open = () => store.open(sealed).catch(() => undefined);
    const secret = await open();
    if (secret !== undefined) return secret;
    if (!(await storeOpens(store))) throw shut();
    const retry = await open();
    if (retry === undefined) throw shut();
    return retry;
  };
  const forget = () => rmSync(file, { force: true });

  return {
    kind: store.kind,
    kept: () => existsSync(file),
    async remember(door: Paired, password: unknown): Promise<void> {
      const { secret } = await answer<{ secret: string }>(await door.sender.send("POST", "/supervisor/encryption/remember", JSON.stringify({ password })));
      const sealed = await store.seal(secret).catch(() => Promise.reject(shut()));
      prepareHome(home);
      writeFileSync(file, `${sealed.toString("base64")}\n`, { mode: 0o600 });
      chmodSync(file, 0o600);
    },
    async unlock(door: Paired): Promise<{ lock: Lock }> {
      const secret = await read();
      if (secret === undefined) {
        forget();
        throw new FrontDoorError("This device remembers no password for your home.", 404);
      }
      try {
        return await answer<{ lock: Lock }>(await door.sender.send("POST", "/supervisor/unlock", JSON.stringify({ secret })));
      } catch (error) {
        if (error instanceof FrontDoorError && error.status === 403) {
          forget();
          throw new FrontDoorError("not remembered", 403, undefined, { code: "not remembered" });
        }
        throw error;
      }
    },
    async forget(door: Paired): Promise<void> {
      try {
        await answer(await door.sender.send("POST", "/supervisor/encryption/forget", "{}"));
      } catch (error) {
        if (!(error instanceof FrontDoorError && error.status === 404)) throw error;
      }
      forget();
    },
  };
}

export function standInStore(kind: SystemStore["kind"] = "keychain"): SystemStore {
  const scramble = (b: Buffer) => Buffer.from(b.map((x) => x ^ 0x5a));
  return {
    kind,
    seal: async (text) => Buffer.concat([Buffer.from("stand-in:"), scramble(Buffer.from(text, "utf8"))]),
    async open(sealed) {
      if (!sealed.subarray(0, 9).equals(Buffer.from("stand-in:"))) throw new Error("The stand-in store did not seal this.");
      return scramble(sealed.subarray(9)).toString("utf8");
    },
  };
}
