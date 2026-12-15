import { type MouseEvent, useEffect, useState } from "react";
import type { Client } from "../../lib/client.ts";
import { cleanName, NAME_MOST, nameOf } from "../../lib/name.ts";
import { unmadeFirstCanvas } from "./first-canvas.ts";
import { keepName, keptName } from "./kept-name.ts";
import type { Lang } from "./language.ts";
import { at } from "./motion.ts";
import { Arrow, Back, BtnLabel, useScale } from "./parts.tsx";
import { CANVAS_NAMES, CanvasPreview, kindOf } from "./placeholders.tsx";
import { wallBackground, type WallChoice } from "./wall.tsx";
import type { Words } from "./words.ts";

export function NameStep({ w, lang, client, go, next, wall, onName }: {
  w: Words; lang: Lang; client?: Client; go: (hash: string) => void; next: string; wall: WallChoice;
  onName: (name: string | undefined) => void;
}) {
  const t = w.name;
  const [name, setName] = useState(() => keptName() ?? "");
  const { frame, scale } = useScale();
  useEffect(() => {
    if (!client || keptName() !== undefined) return;
    let gone = false;
    nameOf(client).then((n) => !gone && n !== null && setName((typed) => typed || n), () => {});
    return () => void (gone = true);
  }, [client]);

  const first = unmadeFirstCanvas();
  const kind = kindOf(first?.personal ?? true, first?.business ?? false);
  const leave = (keep: boolean) => (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return;
    e.preventDefault();
    keepName(keep ? name : null);
    onName(keep ? cleanName(name) ?? undefined : undefined);
    go(next);
  };

  return (
    <>
      <main className="left name-step m-stagger">
        <Back href="#/welcome" label={w.back} go={go} style={at(0)} />
        <h1 id="name-title" style={at(1)}>{t.title}</h1>
        <form className="grp" style={at(2)} onSubmit={(e) => {
          e.preventDefault();
          keepName(name);
          onName(cleanName(name) ?? undefined);
          go(next);
        }}>
          <label className="lbl" htmlFor="person-name">{t.label}</label>
          <input className="in" id="person-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={NAME_MOST}
            autoComplete="given-name" spellCheck={false} aria-describedby="name-hint" />
          <p className="name-hint" id="name-hint">{t.hint}</p>
        </form>
        <div className="next-row" style={at(3)}>
          <a className="yc-btn yc-btn--light" href={next} onClick={leave(true)}><BtnLabel>{t.next}<Arrow /></BtnLabel></a>
          <a className="alt" href={next} onClick={leave(false)}>{t.skip}</a>
        </div>
      </main>
      <div className="frame m-frame" aria-hidden="true" ref={frame} style={{ "--scale": scale } as React.CSSProperties}>
        <div inert>
          <CanvasPreview lang={lang} kind={kind} city={first?.city?.trim() || w.canvas.city} name={first?.name?.trim() || CANVAS_NAMES[lang][kind]}
            wall={wallBackground(wall)} person={cleanName(name) ?? undefined} />
        </div>
      </div>
    </>
  );
}
