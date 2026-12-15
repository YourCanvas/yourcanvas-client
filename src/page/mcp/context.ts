import type { McpServer } from "@yourcanvas/protocol/contracts/connection-engine";
import type { McpHostRecord } from "../../lib/types.ts";

export const needsWorkspace = (s: McpServer): boolean =>
  s.problem === null && s.context !== undefined && s.context.chosen === undefined;

export const showsWorkspace = (s: McpServer): boolean =>
  s.context !== undefined && (s.context.choices.length !== 1 || s.context.chosen === undefined);

export function serverLabel(s: Pick<McpServer, "name">, record: McpHostRecord | undefined, gallery: { name: string } | undefined): { title: string; email?: string } {
  const email = record?.signIn?.email ?? (gallery && s.name !== gallery.name && s.name.includes("@") ? s.name : undefined);
  const title = gallery && email && s.name.toLowerCase() === email.toLowerCase() ? gallery.name : s.name;
  return { title, ...(email ? { email } : {}) };
}
