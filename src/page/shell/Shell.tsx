import { useMcpAppLinks } from "../mcp/Servers.tsx";
import { Changed } from "../components/Changed.tsx";
import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Canvas, Harness, WallGiven } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { Flow } from "@yourcanvas/protocol/widget/steps";
import { useFlowConsent } from "../components/Steps.tsx";
import { fileName, MOST_BYTES as CANVAS_FILE_MOST, readFile, saveFile } from "../canvas/canvas-file.ts";
import { CanvasForm, type FormMode } from "../canvas/CanvasForm.tsx";
import { type CanvasUi, CanvasView } from "../canvas/CanvasView.tsx";
import { useForm } from "../canvas/grid.ts";
import { type Canvases, useCanvases } from "../canvas/useCanvases.ts";
import { CANVAS_WORDS, type CanvasWords } from "../canvas/words.ts";
import { CHAT_WORDS } from "../chat-words.ts";
import { Dialog } from "../components/Dialog.tsx";
import { SheetLeaving } from "../components/BigSheet.tsx";
import { Mark } from "../intro/placeholders.tsx";
import type { Lang } from "../intro/language.ts";
import { reducedMotion } from "../intro/motion.ts";
import { bootShown } from "../boot.tsx";
import { DEFAULT_WALL, Wall } from "../intro/wall.tsx";
import { useLive, useRead } from "../live.tsx";
import { GoBackRow, LookButton, LookLine, UpdateButton, updateInSettings, UpdateRow } from "./UpdateButton.tsx";
import { WORDS as UPDATE_WORDS } from "./update-words.ts";
import { UpdateCover } from "./UpdateCover.tsx";
import { updating } from "./update-steps.ts";
import { useUpdates } from "./Updates.tsx";
import { ApprovalDialog } from "../screens/Approval.tsx";
import { approvalsCounts, type Group, GROUPS, waitingActions } from "../screens/Approvals.tsx";
import { Ideas, useGalleryAppLinks } from "../ideas/Ideas.tsx";
import { WhereFrom } from "../ideas/WhereFrom.tsx";
import { OpenSheet } from "../canvas/Opened.tsx";
import { Chat } from "../screens/Chat.tsx";
import { answering as answeringOf, choiceOf, modelLine } from "../assistant/assistant.ts";
import { forgetPlaced, type Placed } from "../builder/try.tsx";
import { takeBack } from "../builder/build.ts";
import { BUILD_WORDS } from "../builder/words.ts";
import { SourcesSheet } from "../sources/Sheet.tsx";
import { ApprovalsSheet } from "./ApprovalsSheet.tsx";
import { engineAnswers, HARNESS_NAMES, homeKind, message } from "../words.ts";
import { counted as countedOf, greetingLine } from "../canvas/text.ts";
import { usePersonName } from "../person.ts";
import { ASSISTANT_WORDS } from "../assistant/words.ts";
import { placeOfRun } from "../../lib/notices.ts";
import type { DefaultAssistant, ModelList } from "../../lib/types.ts";
import { LOGO, UI_ICON } from "./icons.ts";
import { AiOut } from "./AiOut.tsx";
import { keepAiOut, keepTourSeen, keepWidgetMenuTold, keptAiOut, tourSeen, useLarger, useMenuPlace, widgetMenuTold, type MenuPlace } from "./kept.ts";
import { tonesOf, usePhoneBars, useLook, useSurface } from "./look.ts";
import { type PopItem, PopMenu } from "./PopMenu.tsx";
import { DiagnosisSheet, diagnosisFrom, FeedbackSheet } from "./Feedback.tsx";
import { FEEDBACK_WORDS } from "./feedback-words.ts";
import { DIAGNOSIS_EVENT } from "../../lib/diagnosis-event.ts";
import { UPDATE_CHECK_EVENT } from "../../lib/update-check-event.ts";
import { AwayMark } from "../connect/AwayMark.tsx";
import { homePlace } from "../../lib/home-place.ts";
import { FrontDoorError } from "../../lib/errors.ts";
import { useWay } from "../connect/way.ts";
import { hashOf, useLinger, useRoute } from "./route.ts";
import { DeviceNote } from "../devices/DeviceNote.tsx";
import { SETTINGS_PLACES, SettingsSheet } from "./SettingsSheet.tsx";
import { byFinger, menuPart, Tour, WIDGET_STEP } from "./Tour.tsx";

interface AppKeyboard {
  getPlatform?: () => string;
  Plugins?: {
    Keyboard?: {
      addListener(event: "keyboardWillShow", on: (info: { keyboardHeight: number }) => void): Promise<{ remove(): unknown }> | { remove(): unknown };
      addListener(event: "keyboardWillHide" | "keyboardDidHide", on: () => void): Promise<{ remove(): unknown }> | { remove(): unknown };
      /** iOS only: "native" shrinks the webview above the keyboard (phone/capacitor.config.json), "none" leaves it whole. */
      setResizeMode?(options: { mode: "native" | "none" }): Promise<void>;
      /** iOS only: whether WebKit may scroll the page, as it does to show a focused field over the keyboard. */
      setScroll?(options: { isDisabled: boolean }): Promise<void>;
    };
    Sheet?: { keyboardOver(options: { over: boolean }): Promise<void> };
  };
}
import { needsYou, SHELL_WORDS, type ShellWords } from "./words.ts";
import { useOwnWalls, wallChoice } from "../wall/own.ts";

type SheetName = "ideas" | "where" | "settings" | "sources" | "approvals" | "open";
const sheetAt = (place: string): SheetName | undefined =>
  place === "ideas" || place === "where" || place === "sources" || place === "approvals" || place === "open" ? place : place === "library" ? "ideas" : SETTINGS_PLACES.includes(place) ? "settings" : undefined;
const BOOT_LATE_MS = 20_000;
const RESTART_WAIT_MS = 120_000;
const SHEET_OUT_MS = 250;
const DOCK_MS = 360;

function useWindowSize(): { w: number; h: number } {
  const [size, setSize] = useState({ w: innerWidth, h: innerHeight });
  useEffect(() => {
    const on = () => setSize({ w: innerWidth, h: innerHeight });
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return size;
}

function useSeconds(on: boolean) {
  const [, setNow] = useState(0);
  useEffect(() => {
    if (!on) return;
    const every = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(every);
  }, [on]);
}

const AWAY = '<svg viewBox="0 0 20 20" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l14 14"/><path d="M2.5 7.6a11 11 0 0 1 4-2.4M9.5 4.6a11 11 0 0 1 8 3M5 10.4a7 7 0 0 1 3-1.7M12.3 9a7 7 0 0 1 2.7 1.4M7.6 13.1a3.6 3.6 0 0 1 4.6-.3"/><circle cx="10" cy="15.8" r=".6" fill="currentColor"/></g></svg>';

export function Shell({ lang, onPairAgain, onPairElsewhere }: {
  lang: Lang;
  onPairAgain?: () => void;
  onPairElsewhere?: () => void;
}) {
  const w = SHELL_WORDS[lang];
  const live = useLive();
  useMcpAppLinks();
  useGalleryAppLinks();
  const way = useWay();
  const route = useRoute();
  const [screen = ""] = route;
  const chat = screen === "chat" || screen === "build";
  const behind = useRef<string[]>([]);
  const beforeSheet = useRef<string[]>([]);
  const toDock = useRef(false);
  if (chat) toDock.current = false;
  if (!chat) behind.current = toDock.current ? beforeSheet.current : route;
  if (!chat && !sheetAt(route[0] ?? "")) beforeSheet.current = route;
  const shown = chat ? (sheetAt(behind.current[0] ?? "") ? beforeSheet.current : behind.current) : route;
  const [place = "", detail] = shown;
  const onCanvas = place === "";
  const sheet = sheetAt(place);
  const size = useWindowSize();
  const [wide, setWide] = useLarger();
  const wideOpen = wide && chat && size.w > 820 && size.h > 560;
  const lastChat = useRef("#/chat");
  if (screen === "chat") lastChat.current = hashOf(route);
  const panel = useLinger<{ id: string }>(chat ? { id: route[1] ?? "" } : undefined, DOCK_MS);
  const bw = BUILD_WORDS[lang];
  const [ring, setRing] = useState<number>();

  const [menu, setMenu] = useMenuPlace();
  const windowForm = useForm();
  const form = wideOpen ? "narrow" : windowForm;
  const cw = CANVAS_WORDS[lang];
  const canvases = useCanvases();
  const person = usePersonName();
  const { cv, list, shown: canvas, read } = canvases;
  const name = canvas?.name ?? "";
  const { programUpdate, update } = useUpdates();
  const homeUpdating = updating(programUpdate.program)?.what === "home" || update.view?.kind === "back" || (update.view?.kind === "cover" && update.view.run.what === "home");
  const wasUpdating = useRef(false);
  useEffect(() => {
    if (wasUpdating.current && !homeUpdating) (live.reopen(), live.refresh(), canvases.again());
    wasUpdating.current = homeUpdating;
  }, [homeUpdating]);
  const away = live.away && !homeUpdating;
  const canvasesProblem = homeUpdating ? undefined : canvases.problem;
  const tileCount = read ? countedOf(read.placements).length : 0;
  const [helpFrom, setHelpFrom] = useState<HTMLElement>();
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [diagnosisOpen, setDiagnosisOpen] = useState(false);
  useEffect(() => {
    const open = () => void (document.querySelector(".yc-locked") || setDiagnosisOpen(true));
    addEventListener(DIAGNOSIS_EVENT, open);
    return () => removeEventListener(DIAGNOSIS_EVENT, open);
  }, []);
  const lookNow = useRef(update.look);
  lookNow.current = update.look;
  useEffect(() => {
    const look = () => ((location.hash = "#/settings/home"), lookNow.current());
    addEventListener(UPDATE_CHECK_EVENT, look);
    return () => removeEventListener(UPDATE_CHECK_EVENT, look);
  }, []);
  const settingsOpen = sheet === "settings";
  useEffect(() => void (settingsOpen || update.forgetLook()), [settingsOpen]);
  const [pop, setPop] = useState<{ label: string; from: HTMLElement; items: PopItem[]; at?: { x: number; y: number; clear?: number } }>();
  const [note, setNote] = useState<{ text: string; undo?: () => void; act?: string; n: number }>();
  const [asking, setAsking] = useState<{ q: Parameters<CanvasUi["confirm"]>[0]; answer: (yes: boolean) => void }>();
  const [editing, setEditing] = useState<FormMode>();
  const [arranging, setArranging] = useState(false);
  const [customising, setCustomising] = useState(false);
  const [arrangeFrom, setArrangeFrom] = useState<number>();
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(undefined), note.undo ? 6000 : 2600);
    return () => clearTimeout(t);
  }, [note]);
  const toast = useLinger(note, reducedMotion() ? 0 : SHEET_OUT_MS);
  const notes = useRef(0);
  const ui: CanvasUi = {
    menu: (label, from, items, at) => setPop({ label, from, items, at }),
    closeMenu: () => setPop(undefined),
    toast: (text, undo, act) => setNote({ text, undo, act, n: ++notes.current }),
    confirm: (q) => new Promise((answer) => setAsking({ q, answer })),
    approve: (action) => setApproving(action),
  };
  const [tour, setTour] = useState<{ at: number; widgetMenu?: boolean } | null>(null);
  const [tourAsked, setTourAsked] = useState(false);
  const wasReady = useRef(false);
  const [late, setLate] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setLate(true), BOOT_LATE_MS);
    return () => clearTimeout(t);
  }, []);
  const ready = (wasReady.current ||= !!(canvases.problem || live.away || late || (list && (!canvas || read))));
  const shownOnce = useRef(false);
  shownOnce.current ||= !!(list && (!canvas || read));
  const [restart, setRestart] = useState<"going" | "failed">();
  const noAnswer = !shownOnce.current && !homeUpdating && (restart === "going" || away || canvases.away || (late && !canvasesProblem));
  const at = homePlace();
  const [pairing, setPairing] = useState<"going" | "taken" | "failed">();
  const [forgetting, setForgetting] = useState(false);
  const pairHere = () => {
    if (at.here || !at.anew) return;
    setPairing("going");
    at.anew().then(() => location.reload(), (error: unknown) => {
      if (error instanceof FrontDoorError && (error.coded?.code as string | undefined) === "home answers") return location.reload();
      setPairing(error instanceof FrontDoorError && error.coded?.code === "first device only" ? "taken" : "failed");
    });
  };
  const restartHome = at.here && at.restart ? () => {
    setRestart("going");
    const until = Date.now() + RESTART_WAIT_MS;
    const left = () => Math.max(0, until - Date.now());
    const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    const deadline = sleep(RESTART_WAIT_MS).then(() => "late" as const);
    void Promise.race([at.restart!(), deadline]).then(async (said) => {
      while (said !== "late" && left() > 0) {
        const began = Date.now();
        const s = await live.client.within(Math.min(2_000, left())).state().catch(() => undefined);
        if (s && (s.lock === "locked" || engineAnswers(s.assistantEngine))) break;
        await sleep(Math.min(left(), Math.max(0, 1_000 - (Date.now() - began))));
      }
      setRestart(undefined);
      live.reopen();
      live.refresh();
      canvases.again();
    }, () => setRestart("failed"));
  } : undefined;
  const canMake = !live.away && !canvases.problem;
  const [overBoot] = useState(bootShown);
  const begun = !overBoot || ready;
  const [entering, setEntering] = useState(true);
  useEffect(() => {
    if (!begun) return;
    const t = setTimeout(() => setEntering(false), 1100);
    return () => clearTimeout(t);
  }, [begun]);

  const [approving, setApproving] = useState<string>();
  const group = place === "approvals" && (GROUPS as readonly string[]).includes(detail ?? "") ? detail as Group : undefined;
  const approvalId = place === "approvals" && !group ? detail : undefined;
  useEffect(() => {
    if (approvalId) setApproving(approvalId);
  }, [approvalId]);
  useEffect(() => {
    if (screen === "proposals") location.replace("#/approvals/tasks");
    else if (screen === "build") location.replace(route[1] ? `#/chat/${route[1]}` : "#/chat");
    else if (screen !== "" && !chat && !sheetAt(screen)) location.replace("#/");
  }, [screen]);
  const closeApproval = () => {
    setApproving(undefined);
    if (approvalId) location.hash = "#/approvals";
  };

  const counted = approvalsCounts(live.actions, live.proposals);
  const waiting = live.listsProblem || live.away ? { actions: 0, tasks: 0 } : { actions: waitingActions(live.actions).length, tasks: counted.tasks };
  useSeconds(waiting.actions > 0);

  useEffect(() => {
    if (!onCanvas || chat || tour || !list || !(tourAsked || !tourSeen(localStorage))) return;
    const t = setTimeout(() => {
      setTourAsked(false);
      setTour({ at: 0 });
    }, tourAsked ? 400 : reducedMotion() ? 200 : 1500);
    return () => clearTimeout(t);
  }, [onCanvas, chat, tourAsked, tour !== null, list !== undefined]);
  const endTour = () => {
    keepTourSeen(localStorage);
    setTour(null);
  };
  const toursWidgets = tour !== null && (tour.widgetMenu === true || (tour.at === WIDGET_STEP && tileCount > 0));
  useEffect(() => {
    if (toursWidgets) keepWidgetMenuTold(localStorage);
  }, [toursWidgets]);
  const tourRanHere = useRef(false);
  if (tour && !tour.widgetMenu) tourRanHere.current = true;
  useEffect(() => {
    if (!onCanvas || chat || tour || tourAsked || tourRanHere.current || !list || tileCount === 0 || !tourSeen(localStorage) || widgetMenuTold(localStorage)) return;
    const t = setTimeout(() => setTour({ at: 0, widgetMenu: true }), reducedMotion() ? 200 : 1500);
    return () => clearTimeout(t);
  }, [onCanvas, chat, tourAsked, tour !== null, list !== undefined, tileCount > 0]);
  useEffect(() => (setPop(undefined), setHelpFrom(undefined)), [sheet, chat]);
  useEffect(() => {
    if ((!onCanvas || chat) && tour) endTour();
  }, [onCanvas, chat]);
  useEffect(() => {
    if (!onCanvas || chat) setArranging(false);
  }, [onCanvas, chat]);
  useEffect(() => setArranging(false), [canvas?.id]);
  const arrange = (on: boolean, from?: number) => {
    setArrangeFrom(from);
    setArranging(on && canvas !== undefined);
    if (on && !onCanvas) location.hash = "#/";
    if (!on && arranging) requestAnimationFrame(() => menuPart(menu === "left" ? "rail-arrange" : "bar-arrange")?.focus({ preventScroll: true }));
  };

  const open = (c: Canvas) => {
    canvases.choose(c.id);
    if (!onCanvas || chat) location.hash = "#/";
  };
  const made = async (chosen: { name?: string; wall?: WallGiven; text?: string }) => {
    if (editing?.kind === "new") {
      const canvas = await cv.add({ name: chosen.name!, wall: chosen.wall, text: chosen.text });
      canvases.choose(canvas.id);
      if (!onCanvas || chat) location.hash = "#/";
    } else if (editing?.kind === "rename") await cv.rename(editing.canvas.id, chosen.name!);
    else if (editing?.kind === "restyle") await cv.style(editing.canvas.id, { wall: chosen.wall, text: chosen.text });
    setEditing(undefined);
    canvases.again();
  };
  const removeCanvas = async (c: Canvas) => {
    try {
      const [its, tiles, { tasksOff: paused }] = await Promise.all([cv.get(c.id), cv.tiles(), cv.remove(c.id, true)]);
      const going = its.placements.map((p) => p.tile.id!);
      const toLibrary = going.filter((id) => tiles.find((t) => t.id === id)?.canvases.every((x) => x === c.id)).length;
      const stays = going.length - toLibrary;
      const body = [cw.removeAsk.goes(toLibrary, paused), stays ? cw.removeAsk.others(stays) : ""].filter(Boolean).join(" ");
      if (!(await ui.confirm({ title: cw.removeAsk.title(c.name), body, yes: cw.removeAsk.yes, no: cw.removeAsk.no }))) return;
      const next = list?.filter((x) => x.id !== c.id)[Math.max(0, c.position - 1)];
      await cv.remove(c.id);
      if (next) canvases.choose(next.id);
      canvases.again();
    } catch (error) {
      ui.toast(cw.failed(message(error)));
    }
  };
  const exportCanvas = async (c: Canvas) => {
    try {
      const { file, left } = await cv.exportFile(c.id);
      if (!(await saveFile(fileName(c.name), file))) return;
      ui.toast([cw.exported(c.name), left ? cw.stays(left) : ""].filter(Boolean).join(" "));
    } catch (error) {
      ui.toast(cw.failed(message(error)));
    }
  };
  const picker = useRef<HTMLInputElement>(null);
  const { ask: askFlows, consent } = useFlowConsent(lang);
  const importCanvas = async (picked: File | undefined) => {
    if (!picked) return;
    const file = await readFile(picked);
    if (file === undefined) return ui.toast(picked.size > CANVAS_FILE_MOST ? cw.tooLarge : cw.notCanvas);
    const opened = (answer: unknown) => {
      const { canvas: c, tasks } = answer as Awaited<ReturnType<typeof cv.importFile>>;
      setEditing(undefined);
      canvases.choose(c.id);
      canvases.again();
      if (!onCanvas || chat) location.hash = "#/";
      const needs = tasks.filter((t) => t.needs.length).length;
      const waits = tasks.filter((t) => !t.on && !t.needs.length).length;
      ui.toast([cw.imported(c.name), needs ? cw.needs(needs) : "", waits ? cw.waits(waits) : ""].filter(Boolean).join(" "));
    };
    try {
      opened(await cv.importFile(file));
    } catch (error) {
      const flows = error instanceof FrontDoorError && error.coded?.code === "flows not accepted" ? (error.coded.flows as unknown as Flow[]) : undefined;
      if (!flows) return ui.toast(cw.failed(message(error)));
      await askFlows({ flows, read: async () => flows, accept: "accept", send: (accepted) => cv.importFile(file, accepted), done: opened })
        .catch((again: unknown) => ui.toast(cw.failed(message(again))));
    }
  };
  const moveCanvas = (c: Canvas, by: number) => void cv.move(c.id, c.position + by).then(() => canvases.again(), (error) => ui.toast(cw.failed(message(error))));
  const ownItems = (): PopItem[] => {
    if (!canvas || !list) return [];
    const at = list.findIndex((c) => c.id === canvas.id);
    const side = menu === "left" ? { before: cw.moveUp, after: cw.moveDown, i: [UI_ICON.up, UI_ICON.down] } : { before: cw.moveLeft, after: cw.moveRight, i: [UI_ICON.before, UI_ICON.after] };
    return [
      { label: cw.rename, icon: UI_ICON.change, run: () => setEditing({ kind: "rename", canvas }) },
      { label: cw.restyle, icon: UI_ICON.wall, run: () => setEditing({ kind: "restyle", canvas }) },
      { label: cw.export, icon: UI_ICON.save, run: () => void exportCanvas(canvas) },
      ...(at > 0 ? [{ label: side.before, icon: side.i[0]!, run: () => moveCanvas(canvas, -1) }] : []),
      ...(at < list.length - 1 ? [{ label: side.after, icon: side.i[1]!, run: () => moveCanvas(canvas, 1) }] : []),
      { label: cw.remove, icon: UI_ICON.remove, run: () => void removeCanvas(canvas), sep: true, danger: true },
    ];
  };
  const canvasMenu = (from: HTMLElement) => canvas && setPop({ label: cw.canvasMore(canvas.name), from, items: ownItems() });
  const canvasesMenu = (from: HTMLElement) => list && setPop({ label: w.canvases, from, items: [
    ...list.map((c) => ({ label: c.name, icon: c.id === canvas?.id ? UI_ICON.check : "", checked: c.id === canvas?.id, run: () => open(c) })),
    ...(form === "narrow" && menu === "top" ? ownItems().map((it, i) => (i === 0 ? { ...it, sep: true } : it)) : []),
  ] });

  const barMenuOpen = pop?.label === w.menu;
  const barMenu = (from: HTMLElement) => {
    if (barMenuOpen || helpFrom === from) return (setPop(undefined), setHelpFrom(undefined));
    const go = (to: string) => () => void (location.hash = to);
    setPop({ label: w.menu, from, items: [
      { label: w.ideas, icon: UI_ICON.discover, current: current(place, "ideas"), run: go("#/ideas") },
      { label: w.sources, icon: UI_ICON.sources, current: current(place, "sources"), run: go("#/sources") },
      ...(canvas ? [{ label: cw.arrange, icon: UI_ICON.arrange, current: arranging ? "true" as const : undefined, run: () => arrange(!arranging) }] : []),
      { label: w.settings, icon: UI_ICON.settings, current: current(place, "settings"), run: go("#/settings"), sep: true },
      { label: w.help, icon: UI_ICON.help, run: () => setHelpFrom(from) },
    ] });
  };

  const here = useRef("#/");
  const before = useRef("#/");
  if (hashOf(route) !== here.current) (before.current = here.current, here.current = hashOf(route));
  const outside = useRef("#/");
  const dockSheet = useRef("");
  if (chat) dockSheet.current = sheetAt(behind.current[0] ?? "") ? hashOf(behind.current) : "";
  const opener = useRef<{ el: Element | null; href: string | null; text: string; sheet: SheetName; tile?: string; dock?: boolean }>(undefined);
  useLayoutEffect(() => {
    if (!sheet) return;
    const from = before.current.replace(/^#\//, "").split("/").map(decodeURIComponent);
    const backFromDock = dockSheet.current === hashOf(route) && /^#\/chat(\/|$)/.test(before.current);
    if (!backFromDock && !sheetAt(from[0] ?? "")) outside.current = before.current;
    const el = document.activeElement;
    opener.current = el && !el.closest(".big-sheet") && el !== document.body
      ? { el, href: el.getAttribute("href"), text: el.textContent ?? "", sheet, tile: sheet === "where" || sheet === "open" ? detail : undefined, dock: el.closest("#dock-panel") !== null }
      : { el: null, href: null, text: "", sheet, tile: sheet === "where" || sheet === "open" ? detail : undefined };
  }, [sheet]);
  const reopen = useRef<typeof opener.current>(undefined);
  const closeSheet = () => {
    reopen.current = opener.current;
    if (/^#\/chat(\/|$)/.test(outside.current)) (toDock.current = true, behind.current = beforeSheet.current);
    location.hash = outside.current;
  };
  useEffect(() => {
    const from = sheet ? undefined : reopen.current ?? opener.current;
    if (!from) return;
    reopen.current = undefined;
    opener.current = undefined;
    const usable = (el: Element | null | undefined): el is HTMLElement =>
      el instanceof HTMLElement && el.isConnected && el !== document.body && !el.closest("[inert], .big-sheet") && el.checkVisibility();
    const same = (): HTMLElement | undefined => (usable(from.el) ? from.el : from.href
      ? [...document.querySelectorAll<HTMLElement>(`[href="${CSS.escape(from.href)}"]`)].find((el) => usable(el) && el.textContent === from.text) : undefined);
    const fallback = () => {
      const item = from.sheet === "open" ? undefined : menuPart(`${menu === "left" ? "rail" : "bar"}-${from.sheet === "where" ? "ideas" : from.sheet}`);
      const tile = from.sheet === "where" || from.sheet === "open" ? document.querySelector(`.cv-tiles .tile[data-tile="${from.tile}"] .tile-more`) : undefined;
      return [tile, item, document.getElementById("bar-more")].find(usable);
    };
    let frames = from.el && !from.el.isConnected && from.href ? 60 : 0;
    let raf = 0;
    const go = () => {
      const at = document.activeElement;
      if (at && at !== document.body && !at.closest(".big-sheet") && !(from.dock && at.closest("#dock-panel"))) return;
      const el = same();
      if (el) return el.focus({ preventScroll: true });
      if (frames-- > 0) return void (raf = requestAnimationFrame(go));
      fallback()?.focus({ preventScroll: true });
    };
    go();
    return () => cancelAnimationFrame(raf);
  }, [sheet]);
  const openDock = () => void (location.hash = lastChat.current);
  const placed = (p: Placed) => {
    location.hash = "#/";
    document.getElementById("dock-open")?.focus({ preventScroll: true });
    setRing(p.placement);
    canvases.again();
    ui.toast(bw.landed(p.canvas), () => void takeBack(client, p).then(() => (forgetPlaced(p.tile), canvases.again(), ui.toast(bw.undone)), (error) => ui.toast(cw.failed(message(error)))), bw.undo);
  };
  const closeDock = () => {
    location.hash = hashOf(behind.current);
    document.getElementById("dock-open")?.focus({ preventScroll: true });
  };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("dialog[open]") || tour) return;
      if (helpFrom || pop) return;
      if (chat) closeDock();
    };
    document.addEventListener("keydown", on);
    return () => document.removeEventListener("keydown", on);
  });

  const { client, packages } = live;
  useOwnWalls(client, (canvases.list ?? []).map((c) => c.wall));
  const signIns = useRead((c) => c.harnessSignIns(), [], ["assistant"]).data ?? [];
  const refused = signIns.filter((h) => h.state === "refused").map((h) => h.harness);
  const chosen = useRead((c) => c.assistant<DefaultAssistant>("default.get"), [], ["assistant"]);
  const ended = chosen.data?.harness ? signIns.find((h) => h.harness === chosen.data!.harness && h.state === "refused") : undefined;
  const [aiOutDone, setAiOutDone] = useState(() => keptAiOut(localStorage));
  const aiOut = ended && chosen.data && aiOutDone[ended.harness] !== ended.refusedAt && onCanvas && !chat && !approving && !tour && !editing && !asking && !arranging && !helpFrom && !pop;
  const aiOutDoneNow = (signIn: boolean) => {
    const seen = { ...keptAiOut(localStorage), [ended!.harness]: ended!.refusedAt };
    keepAiOut(localStorage, seen);
    setAiOutDone(seen);
    if (!signIn) requestAnimationFrame(() => document.getElementById("dock-open")?.focus({ preventScroll: true }));
  };
  const home = homeKind(live.home, live.homeProblem);
  const aw = ASSISTANT_WORDS[lang];
  const needs = home === "runs" ? needsYou(lang, chosen.data, refused) : undefined;
  const homeText = home === "problem" ? live.homeProblem! : home === "looking" ? undefined : home === "runs" ? needs?.text : w.home[home];
  const wrong = home !== "runs" || needs?.wrong === true;
  useEffect(() => live.listen((e) => {
    if (e === "reopened" || e.type !== "run switched") return;
    const d = e.data as { task: string; from: Harness; to: Harness };
    const [to, from] = [HARNESS_NAMES[d.to], HARNESS_NAMES[d.from]];
    const text = /^conversation \d+$/.test(d.task) ? aw.toastTalk(to, from) : /^task proposal \d+$/.test(d.task) ? aw.toastTry(to, from) : aw.toast(d.task, to, from);
    ui.toast(text, () => void (location.hash = placeOfRun(d.task)), aw.look);
  }), [live.listen, lang]);

  const [talkHarness, setTalkHarness] = useState<Harness>();
  const who = chosen.data && (panel.shown && talkHarness ? choiceOf(chosen.data, talkHarness) : answeringOf(chosen.data));
  const models = useRead((c) => (who ? c.assistant<ModelList>("models.list", { harness: who.harness }) : Promise.resolve(undefined)), [who?.harness], ["assistant"]);
  const whoLine = who ? modelLine(who, models.data?.harness === who.harness ? models.data : undefined, lang) : "";
  const morph = (next: boolean) => {
    setWide(next);
    document.getElementById("cv-dock")?.toggleAttribute("data-resized", true);
    if (reducedMotion()) return;
    document.getElementById("cv-stage")?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, easing: "ease-out" });
  };

  const [look, setLook] = useLook();
  const looks = useSurface();
  const phoneSheet = size.w <= 560 || (chat && size.h <= 560);
  usePhoneBars(0, ((sheet !== undefined && sheet !== "where") || chat) && looks === "paper" && phoneSheet);
  const tones = tonesOf(look.tint, canvas?.wall);

  const shell = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    document.body.toggleAttribute("data-away", noAnswer);
    return () => document.body.removeAttribute("data-away");
  }, [noAnswer]);
  useLayoutEffect(() => {
    const el = shell.current;
    if (!el) return;
    const sync = () => {
      el.toggleAttribute("data-home-line", el.querySelector(":scope > .home-line") !== null);
      el.toggleAttribute("data-upd", el.querySelector(":scope > .upd-e") !== null);
    };
    sync();
    const watch = new MutationObserver(sync);
    watch.observe(el, { childList: true });
    return () => watch.disconnect();
  }, []);
  // A browser: the visual viewport, as iOS keeps the layout viewport under the keyboard. The phone app: the keyboard
  // slides over the page, as a webview resized for the keyboard paints its new size late.
  useEffect(() => {
    const vv = window.visualViewport, el = shell.current;
    if (!chat || !vv || !el) return;
    const app = (globalThis as { Capacitor?: AppKeyboard }).Capacitor;
    const keyboard = app?.Plugins?.Keyboard;
    const platform = app?.getPlatform?.();
    const short = (h: number) => el.toggleAttribute("data-short", h < 300);
    const gone = () => {
      for (const v of ["--vv-top", "--vv-h", "--kb", "--kb-lift"]) el.style.removeProperty(v);
      el.removeAttribute("data-short");
      el.removeAttribute("data-glide");
    };
    if (keyboard && (platform === "android" || platform === "ios")) {
      const over = (on: boolean) =>
        platform === "android"
          ? app?.Plugins?.Sheet?.keyboardOver({ over: on })
          : Promise.all([keyboard.setResizeMode?.({ mode: on ? "none" : "native" }), keyboard.setScroll?.({ isDisabled: on })]);
      const lift = (kb: number) => {
        el.style.setProperty("--kb", `${kb}px`);
        el.style.setProperty("--kb-lift", `${kb}px`);
        short(innerHeight - kb);
      };
      el.toggleAttribute("data-glide", platform === "ios");
      const listening = [
        keyboard.addListener("keyboardWillShow", ({ keyboardHeight }) => lift(keyboardHeight)),
        keyboard.addListener("keyboardWillHide", () => lift(0)),
      ];
      // A field elsewhere with the keyboard up has shrunk the iPhone's webview, which only the resize gives back: the
      // keyboard goes down first, then over the page.
      const field = document.activeElement;
      if (platform === "ios" && field instanceof HTMLElement && field.matches("input, textarea, [contenteditable]") && !field.closest(".dock-panel, [data-keeps-keyboard]")) {
        listening.push(keyboard.addListener("keyboardDidHide", () => void over(true)));
        field.blur();
      } else void over(true);
      return () => {
        for (const l of listening) void Promise.resolve(l).then((h) => h.remove());
        void over(false);
        gone();
      };
    }
    const set = () => {
      el.style.setProperty("--vv-top", `${vv.offsetTop}px`);
      el.style.setProperty("--vv-h", `${vv.height}px`);
      el.style.setProperty("--kb", `${Math.max(0, innerHeight - vv.height - vv.offsetTop)}px`);
      short(vv.height);
    };
    set();
    vv.addEventListener("resize", set);
    vv.addEventListener("scroll", set);
    return () => {
      vv.removeEventListener("resize", set);
      vv.removeEventListener("scroll", set);
      gone();
    };
  }, [chat]);
  useLayoutEffect(() => {
    const button = document.getElementById("dock-open");
    if (!button) return;
    const set = () => shell.current?.style.setProperty("--dock-w", `${button.offsetWidth}px`);
    set();
    const watch = new ResizeObserver(set);
    watch.observe(button);
    return () => watch.disconnect();
  }, []);
  const [closing, setClosing] = useState(false);
  const wasOpen = useRef(chat);
  useEffect(() => {
    if (!chat) document.getElementById("cv-dock")?.removeAttribute("data-resized");
    if (wasOpen.current && !chat && !reducedMotion()) {
      setClosing(true);
      const t = setTimeout(() => setClosing(false), 280);
      wasOpen.current = chat;
      return () => clearTimeout(t);
    }
    wasOpen.current = chat;
    setClosing(false);
  }, [chat]);
  const lastMenu = useRef(menu);
  useEffect(() => {
    if (lastMenu.current === menu) return;
    lastMenu.current = menu;
    const stage = document.getElementById("cv-stage");
    if (!stage) return;
    stage.style.setProperty("--shift", menu === "left" ? "-64px" : "64px");
    stage.classList.remove("shift");
    void stage.offsetWidth;
    stage.classList.add("shift");
  }, [menu]);

  const style = {
    "--yc-tint-top": tones.top, "--yc-tint-bottom": tones.bottom, "--yc-tint-raised": tones.raised,
  } as CSSProperties;
  const sheetWas = useRef(sheet);
  const openings = useRef(0);
  const sheetAtOnce = useRef(false);
  if (sheet !== undefined && sheetWas.current === undefined) openings.current++;
  if (sheet === undefined && sheetWas.current !== undefined) sheetAtOnce.current = reducedMotion() || document.querySelector("dialog[open], .pop") !== null;
  sheetWas.current = sheet;
  const opening = openings.current;
  const sheetNow =
    sheet === "ideas" ? (
      <Ideas key={`ideas ${opening}`} lang={lang} side={shown[0] === "library" ? "library" : "discover"} cardId={detail} libraryRoute={shown.slice(1)} canvas={canvas} onClose={closeSheet}
        replaces={place === "ideas" && shown[2] === "replaces" && /^[1-9]\d*$/.test(shown[3] ?? "") ? Number(shown[3]) : undefined}
        onPlaced={canvases.again} toast={(text, action) => ui.toast(text, action?.run, action?.label)}
        appBehind={update.behind ? { update: update.view?.kind === "offer" && update.view.how === "app" && !update.view.byHand ? update.start : undefined } : undefined} />
    ) : sheet === "open" ? <OpenSheet key={`open ${detail} ${opening}`} lang={lang} tile={Number(detail)} item={shown[2]} read={read} ui={ui} again={canvases.again} onClose={closeSheet} />
    : sheet === "where" ? <WhereFrom key={`where ${detail} ${opening}`} lang={lang} tile={Number(detail)} read={read} onClose={closeSheet} />
    : sheet === "sources" ? <SourcesSheet key={`sources ${opening}`} lang={lang} route={shown} onClose={closeSheet} />
    : sheet === "approvals" ? <ApprovalsSheet key={`approvals ${opening}`} lang={lang} part={group ?? "waiting"} onOpen={setApproving} onClose={closeSheet} />
    : sheet === "settings" ? (
      <SettingsSheet key={`settings ${opening}`} lang={lang} route={shown} look={look} surface={looks} onLook={setLook} wall={canvas?.wall} menu={menu} onMenu={setMenu} onClose={closeSheet}
        update={<><UpdateRow lang={lang} update={update} /><GoBackRow lang={lang} update={update} previous={live.home?.supervisor.previous} /></>}
        check={{ button: <LookButton lang={lang} update={update} />, line: <LookLine lang={lang} update={update} /> }} updateWord={updateInSettings(update) ? UPDATE_WORDS[lang].update : undefined} />
    ) : undefined;
  const sheetShown = useLinger(sheetNow, sheetAtOnce.current ? 0 : SHEET_OUT_MS);
  const hasHomeLine = Boolean(((away || canvasesProblem) && list && !noAnswer) || (homeText !== undefined && !homeUpdating && !noAnswer && !(!list && canvases.problem && canvases.problem === homeText)));
  const updateHidden = toast.shown !== undefined || sheet !== undefined || chat || arranging || tour !== null;
  const hasUpdateButton = Boolean(update.view && !updateHidden && update.view.kind !== "cover" && update.view.kind !== "cover failed" && update.view.kind !== "back");
  return (
    <div className={`yc-shell${entering && begun ? " enter" : ""}${arranging ? " arranging" : ""}${wideOpen ? " chat-wide" : ""}${customising ? " customising" : ""}`} ref={shell} data-menu={menu} data-look={looks} data-wall={ready ? "" : undefined} data-home-line={hasHomeLine ? "" : undefined} data-upd={hasUpdateButton ? "" : undefined} style={style}>
      {ready && <Wall choice={canvas ? wallChoice(canvas.wall) : DEFAULT_WALL} soft={false} first={false} />}
      <div className="cv yc-base" id="cv" data-form={form} inert={sheet !== undefined}>
        {(["top", "left"] as const).map((at) => (
          <Menu key={at} at={at} w={w} cw={cw} menu={menu} place={place} waiting={waiting} onHelp={setHelpFrom} helpOpen={helpFrom !== undefined}
            canvases={canvases} open={open} onNew={canMake ? () => setEditing({ kind: "new" }) : undefined} onCanvasMenu={canvasMenu}
            canvasMenuOpen={pop?.label === cw.canvasMore(name)} onCanvases={canvasesMenu} canvasesOpen={pop?.label === w.canvases}
            arranging={arranging} onArrange={() => arrange(!arranging)} onMore={barMenu} moreOpen={barMenuOpen || helpFrom?.id === "bar-more"} away={way === "connect"} />
        ))}
        <main className="cv-stage" id="cv-stage" aria-label={name || undefined} inert={!onCanvas} aria-hidden={!onCanvas || undefined}>
          {canvas && <h1 className="yc-sr-only">{name}</h1>}
          {list && !canvas && (
            <div className="cv-none">
              <h1>{greetingLine(lang, person)}</h1>
              <p>{cw.none}</p>
              {canMake && <button type="button" className="yc-btn yc-btn--light" onClick={() => setEditing({ kind: "new" })}>
                <span className="yc-btn__label"><span>{cw.noneMake}</span><span aria-hidden="true">{cw.noneMake}</span></span>
              </button>}
            </div>
          )}
          {!list && canvasesProblem && !noAnswer && (
            <div className="cv-none">
              <h1>{greetingLine(lang, person)}</h1><p>{canvasesProblem}</p>
              <button type="button" className="yc-btn yc-btn--light" onClick={() => (live.refresh(), canvases.again())}><span className="yc-btn__label"><span>{w.away.again}</span><span aria-hidden="true">{w.away.again}</span></span></button>
            </div>
          )}
          {noAnswer && (at.here ? (
            <section className="cv-away yc-trusted" aria-labelledby="cv-away-title">
              <span className="cv-away-mark"><Mark svg={UI_ICON.server} /></span>
              <h1 id="cv-away-title">{w.away.here.title(at.mac)}</h1>
              <p>{restartHome ? w.away.here.body : w.away.here.bodyWait}</p>
              {restart === "failed" && <p className="wrong" role="alert">{w.away.here.restartFailed}</p>}
              <button type="button" className="yc-button yc-button--primary" onClick={() => (live.refresh(), canvases.again())}>{w.away.again}</button>
              {restartHome && <button type="button" className="yc-button" onClick={restartHome} disabled={restart === "going"} aria-live="polite">{restart === "going" ? w.away.here.restarting : w.away.here.restart}</button>}
              {at.logs && <button type="button" className="cv-away-scan" onClick={() => void at.logs!().catch(() => {})}>{w.away.here.logs}</button>}
            </section>
          ) : at.anew ? (
            <section className="cv-away yc-trusted" aria-labelledby="cv-away-title">
              <span className="cv-away-mark"><Mark svg={UI_ICON.server} /></span>
              <h1 id="cv-away-title">{w.away.anew.title(at.mac)}</h1>
              <p>{pairing === "taken" ? w.away.anew.taken(at.mac) : w.away.anew.body}</p>
              {pairing === "failed" && <p className="wrong" role="alert">{w.away.anew.failed}</p>}
              {pairing !== "taken" && <button type="button" className="yc-button yc-button--primary" onClick={pairHere} disabled={pairing === "going"} aria-live="polite">{pairing === "going" ? w.away.anew.pairing : w.away.anew.pair(at.mac)}</button>}
              {(pairing === "taken" || pairing === "failed") && at.logs && <button type="button" className="cv-away-scan" onClick={() => void at.logs!().catch(() => {})}>{w.away.here.logs}</button>}
            </section>
          ) : (
            <section className="cv-away yc-trusted" aria-labelledby="cv-away-title">
              <span className="cv-away-mark"><Mark svg={AWAY} /></span>
              <h1 id="cv-away-title">{at.host ? w.away.titleAt(at.host) : w.away.title}</h1>
              <p>{onPairAgain ? w.away.phone : w.away.device}</p>
              <button type="button" className="yc-button yc-button--primary" onClick={() => (live.refresh(), canvases.again())}>{w.away.again}</button>
              {onPairAgain && <button type="button" className="cv-away-scan" onClick={onPairAgain}>{w.away.scan}</button>}
              {onPairElsewhere && <button type="button" className="cv-away-scan" onClick={() => setForgetting(true)}>{w.away.other.button}</button>}
            </section>
          ))}
          <CanvasView lang={lang} person={person} canvases={canvases} packages={packages} form={form} arranging={arranging} arrangeFrom={arrangeFrom} onArrange={arrange} ui={ui} ring={ring} onCustomising={setCustomising}
            paused={sheet !== undefined} />
        </main>
      </div>
      {(away || canvasesProblem) && list && !noAnswer ? (
        <div className="home-line yc-base wrong away" inert={sheet !== undefined}>
          <i className="dot" aria-hidden="true" /><span role="status">{away ? (at.here ? w.away.here.line(at.mac) : at.host ? w.away.lineAt(at.host) : w.away.line) : canvasesProblem}</span>
          <button type="button" onClick={() => (live.refresh(), canvases.again())}>{w.away.againShort}</button>
        </div>
      ) : homeText !== undefined && !homeUpdating && !noAnswer && !(!list && canvases.problem && canvases.problem === homeText) && (
        <a className={`home-line yc-base${wrong ? " wrong" : needs ? " needs" : ""}`} href={needs?.place ?? "#/settings/home"} inert={sheet !== undefined}>
          <i className="dot" aria-hidden="true" /><span>{homeText}</span>
        </a>
      )}
      <SheetLeaving.Provider value={sheetShown.leaving}>{sheetShown.shown}</SheetLeaving.Provider>
      <div className={`cv-dock${chat ? " open" : closing ? " closing" : ""}`} id="cv-dock" inert={sheet !== undefined || arranging}>
        <button type="button" className="dock-open yc-base" id="dock-open" aria-expanded={chat} aria-controls="dock-panel" onClick={openDock} tabIndex={chat ? -1 : 0}>
          <i className="spark"><Mark svg={UI_ICON.spark} /></i><span><b>{w.ask}</b><small>{away ? (at.here ? w.away.here.ask : w.away.ask) : w.askSub}</small></span>
        </button>
        <section className="dock-panel" id="dock-panel" role="dialog" aria-modal="false"
          aria-labelledby="dp-title" inert={!chat} aria-hidden={!chat || undefined}>
          <div className="dp-head yc-base">
            <button type="button" className="dp-back" aria-label={w.backTo(name)} onClick={closeDock}><Mark svg={UI_ICON.chevron} /><span>{name || w.canvas}</span></button>
            <span className="dp-who" title={whoLine ? `${CHAT_WORDS[lang].yourAssistant}: ${whoLine}` : undefined}>
              <i className="spark" aria-hidden="true"><Mark svg={UI_ICON.spark} /></i>
              <span><b id="dp-title">{CHAT_WORDS[lang].yourAssistant}</b>{whoLine && <small>{whoLine}</small>}</span>
            </span>
            <button type="button" className="dp-x dp-wide" aria-label={wideOpen ? CHAT_WORDS[lang].collapse : CHAT_WORDS[lang].expand}
              title={wideOpen ? CHAT_WORDS[lang].collapse : CHAT_WORDS[lang].expand} onClick={() => morph(!wideOpen)}>
              <Mark svg={wideOpen ? UI_ICON.collapse : UI_ICON.expand} />
            </button>
            <button type="button" className="dp-x dp-close" aria-label={w.close} onClick={closeDock}><Mark svg={UI_ICON.close} /></button>
          </div>
          <div className="dp-body">
            {panel.shown !== undefined && (panel.shown.id !== "" && panel.shown.id !== "all" && !/^[1-9]\d*$/.test(panel.shown.id)
              ? <p className="yc-pg-quiet">{CHAT_WORDS[lang].none} <a className="yc-link" href="#/chat">{CHAT_WORDS[lang].yours}</a></p>
              : <Chat id={panel.shown.id === "all" ? "all" : panel.shown.id ? Number(panel.shown.id) : undefined} wide={wideOpen} onHarness={setTalkHarness}
                canvases={{ list: list ?? [], shown: canvas, read, person, onPlaced: placed, show: (id) => (canvases.choose(id), location.hash = "#/") }} />)}
          </div>
        </section>
      </div>
      {pop && <PopMenu label={pop.label} from={pop.from} at={pop.at} items={pop.items} onClose={(refocus) => {
        if (refocus) pop.from.focus({ preventScroll: true });
        setPop(undefined);
      }} />}
      {toast.shown && (
        <div className={`toast yc-base${toast.leaving ? " out" : ""}`} role="status" key={toast.shown.n} inert={toast.leaving}>
          <span>{toast.shown.text}</span>
          {toast.shown.undo && <button type="button" onClick={() => (toast.shown!.undo!(), setNote(undefined))}>{toast.shown.act ?? cw.undo}</button>}
        </div>
      )}
      <UpdateCover lang={lang} update={update} />
      <UpdateButton lang={lang} update={update} hidden={updateHidden} />
      {editing && <div className="yc-shell-dialog"><CanvasForm lang={lang} mode={editing} onDone={made} onClose={() => setEditing(undefined)}
        onImport={editing.kind === "new" ? () => picker.current?.click() : undefined} /></div>}
      <input ref={picker} type="file" accept=".json,application/json" hidden onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        void importCanvas(f);
      }} />
      {consent && <div className="yc-shell-dialog">{consent}</div>}
      {forgetting && onPairElsewhere && (
        <div className="yc-shell-dialog">
          <Dialog title={w.away.other.title} closeLabel={w.close} className="yc-trusted enc" onClose={() => setForgetting(false)} actions={<>
            <button type="button" className="yc-button" data-autofocus onClick={() => setForgetting(false)}>{w.away.other.keep}</button>
            <button type="button" className="yc-button yc-button--danger" onClick={onPairElsewhere}>{w.away.other.forget}</button>
          </>}>
            <p>{w.away.other.body(at.here ? undefined : at.host)}</p>
          </Dialog>
        </div>
      )}
      {asking && (
        <div className="yc-shell-dialog">
          <Dialog title={asking.q.title} closeLabel={w.close} onClose={() => (asking.answer(false), setAsking(undefined))} actions={<>
            <button type="button" className="yc-button" data-autofocus onClick={() => (asking.answer(false), setAsking(undefined))}>{asking.q.no}</button>
            <button type="button" className="yc-button yc-button--danger" onClick={() => (asking.answer(true), setAsking(undefined))}>{asking.q.yes}</button>
          </>}>
            <p>{asking.q.body}</p>
          </Dialog>
        </div>
      )}
      {helpFrom && (
        <HelpMenu w={w} fw={FEEDBACK_WORDS[lang]} from={helpFrom} menu={menu} onFeedback={() => setFeedbackOpen(true)} onDiagnosis={() => setDiagnosisOpen(true)} onClose={(refocus) => {
          if (refocus) helpFrom.focus({ preventScroll: true });
          setHelpFrom(undefined);
        }} onMenu={(m) => {
          setMenu(m);
          requestAnimationFrame(() => menuPart(m === "left" ? "rail-help" : "bar-help")?.focus({ preventScroll: true }));
        }} onTips={() => {
          setTour(null);
          setTourAsked(true);
          if (!onCanvas || chat) location.hash = "#/";
        }} onAsk={openDock} />
      )}
      {(feedbackOpen || diagnosisOpen) && (
        <div className="yc-shell-dialog">
          {feedbackOpen && <FeedbackSheet lang={lang} live={live} onClose={() => setFeedbackOpen(false)} onSent={() => (setFeedbackOpen(false), ui.toast(FEEDBACK_WORDS[lang].feedback.thanks))} />}
          {diagnosisOpen && <DiagnosisSheet lang={lang} from={diagnosisFrom(live)} onClose={() => setDiagnosisOpen(false)} />}
        </div>
      )}
      {tour && onCanvas && (
        <Tour w={w} name={name} empty={tileCount === 0} menu={menu} at={tour.at} onAt={(at) => setTour({ at })} onMenu={setMenu}
          only={tour.widgetMenu ? { step: WIDGET_STEP, words: w.tour.widgetMenu(byFinger()) } : undefined}
          size={size} onEnd={endTour} />
      )}
      {approving && <div lang={lang}><ApprovalDialog key={approving} id={approving} lang={lang} onClose={closeApproval} /></div>}
      {aiOut && <AiOut key={`${ended.harness} ${ended.refusedAt}`} w={w.aiOut} ended={ended} d={chosen.data!} wall={canvas?.wall} onDone={aiOutDoneNow} />}
      <DeviceNote settingsOpen={sheet === "settings"} />
    </div>
  );
}

type FeedbackWords = (typeof FEEDBACK_WORDS)[Lang];

interface MenuProps {
  w: ShellWords;
  cw: CanvasWords;
  menu: MenuPlace;
  place: string;
  waiting: { actions: number; tasks: number };
  onHelp: (from: HTMLElement) => void;
  helpOpen: boolean;
  canvases: Canvases;
  open: (c: Canvas) => void;
  onNew?: () => void;
  onCanvasMenu: (from: HTMLElement) => void;
  canvasMenuOpen: boolean;
  onCanvases: (from: HTMLElement) => void;
  canvasesOpen: boolean;
  arranging: boolean;
  onArrange: () => void;
  onMore: (from: HTMLElement) => void;
  moreOpen: boolean;
  away: boolean;
}

function ApprovalsItem({ w, place, waiting, at }: Pick<MenuProps, "w" | "place" | "waiting"> & { at: "bar" | "rail" }) {
  const n = waiting.actions + waiting.tasks;
  const said = n ? w.waiting(waiting) : undefined;
  return (
    <a href="#/approvals" className="approvals sub" id={`${at}-approvals`} aria-current={place === "approvals" ? "page" : undefined}
      aria-label={said ? `${w.approvals}: ${said}` : w.approvals} title={said ?? w.approvals}>
      <Mark svg={UI_ICON.approvals} /><span className="word">{w.approvals}</span>{n > 0 && <Changed className="menu-count" value={n} quiet>{n}</Changed>}
    </a>
  );
}

const current = (place: string, of: string) => (of === "settings" ? SETTINGS_PLACES.includes(place) : place === of) ? "page" : undefined;

function Menu(props: MenuProps & { at: MenuPlace }) {
  const { at, w, cw, menu, place, waiting, onHelp, helpOpen, canvases, open, onNew, onCanvasMenu, canvasMenuOpen, onCanvases, canvasesOpen, arranging, onArrange, onMore, moreOpen, away } = props;
  const off = menu !== at;
  const left = at === "left";
  const id = (part: string) => `${left ? "rail" : "bar"}-${part}`;
  const shown = canvases.shown;
  const more = shown && (
    <button type="button" className="tab-more" aria-haspopup="menu" aria-expanded={!off && canvasMenuOpen} aria-label={cw.canvasMore(shown.name)} title={cw.canvasMore(shown.name)}
      onClick={(e) => onCanvasMenu(e.currentTarget)}><Mark svg={UI_ICON.more} /></button>
  );
  const ideas = (
    <a href="#/ideas" className="discover pill" id={id("ideas")} aria-current={place === "ideas" ? "page" : undefined} title={w.ideas}><Mark svg={UI_ICON.discover} /><span className="word">{w.ideas}</span></a>
  );
  const sources = (
    <a href="#/sources" className="sub" id={id("sources")} aria-current={current(place, "sources")} title={w.sources}><Mark svg={UI_ICON.sources} /><span className="word">{w.sources}</span></a>
  );
  const icons = (
    <>
      <button type="button" className="icon arrange" id={id("arrange")} aria-pressed={arranging} disabled={!shown} aria-label={cw.arrange} title={cw.arrange} onClick={onArrange}>
        <Mark svg={UI_ICON.arrange} />
      </button>
      <a href="#/settings" className="icon" id={id("settings")} aria-current={current(place, "settings")} aria-label={w.settings} title={w.settings}>
        <Mark svg={UI_ICON.settings} />
      </a>
      <button type="button" className="icon help" id={id("help")} aria-haspopup="menu" aria-expanded={!off && helpOpen} aria-label={w.help} title={w.help}
        onClick={(e) => onHelp(e.currentTarget)}><Mark svg={UI_ICON.help} /></button>
    </>
  );
  if (!left) {
    return (
      <header className="cv-bar" id="cv-bar" inert={off} aria-hidden={off || undefined}>
        <div className="l">
          <span className="yc-logo" aria-hidden="true"><Mark svg={LOGO} /></span>
          <nav className="tabs" id="bar-canvases" aria-label={w.canvases}>
            {shown && (
              <button type="button" className="tab" aria-haspopup="menu" aria-expanded={!off && canvasesOpen} aria-current={place === "" ? "page" : undefined}
                title={cw.switchTo} onClick={(e) => onCanvases(e.currentTarget)}><span>{shown.name}</span><Mark svg={UI_ICON.chevron} /></button>
            )}
            {canvases.list && onNew && <button type="button" className="plus" aria-label={cw.newCanvas} title={cw.newCanvas} onClick={onNew}><Mark svg={UI_ICON.plus} /></button>}
            {more}
          </nav>
        </div>
        <nav className="r" aria-label={w.menu}>
          {away && <AwayMark at="bar" />}
          {ideas}
          {sources}
          <ApprovalsItem w={w} place={place} waiting={waiting} at="bar" />
          {icons}
          <button type="button" className="icon bar-more" id="bar-more" aria-haspopup="menu" aria-expanded={!off && moreOpen} aria-label={w.menu} title={w.menu}
            onClick={(e) => onMore(e.currentTarget)}><Mark svg={moreOpen ? UI_ICON.close : UI_ICON.menu} /></button>
        </nav>
      </header>
    );
  }
  const tabs = (canvases.list ?? []).map((c) => {
    const on = c.id === shown?.id;
    return (
      <span key={c.id} className={`tab-row${on ? " on" : ""}`}>
        <a className="tab" href="#/" data-on={on} aria-current={on && place === "" ? "page" : undefined} title={c.name} onClick={(e) => (e.preventDefault(), open(c))}><span className="word">{c.name}</span></a>
        {on && more}
      </span>
    );
  });
  return (
    <aside className="cv-rail" id="cv-rail" inert={off} aria-hidden={off || undefined}>
      <span className="yc-logo" aria-hidden="true"><Mark svg={LOGO} /><span className="name">Your <b>Canvas</b></span></span>
      <nav className="grp" id="rail-canvases" aria-label={w.canvases}>
        <small aria-hidden="true">{w.canvases}</small>
        <div className="tab-list">{tabs}</div>
        {canvases.list && onNew && <button type="button" className="add" title={cw.newCanvas} onClick={onNew}><Mark svg={UI_ICON.plus} /><span className="word">{cw.newCanvas}</span></button>}
      </nav>
      <nav className="menu" aria-label={w.menu}>
        {away && <AwayMark at="rail" />}
        {ideas}
        {sources}
        <ApprovalsItem w={w} place={place} waiting={waiting} at="rail" />
        <div className="icons">{icons}</div>
      </nav>
    </aside>
  );
}

function HelpMenu({ w, fw, from, menu, onClose, onMenu, onTips, onAsk, onFeedback, onDiagnosis }: {
  w: ShellWords; fw: FeedbackWords; from: HTMLElement; menu: MenuPlace; onClose: (refocus: boolean) => void;
  onMenu: (m: MenuPlace) => void; onTips: () => void; onAsk: () => void; onFeedback: () => void; onDiagnosis: () => void;
}) {
  return (
    <PopMenu label={w.help} from={from} onClose={onClose} items={[
      { label: w.helpMenu.tips, icon: UI_ICON.tips, run: onTips },
      menu === "top"
        ? { label: w.helpMenu.left, icon: UI_ICON.left, run: () => onMenu("left") }
        : { label: w.helpMenu.top, icon: UI_ICON.top, run: () => onMenu("top") },
      { label: w.helpMenu.ask, icon: UI_ICON.spark, run: onAsk, sep: true, className: "ask" },
      { label: fw.menu.feedback, icon: UI_ICON.feedback, run: onFeedback, sep: true },
      { label: fw.menu.diagnosis, icon: UI_ICON.save, run: onDiagnosis },
    ]} />
  );
}
