import { useCallback, useEffect, useRef, useState } from "react";
import type { Device, DeviceList } from "../../lib/types.ts";
import { useLanguage } from "../intro/language.ts";
import { useLive } from "../live.tsx";
import { SolidNote } from "../security/Locked.tsx";
import { UI_ICON } from "../shell/icons.ts";
import { message } from "../words.ts";
import { Forget } from "./Forget.tsx";
import { answered, type Change, changes, keepSeen, loadSeen, remember, type Seen } from "./seen.ts";
import { addDeviceWords, noteWords } from "./words.ts";

const dateOf = (t: string, lang: string) => {
  const d = new Date(t), locale = lang === "nl" ? "nl-NL" : "en-GB";
  return `${d.toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" })}, ${d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`;
};

export function DeviceNote({ settingsOpen }: { settingsOpen: boolean }) {
  const { client, device, refresh } = useLive();
  const [lang] = useLanguage();
  const w = noteWords(lang);
  const [read, setRead] = useState<{ list: DeviceList; seen: Seen }>();
  const [forgetting, setForgetting] = useState<Device>();
  const [problem, setProblem] = useState<string>();
  const asked = useRef(0);
  const look = useCallback(() => {
    const at = ++asked.current;
    client.devices().then((list) => {
      if (at !== asked.current) return;
      const seen = remember(list, device.id, loadSeen(device.id));
      keepSeen(device.id, seen);
      setRead({ list, seen });
    }, () => {});
  }, [client, device.id]);
  useEffect(() => {
    look();
    const front = () => document.visibilityState === "visible" && look();
    document.addEventListener("visibilitychange", front);
    return () => document.removeEventListener("visibilitychange", front);
  }, [look]);
  useEffect(() => {
    if (settingsOpen) look();
  }, [settingsOpen, look]);

  const change = read && changes(read.list, device.id, read.seen)[0];
  if (!read || !change) return null;
  const done = (c: Change) => {
    const seen = answered(loadSeen(device.id) ?? read.seen, c);
    keepSeen(device.id, seen);
    setRead({ list: read.list, seen });
    setProblem(undefined);
  };
  const forget = async (d: Device) => {
    setForgetting(undefined);
    try {
      await client.revoke(d.id);
      done(change);
    } catch (error) {
      setProblem(message(error));
    } finally {
      refresh();
      look();
    }
  };
  const ok = <button type="button" className="yc-button yc-button--small" onClick={() => done(change)}>{w.ok}</button>;
  const toDevices = <a className="yc-link" href="#/devices">{w.devices}</a>;
  return (
    <>
      <SolidNote lang={lang} icon={change.kind === "new" ? UI_ICON.laptop : change.kind === "gone" ? UI_ICON.lock : UI_ICON.key}
        end={<span className="note-acts">
          {change.kind === "new"
            ? <button type="button" className="yc-button yc-button--small" onClick={() => setForgetting(change.device)}>{addDeviceWords(lang).forget}</button>
            : toDevices}
          {ok}
        </span>}>
        <span>
          {change.kind === "new" ? (change.by === "host" ? w.newByHost(change.device.name) : w.newBy(change.device.name, change.by.name))
            : change.kind === "gone" ? w.gone(change.name) : w.keys(dateOf(change.at, lang))}
          {change.kind !== "keys" && change.at && <small>{dateOf(change.at, lang)}</small>}
          {problem && <small className="wrong" role="alert">{problem}</small>}
        </span>
      </SolidNote>
      {forgetting && <Forget device={forgetting} own={false} onKeep={() => setForgetting(undefined)} onForget={() => void forget(forgetting)} />}
    </>
  );
}
