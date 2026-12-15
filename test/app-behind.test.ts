import assert from "node:assert/strict";
import { test } from "node:test";
import { compareVersions } from "@yourcanvas/protocol/release";
import { appBehind } from "../src/lib/app-behind.ts";

test("an app is behind its home when the home's release is newer; not when as new, newer, or either is unknown", () => {
  const cases: [string | undefined, string | undefined, boolean][] = [
    ["0.0.63", "0.0.64", true],
    ["0.0.9", "0.0.10", true],
    ["0.0.64", "0.1.0", true],
    ["0.0.64-rc.1", "0.0.64", true],
    ["0.0.64-rc.1", "0.0.64-rc.2", true],
    ["0.0.64-rc.9", "0.0.64-rc.10", true],
    ["0.0.64-rc.2", "0.0.64-rc.1", false],
    ["0.0.64-rc.1", "0.0.64-rc.1", false],
    ["0.0.64", "0.0.64", false],
    ["0.0.65", "0.0.64", false],
    ["0.0.64", "0.0.64-rc.1", false],
    ["0.0.64", "0.0.0", false],
    [undefined, "0.0.64", false],
    ["0.0.63", undefined, false],
    ["0.0.63", "dev", false],
  ];
  for (const [app, home, behind] of cases) {
    assert.equal(appBehind(app, home), behind, `${app} on ${home}`);
    if (app && home && /^\d/.test(home)) assert.equal(compareVersions(app, home) < 0, behind, `the protocol's order for ${app} on ${home}`);
  }
});
