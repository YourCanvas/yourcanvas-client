import { NOT_HERE } from "../assistant/words.ts";
import type { Assistant, AssistantIn, Choice, Harness, Kind as TaskKind } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { CanRun, CannotRunWhy, DefaultAssistant, HarnessSignInStatus, ModelList } from "../../lib/types.ts";

const CLAUDE_EFFORTS = ["low", "medium", "high", "xhigh", "max"];
const NAMES: Record<Harness, string> = { "claude code": "Claude Code", codex: "Codex", opencode: "OpenCode" };
const KEY_PROVIDERS = { openrouter: "OpenRouter", go: "OpenCode Go" } as const;
type KeyProvider = keyof typeof KEY_PROVIDERS;
const REFUSED_KEY = /^sk-refused/;

function providerModels(): Record<KeyProvider, ModelList> {
  const entry = (model: string, label: string) => ({ model, label, efforts: [], defaultEffort: null, newest: false });
  return {
    openrouter: {
      harness: "opencode", from: "the vendor", note: null,
      models: [
        entry("anthropic/claude-sonnet-4.5", "Anthropic: Claude Sonnet 4.5"), entry("anthropic/claude-haiku-4.5", "Anthropic: Claude Haiku 4.5"),
        entry("openai/gpt-5.5", "OpenAI: GPT-5.5"), entry("google/gemini-3-pro", "Google: Gemini 3 Pro"), entry("moonshotai/kimi-k2", "MoonshotAI: Kimi K2"),
        entry("qwen/qwen3-coder", "Qwen: Qwen3 Coder"), entry("deepseek/deepseek-v3.2", "DeepSeek: DeepSeek V3.2"), entry("z-ai/glm-4.6", "Z.AI: GLM 4.6"),
      ],
    },
    go: {
      harness: "opencode", from: "the vendor", note: "OpenCode Go's models that speak Google's API are in this list, but do not run yet: a run on one ends in a sentence.",
      models: [entry("kimi-k2", "Kimi K2"), entry("glm-4.6", "GLM 4.6"), entry("qwen3-coder", "Qwen3 Coder"), entry("minimax-m2", "MiniMax M2")],
    },
  };
}

function freeModels(): ModelList {
  const entry = (model: string, label: string) => ({ model, label, efforts: [], defaultEffort: null, newest: false });
  return {
    harness: "opencode", from: "the vendor", note: null,
    models: [entry("big-pickle", "Big Pickle"), entry("deepseek-v4.1-flash-free", "DeepSeek V4.1 Flash Free"), entry("mimo-v2.6-flash-free", "MiMo-V2.6-Flash Free"), entry("nemotron-3.5-lightning-free", "Nemotron 3.5 Lightning Free")],
  };
}

function sampleModels(): Record<Exclude<Harness, "opencode">, ModelList> {
  return {
    "claude code": {
      harness: "claude code", from: "the driver", note: "The vendor gives no list of models for this sign-in; these are the models the engine knows.",
      models: [
        { model: null, label: "Claude Code's own choice", efforts: CLAUDE_EFFORTS, defaultEffort: null, newest: false },
        { model: "opus", label: "Opus", efforts: CLAUDE_EFFORTS, defaultEffort: "high", newest: true },
        { model: "sonnet", label: "Sonnet", efforts: CLAUDE_EFFORTS, defaultEffort: "medium", newest: true },
        { model: "haiku", label: "Haiku", efforts: [], defaultEffort: null, newest: true },
      ],
    },
    codex: {
      harness: "codex", from: "the vendor", note: null,
      models: [
        { model: null, label: "Codex's own choice", efforts: ["none", "minimal", "low", "medium", "high", "xhigh", "max", "ultra"], defaultEffort: null, newest: false },
        { model: "gpt-6.2-codex", label: "GPT-6.2 Codex", efforts: ["low", "medium", "high", "xhigh"], defaultEffort: "medium", newest: false },
        { model: "gpt-6.2-codex-mini", label: "GPT-6.2 Codex Mini", efforts: ["low", "medium", "high"], defaultEffort: "medium", newest: false },
      ],
    },
  };
}

type Answer = [number, unknown];
const invalid = (error: string): Answer => [422, { error, kind: "invalid" }];

const ADVANCED = {
  "claude code": { model: ["env", "ANTHROPIC_BASE_URL"], keyed: false, shielding: ["permissions.*", "hooks.*", "mcpServers.*", "env.ANTHROPIC_BASE_URL", "autoMemoryEnabled"] },
  codex: { model: ["openai_base_url"], keyed: true, shielding: ["features.*", "tools.*", "mcp_servers.*", "web_search", "openai_base_url", "memories.*"] },
  opencode: { model: ["baseURL"], keyed: false, shielding: ["mcp", "permissions", "policies", "websearch", "plugin", "plugins", "providers", "agents", "tools"] },
} as const;
const CREDENTIAL = /(?:key|token|password|authorization|headers?|helper)$|secret|credential/i;
type Settings = Record<string, unknown>;
const isObject = (v: unknown): v is Settings => v !== null && typeof v === "object" && !Array.isArray(v);
function leavesOf(harness: keyof typeof ADVANCED, settings: Settings): string[][] {
  const out: string[][] = [];
  const walk = (at: string[], v: unknown) => {
    const inner = Array.isArray(v) ? v.map((x, i) => [String(i), x] as const) : isObject(v) ? Object.entries(v) : [];
    if (inner.length) for (const [k, x] of inner) walk([...at, k], x);
    else out.push(at);
  };
  for (const [k, v] of Object.entries(settings)) walk(ADVANCED[harness].keyed ? k.split(".") : [k], v);
  return out;
}
function modelOf(harness: keyof typeof ADVANCED, settings: Settings): unknown {
  const [first, second] = ADVANCED[harness].model as readonly string[];
  return second === undefined ? settings[first!] : isObject(settings[first!]) ? (settings[first!] as Settings)[second] : undefined;
}
function shieldingOf(harness: keyof typeof ADVANCED, settings: Settings): string[] {
  const entries = ADVANCED[harness].shielding.map((e) => e.split("."));
  const names = new Set<string>();
  for (const path of leavesOf(harness, settings)) {
    const entry = entries.find((e) => e.every((x, i) => i >= path.length || x === "*" || x === path[i]));
    if (entry) names.add(path.slice(0, entry.length).join("."));
  }
  return [...names];
}
const HARNESSES: Harness[] = ["claude code", "codex", "opencode"];

export function memoryAssistants({ emit, tasks, conversations, signIns }: {
  emit: (type: string, data: Record<string, unknown>) => void;
  tasks: () => { name: string; kind: TaskKind }[];
  conversations: () => Harness[];
  signIns: () => HarnessSignInStatus[];
}) {
  const state = { harness: null as Harness | null, cannotRun: "wait" as "wait" | "switch", switchTo: null as Harness | null, changedAt: null as number | null };
  const choices: Record<Harness, Choice> = {
    "claude code": { model: null, effort: null, typed: false }, codex: { model: null, effort: null, typed: false }, opencode: { model: null, effort: null, typed: false },
  };
  const limits = new Map<Harness, number | null>();
  const notHere = new Set<Harness>();
  const pins = new Map<string, Assistant>();
  const lists = sampleModels();
  const providers = providerModels();
  const free = freeModels();
  const key = { refused: false };
  const advanced = new Map<keyof typeof ADVANCED, Settings>();
  const set: { command: string; input: Record<string, unknown> }[] = [];

  const startsHarness = (kind: TaskKind) => kind !== "fixed run";
  const out = (a: AssistantIn): Assistant => ({ harness: a.harness, model: a.model ?? null, effort: a.effort ?? null, typed: a.typed === true && a.model !== undefined });
  const misfit = (a: AssistantIn): string | undefined => {
    if (!HARNESSES.includes(a.harness)) return "harness must be one of: claude code, codex, opencode.";
    // OpenRouter's free models (`<author>/<slug>:free`) are models of their own; any other variant after a colon is not.
    if (a.harness === "opencode") return a.model?.includes(":") && !/^[^:/]+\/[^:]+:free$/.test(a.model) ? `OpenCode runs a model by its own name, without a variant after a colon: not ${JSON.stringify(a.model)}` : undefined;
    if (a.typed) return undefined;
    const name = NAMES[a.harness];
    const entry = lists[a.harness].models.find((m) => m.model === (a.model ?? null));
    if (!entry) return `${name} has no model ${JSON.stringify(a.model)} in its list: choose one from the list, or type it by hand.`;
    if (a.effort === undefined || entry.efforts.includes(a.effort)) return undefined;
    const takes = entry.efforts.length ? `takes the efforts ${entry.efforts.join(", ")}` : "takes no effort";
    return `${a.model === undefined ? `${name}'s own choice of model` : `The model ${JSON.stringify(a.model)} of ${name}`} ${takes}; not ${JSON.stringify(a.effort)}.`;
  };
  const goingTo = (h: Harness) => tasks().filter((t) => startsHarness(t.kind) && (pins.has(t.name) ? pins.get(t.name)!.harness === h : state.harness === h)).length;
  const canRunOf = (h: Harness): CanRun => {
    const signIn = signIns().find((s) => s.harness === h)?.state ?? "none";
    const why: CannotRunWhy | null = notHere.has(h) ? NOT_HERE : signIn === "none" && h !== "opencode" ? "harness not signed in" : signIn === "refused" && !(h === "opencode" && advanced.get("opencode")?.baseURL) ? "harness sign-in refused" : limits.has(h) ? "waits for limit" : null;
    const held = why === null ? 0 : goingTo(h);
    return { canRun: why === null, why, until: why === "waits for limit" ? limits.get(h) ?? null : null, held };
  };
  const withChoice = (h: Harness): Assistant => ({ harness: h, ...choices[h] });
  const otherOf = (): Assistant | null => {
    if (!state.harness || canRunOf(state.harness).canRun) return null;
    const could = [state.switchTo, ...HARNESSES].find((h) => h && h !== state.harness && canRunOf(h).canRun);
    return could ? withChoice(could) : null;
  };
  const get = (): DefaultAssistant => {
    const conversationsOn: Record<Harness, number> = { "claude code": 0, codex: 0, opencode: 0 };
    for (const h of conversations()) conversationsOn[h]++;
    const now = state.harness ? canRunOf(state.harness) : { canRun: null, why: null, until: null, held: 0 };
    return {
      harness: state.harness, cannotRun: state.cannotRun, switchTo: state.switchTo, changedAt: state.changedAt,
      following: { tasks: tasks().filter((t) => startsHarness(t.kind) && !pins.has(t.name)).length, conversations: conversationsOn },
      ...now, other: otherOf(),
      harnesses: Object.fromEntries(HARNESSES.map((h) => [h, { ...choices[h], ...canRunOf(h) }])),
    };
  };
  const setDefault = (harness: Harness | null, cannotRun: "wait" | "switch" = "wait", switchTo: Harness | null = null) => {
    Object.assign(state, { harness, cannotRun, switchTo, changedAt: Date.now() });
    if (harness) emit("default changed", { harness });
  };
  const startsOn = (): Harness | null => {
    const d = get();
    return d.other && d.cannotRun === "switch" && d.other.harness === d.switchTo ? d.other.harness : d.harness;
  };
  const openCode = () => signIns().find((s) => s.harness === "opencode")!;
  const told = (h: Harness) => {
    const now = canRunOf(h);
    emit("can run changed", { harness: h, canRun: now.canRun, why: now.why, until: now.until });
  };

  return {
    state,
    choices,
    limits,
    pins,
    lists,
    providers,
    free,
    advanced,
    set,
    startsOn,
    setDefault,
    choose: (h: Harness, choice: Partial<Choice>) => void Object.assign(choices[h], { model: null, effort: null, typed: false, ...choice }),
    limit(h: Harness, until: number | null | undefined) {
      if (until === undefined) limits.delete(h);
      else limits.set(h, until);
      const now = canRunOf(h);
      emit("can run changed", { harness: h, canRun: now.canRun, why: now.why, until: now.until });
    },
    told,
    notHere(h: Harness, missing: boolean) {
      if (missing) notHere.add(h);
      else notHere.delete(h);
      told(h);
    },
    refuseKey() {
      Object.assign(openCode(), { state: "refused", refusedAt: Date.now() });
      told("opencode");
    },
    pinOf: (name: string) => pins.get(name) ?? null,
    handle(command: string, input: Record<string, any>): Answer | undefined {
      switch (command) {
        case "default.get": return [200, get()];
        case "default.set": {
          const { harness, cannotRun = "wait", switchTo } = input as { harness?: Harness; cannotRun?: "wait" | "switch"; switchTo?: Harness };
          if (!harness || !HARNESSES.includes(harness)) return invalid("Name the harness (harness): claude code, codex or opencode.");
          if (cannotRun === "switch" && !switchTo) return invalid("Name the harness to switch to (switchTo).");
          if (cannotRun === "wait" && switchTo) return invalid('A harness to switch to is named only with "cannotRun": "switch".');
          if (switchTo === harness) return invalid("The harness to switch to must be another one than the default.");
          set.push({ command, input });
          setDefault(harness, cannotRun, switchTo ?? null);
          return [200, get()];
        }
        case "harness.choose": {
          const wrong = misfit(input as AssistantIn);
          if (wrong) return invalid(wrong);
          set.push({ command, input });
          const chosen = out({ ...(input as AssistantIn), ...(input.harness === "opencode" ? { typed: true } : {}) });
          choices[chosen.harness] = { model: chosen.model, effort: chosen.effort, typed: chosen.typed };
          emit("choice changed", { harness: chosen.harness });
          return [200, chosen];
        }
        case "sign-in.take": {
          if (input.harness === "claude code" || input.harness === "codex") {
            const given = (input.signIn ?? {}) as Record<string, unknown>;
            const key = input.harness === "claude code" ? given.primaryApiKey : given.auth_mode === "apikey" ? given.OPENAI_API_KEY : undefined;
            if (typeof key !== "string" || !key) return invalid(`That is not a sign-in of ${NAMES[input.harness as Harness]}.`);
            const provider = input.harness === "claude code" ? "anthropic" : "openai";
            set.push({ command, input: { harness: input.harness, signIn: { key: "(given)" } } });
            Object.assign(signIns().find((s) => s.harness === input.harness)!, { state: "present", kind: "key", provider, goodUntil: null, renewedAt: Date.now(), refusedAt: null });
            told(input.harness);
            return [200, { harness: input.harness, kind: "key", provider }];
          }
          if (input.harness !== "opencode") return undefined;
          const given = input.signIn as { provider?: unknown; key?: unknown } | undefined;
          if (typeof given?.key !== "string" || !given.key) return invalid('That is not a sign-in of OpenCode: it needs { "provider": "openrouter" or "go", "key": "<the key>" }: a key for OpenRouter or for OpenCode Go.');
          if (typeof given.provider !== "string" || !(given.provider in KEY_PROVIDERS)) {
            return invalid(`OpenCode takes a key for OpenRouter or OpenCode Go, not for ${JSON.stringify(given.provider)}: give { "provider": "openrouter" or "go", "key": "<the key>" }.`);
          }
          const provider = given.provider as KeyProvider;
          key.refused = REFUSED_KEY.test(given.key);
          set.push({ command, input: { harness: "opencode", signIn: { provider } } });
          Object.assign(openCode(), { state: "present", kind: "key", provider, goodUntil: null, renewedAt: null, refusedAt: null });
          told("opencode");
          return [200, { harness: "opencode", kind: "key", provider }];
        }
        case "sign-in.remove": {
          if (input.harness === "claude code" || input.harness === "codex") {
            const s = signIns().find((x) => x.harness === input.harness)!;
            if (s.kind !== "key") return [409, { error: `${NAMES[input.harness as Harness]}'s subscription is not removed this way: take in another in its place.`, kind: "refused" }];
            set.push({ command, input });
            Object.assign(s, { state: "none", kind: null, provider: null, goodUntil: null, renewedAt: null, refusedAt: null });
            told(input.harness);
            return [200, { harness: input.harness }];
          }
          if (input.harness !== "opencode") return undefined;
          if (openCode().state === "none") return [404, { error: "OpenCode has no sign-in to remove.", kind: "not found" }];
          set.push({ command, input });
          Object.assign(openCode(), { state: "none", kind: null, provider: null, goodUntil: null, renewedAt: null, refusedAt: null });
          told("opencode");
          return [200, { harness: "opencode" }];
        }
        case "models.list": {
          if (input.harness === "opencode") {
            const s = openCode();
            if (s.state === "none" || !s.provider) return [200, free];
            const name = KEY_PROVIDERS[s.provider as KeyProvider];
            const refused = key.refused && s.kind === "key";
            if (refused && s.state !== "refused") (Object.assign(s, { state: "refused", refusedAt: Date.now() }), told("opencode"));
            if (refused) return [200, { harness: "opencode", from: "the driver", note: `${name}'s list of models could not be read (its address answered HTTP 401): type a model's own name.`, models: [] }];
            return [200, providers[s.provider as KeyProvider]];
          }
          const list = lists[input.harness as Exclude<Harness, "opencode">];
          return list ? [200, list] : invalid("harness must be one of: claude code, codex, opencode.");
        }
        case "settings.get":
          return [200, { settings: HARNESSES.map((h) => {
            const given = advanced.get(h);
            if (!given) return { harness: h, settings: null, model: null, shielding: [] };
            const model = modelOf(h, given);
            return { harness: h, settings: given, model: typeof model === "string" ? model.replace(/\/$/, "") : null, shielding: shieldingOf(h, given) };
          }) }];
        case "settings.take": {
          const h = input.harness as Harness;
          if (!HARNESSES.includes(h)) return invalid("harness must be one of: claude code, codex, opencode.");
          const given = input.settings;
          if (!isObject(given)) return [422, { code: "settings invalid", detail: "Settings are one JSON object.", kind: "invalid" }];
          const signed = leavesOf(h, given).find((path) => path.some((p) => CREDENTIAL.test(p)));
          const why = (detail: string): Answer => [422, { code: "settings invalid", detail, kind: "invalid" }];
          if (signed) return why(`The setting ${signed.join(".")} would give the agent VM a sign-in: sign ${NAMES[h]} in with sign-in take instead.`);
          const model = modelOf(h, given);
          let fits = false;
          try {
            const url = typeof model === "string" ? new URL(model) : undefined;
            const home = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+|[a-z0-9-]+\.local)$/i;
            fits = url !== undefined && (url.protocol === "https:" || (url.protocol === "http:" && home.test(url.hostname)));
          } catch {
            fits = false;
          }
          if (model !== undefined && !fits) return why(`The setting ${ADVANCED[h].model.join(".")} is no model address: it needs an https address, or an http one at home.`);
          advanced.set(h, structuredClone(given));
          set.push({ command, input });
          return [200, { harness: h, model: typeof model === "string" ? model.replace(/\/$/, "") : null, shielding: shieldingOf(h, given) }];
        }
        case "task.pin": {
          const task = tasks().find((t) => t.name === input.name);
          if (!task) return [404, { code: "no such task", task: input.name, kind: "not found" }];
          if (!startsHarness(task.kind)) return [409, { error: `The task ${JSON.stringify(task.name)} is a fixed run: it starts no assistant, so it has none to pin.`, kind: "refused" }];
          if (input.pin === null) {
            pins.delete(task.name);
            set.push({ command, input });
            return [200, { name: task.name, pin: null }];
          }
          const wrong = misfit(input.pin);
          if (wrong) return invalid(wrong);
          pins.set(task.name, out(input.pin.harness === "opencode" ? { ...input.pin, typed: true } : input.pin));
          set.push({ command, input });
          return [200, { name: task.name, pin: pins.get(task.name) }];
        }
      }
      return undefined;
    },
  };
}
