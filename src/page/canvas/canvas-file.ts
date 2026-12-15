export const MOST_BYTES = 950_000;

export const localDate = (at = new Date()): string =>
  `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;

export const fileName = (canvas: string) => `${canvas.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim() || "Canvas"}.yourcanvas.json`;

const EXPORTS = "exports";

// Capacitor's Filesystem and Share in the phone app, whose webview neither downloads nor shares a file itself.
interface AppFiles {
  Filesystem?: {
    writeFile(o: { path: string; data: string; directory: "CACHE"; encoding: "utf8"; recursive: true }): Promise<{ uri: string }>;
    rmdir(o: { path: string; directory: "CACHE"; recursive: true }): Promise<void>;
  };
  Share?: { share(o: { title: string; files: string[] }): Promise<{ activityType?: string }> };
}

export async function saveFile(name: string, file: unknown, type = "application/json"): Promise<boolean> {
  const text = typeof file === "string" && type !== "application/json" ? file : JSON.stringify(file);
  const app = (globalThis as { Capacitor?: { Plugins?: AppFiles } }).Capacitor?.Plugins;
  if (app?.Filesystem && app.Share) {
    // Android may hand the file on after the sheet closes, so the last export stays until the next one clears it.
    await app.Filesystem.rmdir({ path: EXPORTS, directory: "CACHE", recursive: true }).catch(() => {});
    const { uri } = await app.Filesystem.writeFile({ path: `${EXPORTS}/${name}`, data: text, directory: "CACHE", encoding: "utf8", recursive: true });
    try {
      // Android names no app when the sheet was closed after the app went to the background.
      return !!(await app.Share.share({ title: name, files: [uri] })).activityType;
    } catch (error) {
      if (!/cancel/i.test(String((error as { message?: unknown })?.message))) throw error;
      return false;
    }
  }
  const blob = new Blob([text], { type });
  const asFile = new File([blob], name, { type });
  const touch = matchMedia("(hover: none)").matches;
  if (touch && navigator.canShare?.({ files: [asFile] })) {
    try {
      await navigator.share({ files: [asFile] });
      return true;
    } catch (error) {
      if ((error as { name?: string })?.name === "AbortError") return false;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}

export async function readFile(file: File): Promise<unknown | undefined> {
  if (file.size > MOST_BYTES) return undefined;
  try {
    return JSON.parse(await file.text());
  } catch {
    return undefined;
  }
}
