import type { Action as RunAction } from "@yourcanvas/protocol/contracts/assistant-engine";
import type { ActionOutcome } from "../../lib/types.ts";

export function afterwards(status: RunAction["status"]): ActionOutcome | null {
  switch (status) {
    case "pending": case "running": case "asking": return null;
    case "done": return { state: "done" };
    case "failed": return { state: "did not work" };
    case "uncertain": return { state: "not sure" };
    case "denied": return { state: "stopped or declined" };
    case "expired": return { state: "stopped or declined" };
    case "gone": return { state: "not sure" };
  }
}
