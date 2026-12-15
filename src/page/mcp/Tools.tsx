import { type ReactNode, useId, useState } from "react";
import type { McpTool, ReadResult } from "@yourcanvas/protocol/contracts/connection-engine";
import { Segments } from "../assistant/Rows.tsx";
import { Page } from "../components/Page.tsx";
import { OpenRow, Rows, RowSwitch, SRow } from "../components/Setting.tsx";
import { Mark } from "../intro/placeholders.tsx";
import type { Lang } from "../intro/language.ts";
import { UI_ICON } from "../shell/icons.ts";
import { CODES } from "@yourcanvas/protocol/codes";
import { codeWords } from "../code-words.ts";
import { message } from "../words.ts";
import { MCP_WORDS, type McpWords } from "./words.ts";

export interface ToolGroup { key: string; title: string; tools: McpTool[] }

export interface ToolActions {
  onSwitch: (tool: McpTool, on: boolean) => Promise<unknown>;
  onMode: (tool: McpTool, mode: "ask" | "free") => Promise<unknown>;
  onTest?: (tool: McpTool) => Promise<ReadResult>;
}

export function groupsOf(tools: McpTool[], w: McpWords): ToolGroup[] {
  const reads = tools.filter((t) => t.hints.readOnly === true);
  const changes = tools.filter((t) => t.hints.readOnly !== true);
  return [
    { key: "reads", title: w.reads(reads.length), tools: reads },
    { key: "changes", title: w.changes(changes.length), tools: changes },
  ].filter((g) => g.tools.length > 0);
}

const shownOf = (t: McpTool) => (t.state === "new" && t.listed ? t.listed : t);

type Schema = { type?: unknown; properties?: Record<string, Schema>; required?: unknown; items?: Schema; enum?: unknown[]; minimum?: unknown; maximum?: unknown };

function kindWords(s: Schema | undefined, w: McpWords): string {
  if (!s || typeof s !== "object") return w.typeWords.object!;
  if (Array.isArray(s.enum) && s.enum.length) return w.oneOf(s.enum.slice(0, 6).map(String).join(", "));
  if (typeof s.minimum === "number" && typeof s.maximum === "number") return w.range(s.minimum, s.maximum);
  const type = Array.isArray(s.type) ? s.type.find((x) => x !== "null") : s.type;
  if (type === "array") return w.listOf(s.items ? kindWords(s.items, w) : w.typeWords.string!);
  return (typeof type === "string" && w.typeWords[type]) || w.typeWords.object!;
}

export function fieldsOf(input: Record<string, unknown>): { name: string; schema: Schema | undefined; needed: boolean }[] {
  const s = input as Schema;
  const required = Array.isArray(s.required) ? s.required.filter((r): r is string => typeof r === "string") : [];
  return Object.entries(s.properties && typeof s.properties === "object" ? s.properties : {}).map(([name, schema]) => ({ name, schema, needed: required.includes(name) }));
}

const takesNothingNeeded = (t: McpTool) => fieldsOf(t.input).every((f) => !f.needed);

function Fields({ input, was, w }: { input: Record<string, unknown>; was?: Record<string, unknown>; w: McpWords }) {
  const fields = fieldsOf(input);
  const before = was ? new Map(fieldsOf(was).map((f) => [f.name, f])) : undefined;
  const said = (f: (typeof fields)[number]) => [kindWords(f.schema, w), f.needed && w.needed].filter(Boolean).join(", ");
  const gone = before ? [...before.values()].filter((b) => !fields.some((f) => f.name === b.name)) : [];
  if (!fields.length && !gone.length) return <p className="mcp-args-none">{w.takesNothing}</p>;
  return (
    <dl className="mcp-args" aria-label={w.takes}>
      {fields.map((f) => {
        const old = before?.get(f.name);
        const mark = before === undefined ? undefined : !old ? w.isNew : said(old) !== said(f) ? w.wasField(said(old))
          : JSON.stringify(old.schema) !== JSON.stringify(f.schema) ? w.changedField : undefined;
        return (
          <div key={f.name} data-new={mark !== undefined || undefined}>
            <dt><code>{f.name}</code></dt>
            <dd>{[said(f), mark].filter(Boolean).join(", ")}</dd>
          </div>
        );
      })}
      {gone.map((f) => (
        <div key={f.name} data-new="">
          <dt><code>{f.name}</code></dt>
          <dd>{w.noLongerTaken}</dd>
        </div>
      ))}
    </dl>
  );
}

function Said({ head, text, w, was }: { head: string; text: string; w: McpWords; was?: boolean }) {
  return (
    <div className="mcp-said" data-was={was || undefined}>
      <em>{head}</em>
      <span>{text.trim() || w.nothingSaid}</span>
    </div>
  );
}

export function ChangedTool({ tool, server, lang, onTurnOn, onKeepOff, busy, problem, box = false }: {
  tool: McpTool; server: string; lang: Lang; onTurnOn: () => void; onKeepOff?: () => void; busy?: boolean; problem?: string;
  box?: boolean;
}) {
  const w = MCP_WORDS[lang];
  const id = useId();
  const now = tool.listed;
  const body = (
    <div className="mcp-changed-in">
      {now && now.description === tool.description
        ? <Said head={w.saysItDoes(server)} text={now.description} w={w} />
        : <>
          <Said head={w.saidWhenOn(server)} text={tool.description} w={w} was />
          {now && <Said head={w.saysNow(server)} text={now.description} w={w} />}
        </>}
      {now && <Fields input={now.input} was={tool.input} w={w} />}
      {problem && <p className="wrong" role="alert">{problem}</p>}
      <div className="mcp-changed-acts">
        {onKeepOff && <button type="button" className="yc-button yc-button--small" disabled={busy} onClick={onKeepOff}>{w.keepOff}</button>}
        <button type="button" className="yc-button yc-button--small yc-button--primary" disabled={busy || !now} onClick={onTurnOn}>{w.turnOnAgain}</button>
      </div>
    </div>
  );
  if (!box) return body;
  return (
    <section className="mcp-changed s-needs" aria-labelledby={id}>
      <div className="s-rows">
        <div className="s-row">
          <span className="s-ico" aria-hidden="true"><Mark svg={UI_ICON.warn} /></span>
          <div className="s-txt"><span className="s-name" id={id}>{w.changedTitle(shownOf(tool).title || tool.name)}</span><span className="s-sub">{tool.on ? w.changedSubOn : w.changedSub}</span></div>
        </div>
        {body}
      </div>
    </section>
  );
}

function ToolRow({ tool, lang, showId, href }: { tool: McpTool; lang: Lang; showId: boolean; href: string }) {
  const w = MCP_WORDS[lang];
  const shown = shownOf(tool);
  const gone = tool.state === "removed";
  const changed = tool.state === "changed";
  const sub = gone ? w.gone : changed ? (tool.on ? w.changedOnRow : w.changedOff) : tool.state === "new" ? w.newTool : undefined;
  return (
    <div className="mcp-tool">
      <OpenRow className="mcp-tool-row" dim={!tool.on} href={href} sub={sub}
        name={<>{shown.title || tool.name}{showId && <code className="mcp-id">{tool.name}</code>}</>}
        end={<span className={`s-value mcp-how${tool.on && tool.mode === "free" ? " free" : ""}`}>{!tool.on ? w.toolOff : tool.mode === "ask" ? w.ask : w.free}</span>} />
    </div>
  );
}

export function ToolPage({ tool, server, lang, actions, back }: { tool: McpTool; server: string; lang: Lang; actions: ToolActions; back: ReactNode }) {
  const w = MCP_WORDS[lang];
  const ids = useId();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [tried, setTried] = useState<{ result: ReadResult } | { error: string }>();
  const shown = shownOf(tool);
  const title = shown.title || tool.name;
  const gone = tool.state === "removed";
  const changed = tool.state === "changed";
  const run = async (what: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await what();
    } catch (error) {
      setProblem(said(error, lang));
    } finally {
      setBusy(false);
    }
  };
  const test = async () => {
    setTried(undefined);
    setBusy(true);
    try {
      setTried({ result: await actions.onTest!(tool) });
    } catch (error) {
      setTried({ error: said(error, lang) });
    } finally {
      setBusy(false);
    }
  };
  const sub = gone ? w.gone : changed ? (tool.on ? w.changedOnRow : w.changedOff) : tool.state === "new" ? w.newTool : w.useToolSub;
  return (
    <Page title={title} className="mcp-part mcp-tool-page" crumb={back} lead={tool.name !== title ? <code className="mcp-id">{tool.name}</code> : undefined}>
      {changed
        ? <ChangedTool tool={tool} server={server} lang={lang} busy={busy} onTurnOn={() => void run(() => actions.onSwitch(tool, true))} box />
        : <section className="s-box mcp-says" aria-label={w.saysItDoes(server)}>
          <Said head={w.saysItDoes(server)} text={shown.description} w={w} />
        </section>}
      <Rows label={title} className="mcp-tool-rows">
        <SRow name={w.useTool} nameId={`${ids}-name`} sub={sub}
          end={<RowSwitch labelledBy={`${ids}-name`} checked={tool.on} disabled={busy || gone || (changed && !tool.on)}
            onChange={(on) => void run(() => actions.onSwitch(tool, on))} />} />
        {tool.on && !changed && (
          <SRow name={w.beforeItRuns} nameId={`${ids}-before`} sub={tool.hints.readOnly !== true ? w.passesOn : undefined}
            end={<Segments name={`${ids}-mode`} labelledBy={`${ids}-before`} value={tool.mode} disabled={busy} problem={problem}
              options={[{ value: "ask", label: w.ask }, { value: "free", label: w.free }]}
              onPick={(v) => void run(() => actions.onMode(tool, v as "ask" | "free"))} />} />
        )}
        {tool.on && tool.mode === "free" && tool.state === "active" && actions.onTest && takesNothingNeeded(tool) && (
          <SRow name={w.tryIt} sub={w.tryItSub}
            end={<button type="button" className="yc-button yc-button--small" disabled={busy} onClick={() => void test()}>{busy ? w.testing : w.test}</button>} />
        )}
        {tried && <TryResult tried={tried} lang={lang} />}
        {problem && <p className="wrong" role="alert">{problem}</p>}
      </Rows>
      {!changed && (
        <Rows title={w.takes} className="mcp-takes">
          <Fields input={shown.input} w={w} />
        </Rows>
      )}
    </Page>
  );
}

function TryResult({ tried, lang }: { tried: { result: ReadResult } | { error: string }; lang: Lang }) {
  const w = MCP_WORDS[lang];
  if ("error" in tried) return <p className="wrong" role="alert">{tried.error}</p>;
  const { result } = tried;
  if (result.outcome === "failed") {
    const why = result.reason && (CODES as readonly string[]).includes(result.reason) ? codeWords({ code: result.reason } as never, lang) : result.reason ?? "";
    return <p className="wrong" role="alert">{why}</p>;
  }
  const out = result.output ?? {};
  const text = typeof out.text === "string" ? out.text : JSON.stringify(out, null, 2);
  return <div className="mcp-tried" role="status"><p>{w.worked}</p><pre>{text}</pre></div>;
}

const said = (error: unknown, lang: Lang) => message(error, lang);

export function ToolList({ groups, lang, linkOf, showId = true, children }: {
  groups: ToolGroup[]; lang: Lang; linkOf: (tool: McpTool) => string; showId?: boolean; children?: ReactNode;
}) {
  return (
    <div className="mcp-tools">
      {children}
      {groups.map((g) => <Group key={g.key} group={g} lang={lang} linkOf={linkOf} showId={showId} />)}
    </div>
  );
}

const FOLD_OVER = 8;
const FOLDED = 5;

function Group({ group, lang, linkOf, showId }: { group: ToolGroup; lang: Lang; linkOf: (tool: McpTool) => string; showId: boolean }) {
  const w = MCP_WORDS[lang];
  const id = useId();
  const [all, setAll] = useState(false);
  const folds = group.tools.length > FOLD_OVER;
  const shown = folds && !all ? group.tools.slice(0, FOLDED) : group.tools;
  return (
    <section className="s-box mcp-group" aria-labelledby={id}>
      <h2 className="s-head" id={id}>{group.title}</h2>
      <div className="s-rows">
        {shown.map((t) => <ToolRow key={t.name} tool={t} lang={lang} showId={showId} href={linkOf(t)} />)}
        {folds && (
          <div className="s-row s-open-row mcp-more">
            <button type="button" className="s-open" aria-expanded={all} onClick={() => setAll(!all)}>
              <span className="s-txt"><span className="s-name">{all ? w.fewer : w.more(group.tools.length - FOLDED)}</span></span>
            </button>
            <span className="s-chev" data-open={all || undefined} aria-hidden="true"><Mark svg={UI_ICON.down} /></span>
          </div>
        )}
      </div>
    </section>
  );
}
