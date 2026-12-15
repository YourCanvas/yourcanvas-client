import { useState } from "react";
import type { TaskSetting } from "@yourcanvas/protocol/widget/settings";
import type { Canvas } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { TaskRead } from "../../lib/types.ts";
import { canvasCommands } from "../../lib/canvases.ts";
import { CHAT_WORDS, type ChatWords } from "../chat-words.ts";
import type { Lang } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { useLive, useRead } from "../live.tsx";
import { settingsChange, type SettingChange } from "../settings-change.ts";
import { UI_ICON } from "../shell/icons.ts";
import { message } from "../words.ts";

const KIND_ICON: Record<TaskSetting["kind"], string> = { list: UI_ICON.lines, text: UI_ICON.text, number: UI_ICON.sort, choice: UI_ICON.settings, toggle: UI_ICON.check, place: UI_ICON.globe };

export const settingsApplied = new Map<number, string>();

export function SettingsDiff({ lang, name, values }: { lang: Lang; name: string; values: Record<string, unknown> }) {
  const w = CHAT_WORDS[lang].settings;
  const task = useRead((c) => c.assistant<TaskRead>("task.get", { name }), [name], [`task:${name}`]);
  if (!task.data && !task.error) return null;
  const settings = (task.data?.task as { settings?: Record<string, TaskSetting> } | undefined)?.settings;
  const rows = settingsChange(values, settings, lang);
  return (
    <ul className="sc-rows" aria-label={w.title(name)}>
      {rows.map((r) => <Row key={r.name} w={w} row={r} />)}
    </ul>
  );
}

function Row({ w, row }: { w: ChatWords["settings"]; row: SettingChange }) {
  return (
    <li className="sc-row">
      <span className="s-ico" aria-hidden="true"><Mark svg={KIND_ICON[row.kind ?? "text"]} /></span>
      <span className="sc-label">{row.label}</span>
      <span className="sc-chips">
        {"value" in row
          ? <span className="sc-chip">{row.value}</span>
          : <>
            {row.added.map((x) => <span key={`+${x}`} className="sc-chip"><b aria-hidden="true">+</b><span className="yc-sr-only">{w.add}: </span>{x}</span>)}
            {row.removed.map((x) => <span key={`-${x}`} className="sc-chip sc-out"><b aria-hidden="true">−</b><span className="yc-sr-only">{w.remove}: </span><s>{x}</s></span>)}
          </>}
      </span>
    </li>
  );
}

export function SettingsProposalCard({ w, lang, id, name, values, waiting, canvases }: {
  w: ChatWords; lang: Lang; id: number; name: string; values: Record<string, unknown> | undefined;
  waiting: boolean;
  canvases: { shown?: Canvas; show: (canvas: number) => void };
}) {
  const { client, refresh } = useLive();
  const [busy, setBusy] = useState<"yes" | "no">();
  const [problem, setProblem] = useState<string>();
  const [, rerender] = useState(0);
  const done = settingsApplied.get(id);
  if (done !== undefined) return <SettingsApplied w={w} name={done} canvases={canvases} />;
  if (!waiting) return <p className="end">{w.settledProposal}</p>;
  const decide = async (how: "yes" | "no") => {
    setBusy(how);
    setProblem(undefined);
    try {
      await client.assistant(how === "yes" ? "proposal.yes" : "proposal.no", { id });
      if (how === "yes") settingsApplied.set(id, name);
      rerender((n) => n + 1);
    } catch (error) {
      setProblem(message(error, lang));
    } finally {
      setBusy(undefined);
      refresh();
    }
  };
  return (
    <section className="widget-card sc-card yc-trusted" aria-label={w.settings.title(name)}>
      <h3 className="widget-title">{w.settings.title(name)}</h3>
      {values && <SettingsDiff lang={lang} name={name} values={values} />}
      <p className="widget-reads">{w.settings.note}</p>
      {problem && <p className="wrong" role="alert">{problem}</p>}
      <div className="yc-actions">
        <button type="button" className="yc-button yc-button--primary" disabled={busy !== undefined || !values} onClick={() => void decide("yes")}>
          {busy === "yes" ? w.settings.applying : w.settings.apply}
        </button>
        <button type="button" className="yc-button" disabled={busy !== undefined} onClick={() => void decide("no")}>{w.settings.notNow}</button>
      </div>
    </section>
  );
}

function SettingsApplied({ w, name, canvases }: { w: ChatWords; name: string; canvases: { shown?: Canvas; show: (canvas: number) => void } }) {
  const tiles = useRead((c) => canvasCommands(c).tiles(), [], ["canvases", "library"]);
  const on = tiles.data?.find((t) => t.task === name && t.canvases.length)?.canvases;
  const canvas = on && (canvases.shown && on.includes(canvases.shown.id) ? canvases.shown.id : on[0]);
  return (
    <div className="widget-done">
      <p role="status">{w.settings.done(name)}</p>
      {canvas !== undefined && <button type="button" className="yc-button yc-button--small" onClick={() => canvases.show(canvas)}>{w.showIt}</button>}
    </div>
  );
}
