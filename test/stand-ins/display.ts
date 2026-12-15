import type { Duplex } from "node:stream";

const WIDTH = 640;
const HEIGHT = 450;
const FIELD = { x: 40, y: 200, w: 560, h: 48 };
const RETURN = 0xff0d;
const TAB = 0xff09;
const BACKSPACE = 0xff08;

export interface Display {
  text: string;
  type(text: string): void;
}

export function standInDisplay(socket: Duplex, onText: (text: string) => void = () => {}): Display {
  const pixels = Buffer.alloc(WIDTH * HEIGHT * 4);
  const fill = (x: number, y: number, w: number, h: number, [r, g, b]: number[]) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) pixels.set([r!, g!, b!, 255], (j * WIDTH + i) * 4);
  };
  const display: Display = {
    text: "",
    type(text) {
      display.text += text;
      changed();
    },
  };
  const draw = () => {
    const sent = display.text.endsWith("\n");
    fill(FIELD.x - 2, FIELD.y - 2, FIELD.w + 4, FIELD.h + 4, sent ? [47, 107, 58] : [184, 191, 199]);
    fill(FIELD.x, FIELD.y, FIELD.w, FIELD.h, sent ? [227, 239, 226] : [255, 255, 255]);
    [...display.text].slice(-38).forEach((c, i) => fill(FIELD.x + 12 + i * 14, FIELD.y + 14, 10, 20, c === "\t" ? [89, 99, 110] : [31, 35, 40]));
  };
  fill(0, 0, WIDTH, HEIGHT, [244, 245, 247]);
  draw();

  const frame = (payload: Buffer) => {
    const n = payload.length;
    const head = n < 126 ? Buffer.from([0x82, n]) : Buffer.alloc(n < 65536 ? 4 : 10);
    if (n >= 65536) (head[0] = 0x82, head[1] = 127, head.writeBigUInt64BE(BigInt(n), 2));
    else if (n >= 126) (head[0] = 0x82, head[1] = 126, head.writeUInt16BE(n, 2));
    socket.write(Buffer.concat([head, payload]));
  };
  const update = (x: number, y: number, w: number, h: number) => {
    const out = Buffer.alloc(4 + 12 + w * h * 4);
    out.writeUInt16BE(1, 2);
    out.writeUInt16BE(x, 4), out.writeUInt16BE(y, 6), out.writeUInt16BE(w, 8), out.writeUInt16BE(h, 10);
    for (let j = 0; j < h; j++) pixels.copy(out, 16 + j * w * 4, ((y + j) * WIDTH + x) * 4, ((y + j) * WIDTH + x + w) * 4);
    frame(out);
  };
  let asked = false;
  let dirty = false;
  function changed() {
    onText(display.text);
    draw();
    dirty = true;
    if (asked) (asked = false, dirty = false, update(FIELD.x - 2, FIELD.y - 2, FIELD.w + 4, FIELD.h + 4));
  }
  const key = (keysym: number) => {
    if (keysym === BACKSPACE) display.text = [...display.text].slice(0, -1).join("");
    else if (keysym === RETURN) display.text += "\n";
    else if (keysym === TAB) display.text += "\t";
    else if ((keysym >= 0x20 && keysym <= 0xff) || keysym >>> 24 === 1) display.text += String.fromCodePoint(keysym & 0xffffff);
    else return;
    changed();
  };

  let stage: "version" | "security" | "init" | "normal" = "version";
  let rfb = Buffer.alloc(0);
  const serverInit = () => {
    const name = Buffer.from("Stand-in sign-in page");
    const out = Buffer.alloc(24 + name.length);
    out.writeUInt16BE(WIDTH, 0), out.writeUInt16BE(HEIGHT, 2);
    out.set([32, 24, 0, 1], 4);
    out.writeUInt16BE(255, 8), out.writeUInt16BE(255, 10), out.writeUInt16BE(255, 12);
    out.set([0, 8, 16], 14);
    out.writeUInt32BE(name.length, 20);
    name.copy(out, 24);
    return out;
  };
  const message = (b: Buffer): number => {
    if (stage === "version") return b.length >= 12 ? (frame(Buffer.from([1, 1])), (stage = "security"), 12) : 0;
    if (stage === "security") return b.length >= 1 ? (frame(Buffer.alloc(4)), (stage = "init"), 1) : 0;
    if (stage === "init") return b.length >= 1 ? (frame(serverInit()), (stage = "normal"), 1) : 0;
    const sizes: Record<number, number> = { 0: 20, 3: 10, 4: 8, 5: 6 };
    const type = b[0]!;
    if (type === 2) return b.length >= 4 && b.length >= 4 + 4 * b.readUInt16BE(2) ? 4 + 4 * b.readUInt16BE(2) : 0;
    if (type === 6) return b.length >= 8 && b.length >= 8 + b.readUInt32BE(4) ? 8 + b.readUInt32BE(4) : 0;
    const size = sizes[type];
    if (size === undefined) throw new Error(`The stand-in display does not know message ${type}.`);
    if (b.length < size) return 0;
    if (type === 3 && !b[1]) update(0, 0, WIDTH, HEIGHT);
    else if (type === 3 && dirty) (dirty = false, update(FIELD.x - 2, FIELD.y - 2, FIELD.w + 4, FIELD.h + 4));
    else if (type === 3) asked = true;
    if (type === 4 && b[1]) key(b.readUInt32BE(4));
    return size;
  };

  let ws = Buffer.alloc(0);
  socket.on("data", (data: Buffer) => {
    ws = Buffer.concat([ws, data]);
    for (;;) {
      if (ws.length < 2) return;
      let length = ws[1]! & 127, at = 2;
      if (length === 126) (length = ws.length >= 4 ? ws.readUInt16BE(2) : Infinity, at = 4);
      else if (length === 127) (length = ws.length >= 10 ? Number(ws.readBigUInt64BE(2)) : Infinity, at = 10);
      const mask = ws[1]! & 128 ? ws.subarray(at, (at += 4)) : undefined;
      if (ws.length < at + length) return;
      const payload = Buffer.from(ws.subarray(at, at + length));
      if (mask) for (let i = 0; i < payload.length; i++) payload[i]! ^= mask[i % 4]!;
      const opcode = ws[0]! & 15;
      ws = ws.subarray(at + length);
      if (opcode === 8) return void socket.end(Buffer.from([0x88, 0]));
      if (opcode !== 0 && opcode !== 2) continue;
      rfb = Buffer.concat([rfb, payload]);
      for (let used; rfb.length && (used = message(rfb)); ) rfb = rfb.subarray(used);
    }
  });
  socket.on("error", () => {});
  frame(Buffer.from("RFB 003.008\n"));
  return display;
}
