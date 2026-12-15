import type { Task } from "../../lib/types.ts";
import type { Lang } from "../intro/language.ts";
import { useRead } from "../live.tsx";
import { type Instructions, type MemoryList, personalLine, runKind } from "./memory.ts";
import { memoryWords } from "./words.ts";

export const useMemory = () => useRead((c) => c.assistant<MemoryList>("memory.list"), [], ["memory"]);
export const useInstructions = () => useRead((c) => c.assistant<Instructions>("instructions.get"), [], ["memory"]);

export function usePersonalLine(task: Pick<Task, "kind" | "personal"> | undefined, lang: Lang): string | undefined {
  const own = !!task?.personal && runKind(task) !== undefined;
  const uses = useRead((c) => (own ? c.assistant<Instructions>("instructions.get").then((r) => r.uses) : Promise.resolve(undefined)), [own], ["memory"]).data;
  return task && personalLine(memoryWords(lang), task, uses);
}
