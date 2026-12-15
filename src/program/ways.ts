import { networkInterfaces } from "node:os";
import type tls from "node:tls";
import { directOrigins, validRoutes } from "../lib/direct.ts";
import { FrontDoorError } from "../lib/errors.ts";
import type { ConnectWay } from "../lib/pairing.ts";
import type { Fetch } from "../lib/sender.ts";
import { chooser, waitForRoute, type WayName, type WaysTimes } from "../lib/ways.ts";
import { connectSocket, fetchOver, keptAgent, pinnedSocket, type DoorWay, type FrontDoorAddress } from "./pinned.ts";

export interface KeptDoor extends FrontDoorAddress {
  connect?: ConnectWay;
  ownHome?: true;
}

export type { WayName, WaysTimes };

export interface Ways {
  fetch: Fetch;
  open(signal?: AbortSignal): Promise<{ socket: tls.TLSSocket; host: string }>;
  way(): Promise<WayName>;
  now(): WayName | undefined;
  here(): Promise<boolean>;
  address(): string | undefined;
  generation(): number;
  test(address: string): Promise<boolean>;
  reset(): void;
  close(): void;
}

export const LOOK_AGAIN_MS = 30_000;

const networkNow = () => Object.values(networkInterfaces()).flat().filter((a) => a && !a.internal).map((a) => a!.address).sort().join(" ");

interface Leg extends DoorWay {
  name: WayName;
  fetch: Fetch;
}

export function doorWays(door: KeptDoor, times: WaysTimes = {}, lookHere?: () => Promise<number | undefined>): Ways {
  const elsewhere = awayWays(door, times);
  if (!lookHere) return elsewhere;
  const hereLeg = (port: number): Leg => {
    const address = `https://127.0.0.1:${port}`;
    const open = (signal?: AbortSignal) => pinnedSocket(door, signal, { port });
    return { name: "home", address, open, fetch: fetchOver({ address, open }) };
  };
  let looked: { at: number; port?: number; leg?: Leg } | undefined;
  let looking: Promise<Leg | undefined> | undefined;
  let missed = false;
  const here = (): Promise<Leg | undefined> => {
    if (looked && !(missed && Date.now() - looked.at >= LOOK_AGAIN_MS)) return Promise.resolve(looked.leg);
    looking ??= lookHere().catch(() => undefined).then((port) => {
      const leg = port === undefined ? undefined : looked?.port === port ? looked.leg : hereLeg(port);
      looked = { at: Date.now(), port, leg };
      missed = false;
      return leg;
    }).finally(() => void (looking = undefined));
    return looking;
  };
  const miss = (error: unknown) => {
    if (error instanceof FrontDoorError && error.status === 0) missed = true;
  };
  const onHome = (target: string) => {
    if (new URL(target, door.address).origin !== new URL(door.address).origin) throw new TypeError("The front door's fetch reaches its front door only.");
  };
  return {
    async fetch(target, init) {
      onHome(target);
      init.signal?.throwIfAborted();
      const leg = await waitForRoute(here(), init.signal);
      init.signal?.throwIfAborted();
      try {
        return await (leg ? leg.fetch(target, init) : elsewhere.fetch(target, init));
      } catch (error) {
        miss(error);
        throw error;
      }
    },
    async open(signal) {
      signal?.throwIfAborted();
      const leg = await waitForRoute(here(), signal);
      signal?.throwIfAborted();
      try {
        return leg ? { socket: await leg.open(signal), host: new URL(leg.address).host } : await elsewhere.open(signal);
      } catch (error) {
        miss(error);
        throw error;
      }
    },
    address: () => looked?.leg?.address ?? elsewhere.address(),
    generation: elsewhere.generation,
    test: elsewhere.test,
    reset: elsewhere.reset,
    way: async () => ((await here()) ? "home" : elsewhere.way()),
    now: () => (looked?.leg ? "home" : elsewhere.now()),
    here: async () => (await here()) !== undefined,
    close: () => elsewhere.close(),
  };
}

function awayWays(door: KeptDoor, times: WaysTimes): Ways {
  if (!validRoutes(door)) throw new TypeError("Invalid home routes.");
  const streams = new Set<() => void>();
  const ends = new AbortController();
  const endStreams = () => {
    for (const end of [...streams]) end();
    streams.clear();
  };
  const leg = (name: WayName, address: string, open: DoorWay["open"]): Leg => {
    const way: DoorWay = {
      address, open, agent: name === "connect" ? keptAgent(open) : undefined,
      generation: () => rule.generation(),
      onStream(end, ended, generation) {
        if (ends.signal.aborted || generation !== rule.generation() || rule.current()?.address !== address) return end();
        streams.add(end);
        void ended.then(() => streams.delete(end));
      },
    };
    return { ...way, name, fetch: fetchOver(way) };
  };
  const homes = directOrigins(door).map((address) =>
    leg("home", address, (signal) => pinnedSocket({ address, certificate: door.certificate }, signal)));
  const connect = door.connect;
  const through = connect && leg("connect", connect.address, (signal) => connectSocket(connect, signal));
  const rule = chooser(homes, through, () => {
    through?.agent?.destroy();
    endStreams();
  }, { network: networkNow, ...times });
  const selected = async (signal?: AbortSignal | null) => {
    signal?.throwIfAborted();
    const picked = rule.pick();
    const way = await waitForRoute(picked, signal);
    const generation = rule.generation();
    if (!rule.owns(picked)) throw new FrontDoorError("The connection to the home has changed.", 0);
    signal?.throwIfAborted();
    ends.signal.throwIfAborted();
    return { way, picked, generation };
  };
  const combined = (signal?: AbortSignal | null) => signal ? AbortSignal.any([signal, ends.signal]) : ends.signal;
  const lost = (picked: Promise<Leg>, error: unknown) => {
    if (error instanceof FrontDoorError && error.status === 0) rule.lost(picked);
  };

  return {
    async fetch(target, init) {
      if (new URL(target, door.address).origin !== new URL(door.address).origin) throw new TypeError("The front door's fetch reaches its front door only.");
      const { way, picked } = await selected(init.signal);
      try {
        const res = await way.fetch(target, { ...init, signal: combined(init.signal) });
        if (res.status === 421) rule.lost(picked);
        return res;
      } catch (error) {
        lost(picked, error);
        throw error;
      }
    },
    async open(signal) {
      const { way, picked, generation } = await selected(signal);
      try {
        const socket = await way.open(combined(signal));
        if (ends.signal.aborted || generation !== rule.generation() || rule.current() !== way) {
          socket.destroy();
          throw new FrontDoorError("The connection to the home has changed.", 0);
        }
        const end = () => socket.destroy();
        streams.add(end);
        socket.once("close", () => streams.delete(end));
        return { socket, host: new URL(way.address).host };
      } catch (error) {
        lost(picked, error);
        throw error;
      }
    },
    test: rule.test,
    reset() {
      const active = rule.current();
      rule.reset();
      if (active) void rule.pick().catch(endStreams);
    },
    address: () => rule.current()?.address,
    generation: rule.generation,
    way: async () => (await rule.pick()).name,
    now: () => rule.current()?.name ?? (!through && homes.length === 1 ? "home" : undefined),
    here: async () => false,
    close() {
      ends.abort();
      rule.close();
      endStreams();
      through?.agent?.destroy();
    },
  };
}
