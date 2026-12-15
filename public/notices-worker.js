// Shows the page's notices on a phone's browser, which has no notices from a page itself. A tap focuses the page and
// opens the notice's place there, or opens the client at it.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const place = event.notification.data?.place;
  if (typeof place !== "string" || !place.startsWith("#/")) return;
  event.waitUntil((async () => {
    const pages = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const page = pages.find((p) => p.focused) ?? pages[0];
    if (!page) return self.clients.openWindow(`/${place}`);
    await page.focus();
    page.postMessage({ place });
  })());
});
