import type { Account, Operation, Package, Versions } from "@yourcanvas/protocol/contracts/connection-engine";
import type { CatalogueSource } from "./reads.ts";

export const GMAIL_VERSIONS: Versions = {
  browser: { about: "Your normal sign-in. Does everything.", limits: "Slower. Opens Gmail’s pages for each read." },
  mcp: {
    about: "Google’s own server. Much faster reads.", limits: "5,000 requests a day.", needs: "own-app",
    help: "https://developers.google.com/workspace/guides/configure-mcp-servers", url: "https://gmailmcp.googleapis.com/mcp/v1",
    scopes: ["gmail.readonly", "gmail.compose"], claim: "email",
  },
};

const BROWSER_ONLY = new Set(["send-reply", "archive", "label"]);

export function twoVersions(packages: Package[], accounts: Account[], operations: Operation[], catalogue: CatalogueSource[]): void {
  const gmail = packages.find((p) => p.id === "gmail")!;
  const action = (id: string, title: string, description: string): Operation =>
    ({ source: "gmail", id, title, description, effect: "action", digest: `gmail-${id}`.padEnd(64, "0"), input: { type: "object" }, output: { type: "object" }, on: [], free: [], last: {} });
  operations.push(action("draft", "Write a draft", "Writes a draft in your account. Nothing is sent."),
    action("archive", "Archive a mail", "Takes a mail out of your inbox."), action("label", "Label a mail", "Puts a label on a mail."));
  gmail.operations = [...gmail.operations, "draft", "archive", "label"];
  gmail.versions = GMAIL_VERSIONS;
  for (const o of operations) if (o.source === "gmail") o.versions = BROWSER_ONLY.has(o.id) ? ["browser"] : ["browser", "mcp"];
  for (const a of accounts) if (a.source === "gmail") a.version = a.id === "acc-gmail" ? "mcp" : "browser";
  const entry = catalogue.find((c) => c.pkg.id === "gmail")!;
  entry.pkg = { ...entry.pkg, versions: GMAIL_VERSIONS };
  entry.reads = operations.filter((o) => o.source === "gmail").map((o) => ({ ...o }));
}
