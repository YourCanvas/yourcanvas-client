import { type FormEvent, useEffect, useState } from "react";
import { type Place, type SetupState, warnedOnce } from "../../lib/connect.ts";
import { parsePairingLink } from "../../lib/pairing.ts";
import type { Pairing, Paired } from "./Intro.tsx";
import { at } from "./motion.ts";
import { Back, BtnLabel } from "./parts.tsx";
import { UI_ICON } from "../shell/icons.ts";
import { canUseCamera } from "./camera.ts";
import { deviceName } from "./phone.ts";
import { Mark } from "./placeholders.tsx";
import { computer, gigabytes } from "./setup-words.ts";
import type { Lang } from "./language.ts";
import type { Words } from "./words.ts";


const groups = (hex: string) => hex.match(/.{1,4}/g)!.join(" ");

const canScanHere = () => canUseCamera() && matchMedia("(pointer: coarse)").matches;

const hostOf = (link: string) => {
  try {
    return new URL(parsePairingLink(link).home.address).hostname;
  } catch {
    return "";
  }
};

const SHOWN_MS = 1600;

export function checkFirst(place: Place, link: string | undefined): string | undefined {
  if (!link || !warnedOnce(place) || !matchMedia("(pointer: coarse)").matches) return undefined;
  try {
    return parsePairingLink(link).certificate ?? undefined;
  } catch {
    return undefined;
  }
}

function notHereLead(w: Words, lang: Lang, setup: SetupState | undefined): string[] | undefined {
  if (setup?.kind !== "none") return undefined;
  const n = w.pair.notHere;
  const why = setup.why === "disk" ? n.disk(gigabytes(setup.need ?? 0, lang))
    : setup.why === "processor" || setup.why === "macos" || setup.why === "kvm" || setup.why === "memory" || setup.why === "glibc" || setup.why === "systemd"
      || setup.why === "windows10" || setup.why === "windowsArm" || setup.why === "windowsMemory" || setup.why === "wslMemory" || setup.why === "wslPolicy" || setup.why === "wslNested" ? n[setup.why] : undefined;
  return why === undefined ? undefined : [setup.linux ? computer(why) : why, n.instead];
}

export function PairStep({ w, lang, place, paired, link, found, setup, pairing, download, onPair, go, after, back }: {
  w: Words; lang: Lang; place: Place; paired?: Paired; link?: string; pairing: Pairing;
  back: string;
  download?: string;
  setup?: SetupState;
  found?: string;
  onPair: (link: string, name: string) => Promise<void>; go: (hash: string, o?: { replace?: boolean }) => void;
  after: (client: Paired["client"]) => Promise<string>;
}) {
  const [text, setText] = useState(link ?? found ?? "");
  const [name, setName] = useState(() => deviceName(w, place));
  const [tooOld, setTooOld] = useState(false);
  useEffect(() => void place.tooOld?.().then(setTooOld), [place]);
  let certificate: string | undefined;
  try {
    certificate = (text && parsePairingLink(text).certificate) || undefined;
  } catch {}

  useEffect(() => {
    if (!paired) return;
    let gone = false;
    const shown = new Promise((r) => setTimeout(r, SHOWN_MS));
    void Promise.all([after(paired.client), shown]).then(([to]) => gone || go(to, { replace: true }));
    return () => void (gone = true);
  }, [paired]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void onPair(text, name.trim() || deviceName(w, place));
  };
  const connecting = pairing.busy && (link !== undefined || found !== undefined) && !pairing.problem;
  const check = !paired && !pairing.busy && !pairing.problem && !tooOld ? checkFirst(place, link) : undefined;
  const lead = notHereLead(w, lang, setup) ?? [w.pair.lead];

  return (
    <main className="pair-step">
      {!paired && !pairing.busy && <Back href={back} label={w.back} go={go} />}
      <section className="pairing solid-card yc-trusted m-stagger" aria-labelledby="pair-title">
        <h1 id="pair-title" style={at(0)}>{check ? w.pair.check.title : w.pair.title}</h1>
        {check ? (
          <div className="pair-check" style={at(1)}>
            <p className="pair-lead">{w.pair.check.warned}</p>
            <p className="pair-lead">{w.pair.check.compare}</p>
            <code className="pair-print">{groups(check).split(" ").map((g, i) => <span key={i}>{g}</span>)}</code>
            <p className="pair-fine">{w.pair.check.same}</p>
            <button type="button" className="yc-btn yc-btn--light" onClick={() => void onPair(link!, deviceName(w, place))}><BtnLabel>{w.pair.connect}</BtnLabel></button>
          </div>
        ) : paired || connecting ? (
          <p className={`pair-state${paired ? " done" : ""}`} role="status" style={at(1)}>
            <span className="dot" aria-hidden="true" />{paired ? w.pair.paired : w.pair.pairing}
          </p>
        ) : (
          <form onSubmit={submit} style={at(1)}>
            {!found && lead.map((line) => <p key={line} className="pair-lead">{line}</p>)}
            {tooOld && <p className="oops" role="alert">{place.phone ? w.pair.webviewTooOld : w.pair.browserTooOld}</p>}
            {found ? (
              <div className="pair-found">
                <span className="pair-found-mark"><Mark svg={UI_ICON.server} /></span>
                <span className="pair-found-what"><b>{w.pair.home}</b><code>{hostOf(found)}</code></span>
                <span className="pair-found-tag"><i aria-hidden="true" />{w.pair.found}</span>
              </div>
            ) : (
              <label className="grp">
                <span className="lbl">{w.pair.link}</span>
                <input className="in mono" name="link" value={text} onChange={(e) => setText(e.target.value)} autoComplete="off" spellCheck={false} required />
              </label>
            )}
            {certificate && warnedOnce(place) && <p className="pair-fine">{w.pair.fingerprint} <code>{groups(certificate)}</code></p>}
            <label className="grp">
              <span className="lbl">{w.pair.name}</span>
              <input className="in" name="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
            </label>
            {pairing.problem && <p className="oops" role="alert">{pairing.problem}</p>}
            {download && <a className="plain pair-again" href={download} target="_blank" rel="noreferrer">{w.pair.download}</a>}
            <button className="yc-btn yc-btn--light" disabled={pairing.busy || tooOld}><BtnLabel>{pairing.busy ? w.pair.connecting : w.pair.connect}</BtnLabel></button>
            {!found && canScanHere() && <a className="plain pair-again" href="#/welcome/scan" onClick={(e) => (e.preventDefault(), go("#/welcome/scan"))}>{w.pair.scanInstead}</a>}
            {found && <a className="plain pair-again" href="#/welcome/scan" onClick={(e) => (e.preventDefault(), go("#/welcome/scan", { replace: true }))}>{w.pair.scanAgain}</a>}
          </form>
        )}
      </section>
    </main>
  );
}
