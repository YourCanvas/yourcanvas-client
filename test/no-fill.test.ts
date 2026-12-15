import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { NO_FILL, NO_FILL_CODE, NO_FILL_SECRET } from "../src/lib/no-fill.ts";

test("a password manager is told to leave a key, an app's client id and secret, and a sign-in code alone", () => {
  for (const props of [NO_FILL, NO_FILL_CODE, NO_FILL_SECRET]) assert.equal(props["data-lpignore"], "true");
  assert.equal(NO_FILL_SECRET.autoComplete, "off", "never new-password, which invites the browser to generate and save one");
  assert.equal(NO_FILL_CODE.autoComplete, "one-time-code");
  for (const file of ["src/page/mcp/Servers.tsx", "src/page/assistant/OpenCode.tsx"]) {
    const text = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(text, /autoComplete="off"/, `${file} names the managers' own opt-outs, not only autocomplete off`);
    for (const input of text.match(/<input [^]*?\/>/g) ?? []) {
      if (/type="(password|text)"|className="yc-input/.test(input) && !/type="(checkbox|radio)"/.test(input)) assert.match(input, /\{\.\.\.NO_FILL/, `${file}: ${input.slice(0, 80)}`);
    }
  }
});
