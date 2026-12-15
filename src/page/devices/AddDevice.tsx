import { useEffect, useId, useRef, useState } from "react";
import { directOrigins, validRoutes } from "../../lib/direct.ts";
import { pairingLinkFor } from "../../lib/pairing.ts";
import { qrModules, qrPath } from "../../lib/qr.ts";
import type { Device, HomeAddresses, SupervisorState } from "../../lib/types.ts";
import { clock } from "../assistant/assistant.ts";
import { useWay, type Way } from "../connect/way.ts";
import { useLanguage } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { useLive } from "../live.tsx";
import { UI_ICON } from "../shell/icons.ts";
import { message } from "../words.ts";
import { addDeviceWords } from "./words.ts";

const groups = (hex: string) => hex.match(/.{1,4}/g)!.join(" ");

/** The link as a QR code: dark on white with a quiet zone of four modules, so a camera reads it off a screen. */
function Qr({ text, label }: { text: string; label: string }) {
  const modules = qrModules(text);
  const size = modules.length + 8;
  return (
    <svg className="add-device-qr" viewBox={`-4 -4 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect x="-4" y="-4" width={size} height={size} fill="#fff" />
      <path d={qrPath(modules)} fill="#000" />
    </svg>
  );
}

const LOOK_MS = 3_000;

interface Made {
  door: SupervisorState["frontDoor"];
  addresses: string[];
  code: string;
  expiresAt: string;
  before: Set<string>;
}

export function AddDevice({ devices }: { devices: Device[] }) {
  const { client, home, refresh } = useLive();
  const [lang] = useLanguage();
  const w = addDeviceWords(lang);
  const [made, setMade] = useState<Made>();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [expired, setExpired] = useState(false);
  const [copied, setCopied] = useState(false);
  const way = useWay();
  const [linkWay, setLinkWay] = useState<Way>("home");
  const [stale, setStale] = useState(false);
  const [direct, setDirect] = useState("");
  const [fold, setFold] = useState(false);
  const foldId = useId();
  const card = useRef<HTMLElement>(null);
  const added = made && devices.find((d) => d.revokedAt === null && !made.before.has(d.id));

  const available = async (door: Made["door"]) => {
    const origins = directOrigins(door);
    if (!door.addresses || !origins.length) return origins;
    const info = await client.within(10_000).supervisor<HomeAddresses>("GET", "/supervisor/addresses");
    return origins.filter((url) => info.addresses.includes(url) && !info.unavailable?.includes(new URL(url).hostname));
  };

  async function make(): Promise<void> {
    setProblem(undefined);
    setBusy(true);
    try {
      const door = home?.frontDoor;
      if (!door || !validRoutes(door)) throw new Error(w.noAddress);
      const addresses = await available(door);
      const first = addresses[0];
      if (!first && !door.connect) throw new Error(w.noAddress);
      const { code, expiresAt } = await client.addDeviceCode();
      setMade({ door, addresses, code, expiresAt, before: new Set(devices.map((d) => d.id)) });
      setStale(false);
      setDirect(first ?? door.address);
      setLinkWay(door.connect && (!first || (way === "connect" && !door.addresses)) ? "connect" : "home");
      setCopied(false);
      setFold(false);
      setExpired(Date.parse(expiresAt) <= Date.now());
    } catch (error) {
      setProblem(message(error));
    } finally {
      setOpen(true);
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!made || added || expired) return;
    let closed = false;
    let pending = false;
    const look = setInterval(() => {
      refresh();
      if (!made.door.addresses || pending) return;
      pending = true;
      void available(made.door).then((next) => {
        if (!closed && JSON.stringify(next) !== JSON.stringify(made.addresses)) setStale(true);
      }, () => { if (!closed) setStale(true); }).finally(() => { pending = false; });
    }, LOOK_MS);
    const end = setTimeout(() => setExpired(true), Math.max(0, Date.parse(made.expiresAt) - Date.now()));
    return () => {
      closed = true;
      clearInterval(look);
      clearTimeout(end);
    };
  }, [made, added, expired, refresh]);

  useEffect(() => {
    if (open) card.current?.focus();
  }, [open]);

  const close = () => {
    setOpen(false);
    setMade(undefined);
    setProblem(undefined);
    setExpired(false);
  };

  const addresses = made?.addresses ?? [];
  const changed = stale || (made && home && (made.door.certificate !== home.frontDoor.certificate
    || JSON.stringify(made.door.connect) !== JSON.stringify(home.frontDoor.connect)
    || JSON.stringify(made.door.addresses) !== JSON.stringify(home.frontDoor.addresses)));
  const link = made && !changed && !expired && !added && pairingLinkFor({ ...made.door, address: direct }, made.code, linkWay);
  const both = made?.door.connect !== null && made?.door.connect !== undefined;
  const certificate = made && linkWay === "home" ? made.door.certificate : null;

  if (!open) {
    return (
      <div className="yc-actions add-device-start" lang={lang}>
        <button type="button" className="yc-button s-act" disabled={busy} onClick={() => void make()}><Mark svg={UI_ICON.plus} />{busy ? w.making : w.add}</button>
      </div>
    );
  }
  return (
    <section ref={card} tabIndex={-1} className="trusted-card yc-trusted add-device" aria-label={w.title} lang={lang} data-both={both || undefined}>
      <h2 className="add-device-title">{w.title}</h2>
      {problem && <p className="wrong" role="alert">{problem}</p>}
      {made && added && <p role="status">{w.paired(added.name)}</p>}
      {made && !added && expired && <p role="status">{w.expired}</p>}
      {made && !added && !expired && changed && <p role="status">{w.changed}</p>}
      {link && made && <>
        {addresses.length > 1 && <label className="yc-field">
          <span className="yc-field-label">{w.address}</span>
          <select className="yc-select" style={{ minWidth: 0, maxWidth: "100%" }} aria-label={w.address} value={linkWay === "connect" ? "connect" : direct} onChange={(e) => {
            const value = e.currentTarget.value;
            setLinkWay(value === "connect" ? "connect" : "home");
            if (value !== "connect") setDirect(value);
            setCopied(false);
          }}>
            {addresses.map((address) => <option key={address} value={address}>{new URL(address).host}</option>)}
            {both && <option value="connect">Connect</option>}
          </select>
          <span className="yc-field-help">{w.choose}</span>
        </label>}
        <div className="add-device-scan">
          <Qr text={link} label={w.qr} />
          <div className="add-device-words">
            <p className="add-device-lead">{w.lead}</p>
            {both && addresses.length > 0 && <p className="add-device-keep"><Mark svg={UI_ICON.away} />{w.bothWays}</p>}
            <p className="add-device-once"><Mark svg={UI_ICON.lock} />{w.once(clock(Date.parse(made.expiresAt), lang))}</p>
            <dl className="facts add-device-facts">
              <div>
                <dt>{w.link}</dt>
                <dd><code className="code add-device-link">{link}</code></dd>
              </div>
              <div>
                <dt>{w.code}</dt>
                <dd><code className="code">{made.code}</code></dd>
              </div>
            </dl>
          </div>
        </div>
        {(both || certificate) && <div className="add-device-fold" data-open={fold || undefined}>
          <button type="button" aria-expanded={fold} aria-controls={foldId} onClick={() => setFold(!fold)}>
            <b>{w.browser.title}</b><span>{both ? w.browser.one : w.browser.compare}</span><Mark svg={UI_ICON.after} />
          </button>
          {fold && <div id={foldId} className="add-device-foldin">
            {both && addresses.length === 1 && <>
              <span className="add-device-where" id={`${foldId}-where`}>{w.browser.where}</span>
              <div className="add-device-seg" role="radiogroup" aria-labelledby={`${foldId}-where`}>
                {(["home", "connect"] as const).map((v) => (
                  <button key={v} type="button" role="radio" aria-checked={linkWay === v} tabIndex={linkWay === v ? 0 : -1} onClick={() => setLinkWay(v)}
                    onKeyDown={(e) => {
                      if (!["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(e.key)) return;
                      e.preventDefault();
                      const next = linkWay === "home" ? "connect" : "home";
                      setLinkWay(next);
                      (e.currentTarget.parentElement!.querySelector(`[data-way="${next}"]`) as HTMLElement | null)?.focus();
                    }} data-way={v}>{v === "home" ? w.browser.atHome : w.browser.away}</button>
                ))}
              </div>
            </>}
            {linkWay === "connect" && <p className="add-device-keep" role="status"><Mark svg={UI_ICON.info} />{w.browser.awayNote}</p>}
            {certificate && <dl className="facts add-device-facts">
              <div>
                <dt>{w.certificate}</dt>
                <dd><code className="code">{groups(certificate)}</code><span className="add-device-note">{w.certificateNote}</span></dd>
              </div>
            </dl>}
          </div>}
        </div>}
      </>}
      <div className="yc-actions">
        {link && (
          <button type="button" className="yc-button" onClick={() => {
            void navigator.clipboard?.writeText(link).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }, () => {});
          }}>{copied ? w.copied : w.copy}</button>
        )}
        {(problem || (made && !added && (expired || changed))) && (
          <button type="button" className="yc-button" disabled={busy} onClick={() => void make()}>{busy ? w.making : w.again}</button>
        )}
        <button type="button" className="yc-button yc-button--primary" onClick={close}>{w.done}</button>
      </div>
    </section>
  );
}
