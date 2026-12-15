import assert from "node:assert/strict";
import { test } from "node:test";
import type { Account, Operation } from "@yourcanvas/protocol/contracts/connection-engine";
import { candidatesFor, goneAccount, moved, readsOn } from "../src/page/canvas/reconnect.ts";
import type { Task } from "../src/lib/types.ts";

const account = (id: string, source: string, state?: string): Account =>
  ({ id, source, name: `${id}@test`, settings: {}, addedAt: "2026-12-07T10:00:00Z", ...(state ? { session: { state, since: "2026-12-07T10:00:00Z" } } : {}) }) as Account;
const op = (source: string, id: string): Pick<Operation, "source" | "id"> => ({ source, id });
const OPS = [op("gmail", "inbox.list"), op("gmail", "mail.open"), op("webmail", "inbox.list"), op("reddit", "search")];
const MAIL: Task = {
  name: "mail", kind: "fixed run", accounts: ["old", "red"], when: "by hand",
  what: { steps: [{ id: "inbox", account: "old", operation: "inbox.list" }, { id: "ask", account: "red", operation: "search" }, { id: "top", list: { from: ["inbox"] } }] },
  check: { read: { account: "old", operation: "mail.open" }, every: "new" },
};

test("the account that went is the first on the source line the connection engine no longer lists", () => {
  const tile = { source: [{ account: "red", source: "reddit", name: "u/a" }, { account: "old", source: null, name: null }] };
  assert.equal(goneAccount(tile, [{ id: "red" }]), "old");
  assert.equal(goneAccount(tile, [{ id: "red" }, { id: "old" }]), undefined);
});

test("offered: listed accounts that are signed in or need no sign-in, of a source with every read the task makes on the one that went", () => {
  assert.deepEqual(readsOn(MAIL, "old"), ["inbox.list", "mail.open"], "its steps and its check, each once");
  const accounts = [account("new", "gmail", "signed-in"), account("web", "webmail", "signed-in"), account("out", "gmail", "signed-out"),
    account("never", "gmail", "never-signed-in"), account("check", "gmail", "challenge"), account("red", "reddit")];
  assert.deepEqual(candidatesFor(MAIL, "old", accounts, OPS).map((a) => a.id), ["new", "check"], "webmail lacks mail.open; signed out and never signed in are not offered");
  assert.deepEqual(candidatesFor({ ...MAIL, check: undefined }, "old", accounts, OPS).map((a) => a.id), ["new", "web", "check"], "two sources share inbox.list: the engine tells");
  const agent: Task = { name: "agent", kind: "agent run", accounts: ["old"], when: "by hand", what: { prompt: "Sum up my mail." } };
  assert.deepEqual(candidatesFor(agent, "old", accounts, OPS), [], "a task that names no read there tells no source: nothing offered");
});

test("moved: the new account wherever the old one was read, once in its accounts; list steps and other accounts stay", () => {
  const after = moved(MAIL, "old", "new");
  assert.deepEqual(after.accounts, ["new", "red"]);
  assert.deepEqual((after.what.steps as unknown[]), [{ id: "inbox", account: "new", operation: "inbox.list" }, { id: "ask", account: "red", operation: "search" }, { id: "top", list: { from: ["inbox"] } }]);
  assert.deepEqual(after.check, { read: { account: "new", operation: "mail.open" }, every: "new" });
  assert.deepEqual(moved({ ...MAIL, accounts: ["old", "new"] }, "old", "new").accounts, ["new"], "read already: once");
  assert.deepEqual(MAIL.accounts, ["old", "red"], "the task given is left as it was");
});

test("moved and readsOn: a setting whose options are read on the old account reads them on the new one", () => {
  const from = { account: "old", operation: "folders.list", items: "items", value: "id", label: "name" };
  const task = { ...MAIL, settings: { folder: { kind: "choice", label: "Folder", from, value: "f1" }, n: { kind: "number", label: "N", value: 3 } } } as unknown as Task;
  assert.deepEqual(readsOn(task, "old"), ["inbox.list", "mail.open", "folders.list"]);
  const after = moved(task, "old", "new") as unknown as { settings: Record<string, { from?: { account: string } }> };
  assert.equal(after.settings.folder!.from!.account, "new");
  assert.deepEqual(after.settings.n, { kind: "number", label: "N", value: 3 });
});
