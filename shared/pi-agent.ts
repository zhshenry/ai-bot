export const PI_AGENT_DRIVER = "pi-agent";
export const PI_AGENT_INSTANCE = "pi-agent";
export type PiProtocol = "openai-completions" | "openai-responses" | "anthropic-messages";
export type PiModelCatalog = "ollama" | "lmstudio" | "openai";

/** Safe model-connection metadata; credentials remain in the server's configuration. */
export interface PiModelConnection {
  url: string;
  protocol: PiProtocol;
  hasKey: boolean;
  models: string[];
  catalog?: PiModelCatalog;
  contextWindow: number;
  maxTokens: number;
}
