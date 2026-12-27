import { mkdirSync, mkdtempSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { TextGenerationUsage } from "../../../../../server/contracts.ts";
import { removeTempDir } from "../../../../../server/testing/cleanup.ts";
import { redactSecretsInText } from "../../../../../shared/redact.ts";
import { requestText } from "../../../../../tests/evals/intelligent-ui/p0b-prompt.ts";
import { answer } from "./samples.ts";

export const model = "deepseek/deepseek-v4.1-flash-1214";
const apiKeyEnv = "OPENROUTER_API_KEY";
export const ready = Boolean(process.env[apiKeyEnv]?.trim());

export async function generate(question: string, ref: string | undefined, signal: AbortSignal) {
  const base = fileURLToPath(new URL("../../../../../.aibot-scratch/verify-tools/", import.meta.url));
  mkdirSync(base, {recursive: true});
  const temp = mkdtempSync(base + "rel029-");
  process.env.AI_BOT_DATA_DIR = temp;
  try {
    const {PiAgentDriver} = await import("../../../../../server/drivers/pi-agent.ts");
    const config = PiAgentDriver.decodeConfig({url: "https://openrouter.ai/api/v1", models: [model],
      protocol: "openai-completions", apiKeyEnv, maxTokens: 16384});
    const instance = await PiAgentDriver.create({instanceId: "openrouter", displayName: "OpenRouter", enabled: true,
      environment: {[apiKeyEnv]: process.env[apiKeyEnv]!}, config});
    try {
      let usage: TextGenerationUsage | undefined;
      const raw = await instance.generateText!(requestText(question, ref), {model, signal, timeoutMs: 90000,
        onUsage(value) { usage = value; }});
      if (!raw.trim() || raw.length > 65536) throw new Error("empty or oversized");
      return {...answer(question, redactSecretsInText(raw), ref), usage};
    } finally { await instance.dispose(); }
  } finally { await removeTempDir(temp); }
}
