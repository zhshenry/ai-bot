import { z } from "zod";
import type { CodeAIApi } from "./codeai-api.ts";

const tiers = ["sonnet", "opus", "haiku"] as const;
const efforts = ["off", "adaptive", "low", "medium", "high", "max"];
const runtime = z.object({
  agentEngines: z.array(z.string()), defaultAgentEngine: z.string(), agentEngineLocked: z.string().nullable(),
  agentEnginePreference: z.string().nullable(), agentEngineOverrides: z.object({ chat: z.string().optional() }).nullable(),
});
const id = z.string().regex(/^[a-z0-9][a-z0-9._:/@+-]{0,199}$/i);
const providers = z.object({ providers: z.object({
  activeProviderId: id, providers: z.array(z.object({ id: z.string(), modelAlias: z.object({
    sonnet: z.string().optional(), opus: z.string().optional(), haiku: z.string().optional(), override: z.string().optional(),
  }).optional() })).max(256),
}) });

export async function codeAIModels(api: CodeAIApi, origin: string, signal: AbortSignal) {
  const parsed = runtime.safeParse(await api.get(origin, "/api/system/runtime", signal));
  if (!parsed.success) throw new Error("Cannot verify the CodeAI chat engine.");
  const r = parsed.data;
  const engine = [r.agentEngineLocked, r.agentEngineOverrides?.chat, r.agentEnginePreference, r.defaultAgentEngine]
    .find(name => name && r.agentEngines.includes(name));
  if (engine !== "codeai") throw new Error("Explicit model selection requires the local CodeAI chat engine. No settings changed.");
  // The providers response can contain credentials. Only project the active provider's model aliases.
  const data = providers.safeParse(await api.get(origin, "/api/system/providers", signal));
  if (!data.success) throw new Error("Cannot verify the active CodeAI provider.");
  const { activeProviderId, providers: rows } = data.data.providers;
  const matches = rows.filter(row => row.id === activeProviderId);
  if (matches.length !== 1) throw new Error("Ambiguous CodeAI provider.");
  const aliases = matches[0].modelAlias;
  const models = tiers.flatMap(tier => {
    const mapped = aliases?.[tier]?.trim() || aliases?.override?.trim();
    if (mapped && !id.safeParse(mapped).success) return [];
    return [{ tier, model: mapped || tier, aliasOnly: !mapped, efforts }];
  });
  return { activeProviderId, models };
}

export function codeAISelection(catalog: Awaited<ReturnType<typeof codeAIModels>>, model?: string, effort?: string): CodeAISelection {
  if (effort !== undefined && !efforts.includes(effort)) throw new Error("Unsupported CodeAI effort. Check models first.");
  const reasoning = effort === undefined ? {} : { effort, thinking: effort !== "off" };
  if (model === undefined) return reasoning;
  const chosen = catalog.models.find(row => row.model === model);
  if (!chosen) throw new Error("Choose an exact model returned by CodeAI models.");
  return { ...reasoning, model: chosen.tier, modelProvider: catalog.activeProviderId, ...(!chosen.aliasOnly && { modelId: chosen.model }) };
}
export type CodeAISelection = { model?: string; modelId?: string; modelProvider?: string; effort?: string; thinking?: boolean };
