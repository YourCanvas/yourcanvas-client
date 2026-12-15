import assert from "node:assert/strict";
import { test } from "node:test";
import { checkoutRefusal } from "../src/desktop/checkout-homes.ts";

test("from a checkout the desktop app starts only on homes of its own", () => {
  assert.equal(checkoutRefusal(false, {}), "From a checkout, give --home, --supervisor-home, and --runtime-home with folders of your own, so the installed app's homes stay untouched.");
  assert.match(checkoutRefusal(false, { home: "/h", runtimeHome: "/t" })!, /give --supervisor-home with/);
  assert.match(checkoutRefusal(false, { home: "/h", supervisorHome: "/s" })!, /give --runtime-home with/);
  assert.equal(checkoutRefusal(false, { home: "/h", supervisorHome: "/s", runtimeHome: "/t" }), undefined);
  assert.equal(checkoutRefusal(true, {}), undefined, "the packed app uses the default homes");
});
