export type CameraTrouble = "denied" | "none" | "failed";

export const canUseCamera = (): boolean => typeof navigator !== "undefined" && typeof navigator.mediaDevices?.getUserMedia === "function";

export function troubleOf(error: unknown): CameraTrouble {
  const name = (error as { name?: unknown })?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "none";
  return "failed";
}

export async function startCamera(video: HTMLVideoElement): Promise<() => void> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } } });
  } catch (error) {
    throw troubleOf(error);
  }
  const stop = () => stream.getTracks().forEach((t) => t.stop());
  video.srcObject = stream;
  try {
    await video.play();
  } catch {
    stop();
    throw "failed" satisfies CameraTrouble;
  }
  return stop;
}

type QrDecode = typeof import("jsqr").default;
type Detector = { detect(source: CanvasImageSource): Promise<{ rawValue: string; format?: string }[]> };

export async function qrReader(): Promise<(video: HTMLVideoElement) => Promise<string | undefined>> {
  const Native = (globalThis as { BarcodeDetector?: { new (o: { formats: string[] }): Detector; getSupportedFormats?(): Promise<string[]> } }).BarcodeDetector;
  if (Native && (await Native.getSupportedFormats?.().then((f) => f.includes("qr_code"), () => false))) {
    const detector = new Native({ formats: ["qr_code"] });
    return async (video) => (await detector.detect(video).catch(() => []))[0]?.rawValue;
  }
  // jsQR is a CommonJS module whose `module.exports` is `{ default: jsQR }`: bundlers differ in how deep `default` goes.
  const loaded = (await import("jsqr")) as unknown as { default: QrDecode | { default: QrDecode } };
  const jsQR = typeof loaded.default === "function" ? loaded.default : loaded.default.default;
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  return async (video) => {
    if (!video.videoWidth) return undefined;
    const scale = Math.min(1, 720 / video.videoWidth);
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(data, width, height, { inversionAttempts: "dontInvert" })?.data;
  };
}
