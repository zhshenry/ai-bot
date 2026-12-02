// Live calls' settings in config.json: schema, type and environment overrides, kept out of server/config.ts.
import { z } from "zod";
import { qwenLiveUrl } from "../shared/domestic-live.ts";

export const LIVE_KEY_NEEDS_ENDPOINT = "Save the Azure endpoint first: a Live key works only with the endpoint it was saved for.";
export const LIVE_KEY_NEEDS_CUSTOM_ENDPOINT = "Save the custom endpoint first: a Live key works only with the endpoint it was saved for.";
const NOWHERE = "nowhere";

/** Live keys belong to their saved provider and endpoint. OpenAI may use openai.key; Gemini uses tts.geminiKey. Azure and custom endpoints require their own saved key. */
export const liveConfigSchema = z.object({
  key: z.string().optional(),
  keyFor: z.string().max(300).optional(),
  provider: z.enum(["off", "openai", "azure", "gemini", "custom", "qwen", "doubao"]).optional(),
  qwenKey: z.string().optional(),
  qwenUrl: z.string().trim().max(300).refine((url) => !url || qwenLiveUrl(url) !== null).transform((url) => url ? qwenLiveUrl(url)! : "").optional(),
  doubaoKey: z.string().optional(),
  doubaoAppId: z.string().trim().max(80).regex(/^[\w-]*$/).optional(),
  domesticVoice: z.string().trim().max(120).regex(/^[\w:-]*$/).optional(),
  model: z.string().trim().max(80).regex(/^[\w.-]*$/).optional(),
  azureEndpoint: z.string().trim().max(300).optional(),
  azureDeployment: z.string().trim().max(64).optional(),
  customEndpoint: z.string().trim().max(300).optional(),
  customModel: z.string().trim().max(64).optional(),
  voice: z.string().trim().max(40).regex(/^[a-z]*$/, "a Live voice is a lowercase built-in voice name").optional(),
  geminiVoice: z.string().trim().max(40).regex(/^[A-Za-z]*$/, "a Gemini Live voice is a built-in voice name").optional(),
  readTypedReplies: z.boolean().optional(),
  idleMinutes: z.number().int().min(1).max(60).optional(),
});

export interface LiveConfig {
  key?: string;
  keyFor?: string;
  provider?: "off" | "openai" | "azure" | "gemini" | "custom" | "qwen" | "doubao";
  qwenKey?: string;
  qwenUrl?: string;
  doubaoKey?: string;
  doubaoAppId?: string;
  domesticVoice?: string;
  model?: string;
  azureEndpoint?: string;
  azureDeployment?: string;
  customEndpoint?: string;
  customModel?: string;
  voice?: string;
  geminiVoice?: string;
  readTypedReplies?: boolean;
  idleMinutes?: number;
}

/** Where a key saved now may go: "openai", "azure:<host>" or "custom:<host>"; null while Azure or a custom endpoint is chosen
 * with no endpoint to tie it to. Gemini calls use their own key, so this key stays bound to OpenAI. */
export function liveKeyTarget(live: LiveConfig | undefined): string | null {
  if (live?.provider !== "azure" && live?.provider !== "custom") return "openai";
  try {
    const host = new URL((live.provider === "azure" ? live.azureEndpoint : live.customEndpoint)?.trim() ?? "").host.toLowerCase();
    return host ? `${live.provider}:${host}` : null;
  } catch {
    return null;
  }
}

/** The saved key, only while calls go where it was saved for. */
export function usableLiveKey(live: LiveConfig | undefined): string | undefined {
  const key = live?.key?.trim();
  const target = liveKeyTarget(live);
  return key && target && (live?.keyFor ?? "openai") === target ? key : undefined;
}

/** What to save for a change to `live`: a new key is tied to where calls now go, and any other change of where they go
 * forgets the old one. On the desktop the OS store keeps a copy the server cannot delete, which comes back as
 * AI_BOT_OPENAI_LIVE_KEY at the next launch: "nowhere" keeps that copy unusable until a key is saved again. */
export function liveSavePatch(current: LiveConfig | undefined, patch: LiveConfig): LiveConfig {
  const { keyFor: _fromRequest, ...asked } = patch;
  const target = liveKeyTarget({ ...current, ...asked });
  if (asked.key?.trim()) {
    if (!target) throw Object.assign(new Error({ ...current, ...asked }.provider === "custom" ? LIVE_KEY_NEEDS_CUSTOM_ENDPOINT : LIVE_KEY_NEEDS_ENDPOINT), { status: 400 });
    return { ...asked, keyFor: target };
  }
  return asked.key !== undefined || target !== liveKeyTarget(current) ? { ...asked, key: "", keyFor: NOWHERE } : asked;
}

export function liveConfigWithEnv(live: LiveConfig | undefined, env: NodeJS.ProcessEnv = process.env): LiveConfig {
  const next = { ...live };
  const envKey = env.AI_BOT_OPENAI_LIVE_KEY;
  if (envKey !== undefined) {
    // A different key from the environment is not the one `keyFor` was saved for.
    if (next.key?.trim() && next.key.trim() !== envKey.trim()) delete next.keyFor;
    next.key = envKey;
  }
  const provider = env.AI_BOT_LIVE_PROVIDER?.trim().toLowerCase();
  if (provider === "off" || provider === "fish" || provider === "elevenlabs") next.provider = "off";
  else if (provider === "openai" || provider === "azure" || provider === "gemini" || provider === "custom" || provider === "qwen" || provider === "doubao") next.provider = provider;
  if (env.AI_BOT_QWEN_LIVE_KEY !== undefined) next.qwenKey = env.AI_BOT_QWEN_LIVE_KEY;
  if (env.AI_BOT_DOUBAO_LIVE_KEY !== undefined) next.doubaoKey = env.AI_BOT_DOUBAO_LIVE_KEY;
  if (env.AI_BOT_AZURE_OPENAI_LIVE_ENDPOINT !== undefined) next.azureEndpoint = env.AI_BOT_AZURE_OPENAI_LIVE_ENDPOINT.trim();
  if (env.AI_BOT_AZURE_OPENAI_LIVE_DEPLOYMENT !== undefined) next.azureDeployment = env.AI_BOT_AZURE_OPENAI_LIVE_DEPLOYMENT.trim();
  if (env.AI_BOT_CUSTOM_LIVE_ENDPOINT !== undefined) next.customEndpoint = env.AI_BOT_CUSTOM_LIVE_ENDPOINT.trim();
  if (env.AI_BOT_CUSTOM_LIVE_MODEL !== undefined) next.customModel = env.AI_BOT_CUSTOM_LIVE_MODEL.trim();
  // Set together in the environment, the key and the Azure (or custom) endpoint are the operator's own pairing. A `keyFor` from the
  // file stands: saves mirror settings into the environment, so they must not be able to pair a forgotten key.
  const envEndpoint = provider === "azure" ? env.AI_BOT_AZURE_OPENAI_LIVE_ENDPOINT : provider === "custom" ? env.AI_BOT_CUSTOM_LIVE_ENDPOINT : undefined;
  if (envKey?.trim() && envEndpoint?.trim() && next.keyFor === undefined) next.keyFor = liveKeyTarget(next) ?? NOWHERE;
  return next;
}

/** The non-secret Live settings a settings patch mirrors into the environment. */
export function liveSettingEnv(live: LiveConfig | undefined): Array<[value: string | undefined, name: string]> {
  return [
    [live?.provider, "AI_BOT_LIVE_PROVIDER"],
    [live?.azureEndpoint, "AI_BOT_AZURE_OPENAI_LIVE_ENDPOINT"],
    [live?.azureDeployment, "AI_BOT_AZURE_OPENAI_LIVE_DEPLOYMENT"],
    [live?.customEndpoint, "AI_BOT_CUSTOM_LIVE_ENDPOINT"],
    [live?.customModel, "AI_BOT_CUSTOM_LIVE_MODEL"],
  ];
}

