import type { Lang } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { UI_ICON } from "../shell/icons.ts";

export type Maker = { team: true } | { team: false; login: string };

export const TEAM: Maker = { team: true };

const en = {
  made: "Made by Your Canvas",
  madeShort: "Made by YC",
  reviewed: "Reviewed by Your Canvas",
  reviewedShort: "Reviewed",
  by: (name: string) => `by ${name}`,
  team: "Your Canvas",
};

export type MadeByWords = typeof en;

const nl: MadeByWords = {
  made: "Gemaakt door Your Canvas",
  madeShort: "Gemaakt door YC",
  reviewed: "Gecontroleerd door Your Canvas",
  reviewedShort: "Gecontroleerd",
  by: (name: string) => `door ${name}`,
  team: "Your Canvas",
};

export const MADE_BY_WORDS: Record<Lang, MadeByWords> = { en, nl };

export function MadeByYC({ lang, short }: { lang: Lang; short?: boolean }) {
  const w = MADE_BY_WORDS[lang];
  return (
    <span className="mk-yc" role="img" aria-label={w.made} title={w.made}>
      <Mark svg={UI_ICON.made} /><span aria-hidden="true">{short ? w.madeShort : w.made}</span>
    </span>
  );
}

export function MadeBy({ lang, maker, long }: { lang: Lang; maker: Maker; long?: boolean }) {
  const w = MADE_BY_WORDS[lang];
  if (maker.team) {
    const mark = <span className="mk made"><Mark svg={UI_ICON.made} /><span>{w.made}</span></span>;
    return long ? <span className="by">{w.team}{mark}</span> : <span className="by">{mark}</span>;
  }
  return (
    <span className="by">
      {long ? maker.login : w.by(maker.login)}
      <span className="mk rev">
        <Mark svg={UI_ICON.reviewed} />{long ? <span>{w.reviewed}</span> : <><span aria-hidden="true">{w.reviewedShort}</span><span className="yc-sr-only">{w.reviewed}</span></>}
      </span>
    </span>
  );
}
