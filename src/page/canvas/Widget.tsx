import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import { fit, renderView, type ViewOptions } from "@yourcanvas/protocol/view";
import type { Resolved } from "@yourcanvas/protocol/widget/resolve";
import type { DrawnTile } from "../../lib/canvases.ts";

import type { Lang } from "../intro/language.ts";
import { photoUrl } from "../intro/wall.tsx";
import { PHOTO_IDS } from "../../lib/canvases.ts";
import { usePictures } from "./Picture.tsx";
import { checkKeys, httpsHost, keepCheck, OPENS, opensOnTap, picturesIn, withChecks } from "./acts.ts";
import { localeOf } from "./format.ts";
import { localized, type TextContext, twoLines } from "./text.ts";
import type { Keeper } from "../ideas/previews.ts";

const FONTS = ['300 40px "Bricolage Grotesque"', '400 19px "Bricolage Grotesque"', '400 14px "Instrument Sans"', '650 14px "Instrument Sans"'];
let fontsIn: Promise<unknown> | undefined;
let fontsDone = false;
const iconFailed = new WeakSet<HTMLElement>();
const fonts = () => (fontsIn ??= Promise.all(FONTS.map((f) => document.fonts?.load(f).catch(() => undefined))).then(() => document.fonts?.ready).finally(() => (fontsDone = true)));

export interface WidgetHeader {
  label?: string;
  sub?: string;
  fresh?: string;
  running?: boolean;
  icon?: string;
  letter?: string;
  title?: string;
}

export interface WidgetWords {
  more: string;
  review: string;
  working: string;
  link: (host: string) => string;
}

export function Widget({ tile, tileId, header, lang, now, timeZone, text, words, ask, className, style, bare, still, paused, keep, onOpen, onRun, onReview, onLink }: {
  tile: Pick<DrawnTile, "view" | "foot" | "running" | "approval"> & Partial<Pick<DrawnTile, "hasDetail" | "kind" | "run">>;
  tileId?: number;
  header?: WidgetHeader;
  lang: Lang;
  now: number;
  timeZone?: string;
  text: TextContext;
  words: WidgetWords;
  ask?: string;
  className?: string;
  style?: CSSProperties;
  bare?: boolean;
  still?: boolean;
  paused?: boolean;
  keep?: Keeper;
  onOpen?: (item?: string) => void;
  onRun?: () => void;
  onReview?: (action: string) => void;
  onLink?: (href: string, host: string, from: HTMLElement) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const refocus = useRef<number>(undefined);
  const [ticks, setTicks] = useState(0);
  const view = withChecks(tile.kind === "text" ? twoLines(localized(tile.view, text)) : localized(tile.view, text), tileId);
  const pictures = usePictures(picturesIn(view), tile.run);

  const now_ = useRef({ tile, onOpen, onRun, onReview, onLink });
  now_.current = { tile, onOpen, onRun, onReview, onLink };
  const options: ViewOptions = {
    lang: localeOf(lang), now, timeZone: timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
    picture: (id) => pictures[id] ?? undefined,
    photo: (id) => (PHOTO_IDS.includes(id) ? photoUrl(id) : undefined),
    words: { more: words.more, review: words.review },
  };
  const key = JSON.stringify([view, now, timeZone, header, tile.foot, tile.running, tile.approval?.action, ask, bare, lang, pictures, ticks, words.more]);
  const fitted = useRef<string>(undefined);
  const keptAs = useRef<string>(undefined);
  const keepNow = useRef(keep);
  keepNow.current = keep;
  useLayoutEffect(() => {
    const el = host.current;
    return () => {
      const w = el?.firstElementChild;
      if (keepNow.current && keptAs.current && w instanceof HTMLElement && !iconFailed.has(w)) (w.remove(), keepNow.current.give(keptAs.current, w));
    };
  }, []);

  useLayoutEffect(() => {
    const el = host.current;
    if (!el || paused) return;
    let drawn = 0;
    const size = () => `${el.clientWidth}x${el.clientHeight}`;
    const look = className ?? "";
    const draw = () => {
      const n = ++drawn;
      const as = `${key} ${size()}`;
      fitted.current = keptAs.current = undefined;
      const w = shell(view, header, tile.foot, bare, options);
      const t = now_.current.tile;
      for (const b of w.querySelectorAll<HTMLButtonElement>("[data-button]")) {
        if (t.approval) b.textContent = words.review;
        else if (t.running) (b.textContent = words.working), (b.disabled = true);
      }
      for (const a of w.querySelectorAll<HTMLElement>(".yc-ask")) {
        const said = a.querySelector<HTMLElement>(".yc-ask-t");
        if (said && ask) said.textContent = said.textContent ? `${ask}\n${said.textContent}` : ask;
        if (said) said.title = said.textContent ?? "";
      }
      for (const l of w.querySelectorAll<HTMLElement>("[data-tap=link]")) {
        const to = httpsHost(l.dataset.href);
        if (!to) {
          l.removeAttribute("data-tap");
          l.classList.remove("yc-tap");
          continue;
        }
        l.title = words.link(to);
        l.setAttribute("role", "link");
        l.setAttribute("aria-label", `${l.textContent ?? ""} (${to})`.trim());
      }
      const big = t.kind === "text" ? w.querySelector<HTMLElement>(".yc-r-display") : null;
      if (big) (big.setAttribute("role", "heading"), big.setAttribute("aria-level", "2"));
      const keys = checkKeys(view);
      for (const [i, c] of [...w.querySelectorAll<HTMLElement>("[data-check]")].entries()) {
        c.setAttribute("role", "checkbox");
        c.setAttribute("aria-checked", String(c.dataset.check === "done"));
        if (keys[i] !== undefined) c.dataset.tick = keys[i];
      }
      tabs(w);
      const dot = w.querySelector<HTMLElement>(".yc-fr.running");
      if (!dot) delete el.dataset.pulseFrom;
      else dot.style.setProperty("--pulse-at", `${Number((el.dataset.pulseFrom ??= String(performance.now()))) - performance.now()}ms`);
      el.replaceChildren(w);
      if (refocus.current !== undefined) {
        w.querySelectorAll<HTMLElement>("[data-check]")[refocus.current]?.focus({ preventScroll: true });
        refocus.current = undefined;
      }
      const fitNow = () => {
        if (n !== drawn || !w.isConnected) return;
        // A sheet that opens scales what is in it, and fit would measure it smaller than it stands: it waits until what moves
        // it has ended. A resize observer does not see a transform.
        const moving = scaling(el);
        if (moving.length) {
          w.style.visibility = "hidden";
          void Promise.allSettled(moving.map((a) => a.finished)).then(fitNow);
          return;
        }
        fit(w, options);
        w.style.removeProperty("visibility");
        fitted.current = as;
        keptAs.current = `${as} ${look}`;
      };
      if (fontsDone) fitNow();
      else void fonts().then(fitNow);
    };
    let last = size();
    if (fitted.current !== `${key} ${last}`) {
      const kept = keepNow.current?.take(`${key} ${last} ${look}`);
      if (kept && !iconFailed.has(kept)) (el.replaceChildren(kept), (fitted.current = `${key} ${last}`), (keptAs.current = `${key} ${last} ${look}`));
      else draw();
    }
    let frame = 0;
    const sized = new ResizeObserver(() => {
      const now = size();
      if (now === last) return;
      last = now;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(draw);
    });
    sized.observe(el);
    return () => {
      drawn++;
      cancelAnimationFrame(frame);
      sized.disconnect();
    };
  }, [key, paused]);

  const stillNow = useRef(still);
  stillNow.current = still;
  const tabs = (w: HTMLElement | null | undefined) => {
    const on = !stillNow.current, cur = now_.current;
    const set = (selector: string, yes: boolean) => w?.querySelectorAll<HTMLElement>(selector).forEach((c) => (c.tabIndex = on && yes ? 0 : -1));
    set("[data-check]", tileId !== undefined);
    set("[data-tap=link]", !!cur.onLink);
    set("[data-button]", !!cur.onRun);
    set(".yc-ask-go", !!cur.onReview);
  };
  useEffect(() => tabs(host.current), [still, key, !onRun, !onReview, !onLink]);

  const down = useRef(0);
  const act = (e: React.MouseEvent<HTMLDivElement> | React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const { tile: t, onOpen: open, onRun: run, onReview: review, onLink: link } = now_.current;
    const acting = target.closest<HTMLElement>(".yc-ask-go") ?? target.closest<HTMLElement>("[data-check], [data-tap=link], [data-ask], [data-button], [data-tap=run]");
    const check = acting?.matches("[data-check]") ? acting : null;
    if (check) {
      e.preventDefault();
      if (tileId === undefined || stillNow.current || check.dataset.tick === undefined) return;
      if (e.type === "keydown") refocus.current = [...host.current!.querySelectorAll("[data-check]")].indexOf(check);
      keepCheck(tileId, check.dataset.tick, check.dataset.check !== "done");
      setTicks((n) => n + 1);
      return;
    }
    const to = acting?.matches("[data-tap=link]") ? acting : null;
    if (to) {
      const h = httpsHost(to.dataset.href);
      if (h && link) link(to.dataset.href!, h, to);
      return;
    }
    if (acting?.matches("[data-ask], .yc-ask-go")) {
      if (t.approval && review) review(t.approval.action);
      return;
    }
    if (acting) {
      if (!run) return;
      if (t.approval && review) review(t.approval.action);
      else if (!t.running) run();
      return;
    }
    if (!open || !opensOnTap(target, e.type === "click" ? Date.now() - down.current : 0)) return;
    const item = target.closest<HTMLElement>(OPENS)?.dataset.key;
    if (t.hasDetail || target.closest("[data-tap=open]")) open(item);
  };
  return (
    <div ref={host} className={["wv", className].filter(Boolean).join(" ")} style={style}
      onPointerDown={() => (down.current = Date.now())}
      onClick={act}
      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.target as HTMLElement).matches("[data-check], [data-tap=link]") && act(e)}
      title={header?.title} />
  );
}

function scaling(el: HTMLElement): Animation[] {
  const box = el.getBoundingClientRect();
  if (Math.abs(box.width - el.offsetWidth) < 0.5 && Math.abs(box.height - el.offsetHeight) < 0.5) return [];
  const scales = (a: Animation) =>
    a instanceof CSSTransition
      ? ["transform", "scale", "all"].includes(a.transitionProperty)
      : ((a.effect as KeyframeEffect | null)?.getKeyframes() ?? []).some((k) => k.scale !== undefined || /scale|matrix/.test(String(k.transform ?? "")));
  return document.getAnimations().filter((a) => {
    const target = (a.effect as KeyframeEffect | null)?.target;
    return target instanceof Element && target !== el && target.contains(el) && a.playState === "running" && Number.isFinite(Number(a.effect?.getComputedTiming().endTime)) && scales(a);
  });
}

function shell(view: Resolved, header: WidgetHeader | undefined, foot: string | undefined, bare: boolean | undefined, options: ViewOptions): HTMLElement {
  const el = (tag: string, cls: string, text?: string) => {
    const n = document.createElement(tag);
    n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const w = el("div", `yc-w${bare ? " yc-bare" : ""}`);
  if (options.lang) w.lang = options.lang;
  if (!bare && header?.label) {
    const hd = el("div", "yc-w-hd");
    const mark = el("span", "yc-mark");
    if (header.icon) {
      const img = el("img", "") as HTMLImageElement;
      img.alt = "";
      img.src = header.icon;
      img.referrerPolicy = "no-referrer";
      img.decoding = "async";
      img.onerror = () => (iconFailed.add(w), mark.replaceChildren(el("span", "yc-mark-letter", header.letter ?? "")));
      mark.append(img);
    } else mark.append(el("span", "yc-mark-letter", header.letter ?? ""));
    mark.setAttribute("aria-hidden", "true");
    if (header.icon || header.letter) hd.append(mark);
    hd.append(el("span", "yc-lb", header.label));
    if (header.sub) hd.append(el("span", "yc-sb", header.sub));
    const count = el("span", "yc-cnt");
    count.dataset.count = "";
    count.hidden = true;
    hd.append(count);
    if (header.fresh) hd.append(el("span", `yc-fr${header.running ? " running" : ""}`, header.fresh));
    w.append(hd);
  }
  const body = el("div", "yc-w-bd");
  renderView(view, body, options);
  w.append(body);
  if (foot && !bare) w.append(el("div", "yc-w-ft yc-t yc-r-meta", foot));
  return w;
}
