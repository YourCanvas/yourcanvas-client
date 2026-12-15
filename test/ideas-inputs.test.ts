import assert from "node:assert/strict";
import { test } from "node:test";
import { answerValue, inputOf, settingsOf, type WidgetFile } from "../src/page/ideas/widgets.ts";

const certificates = {
  format: 7, id: "certificate-expiry", steps: [{ id: "reads", source: "certificates", operation: "certificates.list", input: { domain: { $item: "value" }, limit: 5 }, each: { $setting: "sites", limit: 10 } }],
  settings: { sites: { kind: "list", label: "Sites", max: 10 } },
} as unknown as WidgetFile;
const status = {
  format: 7, id: "status", asks: { page: { kind: "address", label: "Page", sample: { value: "https://status.example.com" } } },
  steps: [{ id: "now", source: "status-page", operation: "status.now", settings: { page: { $ask: "page", field: "origin" } } }],
} as unknown as WidgetFile;

test("a read once per text of a list setting is tried with that text", () => {
  const step = certificates.steps[0] as Parameters<typeof inputOf>[0];
  assert.deepEqual(inputOf(step, {}, { sites: ["fietsfabriek.com"] }, "fietsfabriek.com"), { domain: "fietsfabriek.com", limit: 5 });
});

test("an address asked for its origin: the site's own address, whatever page of it was pasted", () => {
  for (const pasted of ["https://status.example.com/history/", "https://status.example.com/", "https://status.example.com"]) {
    assert.equal(answerValue("address", pasted, "origin"), "https://status.example.com", pasted);
    assert.deepEqual(settingsOf(status, { page: pasted }, "status-page"), { page: "https://status.example.com" });
  }
  assert.equal(answerValue("address", "https://status.example.com/history/", undefined), "https://status.example.com/history/", "the whole address when it asks for it");
});
