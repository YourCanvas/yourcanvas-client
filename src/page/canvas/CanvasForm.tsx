import { useRef, useState } from "react";
import type { Canvas, WallGiven } from "@yourcanvas/protocol/contracts/assistant-engine";
import { ownPhoto } from "../intro/first-canvas.ts";
import { ownUrl } from "../wall/own.ts";
import { Dialog } from "../components/Dialog.tsx";
import type { Lang } from "../intro/language.ts";
import { PHOTO_IDS } from "../../lib/canvases.ts";
import { COLOURS, type PhotoId, photoUrl } from "../intro/wall.tsx";
import { WORDS } from "../intro/words.ts";
import { SHELL_WORDS } from "../shell/words.ts";
import { message } from "../words.ts";
import { CANVAS_WORDS } from "./words.ts";

export const TEXT_COLOURS = { light: "#ffffff", dark: "#1c1b18" } as const;

export type FormMode = { kind: "new" } | { kind: "rename"; canvas: Canvas } | { kind: "restyle"; canvas: Canvas };

const UPLOAD = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4.5M7.5 9 12 4.5 16.5 9M4.5 14.5v2A3 3 0 0 0 7.5 19.5h9a3 3 0 0 0 3-3v-2" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>;

const valueOf = (wall: WallGiven) =>
  "photo" in wall ? `photo:${wall.photo}` : "own" in wall || "upload" in wall ? "own-photo" : COLOURS.includes(wall.colour as never) ? `colour:${wall.colour}` : "own-colour";

export function CanvasForm({ lang, mode, onDone, onImport, onClose }: {
  lang: Lang; mode: FormMode;
  onDone: (chosen: { name?: string; wall?: WallGiven; text?: string }) => Promise<void>;
  onImport?: () => void;
  onClose: () => void;
}) {
  const w = CANVAS_WORDS[lang];
  const intro = WORDS[lang];
  const was = mode.kind === "new" ? undefined : mode.canvas;
  const [name, setName] = useState(was?.name ?? "");
  const [wall, setWall] = useState<WallGiven>(was?.wall ?? { photo: "lake-mcdonald" });
  const [ownColour, setOwnColour] = useState("colour" in wall && !COLOURS.includes(wall.colour as never) ? wall.colour : "#3a5a78");
  const [own, setOwn] = useState<{ wall: WallGiven; shown?: string } | undefined>(was && "own" in was.wall ? { wall: was.wall, shown: ownUrl(was.wall.own) } : undefined);
  const file = useRef<HTMLInputElement>(null);
  const upload = async (f: File | undefined) => {
    if (!f) return;
    setProblem(undefined);
    try {
      const data = await ownPhoto(f);
      const picked = { wall: { upload: data.slice(data.indexOf(",") + 1) }, shown: data };
      setOwn(picked);
      setWall(picked.wall);
    } catch {
      setProblem(intro.canvas.notImage);
    } finally {
      if (file.current) file.current.value = "";
    }
  };
  const [text, setText] = useState(was?.text ?? TEXT_COLOURS.light);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const value = valueOf(wall);
  const naming = mode.kind !== "restyle";
  const styling = mode.kind !== "rename";
  const trimmed = name.trim();
  const nameOk = !naming || (trimmed.length > 0 && trimmed.length <= 60);
  const title = mode.kind === "new" ? w.form.newTitle : mode.kind === "rename" ? w.form.renameTitle(mode.canvas.name) : w.form.restyleTitle(mode.canvas.name);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nameOk) return setProblem(w.form.nameWrong);
    setBusy(true);
    setProblem(undefined);
    try {
      await onDone({ ...(naming ? { name: trimmed } : {}), ...(styling ? { wall, text } : {}) });
    } catch (error) {
      setProblem(message(error));
      setBusy(false);
    }
  };

  return (
    <Dialog title={title} onClose={onClose} closeLabel={SHELL_WORDS[lang].close} className="cv-form-dialog">
      <form className="cv-form" onSubmit={(e) => void submit(e)} noValidate>
        {naming && (
          <div className="grp">
            <label className="lbl" htmlFor="cv-name">{w.form.name}</label>
            <input className="in" id="cv-name" value={name} maxLength={60} placeholder={w.untitled} data-autofocus
              aria-invalid={!nameOk && problem !== undefined} onChange={(e) => setName(e.target.value)} />
          </div>
        )}
        {styling && (
          <>
            <fieldset className="grp">
              <legend className="lbl">{w.form.image}</legend>
              <div className="sw">
                {(PHOTO_IDS as PhotoId[]).map((id) => (
                  <label key={id} style={{ backgroundImage: `url("${photoUrl(id)}")` }} title={intro.photos[id]}>
                    <input type="radio" name="cv-wall" value={`photo:${id}`} aria-label={intro.photos[id]} checked={value === `photo:${id}`}
                      data-autofocus={!naming && value === `photo:${id}` ? true : undefined} onChange={() => setWall({ photo: id })} />
                  </label>
                ))}
                <button type="button" className={`wide up${own?.shown ? " has" : ""}${value === "own-photo" ? " on" : ""}`} style={own?.shown ? { backgroundImage: `url("${own.shown}")` } : undefined}
                  aria-pressed={value === "own-photo"} onClick={() => (own && value !== "own-photo" ? setWall(own.wall) : file.current?.click())}>
                  {UPLOAD}<span>{own ? (value === "own-photo" ? intro.canvas.change : w.form.yourPhoto) : intro.canvas.upload}</span>
                </button>
                <input ref={file} type="file" accept="image/*" hidden onChange={(e) => void upload(e.target.files?.[0])} />
              </div>
            </fieldset>
            <fieldset className="grp">
              <legend className="lbl">{w.form.colour}</legend>
              <div className="sw colours">
                {COLOURS.map((c) => (
                  <label key={c} style={{ background: c }} title={intro.colours[c]}>
                    <input type="radio" name="cv-wall" value={`colour:${c}`} aria-label={intro.colours[c]} checked={value === `colour:${c}`} onChange={() => setWall({ colour: c })} />
                  </label>
                ))}
                <label className="wide own">
                  <input type="radio" name="cv-wall" value="own-colour" aria-label={w.form.own} checked={value === "own-colour"} onChange={() => setWall({ colour: ownColour })} />
                  <input type="color" value={ownColour} aria-label={w.form.own} onChange={(e) => {
                    const c = e.target.value.toLowerCase();
                    setOwnColour(c);
                    setWall({ colour: c });
                  }} />
                  <span>{w.form.own}</span>
                </label>
              </div>
            </fieldset>
            <fieldset className="grp">
              <legend className="lbl">{w.form.text}</legend>
              <div className="ink" role="radiogroup" aria-label={w.form.text}>
                {(Object.keys(TEXT_COLOURS) as (keyof typeof TEXT_COLOURS)[]).map((k) => (
                  <label key={k} className={`ink-pick ${k}`}>
                    <input type="radio" name="cv-text" value={TEXT_COLOURS[k]} checked={text === TEXT_COLOURS[k]} onChange={() => setText(TEXT_COLOURS[k])} />
                    <span className="swatch" aria-hidden="true">Aa</span>{k === "light" ? w.form.light : w.form.dark}
                  </label>
                ))}
              </div>
            </fieldset>
          </>
        )}
        {problem && <p className="oops" role="alert">{problem}</p>}
        {onImport && <button type="button" className="cv-import" onClick={onImport}>{w.form.import}</button>}
        <div className="yc-actions yc-dialog-actions">
          <button type="button" className="yc-button" onClick={onClose}>{w.form.cancel}</button>
          <button type="submit" className="yc-button yc-button--primary" disabled={busy}>{mode.kind === "new" ? w.form.make : w.form.save}</button>
        </div>
      </form>
    </Dialog>
  );
}
