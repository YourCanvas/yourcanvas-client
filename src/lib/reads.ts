export type Read =
  | "home"
  | `aside:${string}`
  | "actions"
  | "accounts"
  | "sources"
  | "test all"
  | "catalogue"
  | "log"
  | "tasks"
  | "queue"
  | `task:${string}`
  | "conversations"
  | `conversation:${number}`
  | "proposals"
  | "source proposals"
  | "canvases"
  | `canvas:${number}`
  | "library"
  | "assistant"
  | "gallery"
  | "mcp"
  | "memory";

export const ALL = "all";

type Event = { type: string; data?: Record<string, unknown> | null };

const CONVERSATION = /^conversation ([1-9]\d*)$/;

function ofTask(task: unknown): Read[] {
  if (typeof task !== "string") return ["tasks"];
  const talk = CONVERSATION.exec(task);
  if (talk) return ["conversations", `conversation:${Number(talk[1])}`];
  if (task.startsWith("task proposal ")) return ["proposals"];
  return ["tasks", `task:${task}`];
}

export function touched(stream: "assistant" | "connection", event: Event): Read[] | typeof ALL {
  const data = event.data ?? {};
  if (stream === "connection") {
    switch (event.type) {
      case "sign-in state": case "session state": return ["accounts", "log"];
      case "action pending": case "action denied": case "action asking": return ["actions", "log"];
      case "account changed": return ["accounts", "sources", "actions", "test all", "log"];
      case "run finished":
        if (data.kind === "action") return ["actions", "sources", "log"];
        if (data.kind === "try-out") return ["sources", "accounts", "log"];
        return ["log"];
      case "read switched": return ["sources", "log"];
      case "source added": case "source updated": case "source removed": case "source withdrawn":
        return ["accounts", "sources", "catalogue", "log"];
      case "account removed": return ["accounts", "sources", "catalogue", "log", "mcp"];
      case "catalogue changed": return ["catalogue"];
      case "mcp server changed": return ["mcp", "accounts", "sources", "actions", "log"];
      case "test all": return ["test all"];
      default: return ALL;
    }
  }
  switch (event.type) {
    case "run started": case "run queued": case "run has its harness": case "run switched":
      return ["queue", ...ofTask(data.task)];
    case "run finished": return ["queue", "library", ...ofTask(data.task)];
    case "message part": return typeof data.conversation === "number" ? [`conversation:${data.conversation}`] : ["conversations"];
    case "message waiting": return ["conversations", ...(typeof data.conversation === "number" ? [`conversation:${data.conversation}` as const] : [])];
    case "task proposal made": {
      const from = (data.from as { task?: unknown } | undefined)?.task;
      return ["proposals", ...(typeof from === "string" && CONVERSATION.test(from) ? ofTask(from) : [])];
    }
    case "source proposal made": case "source proposal settled": return ["source proposals"];
    case "action waiting": case "action settled": return ["actions", "queue"];
    case "aside changed": return typeof data.task === "string" ? [`task:${data.task}`, `aside:${data.task}`] : ["tasks"];
    case "sign-in renewed": case "sign-in refused": case "default changed": case "choice changed": case "can run changed": return ["assistant"];
    case "canvas changed": return ["canvases", ...(typeof data.canvas === "number" ? [`canvas:${data.canvas}` as const] : []), "library"];
    case "library changed": return ["library"];
    case "gallery checked": return ["gallery"];
    case "name changed": return [];
    case "memory changed": return ["memory"];
    default: return ALL;
  }
}
