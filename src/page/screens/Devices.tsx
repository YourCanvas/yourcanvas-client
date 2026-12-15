import { type ReactNode, useState } from "react";
import { answer } from "../../lib/errors.ts";
import type { DefaultAssistant, Device, EngineState } from "../../lib/types.ts";
import { Chip, OpenRow, Rows, SRow } from "../components/Setting.tsx";
import { pageOf } from "../assistant/assistant.ts";
import { AddDevice } from "../devices/AddDevice.tsx";
import { Addresses } from "../devices/Addresses.tsx";
import { Forget } from "../devices/Forget.tsx";
import { Log } from "../devices/Log.tsx";
import { RemoveThisMac } from "../devices/RemoveThisMac.tsx";
import { addDeviceWords, addressWords, devicesWords, type DevicesWords, type KeptBy } from "../devices/words.ts";
import { Back, Page } from "../components/Page.tsx";
import { type Lang, useLanguage } from "../intro/language.ts";
import { useLive, useRead } from "../live.tsx";
import { securityWords } from "../security/words.ts";
import { settingsWords } from "../settings/words.ts";
import { HomeLogPage, HomeLogRow, RestartRow } from "../shell/HomeRows.tsx";
import { needsYou } from "../shell/words.ts";
import { ago, engineAnswers, engineWords, HARNESS_NAMES, homeKind, message, refusedWords, when } from "../words.ts";

export function EngineRow({ w, lang, name, e }: { w: DevicesWords; lang: Lang; name: string; e: EngineState }) {
  const line = [w.since(engineWords(e, lang), when(e.since, Date.now(), lang)), e.restarts > 0 && w.restarts(e.restarts), e.lastExit && w.lastStop(e.lastExit)].filter(Boolean).join(" · ");
  return <SRow name={name} sub={line} wrong={!engineAnswers(e)} end={e.health?.version && <span className="s-value">{w.version(e.health.version)}</span>} />;
}

const HOME = "#/settings/home";
const deviceAt = (id: string) => `${HOME}/device/${encodeURIComponent(id)}`;

export function HomeDevices({ at, update, check }: { at?: string[]; update?: ReactNode; check?: { button: ReactNode; line: ReactNode } }) {
  const { client, device, home, homeProblem, where, refresh } = useLive();
  const devices = useRead((c) => c.devices(), [], ["home"]);
  const status = useRead((c) => (where === "program" ? c.sender.send("GET", "/program/status").then((r) => answer<{ key?: KeptBy; keyFile?: string }>(r)) : Promise.resolve(undefined)), [where], ["home"]);
  const host = useRead((c) => (where === "program" ? c.sender.send("GET", "/program/host").then((r) => answer<{ removable?: boolean }>(r)) : Promise.resolve(undefined)), [where], ["home"]);
  const refused = (useRead((c) => c.harnessSignIns(), [], ["assistant"]).data ?? []).filter((s) => s.state === "refused");
  const d = useRead((c) => c.assistant<DefaultAssistant>("default.get"), [], ["assistant"]).data;
  const removeThisMac = async (data: boolean) => void answer(await client.sender.send("POST", "/program/uninstall", JSON.stringify({ data })));
  const [forgetting, setForgetting] = useState<Device>();
  const [problem, setProblem] = useState<string>();
  const [lang] = useLanguage();
  const w = devicesWords(lang);
  const ws = settingsWords(lang);
  const sw = securityWords(lang);
  const dw = addDeviceWords(lang);
  const remembers = (d: Device) => home?.remembered?.includes(d.id) ?? false;
  const list = devices.data?.devices ?? [];
  const me = list.find((d) => d.id === device.id);
  const others = list.filter((d) => d.revokedAt === null && d.id !== device.id);
  const revoked = list.filter((d) => d.revokedAt !== null);
  const act = async (work: () => Promise<unknown>) => {
    setProblem(undefined);
    try {
      await work();
      return true;
    } catch (error) {
      setProblem(message(error));
      return false;
    } finally {
      refresh();
    }
  };
  const pairedLine = (d: Device) => <>{w.paired(ago(d.pairedAt, Date.now(), lang))}{remembers(d) && <> · {sw.remembers}</>}</>;
  const kind = homeKind(home, homeProblem);
  const matter = kind === "runs" ? needsYou(lang, d, refused.map((s) => s.harness)) : undefined;
  const own = matter && matter.place === "#/assistant" && !refused.some((s) => s.harness === d?.harness) ? matter : undefined;
  const back = <Back href={HOME} label={ws.parts.home} />;
  const forget = forgetting && <Forget device={forgetting} own={forgetting.id === device.id} onKeep={() => setForgetting(undefined)}
    onForget={() => { const d = forgetting; setForgetting(undefined); void act(() => client.revoke(d.id)).then((done) => done && (location.hash = HOME)); }} />;

  if (at?.[0] === "addresses") return <Addresses />;
  if (at?.[0] === "device") {
    const shown = list.find((x) => x.id === at[1]);
    const mine = shown?.id === device.id;
    if (!shown) return <Page title={ws.parts.home} className="home-part devices-part" crumb={back}>{devices.error ? <p className="wrong" role="alert">{devices.error}</p> : <p className="yc-pg-quiet">…</p>}</Page>;
    return (
      <Page title={shown.name} className="home-part device-part" crumb={back}
        lead={mine ? [w.thisDevice, home?.thisMachine && w.homeChip].filter(Boolean).join(" · ") : undefined}>
        {problem && <p className="wrong yc-pg-quiet" role="alert">{problem}</p>}
        <Rows label={shown.name} className="device-rows">
          <SRow name={w.pairedRow} end={<span className="s-value">{ago(shown.pairedAt, Date.now(), lang)}</span>} />
          {mine && <SRow name={w.codeRow} end={<code className="s-value code">{device.fingerprint}</code>} />}
          {mine && <SRow name={w.key} sub={where === "program" ? w.keyProgram(status.data?.key, status.data?.keyFile) : w.keyBrowser} />}
          {remembers(shown) && <SRow name={sw.remembers} />}
        </Rows>
        {shown.revokedAt === null && (
          <Rows label={dw.forget} className="device-forget">
            <SRow name={dw.forget} sub={mine ? dw.forgetOwnText : dw.forgetText}
              end={<button type="button" className="yc-button yc-button--small" onClick={() => setForgetting(shown)}>{dw.forget}</button>} />
          </Rows>
        )}
        {forget}
      </Page>
    );
  }
  if (at?.[0] === "revoked") return (
    <Page title={w.revokedRow} className="home-part devices-part" crumb={back}>
      <Rows label={w.revokedRow} className="devices-revoked">
        {revoked.map((d) => <SRow key={d.id} name={d.name} end={<span className="s-value">{w.revokedAt(ago(d.revokedAt!, Date.now(), lang))}</span>} />)}
      </Rows>
    </Page>
  );
  if (at?.[0] === "log") return (
    <Page title={w.logRow} className="home-part devices-part log-part" crumb={back}>
      <Log devices={list} lang={lang} />
    </Page>
  );
  if (at?.[0] === "home-log") return <HomeLogPage lang={lang} back={ws.parts.home} />;
  if (at?.[0] === "engines") return (
    <Page title={w.enginesRow} className="home-part engines-part" crumb={back}>
      {home ? (
        <Rows label={w.enginesRow} className="engines-rows">
          <EngineRow w={w} lang={lang} name={w.engines.connectionEngine} e={home.connectionEngine} />
          <EngineRow w={w} lang={lang} name={w.engines.assistantEngine} e={home.assistantEngine} />
        </Rows>
      ) : <p className={homeProblem ? "wrong" : "yc-pg-quiet"}>{homeProblem ?? "…"}</p>}
    </Page>
  );

  const down = home ? [[w.engines.connectionEngine, home.connectionEngine], [w.engines.assistantEngine, home.assistantEngine]].filter(([, e]) => !engineAnswers(e as EngineState)).map(([n]) => n as string) : [];
  return (
    <Page title={ws.parts.home} className="home-part devices-part">
      {update}
      {problem && <p className="wrong yc-pg-quiet" role="alert">{problem}</p>}
      {(refused.length > 0 || own) && (
        <Rows label={ws.home.needs} className="s-needs">
          {refused.map((s, i) => (
            <SRow key={s.harness} name={ws.home.signIn(HARNESS_NAMES[s.harness])} sub={refusedWords(s, Date.now(), lang)} wrong
              end={<a className={`yc-button yc-button--small${i === 0 ? " yc-button--primary" : ""}`} href={pageOf(s.harness)}>{s.kind === "key" ? ws.home.replaceKey : ws.home.signInAgain}</a>} />
          ))}
          {own && <SRow name={own.text} end={<a className={`yc-button yc-button--small${refused.length === 0 ? " yc-button--primary" : ""}`} href="#/assistant">{ws.parts.assistant}</a>} />}
        </Rows>
      )}
      <Rows title={w.home} className="home-row">
        <SRow name={w.home}
          chip={kind === "looking" ? undefined : <Chip tone={kind === "runs" ? "ok" : "bad"}>{kind === "runs" ? w.homeRuns : kind === "problem" ? w.homeGone : w.homeNot}</Chip>}
          sub={homeProblem ? homeProblem : home ? <>{w.started(ago(home.supervisor.startedAt, Date.now(), lang))} · {w.version(home.supervisor.version)}{check?.line}</> : undefined} wrong={homeProblem !== undefined}
          end={home && !homeProblem ? check?.button : undefined} />
        {home?.frontDoor.addresses && <OpenRow name={addressWords(lang).title} href={`${HOME}/addresses`} />}
      </Rows>
      <Rows title={w.title} note={w.lead} end={<AddDevice devices={list} />} className="devices-list">
        <OpenRow name={device.name} href={deviceAt(device.id)}
          chip={<><Chip plain>{w.thisDevice}</Chip>{home?.thisMachine && <Chip plain>{w.homeChip}</Chip>}</>}
          sub={me && pairedLine(me)} />
        {others.map((d) => <OpenRow key={d.id} name={d.name} href={deviceAt(d.id)} sub={pairedLine(d)} />)}
        {revoked.length > 0 && <OpenRow name={w.revokedRow} href={`${HOME}/revoked`} end={<span className="s-value">{revoked.length}</span>} />}
        <OpenRow name={w.logRow} href={`${HOME}/log`} />
      </Rows>
      <Rows title={w.troubleshooting} className="home-rows">
        <RestartRow lang={lang} />
        <HomeLogRow lang={lang} />
        <OpenRow name={w.enginesRow} href={`${HOME}/engines`} sub={home ? (down.length ? w.enginesDown(down) : w.enginesAll) : homeProblem} wrong={down.length > 0 || homeProblem !== undefined} />
      </Rows>
      {host.data?.removable && <RemoveThisMac lang={lang} remove={removeThisMac} />}
      {forget}
    </Page>
  );
}
