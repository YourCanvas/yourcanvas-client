import type { CatalogueEntry } from "@yourcanvas/protocol/contracts/connection-engine";
import type { SourceProposal } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { SourceFacts } from "../../lib/types.ts";

type Answer = [number, unknown];
const refused = (error: string): Answer => [409, { error, kind: "refused" }];

export function memorySourceProposals({ catalogue, emit, start = [], imported = () => undefined }: {
  catalogue: () => CatalogueEntry[];
  imported?: (source: string) => string | undefined;
  emit: (type: "source proposal made" | "source proposal settled", data: Record<string, unknown>) => void;
  start?: Omit<SourceProposal, "facts">[];
}) {
  const all: Omit<SourceProposal, "facts">[] = start.map((p) => ({ ...p }));
  const asked: { command: string; id: number }[] = [];
  const written = new Map<number, { file: string; facts: SourceFacts }>();
  const factsOf = (source: string, id?: number): SourceFacts | null => {
    if (id !== undefined && written.has(id)) return written.get(id)!.facts;
    const e = catalogue().find((x) => x.id === source);
    return e ? { id: e.id, name: e.name, kind: e.kind, ...(e.countries ? { countries: e.countries } : {}), signIn: e.kind !== "open",
      operations: e.operations.map((o) => ({ title: o.title, effect: o.effect, ...(o.sends ? { sends: o.sends } : {}) })) } : null;
  };
  const settle = (p: Omit<SourceProposal, "facts">, state: "added" | "declined") => {
    Object.assign(p, { state, settledAt: Date.now() });
    emit("source proposal settled", { proposal: p.id, source: p.source, state });
  };
  const isAdded = (source: string) => catalogue().some((e) => e.id === source && e.added);
  const live = () => {
    for (const p of all) if (p.state === "waiting" && !p.written && isAdded(p.source)) settle(p, "added");
  };
  const shown = (p: Omit<SourceProposal, "facts">): SourceProposal => ({ ...p, facts: factsOf(p.source, p.id) });
  return {
    all,
    asked,
    propose(source: string, why: string, from: SourceProposal["from"]): number {
      const id = Math.max(0, ...all.map((p) => p.id)) + 1;
      all.push({ id, source, why, state: "waiting", from, at: Date.now(), settledAt: null });
      emit("source proposal made", { proposal: id, source, from });
      return id;
    },
    proposeWritten(file: string, facts: SourceFacts, why: string, from: SourceProposal["from"]): number {
      const id = Math.max(0, ...all.map((p) => p.id)) + 1;
      all.push({ id, source: facts.id, why, written: true, state: "waiting", from, at: Date.now(), settledAt: null });
      written.set(id, { file, facts });
      emit("source proposal made", { proposal: id, source: facts.id, from });
      return id;
    },
    now(id: number): { now?: { state: SourceProposal["state"]; source: SourceFacts | null } } {
      live();
      const p = all.find((x) => x.id === id);
      return p ? { now: { state: p.state, source: factsOf(p.source, p.id) } } : {};
    },
    handle(command: string, input: Record<string, any>): Answer | undefined {
      if (!command.startsWith("source-proposal.")) return undefined;
      if (command === "source-proposal.list") {
        live();
        return [200, { proposals: all.filter((p) => p.state === "waiting").map(shown) }];
      }
      const p = all.find((x) => x.id === input.id);
      asked.push({ command, id: input.id });
      if (!p) return [404, { error: `There is no source proposal ${input.id}.`, kind: "not found" }];
      if (command === "source-proposal.file") {
        const given = written.get(p.id);
        return given ? [200, { file: given.file }] : refused(`Source proposal ${p.id} is a source from the list: it has no file.`);
      }
      if (command === "source-proposal.added" && p.written) {
        if (p.state === "declined") return refused(`Source proposal ${p.id} was declined: the assistant may propose the source again.`);
        if (p.state === "waiting") {
          if (imported(p.source) !== written.get(p.id)!.file) return refused(`The connection engine does not have this copy of ${p.source} imported: import it there first, then say so again.`);
          settle(p, "added");
        }
        return [200, shown(p)];
      }
      if (command === "source-proposal.added") {
        if (p.state === "declined") return refused(`Source proposal ${p.id} was declined: the assistant may propose the source again.`);
        if (p.state === "waiting") {
          if (!isAdded(p.source)) return refused(`The connection engine does not list the source ${p.source} as added: add it there first, then say so again.`);
          settle(p, "added");
        }
        return [200, shown(p)];
      }
      if (command === "source-proposal.no") {
        if (p.state === "added") return refused(`Source proposal ${p.id} was added already: remove the source on the Sources screen.`);
        if (p.state === "waiting") settle(p, "declined");
        return [200, shown(p)];
      }
      return undefined;
    },
  };
}
