export const PI_AGENT_DRIVER = "pi-agent";
export const PI_AGENT_INSTANCE = "pi-agent";
export type PiProtocol = "openai-completions" | "openai-responses" | "anthropic-messages";
export type PiModelCatalog = "ollama" | "lmstudio" | "openai";
export const IMAGE_INPUT_STATES = ["unknown", "supported", "unsupported"] as const;
export type ImageInputSupport = typeof IMAGE_INPUT_STATES[number];

/** Safe model-connection metadata; credentials remain in the server's configuration. */
export interface PiModelConnection {
  url: string;
  protocol: PiProtocol;
  hasKey: boolean;
  models: string[];
  /** Per-model image input; absent and legacy unknown entries use the enabled default. */
  imageInput?: Record<string, ImageInputSupport>;
  catalog?: PiModelCatalog;
  contextWindow: number;
  maxTokens: number;
}

export function imageInputFor(connection: Pick<PiModelConnection, "imageInput"> | undefined, model: string): Exclude<ImageInputSupport, "unknown"> {
  return connection?.imageInput && Object.hasOwn(connection.imageInput, model) && connection.imageInput[model] === "unsupported" ? "unsupported" : "supported";
}
