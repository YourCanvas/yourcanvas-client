import assert from "node:assert/strict";
import { test } from "node:test";
import type { TaskSetting } from "@yourcanvas/protocol/widget/settings";
import { settingsChange } from "../src/page/settings-change.ts";

const parcels: Record<string, TaskSetting> = {
  senders: { kind: "list", label: "Senders", value: ["PostNL", "DHL"] },
  out: { kind: "list", label: "Leave out", value: [] },
  days: { kind: "number", label: "Days back", min: 1, max: 60, value: 7 },
  region: { kind: "choice", label: "Region", options: [{ value: "north", label: "North" }, { value: "central", label: "Central" }], value: "central" },
  unpaid: { kind: "toggle", label: "Only unpaid", value: true },
  kinds: { kind: "list", label: "Holidays", options: [{ value: "autumn", label: "Autumn" }, { value: "summer", label: "Summer" }], value: ["autumn"] },
  note: { kind: "text", label: "Note", value: "" },
};

test("a list: the items it adds and takes out, by their own words or their options' labels", () => {
  assert.deepEqual(settingsChange({ out: ["Coolblue"] }, parcels, "en"), [{ name: "out", label: "Leave out", kind: "list", added: ["Coolblue"], removed: [] }]);
  assert.deepEqual(settingsChange({ senders: ["PostNL", "DPD"] }, parcels, "en"), [{ name: "senders", label: "Senders", kind: "list", added: ["DPD"], removed: ["DHL"] }]);
  assert.deepEqual(settingsChange({ kinds: ["summer"] }, parcels, "nl"), [{ name: "kinds", label: "Holidays", kind: "list", added: ["Summer"], removed: ["Autumn"] }]);
  assert.deepEqual(settingsChange({ senders: ["PostNL", "DHL"] }, parcels, "en"), [{ name: "senders", label: "Senders", kind: "list", value: "PostNL, DHL" }]);
});

test("a choice by its option's label, a toggle as on or off, a number as it is, an empty text as empty, in English and Dutch", () => {
  const values = { region: "north", unpaid: false, days: 14, note: "" };
  assert.deepEqual(settingsChange(values, parcels, "en").map((r) => ["value" in r && r.value, r.label]),
    [["North", "Region"], ["Off", "Only unpaid"], ["14", "Days back"], ["Empty", "Note"]]);
  assert.deepEqual(settingsChange({ unpaid: true, note: " " }, parcels, "nl").map((r) => "value" in r && r.value), ["Aan", "Leeg"]);
  assert.equal(settingsChange({ days: 1500 }, parcels, "nl").map((r) => "value" in r && r.value)[0], "1.500");
});

test("a setting the task does not have, or a task not read: by its name, with the new value", () => {
  assert.deepEqual(settingsChange({ out: ["Coolblue", "bol"] }, undefined, "en"), [{ name: "out", label: "out", kind: null, value: "Coolblue, bol" }]);
  assert.deepEqual(settingsChange({ constructor: 3 }, parcels, "en"), [{ name: "constructor", label: "constructor", kind: null, value: "3" }]);
});
