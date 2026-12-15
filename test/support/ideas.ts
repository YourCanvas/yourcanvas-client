import { IDEA_READS, OPEN_PACKAGES, SCHOOL_HOLIDAYS_PACKAGE, SCHOOL_HOLIDAYS_READ, switchOnOwn } from "../../src/page/demo/reads.ts";
import type { StandInFrontDoor } from "../stand-ins/front-door.ts";

const ALL = ["weather", "feeds", "places", "gmail", "reddit", "x"];

export function withIdeas(d: StandInFrontDoor, { accounts = true, signedIn = true, added = ALL } = {}) {
  const e = d.engine;
  e.packages.push(...[...OPEN_PACKAGES, SCHOOL_HOLIDAYS_PACKAGE].filter((p) => added.includes(p.id)).map((p) => ({ ...p, settings: p.settings ?? {} })));
  for (const [id, name] of [["gmail", "Gmail"], ["reddit", "Reddit"], ["x", "X"]] as const) {
    if (added.includes(id)) e.packages.push({ id, name, kind: "signed-in", category: id === "gmail" ? "mail" : "social", settings: { type: "object", properties: {} }, operations: [] });
  }
  if (added.includes("school-holidays")) e.catalogue.sources.push({ pkg: SCHOOL_HOLIDAYS_PACKAGE, reads: [SCHOOL_HOLIDAYS_READ] });
  e.operations.push(...[...IDEA_READS, SCHOOL_HOLIDAYS_READ].filter((o) => added.includes(o.source)).map((o) => ({ ...o, on: [] as string[], test: {} })));
  if (accounts) {
    const at = new Date(Date.now() - 3_600_000).toISOString();
    for (const [id, source, name] of [["acc-gmail", "gmail", "anna@gmail.com"], ["acc-reddit", "reddit", "u/annadv"], ["acc-x", "x", "@annadv"]] as const) {
      if (!added.includes(source)) continue;
      e.accounts.push({ id, source, name, settings: {}, addedAt: "2026-11-20T09:00:00.000Z",
        session: signedIn ? { state: "signed-in", since: at, evidence: { kind: "sign-in", at } } : { state: "never-signed-in", since: "2026-11-20T09:00:00.000Z" } });
      switchOnOwn(e.operations as never, { id, source });
    }
  }
  return d.canvases.canvas({ name: "Morning", wall: { photo: "denali" } });
}
