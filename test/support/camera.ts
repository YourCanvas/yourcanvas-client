// A Y4M still for Chromium's --use-file-for-fake-video-capture.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { qrModules } from "../../src/lib/qr.ts";

export function cameraSeeing(dir: string, name: string, text: string): string {
  const W = 1280, H = 720;
  const modules = qrModules(text);
  const n = modules.length + 8, px = Math.floor(560 / n), ox = (W - n * px) >> 1, oy = (H - n * px) >> 1;
  const luma = Buffer.alloc(W * H, 60);
  for (let r = 0; r < n * px; r++) {
    for (let c = 0; c < n * px; c++) {
      const mr = Math.floor(r / px) - 4, mc = Math.floor(c / px) - 4;
      luma[(oy + r) * W + ox + c] = mr >= 0 && mc >= 0 && mr < modules.length && mc < modules.length && modules[mr]![mc] ? 16 : 235;
    }
  }
  const frame = Buffer.concat([Buffer.from("FRAME\n"), luma, Buffer.alloc(W * H / 2, 128)]);
  const file = path.join(dir, `${name}.y4m`);
  writeFileSync(file, Buffer.concat([Buffer.from(`YUV4MPEG2 W${W} H${H} F10:1 Ip A1:1 C420jpeg\n`), frame, frame]));
  return file;
}
