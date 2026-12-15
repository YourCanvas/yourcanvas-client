import type { Canvas, Form, Place, Placement, Places, Wall as CanvasWall, WallGiven } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { DrawnTile, LibraryTile, Origin, TileGiven, TileListed } from "../../lib/canvases.ts";
import { asideInput, itemOf, openedItem, openedView, openingList, openInput, parseTile, typedFields, typedWrong, withSettings } from "@yourcanvas/protocol/widget/tiles";
import { inputsIn } from "@yourcanvas/protocol/widget/blocks";
import type { TaskSetting } from "@yourcanvas/protocol/widget/settings";
import type { ItemRead, ItemReadAnswer, ListPager } from "./opened.ts";
import type { Block } from "@yourcanvas/protocol/widget/blocks";
import { BOUNDS, CELLS, defaultSize, wrongPlace } from "@yourcanvas/protocol/widget/grid";
import { GREETING_VIEW } from "../canvas/text.ts";
import { drawFrom, FORMS, freeSpot, GRID, PHOTO_IDS, resolve, tidy, type LatestResult, type Size } from "../../lib/canvases.ts";
import type { When } from "../../lib/types.ts";

type Answer = [number, unknown];
const invalid = (error: string): Answer => [422, { error, kind: "invalid" }];
const notFound = (error: string): Answer => [404, { error, kind: "not found" }];

export const GREETING: TileGiven = { task: null, kind: "text", view: GREETING_VIEW };
const GREETING_PLACES = Object.fromEntries(FORMS.map((f) => [f, { x: 0, y: 0, w: BOUNDS(f).wide, h: BOUNDS(f).least }])) as unknown as Places;
const COLOUR = /^#[0-9a-f]{6}$/;

type Drawn = Pick<DrawnTile, "at" | "run" | "problem" | "running" | "last" | "waiting" | "paused" | "source"> & Partial<Pick<DrawnTile, "approval">> & { json?: unknown };

interface Kept extends TileGiven {
  id: number;
  drawn: Drawn;
  origin: Origin;
  madeAt: number | null;
  leftAt: number | null;
  customised?: true;
}

type TaskOf = (name: string) => { kind: string; when: When; on: boolean } | undefined;


export function memoryCanvases({ emit, taskOff = () => false, taskOn = () => false, taskOf = () => undefined, taskRemove = () => {}, running = () => false, resultOf, sourceOf, settingsOf = () => undefined }: {
  emit: (type: string, data: Record<string, unknown>) => void;
  taskOff?: (task: string) => boolean;
  taskOn?: (task: string) => boolean;
  taskOf?: TaskOf;
  taskRemove?: (task: string) => void;
  running?: (task: string) => boolean;
  resultOf?: (task: string) => LatestResult | undefined;
  sourceOf?: (task: string) => DrawnTile["source"];
  settingsOf?: (task: string) => Record<string, TaskSetting> | undefined;
}) {
  const canvases: Canvas[] = [];
  const tiles = new Map<number, Kept>();
  const placements: Placement[] = [];
  let ids = { canvas: 0, tile: 0, placement: 0 };
  const byHand = new Set<string>();
  const sent: { command: string; input: Record<string, any> }[] = [];

  const ordered = () => [...canvases].sort((a, b) => a.position - b.position);
  const renumber = (list: Canvas[]) => list.forEach((c, i) => (c.position = i));
  const changed = (canvas: number, removed = false) => emit("canvas changed", { canvas, removed });
  const libraryChanged = () => emit("library changed", {});
  const touch = (c: Canvas) => (c.changedAt = Date.now());
  const nameWrong = (name: unknown) =>
    typeof name !== "string" || name.length < 1 || name.length > 60 || name.trim() !== name ? "A canvas's name is 1 to 60 characters, with no space at its start or end." : undefined;
  const photos = new Map<number, string>();
  let photoIds = 0;
  const wallWrong = (wall: WallGiven | undefined, was?: CanvasWall) => {
    if (wall === undefined) return undefined;
    if ("photo" in wall) return PHOTO_IDS.includes(wall.photo) ? undefined : `A wall's photo is one of the photos that come with the app: ${PHOTO_IDS.map((p) => `"${p}"`).join(", ")}.`;
    if ("upload" in wall) return wall.upload.startsWith("/9j/") ? undefined : "wall invalid";
    if ("own" in wall) return was && "own" in was && was.own === wall.own ? undefined : "wall invalid";
    return COLOUR.test(wall.colour) ? undefined : `A wall's colour is a colour as #rrggbb, such as #2b423c.`;
  };
  const wallOf = (wall: WallGiven): CanvasWall => ("upload" in wall ? (photos.set(++photoIds, wall.upload), { own: photoIds }) : wall);
  const sweep = () => {
    for (const id of photos.keys()) if (!canvases.some((c) => "own" in c.wall && c.wall.own === id)) photos.delete(id);
  };
  const placeWrong = (form: Form, p: Place | undefined) => (p ? wrongPlace(form, p) : "A place is whole numbers: x and y from 0.");
  const formWrong = (form: unknown) => (FORMS.includes(form as Form) ? undefined : `"form" is one of ${FORMS.map((f) => `"${f}"`).join(", ")}.`);
  const layoutOf = (canvas: number, form: Form) => new Map(placements.filter((p) => p.canvas === canvas).map((p) => [p.id, p.places[form]]));
  const inRows = (layout: Map<number, Place>) => [...layout.values()].every((p) => p.y + p.h <= GRID.rows);
  const write = (form: Form, layout: Map<number, Place>) => {
    for (const p of placements) if (layout.has(p.id)) p.places = { ...p.places, [form]: layout.get(p.id)! };
  };
  const lookWrong = (look: unknown) => (look !== undefined && (typeof look !== "string" || !/^[a-z][a-z0-9-]{0,29}$/.test(look)) ? "A look is a short word in lower case." : undefined);
  const header = (t: TileGiven) => Object.fromEntries((["label", "sub", "foot", "kind"] as const).filter((k) => t[k] !== undefined).map((k) => [k, t[k]]));
  const given = (t: Kept): TileGiven => ({ task: t.task, view: t.view, ...(t.detail ? { detail: t.detail } : {}), ...(t.aside ? { aside: t.aside } : {}), ...header(t), ...(t.hidden?.length ? { hidden: t.hidden } : {}) });
  const asides = new Map<number, Map<string, "waiting" | "hidden">>();
  const asideOf = (t: Kept) => (asides.get(t.id)?.size ? { aside: (key: string) => asides.get(t.id)!.get(key) } : {});
  const drawn = (t: Kept): DrawnTile => {
    const { json, ...stands } = t.drawn;
    const result: LatestResult | undefined = json !== undefined ? { run: stands.run ?? 0, at: stands.at ?? Date.now(), json } : t.task ? resultOf?.(t.task) : undefined;
    const source = t.task && sourceOf ? sourceOf(t.task) : undefined;
    const words = withSettings(given(t), t.task ? settingsOf(t.task) : undefined);
    const view = drawFrom(words, result, { approval: !!stands.approval, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...asideOf(t) });
    return { id: t.id, task: t.task, ...stands, ...header(words), ...(t.aside ? { aside: { verb: t.aside.verb, ...(typedFields(t).size ? { typed: true as const } : {}) } } : {}), view: view.view, hasDetail: view.hasDetail, ...(json === undefined && result ? { at: result.at, run: result.run, problem: null } : {}), ...(source?.length ? { source } : {}) };
  };
  const resultFor = (t: Kept) => {
    const { json, ...stands } = t.drawn;
    const result: LatestResult | undefined = json !== undefined ? { run: stands.run ?? 0, at: stands.at ?? Date.now(), json } : t.task ? resultOf?.(t.task) : undefined;
    return { result: result && { task: t.task ?? "", markdown: "", ...result }, drawing: { approval: !!stands.approval, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...asideOf(t) } };
  };
  const opening = new Map<number, number>();
  const further = new Map<number, { run: number; output: unknown }>();
  const listed = (t: Kept): TileListed => ({ id: t.id, ...given(t), origin: t.origin, canvases: placements.filter((p) => p.tile === t.id).map((p) => p.canvas), ...(t.customised ? { customised: true as const } : {}) });
  const canvasesOf = (tile: number) => [...new Set(placements.filter((p) => p.tile === tile).map((p) => p.canvas))];
  const seen = (task: string) => [...tiles.values()].some((t) => t.task === task && placements.some((p) => p.tile === t.id));
  const offWhenUnseen = (task: string | null) => {
    return task === null || seen(task) || !taskOff(task) ? null : task;
  };
  const onWhenSeen = (task: string | null) => (task === null || byHand.has(task) || taskOf(task)?.on !== false || !taskOn(task) ? null : task);
  const wouldLeave = (going: Placement[]) => {
    const rest = placements.filter((p) => !going.includes(p));
    const shown = (task: string) => [...tiles.values()].some((t) => t.task === task && rest.some((p) => p.tile === t.id));
    const its = [...new Set(going.map((p) => p.tile))].map((tile) => tiles.get(tile)!).filter((t) => !rest.some((p) => p.tile === t.id));
    return {
      tasksOff: [...new Set(its.flatMap((t) => (t.task !== null && taskOf(t.task)?.on === true && !shown(t.task) ? [t.task] : [])))],
      thrownAway: its.filter((t) => t.task === null && t.kind === "text").map((t) => t.id),
    };
  };
  const leftOver = (tile: number) => {
    const t = tiles.get(tile)!;
    if (placements.some((p) => p.tile === tile)) return { taskOff: null, thrownAway: false };
    if (t.task === null && t.kind === "text") {
      tiles.delete(tile);
      return { taskOff: null, thrownAway: true };
    }
    t.leftAt = Date.now();
    return { taskOff: offWhenUnseen(t.task), thrownAway: false };
  };
  const library = (t: Kept): LibraryTile => {
    const task = t.task === null ? undefined : taskOf(t.task);
    return {
      id: t.id, origin: t.origin, madeAt: t.madeAt, leftAt: t.leftAt, canvases: canvasesOf(t.id), tile: drawn(t), label: t.task ?? t.label ?? "widget",
      task: t.task === null ? null : { name: t.task, kind: task?.kind ?? "fixed run", when: task?.when ?? "by hand", on: task?.on ?? false, ai: (task?.kind ?? "fixed run") !== "fixed run" },
    };
  };
  const blank = (t: TileGiven): Drawn => ({ at: null, run: null, problem: t.task ? { kind: "never ran", outcome: null } : null, running: false, last: null, waiting: null, paused: null, source: [] });
  const tileWrong = (t: TileGiven | undefined) => {
    try {
      parseTile(t);
      return undefined;
    } catch (error) {
      return `This tile cannot be saved. ${(error as Error).message}`;
    }
  };
  const widgetsIn = (b: Block): number[] => [
    ...("parts" in b && Array.isArray(b.parts) ? b.parts.flatMap((p) => (typeof p === "object" && p !== null && "widget" in p ? [p.widget.placement] : [])) : []),
    ...("children" in b && Array.isArray(b.children) ? b.children.flatMap(widgetsIn) : []),
  ];

  function greet(canvas: number) {
    const tile = addTile(GREETING);
    placements.push({ id: ++ids.placement, canvas, tile, places: structuredClone(GREETING_PLACES), look: "clear" });
  }

  function addTile(tile: TileGiven, draw: Partial<Drawn> = {}, more: { origin?: Origin; madeAt?: number | null; leftAt?: number | null; customised?: true } = {}): number {
    const t: Kept = { ...tile, id: ++ids.tile, drawn: { ...blank(tile), ...draw }, origin: more.origin ?? null, madeAt: more.madeAt === undefined ? Date.now() : more.madeAt, leftAt: more.leftAt ?? null, ...(more.customised ? { customised: true as const } : {}) };
    tiles.set(t.id, t);
    return t.id;
  }

  function replaceTile(tile: number, next: TileGiven, origin: Origin) {
    const t = tiles.get(tile)!;
    tiles.set(tile, { ...next, id: tile, drawn: blank(next), origin, madeAt: t.madeAt, leftAt: t.leftAt });
    for (const c of canvasesOf(tile)) {
      touch(canvases.find((x) => x.id === c)!);
      changed(c);
    }
    libraryChanged();
  }

  function draw(tile: number, draw: Partial<Drawn>, { quiet = false } = {}) {
    const t = tiles.get(tile)!;
    t.drawn = { ...t.drawn, ...draw };
    if (quiet) return;
    for (const c of canvasesOf(tile)) {
      touch(canvases.find((x) => x.id === c)!);
      changed(c);
    }
  }

  function handle(command: string, input: Record<string, any>, own: { size?: Size } = {}): Answer | undefined {
    const canvas = (id: unknown) => canvases.find((c) => c.id === id);
    const placement = (id: unknown) => placements.find((p) => p.id === id);
    if (!/^(canvas|tile|placement|library|wall)\./.test(command)) return undefined;
    sent.push({ command, input });
    switch (command) {
      case "canvas.list": return [200, { canvases: ordered() }];
      case "canvas.get": {
        const c = canvas(input.id);
        if (!c) return notFound(`There is no canvas ${input.id}.`);
        return [200, { canvas: c, placements: placements.filter((p) => p.canvas === c.id).map((p) => ({ ...p, tile: drawn(tiles.get(p.tile)!) })) }];
      }
      case "canvas.add": {
        const wrong = nameWrong(input.name) ?? wallWrong(input.wall) ?? (input.text !== undefined && !COLOUR.test(input.text) ? "\"text\" is a colour as #rrggbb." : undefined);
        if (wrong === "wall invalid") return [422, { code: "wall invalid", detail: "wall", kind: "invalid" }];
        if (wrong) return invalid(wrong);
        if (canvases.length >= 20) return [422, { code: "canvases at most", max: 20, kind: "invalid" }];
        const c: Canvas = { id: ++ids.canvas, name: input.name, wall: input.wall ? wallOf(input.wall) : { photo: "lake-mcdonald" }, purpose: input.purpose ?? null, text: input.text ?? "#ffffff", position: canvases.length, changedAt: Date.now() };
        canvases.push(c);
        if (input.greeting !== false) greet(c.id);
        changed(c.id);
        libraryChanged();
        return [200, { canvas: c }];
      }
      case "canvas.rename": case "canvas.style": case "canvas.move": {
        const c = canvas(input.id);
        if (!c) return notFound(`There is no canvas ${input.id}.`);
        if (command === "canvas.rename") {
          const wrong = nameWrong(input.name);
          if (wrong) return invalid(wrong);
          c.name = input.name;
        } else if (command === "canvas.style") {
          const wrong = wallWrong(input.wall, c.wall) ?? (input.text !== undefined && !COLOUR.test(input.text) ? "\"text\" is a colour as #rrggbb." : undefined);
          if (wrong === "wall invalid") return [422, { code: "wall invalid", detail: "wall", kind: "invalid" }];
          if (wrong) return invalid(wrong);
          if (input.wall) c.wall = wallOf(input.wall);
          sweep();
          if (input.text) c.text = input.text;
        } else {
          const list = ordered().filter((x) => x !== c);
          list.splice(Math.min(input.position, list.length), 0, c);
          renumber(list);
        }
        touch(c);
        changed(c.id);
        return [200, { canvas: c }];
      }
      case "canvas.remove": case "canvas.clear": {
        const c = canvas(input.id);
        if (!c) return notFound(`There is no canvas ${input.id}.`);
        const its = placements.filter((p) => p.canvas === c.id);
        if (input.dryRun) return [200, { id: c.id, ...wouldLeave(its) }];
        for (const p of its) placements.splice(placements.indexOf(p), 1);
        const gone = command === "canvas.remove";
        if (gone) {
          canvases.splice(canvases.indexOf(c), 1);
          renumber(ordered());
          sweep();
        } else touch(c);
        const left = [...new Set(its.map((p) => p.tile))].map((tile) => ({ tile, ...leftOver(tile) }));
        const tasksOff = [...new Set(left.flatMap((l) => l.taskOff ?? []))];
        changed(c.id, gone);
        if (its.length) libraryChanged();
        return [200, { id: c.id, tasksOff, thrownAway: left.filter((l) => l.thrownAway).map((l) => l.tile) }];
      }
      case "tile.list": return [200, { tiles: [...tiles.values()].map(listed) }];
      case "wall.get": {
        const photo = photos.get(input.id);
        return photo ? [200, { type: "image/jpeg", photo, width: 1920, height: 1280 }] : notFound(`No canvas shows an own photo ${input.id}.`);
      }
      case "library.list": return [200, { tiles: [...tiles.values()].filter((t) => t.kind !== "text" || t.task !== null).map(library) }];
      case "tile.add": {
        const wrong = tileWrong(input.tile);
        if (wrong) return invalid(wrong);
        if (tiles.size >= 200) return [422, { code: "tiles at most", max: 200, kind: "invalid" }];
        const id = addTile(input.tile);
        const t = tiles.get(id)!;
        offWhenUnseen(t.task);
        libraryChanged();
        return [200, { tile: { id, ...given(t) } }];
      }
      case "tile.edit": {
        const t = tiles.get(input.id);
        if (!t) return notFound(`There is no tile ${input.id}.`);
        const wrong = tileWrong(input.tile);
        if (wrong) return invalid(wrong);
        let next: TileGiven;
        try {
          next = parseTile(input.tile);
        } catch (error) {
          return invalid((error as Error).message);
        }
        const on = canvasesOf(t.id);
        for (const placement of widgetsIn(next.view)) {
          const from = placements.find((q) => q.id === placement);
          if (!from || from.tile === t.id || !on.includes(from.canvas)) return invalid("This tile cannot be saved. A value from another widget comes from one on the same canvas.");
        }
        for (const k of ["label", "sub", "foot", "kind", "detail", "aside", "hidden"] as const) delete t[k];
        Object.assign(t, next);
        for (const c of on) {
          touch(canvases.find((x) => x.id === c)!);
          changed(c);
        }
        libraryChanged();
        return [200, { tile: { id: t.id, ...given(t) } }];
      }
      case "tile.remove": {
        const t = tiles.get(input.id);
        if (!t) return notFound(`There is no tile ${input.id}.`);
        const last = t.task !== null && ![...tiles.values()].some((x) => x !== t && x.task === t.task);
        if (t.task !== null && last && running(t.task)) return [409, { code: "task running", task: t.task, kind: "refused" }];
        const on = canvasesOf(t.id);
        for (const p of placements.filter((x) => x.tile === t.id)) placements.splice(placements.indexOf(p), 1);
        tiles.delete(t.id);
        let taskRemoved: string | null = null;
        if (last) {
          taskRemoved = t.task;
          byHand.delete(t.task!);
          taskRemove(t.task!);
        }
        const off = last ? null : offWhenUnseen(t.task);
        for (const c of on) changed(c);
        libraryChanged();
        return [200, { id: t.id, canvases: on, taskOff: off, taskRemoved }];
      }
      case "placement.add": {
        const t = tiles.get(input.tile);
        if (!t) return notFound(`There is no tile ${input.tile}.`);
        const list: unknown[] = Array.isArray(input.canvases) ? input.canvases : [];
        if (!list.length || new Set(list).size !== list.length) return [422, { code: "canvas name twice", kind: "invalid" }];
        const wrong = lookWrong(input.look) ?? (input.places !== undefined ? FORMS.map((f) => placeWrong(f, input.places?.[f])).find(Boolean) : undefined);
        if (wrong) return invalid(wrong);
        const made: { c: Canvas; places: Places; layouts: Partial<Record<Form, Map<number, Place>>> }[] = [];
        const id = ids.placement + 1;
        for (const cid of list) {
          const c = canvas(cid);
          if (!c) return notFound(`There is no canvas ${cid}.`);
          if (placements.some((p) => p.canvas === c.id && p.tile === t.id)) return [422, { code: "tile on canvas already", kind: "invalid" }];
          if (placements.filter((p) => p.canvas === c.id).length >= 40) return [422, { code: "canvas full", max: 40, kind: "invalid" }];
          const places = {} as Places;
          const layouts: Partial<Record<Form, Map<number, Place>>> = {};
          for (const f of FORMS) {
            if (input.places) {
              const laid = resolve(f, layoutOf(c.id, f), id + made.length, input.places[f]);
              if (!inRows(laid)) return [422, { code: "canvas no room", form: f, kind: "invalid" }];
              places[f] = laid.get(id + made.length)!;
              layouts[f] = laid;
            } else {
              const size = own.size ? CELLS[own.size][f] : defaultSize(f);
              const spot = freeSpot(f, size.w, size.h, [...layoutOf(c.id, f).values()]);
              if (!spot) return [422, { code: "canvas no room", form: f, kind: "invalid" }];
              places[f] = spot;
            }
          }
          made.push({ c, places, layouts });
        }
        const out = made.map(({ c, places, layouts }) => {
          for (const [f, laid] of Object.entries(layouts) as [Form, Map<number, Place>][]) write(f, laid);
          const p: Placement = { id: ++ids.placement, canvas: c.id, tile: t.id, places, look: input.look ?? "standard" };
          placements.push(p);
          touch(c);
          return p;
        });
        t.leftAt = null;
        const taskOn = onWhenSeen(t.task);
        for (const p of out) changed(p.canvas);
        libraryChanged();
        return [200, { placements: out, taskOn }];
      }
      case "placement.place": {
        const p = placement(input.id);
        if (!p) return notFound(`There is no placement ${input.id}.`);
        const form = input.form as Form;
        const to = { x: input.x, y: input.y, w: input.w, h: input.h };
        const wrong = formWrong(form) ?? placeWrong(form, to);
        if (wrong) return invalid(wrong);
        const laid = resolve(form, layoutOf(p.canvas, form), p.id, to);
        if (!inRows(laid)) return [422, { code: "canvas no room", form, kind: "invalid" }];
        write(form, laid);
        touch(canvas(p.canvas)!);
        changed(p.canvas);
        return [200, { canvas: p.canvas, form, layout: [...laid].map(([id, q]) => ({ id, ...q })) }];
      }
      case "canvas.tidy": {
        const c = canvas(input.id);
        if (!c) return notFound(`There is no canvas ${input.id}.`);
        const form = input.form as Form;
        const wrong = formWrong(form);
        if (wrong) return invalid(wrong);
        const laid = tidy(form, layoutOf(c.id, form));
        write(form, laid);
        touch(c);
        changed(c.id);
        return [200, { canvas: c.id, form, layout: [...laid].map(([id, q]) => ({ id, ...q })).sort((a, b) => a.id - b.id) }];
      }
      case "placement.style": {
        const p = placement(input.id);
        if (!p) return notFound(`There is no placement ${input.id}.`);
        const wrong = lookWrong(input.look);
        if (wrong) return invalid(wrong);
        p.look = input.look;
        touch(canvas(p.canvas)!);
        changed(p.canvas);
        return [200, { placement: p }];
      }
      case "placement.remove": {
        const p = placement(input.id);
        if (!p) return notFound(`There is no placement ${input.id}.`);
        if (input.dryRun) {
          const { tasksOff, thrownAway } = wouldLeave([p]);
          return [200, { id: p.id, taskOff: tasksOff[0] ?? null, thrownAway: thrownAway.length > 0 }];
        }
        placements.splice(placements.indexOf(p), 1);
        const left = leftOver(p.tile);
        touch(canvas(p.canvas)!);
        changed(p.canvas);
        libraryChanged();
        return [200, { id: p.id, ...left }];
      }
    }
    return [400, { error: "There is no such command.", kind: "bad request" }];
  }

  async function aside(input: Record<string, any>): Promise<Answer> {
    sent.push({ command: "tile.aside", input });
    const t = tiles.get(input.tile);
    if (!t) return notFound(`There is no tile ${input.tile}.`);
    const tile = parseTile(given(t));
    if (!tile.aside || !t.task) return [409, { code: "sets no item aside", kind: "refused" }];
    const { result } = resultFor(t);
    const far = further.get(t.id);
    const ref = openingList(tile) as { $from?: string } | undefined;
    const paged = result && far?.run === result.run && typeof ref?.$from === "string"
      ? { ...result, json: { ...(result.json as object), steps: { ...(result.json as { steps?: object }).steps, [ref.$from]: far.output } } } : undefined;
    if (typedWrong(tile, input.typed)) return [409, { code: "typed wrong", kind: "refused" }];
    const found = itemOf(tile, result, input.item) ?? (paged ? itemOf(tile, paged, input.item) : undefined);
    if (found === undefined) return [409, { code: "item gone", kind: "refused" }];
    const answer = await api.asider(t.id, input.item, asideInput(tile, found, input.typed)!);
    if ("code" in answer) return [409, { ...answer, kind: "refused" }];
    const kept = asides.get(t.id) ?? new Map<string, "waiting" | "hidden">();
    asides.set(t.id, kept);
    const told = (status: string) => {
      for (const c of canvasesOf(t.id)) changed(c);
      emit("aside changed", { task: t.task, action: answer.action, status });
    };
    kept.set(input.item, "waiting");
    told(answer.status);
    if (answer.status === "running") setTimeout(() => (kept.set(input.item, "hidden"), told("done")), api.asideMs);
    return [200, answer];
  }

  async function open(input: Record<string, any>): Promise<Answer> {
    sent.push({ command: "tile.open", input });
    const t = tiles.get(input.tile);
    if (!t) return notFound(`There is no tile ${input.tile}.`);
    const tile = parseTile(given(t));
    const { result, drawing: now } = resultFor(t);
    const kept = new Map(asides.get(t.id) ?? []);
    const ref = openingList(tile) as { $from?: string; path?: string } | undefined;
    const pages = api.pager && result && typeof ref?.$from === "string" ? api.pager.pages(t.id) : undefined;
    const drawing = { ...now, ...(kept.size ? { aside: (key: string) => kept.get(key) } : {}), ...(pages?.key ? { key: pages.key } : {}) };
    const stepOf = (json: unknown) => (json as { steps?: Record<string, unknown> } | undefined)?.steps?.[ref!.$from!];
    const rowsAt = (output: unknown) => {
      const got = (ref?.path ?? "").split(".").filter(Boolean).reduce<unknown>((x, k) => (x && typeof x === "object" ? (x as Record<string, unknown>)[k] : undefined), output);
      return Array.isArray(got) ? got.length : 0;
    };
    const pagesOut = (shown: number, asked: number, end: boolean | undefined) => {
      const done = end === true || (end === undefined && shown < asked) || shown >= pages!.most;
      return { shown, most: pages!.most, ...(done ? {} : { next: Math.min(shown + pages!.step, pages!.most) }) };
    };
    const withStep = (output: unknown) => ({ ...result!, json: { ...(result!.json as object), steps: { ...(result!.json as { steps?: object }).steps, [ref!.$from!]: output } } });
    if (input.item === undefined && input.limit === undefined) {
      const view = openedView(tile, result, drawing);
      return [200, pages ? { view, pages: pagesOut(rowsAt(stepOf(result!.json)), pages.asked, undefined) } : { view }];
    }
    if (input.item === undefined) {
      if (!pages) return [409, { code: "opens no more", kind: "refused" }];
      const rows = Math.min(input.limit, pages.most);
      const answer = await api.pager!.read(t.id, rows);
      if ("outcome" in answer) return [409, { code: "open failed", outcome: answer.outcome, kind: "refused" }];
      further.set(t.id, { run: result!.run, output: answer.output });
      return [200, { view: openedView(tile, withStep(answer.output), drawing, rows), at: Date.now(), pages: pagesOut(rowsAt(answer.output), rows, answer.end) }];
    }
    const read = tile.detail?.open?.read;
    if (!read) return [409, { code: "opens no item", kind: "refused" }];
    let of = result;
    let item = itemOf(tile, result, input.item);
    const far = further.get(t.id);
    if (item === undefined && result && far?.run === result.run && typeof ref?.$from === "string") {
      of = withStep(far.output);
      item = itemOf(tile, of, input.item);
    }
    if (item === undefined) return [409, { code: "item gone", kind: "refused" }];
    const n = (opening.get(t.id) ?? 0) + 1;
    opening.set(t.id, n);
    const answer = await api.reader({ account: read.account, operation: read.operation, input: openInput(tile, item) ?? {} });
    if (opening.get(t.id) !== n) return [409, { code: "open failed", outcome: { kind: "cancelled" }, kind: "refused" }];
    if ("outcome" in answer) return [409, { code: "open failed", outcome: answer.outcome, kind: "refused" }];
    return [200, { view: openedItem(tile, of, item, answer.output, drawing), at: Date.now() }];
  }

  async function again(input: Record<string, any>): Promise<Answer> {
    sent.push({ command: "tile.again", input });
    const t = tiles.get(input.tile);
    if (!t) return notFound(`There is no tile ${input.tile}.`);
    const tile = parseTile(given(t));
    if (!t.task || !inputsIn(tile.detail?.open?.view).some((f) => f.for === "ai")) return [409, { code: "asks nothing again", kind: "refused" }];
    if (typeof input.text !== "string" || input.text.trim() === "") return [409, { code: "typed wrong", kind: "refused" }];
    const before = resultFor(t).result;
    if (itemOf(tile, before, input.item) === undefined) return [409, { code: "item gone", kind: "refused" }];
    const json = await api.againer(t.id, input.item, input.text, before?.json);
    const run = (t.drawn.run ?? 0) + 1;
    if (json !== undefined) t.drawn = { ...t.drawn, json, at: Date.now() };
    for (const c of canvasesOf(t.id)) changed(c);
    const after = resultFor(t).result;
    return [200, { run, task: t.task, outcome: { kind: "done" }, ok: true, resultSet: json !== undefined, item: itemOf(tile, after, input.item) !== undefined ? input.item : null }];
  }

  const api = {
    handle,
    open,
    resultOf: (task: string) => {
      const t = [...tiles.values()].find((x) => x.task === task);
      const r = t && resultFor(t).result;
      return r && { ...r, task };
    },
    reader: async (read: ItemRead): Promise<ItemReadAnswer> => ({ outcome: { kind: "read failed", operation: read.operation, account: read.account, reason: "incomplete" } }),
    asider: async (_tile: number, _item: string, _input: Record<string, unknown>): Promise<{ action: string; status: string } | { code: string }> => ({ action: `aside-${++ids.placement}`, status: "running" }),
    againer: async (_tile: number, _item: string, _text: string, json: unknown): Promise<unknown> => json,
    again,
    asideMs: 400,
    aside,
    pager: undefined as ListPager | undefined,
    sent,
    canvas(c: { name: string; wall?: WallGiven; text?: string; greeting?: boolean; purpose?: Canvas["purpose"] }): number {
      const kept: Canvas = { id: ++ids.canvas, name: c.name, wall: c.wall ? wallOf(c.wall) : { photo: "lake-mcdonald" }, purpose: c.purpose ?? null, text: c.text ?? "#ffffff", position: canvases.length, changedAt: Date.now() };
      canvases.push(kept);
      if (c.greeting !== false) greet(kept.id);
      return kept.id;
    },
    addTile,
    replaceTile,
    place(canvas: number, tile: number, at: Partial<Places> | Size = {}, look = "standard"): number {
      const given = typeof at === "string" ? {} : at;
      const places = Object.fromEntries(FORMS.map((f) => {
        if (given[f]) return [f, given[f]];
        const size = typeof at === "string" ? CELLS[at][f] : defaultSize(f);
        return [f, freeSpot(f, size.w, size.h, placements.filter((p) => p.canvas === canvas).map((p) => p.places[f]))!];
      })) as Record<Form, Place>;
      const p: Placement = { id: ++ids.placement, canvas, tile, places, look };
      placements.push(p);
      return p.id;
    },
    draw,
    onlyInLibrary: (task: string) => [...tiles.values()].some((t) => t.task === task) && !seen(task),
    byHand: (task: string, off: boolean) => void (off ? byHand.add(task) : byHand.delete(task)),
    canvases: () => ordered(),
    photo: (id: number) => photos.get(id),
    placements: () => placements,
    tiles: () => [...tiles.values()].map(listed),
    reset() {
      canvases.length = 0;
      placements.length = 0;
      tiles.clear();
      byHand.clear();
      ids = { canvas: 0, tile: 0, placement: 0 };
    },
  };
  return api;
}

export type MemoryCanvases = ReturnType<typeof memoryCanvases>;
