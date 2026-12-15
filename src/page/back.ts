export function back(): boolean {
  const top = [...document.querySelectorAll<HTMLDialogElement>("dialog[open]")].at(-1);
  if (top?.classList.contains("yc-locked")) return false;
  const hash = location.hash;
  const open = document.querySelector(".pop, .tip, .cv-tiles.arranging") !== null;
  const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  (document.activeElement ?? document.body).dispatchEvent(escape);
  if (escape.defaultPrevented || location.hash !== hash) return true;
  if (top?.open) {
    if (top.dispatchEvent(new Event("cancel", { cancelable: true }))) top.close();
    return true;
  }
  return open;
}
