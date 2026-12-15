import { useEffect, useState } from "react";
import type { HomeAddresses } from "../../lib/types.ts";
import { Dialog } from "../components/Dialog.tsx";
import { Back, Page } from "../components/Page.tsx";
import { Chip, Rows, SRow } from "../components/Setting.tsx";
import { useLanguage } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { useLive, useRead } from "../live.tsx";
import { settingsWords } from "../settings/words.ts";
import { UI_ICON } from "../shell/icons.ts";
import { problemWords } from "../words.ts";
import { addDeviceWords, addressWords } from "./words.ts";

const route = "/supervisor/addresses";

function origin(host: string, port: number): string {
  return `https://${host}${port === 443 ? "" : `:${port}`}`;
}

function ChangeAddress({ info, remove, current, onClose, onDone }: {
  info: HomeAddresses; remove?: string; current?: string; onClose(): void; onDone(): void;
}) {
  const { client } = useLive();
  const [lang] = useLanguage();
  const w = addressWords(lang);
  const [input, setInput] = useState("");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const host = remove ?? input.trim().toLowerCase();
  const valid = host.split(".").every((part) => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part));
  const url = origin(host, info.port);
  const save = async () => {
    if (!valid || busy) return;
    setError(undefined);
    setBusy(true);
    try {
      await client.within(15_000).supervisor("POST", route, { action: remove ? "remove" : "add", host });
      onDone();
    } catch (e) {
      setError(problemWords(e, lang));
      setBusy(false);
    }
  };
  const choose = (value: string) => {
    setError(undefined);
    setInput(value);
  };
  return <Dialog title={remove ? w.confirm : w.add} closeLabel={addDeviceWords(lang).close} className="yc-trusted enc" onClose={() => !busy && onClose()}
    actions={<>
      <button type="button" className="yc-button" data-autofocus={remove ? "" : undefined} disabled={busy} onClick={onClose}>{w.cancel}</button>
      <button type="button" className={`yc-button ${remove ? "yc-button--danger" : "yc-button--primary"}`} disabled={busy || !valid} onClick={() => void save()}>
        {remove ? w.remove : busy ? w.saving : w.save}
      </button>
    </>}>
    {!remove && <>
      <label className="yc-field">
        <span className="yc-field-label">{w.input}</span>
        <input className="yc-input" data-autofocus autoCapitalize="none" spellCheck={false} autoComplete="off" maxLength={253}
          value={input} disabled={busy} onChange={(e) => choose(e.target.value)} />
        <span className="yc-field-help">{w.hint}</span>
      </label>
      {info.suggestions.length > 0 && <div className="yc-field">
        <span className="yc-field-label">{w.found}</span>
        <div className="yc-actions">{info.suggestions.map((name) =>
          <button key={name} type="button" className="yc-button yc-button--small" disabled={busy} onClick={() => choose(name)}>{name}</button>)}</div>
      </div>}
    </>}
    {valid && <p><bdi className="code" style={{ overflowWrap: "anywhere" }}>{url}</bdi></p>}
    <p>{remove ? current === url ? w.active : w.warning : w.preview}</p>
    {(error || (host && !valid)) && <p role="alert" className="wrong">{error ?? w.invalid}</p>}
  </Dialog>;
}

export function Addresses() {
  const { client, home, readHome } = useLive();
  const [lang] = useLanguage();
  const w = addressWords(lang);
  const routes = client.localRoutes;
  const list = useRead((c) => c.within(10_000).supervisor<HomeAddresses>("GET", route), [], ["home"]);
  const info = list.data;
  const local = useRead(() => routes ? routes.status() : Promise.resolve({ current: location.origin, saved: [] as string[] }),
    [routes, home?.frontDoor.addresses?.join(" ")], ["home"]);
  const { reload } = local;
  useEffect(() => routes?.onSwitch?.(() => void reload()), [routes, reload]);
  const [change, setChange] = useState<{ remove?: string }>();
  const [notice, setNotice] = useState<"removed" | "sync">();
  const [testing, setTesting] = useState(false);
  const [results, setResults] = useState<Record<string, boolean>>({});
  const current = local.data?.current;
  const available = info?.addresses ?? [];
  const targets = available.filter((url) => routes ? local.data?.saved.includes(url) : url === location.origin);
  const all = [...new Set([...available, ...(info?.extra.map((host) => origin(host, info.port)) ?? [])])];
  const canEdit = info?.network && info.canEdit && !list.error;
  const test = async () => {
    setTesting(true);
    setResults({});
    const run = async (address: string) => {
      let ok = false;
      try {
        if (routes) ok = await routes.test(address);
        else if (address === location.origin) {
          const res = await fetch("/supervisor/health", { redirect: "error", cache: "no-store", credentials: "omit", signal: AbortSignal.timeout(10_000) });
          ok = res.status === 200 || res.status === 423;
        }
      } catch {}
      setResults((old) => ({ ...old, [address]: ok }));
    };
    for (let i = 0; i < targets.length; i += 2) await Promise.all(targets.slice(i, i + 2).map(run));
    setTesting(false);
  };
  return <Page title={w.title} className="home-part" crumb={<Back href="#/settings/home" label={settingsWords(lang).parts.home} />}
    lead={info?.network && (routes ? w.lead : w.browser)}>
    {(list.error || local.error) && <>
      <p className="wrong" role="alert">{list.error ?? local.error}</p>
      <button type="button" className="yc-button s-act" onClick={readHome}>{w.again}</button>
    </>}
    {!info && !list.error && <p className="yc-pg-quiet">…</p>}
    {info && !info.network && <p className="yc-pg-quiet">{w.private}</p>}
    {info?.network && <>
      <Rows title={w.saved} end={canEdit && info.extra.length < 8 &&
        <button type="button" className="yc-button s-act" onClick={() => setChange({})}><Mark svg={UI_ICON.plus} />{w.add}</button>}>
        {!all.length && <SRow name={w.empty} />}
        {all.map((address) => {
          const url = new URL(address);
          const unavailable = info.unavailable?.includes(url.hostname) || !available.includes(address);
          const result = results[address];
          const sub = [local.data?.saved.includes(address) && w.here, unavailable && w.offline,
            result !== undefined && (result ? w.reached : w.failed)].filter(Boolean).join(" · ");
          return <SRow key={address} name={<bdi>{url.host}</bdi>} chip={current === address && <Chip tone="ok">{w.current}</Chip>}
            sub={sub && <span role="status">{sub}</span>}
            end={canEdit && info.extra.includes(url.hostname) &&
              <button type="button" className="yc-button yc-button--small" onClick={() => setChange({ remove: url.hostname })}>
                {w.remove}<span className="yc-sr-only"> {url.host}</span>
              </button>} />;
        })}
      </Rows>
      {current && !all.includes(current) && <Rows label={w.current}>
        <SRow name={current === home?.frontDoor.connect?.address ? "Connect" : routes && home?.thisMachine ? w.nearby : current} chip={<Chip tone="ok">{w.current}</Chip>} />
      </Rows>}
      {targets.length > 0 && <button className="yc-button s-act" type="button" disabled={testing} onClick={() => void test()}>
        {testing ? w.testing : w.routes}
      </button>}
      {!testing && targets.some((url) => results[url] === false) && <p role="status" className="yc-pg-quiet">{w.check}</p>}
      {notice && <p className="yc-pg-quiet" role="status">{w[notice]}</p>}
      {!info.canEdit && <p className="yc-pg-quiet">{w.local}</p>}
      {canEdit && info.extra.length >= 8 && <p className="yc-pg-quiet">{w.limit}</p>}
      {canEdit && change && <ChangeAddress info={info} remove={change.remove} current={current} onClose={() => setChange(undefined)} onDone={() => {
        setNotice(change.remove ? "removed" : "sync");
        setChange(undefined);
        setResults({});
        readHome();
      }} />}
    </>}
  </Page>;
}
