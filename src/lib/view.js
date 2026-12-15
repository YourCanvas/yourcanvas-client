import RFB from "@novnc/novnc";
import { phoneKeyboard } from "./typing.ts";

const STYLE = `
  .yce-view { display: flex; flex-direction: column; height: 100%; min-height: 0; }
  .yce-view .screen { flex: 1; min-height: 0; }
  .yce-view .sink { position: fixed; left: -10000px; top: 0; width: 1px; height: 1px; opacity: 0; }
  .yce-view .keys { position: absolute; left: 0; top: 0; width: 1px; height: 1px; padding: 0; border: 0; opacity: 0; font-size: 16px; pointer-events: none; }
  .yce-view .said { flex: 1; display: flex; align-items: center; justify-content: center; margin: 0; padding: 24px; text-align: center; }
  .yce-view [hidden] { display: none; }
`;

function element(tag, props = {}) {
  return Object.assign(document.createElement(tag), props);
}

export function openView(root, { socket, paste, pasteWithin = root, onChange = () => {} }) {
  if (!document.getElementById("yce-view-style")) document.head.append(Object.assign(element("style", { id: "yce-view-style" }), { textContent: STYLE }));
  root.replaceChildren();
  root.classList.add("yce-view");
  const screen = element("div", { className: "screen" });
  const said = element("p", { className: "said", hidden: true });
  root.append(screen, said);

  const url = new URL(socket, location.href);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  const rfb = new RFB(screen, url.href, { wsProtocols: ["binary"] });
  rfb.scaleViewport = true;
  rfb.focusOnClick = true;
  let ended = false;
  const stops = [];

  const say = (text, problem = false) => {
    ended = true;
    screen.hidden = true;
    said.hidden = false;
    said.textContent = text;
    said.className = problem ? "said problem" : "said";
  };

  rfb.addEventListener("connect", () => {
    // noVNC sizes its canvas to the display before it says it is connected.
    const canvas = screen.querySelector("canvas");
    onChange({ state: "connected", width: canvas?.width ?? 0, height: canvas?.height ?? 0 });
    rfb.focus();
  });
  rfb.addEventListener("disconnect", () => ended || onChange({ state: "closed" }));
  rfb.addEventListener("desktopname", (e) => (root.dataset.desktop = e.detail.name));

  const keys = phoneKeyboard(root, (keysym) => rfb.sendKey(keysym, ""));
  // A tap on the display while the keyboard is up goes to the page and keeps the keyboard.
  keys.field.addEventListener("focus", () => (rfb.focusOnClick = false));
  keys.field.addEventListener("blur", () => (rfb.focusOnClick = true));
  stops.push(() => keys.close());
  const back = () => document.activeElement === keys.field || rfb.focus();
  const nothing = () => {
    onChange({ problem: "nothing to paste" });
    back();
  };
  const pasteText = async (text) => {
    if (!text) return nothing();
    try {
      await paste?.(text);
    } catch (error) {
      onChange({ problem: "paste failed", error });
    } finally {
      back();
    }
  };

  if (paste) {
    // A paste never goes through a clipboard of the display (the server takes none): Cmd+V or Ctrl+V moves the focus
    // to a hidden field just before the browser pastes. noVNC never sees that V.
    const sink = element("textarea", { className: "sink", tabIndex: -1, ariaHidden: "true" });
    root.append(sink);
    let waiting = false;
    const onKeydown = (e) => {
      if (e.key.toLowerCase() !== "v" || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
      const target = (e.target);
      if (!pasteWithin.contains(target) && target !== document.body && target !== document.documentElement) return;
      e.stopPropagation();
      // The Cmd or Ctrl of this V is held on the display, and its key-up will go to the hidden field: noVNC lets go
      // of every key it holds, as when the window loses focus.
      window.dispatchEvent(new Event("blur"));
      waiting = true;
      sink.value = "";
      sink.focus();
    };
    document.addEventListener("keydown", onKeydown, true);
    stops.push(() => document.removeEventListener("keydown", onKeydown, true));
    sink.addEventListener("paste", async (e) => {
      e.preventDefault();
      waiting = false;
      sink.value = "";
      await pasteText(e.clipboardData?.getData("text/plain") ?? "");
    });
    sink.addEventListener("keyup", () => setTimeout(() => {
      if (!waiting) return;
      waiting = false;
      nothing();
    }, 0));
  }

  return {
    rfb,
    focus: () => rfb.focus(),
    keyboard: () => keys.open(),
    paste: pasteText,
    say,
    close() {
      ended = true;
      for (const stop of stops) stop();
      rfb.disconnect();
    },
  };
}
