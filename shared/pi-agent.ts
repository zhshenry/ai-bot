export const PI_AGENT_DRIVER = "pi-agent";
export const PI_AGENT_INSTANCE = "pi-agent";
export type PiProtocol = "openai-completions" | "openai-responses" | "anthropic-messages";
export type PiModelCatalog = "ollama" | "lmstudio" | "openai";
export const IMAGE_INPUT_STATES = ["unknown", "supported", "unsupported"] as const;
export type ImageInputSupport = typeof IMAGE_INPUT_STATES[number];
export const DEFAULT_PI_CONTEXT_BUDGET = 128_000;

/** Safe model-connection metadata; credentials remain in the server's configuration. */
export interface PiModelConnection {
  url: string;
  protocol: PiProtocol;
  hasKey: boolean;
  models: string[];
  /** Per-model image input; absent and legacy unknown entries use the enabled default. */
  imageInput?: Record<string, ImageInputSupport>;
  /** Total token budget by model ID; missing entries use 128K. This is not a provider capacity claim. */
  contextBudgets?: Record<string, number>;
  catalog?: PiModelCatalog;
  contextWindow: number;
  maxTokens: number;
}

export function contextBudgetFor(connection: Pick<PiModelConnection, "contextBudgets"> | undefined, model: string): number {
  return connection?.contextBudgets && Object.hasOwn(connection.contextBudgets, model) ? connection.contextBudgets[model] : DEFAULT_PI_CONTEXT_BUDGET;
}

export function imageInputFor(connection: Pick<PiModelConnection, "imageInput"> | undefined, model: string): Exclude<ImageInputSupport, "unknown"> {
  return connection?.imageInput && Object.hasOwn(connection.imageInput, model) && connection.imageInput[model] === "unsupported" ? "unsupported" : "supported";
}
