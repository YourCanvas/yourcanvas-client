import { useEffect, useState } from "react";
import { answer } from "../../lib/errors.ts";
import { Back, Page } from "../components/Page.tsx";
import { OpenRow, SRow } from "../components/Setting.tsx";
import type { Lang } from "../intro/language.ts";
import { useLive } from "../live.tsx";
import { WORDS } from "./update-words.ts";

const WAITING_MS = 2_000;

const button = (label: string, run: () => void, primary = false) => (
  <button type="button" className={`yc-button yc-button--small${primary ? " yc-button--primary" : ""}`} onClick={run}>{label}</button>
);

export function RestartRow({ lang }: { lang: Lang }) {
  const w = WORDS[lang];
  const { client, home, readHome } = useLive();
  const [restart, setRestart] = useState<"asking" | "going" | "failed">();
  const startedAt = home?.supervisor.startedAt;
  useEffect(() => setRestart((r) => (r === "going" ? undefined : r)), [startedAt]);
  const waiting = home?.supervisor.waiting?.for === "restart" ? home.supervisor.waiting.tasks : undefined;
  useEffect(() => {
    if (restart !== "going") return;
    const every = setInterval(readHome, WAITING_MS);
    return () => clearInterval(every);
  }, [restart, readHome]);
  const post = (now: boolean) => {
    setRestart("going");
    void client.sender.send("POST", "/supervisor/restart", now ? JSON.stringify({ now }) : "{}").then((r) => answer(r)).then(readHome).catch(() => setRestart("failed"));
  };
  const end = waiting !== undefined ? button(w.restartNow, () => post(true), true)
    : restart === "asking" ? <>{button(w.cancel, () => setRestart(undefined))}{button(w.restartButton, () => post(false), true)}</>
    : restart === "going" ? undefined : button(w.restartButton, () => setRestart("asking"));
  const sub = waiting !== undefined ? (waiting === 1 ? w.restartWaitingOne : w.restartWaiting.replace("{n}", String(waiting)))
    : restart === "asking" ? w.restartAsk : restart === "going" ? w.restarting : restart === "failed" ? w.restartFailed : w.restartSub;
  return <SRow name={w.restartName} sub={sub} wrong={restart === "failed"} end={end} />;
}

export function HomeLogRow({ lang }: { lang: Lang }) {
  const w = WORDS[lang];
  return <OpenRow name={w.logName} sub={w.logSub} href="#/settings/home/home-log" />;
}

export function HomeLogPage({ lang, back }: { lang: Lang; back: string }) {
  const w = WORDS[lang];
  const { client } = useLive();
  const [log, setLog] = useState<{ lines: string[] } | "failed">();
  const [copied, setCopied] = useState(false);
  const read = () => void client.sender.send("GET", "/supervisor/log").then((r) => answer<{ lines: string[] }>(r)).then(setLog, () => setLog("failed"));
  useEffect(read, []);
  const copy = () => {
    if (typeof log !== "object") return;
    void navigator.clipboard.writeText(log.lines.join("\n")).then(() => setCopied(true), () => {});
  };
  return (
    <Page title={w.logName} className="home-log-part" crumb={<Back href="#/settings/home" label={back} />} lead={w.logSub}
      end={typeof log === "object" && log.lines.length > 0 ? button(copied ? w.logCopied : w.logCopy, copy) : undefined}>
      {log === "failed" && <p className="wrong" role="alert">{w.logFailed}</p>}
      {log === undefined && <p className="yc-pg-quiet">…</p>}
      {typeof log === "object" && <pre className="home-log" tabIndex={0} aria-label={w.logName}>{log.lines.length ? log.lines.join("\n") : w.logEmpty}</pre>}
    </Page>
  );
}
