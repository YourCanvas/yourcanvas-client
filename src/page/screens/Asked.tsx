import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Message } from "../../lib/types.ts";
import { type Asked, asking, useAsking, waitsIn } from "../asking.ts";
import { wallPiece } from "../builder/try.tsx";
import { useForm } from "../canvas/grid.ts";
import type { Shown } from "../builder/options.tsx";
import { useRead } from "../live.tsx";
import { TileAlone } from "../canvas/CanvasView.tsx";
import { CANVAS_WORDS } from "../canvas/words.ts";
import type { ChatWords } from "../chat-words.ts";
import type { Lang } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { useLive } from "../live.tsx";
import { UI_ICON } from "../shell/icons.ts";

export type Sent = NonNullable<Message["widgets"]>[number];

export type Opened = { chip: number } | { message: number; index: number };

export const nameOf = (name: string, lang: Lang, text: boolean) => name || (text ? CANVAS_WORDS[lang].text.name : CANVAS_WORDS[lang].emptyTile);

export type Wall = { style: CSSProperties; text: string };

export function DrawnPicture({ item, width: most, high, lang, wall, label, onWords }: {
  item: Asked; width: number; lang: Lang; wall: Wall; label?: string; onWords?: (words: string) => void;
  high?: number;
}) {
  const { width: tw, height: th } = item.size;
  const width = high && (th * most) / tw > high ? Math.max(1, Math.round((tw * high) / th)) : most;
  const height = Math.max(1, Math.round((th * width) / tw));
  const k = (width * 0.82) / tw;
  const inner = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (!onWords || !inner.current) return;
    const parts = [...inner.current.querySelectorAll<HTMLElement>(".yc-w > .yc-w-bd, .yc-w > .yc-w-ft")];
    onWords(parts.flatMap((p) => p.innerText.split("\n")).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join(" · "));
  });
  return (
    <span className="ask-pic" style={{ width, height, ...wall.style }} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <span className="ask-pic-in" ref={inner} style={{ transform: `translate(${width * 0.09}px, ${height * 0.09}px) scale(${k})` }}>
        <TileAlone tile={item.drawn} line={item.line} look={item.look} lang={lang} width={tw} height={th} text={wall.text} around={item.around} />
      </span>
    </span>
  );
}

const kept = new Map<string, Promise<{ picture: string; width: number; height: number }>>();

export function KeptPicture({ message, index, width, drawn, label }: { message: number; index: number; width: number; drawn: boolean; label?: string }) {
  const { client } = useLive();
  const [got, setGot] = useState<{ picture: string; width: number; height: number }>();
  useEffect(() => {
    if (!drawn) return;
    const key = `${message}:${index}`;
    let promise = kept.get(key);
    if (!promise) {
      promise = client.assistant<{ picture: string; width: number; height: number }>("conversation.picture", { message, index });
      kept.set(key, promise);
      promise.catch(() => kept.delete(key));
    }
    let gone = false;
    promise.then((p) => gone || setGot(p), () => {});
    return () => void (gone = true);
  }, [message, index, drawn]);
  const height = got ? Math.max(1, Math.round((got.height * width) / got.width)) : Math.round(width * 0.8);
  return (
    <span className="ask-pic kept" style={{ width, height }} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {got && <img alt="" src={`data:image/png;base64,${got.picture}`} width={width} height={height} />}
    </span>
  );
}

export function Chips({ w, lang, items, wall, opened, onOpen, onRemove }: {
  w: ChatWords; lang: Lang; items: Asked[]; wall: Wall; opened?: number;
  onOpen: (tile: number) => void; onRemove: (tile: number) => void;
}) {
  const touch = matchMedia("(pointer: coarse)").matches;
  return (
    <div className="ask-refs">
      {items.map((i) => {
        const name = nameOf(i.name, lang, i.drawn.kind === "text");
        return (
          <span key={i.tile} className={`ask-ref${opened === i.tile ? " open" : ""}`}>
            <button type="button" className="ask-open" aria-label={w.ask.openChip(name)} aria-expanded={opened === i.tile} onClick={() => onOpen(i.tile)}>
              <DrawnPicture item={i} width={touch ? 32 : 28} high={touch ? 32 : 28} lang={lang} wall={wall} />
              <span className="ask-name">{name}</span>
            </button>
            <button type="button" className="ask-x" aria-label={w.ask.takeOut(name)} onClick={() => onRemove(i.tile)}><Mark svg={UI_ICON.close} /></button>
          </span>
        );
      })}
    </div>
  );
}

export function Pills({ w, lang, message, opened, onOpen }: { w: ChatWords; lang: Lang; message: Message; opened?: Opened; onOpen: (o: Opened) => void }) {
  const widgets = message.widgets ?? [];
  if (!widgets.length) return null;
  return (
    <p className="ask-on">
      <span className="yc-sr-only">{w.ask.about}</span>
      {widgets.map((x, index) => {
        const name = nameOf(x.name, lang, x.kind === "text");
        const picture = <KeptPicture message={message.id} index={index} width={24} drawn={x.picture} />;
        if (x.removed) return <span key={index} className="ask-pill gone">{picture}<span className="ask-name">{name}</span><small>· {w.ask.removed}</small></span>;
        const open = !!opened && "message" in opened && opened.message === message.id && opened.index === index;
        return (
          <button key={index} type="button" className={`ask-pill${open ? " open" : ""}`} aria-expanded={open} aria-label={w.ask.openChip(name)}
            onClick={() => onOpen({ message: message.id, index })}>
            {picture}<span className="ask-name">{name}</span>
          </button>
        );
      })}
    </p>
  );
}

export function Gets({ w, lang, picture, name, text, canvas, sources, shows, sent, note, onClose }: {
  w: ChatWords; lang: Lang; picture: ReactNode; name: string; text: boolean; canvas: string | null; sources: string[]; shows: string;
  sent: boolean;
  note?: string;
  onClose: () => void;
}) {
  const box = useRef<HTMLElement>(null);
  const from = useRef<Element | null>(null);
  useEffect(() => {
    from.current = document.activeElement;
    box.current?.querySelector<HTMLElement>(".ask-x")?.focus({ preventScroll: true });
    return () => void (from.current instanceof HTMLElement && from.current.isConnected && from.current.focus({ preventScroll: true }));
  }, []);
  useLayoutEffect(() => {
    const el = box.current!;
    const fit = () => {
      const heads = [...(el.closest("#dock-panel") ?? document).querySelectorAll(".dp-head, .talk-head")].map((h) => h.getBoundingClientRect().bottom);
      el.style.maxHeight = `${Math.max(0, Math.min(480, el.getBoundingClientRect().bottom - Math.max(0, ...heads) - 8))}px`;
    };
    fit();
    addEventListener("resize", fit);
    return () => removeEventListener("resize", fit);
  }, []);
  const n = nameOf(name, lang, text);
  return (
    <section className="ask-gets" ref={box} aria-label={w.ask.gets} onKeyDown={(e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    }}>
      <header>
        <h3>{w.ask.gets}</h3>
        <button type="button" className="ask-x" aria-label={w.close} onClick={onClose}><Mark svg={UI_ICON.close} /></button>
      </header>
      <div className="two">
        {picture}
        <dl>
          <div><dt>{w.ask.widget}</dt><dd>{canvas ? w.ask.on(n, canvas) : n}</dd></div>
          <div><dt>{w.ask.sources}</dt><dd>{sources.length ? sources.join(" · ") : w.ask.noSources}</dd></div>
          <div><dt>{sent ? w.ask.showed : w.ask.shows}</dt><dd className="shows">{shows || w.ask.showsNothing}</dd></div>
        </dl>
      </div>
      <p className="note">{note ?? (sent ? w.ask.noteSent : w.ask.note)}</p>
    </section>
  );
}

export function useAskedField(here: number | undefined, w: ChatWords, lang: Lang, canvases: Shown, messages: Message[] = []) {
  const { zone } = useLive();
  const state = useAsking();
  const mine = waitsIn(state, here);
  const items = mine ? state.items : [];
  const form = useForm();
  const touch = matchMedia("(pointer: coarse)").matches;
  const wall: Wall = { style: wallPiece(canvases.shown), text: canvases.shown?.text ?? "#ffffff" };
  const [opened, setOpened] = useState<Opened>();
  const [words, setWords] = useState<Record<number, string>>({});
  const standing = useRead((c) => (items.length ? c.assistant<{ tiles: { id: number; canvases: number[] }[] }>("tile.list") : Promise.resolve(undefined)), [items.length > 0], ["canvases"]);
  useEffect(() => {
    if (standing.data && items.length) asking.keepOnly(new Set(standing.data.tiles.filter((t) => t.canvases.length).map((t) => t.id)));
  }, [standing.data]);
  const chip = opened && "chip" in opened ? items.find((i) => i.tile === opened.chip) : undefined;
  const pill = opened && "message" in opened ? messages.find((m) => m.id === opened.message)?.widgets?.[opened.index] : undefined;
  const width = touch || form === "narrow" ? 132 : 168;
  const close = () => setOpened(undefined);
  const gets = chip
    ? <Gets w={w} lang={lang} name={chip.name} text={chip.drawn.kind === "text"} canvas={chip.canvas} sources={chip.sources} shows={words[chip.tile] ?? ""} sent={false} onClose={close}
      picture={<DrawnPicture item={chip} width={width} lang={lang} wall={wall} label={w.ask.pictureOf(nameOf(chip.name, lang, chip.drawn.kind === "text"))} onWords={(t) => words[chip.tile] !== t && setWords((x) => ({ ...x, [chip.tile]: t }))} />} />
    : pill && opened && "message" in opened
      ? <Gets w={w} lang={lang} name={pill.name} text={pill.kind === "text"} canvas={pill.canvas} sources={pill.sources} shows={pill.shows} sent onClose={close}
        note={pill.picture ? undefined : messages.find((m) => m.id === opened.message)?.endedAt === null ? w.ask.drawing : w.ask.noPicture}
        picture={<KeptPicture message={opened.message} index={opened.index} width={width} drawn={pill.picture} label={w.ask.pictureOf(nameOf(pill.name, lang, pill.kind === "text"))} />} />
      : undefined;
  return {
    items,
    opened,
    open: (o: Opened) => setOpened((now) => (JSON.stringify(now) === JSON.stringify(o) ? undefined : o)),
    gets,
    chips: items.length ? <Chips w={w} lang={lang} items={items} wall={wall} opened={chip?.tile} onOpen={(tile) => setOpened((now) => (now && "chip" in now && now.chip === tile ? undefined : { chip: tile }))}
      onRemove={(tile) => asking.remove(tile)} /> : undefined,
    note: mine && state.gone ? w.ask.gone(state.gone) : undefined,
    focus: mine && state.focus,
    payload: (): Record<string, unknown> => (items.length ? {
      widgets: items.map((i) => {
        const written = i.write().slice(0, 40).map((l) => l.slice(0, 500));
        const side = (n: number) => Math.min(1440, Math.max(80, n));
        const size = i.sizeNow();
        return { tile: i.tile, width: side(size.width), height: side(size.height), ...(written.length ? { written } : {}) };
      }),
      narrow: form === "narrow", lang, timeZone: zone,
    } : {}),
  };
}
