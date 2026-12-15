import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import type { DefaultAssistant, TaskSummary } from "../../lib/types.ts";
import { AccountPart, useAccount } from "../account/Account.tsx";
import { accountValue, accountWords } from "../account/words.ts";
import { choiceOf } from "../assistant/assistant.ts";
import { BigSheet } from "../components/BigSheet.tsx";
import { useConnect } from "../connect/Connect.tsx";
import { PictureChoice, Rows, RowSwitch, SRow } from "../components/Setting.tsx";
import { Segments } from "../assistant/Rows.tsx";
import { type Lang, LANGUAGES } from "../intro/language.ts";
import { Mark } from "../intro/placeholders.tsx";
import { useLive, useRead } from "../live.tsx";
import { pageNotices, readPageNotices, type NoticePermission } from "../notices.ts";
import { Assistant, AssistantPage } from "../screens/Assistant.tsx";
import { McpPart, useMcpNeeds } from "../mcp/Servers.tsx";
import { harnessAt } from "../assistant/assistant.ts";
import { HomeDevices } from "../screens/Devices.tsx";
import { devicesWords } from "../devices/words.ts";
import { GeneralPart } from "../screens/Settings.tsx";
import { TaskScreen, Tasks } from "../screens/Tasks.tsx";
import { MemoryPart } from "../memory/MemoryPart.tsx";
import { useMemory } from "../memory/use.ts";
import { Security } from "../security/Security.tsx";
import { securityWords } from "../security/words.ts";
import { settingsWords } from "../settings/words.ts";
import { Page } from "../components/Page.tsx";
import { HARNESS_NAMES, homeKind } from "../words.ts";
import { UI_ICON } from "./icons.ts";
import type { MenuPlace } from "./kept.ts";
import { type Look, type Surface, SURFACES, TINT_COLOURS, type TintColour, tonesOf } from "./look.ts";
import { needsYou, SHELL_WORDS, type ShellWords } from "./words.ts";
import { wallStyle } from "../wall/own.ts";
import type { Wall as CanvasWall } from "@yourcanvas/protocol/contracts/assistant-engine";

const PARTS = ["general", "look", "assistant", "memory", "tasks", "home", "security", "account"] as const;
type Part = (typeof PARTS)[number];

const GROUPS: Part[][] = [["general", "look"], ["assistant", "memory", "tasks"], ["home", "security", "account"]];

const PART_ICON: Record<Part, string> = {
  general: UI_ICON.general, look: UI_ICON.palette, assistant: UI_ICON.spark, memory: UI_ICON.memory, tasks: UI_ICON.calendar,
  home: UI_ICON.server, security: UI_ICON.shield, account: UI_ICON.user,
};

const PART_ADDRESS: Record<Part, string> = {
  general: "#/settings/general", look: "#/settings/look", assistant: "#/assistant", memory: "#/settings/memory", tasks: "#/tasks",
  home: "#/settings/home", security: "#/settings/security", account: "#/settings/account",
};

export const SETTINGS_PLACES = ["settings", "tasks", "devices", "assistant", "home"];

const NOW_IN: Record<string, Part> = { devices: "home", language: "general", notices: "general", connect: "account" };

function partAt([place, detail]: string[]): Part | undefined {
  const name = place !== "settings" ? place! : detail;
  if (name === undefined) return PARTS[0];
  return (PARTS as readonly string[]).includes(name) ? name as Part : NOW_IN[name];
}

type WallOf = CanvasWall | undefined;

export function SettingsSheet({ lang, route, look, surface, onLook, wall, menu, onMenu, onClose, update, check, updateWord }: {
  lang: Lang;
  route: string[];
  look: Look;
  surface: Surface;
  onLook: (look: Look) => void;
  wall: WallOf;
  menu: MenuPlace;
  onMenu: (m: MenuPlace) => void;
  onClose: () => void;
  update?: ReactNode;
  check?: { button: ReactNode; line: ReactNode };
  updateWord?: string;
}) {
  const w = SHELL_WORDS[lang];
  const ws = settingsWords(lang);
  const part = partAt(route);
  const atList = route.length === 1 && route[0] === "settings";
  const task = route[0] === "tasks" ? route[1] : undefined;
  const mcp = part === "assistant" && route[0] === "assistant" && route[1] === "mcp" ? route.slice(1).join("/") : undefined;
  const harness = part === "assistant" && route[0] === "assistant" ? harnessAt(route[1]) : undefined;
  const homeAt = part === "home" && route[0] === "settings" && route[1] === "home" && route.length > 2 ? route.slice(2) : undefined;
  const below = mcp ?? harness ?? homeAt?.join("/") ?? task;
  const mcpNeeds = useMcpNeeds();
  const assistant = useRead((c) => c.assistant<DefaultAssistant>("default.get"), [], ["assistant"]).data;
  const tasks = useRead((c) => c.assistant<{ tasks: TaskSummary[] }>("task.list"), [], ["tasks", "library"]).data?.tasks;
  const waiting = useMemory().data?.waiting.length ?? 0;
  const refused = (useRead((c) => c.harnessSignIns(), [], ["assistant"]).data ?? []).filter((s) => s.state === "refused");
  const { home, homeProblem } = useLive();
  const kind = homeKind(home, homeProblem);
  const wd = devicesWords(lang);
  const lock = home?.lock;
  const wa = accountWords(lang);
  const account = useAccount(part === "account");
  const connect = useConnect(account.account ? account.account.state === "signed in" : undefined);
  const [pageState, setPageState] = useState<NoticePermission>(pageNotices);
  useEffect(() => {
    const sync = () => void readPageNotices().then(setPageState, () => {});
    sync();
    const onVisible = () => {
      if (document.visibilityState === "visible") sync();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);
  const onOff = securityWords(lang).value;
  const needs = kind === "runs" && needsYou(lang, assistant, refused.map((s) => s.harness)) !== undefined;
  const answers = assistant?.harness ? choiceOf(assistant, assistant.harness) : undefined;
  const value: Partial<Record<Part, string>> = {
    general: LANGUAGES.find((l) => l.id === lang)?.name,
    look: w.look.looks[surface],
    assistant: mcpNeeds ? ws.home.needs : assistant ? (answers ? HARNESS_NAMES[answers.harness] : w.inSettings.notChosen) : undefined,
    tasks: tasks ? String(tasks.length) : undefined,
    home: updateWord ?? (kind === "looking" ? undefined : needs ? ws.home.needs : kind === "runs" ? wd.homeRuns : kind === "problem" ? wd.homeGone : wd.homeNot),
    security: lock && onOff[lock === "off" ? "off" : "on"],
    account: account.account && accountValue(wa, account.account),
  };

  const main = useRef<HTMLDivElement>(null);
  const lastPart = useRef(part);
  useEffect(() => {
    main.current?.scrollTo({ top: 0 });
    const from = lastPart.current;
    lastPart.current = part;
    const raf = requestAnimationFrame(() => {
      const at = document.activeElement;
      if (at && at !== document.body && at.checkVisibility()) return;
      const rail = main.current?.parentElement?.querySelector(".srail nav");
      const title = main.current?.querySelector<HTMLElement>(".view h1");
      const row = rail?.querySelector<HTMLElement>(`a[href="${from ? PART_ADDRESS[from] : ""}"]`) ?? rail?.querySelector<HTMLElement>("a");
      [title, row].find((el) => el?.checkVisibility())?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(raf);
  }, [part, atList, below]);

  return (
    <BigSheet className={`settings flat${atList ? " at-list" : ""}`} labelledBy="settings-title" onClose={onClose}>
      <aside className="srail">
        <h2 id="settings-title">{w.inSettings.title}</h2>
        <nav aria-label={w.inSettings.title}>
          {GROUPS.map((g, gi) => (
            <div key={gi} className="s-grp" role="group" aria-labelledby={`s-group-${gi}`}>
              <p className="s-ghead" id={`s-group-${gi}`}>{ws.groups[gi]}</p>
              {g.map((p) => (
                <a key={p} href={PART_ADDRESS[p]} aria-current={p === part ? "page" : undefined}>
                  <span className="ico s-ico-wrap">
                    <Mark svg={PART_ICON[p]} />
                    {p === "memory" && waiting > 0 && <span className="menu-count" aria-hidden="true">{waiting}</span>}
                  </span>
                  <span>{ws.parts[p]}{p === "memory" && waiting > 0 && <span className="yc-sr-only">, {ws.waiting(waiting)}</span>}</span>
                  {value[p] !== undefined && <small data-needs={(p === "home" && (needs || updateWord !== undefined)) || (p === "assistant" && mcpNeeds) ? "" : undefined}>{value[p]}</small>}
                  <i className="schev" aria-hidden="true" />
                </a>
              ))}
            </div>
          ))}
        </nav>
      </aside>
      <div className="smain" ref={main}>
        <button type="button" className="sx" onClick={onClose}><Mark svg={UI_ICON.close} /><span className="yc-sr-only">{w.close}</span></button>
        {below === undefined && <a className="sback" href="#/settings"><Mark svg={UI_ICON.back} /><span>{w.inSettings.title}</span></a>}
        <div className="view" key={`${part}/${below ?? ""}`}>
          {part === "general" && <GeneralPart pageState={pageState} onPageState={setPageState} />}
          {part === "look" && <AppearancePart lang={lang} w={w} look={look} surface={surface} onLook={onLook} wall={wall} menu={menu} onMenu={onMenu} />}
          {part === "assistant" && (harness ? <AssistantPage harness={harness} /> : mcp === undefined ? <Assistant /> : <McpPart route={route} />)}
          {part === "memory" && <MemoryPart />}
          {part === "tasks" && (task ? <TaskScreen key={task} name={task} /> : <Tasks />)}
          {part === "home" && <HomeDevices at={homeAt} update={update} check={check} />}
          {part === "security" && <Security />}
          {part === "account" && <AccountPart w={wa} lang={lang} read={account} connect={connect} />}
          {part === undefined && <p className="quiet">{w.inSettings.none}</p>}
        </div>
      </div>
    </BigSheet>
  );
}

function AppearancePart({ lang, w, look, surface, onLook, wall, menu, onMenu }: {
  lang: Lang; w: ShellWords; look: Look; surface: Surface; onLook: (look: Look) => void; wall: WallOf; menu: MenuPlace; onMenu: (m: MenuPlace) => void;
}) {
  const wl = w.look;
  const ws = settingsWords(lang);
  const wallShown: CSSProperties = wallStyle(wall);
  const following = look.surface === "computer";
  const tinted = (tint: string) => onLook({ surface: "tinted", tint });
  const fromWall = tonesOf("wall", wall);
  const own = look.tint !== "wall" && !Object.values(TINT_COLOURS).some(([top]) => top === look.tint);
  return (
    <Page title={ws.parts.look} className="look-part">
      <Rows label={wl.surface} bare>
        <PictureChoice name="look" label={wl.surface} value={surface} onPick={(s) => onLook({ ...look, surface: s })}
          options={SURFACES.map((s) => ({ value: s, label: wl.looks[s], picture: <i style={wallShown}><b data-look={s} /></i> }))} />
      </Rows>
      <Rows>
        {surface === "tinted" && (
          <SRow name={wl.colour} nameId="look-colour" end={
            <div className="tints" role="group" aria-labelledby="look-colour">
              <button type="button" className="tint" aria-pressed={look.tint === "wall"} aria-label={wl.colours.wall} title={wl.colours.wall}
                style={{ background: `linear-gradient(135deg, ${fromWall.top}, ${fromWall.bottom})` }} onClick={() => tinted("wall")} />
              {(Object.entries(TINT_COLOURS) as [TintColour, readonly [string, string]][]).map(([id, [top, bottom]]) => (
                <button key={id} type="button" className="tint" aria-pressed={look.tint === top} aria-label={wl.colours[id]} title={wl.colours[id]}
                  style={{ background: `linear-gradient(135deg, ${top}, ${bottom})` }} onClick={() => tinted(top)} />
              ))}
              <label className={`tint own${own ? " on" : ""}`} title={wl.colours.own}>
                <input type="color" aria-label={wl.colours.own} value={own ? look.tint : "#3a2c38"} onChange={(e) => tinted(e.target.value.toLowerCase())} />
              </label>
            </div>
          } />
        )}
        <SRow name={wl.computer[0]} sub={wl.computer[1]} nameId="look-computer" subId="look-computer-sub"
          end={<RowSwitch labelledBy="look-computer" describedBy="look-computer-sub" checked={following}
            onChange={(on) => onLook({ ...look, surface: on ? "computer" : surface })} />} />
        <SRow name={ws.look.menu} nameId="look-menu"
          end={<Segments name="menu-place" labelledBy="look-menu" value={menu} options={(["top", "left"] as const).map((m) => ({ value: m, label: w.tour[m] }))} onPick={(m) => onMenu(m as MenuPlace)} />} />
      </Rows>
      <p className="s-note">{ws.look.note}</p>
    </Page>
  );
}
