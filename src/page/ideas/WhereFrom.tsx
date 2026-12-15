import { type CSSProperties, useEffect, useRef, useState } from "react";
import type { CanvasRead } from "../../lib/canvases.ts";
import type { Run, Step, Task } from "../../lib/types.ts";
import { sourceLine, TileAlone } from "../canvas/CanvasView.tsx";
import { formatMoment } from "../canvas/format.ts";
import { BigSheet } from "../components/BigSheet.tsx";
import type { Lang } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { useLive, useRead } from "../live.tsx";
import { UI_ICON } from "../shell/icons.ts";
import { usePhoneBars, useSurface } from "../shell/look.ts";
import { capital, message } from "../words.ts";
import { everyWords, WHERE_WORDS } from "./words.ts";
import { outcomeSentence } from "../code-words.ts";
import { wallStyle } from "../wall/own.ts";

interface ListStep {
  id: string;
  list: { from: Array<{ $from: string }>; ai?: unknown };
}
const isList = (s: Step | ListStep): s is ListStep => Object.hasOwn(s, "list");

interface TaskRead {
  task: Task;
  next: number | null;
}

function whenWords(at: number, lang: Lang): string {
  const words = formatMoment(at, lang);
  const today = new Date(at).toDateString() === new Date().toDateString();
  return lang === "nl" ? (today ? `om ${words}` : `op ${words}`) : today ? `at ${words}` : `on ${words}`;
}

export function WhereFrom({ lang, tile: tileId, read, onClose }: {
  lang: Lang;
  tile: number;
  read?: CanvasRead;
  onClose: () => void;
}) {
  const picture = useRef<HTMLDivElement>(null);
  const [pastPicture, setPastPicture] = useState(false);
  useEffect(() => {
    const check = () => setPastPicture((picture.current?.getBoundingClientRect().bottom ?? 1) <= 0);
    addEventListener("scroll", check, { capture: true, passive: true });
    return () => removeEventListener("scroll", check, { capture: true });
  }, []);
  const surface = useSurface();
  usePhoneBars(1, pastPicture && surface === "paper" && innerWidth <= 560);
  const w = WHERE_WORDS[lang];
  const { client, packages, accounts, operations } = useLive();
  const placement = read?.placements.find((p) => p.tile.id === tileId);
  const task = placement?.tile.task ?? undefined;
  const got = useRead((c) => (task ? c.assistant<TaskRead>("task.get", { name: task }) : Promise.resolve(undefined)), [task], task ? [`task:${task}`, "library"] : []);
  const runs = useRead((c) => (task ? c.assistant<{ runs: Run[] }>("run.list", { task, limit: 5 }) : Promise.resolve(undefined)), [task], task ? [`task:${task}`] : []);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [details, setDetails] = useState(false);

  const refresh = async () => {
    if (!task || busy) return;
    setBusy(true);
    setProblem(undefined);
    try {
      await client.assistant("task.run", { name: task });
    } catch (error) {
      setProblem(message(error));
    } finally {
      setBusy(false);
      got.reload();
      runs.reload();
    }
  };

  const wall = read?.canvas.wall;
  const wallShown: CSSProperties = wall ? wallStyle(wall) : {};
  const t = got.data?.task;
  const steps = ((t?.what as { steps?: Array<Step | ListStep> } | undefined)?.steps ?? []);
  const calls = steps.filter((s): s is Step => !isList(s));
  const ai = t !== undefined && t.kind !== "fixed run";
  const every = t && t.when !== "by hand" ? everyWords(t.when.rrule, lang) : undefined;
  const accountOf = (id: string) => accounts.find((a) => a.id === id);
  const packageOf = (source: string | undefined) => packages.find((p) => p.id === source);
  const operationOf = (s: Step) => operations.find((o) => o.source === accountOf(s.account)?.source && o.id === s.operation);
  const name = t?.name ?? task ?? "";
  const drawn = placement?.tile;
  const line = drawn ? sourceLine(drawn, packages, accounts) : "";

  const status = busy || drawn?.running
    ? { text: w.busy, busy: true }
    : drawn?.problem && drawn.problem.kind !== "never ran"
      ? { text: drawn.at !== null ? w.failed(whenWords(runs.data?.runs[0]?.startedAt ?? drawn.at, lang)) : w.never, wrong: true, sub: drawn.problem.outcome ? outcomeSentence(drawn.problem.outcome, lang) : undefined }
      : drawn?.at
        ? { text: Date.now() - drawn.at < 60_000 ? w.okNow : w.ok(whenWords(drawn.at, lang)) }
        : { text: w.never };

  const sources = [...new Set(calls.map((s) => accountOf(s.account)?.source).filter((s): s is string => !!s))];
  const reads = calls.filter((s) => operationOf(s)?.effect !== "action");
  const actions = calls.filter((s) => operationOf(s)?.effect === "action");
  const credits = sources.map((s) => packageOf(s)).filter((p) => p?.credit);
  const addresses = [...new Set(calls.map((s) => accountOf(s.account)).filter((a) => a && packageOf(a.source)?.kind === "open")
    .flatMap((a) => Object.values(a!.settings ?? {}).filter((v): v is string => typeof v === "string" && /^https:\/\//.test(v))))];

  return (
    <BigSheet className="where" labelledBy="where-title" onClose={onClose}>
        <div className="left" style={wallShown} ref={picture}>
          <button type="button" className="back" onClick={onClose}><Mark svg={UI_ICON.back} /><span>{w.back}</span></button>
          <div className="slot">
            {drawn && <TileAlone tile={drawn} line={line} look={placement!.look} lang={lang} width={340} height={300} text={read!.canvas.text} />}
          </div>
          <div className={`ok${status.busy ? " busy" : ""}${status.wrong ? " bad" : ""}`} role="status">
            <span>{status.text}{status.sub && <small className="why">{status.sub}</small>}</span>
            {task && <button type="button" className="yc-btn yc-btn--glass" disabled={busy} onClick={() => void refresh()}>
              <span className="yc-btn__label"><span>{w.refresh}</span><span aria-hidden="true">{w.refresh}</span></span>
            </button>}
          </div>
        </div>
        <div className="right">
          <button type="button" className="sx" onClick={onClose}><Mark svg={UI_ICON.close} /><span className="yc-sr-only">{w.back}</span></button>
          {!placement ? <><h1 id="where-title">{w.more}</h1><p className="lead">{w.gone}</p></> : !t ? (
            <><h1 id="where-title">{w.title(name)}</h1><p className="lead">{got.error ?? w.reading}</p></>
          ) : (
            <div className="in" key={t.name}>
              <h1 id="where-title" style={{ "--i": 0 } as CSSProperties}>{w.title(name)}</h1>
              <p className="lead" style={{ "--i": 1 } as CSSProperties}>
                {every ? w.lead(every, ai) : w.byHand(ai)}{" "}
                {t.on === false ? w.off : got.data?.next ? w.next(formatMoment(got.data.next, lang)) : ""}
              </p>
              {problem && <p className="wrong" role="alert">{problem}</p>}
              <div className="box" style={{ "--i": 2 } as CSSProperties}>
                <h2>{w.steps}</h2>
                <ol className="steps">
                  {steps.map((s, i) => {
                    const last = runs.data?.runs[0];
                    if (isList(s)) {
                      return (
                        <li className="wstep" key={s.id}>
                          <i aria-hidden="true">{i + 1}</i>
                          <span><b>{w.list}</b><p>{s.list.ai ? w.listAi : w.listHere}</p></span>
                          {last && <span className="r">{formatMoment(last.startedAt, lang)}</span>}
                        </li>
                      );
                    }
                    const op = operationOf(s);
                    const acc = accountOf(s.account);
                    const open = packageOf(acc?.source)?.kind === "open";
                    return (
                      <li className="wstep" key={s.id}>
                        <i aria-hidden="true">{i + 1}</i>
                        <span><b>{op?.title ?? s.operation}</b>
                          <p>{op?.effect === "action" ? w.action : open ? w.open : w.signedIn(acc?.name ?? s.account)}</p></span>
                        {last && <span className="r">{formatMoment(last.startedAt, lang)}</span>}
                      </li>
                    );
                  })}
                  {t.kind === "one question" && <li className="wstep"><i aria-hidden="true">{steps.length + 1}</i><span><b>{w.ask}</b></span></li>}
                  {t.kind === "agent run" && <li className="wstep"><i aria-hidden="true">1</i><span><b>{w.agent}</b></span></li>}
                  <li className="wstep"><i aria-hidden="true">{steps.length + (t.kind === "one question" ? 2 : t.kind === "agent run" ? 2 : 1)}</i>
                    <span><b>{w.draw}</b></span></li>
                </ol>
              </div>
              {(steps.length > 0 || credits.length > 0 || addresses.length > 0) && (
                <div className="box" style={{ "--i": 3 } as CSSProperties}>
                  <h2>{w.sends}</h2>
                  {sources.map((s) => {
                    const pkg = packageOf(s);
                    const said = [...new Map(calls.filter((x) => accountOf(x.account)?.source === s).map((x) => operationOf(x))
                      .flatMap((o) => (o?.sends ? [[o.sends, o.language ?? "en"] as const] : [])))];
                    return (
                      <div className="row" key={s}>
                        <span>{pkg?.name ?? s}
                          {pkg?.kind === "open"
                            ? said.map(([text, language]) => <small key={text} lang={language}>{text}</small>)
                            : <small>{w.signedInSends(pkg?.name ?? s)}</small>}
                        </span>
                      </div>
                    );
                  })}
                  {addresses.map((a) => <div className="row" key={a}><span>{w.from(a)}</span></div>)}
                  {credits.map((p) => (
                    <div className="row credit" key={p!.id}>
                      <span>{w.credit}<small lang="en">{p!.credit!.text}</small></span>
                      <a className="yc-btn yc-btn--glass" href={p!.credit!.licence} target="_blank" rel="noopener noreferrer">
                        <span className="yc-btn__label"><span>{w.licence}</span><span aria-hidden="true">{w.licence}</span></span>
                      </a>
                    </div>
                  ))}
                </div>
              )}
              <button type="button" className="more" aria-expanded={details} aria-controls="where-tech" onClick={() => setDetails(!details)} style={{ "--i": 4 } as CSSProperties}>
                <Mark svg={UI_ICON.chevron} />{w.details}
              </button>
              <pre className="tech" id="where-tech" hidden={!details}>{techOf(t, accountOf, ai)}</pre>
              <div className="cols" style={{ "--i": 5 } as CSSProperties}>
                <div className="box">
                  <h2>{w.may}</h2>
                  {reads.length > 0 && <div className="row"><span>{w.read([...new Set(reads.map((s) => packageOf(accountOf(s.account)?.source)?.name ?? s.operation))].join(", "))}<small>{w.readNothingElse}</small></span></div>}
                  {actions.length === 0
                    ? <div className="row"><span>{w.onlyReads[0]}<small>{w.onlyReads[1]}</small></span></div>
                    : actions.map((s) => <div className="row" key={s.id}><span>{operationOf(s)?.title ?? s.operation}<small>{w.asksEach}</small></span></div>)}
                  {!ai && <div className="row"><span>{w.shown[0]}<small>{w.shown[1]}</small></span></div>}
                </div>
                <div className="box">
                  <h2>{w.earlier}</h2>
                  {(runs.data?.runs ?? []).length === 0 && <div className="row"><span>{w.none}</span></div>}
                  {(runs.data?.runs ?? []).map((r) => (
                    <div className="row" key={r.id}>
                      <span>{capital(formatMoment(r.startedAt, lang))}{r.trigger === "person" ? ` · ${w.person}` : ""}<small>{w.outcome(r.outcome)}</small></span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
    </BigSheet>
  );
}


function techOf(t: Task, accountOf: (id: string) => { name: string; source: string } | undefined, ai: boolean): string {
  const steps = ((t.what as { steps?: Array<Step | ListStep> }).steps ?? []).map((s, i) => isList(s)
    ? `step ${i + 1}   ${s.id}: a list of ${s.list.from.map((f) => f.$from).join(", ")}${s.list.ai ? ", with AI" : ""}`
    : `step ${i + 1}   ${s.id}: ${accountOf(s.account)?.source ?? "?"}/${s.operation} on ${accountOf(s.account)?.name ?? s.account}${s.input && Object.keys(s.input).length ? ` · ${JSON.stringify(s.input)}` : ""}`);
  return [
    `task     ${t.name} · ${t.kind}`,
    `when     ${t.when === "by hand" ? "by hand" : `${t.when.rrule} (${t.when.timeZone})`}`,
    ...steps,
    `uses AI  ${ai ? "yes, each run" : "never"}`,
  ].join("\n");
}
