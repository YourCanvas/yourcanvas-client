import { answer, homeOlder, notLetIn, protocolDiffers, type FrontDoorError } from "./errors.ts";

const CLOCK_SKEW_MS = 120_000;

export interface StreamEvent {
  type: string;
  id?: string;
  data: any;
}

export interface Handlers {
  onEvent(event: StreamEvent): void;
  onOpen?(again: boolean): void;
  onDown?(error: Error): void;
  onEnd?(error: FrontDoorError): void;
}

export interface FollowOptions {
  silenceMs?: number;
  tickMs?: number;
  wakeMs?: number;
  pauseMs?: [number, number];
  now?: () => number;
}

export async function* readEvents(body: ReadableStream<Uint8Array>, signal?: AbortSignal): AsyncGenerator<StreamEvent | null> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const stop = () => void reader.cancel().catch(() => {});
  signal?.addEventListener("abort", stop, { once: true });
  try {
    for (let r = await reader.read(); !r.done; r = await reader.read()) {
      buffer += decoder.decode(r.value, { stream: true }).replace(/\r\n?/g, "\n");
      yield null;
      let end: number;
      while ((end = buffer.indexOf("\n\n")) !== -1) {
        const block = buffer.slice(0, end);
        buffer = buffer.slice(end + 2);
        let type: string | undefined;
        let id: string | undefined;
        const data: string[] = [];
        for (const line of block.split("\n")) {
          const at = line.indexOf(":");
          if (at === 0) continue;
          const field = at < 0 ? line : line.slice(0, at);
          const value = at < 0 ? "" : line.slice(at + 1).replace(/^ /, "");
          if (field === "event") type = value;
          else if (field === "id") id = value;
          else if (field === "data") data.push(value);
        }
        if (type && data.length) yield { type, id, data: JSON.parse(data.join("\n")) };
      }
    }
  } finally {
    signal?.removeEventListener("abort", stop);
    stop();
  }
}

export function follow(open: (after: number | undefined, signal: AbortSignal) => Promise<Response>, handlers: Handlers, { replays = false, ...o }: FollowOptions & { replays?: boolean } = {}) {
  const now = o.now ?? Date.now;
  const silenceMs = o.silenceMs ?? 75_000;
  const tickMs = o.tickMs ?? 5_000;
  const wakeMs = o.wakeMs ?? 20_000;
  const [firstPause, longestPause] = o.pauseMs ?? [1_000, 30_000];
  let closed = false;
  let current: AbortController | undefined;
  let lastByte = now();
  let lastTick = now();
  let lastAt: number | undefined;
  let atLast = new Set<string>();
  let firstOpenedAt: number | undefined;
  let wakeUp: (() => void) | undefined;
  let woken = false;
  let headed = false;

  const ticker = setInterval(() => {
    const t = now();
    const slept = t - lastTick > wakeMs;
    lastTick = t;
    if (slept || t - lastByte > silenceMs) current?.abort();
    if (slept) wake();
  }, tickMs);
  const seen = () => document.visibilityState === "visible" && wake();
  const page = typeof document === "undefined" ? undefined : document;
  page?.addEventListener("visibilitychange", seen);

  function wake() {
    if (closed) return;
    if (wakeUp) (woken = true), wakeUp();
    else if (!headed) (woken = true), current?.abort();
  }

  async function run(): Promise<void> {
    let pause = firstPause;
    let opened = false;
    while (!closed) {
      current = new AbortController();
      headed = false;
      lastByte = now();
      try {
        const after = replays ? (lastAt ?? (firstOpenedAt !== undefined ? firstOpenedAt - CLOCK_SKEW_MS : undefined)) : undefined;
        const res = await open(after, current.signal);
        headed = true;
        if (!res.ok || !res.body) await answer(res);
        firstOpenedAt ??= now();
        lastByte = now();
        handlers.onOpen?.(opened);
        opened = true;
        pause = firstPause;
        for await (const event of readEvents(res.body!, current.signal)) {
          lastByte = now();
          if (!event) continue;
          if (replays && typeof event.data?.at === "number") {
            const id = event.id ?? event.data.id;
            if (event.data.at === lastAt && atLast.has(id)) continue;
            if (lastAt === undefined || event.data.at > lastAt) [lastAt, atLast] = [event.data.at, new Set()];
            atLast.add(id);
          }
          handlers.onEvent(event);
        }
        if (!closed) handlers.onDown?.(new Error("The stream ended."));
      } catch (error) {
        if (closed) break;
        if (notLetIn(error)) {
          closed = true;
          clearInterval(ticker);
          page?.removeEventListener("visibilitychange", seen);
          handlers.onEnd?.(error);
          break;
        }
        handlers.onDown?.(error instanceof Error ? error : new Error(String(error)));
        const outOfStep = protocolDiffers(error) || homeOlder(error);
        if (!woken) await new Promise<void>((resolve) => {
          const t = outOfStep ? undefined : setTimeout(resolve, pause);
          wakeUp = () => (clearTimeout(t), resolve());
        });
        wakeUp = undefined;
        pause = woken ? firstPause : Math.min(pause * 2, longestPause);
        woken = false;
        continue;
      }
      await new Promise((resolve) => setTimeout(resolve, firstPause / 4));
    }
  }
  void run();
  return {
    close() {
      closed = true;
      clearInterval(ticker);
      page?.removeEventListener("visibilitychange", seen);
      current?.abort();
      wakeUp?.();
    },
    wake,
  };
}
