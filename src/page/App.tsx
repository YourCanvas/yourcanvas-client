import { useEffect, useState } from "react";
import { homeHasCanvas } from "../lib/canvases.ts";
import type { Client } from "../lib/client.ts";
import { KeyLost, KeyShut, linkInAddress, type Place } from "../lib/connect.ts";
import type { PairedDevice } from "../lib/device-key.ts";
import { BootLate } from "./boot.tsx";
import { AnnouncerProvider } from "./components/Announcer.tsx";
import { readFirstCanvas } from "./intro/first-canvas.ts";
import { Intro, KeyRecovery, type Paired } from "./intro/Intro.tsx";
import { WORDS } from "./intro/words.ts";
import { useLanguage } from "./intro/language.ts";
import { type Lock, LiveProvider } from "./live.tsx";
import { Locked } from "./security/Locked.tsx";
import { useRoute } from "./shell/route.ts";
import { Shell } from "./shell/Shell.tsx";
import { Updates } from "./shell/Updates.tsx";
import { message } from "./words.ts";

type Phase =
  | { kind: "loading" }
  | { kind: "keyShut" }
  | { kind: "unpaired"; problem?: string; lost?: string; link?: string }
  | { kind: "paired"; device: PairedDevice; client: Client };

export function App({ place }: { place: Place }) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });
  const route = useRoute();
  const [lang, setLang] = useLanguage();
  const [lock, setLock] = useState<Lock>("unknown");

  const opened = async (loaded: Paired | undefined) => {
    if (loaded && /^#?\/?$/.test(location.hash) && !readFirstCanvas()) {
      if (await homeHasCanvas(loaded.client.within(8_000)) === "no") location.replace("#/welcome");
    }
    setPhase(loaded ? { kind: "paired", ...loaded } : { kind: "unpaired" });
  };

  useEffect(() => {
    const link = place.where === "browser" ? linkInAddress() : undefined;
    const onLink = () => {
      if (place.where !== "browser") return;
      const again = linkInAddress();
      if (again) {
        setPhase({ kind: "unpaired", link: again });
        location.replace("#/welcome");
      }
    };
    window.addEventListener("hashchange", onLink);
    if (link) {
      setPhase({ kind: "unpaired", link });
      location.replace("#/welcome");
    } else {
      place.load().then(
        opened,
        (error) => setPhase(error instanceof KeyShut ? { kind: "keyShut" }
          : error instanceof KeyLost ? { kind: "unpaired", lost: WORDS[lang].pair.keyLost }
          : { kind: "unpaired", problem: message(error) }),
      );
    }
    return () => window.removeEventListener("hashchange", onLink);
  }, [place]);

  const intro = phase.kind === "unpaired" || (phase.kind === "paired" && route[0] === "welcome");
  useEffect(() => {
    if (phase.kind !== "unpaired" || route[0] === "welcome" || location.hash.startsWith("#/welcome")) return;
    location.replace(phase.problem || phase.lost ? "#/welcome/pair" : "#/welcome");
  }, [phase, route[0]]);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const lost = (why: string) => {
    void place.forget().catch(() => {});
    setPhase({ kind: "unpaired", lost: why });
  };

  const introduction = (
    <AnnouncerProvider>
      <Intro place={place} route={route[0] === "welcome" ? route.slice(1) : []} paired={phase.kind === "paired" ? phase : undefined}
        link={phase.kind === "unpaired" ? phase.link : undefined} problem={phase.kind === "unpaired" ? phase.problem : undefined}
        lost={phase.kind === "unpaired" ? phase.lost : undefined}
        onPaired={(p) => setPhase({ kind: "paired", ...p })} lang={lang} setLang={setLang} lock={lock} />
    </AnnouncerProvider>
  );
  return (
    <>
      {phase.kind === "keyShut" && (
        <KeyRecovery place={place} lang={lang} setLang={setLang} onPaired={opened}
          onForgotten={() => { location.replace("#/welcome/pair"); setPhase({ kind: "unpaired" }); }} />
      )}
      {intro && introduction}
      <BootLate words={WORDS[lang].starting} />
      {phase.kind === "paired" && (
        <LiveProvider client={phase.client} device={phase.device} where={place.where} lang={lang} onLost={lost} onLock={setLock} locked={Locked} frame={Updates}>
          {!intro && (
            <div className="yc-app">
              <AnnouncerProvider>
                <Shell lang={lang} onPairAgain={place.phone ? () => (setPhase({ kind: "unpaired" }), location.replace("#/welcome/scan")) : undefined}
                  onPairElsewhere={place.phone ? undefined : () => void place.forget(true).catch(() => {}).then(() => (setPhase({ kind: "unpaired" }), location.replace("#/welcome/pair")))} />
              </AnnouncerProvider>
            </div>
          )}
        </LiveProvider>
      )}
    </>
  );
}
