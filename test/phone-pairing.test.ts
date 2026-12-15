import assert from "node:assert/strict";
import { test } from "node:test";
import jsQRModule from "jsqr";
import type { Place } from "../src/lib/connect.ts";
import { unreachable, FrontDoorError } from "../src/lib/errors.ts";
import { qrModules } from "../src/lib/qr.ts";
import { troubleOf } from "../src/page/intro/camera.ts";
import { nextStep } from "../src/page/intro/order.ts";
import { deviceName, isPairingLink } from "../src/page/intro/phone.ts";
import { WORDS } from "../src/page/intro/words.ts";

/** jsQR is CommonJS: its `module.exports` is the function, which its types call `default`. */
const jsQR = jsQRModule as unknown as typeof jsQRModule.default;

const LINK = `https://192.168.1.20:7443/#code=KX7PM-R4TQW-9HNVB-2CJ8D&certificate=${"3f9a0c4e".repeat(8)}`;
const place = (o: Partial<Place>): Place => ({ where: "browser", load: async () => undefined, pair: async () => { throw new Error("no"); }, forget: async () => {}, ...o });

test("a scanned code goes on only when it is a pairing link: a site's address, a code without its certificate and plain words do not", () => {
  assert.equal(isPairingLink(LINK), true);
  assert.equal(isPairingLink(`  ${LINK}\n`), true, "as a scanner may give it, with space around");
  assert.equal(isPairingLink("https://example.com/menu"), false);
  assert.equal(isPairingLink("https://192.168.1.20:7443/#code=KX7PM"), false);
  assert.equal(isPairingLink("WIFI:S:home;T:WPA;P:secret;;"), false);
});

test("a new device's name: the app's, the phone's own kind in the phone app, else a browser's; in Dutch too", () => {
  const phone = place({ phone: true });
  assert.equal(deviceName(WORDS.en, place({ where: "program" })), "This app");
  assert.equal(deviceName(WORDS.en, place({}), "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X)"), "This browser", "a phone's browser is a browser");
  assert.equal(deviceName(WORDS.en, phone, "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X)"), "iPhone");
  assert.equal(deviceName(WORDS.en, phone, "Mozilla/5.0 (iPad; CPU OS 26_1 like Mac OS X)"), "iPad");
  // WKWebView on iPadOS gives a Mac's user agent; the phone app runs on no Mac, so that is an iPad.
  assert.equal(deviceName(WORDS.en, phone, "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)"), "iPad");
  assert.equal(deviceName(WORDS.en, phone, "Mozilla/5.0 (Linux; Android 16; K) Chrome/145.0 Mobile"), "Android phone");
  assert.equal(deviceName(WORDS.nl, phone, "Mozilla/5.0 (Linux; Android 16; K) Chrome/145.0 Mobile"), "Android-telefoon");
});

test("a camera that cannot look: refused by the person or the phone, none there, or one that did not start", () => {
  assert.equal(troubleOf(new DOMException("Permission denied", "NotAllowedError")), "denied");
  assert.equal(troubleOf(new DOMException("Insecure", "SecurityError")), "denied");
  assert.equal(troubleOf(new DOMException("No device", "NotFoundError")), "none");
  assert.equal(troubleOf(new DOMException("In use", "NotReadableError")), "failed");
  assert.equal(troubleOf(new Error("odd")), "failed");
});

test("the camera's step goes on to pairing", () => {
  assert.equal(nextStep("scan", { paired: false, firstCanvas: false }), "#/welcome/pair");
});

test("no answer at all is a home out of reach; a refusal is not", () => {
  assert.equal(unreachable(new FrontDoorError("The front door cannot be reached.", 0)), true);
  assert.equal(unreachable(new FrontDoorError("Not let in.", 401)), false);
  assert.equal(unreachable(new TypeError("Failed to fetch")), false);
});

test("the phone's words name the place of the code in Home & devices, in both languages", () => {
  assert.equal(WORDS.en.welcome.phone.where[2], "Settings › Home & devices › Add a device");
  assert.equal(WORDS.en.scan.where[1], WORDS.en.welcome.phone.where[2]);
  assert.equal(WORDS.nl.welcome.phone.where[2], "Instellingen › Thuis en apparaten › Apparaat toevoegen");
  assert.equal(WORDS.nl.scan.notOursWhere[1], WORDS.nl.welcome.phone.where[2]);
});

test("the QR code holds exactly the pairing link: jsQR, the phone page's own decoder, reads it back", () => {
  for (const link of [LINK, `${LINK}&connect=k3x9q2.connect.yourcanvas.ai:9443&connectKey=${"ab".repeat(32)}`]) {
    const modules = qrModules(link);
    const scale = 6, quiet = 4, size = (modules.length + 2 * quiet) * scale;
    const data = new Uint8ClampedArray(size * size * 4).fill(255);
    modules.forEach((row, r) => row.forEach((dark, c) => {
      if (!dark) return;
      for (let y = 0; y < scale; y++) for (let x = 0; x < scale; x++) {
        const i = (((r + quiet) * scale + y) * size + (c + quiet) * scale + x) * 4;
        data[i] = data[i + 1] = data[i + 2] = 0;
      }
    }));
    assert.equal(jsQR(data, size, size)?.data, link);
  }
});
