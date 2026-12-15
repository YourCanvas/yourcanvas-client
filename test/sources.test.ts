import assert from "node:assert/strict";
import { test } from "node:test";
import type { Account, Operation, Package, Session, SignIn } from "@yourcanvas/protocol/contracts/connection-engine";
import { rowOf, signInOf } from "../src/page/sources/catalogue.ts";
import { sessionOf } from "../src/page/session.ts";

const NOW = Date.now();
const ago = (min: number) => new Date(NOW - min * 60_000).toISOString();
const account = (session?: Session): Account => ({ id: "a", source: "s", name: "anna", settings: {}, addedAt: ago(9999), ...(session ? { session } : {}) } as Account);

test("an account's sign-in in Dutch, with the time of its newest evidence; what signs it in stays the same in both", () => {
  const cases: [Session | undefined, string, string][] = [
    [{ state: "signed-in", since: ago(30), evidence: { kind: "read", at: ago(12) } }, "Signed in. The last read worked 12 min ago.", "Ingelogd. Het laatste lezen lukte 12 min geleden."],
    [{ state: "signed-in", since: ago(4320), evidence: { kind: "sign-in", at: ago(4320) } }, "Signed in 3 days ago.", "3 dagen geleden ingelogd."],
    [{ state: "signed-out", since: ago(1440), evidence: { kind: "read", at: ago(1440) } }, "Signed out yesterday. Sign in again.", "Gisteren uitgelogd. Log opnieuw in."],
    [{ state: "other-account", since: ago(180), evidence: { kind: "read", at: ago(180) } }, "The site showed another account 3 hours ago. Sign in again as this one.", "De site toonde 3 uur geleden een ander account. Log opnieuw in als dit account."],
    [{ state: "challenge", since: ago(5), evidence: { kind: "read", at: ago(5) } }, "The site asked for a robot check 5 min ago. Sign in and finish it there.", "De site vroeg 5 min geleden om een robotcontrole. Log in en rond die daar af."],
    [{ state: "challenge", since: ago(5) }, "The site asked for a robot check. Sign in and finish it there.", "De site vroeg om een robotcontrole. Log in en rond die daar af."],
    [{ state: "not-known" as Session["state"], since: ago(5) }, "Not signed in.", "Niet ingelogd."],
    [{ state: "never-signed-in", since: ago(5) }, "Not signed in.", "Niet ingelogd."],
    [undefined, "No sign-in needed.", "Inloggen is niet nodig."],
  ];
  for (const [s, en, nl] of cases) {
    assert.equal(sessionOf(account(s), undefined).text, en);
    assert.equal(sessionOf(account(s), undefined, "nl").text, nl);
    assert.deepEqual([sessionOf(account(s), undefined, "nl").wrong, sessionOf(account(s), undefined, "nl").signIn], [sessionOf(account(s), undefined).wrong, sessionOf(account(s), undefined).signIn]);
  }
});

test("a row of the list: its label, the one button its state asks for, and when it last read (rowOf)", () => {
  const pkg = (kind: "signed-in" | "open", withdrawn?: string) => ({ id: "s", name: "Site", kind, category: "tools", settings: {}, operations: [], ...(withdrawn ? { withdrawn } : {}) }) as unknown as Package;
  const op = (id: string, extra: Partial<Operation>): Operation => ({ source: "s", id, title: id, description: "", effect: "read", digest: "d", input: {}, output: {}, ...extra });
  const signedIn = account({ state: "signed-in", since: ago(60), evidence: { kind: "sign-in", at: ago(60) } });
  const none = { operations: [] as Operation[], signIns: {} as Record<string, SignIn> };
  const label = (a: Account, p = pkg("signed-in"), w = none) => rowOf(a, p, w).label;

  assert.deepEqual(rowOf(account({ state: "signed-out", since: ago(30), evidence: { kind: "read", at: ago(30) } }), pkg("signed-in"), none),
    { label: "signed-out", act: { kind: "sign-in-again" }, readAt: ago(30) });
  assert.equal(label(account({ state: "other-account", since: ago(5), evidence: { kind: "read", at: ago(5) } })), "other-account");
  assert.equal(label(account({ state: "challenge", since: ago(5) })), "challenge");
  assert.deepEqual(rowOf(account({ state: "never-signed-in", since: ago(5) }), pkg("signed-in"), none), { label: "not-signed-in", act: { kind: "sign-in" } });
  assert.deepEqual(rowOf(account({ state: "not-known" as Session["state"], since: ago(5) }), pkg("signed-in"), none), { label: "not-signed-in", act: { kind: "sign-in" } }, "a state of another version: not signed in");
  const under = { ...none, signIns: { a: { id: "si", source: "s", state: "open", startedAt: ago(1) } as SignIn } };
  assert.deepEqual(rowOf(account({ state: "never-signed-in", since: ago(5) }), pkg("signed-in"), under), { label: "signing-in" });
  assert.equal(label(signedIn, pkg("signed-in"), under), "signing-in", "also when it was signed in before");
  assert.equal(label(account({ state: "never-signed-in", since: ago(5) }), pkg("signed-in"), { ...none, signIns: { a: { id: "si", source: "s", state: "signed in", startedAt: ago(2), endedAt: ago(1) } as SignIn } }), "works");
  assert.equal(label(account({ state: "signed-out", since: ago(5) }), pkg("signed-in"), { ...none, signIns: { a: { id: "si", source: "s", state: "cancelled", startedAt: ago(2), endedAt: ago(1) } as SignIn } }), "signed-out");

  const failed = op("comments", { on: ["a"], test: { a: { at: ago(3), outcome: "failed", reason: "incomplete" } } });
  const verified = op("posts", { on: ["a"], test: { a: { at: ago(8), outcome: "verified" } } });
  assert.deepEqual(rowOf(signedIn, pkg("signed-in"), { ...none, operations: [verified, failed] }), { label: "test-failed", act: { kind: "test", op: failed }, readAt: ago(3) });

  assert.deepEqual(rowOf(account(), pkg("open"), { ...none, operations: [verified] }), { label: "works", readAt: ago(8) });
  assert.deepEqual(rowOf(account(), pkg("open"), none), { label: "works" });
  assert.equal(rowOf(account({ state: "signed-in", since: ago(60), evidence: { kind: "read", at: ago(2) } }), pkg("signed-in"), { ...none, operations: [verified] }).readAt, ago(2));
  assert.equal(rowOf(signedIn, pkg("signed-in"), none).readAt, undefined);
  assert.deepEqual(rowOf(account({ state: "signed-out", since: ago(5) }), pkg("signed-in", "Gone."), none), { label: "taken-out" });
});

test("how a source stands for signing in on its card and page (signInOf): open, you sign in, signed in, sign in, sign in again, by its accounts", () => {
  const pkg = (withdrawn?: string) => ({ id: "s", name: "Site", kind: "signed-in", category: "tools", settings: {}, operations: [], ...(withdrawn ? { withdrawn } : {}) }) as unknown as Package;
  const on = (id: string, session?: Session, more: Partial<Account> = {}) => ({ ...account(session), id, ...more }) as Account;
  const signedIn: Session = { state: "signed-in", since: ago(60), evidence: { kind: "sign-in", at: ago(60) } };
  const out: Session = { state: "signed-out", since: ago(30), evidence: { kind: "read", at: ago(30) } };
  const never: Session = { state: "never-signed-in", since: ago(5) };
  const site = { id: "s", kind: "signed-in" as const };
  const live = (accounts: Account[], signIns: Record<string, SignIn> = {}, packages = [pkg()]) => ({ packages, accounts, signIns });

  assert.deepEqual(signInOf({ id: "s", kind: "open" }, false, live([])), { state: "open" });
  assert.deepEqual(signInOf({ id: "s", kind: "open" }, true, live([])), { state: "open" });
  assert.deepEqual(signInOf(site, false, live([])), { state: "you-sign-in" });
  assert.deepEqual(signInOf(site, true, live([])), { state: "sign-in" });
  const first = on("a", never);
  assert.deepEqual(signInOf(site, true, live([first])), { state: "sign-in", account: first });
  assert.equal(signInOf(site, true, live([on("a", { state: "not-known" as Session["state"], since: ago(5) })])).state, "sign-in");
  assert.deepEqual(signInOf(site, true, live([on("a", signedIn)])), { state: "signed-in" });
  const ended = on("b", out);
  assert.deepEqual(signInOf(site, true, live([on("a", never), ended])), { state: "sign-in-again", account: ended });
  assert.equal(signInOf(site, true, live([on("a", { state: "challenge", since: ago(5) })])).state, "sign-in-again");
  assert.deepEqual(signInOf(site, true, live([ended, on("a", signedIn)])), { state: "signed-in" });
  assert.deepEqual(signInOf(site, true, live([on("x", signedIn, { source: "other" }), on("m", signedIn, { kind: "mcp" })])), { state: "sign-in" });
  assert.deepEqual(signInOf(site, true, live([on("p", undefined, { kind: "open" })])), { state: "sign-in" }, "a public connection only");
  assert.deepEqual(signInOf(site, true, live([on("p", undefined, { kind: "open" }), ended])), { state: "sign-in-again", account: ended }, "beside an ended sign-in");
  assert.equal(signInOf(site, true, live([on("a", never)], { a: { id: "si", source: "s", state: "signed in", startedAt: ago(2), endedAt: ago(1) } as SignIn })).state, "signed-in");
  assert.deepEqual(signInOf(site, true, live([ended], { b: { id: "si", source: "s", state: "open", startedAt: ago(1) } as SignIn })), { state: "sign-in-again", account: ended });
  assert.deepEqual(signInOf(site, true, live([ended], {}, [pkg("Gone.")])), { state: "taken-out" });
});
