import { useEffect, useRef, useState } from "react";
import { UI_ICON } from "../shell/icons.ts";
import { type CameraTrouble, qrReader, startCamera } from "./camera.ts";
import { at } from "./motion.ts";
import { isPairingLink } from "./phone.ts";
import { BtnLabel } from "./parts.tsx";
import { Mark } from "./placeholders.tsx";
import type { Words } from "./words.ts";


const LOOK_MS = 150;

const CAMERA_OFF = '<svg viewBox="0 0 20 20" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l14 14"/><path d="M7.5 5.5h4l1.2-1.8h2.8a2 2 0 0 1 2 2v7.8M15.6 15.5H4.5a2 2 0 0 1-2-2V7.5a2 2 0 0 1 2-2"/><path d="M8.3 9a2.6 2.6 0 0 0 3.6 3.6"/></g></svg>';

export function ScanStep({ w, go, back, onFound }: {
  w: Words; go: (hash: string, o?: { replace?: boolean }) => void;
  back: string;
  onFound: (link: string) => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [trouble, setTrouble] = useState<CameraTrouble>();
  const [notOurs, setNotOurs] = useState(false);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let gone = false;
    let stop = () => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    setTrouble(undefined);
    void (async () => {
      try {
        const [stopCamera, read] = await Promise.all([startCamera(video.current!), qrReader()]);
        stop = stopCamera;
        if (gone) return stop();
        const look = async () => {
          const text = (await read(video.current!).catch(() => undefined))?.trim();
          if (gone) return;
          if (text && isPairingLink(text)) {
            stop();
            onFound(text);
            return go("#/welcome/pair", { replace: true });
          }
          if (text) setNotOurs(true);
          timer = setTimeout(() => void look(), LOOK_MS);
        };
        void look();
      } catch (error) {
        if (!gone) setTrouble(typeof error === "string" ? (error as CameraTrouble) : "failed");
      }
    })();
    return () => {
      gone = true;
      clearTimeout(timer);
      stop();
    };
  }, [round]);

  const paste = (e: React.MouseEvent) => (e.preventDefault(), go("#/welcome/pair", { replace: true }));
  const close = (e: React.MouseEvent) => (e.preventDefault(), go(back, { replace: true }));
  const where = (words: readonly string[]) => <>{words[0]} <b>{words[1]}</b>{words[2] ? ` ${words[2]}` : "."}</>;

  return (
    <main className={`scan-step${trouble ? " cannot" : ""}`}>
      <video ref={video} className="scan-video" muted playsInline aria-label={w.scan.camera} />
      {trouble ? (
        <section className="pairing solid-card yc-trusted scan-card m-stagger" aria-labelledby="scan-title">
          <span className="scan-mark" style={at(0)}><Mark svg={CAMERA_OFF} /></span>
          <h1 id="scan-title" style={at(1)}>{w.scan[`${trouble}Title`]}</h1>
          <p className="pair-lead" style={at(2)}>{w.scan[`${trouble}Text`]}</p>
          <div className="scan-acts" style={at(3)}>
            {trouble === "none" ? (
              <a className="yc-btn yc-btn--light" href="#/welcome/pair" onClick={paste}><BtnLabel>{w.scan.paste}</BtnLabel></a>
            ) : (
              <>
                <button type="button" className="yc-btn yc-btn--light" onClick={() => setRound((n) => n + 1)}><BtnLabel>{w.scan.again}</BtnLabel></button>
                <a className="plain" href="#/welcome/pair" onClick={paste}>{w.scan.paste}</a>
              </>
            )}
          </div>
        </section>
      ) : (
        <>
          <div className={`scan-aim${notOurs ? " wrong" : ""}`} aria-hidden="true"><i /><i /><i /><i /></div>
          {notOurs ? (
            <div className="scan-said not-ours" role="status">
              <b>{w.scan.notOurs}</b>
              <span>{where(w.scan.notOursWhere)}</span>
            </div>
          ) : (
            <div className="scan-said" role="status">
              <b>{w.scan.look}</b>
              <span>{where(w.scan.where)}</span>
            </div>
          )}
          <a className="scan-paste" href="#/welcome/pair" onClick={paste}>{w.scan.paste}</a>
        </>
      )}
      <a className="scan-close" href={back} aria-label={w.scan.close} onClick={close}><Mark svg={UI_ICON.close} /></a>
    </main>
  );
}
