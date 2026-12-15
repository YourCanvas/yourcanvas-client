import type { Provider } from "@yourcanvas/protocol/contracts/assistant-engine";

export const PROVIDER_NAMES: Record<Provider, string> = { anthropic: "Anthropic", openai: "OpenAI", openrouter: "OpenRouter", go: "OpenCode Go" };
export const KEY_PROVIDERS = ["openrouter", "go"] as const satisfies Provider[];
export type KeyProvider = (typeof KEY_PROVIDERS)[number];

export const freeModel = (provider: Provider | null | undefined, model: string | null | undefined) =>
  !provider || (provider === "openrouter" && model?.endsWith(":free") === true);
