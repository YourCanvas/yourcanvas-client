// Nothing opens by itself: opening a mail marks it read on the site.
import { type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { partsText, renderView, showPictures } from "@yourcanvas/protocol/view";
import type { Item, Resolved } from "@yourcanvas/protocol/widget/resolve";
import type { Coded } from "@yourcanvas/protocol/codes";
import { canvasCommands, type CanvasRead, PHOTO_IDS } from "../../lib/canvases.ts";
import { FrontDoorError } from "../../lib/errors.ts";
import { BigSheet } from "../components/BigSheet.tsx";
import type { Lang } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { photoUrl } from "../intro/wall.tsx";
import { serialOf, useLive, useRead } from "../live.tsx";
import { newerVersion } from "../ideas/widgets.ts";
import { UI_ICON } from "../shell/icons.ts";
import { useSurface } from "../shell/look.ts";
import { message } from "../words.ts";
import { outcomeSentence } from "../code-words.ts";
import { type CanvasUi, headerOf, sourceLine, useMinute } from "./CanvasView.tsx";
import { httpsHost, itemAt, openAddress, OPENS, opensItems, opensOnTap, picturesIn, setAside, Typed, typedText } from "./acts.ts";
import type { Outcome } from "@yourcanvas/protocol/codes";
import { blocksOf, holdsThread, keptRows, splitThreadHead } from "../../lib/views.ts";
import { ageOf, localeOf } from "./format.ts";
import { usePictures } from "./Picture.tsx";
import { largerOf, Lightbox } from "./Lightbox.tsx";
import { localized } from "./text.ts";
import { tokensOf } from "./tokens.ts";
import { CANVAS_WORDS } from "./words.ts";
import { OPEN_WORDS } from "./open-words.ts";

const NARROW = "(max-width: 820px)";
const SAID_UPDATED_MS = 7 * 24 * 60 * 60_000;

function itemIn(view: unknown, key: string): Item | undefined {
  if (Array.isArray(view)) {
    for (const x of view) {
      const found = itemIn(x, key);
      if (found) return found;
    }
    return undefined;
  }
  if (!view || typeof view !== "object") return undefined;
  const v = view as Record<string, unknown>;
  if (Array.isArray(v.items)) {
    const hit = (v.items as Item[]).find((i) => i?.key === key);
    if (hit) return hit;
  }
  for (const x of Object.values(v)) {
    if (typeof x !== "object") continue;
    const found = itemIn(x, key);
    if (found) return found;
  }
  return undefined;
}

interface Fields {
  words: { act?: string; again: string; asking: string; waiting: string };
  typed: Record<string, string>;
  busy?: "asking" | "waiting";
  onType(name: string, base: string, text: string): void;
  onSend(name: string, use: "action" | "ai", text: string): void;
}

function ViewPane({ view, lang, now, timeZone, className, selected, again, peer, onDraw, onItem, onAside, onLink, fields }: {
  view: Resolved; lang: Lang; now: number; timeZone?: string; className: string; selected?: string;
  again?: unknown;
  peer?: string;
  onDraw?: () => void;
  onItem?: (key: string) => void;
  onAside?: (key: string, from: HTMLElement, at?: { x: number; y: number }) => void;
  onLink?: (href: string, host: string, from: HTMLElement) => void;
  fields?: Fields;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [larger, setLarger] = useState<{ src: string; label: string } | null>(null);
  const cw = CANVAS_WORDS[lang];
  const shown = localized(view, { lang, now, name: null, canvas: "", widgets: "", widget: () => undefined, at: null });
  const pictures = usePictures(picturesIn(shown), again);
  const key = JSON.stringify([shown, lang, timeZone, peer, Math.floor(now / 60_000), fields?.busy, fields?.words.act]);
  const picturesNow = useRef(pictures);
  picturesNow.current = pictures;
  const fieldsNow = useRef(fields);
  fieldsNow.current = fields;
  const onDrawNow = useRef(onDraw);
  onDrawNow.current = onDraw;
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const focused = el.contains(document.activeElement) ? (document.activeElement as HTMLElement).closest<HTMLElement>("[data-key]")?.dataset.key : undefined;
    const active = document.activeElement;
    const typing = active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ? el.contains(active) ? { name: active.name, from: active.selectionStart, to: active.selectionEnd } : undefined : undefined;
    const f = fieldsNow.current;
    const anchor = topRow(el);
    renderView(shown, el, {
      lang: localeOf(lang), now, timeZone: timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      picture: (id) => picturesNow.current[id] ?? undefined, photo: (id) => (PHOTO_IDS.includes(id) ? photoUrl(id) : undefined),
      words: { more: cw.tile.moreItems, review: cw.tile.review, you: cw.tile.you, ...(f ? { act: f.busy === "waiting" ? f.words.waiting : f.words.act, again: f.busy === "asking" ? f.words.asking : f.words.again } : {}) },
      ...(peer ? { peer } : {}),
      ...(f ? { typed: f.typed } : {}),
    });
    keepTopRow(el, anchor);
    for (const box of el.querySelectorAll<HTMLElement>("[data-input]")) wireField(box, shown, fieldsNow);
    if (typing) {
      const back = el.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[data-input="${CSS.escape(typing.name)}"] .yc-input-f`);
      if (back && !back.disabled) {
        back.focus({ preventScroll: true });
        if (typing.from !== null && typing.to !== null) back.setSelectionRange(typing.from, typing.to);
      }
    }
    for (const it of el.querySelectorAll<HTMLElement>("[data-key]")) {
      const opens = !!onItem && it.matches(OPENS);
      it.tabIndex = opens || onAside ? 0 : -1;
      if (opens) it.setAttribute("role", "button");
    }
    for (const l of el.querySelectorAll<HTMLElement>("[data-tap=link]")) {
      const to = httpsHost(l.dataset.href);
      if (!to || !onLink) {
        l.removeAttribute("data-tap");
        l.classList.remove("yc-tap");
        continue;
      }
      l.tabIndex = 0;
      l.title = cw.tile.link(to);
      l.setAttribute("role", "link");
      l.setAttribute("aria-label", `${l.textContent ?? ""} (${to})`.trim());
    }
    for (const b of el.querySelectorAll<HTMLElement>("[data-button], .yc-ask-go, [data-check]")) b.tabIndex = -1;
    makeLarger(el, cw.tile.picture);
    onDrawNow.current?.();
    const imgs: HTMLImageElement[] = [];
    const onLoad = () => onDrawNow.current?.();
    for (const img of el.querySelectorAll<HTMLImageElement>("img.yc-th-img")) {
      if (!img.complete) {
        img.addEventListener("load", onLoad, { once: true });
        imgs.push(img);
      }
    }
    if (!typing && focused !== undefined) el.querySelector<HTMLElement>(`[data-key="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
    return () => {
      for (const img of imgs) img.removeEventListener("load", onLoad);
    };
  }, [key, !onItem, !onLink]);
  useLayoutEffect(() => {
    const root = host.current;
    if (!root?.firstElementChild) return;
    const anchor = topRow(root);
    showPictures(root, (id) => pictures[id] ?? undefined);
    makeLarger(root, CANVAS_WORDS[lang].tile.picture);
    keepTopRow(host.current!, anchor);
    onDrawNow.current?.();
    const onLoad = () => onDrawNow.current?.();
    const late = [...root.querySelectorAll<HTMLImageElement>("img.yc-th-img")].filter((img) => !img.complete);
    for (const img of late) img.addEventListener("load", onLoad, { once: true });
    return () => late.forEach((img) => img.removeEventListener("load", onLoad));
  }, [pictures]);
  useLayoutEffect(() => {
    for (const it of host.current?.querySelectorAll<HTMLElement>("[data-key]") ?? []) {
      if (it.dataset.key === selected) it.setAttribute("aria-current", "true");
      else it.removeAttribute("aria-current");
    }
  }, [key, selected]);
  const act = (e: ReactMouseEvent<HTMLDivElement> | ReactKeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    const larger = largerOf(target);
    if (larger) return void (e.preventDefault(), setLarger({ src: larger.src, label: larger.getAttribute("aria-label") || cw.tile.picture }));
    const link = target.closest<HTMLElement>("[data-tap=link]");
    if (link) {
      const to = httpsHost(link.dataset.href);
      if (to && onLink) (e.preventDefault(), onLink(link.dataset.href!, to, link));
      return;
    }
    if (!onItem || !opensOnTap(target, 0)) return;
    const k = target.closest<HTMLElement>(OPENS)?.dataset.key;
    if (k) (e.preventDefault(), onItem(k));
  };
  const menu = (e: ReactMouseEvent<HTMLDivElement> | ReactKeyboardEvent<HTMLDivElement>) => {
    const key = itemAt(e.target);
    const row = (e.target as HTMLElement).closest<HTMLElement>("[data-key]");
    if (!onAside || key === undefined || !row) return false;
    e.preventDefault();
    onAside(key, row, "clientX" in e ? { x: e.clientX, y: e.clientY } : undefined);
    return true;
  };
  return (
    <>
      <div ref={host} className={`op-view ${className}`} onClick={act} onContextMenu={menu}
        onKeyDown={(e) => {
          if ((e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) && menu(e)) return;
          if ((e.key === "Enter" || e.key === " ") && (e.target as HTMLElement).matches(`${OPENS}, [data-tap=link], .yc-th-b img, .yc-pics img`)) act(e);
        }} />
      {larger && <Lightbox src={larger.src} label={larger.label} closeLabel={cw.tile.closePicture} onClose={() => setLarger(null)} />}
    </>
  );
}

function makeLarger(el: HTMLElement, word: string) {
  for (const img of el.querySelectorAll<HTMLImageElement>(".yc-th-b img, .yc-pics img")) {
    if (!largerOf(img) || img.tabIndex === 0) continue;
    img.tabIndex = 0;
    img.setAttribute("role", "button");
    if (!img.getAttribute("aria-label")) img.setAttribute("aria-label", word);
  }
}

function topRow(el: HTMLElement): { key: string; top: number; box: HTMLElement } | undefined {
  const box = el.closest<HTMLElement>(".op-list");
  if (!box || box.scrollTop <= 0) return undefined;
  const edge = box.getBoundingClientRect().top;
  for (const it of el.querySelectorAll<HTMLElement>("[data-key]")) {
    const top = it.getBoundingClientRect();
    if (top.bottom > edge) return { key: it.dataset.key!, top: top.top, box };
  }
  return undefined;
}

function keepTopRow(el: HTMLElement, anchor: ReturnType<typeof topRow>) {
  if (!anchor) return;
  const now = el.querySelector<HTMLElement>(`[data-key="${CSS.escape(anchor.key)}"]`);
  if (now) anchor.box.scrollTop += now.getBoundingClientRect().top - anchor.top;
}

const actionFields = (view: Resolved) => [...blocksOf(view)].flatMap(({ block }) => (block.type === "input" && block.for === "action" ? [block] : []));

const startOf = (view: Resolved, name: string): string => {
  const walk = (b: Resolved): string | undefined => {
    if (b.type === "input" && b.name === name) return b.text;
    for (const c of "children" in b && Array.isArray(b.children) ? (b.children as Resolved[]) : []) {
      const got = walk(c);
      if (got !== undefined) return got;
    }
    return undefined;
  };
  return walk(view) ?? "";
};

function wireField(box: HTMLElement, view: Resolved, fields: { current?: Fields }) {
  const field = box.querySelector<HTMLInputElement | HTMLTextAreaElement>(".yc-input-f");
  const go = box.querySelector<HTMLButtonElement>("[data-submit]");
  const name = box.dataset.input;
  const use = box.dataset.for === "ai" ? "ai" : "action";
  if (!field || !go || !name) return;
  const oneLine = field instanceof HTMLInputElement;
  const busy = fields.current?.busy;
  field.disabled = busy === "asking";
  const ready = () => {
    go.disabled = busy !== undefined || typedText(field.value, oneLine) === "";
  };
  ready();
  field.addEventListener("input", () => {
    fields.current?.onType(name, startOf(view, name), field.value);
    ready();
  });
  const send = () => {
    if (go.disabled) return;
    fields.current?.onSend(name, use, typedText(field.value, oneLine));
  };
  go.addEventListener("click", send);
  (field as HTMLElement).addEventListener("keydown", (e: KeyboardEvent) => {
    if (e.key !== "Enter" || e.isComposing) return;
    if (oneLine || e.metaKey || e.ctrlKey) (e.preventDefault(), send());
  });
}

type Pages = { shown: number; next?: number; most: number };
type Paging = { state: "reading"; n: number } | { state: "failed"; coded?: Coded };

type Opened =
  | { key: string; state: "waiting" }
  | { key: string; state: "open"; view: Resolved }
  | { key: string; state: "refused"; coded?: Coded; text: string };

interface Said {
  title: string;
  text: string;
  href?: string;
  act?: string;
  run?: () => void;
}

export function OpenSheet({ lang, tile: tileId, item, read, ui, again, onClose }: {
  lang: Lang;
  tile: number;
  item?: string;
  read?: CanvasRead;
  ui: CanvasUi;
  again: () => void;
  onClose: () => void;
}) {
  const w = OPEN_WORDS[lang];
  const cw = CANVAS_WORDS[lang];
  const { client, packages, accounts, operations, gallery, checks, zone } = useLive();
  const surface = useSurface();
  const now = useMinute();
  const drawn = read?.placements.find((p) => p.tile.id === tileId)?.tile;
  const header = drawn ? headerOf(drawn, { packages, accounts, lang, now, icon: (s) => client.galleryIcon(gallery.answer?.index, s) }) : undefined;
  const name = header?.label ?? w.reading;
  const tokens = tokensOf(surface, "standard").className;
  const given = useRead((c) => canvasCommands(c).tiles().then((list) => list.find((t) => t.id === tileId)), [tileId], ["library", "tasks"]);
  const openRead = given.data?.detail?.open?.read;
  const listed = given.data;
  const newerFile = gallery.answer && checks.now && checks.now.serial === serialOf(gallery.answer) ? newerVersion(listed, gallery.answer.index, checks.now) : undefined;
  const selfUpdated = !newerFile && listed?.origin?.from === "gallery" && listed.origin.updated !== undefined && now - listed.origin.updated < SAID_UPDATED_MS;
  const account = accounts.find((a) => a.id === openRead?.account) ?? accounts.find((a) => a.id === drawn?.source[0]?.account);
  const site = (account && packages.find((p) => p.id === account.source)?.name) ?? (drawn?.source[0]?.source ? packages.find((p) => p.id === drawn.source[0]!.source)?.name : undefined) ?? name;

  const runNow = useRef(drawn?.run);
  runNow.current = drawn?.run;
  const [whole, setWhole] = useState<{ view?: Resolved; error?: string; run?: number | null; pages?: Pages }>({});
  const [added, setAdded] = useState(0);
  const wholeNow = useRef(whole);
  wholeNow.current = whole;
  const [wholeAgain, setWholeAgain] = useState(0);
  const [paging, setPaging] = useState<Paging>();
  const reading = useRef(0);
  const further = useRef<number | undefined>(undefined);
  const asked = useRef(0);
  useEffect(() => {
    let gone = false;
    const run = runNow.current;
    reading.current++;
    const n = ++asked.current;
    further.current = undefined;
    setPaging(undefined);
    client.assistant<{ view: Resolved; pages?: Pages }>("tile.open", { tile: tileId }).then(
      (a) => {
        if (gone || n !== asked.current) return;
        const s = wholeNow.current;
        const kept = s.view !== undefined && s.run !== undefined && run !== s.run ? keptRows(a.view, s.view, true) : { view: a.view, added: 0 };
        setAdded(kept.added);
        setWhole({ view: kept.view, run, pages: a.pages });
      },
      (error) => gone || n !== asked.current || setWhole((s) => ({ ...s, error: message(error, lang) })),
    );
    return () => void (gone = true);
  }, [tileId, wholeAgain]);
  const moreRow = useRef<HTMLElement>(null);
  const more = async () => {
    const p = whole.pages;
    if (p?.next === undefined || paging?.state === "reading") return;
    const at = reading.current;
    const n = ++asked.current;
    setPaging({ state: "reading", n: p.next - p.shown });
    try {
      const a = await client.assistant<{ view: Resolved; pages?: Pages }>("tile.open", { tile: tileId, limit: p.next });
      if (at !== reading.current) return;
      if (n !== asked.current) return void setPaging(undefined);
      further.current = p.next;
      setWhole((s) => ({ ...s, view: keptRows(a.view, s.view, false).view, pages: a.pages }));
      setPaging(undefined);
      if (moreRow.current !== null && document.activeElement === moreRow.current) {
        requestAnimationFrame(() => {
          const first = document.querySelectorAll<HTMLElement>(".opened .op-list [data-key]")[p.shown];
          (first ?? moreRow.current)?.focus({ preventScroll: true });
        });
      }
    } catch (error) {
      if (at !== reading.current) return;
      if (n !== asked.current) return void setPaging(undefined);
      setPaging({ state: "failed", coded: error instanceof FrontDoorError ? error.coded : undefined });
    }
  };
  const moreNow = useRef(more);
  moreNow.current = more;
  const autoMore = whole.pages?.next !== undefined && paging === undefined;
  useEffect(() => {
    const row = moreRow.current;
    const box = listBox.current;
    if (!autoMore || !row || !box || typeof IntersectionObserver === "undefined") return;
    const seen = new IntersectionObserver((rows) => void (rows.some((r) => r.isIntersecting) && moreNow.current()), { root: box, rootMargin: "0px 0px 600px 0px" });
    seen.observe(row);
    return () => seen.disconnect();
  }, [autoMore, whole.pages?.next, whole.view]);
  useEffect(() => {
    if (whole.view && whole.run === undefined && drawn) setWhole((s) => ({ ...s, run: drawn.run }));
  }, [whole.view, drawn?.run]);
  const [auto, setAuto] = useState(false);
  const newer = whole.view !== undefined && drawn !== undefined && whole.run !== undefined && drawn.run !== whole.run && !drawn.running;
  useEffect(() => {
    if (newer && auto) (setAuto(false), setWholeAgain((n) => n + 1));
  }, [newer, auto]);
  const [busy, setBusy] = useState(false);
  const refresh = async () => {
    if (!drawn?.task || busy) return;
    setBusy(true);
    try {
      const end = await client.assistant<{ resultSet?: boolean }>("task.run", { name: drawn.task });
      if (end?.resultSet) setAuto(true);
      again();
    } catch (error) {
      ui.toast(cw.failed(message(error, lang)));
    } finally {
      setBusy(false);
    }
  };

  const listBox = useRef<HTMLElement>(null);
  const toTop = () => {
    listBox.current?.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
    setAdded(0);
  };
  useEffect(() => {
    if (added === 0 || (listBox.current?.scrollTop ?? 0) > 4) return;
    const t = setTimeout(() => setAdded(0), 8000);
    return () => clearTimeout(t);
  }, [added]);

  const aside = drawn?.aside;
  const { follow } = useLive();
  const asideAgain = useRef(() => {});
  asideAgain.current = () => {
    const limit = further.current;
    if (limit === undefined) return setWholeAgain((n) => n + 1);
    const n = ++asked.current;
    void client.assistant<{ view: Resolved; pages?: Pages }>("tile.open", { tile: tileId, limit }).then(
      (a) => n === asked.current && setWhole((s) => ({ ...s, view: a.view, pages: a.pages })),
      () => {},
    );
  };
  useEffect(() => (drawn?.task ? follow([`aside:${drawn.task}`], () => asideAgain.current()) : undefined), [follow, drawn?.task]);
  const asideAsked = useRef<string | undefined>(undefined);
  const asideNow = async (key: string) => {
    if (await setAside((command, input) => client.assistant(command, input), ui, tileId, key, (error) => message(error, lang))) {
      asideAsked.current = key;
      asideAgain.current();
    }
  };
  const asideMenu = (key: string, from: HTMLElement, at?: { x: number; y: number }) =>
    aside && ui.menu(aside.verb, from, [{ label: aside.verb, icon: UI_ICON.check, run: () => void asideNow(key) }], at);
  const typed = useRef(new Typed());
  const [asking, setAsking] = useState<string>();
  const send = async (key: string, view: Resolved, name: string, use: "action" | "ai", text: string) => {
    if (use === "action") {
      const kept = typed.current.of(key, view);
      const all = Object.fromEntries(actionFields(view).map((f) => [f.name, f.name === name ? text : typedText(kept[f.name] ?? f.text, f.lines === 1)]));
      if (await setAside((command, input) => client.assistant(command, input), ui, tileId, key, (error) => message(error, lang), all)) {
        asideAsked.current = key;
        asideAgain.current();
      }
      return;
    }
    setAsking(key);
    try {
      const end = await client.assistant<{ ok: boolean; outcome: Outcome; resultSet: boolean; item: string | null }>("tile.again", { tile: tileId, item: key, text });
      if (end.ok) typed.current.drop(key, name);
      else ui.toast(cw.failed(outcomeSentence(end.outcome, lang)));
      again();
      setWholeAgain((n) => n + 1);
      if (end.item === null) toList();
      else setItemAgain((n) => n + 1);
    } catch (error) {
      ui.toast(message(error, lang));
    } finally {
      setAsking(undefined);
    }
  };

  const [opened, setOpened] = useState<Opened>();
  const [itemAgain, setItemAgain] = useState(0);
  const shown = useRef(new Map<string, Resolved>());
  const listRun = useRef(whole.run);
  listRun.current = whole.run;
  useEffect(() => shown.current.clear(), [tileId, whole.run]);
  useEffect(() => {
    if (item === undefined) return setOpened(undefined);
    let gone = false;
    const had = shown.current.get(item);
    setOpened(had ? { key: item, state: "open", view: had } : { key: item, state: "waiting" });
    const run = listRun.current;
    client.assistant<{ view: Resolved }>("tile.open", { tile: tileId, item }).then(
      (a) => {
        if (listRun.current === run) shown.current.set(item, a.view);
        if (!gone) setOpened({ key: item, state: "open", view: a.view });
      },
      (error) => {
        if (gone) return;
        const coded = error instanceof FrontDoorError ? error.coded : undefined;
        setOpened({ key: item, state: "refused", coded, text: message(error, lang) });
      },
    );
    return () => void (gone = true);
  }, [tileId, item, itemAgain]);

  const go = (key: string) => {
    const to = openAddress(tileId, key);
    if (matchMedia(NARROW).matches && item === undefined) (location.hash = to, history.replaceState({ overList: true }, ""));
    else location.replace(to);
  };
  const toList = () => {
    if ((history.state as { overList?: boolean } | null)?.overList) history.back();
    else location.replace(openAddress(tileId));
  };
  useEffect(() => {
    if (item === undefined) return;
    const on = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !matchMedia(NARROW).matches || document.querySelector("dialog[open], .pop")) return;
      e.preventDefault();
      e.stopPropagation();
      toList();
    };
    document.addEventListener("keydown", on, true);
    return () => document.removeEventListener("keydown", on, true);
  });
  const backButton = useRef<HTMLButtonElement>(null);
  const was = useRef(item);
  useEffect(() => {
    const narrow = matchMedia(NARROW).matches;
    if (item !== undefined && was.current === undefined && narrow) backButton.current?.focus({ preventScroll: true });
    if (item === undefined && was.current !== undefined && narrow) {
      const row = document.querySelector<HTMLElement>(`.opened .op-list [data-key="${CSS.escape(was.current)}"]`);
      row?.focus({ preventScroll: true });
    }
    was.current = item;
  }, [item]);

  const link = (href: string, host: string, from: HTMLElement) =>
    ui.menu(cw.tile.link(host), from, [{ label: cw.tile.link(host), icon: UI_ICON.external, run: () => void window.open(href, "_blank", "noopener,noreferrer") }]);

  const said = (o: Extract<Opened, { state: "refused" }>): Said => {
    const r = w.refused;
    const sources = account ? `#/sources/${encodeURIComponent(account.id)}` : "#/sources";
    const c = o.coded;
    if (c?.code === "item gone") return { title: r.gone.title, text: r.gone.text, act: r.gone.act, run: () => (void refresh(), toList()) };
    if (c?.code === "opens no item") return { title: r.none.title, text: r.none.text };
    if (c?.code === "open failed") {
      const kind = c.outcome?.kind;
      if (kind === "signed out") return { title: r.signedOut.title(site), text: r.signedOut.text, act: r.signedOut.act, href: sources };
      if (kind === "site check") return { title: r.check.title(site), text: r.check.text, act: r.check.act, href: sources };
      const op = openRead && account ? operations.find((x) => x.source === account.source && x.id === openRead.operation) : undefined;
      if (kind === "connection engine refused" && op && account && !op.on?.includes(account.id)) return { title: r.off.title, text: r.off.text(op.title, account.name), act: r.off.act, href: sources };
      const text = kind === "cancelled" ? r.replaced : c.outcome ? outcomeSentence(c.outcome, lang) : o.text;
      return { title: r.failed.title, text, act: r.failed.act, run: () => setItemAgain((n) => n + 1) };
    }
    return { title: r.failed.title, text: o.text, act: r.failed.act, run: () => setItemAgain((n) => n + 1) };
  };

  const pagesRow = (p: Pages) => {
    const pw = w.pages;
    const shown = <span className="n">{pw.shown(p.shown)}</span>;
    if (paging?.state === "failed") {
      const r = w.refused;
      const kind = paging.coded?.code === "open failed" ? paging.coded.outcome?.kind : undefined;
      const sources = account ? `#/sources/${encodeURIComponent(account.id)}` : "#/sources";
      const act = kind === "signed out" ? r.signedOut.act : kind === "site check" ? r.check.act : undefined;
      if (act) return <a className="op-more bad" href={sources} ref={(n) => void (moreRow.current = n)}><Mark svg={UI_ICON.warn} /><span className="op-more-t" role="alert">{pw.failed}</span><span className="go">{act}</span></a>;
      const again = paging.coded?.code === "opens no more";
      return (
        <button type="button" className="op-more bad" ref={(n) => void (moreRow.current = n)} onClick={() => (again ? setWholeAgain((n) => n + 1) : void more())}>
          <Mark svg={UI_ICON.warn} /><span className="op-more-t" role="alert">{pw.failed}</span><span className="go">{again ? w.refresh : r.failed.act}</span>
        </button>
      );
    }
    if (paging?.state === "reading" || p.next !== undefined) {
      const busy = paging?.state === "reading";
      return (
        <button type="button" className={`op-more${busy ? " busy" : ""}`} ref={(n) => void (moreRow.current = n)} aria-disabled={busy || undefined} onClick={() => void more()}>
          {busy ? <span className="op-spin" aria-hidden="true" /> : <Mark svg={UI_ICON.down} />}
          <span className="op-more-t" aria-live="polite">{busy ? pw.reading(paging.n, site) : pw.more(p.next! - p.shown)}</span>{shown}
        </button>
      );
    }
    return (
      <div className="op-more end" tabIndex={-1} ref={(n) => void (moreRow.current = n)}>
        <Mark svg={UI_ICON.check} /><span className="op-more-t" aria-live="polite">{p.shown >= p.most ? pw.first(p.most) : pw.everything}</span>{p.shown < p.most && shown}
      </div>
    );
  };

  const itemBox = useRef<HTMLDivElement>(null);
  const stickBottom = useRef(false);
  const openView = opened?.state === "open" ? opened.view : undefined;
  const openIsThread = openView ? holdsThread(openView) : false;
  const threadSplit = openView ? splitThreadHead(openView) : undefined;
  const threadTitle = threadSplit ? partsText(threadSplit.head.parts, { lang: localeOf(lang), now, timeZone: zone ?? Intl.DateTimeFormat().resolvedOptions().timeZone }).trim() || undefined : undefined;
  useLayoutEffect(() => {
    const box = itemBox.current;
    stickBottom.current = openIsThread;
    if (box && openView) box.scrollTo({ top: openIsThread ? box.scrollHeight : 0, behavior: "instant" });
  }, [opened?.key, openView !== undefined]);
  const keepBottom = () => {
    const box = itemBox.current;
    if (box && openIsThread && stickBottom.current) box.scrollTo({ top: box.scrollHeight, behavior: "instant" });
  };
  const noteScroll = () => {
    const box = itemBox.current;
    if (box && openIsThread) stickBottom.current = box.scrollTop + box.clientHeight >= box.scrollHeight - 24;
  };

  const keyed = item !== undefined || opensItems(whole.view);
  useEffect(() => {
    if (item !== undefined && item === asideAsked.current && whole.view && !itemIn(whole.view, item)) (asideAsked.current = undefined, toList());
  }, [whole.view, item]);
  const peek = opened && whole.view ? itemIn(whole.view, opened.key) : undefined;
  const age = drawn && (drawn.running || busy ? w.refreshing : drawn.at !== null ? w.updated(ageOf(drawn.at, lang, now)) : undefined);
  const line = [header?.sub ?? (drawn ? sourceLine(drawn, packages, accounts) : undefined), age].filter(Boolean).join(" · ");
  const stateOf = (o: Opened) => {
    if (o.state === "waiting") {
      return (
        <>
          <div className="op-state wait" role="status"><span className="op-spin" aria-hidden="true" /><div><b>{w.waiting(site)}</b><p>{w.waitingWhy(site)}</p></div></div>
          <div className="op-skel" aria-hidden="true"><i /><i /><i /><i /></div>
        </>
      );
    }
    if (o.state === "refused") {
      const s = said(o);
      return (
        <div className="op-state bad" role="alert">
          <Mark svg={UI_ICON.warn} />
          <div>
            <b>{s.title}</b><p>{s.text}</p>
            {s.act && (s.href
              ? <a className="yc-btn yc-btn--light small" href={s.href}><span className="yc-btn__label"><span>{s.act}</span><span aria-hidden="true">{s.act}</span></span></a>
              : s.run && <button type="button" className="yc-btn yc-btn--light small" onClick={s.run}><span className="yc-btn__label"><span>{s.act}</span><span aria-hidden="true">{s.act}</span></span></button>)}
          </div>
        </div>
      );
    }
    const fields: Fields = {
      words: { act: aside?.verb, again: w.again, asking: w.asking, waiting: w.asideWaiting },
      typed: typed.current.of(o.key, o.view),
      ...(asking === o.key ? { busy: "asking" as const } : peek?.aside === "waiting" ? { busy: "waiting" as const } : {}),
      onType: (name, base, text) => typed.current.set(o.key, name, base, text),
      onSend: (name, use, text) => void send(o.key, o.view, name, use, text),
    };
    return <ViewPane view={threadSplit && threadTitle ? threadSplit.body : o.view} lang={lang} now={now} timeZone={zone} className={tokens} peer={threadTitle} onDraw={keepBottom} onLink={link} fields={fields} />;
  };

  return (
    <BigSheet className={`opened${keyed ? " two" : " one"}${item !== undefined ? " item-open" : ""}`} labelledBy="open-title" onClose={onClose}>
      <header className="op-head">
        <span className="op-mark" aria-hidden="true">
          {header?.icon ? <img src={header.icon} alt="" width={28} height={28} referrerPolicy="no-referrer" decoding="async" /> : <span>{header?.letter ?? ""}</span>}
        </span>
        <div className="op-ht">
          <h1 id="open-title">{name}</h1>
          {line && <p>{line}</p>}
        </div>
        {drawn?.task && (
          <button type="button" className="yc-btn yc-btn--glass small op-refresh" disabled={busy || drawn.running} onClick={() => void refresh()}>
            <Mark svg={UI_ICON.refresh} />
            <span className="yc-btn__label"><span>{busy || drawn.running ? w.refreshing : w.refresh}</span><span aria-hidden="true">{busy || drawn.running ? w.refreshing : w.refresh}</span></span>
          </button>
        )}
        <button type="button" className="sx" aria-label={w.close} title={w.close} onClick={onClose}><Mark svg={UI_ICON.close} /></button>
      </header>
      <div className="op-body">
        <section className="op-list" ref={listBox} onScroll={() => added > 0 && listBox.current!.scrollTop < 4 && setAdded(0)} aria-label={name} inert={item !== undefined && matchMedia(NARROW).matches ? true : undefined}>
          <div className="op-new" aria-live="polite">
            {added > 0 && !(newer && !auto) && <button type="button" onClick={toTop}><Mark svg={UI_ICON.up} />{w.added(added)}</button>}
          </div>
          {newerFile && (
            <div className="op-fresh op-newer" role="status">
              <span>{w.newerReady}</span>
              <a href={`#/ideas/${encodeURIComponent(newerFile.file.id)}/replaces/${tileId}`}>{w.update}</a>
            </div>
          )}
          {selfUpdated && <p className="op-updated" role="status">{w.selfUpdated}</p>}
          {newer && !auto && (
            <div className="op-fresh" role="status">
              <span>{w.fresh}</span>
              <button type="button" onClick={() => setWholeAgain((n) => n + 1)}>{w.show}</button>
            </div>
          )}
          {!read ? <p className="quiet">{w.reading}</p>
            : !drawn ? <p className="quiet">{w.gone}</p>
            : whole.view ? <><ViewPane view={whole.view} lang={lang} now={now} timeZone={zone} className={tokens} selected={item} again={whole.run} onItem={keyed ? go : undefined} onAside={aside && !aside.typed ? asideMenu : undefined} onLink={link} />{whole.pages && pagesRow(whole.pages)}</>
            : <p className={whole.error ? "wrong" : "quiet"} role={whole.error ? "alert" : undefined}>{whole.error ?? w.reading}</p>}
        </section>
        {keyed && (
          <section className="op-item" aria-label={threadTitle ?? (peek ? undefined : name)} style={{ "--i": 1 } as CSSProperties}>
            <div className={`op-item-head${threadTitle ? " has-title" : ""}`}>
              <button type="button" className="op-back" ref={backButton} aria-label={w.backTo(name)} onClick={toList}><Mark svg={UI_ICON.back} />{!threadTitle && <span>{name}</span>}</button>
              {threadTitle && <h2 className="op-thread-title">{threadTitle}</h2>}
              {aside && !aside.typed && opened && opened.state !== "refused" && (
                <button type="button" className="yc-btn yc-btn--glass small op-aside" disabled={peek?.aside === "waiting"} onClick={() => void asideNow(opened.key)}>
                  <Mark svg={UI_ICON.check} />
                  <span className="yc-btn__label"><span>{peek?.aside === "waiting" ? w.asideWaiting : aside.verb}</span><span aria-hidden="true">{peek?.aside === "waiting" ? w.asideWaiting : aside.verb}</span></span>
                </button>
              )}
            </div>
            <div className="op-item-scroll" ref={itemBox} onScroll={noteScroll}>
              {!opened ? <p className="op-pick">{w.pick}</p> : (
                <div className="op-open" key={opened.key}>
                  {opened.state !== "open" && peek && <ViewPane view={peek.block} lang={lang} now={now} timeZone={zone} className={`${tokens} op-peek`} />}
                  {stateOf(opened)}
                </div>
              )}
            </div>
          </section>
        )}
      </div>
    </BigSheet>
  );
}

