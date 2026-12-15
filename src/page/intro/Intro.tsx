import { type ReactNode, useEffect, useRef, useState } from "react";
import { homeHasCanvas } from "../../lib/canvases.ts";
import type { Client } from "../../lib/client.ts";
import type { Place, SetupState } from "../../lib/connect.ts";
import type { PairedDevice } from "../../lib/device-key.ts";
import { appOlder } from "../../lib/errors.ts";
import { message } from "../words.ts";
import { Dialog } from "../components/Dialog.tsx";
import { BtnLabel } from "./parts.tsx";
import { AiStep } from "./AiStep.tsx";
import { CanvasStep } from "./CanvasStep.tsx";
import { unmadeFirstCanvas as chosenFirstCanvas } from "./first-canvas.ts";
import { keptName, sendKeptName } from "./kept-name.ts";
import { type Lang } from "./language.ts";
import { LanguagePicker } from "./LanguagePicker.tsx";
import { useLeave } from "./motion.ts";
import type { Lock } from "../live.tsx";
import { NameStep } from "./NameStep.tsx";
import { NEEDS_PAIRING, nextStep, type Step, STEPS } from "./order.ts";
import { checkFirst, PairStep } from "./PairStep.tsx";
import { deviceName } from "./phone.ts";
import { canUseCamera } from "./camera.ts";
import { ScanStep } from "./ScanStep.tsx";
import { SetupStep } from "./SetupStep.tsx";
import { Starting, untilAnswers } from "./starting.tsx";
import { LOGO } from "../shell/icons.ts";
import { solidOf, useSurface } from "../shell/look.ts";
import { Mark } from "./placeholders.tsx";
import { SignInStep, HARNESS_OF } from "./SignInStep.tsx";
import { DEFAULT_WALL, Wall, type WallChoice } from "./wall.tsx";
import { Welcome } from "./Welcome.tsx";
import { WORDS } from "./words.ts";

export type Paired = { device: PairedDevice; client: Client };

const unmadeFirstCanvas = () => chosenFirstCanvas() !== undefined;

function redirect(route: string[], paired: boolean): string | undefined {
  const [step = "", harness = ""] = route;
  if (!(STEPS as readonly string[]).includes(step) || (step === "" && route.length > 1)) return "#/welcome";
  if (!paired && NEEDS_PAIRING.includes(step as Step)) return "#/welcome/pair";
  if (step === "sign-in" && !HARNESS_OF[harness]) return "#/welcome/ai";
  return undefined;
}

export interface Pairing {
  busy: boolean;
  problem?: string;
  error?: unknown;
}

function IntroFrame({ lang, setLang, step, wall, first, paired, leaving, children }: {
  lang: Lang; setLang: (l: Lang) => void; step: string; wall: WallChoice; first: boolean;
  paired?: Paired; leaving?: boolean; children: ReactNode;
}) {
  const surface = useSurface();
  return (
    <div className={`intro yc-base${leaving ? " m-leave" : ""}`} data-step={step || "welcome"} data-paired={paired ? "" : undefined}
      data-cards={solidOf(surface) === "paper" ? "light" : undefined} data-pictures={surface === "paper" ? "light" : undefined}>
      <Wall choice={wall} soft={step !== ""} first={first} />
      <header className="top">
        <span className="yc-logo" role="img" aria-label="Your Canvas"><Mark svg={LOGO} /><span aria-hidden="true">Your <b>Canvas</b></span></span>
        <LanguagePicker lang={lang} label={WORDS[lang].language} onChoose={setLang} />
      </header>
      {children}
    </div>
  );
}

export function KeyRecovery({ place, lang, setLang, onPaired, onForgotten }: {
  place: Place; lang: Lang; setLang: (l: Lang) => void; onPaired(p: Paired): Promise<void>; onForgotten(): void;
}) {
  const w = WORDS[lang].pair.keyShut;
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const act = async (action: "retry" | "replace") => {
    if (busy) return;
    setFailed(false);
    setBusy(true);
    try {
      if (action === "replace" && confirm) {
        await place.forget(true);
        onForgotten();
      } else {
        const paired = await place.load();
        if (paired) await onPaired(paired);
        else setFailed(true);
      }
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const cancel = () => {
    if (!busy) { setFailed(false); setConfirm(false); }
  };
  return <IntroFrame lang={lang} setLang={setLang} step="pair" wall={DEFAULT_WALL} first={false}>
    <main className="pair-step">
      <section className="pairing solid-card yc-trusted" aria-labelledby="key-title">
        <h1 id="key-title">{w.title}</h1>
        <div className="pair-check">
          <p className="pair-lead">{w.lead}</p>
          {!confirm && failed && <p className="oops" role="alert">{w.retryFailed}</p>}
          <button type="button" className="yc-btn yc-btn--light" disabled={busy} onClick={() => void act("retry")}><BtnLabel>{w.retry}</BtnLabel></button>
          <button type="button" className="plain pair-again" disabled={busy} onClick={() => { setFailed(false); setConfirm(true); }}>{w.replace}</button>
        </div>
      </section>
    </main>
    {confirm && <Dialog title={w.confirm} closeLabel={WORDS[lang].scan.close} className="yc-trusted enc" onClose={cancel} actions={<>
      <button type="button" className="yc-button" data-autofocus disabled={busy} onClick={cancel}>{w.keep}</button>
      <button type="button" className="yc-button yc-button--danger" disabled={busy} onClick={() => void act("replace")}>{w.forget}</button>
    </>}>
      <p>{w.effect}</p>
      <p>{w.warning}</p>
      {failed && <p className="wrong" role="alert">{w.failed}</p>}
    </Dialog>}
  </IntroFrame>;
}

export function Intro({ place, route, paired, link, problem, lost, onPaired, lang, setLang, lock = "unknown" }: {
  place: Place; route: string[]; paired?: Paired; link?: string;
  problem?: string; lost?: string;
  onPaired: (p: Paired) => void; lang: Lang; setLang: (l: Lang) => void;
  lock?: Lock;
}) {
  const w = WORDS[lang];
  const step = route[0] ?? "";
  const { leaving, go } = useLeave(route.join("/"));
  const [wall, setWall] = useState<WallChoice>(() => chosenFirstCanvas()?.wall ?? DEFAULT_WALL);
  const [first] = useState(step === "");
  const [person, setPerson] = useState(() => keptName());
  const [pairing, setPairing] = useState<Pairing>({ busy: false, problem: lost ?? problem });
  const [found, setFound] = useState<string>();
  const [download, setDownload] = useState<string>();
  useEffect(() => {
    setDownload(undefined);
    if (!appOlder(pairing.error) || !place.download) return;
    let gone = false;
    void place.download().then((address) => gone || setDownload(address));
    return () => void (gone = true);
  }, [pairing.error, place]);
  useEffect(() => {
    if (step === "" || step === "scan") setFound(undefined);
  }, [step]);
  const away = redirect(route, paired !== undefined);
  const [setup, setSetup] = useState<SetupState>();
  const [asked, setAsked] = useState(false);
  const [awaitingStartAnswer, setAwaitingStartAnswer] = useState(false);
  const thisMac = place.thisMac;
  useEffect(() => {
    if (!thisMac || paired) return;
    void thisMac.state().then(setSetup, () => {}).finally(() => setAsked(true));
  }, [paired === undefined]);
  useEffect(() => {
    if ((step !== "name" && step !== "canvas") || paired || setup?.kind !== "possible") return;
    const { linux, windows } = setup;
    setSetup({ kind: "running", stage: "copy", progress: 0, fetched: 0, download: setup.download, removable: false, ...(linux ? { linux } : {}), ...(windows ? { windows } : {}) });
    setAwaitingStartAnswer(true);
    const answered = () => void setAwaitingStartAnswer(false);
    void thisMac!.start().then((s) => (answered(), setSetup(s)), () => (answered(), void thisMac!.state().then(setSetup, () => {})));
  }, [step, setup?.kind]);
  useEffect(() => {
    if (setup?.kind === "done" && !paired) {
      void place.load().then((p) => p && onPaired(p), () => {});
      return;
    }
    if (setup?.kind !== "running" || awaitingStartAnswer || paired) return;
    let gone = false;
    let look: ReturnType<typeof setTimeout> | undefined;
    const poll = () => {
      look = setTimeout(() => {
        void thisMac!.state().then((s) => {
          if (!gone) setSetup(s);
        }, () => {}).finally(() => {
          if (!gone) poll();
        });
      }, 700);
    };
    poll();
    return () => {
      gone = true;
      clearTimeout(look);
    };
  }, [setup?.kind, awaitingStartAnswer, paired]);
  const settingUp = setup?.kind === "running" || setup?.kind === "failed" || setup?.kind === "done";
  const again = () => void thisMac?.start().then(setSetup, () => {});

  useEffect(() => {
    if (away) location.replace(away);
  }, [away]);
  const [waking, setWaking] = useState<"waiting" | "late">();
  useEffect(() => {
    if (lock === "locked") return void setWaking("waiting");
    if (lock !== "open" || waking !== "waiting" || !paired) return;
    let gone = false;
    void untilAnswers(paired.client, () => gone).then((answers) => gone || setWaking(answers ? undefined : "late"));
    return () => void (gone = true);
  }, [lock, waking, paired]);
  const asks = lock === "open" && !waking;
  const lockNow = useRef(lock);
  lockNow.current = lock;
  const shown = useRef(false);
  const at = route.join("/");
  useEffect(() => {
    if (away) return;
    if (!shown.current) return void (shown.current = true);
    const heading = document.querySelector<HTMLElement>(".intro main h1");
    heading?.setAttribute("tabindex", "-1");
    heading?.focus({ preventScroll: true });
  }, [at, away]);

  const pair = async (text: string, name: string) => {
    setPairing({ busy: true });
    try {
      onPaired(await place.pair(text, name));
      setPairing({ busy: false });
    } catch (error) {
      setPairing({ busy: false, error });
    }
  };
  useEffect(() => {
    if (!link || paired) return;
    void (async () => {
      if (checkFirst(place, link) || (await place.tooOld?.())) location.replace("#/welcome/pair");
      else void pair(link, deviceName(w, place));
    })();
  }, [link]);
  useEffect(() => {
    if (paired) void sendKeptName(paired.client);
  }, [paired, at]);

  const shownBefore = useRef<string>(undefined);
  const shownNow = useRef(step);
  if (shownNow.current !== step) (shownBefore.current = shownNow.current), (shownNow.current = step);
  const choseFirstCanvas = () => unmadeFirstCanvas() || shownBefore.current === "canvas";

  const next = (from: Step) => nextStep(from, { paired: paired !== undefined, firstCanvas: choseFirstCanvas(), settingUp });
  const computerAnswerPending = thisMac !== undefined && !paired && (!asked || setup?.kind === "possible");
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!held || (step === "canvas" && computerAnswerPending)) return;
    setHeld(false);
    if (step === "canvas") go(next("canvas"));
  }, [held, computerAnswerPending, step]);
  const afterPairing = async (client: Client) => {
    if (choseFirstCanvas()) return nextStep("pair", { paired: true, firstCanvas: true });
    return nextStep("pair", { paired: true, firstCanvas: false, homeHasCanvas: await homeHasCanvas(client) !== "no" });
  };

  return (
    <IntroFrame lang={lang} setLang={setLang} step={step} wall={wall} first={first} paired={paired} leaving={leaving}>
      {!away && step === "" && (
        <Welcome key="welcome" w={w} lang={lang} go={go} next={next("")} connect={!paired && !link} phone={place.phone && !paired ? { scan: canUseCamera() } : undefined} />
      )}
      {!away && step === "scan" && (
        <ScanStep key="scan" w={w} go={go} back={place.phone ? "#/welcome" : "#/welcome/pair"} onFound={(l) => (setFound(l), setPairing({ busy: false }))} />
      )}
      {!away && step === "name" && <NameStep key="name" w={w} lang={lang} client={paired?.client} go={go} next={next("name")} wall={wall} onName={setPerson} />}
      {!away && step === "canvas" && <CanvasStep key="canvas" w={w} lang={lang} go={go} next={next("canvas")} wall={wall} setWall={setWall} person={person} hold={computerAnswerPending ? () => setHeld(true) : undefined} held={held} />}
      {!away && step === "setup" && <SetupStep key="setup" lang={lang} setup={thisMac ? setup : { kind: "none", why: "elsewhere", removable: false }} paired={paired !== undefined} onAgain={again} go={go} next={next("setup")} />}
      {!away && step === "pair" && (
        <PairStep key={`pair ${found ?? ""}`} w={w} lang={lang} place={place} setup={setup} paired={paired} link={link} found={link ? undefined : found} pairing={pairing.error === undefined ? pairing : { ...pairing, problem: message(pairing.error, lang) }} download={download} onPair={pair} go={go} after={afterPairing}
          back={choseFirstCanvas() ? "#/welcome/canvas" : "#/welcome"} />
      )}
      {!away && paired && (step === "ai" || step === "sign-in") && !asks && waking && (
        <main className="pair-step"><Starting w={w} late={waking === "late"} onAgain={() => setWaking("waiting")} /></main>
      )}
      {!away && paired && asks && step === "ai" && <AiStep key="ai" w={w} lang={lang} client={paired.client} go={go} next={next("ai")} />}
      {!away && paired && asks && step === "sign-in" && (
        <SignInStep key={`sign-in-${route[1]}`} w={w} client={paired.client} harness={HARNESS_OF[route[1]!]!} go={go} next={next("sign-in")} locking={() => lockNow.current === "locked"} />
      )}
    </IntroFrame>
  );
}
