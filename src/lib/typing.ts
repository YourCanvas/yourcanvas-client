// A phone's own keyboard for a page shown as a display: a hidden field takes what the keyboard gives, and each key goes
// on as an X keysym. Text is read from the field's changes, as a phone's keyboard sends most keys without a key code.

const NAMED: Record<string, number> = {
  Backspace: 0xff08, Tab: 0xff09, Enter: 0xff0d, Delete: 0xffff,
  Home: 0xff50, ArrowLeft: 0xff51, ArrowUp: 0xff52, ArrowRight: 0xff53, ArrowDown: 0xff54, End: 0xff57,
};
export const BACKSPACE = NAMED.Backspace!;

// Latin-1 has keysyms of the same number; every other character its Unicode keysym.
export const keysymOf = (char: string): number => {
  const c = char.codePointAt(0)!;
  return (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) ? c : 0x01000000 | c;
};

// Some text stays in the field, so a keyboard has something for its Backspace to take.
const FILL = "_".repeat(100);

export function phoneKeyboard(within: HTMLElement, send: (keysym: number) => void): { field: HTMLInputElement; open(): void; close(): void } {
  // A password field: a phone's keyboard learns nothing from it, suggests and corrects nothing, and no other app's
  // keyboard runs in it on an iPhone.
  const field = Object.assign(document.createElement("input"), { type: "password", className: "keys", autocomplete: "off", spellcheck: false, enterKeyHint: "enter" });
  field.setAttribute("autocapitalize", "none");
  field.setAttribute("autocorrect", "off");
  field.setAttribute("aria-hidden", "true");
  field.tabIndex = -1;
  within.append(field);
  let last = "";
  const reset = () => {
    field.value = last = FILL;
    field.setSelectionRange(FILL.length, FILL.length);
  };

  const onInput = () => {
    const before = Array.from(last), now = Array.from(field.value);
    let same = 0;
    while (same < Math.min(before.length, now.length) && before[same] === now[same]) same++;
    for (let i = same; i < before.length; i++) send(BACKSPACE);
    for (const char of now.slice(same)) send(keysymOf(char));
    if (now.length > 0 && now.length < 2 * FILL.length) return void (last = field.value);
    reset();
    // An Android keyboard notices the new text only once the field is focused again.
    if (now.length === 0) {
      field.blur();
      setTimeout(() => field.focus({ preventScroll: true }), 0);
    }
  };
  const onKeydown = (e: KeyboardEvent) => {
    const keysym = NAMED[e.key];
    if (keysym === undefined || e.isComposing || e.keyCode === 229 || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    e.stopPropagation();
    send(keysym);
  };
  field.addEventListener("input", onInput);
  field.addEventListener("keydown", onKeydown);

  return {
    field,
    // Blurred first: a keyboard put away with the field still focused comes back only on a new focus.
    open() {
      field.blur();
      reset();
      field.focus({ preventScroll: true });
    },
    close() {
      field.removeEventListener("input", onInput);
      field.removeEventListener("keydown", onKeydown);
      field.remove();
    },
  };
}
