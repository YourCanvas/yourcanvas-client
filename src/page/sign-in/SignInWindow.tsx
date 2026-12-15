import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { openSignIn, type OpenSignIn, type ViewChange } from "../../lib/sign-in.ts";
import type { Account, SignIn } from "@yourcanvas/protocol/contracts/connection-engine";
import type { NewAccount } from "../../lib/types.ts";
import { BtnLabel } from "../intro/parts.tsx";
import { useLanguage } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { useLive } from "../live.tsx";
import { LOGO } from "../shell/icons.ts";
import { usePhoneBars } from "../shell/look.ts";
import { message } from "../words.ts";
import { stripOf, windowSize, type Field } from "./window.ts";
import { SIGN_IN_WORDS } from "./words.ts";
import "../styles/sign-in.css";

const NOTE_MS = 4000;
const TOUCH = "(hover: none)";
const keepFocus = (e: { preventDefault(): void }) => e.preventDefault();
const LEAVE_MS = 260;
const RUNNING: SignIn["state"][] = ["open", "checking"];

function newest(mine: SignIn | undefined, told: SignIn | undefined): SignIn | undefined {
  if (!mine || told?.id !== mine.id) return mine;
  return !RUNNING.includes(mine.state) && RUNNING.includes(told.state) ? mine : told;
}

export function SignInWindow({ account, onClose }: { account: Account | NewAccount; onClose: (account?: string) => void }) {
  const { client, refresh, packages, signIns, accounts } = useLive();
  const [lang] = useLanguage();
  const w = SIGN_IN_WORDS[lang];
  const words = useRef(w);
  words.current = w;
  const site = packages.find((p) => p.id === account.source)?.name ?? account.source;

  const layer = useRef<HTMLDialogElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLButtonElement>(null);
  const open = useRef<OpenSignIn | undefined>(undefined);
  const [mine, setMine] = useState<SignIn>();
  const [connected, setConnected] = useState(false);
  const [display, setDisplay] = useState({ width: 1280, height: 900 });
  const [problem, setProblem] = useState<string>();
  const [note, setNote] = useState<string>();
  const [busy, setBusy] = useState<"fill" | "done">();
  const [leaving, setLeaving] = useState(false);
  const [touch] = useState(() => matchMedia(TOUCH).matches);
  const [pasting, setPasting] = useState(false);
  const noteTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const left = useRef(false);

  const there = "id" in account ? account : undefined;
  const key = there ? there.id : `${account.source} ${JSON.stringify(account.settings)}`;
  const signIn = newest(mine, signIns[there?.id ?? mine?.id ?? ""]);
  const ended = signIn !== undefined && !RUNNING.includes(signIn.state);
  const name = there?.name ?? accounts.find((a) => a.id === signIn?.account)?.name;
  const s = stripOf({ signIn, connected, problem, note: pasting ? w.pasteHow : note, busy }, w, site, name, lang);
  const checking = !problem && (signIn?.state === "checking" || busy === "done");

  const say = (text: string) => {
    clearTimeout(noteTimer.current);
    setNote(text);
    noteTimer.current = setTimeout(() => setNote(undefined), NOTE_MS);
  };

  useEffect(() => {
    let gone = false;
    const onChange = (c: ViewChange) => {
      if ("state" in c) {
        if (c.state === "closed") return setProblem(words.current.lost);
        if (c.state === "opening") return setConnected(false);
        setConnected(true);
        if (c.width > 0 && c.height > 0) setDisplay({ width: c.width, height: c.height });
      } else say(c.problem === "nothing to paste" ? words.current.nothingToPaste : message(c.error));
    };
    openSignIn(client, root.current!, there ? there.id : { source: account.source, settings: account.settings }, { pasteWithin: layer.current!, onChange }).then(
      (o) => (gone || left.current ? void o.cancel().catch(() => {}).finally(refresh) : ((open.current = o), setMine(o.signIn))),
      (error) => gone || setProblem(message(error)),
    );
    return () => {
      gone = true;
      clearTimeout(noteTimer.current);
      open.current?.close();
    };
  }, [client, key]);

  useEffect(() => {
    if (!ended) return;
    open.current?.close();
    main.current?.focus();
    refresh();
  }, [ended]);
  useEffect(() => {
    if (problem) main.current?.focus();
  }, [problem]);

  useEffect(() => {
    const node = layer.current;
    const before = document.activeElement as HTMLElement | null;
    if (node && !node.open) node.showModal();
    return () => {
      if (node?.open) node.close();
      before?.focus?.();
    };
  }, []);

  const room = () => {
    const at = getComputedStyle(document.documentElement);
    const safe = ["--safe-t", "--safe-b", "--tb-h"].reduce((sum, name) => sum + (parseFloat(at.getPropertyValue(name)) || 0), 0);
    return { width: innerWidth, height: innerHeight - safe };
  };
  const [page, setPage] = useState(room);
  const [stripHeight, setStripHeight] = useState<number>();
  usePhoneBars(1, false);
  useLayoutEffect(() => {
    const onResize = () => setPage(room());
    addEventListener("resize", onResize);
    const watch = new ResizeObserver(() => setStripHeight(strip.current?.offsetHeight));
    watch.observe(strip.current!);
    return () => {
      removeEventListener("resize", onResize);
      watch.disconnect();
    };
  }, []);
  const size = windowSize(page, display, stripHeight);

  const close = () => {
    if (left.current) return;
    left.current = true;
    setLeaving(true);
    if (open.current && !ended) void open.current.cancel().catch(() => {}).finally(refresh);
    else refresh();
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const endedWith = signIn?.account;
    setTimeout(() => onClose(endedWith), still ? 0 : LEAVE_MS);
  };
  const fill = async (field: Field) => {
    setBusy("fill");
    try {
      setMine(await open.current!.fill(field));
    } catch (error) {
      say(message(error));
    } finally {
      setBusy(undefined);
      open.current?.focus();
    }
  };
  // A browser may refuse to hand over the clipboard: then a field of our own takes the phone's own Paste.
  const pasteClipboard = async () => {
    let text: string | undefined;
    try {
      text = await navigator.clipboard.readText();
    } catch {
      return setPasting(true);
    }
    await open.current?.paste(text);
  };
  const pasted = (text: string) => {
    setPasting(false);
    if (text) void open.current?.paste(text);
  };
  const done = async () => {
    setBusy("done");
    try {
      setMine(await open.current!.done());
    } catch (error) {
      say(message(error));
    } finally {
      setBusy(undefined);
    }
  };

  return (
    <dialog ref={layer} className={`yc-signin yc-base yc-trusted${leaving ? " out" : ""}`} aria-label={there ? w.title(there.name) : w.titleNew(site)}
      style={{ width: size.width }} onCancel={(e) => (e.preventDefault(), close())}>
      <div className="yc-signin-chrome">
        <span className="yc-logo" aria-hidden="true"><Mark svg={LOGO} /></span>
        <span className="yc-signin-url">
          {signIn?.page?.https && <svg className="lock" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor" /><path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" fill="none" stroke="currentColor" strokeWidth="1.6" /></svg>}
          <span className="host">{signIn?.page?.host ?? site}</span>
        </span>
        <button type="button" className="yc-signin-x" title={w.close} aria-label={w.close} onClick={close}>
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
        </button>
      </div>
      <div className="yc-signin-site" style={{ height: size.site }}>
        <div className="yc-signin-view" ref={root} hidden={ended || !!problem} data-checking={checking || undefined} />
        {checking && <p className="yc-signin-wait">{w.checkingSite}</p>}
        {signIn?.state === "signed in" && (
          <span className="yc-signin-check" aria-hidden="true"><svg width="40" height="40" viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" /></svg></span>
        )}
      </div>
      <div className="yc-signin-strip" ref={strip}>
        <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M10 2.5 16 5v4.6c0 3.6-2.5 6.6-6 7.9-3.5-1.3-6-4.3-6-7.9V5z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
        <p className={`yc-signin-said${s.problem ? " problem" : ""}`} role={s.problem ? "alert" : "status"}>{s.sentence}</p>
        <div className="yc-signin-acts">
          {touch && s.main.does === "done" && (
            <span className="yc-signin-tools">
              <button type="button" className="yc-signin-fill yc-signin-tool" disabled={!s.main.enabled} onMouseDown={keepFocus} onClick={() => open.current?.keyboard()}>
                <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><rect x="2" y="5" width="16" height="10.5" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M5.5 8.5h1M9.5 8.5h1M13.5 8.5h1M6.5 12h7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
                {w.keyboard}
              </button>
              {pasting
                ? <input className="yc-signin-pastein" type="password" autoComplete="off" autoFocus aria-label={w.pasteHere} placeholder={w.pasteHere}
                  onPaste={(e) => (e.preventDefault(), pasted(e.clipboardData.getData("text/plain")))}
                  onInput={(e) => pasted(e.currentTarget.value)} onBlur={() => setPasting(false)} />
                : <button type="button" className="yc-signin-fill yc-signin-tool" disabled={!s.main.enabled} onMouseDown={keepFocus} onClick={() => void pasteClipboard()}>
                  <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><rect x="4" y="4" width="12" height="13.5" rx="2" fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M7.5 2.75h5v2.5h-5z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
                  {w.paste}
                </button>}
            </span>
          )}
          {s.fills.map((f) => (
            <button key={f} type="button" className="yc-signin-fill" disabled={!s.main.enabled} onClick={() => void fill(f)}>
              {f === "username" ? w.fillUsername : w.fillPassword}
            </button>
          ))}
          <button ref={main} type="button" className="yc-btn yc-btn--light" disabled={!s.main.enabled}
            onClick={s.main.does === "done" ? () => void done() : close}>
            <BtnLabel>{s.main.label}</BtnLabel>
          </button>
        </div>
      </div>
    </dialog>
  );
}
