import { useEffect, useRef, useState } from "react";
import { keepFirstCanvas, ownPhoto, unmadeFirstCanvas } from "./first-canvas.ts";
import type { Lang } from "./language.ts";
import { at } from "./motion.ts";
import { Arrow, Back, BtnLabel, useScale } from "./parts.tsx";
import { CANVAS_NAMES, CanvasPreview, type Kind, kindOf } from "./placeholders.tsx";
import { PHOTO_IDS } from "../../lib/canvases.ts";
import { COLOURS, type PhotoId, photoUrl, wallBackground, type WallChoice } from "./wall.tsx";
import type { Words } from "./words.ts";
import { useLook, useSurface } from "../shell/look.ts";

const UPLOAD = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4.5M7.5 9 12 4.5 16.5 9M4.5 14.5v2A3 3 0 0 0 7.5 19.5h9a3 3 0 0 0 3-3v-2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;

const valueOf = (wall: WallChoice) =>
  "photo" in wall ? `photo:${wall.photo}` : "own" in wall ? "own-photo" : COLOURS.includes(wall.colour as never) ? `colour:${wall.colour}` : "own-colour";

export function CanvasStep({ w, lang, go, next: after, wall, setWall, person, hold, held }: {
  w: Words; lang: Lang; go: (hash: string) => void;
  next: string;
  wall: WallChoice; setWall: (wall: WallChoice) => void;
  person?: string;
  hold?: () => void;
  held?: boolean;
}) {
  const t = w.canvas;
  const kept = useRef(unmadeFirstCanvas()).current;
  const [city, setCity] = useState<string | undefined>(kept?.city);
  const [personal, setPersonal] = useState(kept?.personal ?? true);
  const [business, setBusiness] = useState(kept?.business ?? false);
  const kind: Kind = kindOf(personal, business);
  const [name, setName] = useState<string | undefined>(kept?.name);
  const [own, setOwn] = useState<string | undefined>("own" in wall ? wall.own : undefined);
  const [ownColour, setOwnColour] = useState("colour" in wall && !COLOURS.includes(wall.colour as never) ? wall.colour : "#3a5a78");
  const [problem, setProblem] = useState<string>();
  const file = useRef<HTMLInputElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const colourTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const { frame, scale } = useScale();
  const [look, setLook] = useLook();
  const surface = useSurface();
  const cityShown = city?.trim() || t.city;
  const nameShown = name?.trim() || CANVAS_NAMES[lang][kind];
  const value = valueOf(wall);

  const pick = (next: WallChoice) => {
    setWall(next);
  };
  // React's onChange is the input event; the picker's closing is the native change event.
  const takeOwnColour = (c = picker.current?.value ?? ownColour) => {
    clearTimeout(colourTimer.current);
    setOwnColour(c);
    pick({ colour: c });
  };
  const take = useRef(takeOwnColour);
  take.current = takeOwnColour;
  useEffect(() => {
    const el = picker.current!;
    const input = () => {
      setOwnColour(el.value);
      clearTimeout(colourTimer.current);
      colourTimer.current = setTimeout(() => take.current(el.value), 1500);
    };
    const change = () => take.current(el.value);
    el.addEventListener("input", input);
    el.addEventListener("change", change);
    return () => {
      el.removeEventListener("input", input);
      el.removeEventListener("change", change);
      clearTimeout(colourTimer.current);
    };
  }, []);
  const toggle = (which: "p" | "b") => {
    const on = which === "p" ? personal : business;
    if (on && kind.length === 1) return;
    (which === "p" ? setPersonal : setBusiness)(!on);
  };
  const upload = async (f: File | undefined) => {
    if (!f) return;
    setProblem(undefined);
    try {
      const data = await ownPhoto(f);
      setOwn(data);
      pick({ own: data });
    } catch {
      setProblem(t.notImage);
    } finally {
      if (file.current) file.current.value = "";
    }
  };
  const next = (empty: boolean) => (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.preventDefault();
    if (!keepFirstCanvas({ name: nameShown, city: city?.trim() ?? "", personal, business, wall, empty }) && "own" in wall) return setProblem(t.tooLarge);
    if (hold) return hold();
    go(after);
  };

  return (
    <>
      <main className="left m-stagger">
        <Back href="#/welcome/name" label={w.back} go={go} style={at(0)} />
        <h1 style={at(1)}>{t.title}</h1>
        <div className="grp" style={at(2)}>
          <label className="lbl" htmlFor="city">{t.wake}</label>
          <input className="in" id="city" autoComplete="address-level2" value={city ?? ""} placeholder={t.city} maxLength={100} onChange={(e) => setCity(e.target.value)} />
        </div>
        <div className="for" role="group" aria-label={t.forLabel} style={at(3)}>
          <button type="button" aria-pressed={personal} onClick={() => toggle("p")}><span>{t.personal}</span><small>{t.personalSub}</small></button>
          <button type="button" aria-pressed={business} onClick={() => toggle("b")}><span>{t.business}</span><small>{t.businessSub}</small></button>
        </div>
        <div className="for looks" role="group" aria-label={t.widgets} style={at(4)}>
          <span className="lbl" aria-hidden="true">{t.widgets}</span>
          {(["glass", "paper"] as const).map((s) => (
            <button key={s} type="button" aria-pressed={surface === s} onClick={() => setLook({ ...look, surface: s })}><span>{t[s]}</span></button>
          ))}
        </div>
        <div className="grp" style={at(4)}>
          <label className="lbl" htmlFor="name">{t.name}</label>
          <input className="in" id="name" value={name ?? CANVAS_NAMES[lang][kind]} onChange={(e) => setName(e.target.value)} />
        </div>
        <fieldset className="grp" style={at(5)}>
          <legend className="lbl">{t.image}</legend>
          <div className="sw">
            {(PHOTO_IDS as PhotoId[]).map((id) => (
              <label key={id} style={{ backgroundImage: `url("${photoUrl(id)}")` }} title={w.photos[id]}>
                <input type="radio" name="wall" value={`photo:${id}`} aria-label={w.photos[id]} checked={value === `photo:${id}`} onChange={() => pick({ photo: id })} />
              </label>
            ))}
            <button type="button" className={`wide up${own ? " has" : ""}${value === "own-photo" ? " on" : ""}`} style={own ? { backgroundImage: `url("${own}")` } : undefined}
              aria-pressed={value === "own-photo"} onClick={() => file.current?.click()}>
              {UPLOAD}<span>{own ? t.change : t.upload}</span>
            </button>
            <input ref={file} type="file" accept="image/*" hidden onChange={(e) => void upload(e.target.files?.[0])} />
          </div>
          {problem && <p className="oops" role="alert">{problem}</p>}
        </fieldset>
        <fieldset className="grp" style={at(6)}>
          <legend className="lbl">{t.colour}</legend>
          <div className="sw colours">
            {COLOURS.map((c) => (
              <label key={c} style={{ background: c }} title={w.colours[c]}>
                <input type="radio" name="wall" value={`colour:${c}`} aria-label={w.colours[c]} checked={value === `colour:${c}`} onChange={() => pick({ colour: c })} />
              </label>
            ))}
            <label className="wide own">
              <input type="radio" name="wall" value="own-colour" aria-label={t.own} checked={value === "own-colour"} onChange={() => takeOwnColour()} />
              <input type="color" ref={picker} defaultValue={ownColour} aria-label={t.own} onClick={() => takeOwnColour()} />
              <span>{t.own}</span>
            </label>
          </div>
        </fieldset>
        <div className="next-row" style={at(7)}>
          <a className="yc-btn yc-btn--light" href={after} onClick={next(false)} aria-busy={held || undefined}><BtnLabel>{t.next}<Arrow /></BtnLabel></a>
          <a className="alt" href={after} onClick={next(true)}>{t.empty}</a>
        </div>
      </main>
      <div className="frame m-frame" role="img" aria-label={t.preview(nameShown)} ref={frame} style={{ "--scale": scale } as React.CSSProperties}>
        <div inert>
          <CanvasPreview lang={lang} kind={kind} city={cityShown} name={nameShown} wall={wallBackground(wall)} person={person} widgets={surface} />
        </div>
      </div>
    </>
  );
}
