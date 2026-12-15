import assert from "node:assert/strict";
import { test } from "node:test";
import type { Account, CatalogueServer, Operation, Package } from "@yourcanvas/protocol/contracts/connection-engine";
import { gallerySignIn, permsOf, signInReady } from "../src/page/mcp/sign-in.ts";
import { MCP_WORDS } from "../src/page/mcp/words.ts";
import { needsYou, rowOf, signInOf } from "../src/page/sources/catalogue.ts";
import { changeOf, countsOf, heldBy, isHeld, stepsOf, unnamed, type VersionedOp } from "../src/page/sources/versions.ts";
import { mcpSessionOf } from "../src/page/session.ts";
import { switchVersion, withHeld } from "../src/page/demo/reads.ts";
import { answerOf, askedFields } from "../src/page/screens/elicitation-form.ts";

const ops: VersionedOp[] = [
  { id: "inbox", title: "List inbox", effect: "read", versions: ["browser", "mcp"] },
  { id: "search", title: "Search mail", effect: "read", versions: ["browser", "mcp"] },
  { id: "draft", title: "Write a draft", effect: "action", versions: ["browser", "mcp"] },
  { id: "reply", title: "Reply to a mail", effect: "action", versions: ["browser"] },
  { id: "archive", title: "Archive a mail", effect: "action", versions: ["browser"] },
];

test("the counts per version follow the operations' versions, and a change says what pauses and what goes on", () => {
  assert.deepEqual(countsOf(ops, "browser"), { reads: 2, actions: 3 });
  assert.deepEqual(countsOf(ops, "mcp"), { reads: 2, actions: 1 });
  const { pause, keep } = changeOf(ops, "mcp");
  assert.deepEqual(pause.map((o) => o.id), ["reply", "archive"]);
  assert.deepEqual(keep.map((o) => o.id), ["inbox", "search", "draft"]);
  assert.deepEqual(changeOf(ops, "browser").pause, [], "back to Via browser nothing pauses");
});

test("an operation is held only on an account whose version lacks it; a source without versions holds none", () => {
  assert.equal(isHeld(ops[3]!, { version: "mcp" }), true);
  assert.equal(isHeld(ops[3]!, { version: "browser" }), false);
  assert.equal(isHeld(ops[0]!, { version: "mcp" }), false);
  assert.equal(isHeld({}, { version: "mcp" }), false, "an operation without versions runs everywhere");
  assert.equal(isHeld(ops[3]!, {}), false, "an account without a version");
});

test("an account the engine still names after its source is unnamed; one with a site's name is not", () => {
  assert.equal(unnamed({ name: "Gmail" }, "Gmail"), true);
  assert.equal(unnamed({ name: "Gmail 3" }, "Gmail"), true);
  assert.equal(unnamed({ name: "anna@studiohaven.nl" }, "Gmail"), false);
  assert.equal(unnamed({ name: "Gmail work" }, "Gmail"), false);
});

test("a fixed run's steps name their account and operation; anything else names none", () => {
  assert.deepEqual(stepsOf({ steps: [{ id: "a", account: "acc-1", operation: "reply" }, { id: "b" }, null] }), [{ account: "acc-1", operation: "reply" }]);
  assert.deepEqual(stepsOf({ prompt: "Read my mail" }), []);
  assert.deepEqual(stepsOf(undefined), []);
});

test("a run stopped by an operation only Via browser or only Via MCP: the structured outcome, a read's reason, or the engine's refusal of an action in the detail", () => {
  assert.deepEqual(heldBy({ kind: "only via browser", account: "acc-1", operation: "reply" }), { kind: "only via browser", account: "acc-1", operation: "reply" });
  assert.deepEqual(heldBy({ kind: "read failed", operation: "reply", account: "acc-1", reason: "only via browser" }), { kind: "only via browser", account: "acc-1", operation: "reply" });
  assert.deepEqual(heldBy({ kind: "read failed", operation: "labels", account: "acc-1", reason: "only via mcp" }), { kind: "only via mcp", account: "acc-1", operation: "labels" });
  assert.equal(heldBy({ kind: "read failed", operation: "inbox", account: "acc-1", reason: null }), undefined, "the site changed");
  assert.deepEqual(heldBy({ kind: "step stopped", step: "thanks", detail: "the connection engine refused it: only via browser" }), { kind: "only via browser" });
  assert.deepEqual(heldBy({ kind: "step stopped", step: "tag", detail: "the connection engine refused it: only via mcp" }), { kind: "only via mcp" });
  assert.equal(heldBy({ kind: "signed out", account: "acc-1" }), undefined);
  assert.equal(heldBy(null), undefined);
  const mcpOnly: VersionedOp = { id: "tag", title: "Tag", effect: "action", versions: ["mcp"] };
  assert.equal(isHeld(mcpOnly, { version: "browser" }), true);
  assert.equal(isHeld(mcpOnly, { version: "mcp" }), false);
});

const account = (o: Partial<Account> & { id: string }): Account => ({ source: "gmail", name: o.id, settings: {}, addedAt: "2026-12-01T00:00:00.000Z", ...o });
const gmail: Package = { id: "gmail", name: "Gmail", kind: "signed-in", category: "mail", settings: {}, operations: [] };

test("an account Via MCP signs in at the home: its browser session neither asks for a sign-in on Yours, nor counts in Needs you, nor marks the card", () => {
  const signedOut = { state: "signed-out" as const, since: "2026-12-01T00:00:00.000Z" };
  const viaMcp = account({ id: "acc-m", version: "mcp", session: signedOut });
  const viaBrowser = account({ id: "acc-b", version: "browser", session: signedOut });
  const live = { packages: [gmail], accounts: [viaMcp, viaBrowser], operations: [] as Operation[], signIns: {} };
  assert.equal(rowOf(viaMcp, gmail, live).label, "works");
  assert.equal(rowOf(viaBrowser, gmail, live).label, "signed-out");
  assert.deepEqual(needsYou(live).accounts.map((a) => a.id), ["acc-b"]);
  assert.deepEqual(signInOf({ id: "gmail", kind: "signed-in" }, true, { ...live, accounts: [viaMcp] }), { state: "sign-in" }, "the card offers a new account, not the browser sign-in of the one Via MCP");
});

test("Yours and Needs you read an account Via MCP from the home's record: not signed in, or its sign-in ended", () => {
  const at = new Date(Date.now() - 3_600_000).toISOString();
  const viaMcp = account({ id: "acc-m", version: "mcp" });
  const base = { packages: [gmail], accounts: [viaMcp], operations: [] as Operation[], signIns: {} };
  const record = (signedIn: boolean) => [{ account: "acc-m", url: "https://gmailmcp.googleapis.test/mcp/v1", key: false, home: false, savedAt: at, signIn: { issuer: "https://accounts.google.test", client: "own" as const, signedIn, signedInAt: at } }];
  assert.deepEqual(rowOf(viaMcp, gmail, { ...base, mcp: [] }), { label: "not-signed-in", act: { kind: "sign-in" } });
  assert.deepEqual(rowOf(viaMcp, gmail, { ...base, mcp: record(false) }), { label: "signed-out", act: { kind: "sign-in-again" } });
  assert.equal(rowOf(viaMcp, gmail, { ...base, mcp: record(true) }).label, "works");
  assert.deepEqual(needsYou({ ...base, mcp: record(false) }).accounts.map((a) => a.id), ["acc-m"], "an ended sign-in needs you");
  assert.deepEqual(needsYou({ ...base, mcp: record(true) }).accounts, []);
});

test("an account Via MCP reads its sign-in from the home's record: none, ended, or signed in with the last read", () => {
  const at = new Date(Date.now() - 3_600_000).toISOString();
  const record = (signedIn: boolean) => ({ account: "acc-m", url: "https://gmailmcp.googleapis.test/mcp/v1", key: false, home: false, savedAt: at, signIn: { issuer: "https://accounts.google.test", client: "own" as const, signedIn, signedInAt: at } });
  assert.deepEqual(mcpSessionOf(undefined, undefined), { text: "Not signed in.", wrong: false, signIn: "Sign in" });
  assert.equal(mcpSessionOf(record(false), undefined).signIn, "Sign in again");
  assert.match(mcpSessionOf(record(true), undefined).text, /^Signed in /);
  assert.match(mcpSessionOf(record(true), new Date().toISOString()).text, /^Signed in\. The last read worked/);
  assert.equal(mcpSessionOf(undefined, undefined, "nl").text, "Niet ingelogd.");
});

test("the stand-in's switch: busy while an action runs, waiting actions cancelled, tests cleared, held reads left out of on", () => {
  const accounts = [{ id: "acc-1", source: "gmail", version: "browser" as const }];
  const operations = [
    { source: "gmail", id: "inbox", effect: "read" as const, on: ["acc-1"], test: { "acc-1": { at: "2026-12-01T00:00:00.000Z", outcome: "verified" as const } }, versions: ["browser", "mcp"] as ["browser", "mcp"] },
    { source: "gmail", id: "reply", effect: "action" as const, on: ["acc-1"], versions: ["browser"] as ["browser"] },
  ];
  const actions = [{ account: "acc-1", status: "running" }];
  assert.deepEqual(switchVersion(accounts, [{ id: "gmail", versions: {} as never }], operations, actions, "acc-1", { version: "mcp" }).body, { code: "version busy" });
  actions[0]!.status = "pending";
  assert.equal(switchVersion(accounts, [{ id: "gmail", versions: {} as never }], operations, actions, "acc-1", { version: "mcp" }).changed, true);
  assert.equal(actions[0]!.status, "failed");
  assert.deepEqual(operations[0]!.test, {});
  assert.deepEqual(withHeld(operations, accounts).map((o) => o.on), [["acc-1"], []]);
});

test("an MCP server's form: its primitive fields, the answer typed as the form wants it, a field it cannot show refused", () => {
  const fields = askedFields({
    type: "object", required: ["to"],
    properties: { to: { type: "string", format: "email", title: "Send to" }, copies: { type: "integer", minimum: 1, maximum: 3 }, urgent: { type: "boolean" }, size: { type: "string", enum: ["s", "l"], enumNames: ["Small", "Large"] } },
  })!;
  assert.deepEqual(fields.map((f) => [f.key, f.kind, f.label, f.required]), [["to", "text", "Send to", true], ["copies", "integer", "copies", false], ["urgent", "boolean", "urgent", false], ["size", "choice", "size", false]]);
  assert.deepEqual(fields[3]!.options, [{ value: "s", label: "Small" }, { value: "l", label: "Large" }]);
  assert.deepEqual(answerOf(fields, {}), { wrong: "to" });
  assert.deepEqual(answerOf(fields, { to: "bert@example.test", copies: "4" }), { wrong: "copies" });
  assert.deepEqual(answerOf(fields, { to: " bert@example.test ", copies: "2", urgent: true, size: "1" }), { content: { to: "bert@example.test", copies: 2, urgent: true, size: "l" } });
  const titled = askedFields({ type: "object", properties: { when: { type: "string", oneOf: [{ const: "now", title: "Right away" }, { const: "later" }] } } })!;
  assert.deepEqual(titled.map((f) => [f.kind, f.options]), [["choice", [{ value: "now", label: "Right away" }, { value: "later", label: "later" }]]], "a titled enum: its titles shown, its consts sent");
  assert.deepEqual(answerOf(titled, { when: "0" }), { content: { when: "now" } });
  const kept = askedFields({ type: "object", required: ["pick"], properties: { pick: { type: "string", oneOf: [{ const: "", title: "None" }, { const: " padded ", title: "Padded" }] } } })!;
  assert.deepEqual(answerOf(kept, {}), { wrong: "pick" }, "nothing picked");
  assert.deepEqual(answerOf(kept, { pick: "0" }), { content: { pick: "" } }, "an empty const can be picked");
  assert.deepEqual(answerOf(kept, { pick: "1" }), { content: { pick: " padded " } }, "a const goes as it is");
  assert.equal(askedFields({ type: "object", properties: { list: { type: "array" } } }), undefined);
  assert.deepEqual(askedFields({ type: "object" }), []);
});

test("gallery MCP sign-in extras wait for catalogue lookup and send scopes only with an email claim", () => {
  const discovered = { url: "https://calendarmcp.googleapis.com/mcp/v1", issuer: "https://accounts.google.com", client: "own", scopes: [] };
  assert.equal(signInReady(discovered, false), false, "delayed catalogue holds sign-in until catalogue settles");
  assert.equal(signInReady(undefined, true), false, "waits for discovery");
  assert.equal(signInReady("key", true), false, "key flow is separate");
  assert.equal(signInReady(discovered, true), true, "ready once both discovery and catalogue settle");

  const gcal: CatalogueServer = {
    id: "google-calendar", name: "Google Calendar", category: "work", address: "https://calendarmcp.googleapis.com/mcp/v1",
    about: "Read and manage your Google Calendar events.", added: false,
    needs: "own-app", help: "https://developers.google.com/workspace/guides/configure-mcp-servers",
    scopes: ["https://www.googleapis.com/auth/calendar", "https://www.googleapis.com/auth/calendar.events"],
    authorize: { access_type: "offline", prompt: "consent" }, claim: "email",
  };
  assert.deepEqual(gallerySignIn(gcal), {
    more: {
      authorize: { access_type: "offline", prompt: "consent" },
      scopes: ["https://www.googleapis.com/auth/calendar", "https://www.googleapis.com/auth/calendar.events"],
      claim: true,
    },
    scopes: ["https://www.googleapis.com/auth/calendar", "https://www.googleapis.com/auth/calendar.events", "email"],
    help: "https://developers.google.com/workspace/guides/configure-mcp-servers",
  });

  const withoutClaim: CatalogueServer = { ...gcal, claim: undefined };
  assert.deepEqual(gallerySignIn(withoutClaim), {
    more: { authorize: { access_type: "offline", prompt: "consent" } },
    help: "https://developers.google.com/workspace/guides/configure-mcp-servers",
  });
  assert.deepEqual(gallerySignIn(undefined), {});
});

test("the sign-in's permissions line names only the standard scopes, leaves out openid, and names nothing while a source's own scope has no words", () => {
  const { en, nl } = MCP_WORDS;
  assert.deepEqual(permsOf(["openid", "email", "offline_access"], en), ["see your email address", "stay connected"]);
  assert.equal(en.asksFor("accounts.google.com", permsOf(["email", "profile", "offline_access"], en)!), "accounts.google.com asks to see your email address, see your profile, and stay connected.");
  assert.equal(nl.asksFor("accounts.google.com", permsOf(["email", "offline_access"], nl)!), "accounts.google.com vraagt om je e-mailadres te zien en verbonden te blijven.");
  assert.equal(permsOf(["https://www.googleapis.com/auth/tasks", "email"], en), undefined, "a source's own scope is not put in words yet");
  assert.equal(permsOf(["openid"], en), undefined);
  assert.equal(permsOf(["constructor", "toString", "__proto__"], en), undefined, "a scope named like an object's own key has no words either");
  assert.equal(permsOf([], en), undefined);
});

test("a source's own MCP address is named without a possessive, so a name ending in s reads right", () => {
  assert.equal(MCP_WORDS.en.addressOwn("Google Contacts"), "The address Google Contacts gives for its MCP server.");
  assert.equal(MCP_WORDS.nl.addressOwn("Google Contacts"), "Het eigen adres van Google Contacts voor zijn MCP-server.");
});
