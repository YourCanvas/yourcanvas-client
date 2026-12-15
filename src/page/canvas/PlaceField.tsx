import { useEffect, useId, useState } from "react";
import type { Catalogue } from "@yourcanvas/protocol/contracts/connection-engine";
import type { Place } from "@yourcanvas/protocol/widget/settings";
import { cityOf } from "../../lib/name.ts";
import type { Lang } from "../intro/language.ts";
import { useLive, useRead } from "../live.tsx";
import { lookUpPlace, Stopped } from "../ideas/add.ts";
import { Label } from "../ideas/Ideas.tsx";
import { IDEAS_WORDS } from "../ideas/words.ts";
import { message } from "../words.ts";

const same = (a: Place, b: Place | undefined) => !!b && a.name === b.name && a.latitude === b.latitude && a.longitude === b.longitude;

export function PlaceField({ lang, value, onChange, labelledBy, disabled, variant }: {
  lang: Lang; value: Place | undefined; onChange: (p: Place, fits: boolean) => void; labelledBy: string; disabled?: boolean; variant: "customise" | "ideas";
}) {
  const w = IDEAS_WORDS[lang].place;
  const live = useLive();
  const id = useId();
  const [name, setName] = useState("");
  const [looking, setLooking] = useState(false);
  const [found, setFound] = useState<{ q: string; places: Place[] } | string>();
  const [added, setAdded] = useState<string>();
  const notAdded = !live.packages.some((p) => p.id === "places");
  const catalogue = useRead((c) => (notAdded ? c.engine<Catalogue>("GET", `/catalogue?language=${encodeURIComponent(lang)}`) : Promise.resolve(undefined)), [lang, notAdded], ["catalogue"]);
  const placesName = catalogue.data?.sources.find((s) => s.id === "places")?.name ?? "places";
  useEffect(() => {
    if (value) return;
    let gone = false;
    cityOf(live.client).then((city) => gone || (city && setName((typed) => typed || city)), () => {});
    return () => void (gone = true);
  }, [live.client]);
  const ideas = variant === "ideas";
  const look = async () => {
    const q = name.trim();
    if (!q || looking || disabled) return;
    setLooking(true);
    setFound(undefined);
    if (value) onChange(value, false);
    let picked = false;
    try {
      const got = await lookUpPlace(live.client, q, lang);
      if (got.added) setAdded(got.added);
      setFound({ q, places: got.places });
      if (got.places.length === 1) (onChange(got.places[0]!, true), (picked = true));
      else if (got.places.length > 1) picked = true;
    } catch (error) {
      if (error instanceof Stopped && error.kept.length) setAdded(error.kept[0]);
      setFound(error instanceof Stopped ? IDEAS_WORDS[lang].stopped(error.message) : message(error));
    } finally {
      setLooking(false);
      if (!picked && value) onChange(value, true);
      live.refresh();
    }
  };
  const help = notAdded || added ? (added ? w.added(added) : w.brings(placesName)) : undefined;
  const wrong = typeof found === "string" ? found : found?.places.length === 0 ? w.none(found.q) : undefined;
  const places = typeof found === "object" ? found.places : [];
  const at = places.findIndex((p) => same(p, value));
  const where = value && w.where(value.region === value.name ? { ...value, region: null } : value);
  return (
    <div className={ideas ? "place-field" : "wi-under place-field"}>
      {value && places.length === 0 && (
        <p className="place-now">{value.name}{where && <small>{where}</small>}</p>
      )}
      <div className="field-row">
        <input id={`${id}-name`} className={ideas ? undefined : "cust-field"} aria-labelledby={labelledBy} value={name} placeholder={w.placeholder} autoComplete="off" spellCheck={false}
          disabled={disabled} maxLength={100} enterKeyHint="search" aria-describedby={help ? `${id}-help` : undefined}
          onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), void look())} />
        <button type="button" className={ideas ? "yc-btn yc-btn--glass small" : "cust-chip wi-look"} disabled={!name.trim() || looking || disabled} onClick={() => void look()}>
          {ideas ? <Label text={looking ? w.looking : w.look} /> : looking ? w.looking : w.look}
        </button>
      </div>
      {help && (ideas ? <small id={`${id}-help`}>{help}</small> : <p className="cust-note" id={`${id}-help`}>{help}</p>)}
      {wrong && <p className={ideas ? "wrong" : "cust-wrong"} role="alert">{wrong}</p>}
      {places.length > 0 && (
        <div className={ideas ? "choices" : "wi-choices"} role="radiogroup" aria-label={w.pick}>
          <span className="pick" aria-hidden="true">{w.pick}</span>
          {places.map((p, i) => (
            <button key={i} type="button" role="radio" aria-checked={i === at} tabIndex={i === (at < 0 ? 0 : at) ? 0 : -1} disabled={disabled}
              onClick={() => onChange(p, true)}
              onKeyDown={(e) => {
                const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
                if (!step) return;
                e.preventDefault();
                const next = (Math.max(0, at) + step + places.length) % places.length;
                onChange(places[next]!, true);
                ((e.currentTarget.parentElement!.querySelectorAll("[role=radio]")[next]) as HTMLElement).focus();
              }}>
              {p.name}<small>{w.where(p)}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
