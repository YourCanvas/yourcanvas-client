import { BACKSPACE, phoneKeyboard } from "../../lib/typing.ts";

const WIDTH = 1280;
const HEIGHT = 900;

const STYLE = `
  .yce-view { position: relative; height: 100%; overflow: hidden; }
  .yce-view .sink { position: fixed; left: -10000px; top: 0; width: 1px; height: 1px; opacity: 0; }
  .yce-view .keys { position: absolute; left: 0; top: 0; width: 1px; height: 1px; padding: 0; border: 0; opacity: 0; font-size: 16px; pointer-events: none; }
  .yce-view .said { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; margin: 0; padding: 24px; text-align: center; }
  .stand-in-site { position: absolute; left: 0; top: 0; width: ${WIDTH}px; height: ${HEIGHT}px; transform-origin: 0 0; background: #f4f5f7; color-scheme: light;
    color: #1f2328; font: 400 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
  .stand-in-site[hidden], .yce-view [hidden] { display: none; }
  .stand-in-site header { display: flex; align-items: center; gap: 12px; height: 72px; padding: 0 48px; background: #fff; border-bottom: 1px solid #dde1e6; font-size: 19px; font-weight: 600; }
  .stand-in-site header i { width: 28px; height: 28px; border-radius: 7px; background: #59636e; }
  .stand-in-site main { width: 420px; margin: 96px auto 0; padding: 36px 40px; background: #fff; border: 1px solid #dde1e6; border-radius: 12px; }
  .stand-in-site h2 { margin: 0 0 6px; font-size: 28px; font-weight: 600; }
  .stand-in-site p { margin: 0 0 24px; color: #59636e; }
  .stand-in-site label { display: block; margin: 0 0 6px; font-size: 14px; font-weight: 600; }
  .stand-in-site input { box-sizing: border-box; width: 100%; height: 46px; margin: 0 0 18px; padding: 0 14px; border: 1px solid #b8bfc7; border-radius: 8px; background: #fff; color: #1f2328; font: inherit; }
  .stand-in-site input:focus { outline: 2px solid #1f2328; outline-offset: 1px; }
  .stand-in-site button { width: 100%; height: 48px; border: 0; border-radius: 8px; background: #1f2328; color: #fff; font: 600 16px system-ui, sans-serif; cursor: pointer; }
`;

export function openView(root, { socket, paste, pasteWithin = root, onChange = () => {} }) {
  if (!document.getElementById("yce-view-style")) {
    const style = Object.assign(document.createElement("style"), { id: "yce-view-style", textContent: STYLE });
    document.head.append(style);
  }
  root.replaceChildren();
  root.classList.add("yce-view");
  root.dataset.socket = socket;
  const signIn = (socket.split("?")[0] ?? "").split("/").pop() ?? "";
  const start = new URL(new URL(socket, location.href).searchParams.get("site") ?? "https://signin.example.com");

  const site = Object.assign(document.createElement("div"), { className: "stand-in-site", hidden: true });
  const said = Object.assign(document.createElement("p"), { className: "said", hidden: true });
  root.append(site, said);
  const fit = () => (site.style.transform = `scale(${root.clientWidth / WIDTH})`);
  const watch = new ResizeObserver(fit);
  watch.observe(root);

  let lastField = null;
  let ended = false;
  const tell = (detail) => dispatchEvent(new CustomEvent("yc-stand-in-site", { detail: { signIn, ...detail } }));

  const show = (host, https, html, more = {}) => {
    site.innerHTML = `<header><i aria-hidden="true"></i>Example</header><main>${html}</main>`;
    lastField = site.querySelector("input");
    for (const input of site.querySelectorAll("input")) input.addEventListener("focus", () => (lastField = input));
    tell({ host, https, ...more });
  };
  let name = "";
  const first = () => {
    show(start.host, start.protocol === "https:", `<h2>Sign in</h2><p>Use the name you have on this site.</p>
      <form><label for="si-name">Email or username</label><input id="si-name" autocomplete="off"><button>Next</button></form>`);
    site.querySelector("form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      name = (site.querySelector("#si-name")).value.trim();
      second();
    });
  };
  const second = () => {
    show("auth.example.net", true, `<h2>Enter your password</h2><p>${escape(name) || "Your account"}</p>
      <form><label for="si-pw">Password</label><input id="si-pw" type="password" autocomplete="off"><button>Sign in</button></form>`);
    site.querySelector("form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      show("www.example.com", true, `<h2>Welcome back</h2><p>You're signed in as ${escape(name)}.</p>`, { signedInAs: name });
    });
  };

  const connecting = setTimeout(() => {
    if (ended) return;
    site.hidden = false;
    fit();
    first();
    onChange({ state: "connected", width: WIDTH, height: HEIGHT });
    lastField?.focus();
  }, 700);

  const onType = (e) => {
    const text = (e).detail.text;
    if (!lastField || ended) return;
    lastField.value += text;
  };
  addEventListener("yc-stand-in-type", onType);

  const keys = phoneKeyboard(root, (keysym) => {
    if (!lastField || ended) return;
    if (keysym === BACKSPACE) lastField.value = lastField.value.slice(0, -1);
    else if (keysym === 0xff0d) lastField.form?.requestSubmit();
    else if (keysym === 0xff09) {
      const fields = [...site.querySelectorAll("input")];
      lastField = fields[fields.indexOf(lastField) + 1] ?? lastField;
    } else if ((keysym >= 0x20 && keysym < 0xff00) || keysym >>> 24 === 1) lastField.value += String.fromCodePoint(keysym & 0xffffff);
  });

  const sink = Object.assign(document.createElement("textarea"), { className: "sink", tabIndex: -1 });
  sink.setAttribute("aria-hidden", "true");
  root.append(sink);
  let waiting = false;
  const back = () => document.activeElement === keys.field || lastField?.focus();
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
  const onKeydown = (e) => {
    if (!paste || e.key.toLowerCase() !== "v" || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
    if (!pasteWithin.contains((e.target))) return;
    e.stopPropagation();
    waiting = true;
    sink.value = "";
    sink.focus();
  };
  document.addEventListener("keydown", onKeydown, true);
  sink.addEventListener("paste", async (e) => {
    e.preventDefault();
    waiting = false;
    await pasteText(e.clipboardData?.getData("text/plain") ?? "");
  });
  sink.addEventListener("keyup", () => setTimeout(() => {
    if (!waiting) return;
    waiting = false;
    nothing();
  }, 0));

  return {
    rfb: { addEventListener() {} },
    focus: () => lastField?.focus(),
    keyboard: () => keys.open(),
    paste: pasteText,
    say(text, problem = false) {
      ended = true;
      site.hidden = true;
      said.hidden = false;
      said.textContent = text;
      said.className = problem ? "said problem" : "said";
    },
    close() {
      ended = true;
      clearTimeout(connecting);
      watch.disconnect();
      removeEventListener("yc-stand-in-type", onType);
      document.removeEventListener("keydown", onKeydown, true);
      keys.close();
    },
  };
}

const escape = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
