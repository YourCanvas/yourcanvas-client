import { useId, useMemo, useState } from "react";
import { answer } from "../../lib/errors.ts";
import { useAnnounce } from "../components/Announcer.tsx";
import { CITY_MOST, cityOf, cleanCity, cleanName, NAME_MOST, setCity, setName } from "../../lib/name.ts";
import { deviceZone, setPersonZone } from "../../lib/zone.ts";
import { ASSISTANT_WORDS } from "../assistant/words.ts";
import { Rows, RowSwitch, SRow } from "../components/Setting.tsx";
import { Page } from "../components/Page.tsx";
import { type Lang, LANGUAGES, useLanguage } from "../intro/language.ts";
import { useLive, useRead } from "../live.tsx";
import { noticesInApp, switchPageNotices, switchProgramNotices, type NoticePermission } from "../notices.ts";
import { usePersonName } from "../person.ts";
import { settingsWords, type SettingsWords } from "../settings/words.ts";
import { message } from "../words.ts";

const MINUTE = 60_000;

function LanguageRow({ w }: { w: SettingsWords }) {
  const [lang, choose] = useLanguage();
  return (
    <SRow name={w.general.language} nameId="general-language"
      end={<select className="yc-select" aria-labelledby="general-language" value={lang} onChange={(e) => choose(e.target.value as Lang)}>
        {LANGUAGES.map((l) => <option key={l.id} value={l.id} lang={l.id}>{l.name}</option>)}
      </select>} />
  );
}

function TimeZoneRow({ w, here }: { w: SettingsWords; here: string }) {
  const { client, zone, setZone } = useLive();
  const device = deviceZone();
  const ids = useId();
  const [problem, setProblem] = useState<string>();
  const zones = useMemo(() => [...new Set([device, zone, "UTC", ...(Intl.supportedValuesOf?.("timeZone") ?? [])])], [device, zone]);
  const choose = async (next: string) => {
    setProblem(undefined);
    try {
      setZone(await setPersonZone(client, next));
    } catch (error) {
      setProblem(message(error));
    }
  };
  return (
    <SRow name={w.general.timeZone} nameId={`${ids}-name`} subId={`${ids}-sub`} wrong={problem !== undefined}
      sub={problem ?? (zone === device ? w.general.timeZoneSub : w.general.deviceIn(here, device))}
      end={<select className="yc-select" aria-labelledby={`${ids}-name`} aria-describedby={`${ids}-sub`} value={zone} onChange={(e) => void choose(e.target.value)}>
        {zones.map((z) => <option key={z} value={z}>{z}</option>)}
      </select>} />
  );
}

function TextRow({ name, sub, value, placeholder, autoComplete, most, clean, save }: {
  name: string; sub: string; value: string | null | undefined; placeholder: string; autoComplete: string; most: number;
  clean: (typed: string) => string | null; save: (next: string | null) => Promise<unknown>;
}) {
  const ids = useId();
  const [typed, setTyped] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const commit = async () => {
    if (typed === undefined || busy) return;
    const next = clean(typed);
    if (next === (value ?? null)) return setTyped(undefined);
    setBusy(true);
    setProblem(undefined);
    try {
      await save(next);
      setTyped(undefined);
    } catch (error) {
      setProblem(message(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <SRow name={name} nameId={`${ids}-name`} subId={`${ids}-sub`} sub={problem ?? sub} wrong={problem !== undefined}
      end={<label className="s-text">
        <input value={typed ?? value ?? ""} placeholder={placeholder} aria-labelledby={`${ids}-name`} aria-describedby={`${ids}-sub`} aria-invalid={problem !== undefined || undefined}
          disabled={value === undefined} readOnly={busy} autoComplete={autoComplete} spellCheck={false} maxLength={most}
          onChange={(e) => setTyped(e.target.value)} onBlur={() => void commit()}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "Escape" && typed !== undefined) (e.preventDefault(), e.stopPropagation(), setTyped(undefined), setProblem(undefined));
          }} />
      </label>} />
  );
}

function NameRow({ lang }: { lang: Lang }) {
  const w = ASSISTANT_WORDS[lang];
  const { client } = useLive();
  return <TextRow name={w.name.row} sub={w.nameSub} value={usePersonName()} placeholder={w.name.notSet} autoComplete="given-name" most={NAME_MOST}
    clean={cleanName} save={(next) => setName(client, next)} />;
}

function CityRow({ w, lang }: { w: SettingsWords; lang: Lang }) {
  const { client } = useLive();
  const city = useRead(cityOf, [], []);
  return <TextRow name={w.general.city} sub={w.general.citySub} value={city.data} placeholder={ASSISTANT_WORDS[lang].name.notSet} autoComplete="address-level2" most={CITY_MOST}
    clean={cleanCity} save={(next) => setCity(client, next).then(() => city.reload())} />;
}

const MOST_MINUTES = 360;

function WaitingTime({ w }: { w: SettingsWords }) {
  const { client } = useLive();
  const announce = useAnnounce();
  const settings = useRead((c) => c.engine<{ approvalExpiryMs: number }>("GET", "/settings"), [], ["home"]);
  const [draft, setDraft] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const now = settings.data ? settings.data.approvalExpiryMs / MINUTE : undefined;
  const save = async (minutes: number) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await client.engine("PUT", "/settings", { approvalExpiryMs: minutes * MINUTE });
      setDraft(undefined);
      announce(w.notices.saved);
    } catch (error) {
      setProblem(message(error));
    } finally {
      setBusy(false);
      settings.reload();
    }
  };
  const commit = () => {
    const typed = draft?.trim();
    if (busy || typed === undefined) return;
    const n = Number(typed);
    if (!typed || !Number.isInteger(n) || n < 1 || n > MOST_MINUTES) return setProblem(w.notices.range);
    if (n === now) return (setDraft(undefined), setProblem(undefined));
    void save(n);
  };
  return (
    <SRow name={w.notices.waits} nameId="waits" subId="waits-sub" wrong={settings.error !== undefined || problem !== undefined}
      sub={problem ? <span role="alert">{problem}</span> : settings.error ?? (now === undefined ? w.notices.reading : w.notices.waitsSub)}
      end={now !== undefined && (
        <label className="s-num">
          <input type="number" inputMode="numeric" min={1} max={MOST_MINUTES} step={1} aria-labelledby="waits" aria-describedby="waits-sub"
            aria-invalid={problem === w.notices.range || undefined} readOnly={busy} value={draft ?? String(now)}
            onChange={(e) => setDraft(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
          <span aria-hidden="true">{w.notices.unit}</span>
        </label>
      )} />
  );
}

function PageNotices({ w, state, onState }: { w: SettingsWords; state: NoticePermission; onState: (s: NoticePermission) => void }) {
  if (state === "unsupported") return <SRow name={w.notices.notices} sub={w.notices.unsupported} />;
  return (
    <SRow name={noticesInApp() ? w.notices.fromApp : w.notices.fromPage} nameId="notices" subId="notices-sub"
      sub={state === "blocked" ? (noticesInApp() ? w.notices.blockedApp : w.notices.blocked) : w.notices.never}
      end={<RowSwitch labelledBy="notices" describedBy="notices-sub" checked={state === "on"} onChange={(on) => void switchPageNotices(on).then(onState)} />} />
  );
}

function ProgramNotices({ w }: { w: SettingsWords }) {
  const { client, programNotices, setProgramNotices } = useLive();
  const [lang] = useLanguage();
  const [problem, setProblem] = useState<string>();
  if (!programNotices) return <SRow name={w.notices.notices} sub={w.notices.reading} />;
  return (
    <SRow name={/Macintosh/.test(navigator.userAgent) ? w.notices.onThisMac : w.notices.onThisComputer} nameId="notices" subId="notices-sub" sub={problem ?? w.notices.never} wrong={problem !== undefined}
      end={<RowSwitch labelledBy="notices" describedBy="notices-sub" checked={programNotices.on} onChange={(on) => {
        setProblem(undefined);
        void switchProgramNotices(client, on, lang).then(setProgramNotices, (error) => setProblem(message(error)));
      }} />} />
  );
}

interface ProgramToggle { offered: boolean; on: boolean }

function ProgramSwitch({ name, what }: { name: string; what: "login" | "dock" }) {
  const { client } = useLive();
  const read = useRead((c) => c.sender.send("GET", `/program/${what}`).then((r) => answer<ProgramToggle>(r)), [what], []);
  const [set, setSet] = useState<boolean>();
  const [problem, setProblem] = useState<string>();
  if (!read.data?.offered) return null;
  return (
    <SRow name={name} nameId={`home-${what}`} subId={problem ? `home-${what}-sub` : undefined} sub={problem} wrong={problem !== undefined}
      end={<RowSwitch labelledBy={`home-${what}`} describedBy={problem ? `home-${what}-sub` : undefined} checked={set ?? read.data.on} onChange={(on) => {
        setProblem(undefined);
        void client.sender.send("PUT", `/program/${what}`, JSON.stringify({ on })).then((r) => answer<ProgramToggle>(r))
          .then((l) => setSet(l.on), (error) => setProblem(message(error)));
      }} />} />
  );
}

export function GeneralPart({ pageState, onPageState }: { pageState: NoticePermission; onPageState: (s: NoticePermission) => void }) {
  const { where, programNotices } = useLive();
  const [lang] = useLanguage();
  const w = settingsWords(lang);
  const here = where === "program" ? (/Macintosh/.test(navigator.userAgent) ? w.general.here.mac : w.general.here.computer) : noticesInApp() ? w.general.here.phone : w.general.here.browser;
  return (
    <Page title={w.parts.general} className="general-part">
      <Rows title={w.general.you}>
        <LanguageRow w={w} />
        <TimeZoneRow w={w} here={here} />
        <NameRow lang={lang} />
        <CityRow w={w} lang={lang} />
      </Rows>
      <Rows title={here}>
        {where === "program" && programNotices?.system !== false ? <ProgramNotices w={w} /> : <PageNotices w={w} state={pageState} onState={onPageState} />}
        {where === "program" && <ProgramSwitch name={w.general.startAtLogin} what="login" />}
        {where === "program" && <ProgramSwitch name={w.general.keepInDock} what="dock" />}
      </Rows>
      <Rows title={w.general.approvals}>
        <WaitingTime w={w} />
      </Rows>
    </Page>
  );
}
