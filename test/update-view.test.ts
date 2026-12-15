import assert from "node:assert/strict";
import { test } from "node:test";
import { holdProgress, laterKey, percent, type ProgressFloor, type Seen, updateView, updating } from "../src/page/shell/update-steps.ts";
import { failureWords, megabytes, type Program, type Stands, WORDS } from "../src/page/shell/update-words.ts";
import { IDEAS_WORDS } from "../src/page/ideas/words.ts";

const MB = 1_000_000;
const program = (app?: Stands, thisMac?: Stands, newest?: string): Program => ({ app: app ? { version: "0.0.17", ...(newest ? { newest } : {}), state: app } : null, thisMac: thisMac ? { version: "0.0.18", state: thisMac } : null });
const at = (p: Program, home?: boolean) => {
  const u = updating(p, { home });
  return u && `${u.what}: ${u.steps.map((s) => `${s.id}${s.at === "now" ? "*" : s.at === "done" ? "+" : ""}${s.blocks ? "!" : ""}${s.bytes ? ` ${s.bytes / MB}` : ""}`).join(", ")}`;
};
const app = (step: string, o: Partial<Stands> = {}): Stands => ({ kind: "running", version: "0.0.18", step, app: 203 * MB, home: 677 * MB, have: 0, ...o });

test("the steps of an update that runs: the app's own, with the home's when it takes it over, the switch and the restart blocking; the home's takeover alone; none otherwise", () => {
  const cases: [Program, string | undefined, boolean?][] = [
    [program(), undefined],
    [program({ kind: "none" }), undefined],
    [program({ kind: "ready", version: "0.0.18", app: 1, home: 1 }), undefined],
    [program({ kind: "failed", code: "home" }), undefined],
    [program(app("fetch")), "app: app* 203, check, home 677, switch!, restart!"],
    [program(app("place")), "app: app+ 203, check*, home 677, switch!, restart!"],
    [program(app("fetch", { home: 0 })), "app: app* 203, check, restart!"],
    [program(app("fetch", { app: 0, home: 0 })), "app: app*, check, restart!"],
    [program(app("home", { stage: "copy" })), "app: app+ 203, check+, home* 677, switch!, restart!"],
    [program(app("home", { stage: "fetch" })), "app: app+ 203, check+, home* 677, switch!, restart!"],
    [program(app("home", { stage: "unpack" })), "app: app+ 203, check+, home+ 677, switch*!, restart!"],
    [program({ kind: "done", version: "0.0.18" }), "app: app+, check+, home+, switch+!, restart*!"],
    [program({ kind: "done", version: "0.0.18" }), "app: app+, check+, restart*!", false],
    [program({ kind: "none" }, { kind: "none" }), undefined],
    [program({ kind: "none" }, { kind: "running", stage: "copy" }), "home: home*, switch!"],
    [program({ kind: "none" }, { kind: "running", stage: "fetch", fetched: 1, download: 900 * MB }), "home: home* 900, switch!"],
    [program({ kind: "none" }, { kind: "running", stage: "unpack" }), "home: home+, switch*!"],
    [program({ kind: "none" }, { kind: "failed", stage: "unpack" }), undefined],
  ];
  for (const [p, steps, home] of cases) assert.equal(at(p, home), steps, JSON.stringify(p));
  assert.equal(updating(program(app("home", { stage: "unpack" })))!.blocking, true);
  assert.equal(updating(program(app("home", { stage: "fetch" })))!.blocking, false);
});

test("a bar per step of the background part: the dmg's bytes, then the home's downloads together, in whole percents; none before a size is known", () => {
  const cases: [Program, number | undefined][] = [
    [program(app("fetch", { app: 0, home: 0 })), undefined],
    [program(app("fetch", { have: 0 })), 0],
    [program(app("fetch", { have: 101.5 * MB })), 50],
    [program(app("check", { have: 203 * MB })), 100],
    [program(app("home", { stage: "fetch", have: 0 })), 0],
    [program(app("home", { stage: "fetch", have: 676.9 * MB })), 99],
    [program(app("home", { stage: "fetch", have: 990 * MB })), 100],
    [program({ kind: "none" }, { kind: "running", stage: "fetch", fetched: 450 * MB, download: 900 * MB }), 50],
    [program(app("home", { stage: "fetch", home: 0, have: 120 * MB })), undefined],
  ];
  for (const [p, want] of cases) assert.equal(percent(updating(p)!), want, JSON.stringify(p));
  const home = (run: Seen["run"]) => {
    const v = updateView({ program: undefined, inApp: false, here: false, asked: false, finishing: false, home: true, newer: "0.0.18", run });
    return v?.kind === "down" ? [percent(v.run), v.run.now.bytes] : v?.kind;
  };
  assert.deepEqual(home({ version: "0.0.18", stage: "fetch" }), [undefined, undefined], "a home's own update, before it knows its size");
  assert.deepEqual(home({ version: "0.0.18", stage: "fetch", download: 900 * MB, fetched: 450 * MB }), [50, 900 * MB], "then its downloads together, as it says");

  let floor: ProgressFloor | undefined;
  const step = (p: Program) => {
    const held = holdProgress(updating(p)!, floor);
    floor = held.floor;
    return percent(held.run);
  };
  assert.equal(step(program(app("fetch", { app: 20 * MB, have: 10 * MB }))), 50);
  assert.equal(step(program(app("fetch", { app: 200 * MB, have: 0 }))), 50, "falling back to the whole dmg never jumps back");
  assert.equal(step(program(app("fetch", { app: 200 * MB, have: 150 * MB }))), 75);
  assert.equal(step(program(app("home", { stage: "fetch", home: 0, have: 0 }))), undefined, "the next step starts indeterminate");
  assert.equal(step(program(app("home", { stage: "fetch", home: 1_000 * MB, have: 400 * MB }))), 40);
  assert.equal(step(program(app("home", { stage: "fetch", home: 1_400 * MB, have: 400 * MB }))), 40, "a retry with a larger total never jumps back");
  assert.equal(step(program(app("home", { stage: "fetch", home: 1_400 * MB, have: 700 * MB }))), 50);
});

const seen = (o: Partial<Seen>): Seen => ({ program: undefined, inApp: false, here: false, asked: false, finishing: false, home: true, ...o });
const kind = (o: Partial<Seen>) => {
  const v = updateView(seen(o));
  if (!v) return undefined;
  if (v.kind === "offer") return `offer ${v.how} ${v.version}${v.quiet ? " quiet" : ""}${v.urgent ? " urgent" : ""}${v.byHand ? " by hand" : ""}${v.behind ? " behind" : ""}`;
  if (v.kind === "ready" || v.kind === "failed") return `${v.kind} ${v.version}${v.quiet ? " quiet" : ""}${v.urgent ? " urgent" : ""}`;
  if (v.kind === "back") return `back ${v.version}${v.failed ? " failed" : ""}`;
  if (v.kind === "down" || v.kind === "cover") return `${v.kind} ${v.run.what} ${v.run.now.id}`;
  if (v.kind === "cover failed") return `cover failed ${v.version} at ${v.run.now.id}`;
  return `${v.kind} ${v.version}`;
};

test("what shows, by how the update stands and how the home updates: an offer, how far, ready, a failure, the cover, done; Later keeps it quiet for that state only", () => {
  const mac = { inApp: true, here: true, newer: "0.0.18" };
  const cases: [Partial<Seen>, string | undefined][] = [
    [{}, undefined],
    [{ newer: "0.0.18" }, "offer home 0.0.18"],
    [{ newer: "0.0.18", later: laterKey("offer", "0.0.18") }, "offer home 0.0.18 quiet"],
    [{ newer: "0.0.19", later: laterKey("offer", "0.0.18") }, "offer home 0.0.19"],
    [{ newer: "0.0.18", urgent: true, later: laterKey("offer", "0.0.18") }, "offer home 0.0.18 urgent"],
    [{ newer: "0.0.18", urgent: true, restoredFrom: "0.0.18", later: laterKey("offer", "0.0.18") }, "offer home 0.0.18 quiet"],
    [{ newer: "0.0.18", asked: true }, "down home home"],
    [{ newer: "0.0.18", run: { version: "0.0.18", stage: "fetch" } }, "down home home"],
    [{ newer: "0.0.18", run: { version: "0.0.18", stage: "switch" } }, "cover home switch"],
    [{ newer: "0.0.18", run: { version: "0.0.18", stage: "switch", failed: "It did not start." } }, "failed 0.0.18"],
    [{ run: { version: "0.0.18", stage: "fetch", failed: "No network." }, later: laterKey("failed", "0.0.18") }, "failed 0.0.18 quiet"],
    [{ newer: "0.0.18", run: { version: "0.0.18", stage: "switch", failed: "It went back by itself.", wentBack: true } }, "failed 0.0.18"],
    [{ newer: "0.0.18", going: { version: "0.0.16", failed: false } }, "back 0.0.16"],
    [{ checking: "0.0.18" }, "checking 0.0.18"],
    [{ checking: "0.0.18", updatedTo: "0.0.18" }, "checking 0.0.18"],
    [{ ...{ inApp: true, here: true, newer: "0.0.18" }, checking: "0.0.18", program: program({ kind: "none" }) }, "offer app 0.0.18"],
    [{ going: { version: "0.0.16", failed: true } }, "back 0.0.16 failed"],
    [{ ...mac }, undefined],
    [{ ...mac, program: program({ kind: "none" }) }, "offer app 0.0.18"],
    [{ ...mac, program: program({ kind: "none" }), later: "0.0.18" }, "offer app 0.0.18", ],
    [{ ...mac, program: program({ kind: "none" }), asked: true }, "down app app"],
    [{ ...mac, program: { ...program({ kind: "none" }), app: { version: "0.0.17", byHand: true, state: { kind: "none" } } } }, "offer app 0.0.18 by hand"],
    [{ ...mac, program: program(app("fetch")) }, "down app app"],
    [{ ...mac, program: program(app("home", { stage: "fetch" })) }, "down app home"],
    [{ ...mac, program: program({ kind: "ready", version: "0.0.18", app: 1, home: 1 }) }, "ready 0.0.18"],
    [{ ...mac, program: program({ kind: "ready", version: "0.0.18", app: 1, home: 1 }), later: laterKey("offer", "0.0.18") }, "ready 0.0.18"],
    [{ ...mac, program: program({ kind: "ready", version: "0.0.18", app: 1, home: 1 }), later: laterKey("ready", "0.0.18") }, "ready 0.0.18 quiet"],
    [{ ...mac, program: program({ kind: "ready", version: "0.0.18", app: 1, home: 1 }), finishing: true }, "cover app switch"],
    [{ ...mac, program: program({ kind: "ready", version: "0.0.18", app: 1, home: 0 }), finishing: true, home: false }, "cover app restart"],
    [{ ...mac, program: program(app("home", { stage: "unpack" })) }, "cover app switch"],
    [{ ...mac, program: program({ kind: "done", version: "0.0.18" }) }, "cover app restart"],
    [{ ...mac, program: program({ kind: "failed", version: "0.0.18", code: "fetch" }) }, "failed 0.0.18"],
    [{ ...mac, program: program({ kind: "failed", version: "0.0.18", code: "fetch" }), later: laterKey("failed", "0.0.18") }, "failed 0.0.18 quiet"],
    [{ ...mac, appUrgent: true, program: program({ kind: "ready", version: "0.0.18", app: 1, home: 1 }), later: laterKey("ready", "0.0.18") }, "ready 0.0.18 urgent"],
    [{ ...mac, program: program({ kind: "failed", version: "0.0.18", code: "home" }), switchFailed: updating(program(app("home", { stage: "unpack" }))) }, "cover failed 0.0.18 at switch"],
    [{ ...mac, newer: undefined, program: program({ kind: "failed", version: "0.0.18", code: "home" }) }, "failed 0.0.18"],
    [{ inApp: true, here: false, program: program({ kind: "none" }, undefined, "0.0.19") }, "offer app 0.0.19"],
    [{ inApp: true, here: false, newer: "0.0.18", program: program({ kind: "none" }) }, "offer home 0.0.18"],
    [{ ...mac, program: program({ kind: "none" }, { kind: "none" }) }, "offer app 0.0.18"],
    [{ ...mac, program: program({ kind: "none" }, { kind: "running", stage: "copy" }) }, "down home home"],
    [{ ...mac, program: program({ kind: "none" }, { kind: "running", stage: "unpack" }) }, "cover home switch"],
    [{ ...mac, program: program({ kind: "none" }, { kind: "failed", stage: "fetch" }) }, "failed 0.0.18"],
    [{ ...mac, newer: undefined, program: program({ kind: "none" }), updatedTo: "0.0.17" }, "done 0.0.17"],
    [{ ...mac, newer: "0.0.19", program: program({ kind: "none" }), updatedTo: "0.0.17" }, "offer app 0.0.19"],
  ];
  for (const [o, want] of cases) assert.equal(kind(o), want, JSON.stringify(o));
  const ids = (o: Partial<Seen>) => {
    const v = updateView(seen(o));
    return v?.kind === "down" ? v.run.steps.map((s) => s.id) : v?.kind;
  };
  assert.deepEqual(ids({ ...mac, program: program({ kind: "none" }), asked: true }), ["app", "check", "home", "switch", "restart"], "asked on a home with a newer release shows the home steps right away");
  assert.deepEqual(ids({ ...mac, program: program(app("fetch", { app: 0, home: 0 })) }), ["app", "check", "home", "switch", "restart"], "first running read before home size is known keeps the home steps");
  assert.deepEqual(ids({ inApp: true, here: false, program: program({ kind: "none" }, undefined, "0.0.18"), asked: true }), ["app", "check", "restart"], "app-only update elsewhere keeps app-only steps");
  assert.deepEqual(ids({ inApp: true, here: true, program: program({ kind: "none" }, undefined, "0.0.18"), asked: true }), ["app", "check", "restart"], "home already current keeps app-only steps");
});

test("a failed download or switch shows until a newer release is out; then that one is offered", () => {
  const cases: [Partial<Seen>, string | undefined][] = [
    [{ newer: "0.0.18", run: { version: "0.0.18", stage: "fetch", failed: "No network." } }, "failed 0.0.18"],
    [{ newer: "0.0.18", run: { version: "0.0.18", stage: "switch", failed: "It did not start." } }, "failed 0.0.18"],
    [{ run: { version: "0.0.18", stage: "switch", failed: "It did not start." } }, "failed 0.0.18"],
    [{ newer: "0.0.19", run: { version: "0.0.18", stage: "fetch", failed: "No network." } }, "offer home 0.0.19"],
    [{ newer: "0.0.19", run: { version: "0.0.18", stage: "switch", failed: "It did not start." }, later: laterKey("failed", "0.0.18") }, "offer home 0.0.19"],
  ];
  for (const [o, want] of cases) assert.equal(kind(o), want, JSON.stringify(o));
});

test("a home that went back by itself after its switch returned says so, not that it could not switch", () => {
  const code = (run: Seen["run"]) => {
    const v = updateView(seen({ newer: "0.0.18", run }));
    return v?.kind === "failed" ? v.stands.code : undefined;
  };
  assert.equal(code({ version: "0.0.18", stage: "switch", failed: "It went back by itself.", wentBack: true }), "went back");
  assert.equal(code({ version: "0.0.18", stage: "switch", failed: "It did not start." }), "home");
  const inApp = updateView(seen({ inApp: true, here: true, newer: "0.0.18", program: program({ kind: "none" }, { kind: "none" }), run: { version: "0.0.18", stage: "switch", failed: "It went back by itself.", wentBack: true } }));
  assert.deepEqual(inApp?.kind === "failed" && inApp.stands.code, "went back", "the app's own release for this computer waits, the card shows");
});

test("a home that went back from a release says so until a newer one is out; then that one is offered as any, urgent or quiet by its own Later", () => {
  const wentBack = { version: "0.0.18", stage: "switch" as const, failed: "It went back by itself.", wentBack: true };
  const mac = { inApp: true, here: true };
  const cases: [Partial<Seen>, string | undefined][] = [
    [{ newer: "0.0.18", run: wentBack }, "failed 0.0.18"],
    [{ newer: "0.0.18", run: wentBack, later: laterKey("failed", "0.0.18") }, "failed 0.0.18 quiet"],
    [{ newer: "0.0.19", run: wentBack }, "offer home 0.0.19"],
    [{ newer: "0.0.19", urgent: true, restoredFrom: "0.0.18", run: wentBack, later: laterKey("failed", "0.0.18") }, "offer home 0.0.19 urgent"],
    [{ newer: "0.0.19", urgent: true, restoredFrom: "0.0.18", run: wentBack, later: laterKey("offer", "0.0.19") }, "offer home 0.0.19 urgent"],
    [{ newer: "0.0.19", run: wentBack, later: laterKey("offer", "0.0.19") }, "offer home 0.0.19 quiet"],
    [{ ...mac, newer: "0.0.18", run: wentBack, program: program({ kind: "none" }, undefined, "0.0.18") }, "failed 0.0.18"],
    [{ ...mac, newer: "0.0.19", run: wentBack, program: program({ kind: "none" }, undefined, "0.0.19") }, "offer app 0.0.19"],
    [{ ...mac, newer: "0.0.19", appUrgent: true, run: wentBack, program: program({ kind: "none" }, undefined, "0.0.19") }, "offer app 0.0.19 urgent"],
    [{ ...mac, newer: "0.0.19", run: wentBack, program: program(app("fetch", { version: "0.0.19" })) }, "down app app"],
    [{ ...mac, newer: "0.0.19", run: wentBack, program: program({ kind: "ready", version: "0.0.19", app: 1, home: 1 }) }, "ready 0.0.19"],
  ];
  for (const [o, want] of cases) assert.equal(kind(o), want, JSON.stringify(o));
});

test("a Mac whose app went ahead while its home went back: no takeover runs, so no spinner, and the app's newer release is offered", () => {
  const swapped: Program = { app: { version: "0.0.18", state: { kind: "none" } }, thisMac: { version: "0.0.18", state: { kind: "none" } } };
  const mac = { inApp: true, here: true, restoredFrom: "0.0.18" };
  assert.equal(updating(swapped), undefined);
  assert.equal(kind({ ...mac, newer: "0.0.18", program: swapped }), "offer home 0.0.18");
  assert.equal(kind({ ...mac, newer: "0.0.18", program: swapped, run: { version: "0.0.18", stage: "switch", failed: "It went back by itself.", wentBack: true } }), "failed 0.0.18");
  assert.equal(kind({ ...mac, newer: "0.0.19", program: { ...swapped, app: { ...swapped.app!, newest: "0.0.19" } } }), "offer app 0.0.19");
  assert.equal(kind({ ...mac, newer: "0.0.19", program: { ...swapped, app: { ...swapped.app!, newest: "0.0.19" } }, run: { version: "0.0.18", stage: "switch", failed: "It went back by itself.", wentBack: true } }), "offer app 0.0.19");
  const tookOver: Program = { ...swapped, thisMac: { version: "0.0.18", state: { kind: "done", stage: "pair" } } };
  assert.equal(kind({ ...mac, newer: "0.0.19", program: { ...tookOver, app: { ...tookOver.app!, newest: "0.0.19" } }, run: { version: "0.0.18", stage: "switch", failed: "It went back by itself.", wentBack: true } }), "offer app 0.0.19", "a takeover that ran before the home went back hides no newer release");
  assert.equal(kind({ ...mac, newer: "0.0.18", program: tookOver, run: { version: "0.0.18", stage: "switch", failed: "It went back by itself.", wentBack: true } }), "failed 0.0.18");
});

test("a failure in a title and one plain line by its code, in English and Dutch; a takeover's says it can be downloaded", () => {
  const cases: [Stands, boolean, string, string][] = [
    [{ kind: "failed", code: "fetch" }, false, "The download stopped · Check your internet connection, then try again.", "Het downloaden stopte · Controleer je internetverbinding en probeer het opnieuw."],
    [{ kind: "failed", code: "checks" }, false, "The update didn't work · The new version didn't pass the safety check. Your Canvas runs as before.", "Bijwerken lukte niet · De nieuwe versie kwam niet door de veiligheidscontrole. Your Canvas werkt zoals eerst."],
    [{ kind: "failed", code: "place", folder: "/Applications" }, false, "The update didn't work · The new version couldn't be saved in /Applications. Download it from yourcanvas.ai.", "Bijwerken lukte niet · De nieuwe versie kon niet in /Applications worden gezet. Download hem op yourcanvas.ai."],
    [{ kind: "failed", code: "home" }, false, "The update didn't work · Your home couldn't switch to the new version. Everything is as before.", "Bijwerken lukte niet · Your Canvas thuis kon niet overstappen op de nieuwe versie. Alles is zoals eerst."],
    [{ kind: "failed", code: "went back" }, false, "The update didn't work · The new version didn't run well, so your home went back to the version you had. Changes since the update are undone.", "Bijwerken lukte niet · De nieuwe versie liep niet goed, dus Your Canvas thuis ging terug naar de versie die je had. Wat je sinds de update veranderde, is teruggedraaid."],
    [{ kind: "failed", code: "other" }, false, "The update didn't work · You can download the new version from yourcanvas.ai.", "Bijwerken lukte niet · Je kunt de nieuwe versie downloaden op yourcanvas.ai."],
    [{ kind: "failed", stage: "unpack" }, true, "The update didn't work · You can download the new version from yourcanvas.ai.", "Bijwerken lukte niet · Je kunt de nieuwe versie downloaden op yourcanvas.ai."],
  ];
  for (const [s, takeover, en, nl] of cases) {
    for (const [lang, want] of [["en", en], ["nl", nl]] as const) {
      const f = failureWords(WORDS[lang], s, takeover);
      assert.equal(`${f.title} · ${f.why}`, want);
    }
  }
  assert.deepEqual([megabytes(4.24 * MB, "en"), megabytes(4.24 * MB, "nl"), megabytes(1_200 * MB, "en"), megabytes(1_200 * MB, "nl")], ["4.2", "4,2", "1,200", "1.200"]);
});

test("every word in both languages, none left empty", () => {
  assert.deepEqual(Object.keys(WORDS.nl).sort(), Object.keys(WORDS.en).sort());
  for (const lang of ["en", "nl"] as const) for (const [k, v] of Object.entries(WORDS[lang])) assert.ok(v.trim(), `${lang}.${k}`);
});

test("an app older than its home: its update is offered as urgent and behind, also after a Later; not for the release the home went back from", () => {
  const behind = { inApp: true, here: true, behind: true, program: program({ kind: "none" }, undefined, "0.0.18") };
  const cases: [Partial<Seen>, string | undefined][] = [
    [behind, "offer app 0.0.18 urgent behind"],
    [{ ...behind, later: laterKey("offer", "0.0.18") }, "offer app 0.0.18 urgent behind"],
    [{ ...behind, program: program({ kind: "ready", version: "0.0.18", app: 1, home: 0 }), later: laterKey("ready", "0.0.18") }, "ready 0.0.18 urgent"],
    [{ ...behind, program: program({ kind: "failed", version: "0.0.18", code: "fetch" }), later: laterKey("failed", "0.0.18") }, "failed 0.0.18 urgent"],
    [{ ...behind, restoredFrom: "0.0.18" }, "offer app 0.0.18 behind"],
    [{ ...behind, behind: false }, "offer app 0.0.18"],
  ];
  for (const [o, want] of cases) assert.equal(kind(o), want, JSON.stringify(o));
});

test("the words for an app older than its home, in English and Dutch, without a colon or semicolon", () => {
  for (const w of [WORDS.en, WORDS.nl]) for (const said of [w.behind, w.behindLead]) assert.doesNotMatch(said, /[:;]/);
  for (const lang of ["en", "nl"] as const) for (const n of [1, 12]) assert.doesNotMatch(IDEAS_WORDS[lang].list.behind(n), /[:;]/);
  assert.equal(IDEAS_WORDS.en.list.behind(12), "This app is older than your home. Update it to see 12 more widgets.");
  assert.equal(IDEAS_WORDS.nl.list.behind(12), "Deze app is ouder dan Your Canvas thuis. Werk hem bij om nog 12 widgets te zien.");
});
