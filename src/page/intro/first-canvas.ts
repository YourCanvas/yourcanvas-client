import type { WallChoice } from "./wall.tsx";

export interface FirstCanvas {
  name: string;
  city: string;
  personal: boolean;
  business: boolean;
  wall: WallChoice;
  empty: boolean;
  made?: boolean;
}

const KEY = "yourcanvas-first-canvas";

export function readFirstCanvas(): FirstCanvas | { made: true } | undefined {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? "null");
    if (kept?.made === true) return { made: true };
    return kept && typeof kept === "object" && typeof kept.name === "string" && kept.wall ? kept : undefined;
  } catch {
    return undefined;
  }
}

export function unmadeFirstCanvas(): FirstCanvas | undefined {
  const kept = readFirstCanvas();
  return kept && !("made" in kept && kept.made) ? (kept as FirstCanvas) : undefined;
}

export function keepFirstCanvas(canvas: FirstCanvas): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(canvas));
    return true;
  } catch {
    return false;
  }
}

export function markFirstCanvasMade(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ made: true }));
  } catch {
  }
}

const LONGEST = 1920;
const MOST_BYTES = 700_000;

export async function ownPhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("not an image");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error("not an image");
  }
  const scale = Math.min(1, LONGEST / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  let data = "";
  for (const quality of [0.82, 0.72, 0.6, 0.5]) {
    data = canvas.toDataURL("image/jpeg", quality);
    if ((data.length - data.indexOf(",") - 1) * 0.75 <= MOST_BYTES) break;
  }
  return data;
}
