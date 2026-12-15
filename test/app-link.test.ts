import assert from "node:assert/strict";
import { test } from "node:test";
import { appLinkOf, isAppLink } from "../src/lib/app-link.ts";

(globalThis as { window?: unknown }).window = new EventTarget();
const { onAppLink, startAppLinks } = await import("../src/page/mcp/app-link.ts");
startAppLinks();
const arrive = (link: unknown) => window.dispatchEvent(new CustomEvent("yourcanvas-app-link", { detail: link }));

test("a gallery link names one widget by its id, and nothing more", () => {
  assert.deepEqual(appLinkOf("yourcanvas://gallery/weather"), { kind: "gallery", widget: "weather" });
  assert.deepEqual(appLinkOf("yourcanvas://gallery/school-holidays"), { kind: "gallery", widget: "school-holidays" });
  assert.deepEqual(appLinkOf("yourcanvas://gallery/9"), { kind: "gallery", widget: "9" });
  assert.deepEqual(appLinkOf(`yourcanvas://gallery/a${"b".repeat(63)}`), { kind: "gallery", widget: `a${"b".repeat(63)}` });
  for (const bad of [
    `yourcanvas://gallery/a${"b".repeat(64)}`,
    "yourcanvas://gallery/",
    "yourcanvas://gallery",
    "yourcanvas://gallery/-weather",
    "yourcanvas://gallery/Weather",
    "yourcanvas://gallery/weather/",
    "yourcanvas://gallery/weather?x=1",
    "yourcanvas://gallery/weather#x",
    "yourcanvas://gallery/weather/more",
    "yourcanvas://gallery/we_ather",
    "yourcanvas://gallery/we%20ather",
    "yourcanvas://gallery/../settings",
    "yourcanvas://gallery/weather\n",
    "yourcanvas://GALLERY/weather",
    "yourcanvas://elsewhere/weather",
    "yourcanvas://oauth/weather",
    "https://yourcanvas.ai/gallery/weather",
    " yourcanvas://gallery/weather",
    undefined,
    42,
  ]) assert.equal(appLinkOf(bad), undefined, String(bad));
});

test("a sign-in's return link is taken as before, up to 4096 characters", () => {
  assert.deepEqual(appLinkOf("yourcanvas://oauth/return#code=x&state=y"), { kind: "oauth", link: "yourcanvas://oauth/return#code=x&state=y" });
  assert.equal(isAppLink("yourcanvas://oauth/return?code=x"), true);
  assert.equal(isAppLink("yourcanvas://oauth/return"), false);
  assert.equal(isAppLink("yourcanvas://oauth/returned#x"), false);
  assert.equal(isAppLink(`yourcanvas://oauth/return#${"x".repeat(4096)}`), false);
});

test("links that came before anyone takes them wait, each kind for its own taker", () => {
  arrive("yourcanvas://gallery/weather");
  arrive("yourcanvas://oauth/return#code=1&state=a");
  arrive("yourcanvas://gallery/not_an_id");
  const gallery: string[] = [];
  const oauth: string[] = [];
  const stopGallery = onAppLink("gallery", (l) => gallery.push(l.widget));
  assert.deepEqual(gallery, ["weather"], "the sign-in's link is not the gallery's");
  const stopOauth = onAppLink("oauth", (l) => oauth.push(l.link));
  assert.deepEqual(oauth, ["yourcanvas://oauth/return#code=1&state=a"]);
  stopGallery();
  stopOauth();
});

test("the same gallery link clicked again opens again; the same sign-in's return finishes once", () => {
  const gallery: string[] = [];
  const oauth: string[] = [];
  const stopGallery = onAppLink("gallery", (l) => gallery.push(l.widget));
  const stopOauth = onAppLink("oauth", (l) => oauth.push(l.link));
  arrive("yourcanvas://gallery/inbox");
  arrive("yourcanvas://gallery/inbox");
  arrive("yourcanvas://oauth/return#code=2&state=b");
  arrive("yourcanvas://oauth/return#code=2&state=b");
  arrive("yourcanvas://oauth/return#code=1&state=a");
  assert.deepEqual(gallery, ["inbox", "inbox"]);
  assert.deepEqual(oauth, ["yourcanvas://oauth/return#code=2&state=b"], "a return seen before is a repeat");
  stopGallery();
  stopOauth();
  arrive("yourcanvas://gallery/inbox");
  assert.deepEqual(gallery, ["inbox", "inbox"], "a taker that stopped hears no more");
  const later: string[] = [];
  onAppLink("gallery", (l) => later.push(l.widget))();
  assert.deepEqual(later, ["inbox"], "it waited for the next taker");
});
