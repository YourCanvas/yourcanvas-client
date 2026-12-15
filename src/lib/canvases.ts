import type { Canvas, DrawnTile as Drawn, Form, Place, Placement, Places, Purpose, WallGiven } from "@yourcanvas/protocol/contracts/assistant-engine";
import { tidy as tidyItems } from "@yourcanvas/protocol/widget/grid";
import { resolveTile, type Aside, type Detail, type Drawing, type Tile as TileGiven, type Tone } from "@yourcanvas/protocol/widget/tiles";
import type { Block } from "@yourcanvas/protocol/widget/blocks";
import type { Resolved, Value } from "@yourcanvas/protocol/widget/resolve";
import { withoutWidgets } from "./views.ts";
import type { Client } from "./client.ts";
import type { When } from "./types.ts";

export { BOUNDS, CELLS, FORMS, GRID, SIZES, freeSpot, resolve, sizeOf, type Size } from "@yourcanvas/protocol/widget/grid";

export const tidy = (form: Form, layout: Map<number, Place>): Map<number, Place> => tidyItems(form, [...layout]);

export const formOf = (width: number): Form => (width <= 560 ? "narrow" : width <= 1100 ? "medium" : "wide");

export const PHOTO_IDS = ["lake-mcdonald", "sea-of-cloud", "city-blue-hour", "misty-forest", "valley-cloud", "denali"];
export const WALL_COLOURS = ["#2b423c", "#1f2c44", "#2d4a5e", "#4b3242", "#6b3a2a", "#14151a"] as const;

export type TileValue = Value;

export type ProblemKind = "never ran" | "sign in again" | "the site changed" | "a tool changed" | "waits for your approval" | "did not finish";

export type DrawnTile = Omit<Drawn, "view"> & { view: Resolved };

export interface CanvasRead {
  canvas: Canvas;
  placements: (Omit<Placement, "tile"> & { tile: DrawnTile })[];
}

export type { TileGiven, Tone };

interface Tile extends TileGiven {
  id: number;
}

export interface TileListed {
  id: number;
  task: string | null;
  view: Block;
  detail?: Detail;
  aside?: Aside;
  kind?: "text";
  label?: string;
  sub?: string;
  foot?: string;
  hidden?: string[];
  canvases: number[];
  origin: Origin;
  customised?: true;
}

export type Origin = { from: "gallery"; widget: string; version: number; updated?: number } | { from: "assistant" } | null;

export interface LibraryTask {
  name: string;
  kind: string;
  when: When;
  on: boolean;
  ai: boolean;
}

export interface LibraryTile {
  id: number;
  origin: Origin;
  madeAt: number | null;
  leftAt: number | null;
  canvases: number[];
  tile: DrawnTile;
  label: string;
  task: LibraryTask | null;
}

export function canvasCommands(client: Client) {
  const c = <T>(command: string, input?: unknown) => client.assistant<T>(command, input);
  return {
    list: async () => (await c<{ canvases?: Canvas[] }>("canvas.list")).canvases ?? [],
    get: (id: number) => c<CanvasRead>("canvas.get", { id }),
    add: async (canvas: { name: string; wall?: WallGiven; text?: string; purpose?: Purpose; greeting?: boolean }) => (await c<{ canvas: Canvas }>("canvas.add", canvas)).canvas,
    rename: async (id: number, name: string) => (await c<{ canvas: Canvas }>("canvas.rename", { id, name })).canvas,
    move: async (id: number, position: number) => (await c<{ canvas: Canvas }>("canvas.move", { id, position })).canvas,
    style: async (id: number, style: { wall?: WallGiven; text?: string }) => (await c<{ canvas: Canvas }>("canvas.style", { id, ...style })).canvas,
    exportFile: (id: number) => c<{ file: Record<string, unknown>; left: number }>("canvas.export", { id }),
    importFile: (file: unknown, flows?: unknown[]) => c<{ canvas: Canvas; tasks: { name: string; on: boolean; needs: string[] }[] }>("canvas.import", { file, ...(flows ? { flows } : {}) }),
    remove: (id: number, dryRun = false) => c<{ id: number; tasksOff: string[]; thrownAway: number[] }>("canvas.remove", { id, ...(dryRun ? { dryRun } : {}) }),
    tiles: async () => (await c<{ tiles: TileListed[] }>("tile.list")).tiles,
    addTile: async (tile: TileGiven) => (await c<{ tile: Tile }>("tile.add", { tile })).tile,
    editTile: async (id: number, tile: TileGiven) => (await c<{ tile: Tile }>("tile.edit", { id, tile })).tile,
    removeTile: (id: number) => c<{ id: number; canvases: number[]; taskOff: string | null; taskRemoved: string | null }>("tile.remove", { id }),
    clear: (id: number, dryRun = false) => c<{ id: number; tasksOff: string[]; thrownAway: number[] }>("canvas.clear", { id, ...(dryRun ? { dryRun } : {}) }),
    library: async () => (await c<{ tiles: LibraryTile[] }>("library.list")).tiles,
    addPlacement: (tile: number, canvases: number[], o: { look?: string; places?: Places } = {}) =>
      c<{ placements: Placement[]; taskOn: string | null }>("placement.add", { tile, canvases, ...o }),
    place: (id: number, form: Form, p: Place) => c<{ canvas: number; form: Form; layout: (Place & { id: number })[] }>("placement.place", { id, form, ...p }),
    tidy: (id: number, form: Form) => c<{ canvas: number; form: Form; layout: (Place & { id: number })[] }>("canvas.tidy", { id, form }),
    stylePlacement: async (id: number, look: string) => (await c<{ placement: Placement }>("placement.style", { id, look })).placement,
    removePlacement: (id: number) => c<{ id: number; taskOff: string | null; thrownAway: boolean }>("placement.remove", { id }),
  };
}

export type CanvasCommands = ReturnType<typeof canvasCommands>;

export const homeHasCanvas = (client: Client): Promise<"yes" | "no" | "unknown"> =>
  canvasCommands(client).list().then((list) => (list.length ? "yes" : "no"), () => "unknown");

export interface Taken {
  placement: number;
  places: Places;
  look: string;
  tile: number;
  given?: TileGiven;
}

export function givenText(tile: Pick<DrawnTile, "id" | "kind" | "task">, listed: TileListed[]): TileGiven | undefined {
  if (tile.kind !== "text" || tile.task !== null) return undefined;
  const t = listed.find((x) => x.id === tile.id);
  return t ? { task: null, kind: "text", view: t.view, ...(t.label ? { label: t.label } : {}) } : undefined;
}

export async function putBack(client: Client, canvas: number, taken: Taken[], thrownAway: number[] = []): Promise<void> {
  const cv = canvasCommands(client);
  const order = [...taken].sort((a, b) => a.places.wide.y - b.places.wide.y || a.places.wide.x - b.places.wide.x);
  const moved = new Map<number, number>();
  const later: { tile: number; given: TileGiven }[] = [];
  for (const t of order) {
    let tile = t.tile;
    if (t.given && thrownAway.includes(t.tile)) {
      const own = withoutWidgets(t.given.view, () => undefined);
      tile = (await cv.addTile({ ...t.given, view: own.view })).id;
      if (own.took) later.push({ tile, given: t.given });
    }
    const { placements } = await cv.addPlacement(tile, [canvas], { look: t.look, places: t.places });
    moved.set(t.placement, placements[0]!.id);
  }
  const stayed = (await cv.tiles()).filter((t) => t.kind === "text" && t.canvases.includes(canvas) && refersTo(t.view, moved));
  const again = [...later.map((l) => ({ ...l, on: [canvas] })), ...stayed.map(({ id, canvases: on, origin: _o, ...given }) => ({ tile: id, given, on }))];
  if (!again.length) return;
  const read = new Map<number, Promise<number[]>>();
  const placed = (c: number) => read.get(c) ?? read.set(c, cv.get(c).then((r) => r.placements.map((p) => p.id))).get(c)!;
  for (const { tile, given, on } of again) {
    const here = new Set((await Promise.all(on.map(placed))).flat());
    await cv.editTile(tile, { ...given, view: withoutWidgets(given.view, (placement) => {
      const now = moved.get(placement) ?? placement;
      return here.has(now) ? now : undefined;
    }).view });
  }
}

function refersTo(view: Block, placements: Map<number, number>): boolean {
  let found = false;
  withoutWidgets(view, (placement) => ((found ||= placements.has(placement)), placement));
  return found;
}

export interface LatestResult {
  run: number;
  at: number;
  json?: unknown;
}

export function drawFrom(tile: TileGiven, result: LatestResult | undefined, drawing: Drawing = {}): Pick<DrawnTile, "view" | "hasDetail" | "at" | "run"> {
  const drawn = resolveTile(tile, result && { task: tile.task ?? "", markdown: "", ...result }, { timeZone: "UTC", ...drawing });
  return { view: drawn.view, hasDetail: drawn.hasDetail, at: result?.at ?? null, run: result?.run ?? null };
}
