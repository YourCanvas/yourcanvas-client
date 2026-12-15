// On native Wayland a window made with show: false often never gets ready-to-show (electron/electron#48859), so on
// Linux the end of its first load may show it too.
type Emitter = { once(event: string, listener: () => void): unknown };

export function onFirst(events: readonly (readonly [Emitter, string])[], then: () => void): void {
  let done = false;
  for (const [emitter, event] of events) emitter.once(event, () => {
    if (done) return;
    done = true;
    then();
  });
}
