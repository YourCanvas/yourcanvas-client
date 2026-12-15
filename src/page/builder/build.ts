import type { Placement } from "@yourcanvas/protocol/contracts/assistant-engine";
import { canvasCommands } from "../../lib/canvases.ts";
import type { Client } from "../../lib/client.ts";
import { FrontDoorError } from "../../lib/errors.ts";
import type { Flow, ListStep, Proposal, Step, Task } from "../../lib/types.ts";
import { listStepWords } from "../list-words.ts";
import { resolveSettings, type TaskSetting } from "@yourcanvas/protocol/widget/settings";
import type { Names } from "../conversation.ts";
import { everyWords } from "../ideas/words.ts";
import type { Lang } from "../intro/language.ts";
import { BUILD_WORDS } from "./words.ts";

export const withTile = (p: Proposal) => p.change === "new" && ((p.tile !== null && p.tile !== undefined) || !!p.options?.length) && p.task !== undefined && p.widget == null;

interface Plan {
  steps: { text: string; action: boolean }[];
  then?: string;
  refresh: string;
  sources: string;
  every?: string;
  ai: boolean;
}

export function planOf(task: Task, names: Names, lang: Lang): Plan {
  const w = BUILD_WORDS[lang];
  const all = resolveSettings((task.what as { steps?: Array<Step | ListStep> }).steps ?? [], (task as { settings?: Record<string, TaskSetting> }).settings);
  const steps = all.filter((s): s is Step => !Object.hasOwn(s, "list"));
  const accountOf = (id: string) => names.accounts.find((a) => a.id === id);
  const packageOf = (source: string | undefined) => names.packages.find((p) => p.id === source);
  const lines = all.map((s) => {
    if (!("account" in s)) {
      const { what, how } = listStepWords(s, all, lang);
      return { text: `${what}. ${how}`, action: false };
    }
    const account = accountOf(s.account);
    const op = names.operations.find((o) => o.id === s.operation && (!account || o.source === account.source));
    const pkg = packageOf(account?.source);
    const where = account ? (pkg?.kind === "open" ? pkg.name : account.name) : s.account;
    const action = op?.effect === "action";
    return { text: w.onAccount(op?.title ?? s.operation, where) + (action ? `: ${w.asksEach}` : ""), action };
  });
  const ai = task.kind !== "fixed run";
  const every = task.when === "by hand" ? undefined : everyWords(task.when.rrule, lang);
  const sourceNames = [...new Set(steps.map((s) => accountOf(s.account)?.source).filter((s): s is string => !!s).map((s) => packageOf(s)?.name ?? s))];
  const and = lang === "nl" ? " en " : " and ";
  return {
    steps: lines,
    then: task.kind === "one question" ? w.ask : task.kind === "agent run" ? w.agent : undefined,
    refresh: every ? w.refreshes(every, ai) : w.byHand(ai),
    sources: sourceNames.length > 1 ? `${sourceNames.slice(0, -1).join(", ")}${and}${sourceNames.at(-1)}` : sourceNames[0] ?? "",
    every,
    ai,
  };
}

export async function accept(client: Client, p: Proposal, to: { canvases: number[]; look: string; flows: Flow[]; option?: number }) {
  const yes = await client.assistant<{ id: number; name: string; tile: number; placements: Placement[]; tried: number | null }>("proposal.yes", {
    id: p.id, ...(to.flows.length ? { flows: to.flows } : {}), canvases: to.canvases, ...(to.option === undefined ? {} : { option: to.option }),
  });
  const placement = yes.placements[0]!.id;
  if (to.look !== "standard") for (const one of yes.placements) await canvasCommands(client).stylePlacement(one.id, to.look);
  const made = { ...yes, placement };
  return made;
}

export async function save(client: Client, p: Proposal, flows: Flow[]) {
  return client.assistant<{ id: number; name: string; tile: number }>("proposal.yes", { id: p.id, ...(flows.length ? { flows } : {}), canvases: [] });
}

export async function acceptText(client: Client, p: Proposal, flows: Flow[]) {
  const yes = await client.assistant<{ name: string; tried: number | null }>("proposal.yes", { id: p.id, ...(flows.length ? { flows } : {}) });
  return yes;
}

export async function takeBack(client: Client, made: { tile: number; task: string }, pause = 500) {
  for (let i = 0; ; i++) {
    try {
      return await canvasCommands(client).removeTile(made.tile);
    } catch (error) {
      const running = error instanceof FrontDoorError && error.coded?.code === "task running";
      if (!running || i * pause >= 120_000) throw error;
      await new Promise((r) => setTimeout(r, pause));
    }
  }
}

const FIRST: Record<"personal" | "business", string[]> = {
  personal: ["weather", "feeds", "gmail", "reddit", "x", "exchange-rates"],
  business: ["exchange-rates", "gmail", "feeds", "x", "reddit", "weather"],
};

export function chipsFor(names: Pick<Names, "accounts" | "packages">, lang: Lang, purpose?: "personal" | "business" | "both" | null): string[] {
  const chips = BUILD_WORDS[lang].chips;
  const usable = (source: string) => names.packages.some((p) => p.id === source && (p.kind === "open" || names.accounts.some((a) => a.source === source)));
  const order = purpose === "personal" || purpose === "business" ? FIRST[purpose] : Object.keys(chips);
  return order.filter(usable).slice(0, 3).map((k) => chips[k]!);
}
