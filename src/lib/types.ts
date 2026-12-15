import type { Action as RunAction, AskedWidget, Assistant, Choice, Conversation, Harness, InstructionsLine, Kind as TaskKind, Last, MemoryChange, MemoryProposalState, Part, Paused, Provider, Running, SignInVm, SourceProposal, SwitchReason, Waiting } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { Personal } from "@yourcanvas/protocol/memory";
import type { Coded, Outcome } from "@yourcanvas/protocol/codes";

export type CannotRunWhy = "not prepared" | "harness not signed in" | "harness sign-in refused" | "no model" | "waits for limit";
import type { DrawnTile, Size, TileGiven } from "./canvases.ts";

export type EngineRunState = "starting" | "running" | "waiting to restart" | "stopping" | "stopped";

export interface EngineState {
  state: EngineRunState;
  since: string;
  restarts: number;
  lastExit: string | null;
  health: { version?: string; startedAt?: string | number; store?: string } | null;
}

export interface HomeAddresses {
  network: boolean;
  canEdit: boolean;
  addresses: string[];
  extra: string[];
  unavailable?: string[];
  suggestions: string[];
  port: number;
}

export interface SupervisorState {
  supervisor: {
    version: string; startedAt: string; newer?: string; urgent?: boolean;
    update?: { version: string; stage: "fetch" | "switch"; failed?: string; wentBack?: boolean; download?: number; fetched?: number };
    previous?: { version: string; madeAt: string; until: string }; checking?: boolean; restoredFrom?: string;
    waiting?: { for: "restart" | "update" | "go back" | "encryption"; tasks: number };
  };
  frontDoor: { address: string; addresses?: string[]; certificate: string | null; connect: { address: string; keys: string[] } | null };
  engineMachine: { kind: string };
  connectionEngine: EngineState;
  assistantEngine: EngineState;
  lock: Lock;
  remembered: string[];
  thisMachine?: boolean;
}

export type Lock = "off" | "locked" | "unlocked";

export interface Device {
  id: string;
  name: string;
  fingerprint: string;
  pairedAt: string;
  addedBy: string;
  revokedAt: string | null;
  revokedBy: string | null;
}

export interface DeviceList {
  devices: Device[];
  resetAt: string | null;
  keysChanged: { at: string; reason: string } | null;
}

export type Conversion =
  | { type: "preparing" | "turning off" }
  | { type: "converting"; file: string; of: "supervisor" | "assistant engine"; number: number; total: number };

export type HarnessSignIn = SignInVm;

export const CATEGORIES = ["social", "mail", "news", "weather", "money", "home", "government", "tools", "work", "media", "travel", "shopping", "sport"] as const;
export type Category = (typeof CATEGORIES)[number];

export interface GalleryAnswer {
  fetchedAt: string | null;
  problem: Coded | null;
  index: unknown;
}

export interface GalleryLikes {
  likes: Record<string, number>;
  mine: string[] | null;
  problem: Coded | null;
}

export const REPORT_REASONS = ["shows-what-it-should-not", "not-what-it-says", "spam-or-misleading", "reads-too-much"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export interface YourcanvasAccount {
  state: "signed out" | "waiting for you" | "signed in" | "declined" | "expired";
  site: string;
  link: string | null;
  code: string | null;
  endsAt: string | null;
  name: string | null;
  email: string | null;
  reason: Coded | null;
}

export interface ConnectView {
  state: "off" | "setting up" | "on";
  address: string | null;
  certificateEnds: string | null;
  reason: Coded | null;
}

export interface SavedLogin {
  account: string;
  savedAt: string;
}

export interface McpSignIn {
  issuer: string;
  client: "own" | "document" | "registered";
  signedIn: boolean;
  expiresAt?: string;
  email?: string;
  signedInAt: string;
}

export interface McpHostRecord {
  account: string;
  url: string;
  key: boolean;
  home: boolean;
  signIn?: McpSignIn;
  savedAt: string;
}

export interface McpHost {
  servers: McpHostRecord[];
  clients: McpOwnClient[];
}

export interface McpOwnClient { issuer: string; clientId: string; secret: boolean; servers: string[]; savedAt: string }

export interface McpDiscovered {
  url: string;
  issuer: string;
  client: "own" | "own elsewhere" | "document" | "registered" | "needed";
  scopes: string[];
  servers?: string[];
}

export interface McpSignInMore { claim?: boolean; name?: string; scopes?: string[]; authorize?: Record<string, string> }

export interface McpSignInStarted {
  account: string;
  issuer: string;
  authorize: string;
  until: string;
}

export interface NewAccount {
  source: string;
  settings: Record<string, unknown>;
}

export interface CanRun {
  canRun: boolean;
  why: CannotRunWhy | null;
  until: number | null;
  held: number;
}

export interface DefaultAssistant {
  harness: Harness | null;
  cannotRun: "wait" | "switch";
  switchTo: Harness | null;
  changedAt: number | null;
  following: {
    tasks: number;
    conversations: Partial<Record<Harness, number>>;
  };
  canRun: boolean | null;
  why: CannotRunWhy | null;
  until: number | null;
  held: number;
  other: Assistant | null;
  harnesses: Partial<Record<Harness, Choice & CanRun>>;
}

export interface ModelEntry {
  model: string | null;
  label: string;
  efforts: string[];
  defaultEffort: string | null;
  newest: boolean;
}

export interface ModelList {
  harness: Harness;
  from: "the vendor" | "the driver";
  note: string | null;
  models: ModelEntry[];
}
export type When = "by hand" | { rrule: string; timeZone: string };

export interface Task {
  name: string;
  kind: TaskKind;
  what: Record<string, unknown>;
  accounts: string[];
  when: When;
  check?: Record<string, unknown>;
  limits?: { turns?: number; seconds?: number; harnessRunsPerDay?: number | "off" };
  on?: boolean;
  settings?: Record<string, TaskSetting>;
  personal?: Personal;
}

export interface StepEachFrom {
  $from: string;
  items: string;
  limit: number;
  where?: { field: string; equals?: unknown; contains?: string; above?: number; below?: number };
  orderBy?: { field: string; dir: "asc" | "desc" };
}
export interface StepEachSetting {
  $setting: string;
  limit: number;
}
export type StepEach = StepEachFrom | StepEachSetting;

export type { Part };
export type { Condition } from "@yourcanvas/protocol/widget/values";
export type { ListStep } from "@yourcanvas/protocol/widget/tasks";
import type { TaskSetting } from "@yourcanvas/protocol/widget/settings";

export interface Step {
  id: string;
  account: string;
  operation: string;
  input?: Record<string, unknown>;
  each?: StepEach;
}

export interface Flow {
  from: { account: string; operation: string; path: string };
  to: { account: string; operation: string; input: string };
}

export interface TaskSummary {
  name: string;
  kind: TaskKind;
  ai?: boolean;
  when: When;
  on: boolean;
  pin: Assistant | null;
  next: number | null;
  last: Last;
  running: Running;
  waiting: Waiting;
  paused: Paused;
}


export interface Run {
  id: number;
  task: string;
  trigger: "person" | "schedule";
  kind: TaskKind;
  startedAt: number;
  endedAt: number | null;
  outcome: Outcome | null;
  operations: { account?: string; operation: string; outcome: string }[];
  approvals: RunAction[];
  lessShielded: string[];
  turns: number | null;
  queuedAt: number | null;
  harnessAt: number | null;
  notesChanged: boolean;
  resultSet: boolean;
  harness?: Harness | null;
  switchedFrom?: { harness: Harness; reason: SwitchReason } | null;
  model?: string | null;
  effort?: string | null;
  effortSent?: string | null;
  [more: string]: unknown;
}

export interface Proposal {
  id: number;
  change: "new" | "change" | "settings" | "off" | "remove";
  settings?: Record<string, unknown> | null;
  name: string;
  task?: Task;
  from: { task: string; run: number };
  at: number;
  changedFields: string[] | null;
  flows: Flow[] | null;
  tile: (TileGiven & { size?: Size }) | null;
  options?: { tile: TileGiven & { size?: Size }; why: string }[] | null;
  suggestion?: { title: string; why: string } | null;
  widget?: number | null;
}

export interface TaskRead {
  task: Task;
  pin: Assistant | null;
  flows: Flow[];
  next: number | null;
  last: Last;
  running: Running;
  waiting: Waiting;
  paused: Paused;
}

export interface AssistantEvent {
  id: string;
  type: "run started" | "run queued" | "run has its harness" | "run finished" | "task proposal made" | "action waiting"
    | "action settled" | "sign-in renewed" | "sign-in refused" | "message part" | "canvas changed" | "library changed" | "default changed"
    | "choice changed" | "run switched" | "can run changed" | "source proposal made" | "source proposal settled" | "name changed"
    | "message waiting" | "memory changed";
  at: number;
  data: Record<string, unknown>;
}

export interface HarnessSignInStatus {
  harness: Harness;
  state: "none" | "present" | "refused";
  kind: "subscription" | "key" | null;
  provider: Provider | null;
  goodUntil: number | null;
  renewedAt: number | null;
  refusedAt: number | null;
}

export interface ActionOutcome {
  state: "done" | "did not work" | "not sure" | "stopped or declined";
}

export interface ActionNow {
  status: RunAction["status"];
  outcome: ActionOutcome | null;
}

export type ProposalNow =
  | { waiting: false }
  | { waiting: true; change: Proposal["change"]; name: string; tile: DrawnTile | null; options?: { tile: DrawnTile; why: string; size: string }[] | null; suggestion?: { title: string; why: string } | null; canvases: number[] };

export interface SourceFacts {
  id: string;
  name: string;
  kind: "signed-in" | "open" | "imap";
  countries?: string[];
  signIn: boolean;
  operations: { title: string; effect: "read" | "action"; sends?: string }[];
}

export interface MemoryCardNow {
  state: MemoryProposalState;
  stale: boolean;
  lines: InstructionsLine[] | null;
  changes: MemoryChange[] | null;
}

export interface RememberedNow {
  remembered: "kept" | "changed" | "gone";
  text: string | null;
}

export interface SourceProposalNow {
  state: SourceProposal["state"];
  source: SourceFacts | null;
}

export interface Message {
  id: number;
  run: number;
  text: string;
  sentAt: number;
  suggests?: number | null;
  continues?: string | null;
  widgets?: AskedWidget[];
  answer: string | null;
  outcome: Outcome | null;
  queuedAt: number | null;
  harnessAt: number | null;
  endedAt: number | null;
  parts: { at: number; part: Part; now?: ActionNow | ProposalNow | SourceProposalNow | MemoryCardNow | RememberedNow }[];
}

export interface ConversationRead {
  conversation: Conversation;
  messages: Message[];
}
