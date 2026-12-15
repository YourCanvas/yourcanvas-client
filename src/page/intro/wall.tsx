import { useEffect, useRef, useState } from "react";
import cityBlueHour from "../wall/city-blue-hour.webp";
import denali from "../wall/denali.webp";
import lakeMcdonald from "../wall/lake-mcdonald.webp";
import mistyForest from "../wall/misty-forest.webp";
import seaOfCloud from "../wall/sea-of-cloud.webp";
import valleyCloud from "../wall/valley-cloud.webp";
import { WALL_COLOURS } from "../../lib/canvases.ts";
import { bootDone, bootShown } from "../boot.tsx";
import type { Words } from "./words.ts";

export type PhotoId = keyof Words["photos"];
type ColourId = keyof Words["colours"];

const URLS: Record<PhotoId, string> = {
  "lake-mcdonald": lakeMcdonald, "sea-of-cloud": seaOfCloud, "city-blue-hour": cityBlueHour,
  "misty-forest": mistyForest, "valley-cloud": valleyCloud, denali,
};
export const COLOURS: ColourId[] = [...WALL_COLOURS];

export const photoUrl = (id: string) => URLS[id as PhotoId] ?? lakeMcdonald;

export type WallChoice = { photo: PhotoId } | { colour: string } | { own: string };

export const DEFAULT_WALL: WallChoice = { photo: "lake-mcdonald" };

export function wallBackground(w: WallChoice): string {
  if ("colour" in w) return w.colour;
  if ("own" in w) return `url("${w.own}") 50% 50% / cover`;
  return `url("${photoUrl(w.photo)}") 50% 52% / cover`;
}

function useDecoded(background: string): string {
  const [decoded, setDecoded] = useState(background);
  useEffect(() => {
    const url = /url\("([^"]+)"\)/.exec(background)?.[1];
    if (!url) return setDecoded(background);
    let gone = false;
    const img = new Image();
    img.src = url;
    void img.decode().catch(() => {}).then(() => gone || setDecoded(background));
    return () => void (gone = true);
  }, [background]);
  return decoded;
}

export function Layers({ background }: { background: string }) {
  const [layers, setLayers] = useState([{ n: 0, background }]);
  const fading = useRef<ReturnType<typeof setTimeout>>(undefined);
  const decoded = useDecoded(background);
  useEffect(() => {
    if (decoded !== background) return;
    setLayers((now) => {
      if (now[now.length - 1]!.background === background) return now;
      if (fading.current) return [...now.slice(0, -1), { ...now[now.length - 1]!, background }];
      return [...now, { n: now[now.length - 1]!.n + 1, background }];
    });
  }, [decoded]);
  useEffect(() => {
    if (layers.length < 2 || fading.current) return;
    fading.current = setTimeout(() => {
      fading.current = undefined;
      setLayers((now) => now.slice(-1));
    }, 650);
  }, [layers]);
  useEffect(() => () => clearTimeout(fading.current), []);
  return <>{layers.map((l, i) => <i key={l.n} className={i > 0 ? "layer-new" : undefined} style={{ background: l.background }} />)}</>;
}

export function Wall({ choice, soft, first }: { choice: WallChoice; soft: boolean; first: boolean }) {
  const background = wallBackground(choice);
  const [overBoot] = useState(bootShown);
  // A timer, as a window out of sight may end no animation.
  useEffect(() => {
    if (!overBoot) return;
    const done = setTimeout(bootDone, first ? 1700 : 700);
    return () => clearTimeout(done);
  }, []);
  return (
    <div className={`wall${soft ? " soft" : ""}${first ? " first" : ""}${overBoot ? " over-boot" : ""}`} aria-hidden="true">
      <div className="wall-soft"><Layers background={background} /></div>
      <div className="wall-sharp"><Layers background={background} /></div>
    </div>
  );
}
