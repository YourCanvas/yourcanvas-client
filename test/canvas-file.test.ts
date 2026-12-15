import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { fileName, localDate, MOST_BYTES, readFile, saveFile } from "../src/page/canvas/canvas-file.ts";
import { GROUPS, groupsFor } from "../src/page/ideas/widgets.ts";
import { goneSource } from "../src/page/canvas/reconnect.ts";
import { forHome, ownUrl, readWall } from "../src/page/wall/own-cache.ts";
import type { Client } from "../src/lib/client.ts";

const until = async (ok: () => boolean) => {
  for (const end = Date.now() + 1000; !ok(); await new Promise((r) => setTimeout(r, 5))) if (Date.now() > end) throw new Error("not in time");
};

test("a canvas file is named after its canvas, without what a file name cannot hold", () => {
  assert.equal(fileName("Morning"), "Morning.yourcanvas.json");
  assert.equal(fileName("Werk / thuis"), "Werk thuis.yourcanvas.json");
  assert.equal(fileName(" :: "), "Canvas.yourcanvas.json");
});

test("a file too large or no JSON is refused on the device, before it is sent", async () => {
  assert.deepEqual(await readFile(new File(['{"yourcanvas":"canvas"}'], "a.json")), { yourcanvas: "canvas" });
  assert.equal(await readFile(new File(["not json"], "a.json")), undefined);
  assert.equal(await readFile(new File(["x".repeat(MOST_BYTES + 1)], "a.json")), undefined);
});

test("Discover's groups: those that fit what the canvas is for first, every group once", () => {
  assert.equal(groupsFor("personal")[0], "day");
  assert.equal(groupsFor("business")[0], "work");
  assert.deepEqual(groupsFor(null), GROUPS);
  for (const p of ["personal", "business", "both"] as const) assert.deepEqual([...groupsFor(p)].sort(), [...GROUPS].sort());
});

test("a widget that needs a source names the one whose account is not here, not the first on its line", () => {
  const tile = { source: [{ account: "acc-mail", source: "gmail", name: "robin@example.org" }, { account: "gone", source: "reddit", name: null }] };
  assert.equal(goneSource(tile, [{ id: "acc-mail" }]), "reddit");
  assert.equal(goneSource(tile, [{ id: "acc-mail" }, { id: "gone" }]), undefined);
});

test("own photos are kept per home: pairing to another home never shows the last one's photo by the same id", async () => {
  const photo = (tag: string) => btoa(`\xff\xd8\xff${tag}`);
  const home = (tag: string, wait?: Promise<void>) => ({ assistant: async () => (await wait, { type: "image/jpeg", photo: photo(tag) }) }) as unknown as Client;
  const first = home("first");
  readWall(first, 1);
  await until(() => ownUrl(1) !== undefined);
  const firstUrl = ownUrl(1);
  let release!: () => void;
  const slow = home("slow", new Promise<void>((r) => (release = r)));
  readWall(slow, 2);
  const other = home("other");
  forHome(other);
  assert.equal(ownUrl(1), undefined, "the first home's photo is let go");
  release();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(ownUrl(2), undefined, "a read for a home this device left is dropped");
  readWall(other, 1);
  await until(() => ownUrl(1) !== undefined);
  assert.notEqual(ownUrl(1), firstUrl);
  assert.equal(await (await fetch(ownUrl(1)!)).text().then((t) => t.slice(3)), "other");
});

test("in the phone app a file is saved through the share sheet: written to the app's cache, shared from there, the one before cleared; a closed sheet is no problem, a failure is told", async (t) => {
  const did: unknown[] = [];
  let share = async (_o: unknown): Promise<unknown> => ({ activityType: "com.google.android.apps.docs" });
  const Plugins = {
    Filesystem: {
      writeFile: async (o: unknown) => (did.push(o), { uri: "file:///data/cache/exports/Morning.yourcanvas.json" }),
      rmdir: async (o: unknown) => void did.push({ cleared: o }),
    },
    Share: { share: (o: unknown) => (did.push(o), share(o)) },
  };
  Object.assign(globalThis, { Capacitor: { Plugins } });
  t.after(() => delete (globalThis as { Capacitor?: unknown }).Capacitor);
  assert.equal(await saveFile("Morning.yourcanvas.json", { yourcanvas: "canvas" }), true);
  assert.deepEqual(did, [
    { cleared: { path: "exports", directory: "CACHE", recursive: true } },
    { path: "exports/Morning.yourcanvas.json", data: '{"yourcanvas":"canvas"}', directory: "CACHE", encoding: "utf8", recursive: true },
    { title: "Morning.yourcanvas.json", files: ["file:///data/cache/exports/Morning.yourcanvas.json"] },
  ]);
  share = () => Promise.reject(new Error("Share canceled"));
  assert.equal(await saveFile("diagnosis.txt", "lines", "text/plain"), false, "closed without saving: no word that it was saved");
  share = async () => ({ activityType: "" });
  assert.equal(await saveFile("diagnosis.txt", "lines", "text/plain"), false, "closed after the app went to the background: no app named");
  assert.deepEqual(did.slice(-3, -1), [{ cleared: { path: "exports", directory: "CACHE", recursive: true } }, { path: "exports/diagnosis.txt", data: "lines", directory: "CACHE", encoding: "utf8", recursive: true }],
    "each export first clears the one before: the cache keeps the last one only, for an app that reads it after the sheet closed");
  share = () => Promise.reject(new Error("No app can take this file."));
  await assert.rejects(saveFile("diagnosis.txt", "lines", "text/plain"), /No app can take this file/);
});

test("localDate formats the local calendar day, never UTC, and AndroidManifest strips unused notification permissions", () => {
  assert.equal(localDate(new Date(2026, 11, 5, 0, 15, 0)), "2026-12-05");
  assert.equal(localDate(new Date(2026, 0, 9, 23, 59, 0)), "2026-01-09");
  const manifest = readFileSync(new URL("../phone/android/app/src/main/AndroidManifest.xml", import.meta.url), "utf8");
  for (const perm of ["SCHEDULE_EXACT_ALARM", "RECEIVE_BOOT_COMPLETED", "WAKE_LOCK"]) {
    assert.match(manifest, new RegExp(`android:name="android\\.permission\\.${perm}"[^>]*tools:node="remove"`), perm);
  }
});
