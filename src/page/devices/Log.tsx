import { useState } from "react";
import type { Account, LogLine, Operation } from "@yourcanvas/protocol/contracts/connection-engine";
import type { Device } from "../../lib/types.ts";
import { SheetRow } from "../components/Page.tsx";
import type { Lang } from "../intro/language.ts";
import { titleOf, useLive, useRead } from "../live.tsx";
import { when } from "../words.ts";
import { eventWords, logRows, reasonWords, valueWords, whoOf } from "./log.ts";
import { logWords, type LogWords } from "./words.ts";

const LINES = 1000;
const HOSTS = 4, SHOWN = 3;

function lineWords(l: LogLine, w: LogWords, lang: Lang, devices: Device[], me: string, accounts: Account[], operations: Operation[]): string {
  const who = whoOf(l.who, me, devices, w);
  const d = l.detail ?? {};
  const text = (v: unknown) => (typeof v === "string" ? v : undefined);
  const account = accounts.find((a) => a.id === d.account);
  const operation = text(d.operation), value = text(d.outcome) ?? text(d.icon) ?? text(d.field), reason = text(d.reason);
  const quote = (t: string) => `“${t}”`;
  return `${who}: ${eventWords(l.event, lang)}${operation ? ` ${quote(titleOf(operations, account?.source ?? "", operation))}` : ""}${account ? w.on(account.name) : ""}`
    + `${value ? `, ${valueWords(value, lang)}` : ""}${reason ? `. ${reasonWords(reason, lang)}` : ""}`;
}

function Hosts({ hosts, w }: { hosts: string[]; w: LogWords }) {
  const [open, setOpen] = useState(false);
  if (hosts.length === 0) return null;
  const all = open || hosts.length <= HOSTS;
  return (
    <span className="log-hosts">
      {(all ? hosts : hosts.slice(0, SHOWN)).join(", ")}
      {hosts.length > HOSTS && <>
        {" "}
        <button type="button" className="log-more" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? w.fewer : w.more(hosts.length - SHOWN)}
        </button>
      </>}
    </span>
  );
}

export function Log({ devices, lang }: { devices: Device[]; lang: Lang }) {
  const { device, accounts, operations } = useLive();
  const log = useRead((c) => c.engine<LogLine[]>("GET", `/log?limit=${LINES}`).then(logRows), [], ["log"]);
  const w = logWords(lang);
  const rows = log.data ?? [];
  return (
    <div className="dev-log" lang={lang}>
      {rows.length > 0 && (
        <div className="log-scroll" role="region" aria-label={w.list} tabIndex={0}>
          {rows.map((r) => (
            <SheetRow key={r.key}
              name={r.kind === "blocked"
                ? <span className="log-line">{w.blocked(r.count, accounts.find((a) => a.id === r.account)?.name)}</span>
                : <><span className="log-line">{lineWords(r.line, w, lang, devices, device.id, accounts, operations)}</span>{r.count > 1 && <span className="log-count">× {r.count}</span>}</>}
              sub={r.kind === "blocked" && r.hosts.length > 0 ? <Hosts hosts={r.hosts} w={w} /> : undefined}
              end={<span className="yc-sheet-end mono">{when(r.at, Date.now(), lang)}</span>} />
          ))}
        </div>
      )}
    </div>
  );
}
