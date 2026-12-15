import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import type { Lang } from "./language.ts";
import { LOGO, UI_ICON } from "../shell/icons.ts";
import { Layers, photoUrl } from "./wall.tsx";
import { greeting } from "../words.ts";

type Said = Record<Lang, ReactNode>;
const say = (en: ReactNode, nl: ReactNode = en): Said => ({ en, nl });

export function Mark({ svg, size }: { svg: string; size?: number }) {
  if (!size) return <span className="ico" dangerouslySetInnerHTML={{ __html: svg }} />;
  return <span className="ico" style={{ display: "inline-flex", flex: "none" }}
    dangerouslySetInnerHTML={{ __html: svg.replace("<svg ", `<svg width="${size}" height="${size}" `) }} />;
}

export const ICON: Record<string, string> = {
  sun: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#f59e3b"/><path d="M4 16.5h16" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/><path d="M7.5 16.5a4.5 4.5 0 0 1 9 0z" fill="#fff"/><path d="M12 6.5v2M6.6 9.1l1.3 1.3M17.4 9.1l-1.3 1.3" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/></svg>',
  weather: '<svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="yc-gw" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4aa3f0"/><stop offset="1" stop-color="#1f6fd1"/></linearGradient></defs><rect width="24" height="24" rx="6" fill="url(#yc-gw)"/><circle cx="9.5" cy="9.5" r="3.6" fill="#ffd84a"/><path d="M8 17.5h8.6a3 3 0 0 0 0-6 4 4 0 0 0-7.6 1.2A2.4 2.4 0 0 0 8 17.5z" fill="#fff"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#fff"/><path d="M0 6a6 6 0 0 1 6-6h12a6 6 0 0 1 6 6v1H0z" fill="#1a73e8"/><text x="12" y="19" text-anchor="middle" font-family="Instrument Sans, sans-serif" font-weight="700" font-size="10" fill="#1a73e8">19</text></svg>',
  bbc: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#111"/><g fill="#fff"><rect x="3.5" y="8.5" width="5" height="7"/><rect x="9.5" y="8.5" width="5" height="7"/><rect x="15.5" y="8.5" width="5" height="7"/></g><g font-family="Instrument Sans, sans-serif" font-weight="800" font-size="5.6" fill="#111" text-anchor="middle"><text x="6" y="14">B</text><text x="12" y="14">B</text><text x="18" y="14">C</text></g></svg>',
  trello: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#0c66e4"/><rect x="5" y="5" width="6" height="13" rx="1.6" fill="#fff"/><rect x="13" y="5" width="6" height="8" rx="1.6" fill="#fff"/></svg>',
  instagram: '<svg viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="yc-gi" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#feda75"/><stop offset=".35" stop-color="#fa7e1e"/><stop offset=".65" stop-color="#d62976"/><stop offset="1" stop-color="#4f5bd5"/></linearGradient></defs><rect width="24" height="24" rx="6" fill="url(#yc-gi)"/><rect x="5.5" y="5.5" width="13" height="13" rx="4" fill="none" stroke="#fff" stroke-width="1.8"/><circle cx="12" cy="12" r="3.1" fill="none" stroke="#fff" stroke-width="1.8"/><circle cx="16.2" cy="7.8" r="1" fill="#fff"/></svg>',
  gmail: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#fff"/><path d="M5 17V8l7 5 7-5v9" fill="none" stroke="#ea4335" stroke-width="2.2" stroke-linejoin="round"/></svg>',
  fx: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#123a8c"/><text x="12" y="16.5" text-anchor="middle" font-family="Instrument Sans, sans-serif" font-weight="700" font-size="12" fill="#ffd84a">€</text></svg>',
  stripe: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#635bff"/><text x="12" y="17" text-anchor="middle" font-family="Instrument Sans, sans-serif" font-weight="800" font-size="14" fill="#fff">S</text></svg>',
  strava: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#fc4c02"/><path d="M10.2 4 5.5 13.2h2.8l1.9-3.7 1.9 3.7h2.8zM14.1 13.2l-1.4 2.7-1.4-2.7H9.4l3.3 6.4 3.3-6.4z" fill="#fff"/></svg>',
  spotify: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#191414"/><circle cx="12" cy="12" r="7.5" fill="#1ed760"/><path d="M8 10c2.8-.9 5.6-.6 8 .7M8.5 12.6c2.2-.6 4.4-.4 6.3.6M9 15c1.6-.4 3.2-.3 4.6.4" fill="none" stroke="#191414" stroke-width="1.3" stroke-linecap="round"/></svg>',
  flight: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="24" height="24" rx="6" fill="#00a1de"/><path d="M5 13.5l14-5-2.2 2.6-6.3 1.6 1.4 4.3-1.6.5-2.4-3.9-2.3.6z" fill="#fff"/></svg>',
};

interface Tile {
  icon: string;
  src: Said;
  fig?: Said;
  live?: Said[];
  side?: Said;
  txt?: Said;
  small?: Said;
  rows?: Record<Lang, [string, string][]>;
  photo?: string;
  pos?: string;
  cap?: Said;
}

type RowTile = Tile & { key: string; w: number };

export const ROWS: { up: RowTile[]; down: RowTile[] } = {
  up: [
    { key: "weather-ny", w: 260, icon: "weather", src: say("Weather · New York", "Weer · New York"), fig: say("18°"), side: say(<>clear until<br />this evening</>, <>helder tot<br />vanavond</>) },
    { key: "calendar", w: 320, icon: "calendar", src: say("Google Calendar", "Google Agenda"), fig: say("48 min"), live: [say("47 min"), say("46 min"), say("45 min")], side: say(<>until the call<br />with Singapore</>, <>tot het gesprek<br />met Singapore</>) },
    { key: "bbc", w: 320, icon: "bbc", src: say("BBC News"), txt: say("Night trains return between Berlin and Paris", "Nachttreinen tussen Berlijn en Parijs rijden weer"), small: say("20 min ago", "20 min geleden") },
    { key: "instagram", w: 280, photo: "city-blue-hour", pos: "50% 60%", icon: "instagram", src: say("Instagram"), cap: say("Mira posted 6 photos from her trip", "Mira plaatste 6 foto's van haar reis") },
    { key: "trello", w: 300, icon: "trello", src: say("Trello · Launch", "Trello · Lancering"), rows: { en: [["Today", "Review the homepage"], ["Friday", "Send the press kit"]], nl: [["Vandaag", "Homepage nalopen"], ["Vrijdag", "Perskit versturen"]] } },
    { key: "weather-sg", w: 260, icon: "weather", src: say("Weather · Singapore", "Weer · Singapore"), fig: say("31°"), side: say(<><em>thunder</em><br />after 3 pm</>, <><em>onweer</em><br />na 15:00</>) },
  ],
  down: [
    { key: "gmail", w: 310, icon: "gmail", src: say("Gmail"), fig: say("3"), live: [say("4")], side: say(<>emails worth your time<br />Kenji: Thursday works</>, <>mails die ertoe doen<br />Kenji: donderdag kan ik</>) },
    { key: "fx", w: 270, icon: "fx", src: say("Euro to dollar", "Euro naar dollar"), fig: say("1.16", "1,16"), side: say(<>dollars<br /><em>+0.4%</em> this week</>, <>dollar<br /><em>+0,4%</em> deze week</>) },
    { key: "strava", w: 280, photo: "misty-forest", pos: "50% 50%", icon: "strava", src: say("Strava"), cap: say("Grunewald loop, Berlin · 14 km", "Rondje Grunewald, Berlijn · 14 km") },
    { key: "stripe", w: 300, icon: "stripe", src: say("Stripe · revenue", "Stripe · omzet"), fig: say("$18,420", "$18.420"), live: [say("$18,610", "$18.610"), say("$18,795", "$18.795")], side: say(<>this<br />month</>, <>deze<br />maand</>) },
    { key: "spotify", w: 300, icon: "spotify", src: say("Spotify"), txt: say("New episode of your favourite podcast", "Nieuwe aflevering van je favoriete podcast"), small: say("This morning · 34 min", "Vanochtend · 34 min") },
    { key: "flight", w: 320, icon: "flight", src: say("KL 835 · to Singapore", "KL 835 · naar Singapore"), fig: say("21:40"), side: say(<>boarding<br />gate E7</>, <>boarden<br />gate E7</>) },
  ],
};

const LIVE = [...ROWS.up, ...ROWS.down].filter((t) => t.live);

export function useRefreshing(on: boolean): Record<string, number> {
  const [steps, setSteps] = useState<Record<string, number>>({});
  useEffect(() => {
    if (!on) return;
    let ticks = 0, turn = 0;
    const every = setInterval(() => {
      if (document.hidden) return void (ticks = 0);
      if (++ticks % 3) return;
      const t = LIVE[turn++ % LIVE.length]!;
      setSteps((s) => ((s[t.key] ?? 0) >= t.live!.length ? s : { ...s, [t.key]: (s[t.key] ?? 0) + 1 }));
    }, 1500);
    return () => clearInterval(every);
  }, [on]);
  return steps;
}

function RollingFigure({ value }: { value: ReactNode }) {
  const [shown, setShown] = useState<{ now: ReactNode; old?: ReactNode; n: number }>({ now: value, n: 0 });
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    setShown((s) => ({ now: value, old: s.now, n: s.n + 1 }));
    const t = setTimeout(() => setShown((s) => ({ now: s.now, n: s.n })), 700);
    return () => clearTimeout(t);
  }, [value]);
  return (
    <b>
      {shown.old !== undefined && <span key={`old${shown.n}`} className="old">{shown.old}</span>}
      <span key={`now${shown.n}`} className={shown.n ? "new" : undefined}>{shown.now}</span>
    </b>
  );
}

export function RowTileView({ tile, lang, i, step = 0 }: { tile: RowTile; lang: Lang; i: number; step?: number }) {
  const style = { width: tile.w, "--i": Math.min(i, 7) } as CSSProperties;
  const src = <div className="src"><Mark svg={ICON[tile.icon]!} />{tile.src[lang]}</div>;
  if (tile.photo) {
    return (
      <div className="tile photo" style={{ ...style, backgroundImage: `url(${photoUrl(tile.photo)})`, backgroundPosition: tile.pos }}>
        {src}<div className="cap">{tile.cap![lang]}</div>
      </div>
    );
  }
  const fig = step && tile.live ? tile.live[step - 1]![lang] : tile.fig?.[lang];
  return (
    <div className="tile" style={style}>
      {step > 0 && <i className="glint" key={step} />}
      {src}
      {tile.fig && <div className="fig"><RollingFigure value={fig} /><span>{tile.side![lang]}</span></div>}
      {tile.txt && <div className="txt">{tile.txt[lang]}<small>{tile.small![lang]}</small></div>}
      {tile.rows && <div className="rows">{tile.rows[lang].map(([a, b]) => <div key={a}><i>{a}</i>{b}</div>)}</div>}
    </div>
  );
}

export type Kind = "p" | "b" | "pb";

const AT = { a: [764, 116, 300, 270], b: [1080, 116, 300, 270], c: [56, 470, 312, 300], d: [384, 470, 312, 300], e: [712, 470, 312, 300], f: [1040, 470, 340, 300] } as const;
type Slot = keyof typeof AT;

const TILE: Record<string, (city: string) => Tile> = {
  weather: (c) => ({ icon: "weather", src: say(`Weather · ${c}`, `Weer · ${c}`), fig: say("11°"), side: say(<>clear until<br />this evening</>, <>helder tot<br />vanavond</>) }),
  calendar: () => ({ icon: "calendar", src: say("Google Calendar", "Google Agenda"), rows: { en: [["09:30", "Stand-up"], ["11:00", "Call with Singapore"], ["16:30", "Dentist"]], nl: [["09:30", "Stand-up"], ["11:00", "Gesprek met Singapore"], ["16:30", "Tandarts"]] } }),
  news: () => ({ icon: "bbc", src: say("BBC News"), txt: say("Night trains return between Berlin and Paris", "Nachttreinen tussen Berlijn en Parijs rijden weer"), small: say("20 min ago", "20 min geleden") }),
  biz: () => ({ icon: "bbc", src: say("BBC Business"), txt: say("Asian markets open higher after a quiet week", "Aziatische beurzen openen hoger na een rustige week"), small: say("35 min ago", "35 min geleden") }),
  strava: () => ({ icon: "strava", photo: "misty-forest", src: say("Strava"), cap: say("Grunewald loop, Berlin · 14 km", "Rondje Grunewald, Berlijn · 14 km") }),
  sun: () => ({ icon: "sun", src: say("Daylight", "Daglicht"), fig: say("16:52"), side: say(<>sunset<br />6 h 40 of light left</>, <>zonsondergang<br />nog 6 u 40 licht</>) }),
  gmail: () => ({ icon: "gmail", src: say("Gmail"), fig: say("3"), side: say(<>emails worth<br />your time</>, <>mails die<br />ertoe doen</>) }),
  stripe: () => ({ icon: "stripe", src: say("Stripe · revenue", "Stripe · omzet"), fig: say("$18,420", "$18.420"), side: say(<>this<br />month</>, <>deze<br />maand</>) }),
  fx: () => ({ icon: "fx", src: say("Euro to dollar", "Euro naar dollar"), fig: say("1.16", "1,16"), side: say(<>dollars<br /><em>+0.4%</em> this week</>, <>dollar<br /><em>+0,4%</em> deze week</>) }),
  trello: () => ({ icon: "trello", src: say("Trello · Launch", "Trello · Lancering"), rows: { en: [["Today", "Review the homepage"], ["Friday", "Send the press kit"]], nl: [["Vandaag", "Homepage nalopen"], ["Vrijdag", "Perskit versturen"]] } }),
};

const SETS: Record<Kind, Record<Slot, string>> = {
  p: { a: "weather", b: "calendar", c: "news", d: "strava", e: "sun", f: "gmail" },
  b: { a: "calendar", b: "stripe", c: "biz", d: "fx", e: "trello", f: "gmail" },
  pb: { a: "weather", b: "calendar", c: "news", d: "stripe", e: "fx", f: "gmail" },
};

export const CANVAS_NAMES: Record<Lang, Record<Kind, string>> = {
  en: { p: "Morning", b: "Work", pb: "My day" },
  nl: { p: "Ochtend", b: "Werk", pb: "Mijn dag" },
};

const LINE: Record<Lang, Record<Kind, (city: string) => string>> = {
  en: { p: (c) => `Clear in ${c} until this evening. Your first call is at eleven.`, b: () => "Three meetings today. Revenue is up 4% on last week.", pb: (c) => `Clear in ${c} until this evening. Three meetings, the first at 9:30.` },
  nl: { p: (c) => `Helder in ${c} tot vanavond. Je eerste gesprek is om elf uur.`, b: () => "Drie afspraken vandaag. De omzet ligt 4% hoger dan vorige week.", pb: (c) => `Helder in ${c} tot vanavond. Drie afspraken, de eerste om 9:30.` },
};

const BAR: Record<Lang, Record<string, string>> = {
  en: { ideas: "Discover", arrange: "Arrange", sources: "Sources", settings: "Settings", help: "Help", ask: "Ask your assistant", askSub: "or build a widget" },
  nl: { ideas: "Ontdekken", arrange: "Indelen", sources: "Bronnen", settings: "Instellingen", help: "Help", ask: "Vraag je assistent", askSub: "of bouw een widget" },
};


function CanvasTile({ tile, at, lang, enter, i }: { tile: Tile; at: readonly number[]; lang: Lang; enter: boolean; i: number }) {
  const [x, y, w, h] = at;
  const [entering, setEntering] = useState(enter);
  useEffect(() => {
    if (!enter) return;
    let b = 0;
    const a = requestAnimationFrame(() => (b = requestAnimationFrame(() => setEntering(false))));
    return () => (cancelAnimationFrame(a), cancelAnimationFrame(b));
  }, [enter]);
  const style = { left: x, top: y, width: w, height: h, transitionDelay: enter ? `${i * 50}ms` : undefined, "--i": i } as CSSProperties;
  const src = <div className="src"><Mark svg={ICON[tile.icon]!} />{tile.src[lang]}</div>;
  if (tile.photo) {
    return <div className={`tile photo${entering ? " enter" : ""}`} style={{ ...style, backgroundImage: `url(${photoUrl(tile.photo)})` }}>{src}<div className="cap">{tile.cap![lang]}</div></div>;
  }
  return (
    <div className={`tile${entering ? " enter" : ""}`} style={style}>
      {src}
      {tile.fig && <div className="fig"><b>{tile.fig[lang]}</b><span>{tile.side![lang]}</span></div>}
      {tile.txt && <div className="txt">{tile.txt[lang]}<small>{tile.small![lang]}</small></div>}
      {tile.rows && <div className="rows">{tile.rows[lang].map(([a, b]) => <div key={a}><i>{a}</i>{b}</div>)}</div>}
    </div>
  );
}


export const kindOf = (personal: boolean, business: boolean): Kind => (personal && business ? "pb" : business ? "b" : "p");

function CanvasContent({ lang, kind, city, was, person }: { lang: Lang; kind: Kind; city: string; was?: Record<string, string>; person?: string }) {
  const set = SETS[kind];
  return (
    <>
      <div className="cv-hero"><h2>{greeting(lang, person)}</h2><p>{LINE[lang][kind](city)}</p></div>
      <div className="cv-tiles">
        {(Object.entries(set) as [Slot, string][]).map(([slot, key], i) => (
          <CanvasTile key={`${slot}-${key}`} tile={TILE[key]!(city)} at={AT[slot]} lang={lang} i={i} enter={was !== undefined && was[slot] !== key} />
        ))}
      </div>
    </>
  );
}

export function CanvasPreview({ lang, kind, city, name, wall, person, widgets }: {
  lang: Lang; kind: Kind; city: string; name: string; wall: string;
  person?: string;
  widgets?: string;
}) {
  const bar = BAR[lang];
  const before = useRef<Record<string, string> | undefined>(undefined);
  const was = before.current;
  useEffect(() => {
    before.current = SETS[kind];
  });
  return (
    <div className="cv" data-widgets={widgets}>
      <div className="wallset"><Layers background={wall} /></div>
      <div className="cv-bar">
        <div className="l">
          <span className="yc-logo"><Mark svg={LOGO} /></span>
          <span className="tabs"><span className="tab">{name}</span><span className="plus"><Mark svg={UI_ICON.plus} /></span></span>
        </div>
        <div className="r">
          <span className="ideas"><Mark svg={UI_ICON.discover} />{bar.ideas}</span>
          <span>{bar.arrange}</span><span>{bar.sources}</span>
          <span className="icon" title={bar.settings}><Mark svg={UI_ICON.settings} /></span>
          <span className="icon" title={bar.help}><Mark svg={UI_ICON.help} /></span>
        </div>
      </div>
      <CanvasContent lang={lang} kind={kind} city={city} was={was} person={person} />
      <div className="cv-dock">
        <span className="dock-open"><i className="spark"><Mark svg={UI_ICON.spark} /></i><span><b>{bar.ask}</b><small>{bar.askSub}</small></span></span>
      </div>
    </div>
  );
}
