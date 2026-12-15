import assert from "node:assert/strict";
import { test } from "node:test";
import { devicesWords } from "../src/page/devices/words.ts";
import { outcomeShort, settingsWords } from "../src/page/settings/words.ts";
import { securityWords } from "../src/page/security/words.ts";
import { ago, engineWords, schedule } from "../src/page/words.ts";
import type { EngineState } from "../src/lib/types.ts";

const shape = (o: object): unknown => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "object" && v ? shape(v) : typeof v]));
const here = Intl.DateTimeFormat().resolvedOptions().timeZone;

test("Settings' words, Devices' and Security's: the Dutch has every English word, with the same shape", () => {
  assert.deepEqual(shape(settingsWords("nl")), shape(settingsWords("en")));
  assert.deepEqual(shape(devicesWords("nl")), shape(devicesWords("en")));
  assert.deepEqual(shape(securityWords("nl")), shape(securityWords("en")));
});

test("Devices says where the app's key is kept: locked by the system and safe on a copied disk; on Windows and Linux other programs can still reach it; in a file only you can read without a keyring", () => {
  const reach = { en: /Other programs you run can still reach it\./, nl: /Andere programma's die je gebruikt kunnen er nog wel bij\./ };
  const copy = { en: /a copied disk or backup can't use it/i, nl: /een gekopieerde schijf of back-up kan er niets mee/i };
  for (const lang of ["en", "nl"] as const) {
    const w = devicesWords(lang);
    assert.match(w.keyProgram("keychain"), copy[lang]);
    assert.doesNotMatch(w.keyProgram("keychain"), reach[lang], "a Mac's keychain keeps other apps out");
    for (const kind of ["windows", "keyring"] as const) {
      assert.match(w.keyProgram(kind), copy[lang]);
      assert.match(w.keyProgram(kind), reach[lang]);
    }
    assert.match(w.keyProgram("file", "/home/anna/.local/share/yourcanvas-client/device-key.json"), lang === "en" ? /in a file only you can read \(\/home\/anna/ : /alleen jij kunt lezen \(\/home\/anna/);
    for (const kind of ["keychain", "windows", "keyring", "file"] as const) assert.doesNotMatch(w.keyProgram(kind), /DPAPI|safeStorage|secret service|libsecret/i);
  }
});

test("a schedule in Dutch, as in English: put in words only when every part of its rule is said", () => {
  assert.equal(schedule("by hand", "nl"), "Alleen met de hand");
  assert.equal(schedule({ rrule: "FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=7;BYMINUTE=30", timeZone: here }, "nl"), "Elke werkdag om 07:30");
  assert.equal(schedule({ rrule: "FREQ=DAILY;BYHOUR=18;BYMINUTE=0", timeZone: here }, "nl"), "Elke dag om 18:00");
  assert.equal(schedule({ rrule: "FREQ=HOURLY;INTERVAL=2", timeZone: here }, "nl"), "Elke 2 uur");
  assert.equal(schedule({ rrule: "FREQ=MINUTELY;INTERVAL=15", timeZone: here }, "nl"), "Elk kwartier");
  assert.equal(schedule({ rrule: "FREQ=WEEKLY;BYDAY=SA,SU;BYHOUR=9", timeZone: here }, "nl"), "Elke za, zo om 09:00");
  assert.equal(schedule({ rrule: "FREQ=MONTHLY;BYMONTHDAY=1", timeZone: here }, "nl"), "Volgens een schema, FREQ=MONTHLY;BYMONTHDAY=1");
});

test("a time ago and an engine's state in Dutch", () => {
  const now = Date.parse("2026-11-28T12:00:00Z");
  assert.equal(ago(now - 3 * 60_000, now, "nl"), "3 min geleden");
  assert.equal(ago(now - 2 * 3_600_000, now, "nl"), "2 uur geleden");
  assert.equal(ago(now - 26 * 3_600_000, now, "nl"), "gisteren");
  assert.equal(ago(now - 5 * 86_400_000, now, "nl"), "5 dagen geleden");
  assert.equal(ago(now - 20_000, now, "nl"), "zojuist");
  assert.equal(ago(now - 3 * 60_000, now), "3 min ago");
  const e = { state: "waiting to restart" } as EngineState;
  assert.equal(engineWords(e), "Stopped, restarts by itself");
  assert.equal(engineWords(e, "nl"), "Gestopt, start vanzelf weer op");
});

test("a run's outcome short, by its kind: the known ones in both languages, another as failed", () => {
  assert.equal(outcomeShort({ kind: "done" }, "nl"), "gelukt");
  assert.equal(outcomeShort({ kind: "nothing new" }, "en"), "nothing new");
  assert.equal(outcomeShort({ kind: "sign in again" }, "nl"), "opnieuw inloggen");
  assert.equal(outcomeShort({ kind: "failed", detail: "the model did not answer" }, "en"), "failed");
  assert.equal(outcomeShort({ kind: "failed", detail: "the model did not answer" }, "nl"), "mislukt");
});

test("Settings has eight parts in three labelled groups, named in both languages; the waiting time says in its name that an action left unapproved is cancelled", () => {
  const parts = ["general", "look", "assistant", "memory", "tasks", "home", "security", "account"];
  assert.deepEqual(Object.keys(settingsWords("en").parts), parts);
  assert.deepEqual(Object.values(settingsWords("en").parts), ["General", "Appearance", "Assistant", "Instructions & Memory", "Tasks", "Home & devices", "Security", "Account"]);
  assert.deepEqual(settingsWords("en").groups, ["App", "Assistant", "Home & account"]);
  assert.deepEqual(settingsWords("nl").groups, ["App", "Assistent", "Thuis en account"]);
  assert.deepEqual(Object.values(settingsWords("nl").parts), ["Algemeen", "Uiterlijk", "Assistent", "Instructies en geheugen", "Taken", "Thuis en apparaten", "Beveiliging", "Account"]);
  assert.equal(settingsWords("en").notices.waits, "Cancel unapproved actions after");
  assert.equal(settingsWords("nl").notices.waits, "Niet-goedgekeurde acties annuleren na");
  assert.equal(settingsWords("nl").notices.unit, "min", "the waiting time is a number field in minutes");
  assert.match(settingsWords("en").notices.never, /Never shows what would be sent/);
});

test("an engine's restarts are said only when it had any", () => {
  assert.equal(devicesWords("en").restarts(1), "1 restart");
  assert.equal(devicesWords("en").restarts(3), "3 restarts");
  assert.equal(devicesWords("nl").restarts(2), "2 keer herstart");
});

test("an engine's last stop in Dutch for the known ones, short; another as it came; in English as the supervisor says it", () => {
  const nl = devicesWords("nl").lastStop;
  const disk = "/Users/anna/Library/Application Support/yourcanvas-supervisor/engine-machine/data.img";
  assert.equal(nl(`The engine machine did not start: the data disk ${disk} is in use by another engine machine.`), "Kon de laatste keer niet starten, de gegevensschijf was nog in gebruik");
  assert.equal(nl("The engine machine did not start: add_disk root failed: -2 (No such file or directory)."), "Kon de laatste keer niet starten. add_disk root failed: -2 (No such file or directory).");
  assert.equal(nl("The engine machine did not start."), "Kon de laatste keer niet starten");
  assert.equal(nl("The engine machine's data disk is in use by another engine machine."), "Laatst gestopt, de gegevensschijf was nog in gebruik");
  assert.equal(nl("The engine machine ended with code 7."), "Laatst gestopt met een fout (code 7)");
  assert.equal(nl("It exited with code 1."), "Laatst gestopt met een fout (code 1)");
  assert.equal(nl("It exited with code 0."), "Laatst vanzelf gestopt");
  assert.equal(nl("It was ended by SIGKILL."), "Laatst afgebroken (SIGKILL)");
  assert.equal(nl("The connection engine in the engine machine ended by itself."), "Laatst vanzelf gestopt");
  assert.equal(nl("Something new the supervisor says."), "Laatst gestopt. Something new the supervisor says.");
  assert.equal(devicesWords("en").lastStop("It exited with code 1."), "Last stop. It exited with code 1.");
});
