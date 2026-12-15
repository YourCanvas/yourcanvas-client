import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

test("the installed @yourcanvas/protocol matches the public release archive pinned in package.json", () => {
  const pin: string = read("../package.json").dependencies["@yourcanvas/protocol"];
  const installed: string = read("../node_modules/@yourcanvas/protocol/package.json").version;
  assert.match(installed, /^\d+\.\d+\.\d+$/);
  assert.equal(pin, `https://github.com/YourCanvas/yourcanvas-protocol/releases/download/v${installed}/yourcanvas-protocol-${installed}.tgz`);
});
