import { randomBytes } from "node:crypto";
import type { ServerResponse } from "node:http";
import type { Coded } from "@yourcanvas/protocol/codes";
import { Refusal } from "./connection-engine.ts";

const WORDS = ["harbor", "velvet", "orbit", "canyon", "lemon", "puzzle", "meadow", "ticket", "saddle", "mirror", "drift", "emerge", "copper", "island", "ribbon", "walnut"];

const FILES = [
  { file: "device-key.json", of: "supervisor" },
  { file: "sign-in-claude-code.json", of: "assistant engine" },
  { file: "device-key.json", of: "assistant engine" },
];

export function standInEncryption() {
  const s = {
    password: undefined as string | undefined,
    phrase: [] as string[],
    locked: false,
    startingUntil: 0,
    startingMs: 400,
    pending: undefined as { password: string; phrase: string[]; ask: [number, number]; device: string } | undefined,
    wrong: 0,
    until: 0,
    firstWaitS: 30,
    stepMs: 250,
    stopWith: undefined as Coded | undefined,
    made: 0,
    rememberers: new Map<string, string>(),
  };
  const NOT_REMEMBERED: Coded = { code: "not remembered" };

  const newPhrase = () => {
    s.made += 1;
    return Array.from({ length: 12 }, (_, i) => WORDS[(i + s.made * 5) % WORDS.length]!);
  };
  const newPassword = (p: unknown): string => {
    if (typeof p !== "string" || !p.trim()) throw new Refusal(422, { code: "password empty" });
    return p;
  };
  function braked(right: boolean, wrong: Coded): void {
    const left = Math.ceil((s.until - Date.now()) / 1000);
    if (left > 0) throw new Refusal(429, { code: "too many tries", retryAfter: left });
    if (right) {
      s.wrong = 0;
      s.until = 0;
      return;
    }
    s.wrong += 1;
    if (s.wrong >= 5) s.until = Date.now() + Math.min(s.firstWaitS * 2 ** (s.wrong - 5), 900) * 1000;
    throw new Refusal(403, wrong);
  }
  const passwordTried = (p: unknown) => braked(typeof p === "string" && p === s.password, { code: "password wrong" });
  function phraseTried(typed: unknown): void {
    const words = typeof typed === "string" ? typed.trim().toLowerCase().split(/\s+/).filter(Boolean) : [];
    const unknown = words.findIndex((w) => !WORDS.includes(w));
    if (words.length !== 12) return braked(false, { code: "phrase word count", count: words.length });
    if (unknown >= 0) return braked(false, { code: "phrase word unknown", word: unknown + 1 });
    braked(words.join(" ") === s.phrase.join(" "), { code: "phrase wrong" });
  }
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  async function convert(res: ServerResponse, first: string, last: string, done: () => void) {
    const event = (type: string, data: Record<string, unknown> = {}) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" });
    event(first);
    for (const [i, f] of FILES.entries()) {
      await sleep(s.stepMs);
      event("converting", { ...f, number: i + 1, total: FILES.length });
      if (s.stopWith !== undefined) {
        event("stopped", s.stopWith);
        s.stopWith = undefined;
        return void res.end();
      }
    }
    await sleep(s.stepMs);
    done();
    event(last);
    res.end();
  }

  async function route(what: string, device: string, input: Record<string, unknown>, res: ServerResponse): Promise<[number, unknown] | undefined> {
    if (what === "unlock") {
      if (s.password === undefined) throw new Refusal(409, { code: "encryption off" });
      if (!s.locked) throw new Refusal(409, { code: "already unlocked" });
      if (input.phrase !== undefined) {
        const chosen = newPassword(input.newPassword);
        phraseTried(input.phrase);
        s.password = chosen;
      } else if (input.secret !== undefined) {
        if (!s.rememberers.has(device)) throw new Refusal(403, NOT_REMEMBERED);
        braked(input.secret === s.rememberers.get(device), NOT_REMEMBERED);
      } else passwordTried(input.password);
      s.locked = false;
      s.startingUntil = Date.now() + s.startingMs;
      return [200, { lock: "unlocked" }];
    }
    if (what === "encryption/on") {
      if (s.password !== undefined) throw new Refusal(409, { code: "encryption on" });
      const password = newPassword(input.password);
      const phrase = newPhrase();
      const first = 1 + (s.made % 6);
      s.pending = { password, phrase, ask: [first, first + 6], device };
      return [200, { phrase, ask: s.pending.ask }];
    }
    if (what === "encryption/confirm") {
      const waiting = s.pending;
      if (!waiting) throw new Refusal(409, { code: "phrase not waiting" });
      if (waiting.device !== device) throw new Refusal(409, { code: "phrase for another device" });
      s.pending = undefined;
      const typed = Array.isArray(input.words) ? input.words.map((w) => (typeof w === "string" ? w.trim().toLowerCase() : "")) : [];
      if (typed.length !== 2 || typed[0] !== waiting.phrase[waiting.ask[0] - 1] || typed[1] !== waiting.phrase[waiting.ask[1] - 1]) {
        throw new Refusal(422, { code: "phrase words wrong", first: waiting.ask[0], second: waiting.ask[1] });
      }
      await convert(res, "preparing", "on", () => {
        s.password = waiting.password;
        s.phrase = waiting.phrase;
      });
      return undefined;
    }
    if (s.password === undefined) throw new Refusal(409, { code: "encryption off" });
    if (what === "encryption/off") {
      passwordTried(input.password);
      await convert(res, "turning off", "off", () => {
        s.password = undefined;
        s.phrase = [];
        s.rememberers.clear();
      });
      return undefined;
    }
    if (what === "encryption/password") {
      const chosen = newPassword(input.newPassword);
      passwordTried(input.password);
      s.password = chosen;
      return [200, {}];
    }
    if (what === "encryption/phrase") {
      passwordTried(input.password);
      s.phrase = newPhrase();
      return [200, { phrase: s.phrase }];
    }
    if (what === "encryption/remember") {
      passwordTried(input.password);
      const secret = randomBytes(32).toString("base64url");
      s.rememberers.set(device, secret);
      return [200, { secret }];
    }
    if (what === "encryption/forget") {
      if (Object.keys(input).length) throw new Refusal(422, "Forget takes an empty body: a device forgets only its own.");
      if (!s.rememberers.has(device)) throw new Refusal(404, { code: "nothing remembered" });
      s.rememberers.delete(device);
      return [200, {}];
    }
    throw new Refusal(404, `There is no POST /supervisor/${what}.`);
  }

  return {
    state: s,
    route,
    lock: (): "off" | "locked" | "unlocked" => (s.password === undefined ? "off" : s.locked ? "locked" : "unlocked"),
    remembered: () => [...s.rememberers.keys()],
    starting: () => Date.now() < s.startingUntil,
    turnOn(password: string) {
      s.password = password;
      s.phrase = newPhrase();
      return s.phrase;
    },
  };
}

export type StandInEncryption = ReturnType<typeof standInEncryption>;
