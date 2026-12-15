import { FrontDoorError, LOCKED } from "./errors.ts";
import type { Fetch } from "./sender.ts";

export type WayName = "home" | "connect";

export interface WaysTimes {
  connectAfterMs?: number;
  checkMs?: number;
  homeAgainMs?: number;
  staggerMs?: number;
  network?: () => string;
  prefer?: string;
}

export interface Way {
  name: WayName;
  address: string;
  fetch: Fetch;
}

const unreachable = () => new FrontDoorError("The home cannot be reached.", 0);

async function passes(way: Way, signal: AbortSignal): Promise<boolean> {
  try {
    const res = await way.fetch(way.address + "/supervisor/health", { method: "GET", signal, cache: "no-store", credentials: "omit", redirect: "error" });
    await res.arrayBuffer();
    return !signal.aborted && (res.status === 200 || res.status === LOCKED);
  } catch {
    return false;
  }
}

function race<W extends Way>(homes: W[], through: W | undefined, signal: AbortSignal, { checkMs = 10_000, connectAfterMs = 400, staggerMs = 100 }: WaysTimes): Promise<W> {
  return new Promise((resolve, reject) => {
    const queue = [...homes];
    const active = new Map<W, AbortController>();
    const deadline = Date.now() + checkMs;
    const timeout = setTimeout(() => finish(), checkMs);
    let stagger: ReturnType<typeof setTimeout> | undefined;
    let relay: ReturnType<typeof setTimeout> | undefined;
    let done = false;
    const cancel = () => finish();
    const finish = (winner?: W) => {
      done = true;
      signal.removeEventListener("abort", cancel);
      clearTimeout(timeout);
      clearTimeout(stagger);
      clearTimeout(relay);
      for (const controller of active.values()) controller.abort();
      active.clear();
      if (winner) resolve(winner);
      else reject(unreachable());
    };
    const next = () => {
      if (done || active.size >= 2) return;
      const way = queue.shift();
      if (!way) {
        if (active.size === 0) {
          if (through) startRelay();
          else finish();
        }
        return;
      }
      const controller = new AbortController();
      active.set(way, controller);
      const ended = (ok: boolean) => {
        if (active.get(way) !== controller) return;
        active.delete(way);
        clearTimeout(slot);
        if (ok) return finish(way);
        controller.abort();
        next();
      };
      // Reserve time for addresses still waiting behind two silent ones.
      const slot = way.name === "home" && queue.length > 0
        ? setTimeout(() => ended(false), Math.max(1, (deadline - Date.now()) / (queue.length + 1)))
        : undefined;
      controller.signal.addEventListener("abort", () => clearTimeout(slot), { once: true });
      void passes(way, controller.signal).then(ended);
    };
    const startRelay = () => {
      if (!through || done) return;
      if (active.size === 2) {
        const [last, controller] = [...active].at(-1)!;
        active.delete(last);
        controller.abort();
        queue.unshift(last);
      }
      queue.unshift(through);
      through = undefined;
      next();
    };
    if (signal.aborted) return finish();
    signal.addEventListener("abort", cancel, { once: true });
    if (through) relay = setTimeout(startRelay, connectAfterMs);
    if (queue.length > 1) stagger = setTimeout(next, Math.min(staggerMs, checkMs / 4));
    next();
  });
}

export function waitForRoute<T>(shared: Promise<T>, signal?: AbortSignal | null): Promise<T> {
  if (!signal) return shared;
  return new Promise((resolve, reject) => {
    const cancelled = () => reject(signal.reason ?? new DOMException("The request was aborted.", "AbortError"));
    if (signal.aborted) return cancelled();
    signal.addEventListener("abort", cancelled, { once: true });
    void shared.then(resolve, reject).finally(() => signal.removeEventListener("abort", cancelled));
  });
}

let generation = 0;

interface Chooser<W extends Way> {
  pick(): Promise<W>;
  lost(picked: Promise<W>): void;
  current(): W | undefined;
  owns(picked: Promise<W>): boolean;
  generation(): number;
  reset(): void;
  test(address: string): Promise<boolean>;
  close(): void;
}

export function chooser<W extends Way>(home: W | W[], through: W | undefined, changed: () => void, times: WaysTimes = {}): Chooser<W> {
  const { homeAgainMs = 60_000, network = () => "" } = times;
  const homes = Array.isArray(home) ? home : [home];
  let preferred = homes.find((way) => way.address === times.prefer);
  let current: W | undefined = preferred ?? (through?.address === times.prefer ? through : undefined);
  let chosen: Promise<W> | undefined;
  let networkThen = network();
  let active = new AbortController();
  let again: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  let revision = ++generation;

  const retire = () => {
    revision = ++generation;
    changed();
  };
  const reset = () => {
    preferred = undefined;
    clearTimeout(again);
    chosen = undefined;
    active.abort();
    active = new AbortController();
    const before = current;
    current = undefined;
    if (before && !closed) retire();
  };
  const directs = () => preferred ? [preferred, ...homes.filter((way) => way !== preferred)] : homes;
  const settled = (way: W) => {
    const before = current;
    current = way;
    if (way.name === "home") preferred = way;
    else if (homes.length) homeAgain();
    if (before && before !== current) retire();
  };
  function homeAgain() {
    const signal = active.signal;
    again = setTimeout(async () => {
      const way = await race(directs(), undefined, signal, times).catch(() => undefined);
      if (signal.aborted) return;
      if (!way) return homeAgain();
      chosen = Promise.resolve(way);
      settled(way);
    }, homeAgainMs);
    (again as { unref?: () => void }).unref?.();
  }

  return {
    pick() {
      if (closed) return Promise.reject(unreachable());
      const now = network();
      if (now !== networkThen) {
        networkThen = now;
        reset();
      }
      if (!chosen) {
        const one = homes.length === 1 && !through ? homes[0] : undefined;
        const finding = one ? Promise.resolve(one) : race(directs(), through, active.signal, times);
        const picking: Promise<W> = finding.then((way) => {
          if (chosen !== picking) throw unreachable();
          settled(way);
          return way;
        });
        picking.catch(() => {
          if (chosen === picking) chosen = undefined;
        });
        chosen = picking;
      }
      return chosen;
    },
    lost(picked) {
      if (chosen === picked) {
        const failed = current;
        reset();
        preferred = homes.find((way) => way !== failed);
      }
    },
    current: () => current,
    owns: (picked) => picked === chosen,
    generation: () => revision,
    reset,
    async test(address) {
      const way = homes.find((w) => w.address === address);
      if (!way || closed) return false;
      return race([way], undefined, active.signal, times).then(() => true, () => false);
    },
    close() {
      closed = true;
      reset();
    },
  };
}
