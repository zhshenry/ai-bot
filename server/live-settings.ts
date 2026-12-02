import { QWEN_LIVE, DOUBAO_LIVE, qwenLiveUrl } from "../shared/domestic-live.ts";
import type { LiveKeySource, LiveSettings } from "../shared/wire.ts";
import { saveConfig, syncCredentialEnv, type AppConfig } from "./config.ts";
import { azureLiveEndpoint, customLiveEndpoint, LIVE_NEEDS_AZURE, LIVE_NEEDS_CUSTOM, LIVE_NEEDS_GEMINI, LIVE_NEEDS_KEY, openAiLiveEndpoint, type LiveEndpoint } from "./live-call.ts";
import { liveSavePatch, usableLiveKey, type LiveConfig as LiveConfigSection } from "./live-config.ts";
import { geminiLiveEndpoint } from "./live-gemini.ts";

export const LIVE_IDLE_MINUTES_DEFAULT = 5;

type LiveConfig = Pick<AppConfig, "live" | "openai" | "tts">;

/** A saved Live key goes only to the provider and host it was saved for (`usableLiveKey`), the OpenAI API key only ever to
 * OpenAI and the Gemini key only to Gemini. A custom endpoint gets only the key saved for it. */
export function liveCallKey(cfg: LiveConfig, _env: NodeJS.ProcessEnv = process.env): { key: string; source: LiveKeySource } | null {
  
  if (cfg.live?.provider === "qwen" || cfg.live?.provider === "doubao") {
    const provider = cfg.live.provider;
    const key = (provider === "qwen" ? cfg.live.qwenKey : cfg.live.doubaoKey)?.trim();
    return key ? { key, source: provider } : null;
  }
  if (cfg.live?.provider === "gemini") {
    const gemini = cfg.tts?.geminiKey?.trim();
    return gemini ? { key: gemini, source: "gemini" } : null;
  }
  
  if (cfg.live?.provider === "off") return null;
  const live = usableLiveKey(cfg.live);
  if (live) return { key: live, source: "live" };
  if (cfg.live?.provider === "azure" || cfg.live?.provider === "custom") return null;
  const openai = cfg.openai?.key?.trim();
  return openai ? { key: openai, source: "openai" } : null;
}

/** null when Azure (or a custom endpoint) is chosen but its endpoint or deployment (model) is missing or not valid. */
export function liveCallEndpoint(cfg: LiveConfig, env: NodeJS.ProcessEnv = process.env): LiveEndpoint | null {
  if (cfg.live?.provider === "off") return null;
  if (cfg.live?.provider === "qwen") {
    const apiBase = qwenLiveUrl(cfg.live.qwenUrl);
    const model = cfg.live.model || QWEN_LIVE.model;
    return apiBase && !(model.startsWith("qwen3.8-") && !apiBase.includes(".maas.aliyuncs.com")) ? { provider: "qwen", apiBase, model } : null;
  }
  if (cfg.live?.provider === "doubao") return cfg.live.doubaoAppId?.trim() ? { provider: "doubao", apiBase: DOUBAO_LIVE.url, model: cfg.live.model || DOUBAO_LIVE.model, appId: cfg.live.doubaoAppId } : null;
  if (cfg.live?.provider === "azure") return azureLiveEndpoint(cfg.live.azureEndpoint, cfg.live.azureDeployment);
  if (cfg.live?.provider === "custom") return customLiveEndpoint(cfg.live.customEndpoint, cfg.live.customModel);
  
  if (cfg.live?.provider === "gemini") return geminiLiveEndpoint(env, cfg.live.model);
  
  return openAiLiveEndpoint(env, cfg.live?.model);
}

export function liveSetupProblem(cfg: LiveConfig): string | null {
  const provider = cfg.live?.provider;
  const missing = provider === "qwen" || provider === "doubao" ? "Configure the domestic realtime service address, model and dedicated credential in Settings → AI → Voice and calls → Realtime calls." : provider === "azure" ? LIVE_NEEDS_AZURE : provider === "gemini" ? LIVE_NEEDS_GEMINI
    : provider === "custom" ? LIVE_NEEDS_CUSTOM : LIVE_NEEDS_KEY;
  if (!liveCallKey(cfg)) return missing;
  return liveCallEndpoint(cfg) ? null : missing;
}

/** The environment follows the save, as for PUT /api/config: loadConfig prefers it over the file. */
export function saveLiveSettings(cfg: Pick<AppConfig, "live">, patch: LiveConfigSection): void {
  const live = liveSavePatch(cfg.live, patch);
  saveConfig({ live });
  syncCredentialEnv({ live });
}

/** What a call start reads, once: its key, endpoint and provider all come from this one reading. */
export function liveCallSettings(cfg: AppConfig) {
  return { key: liveCallKey(cfg)?.key ?? "", endpoint: liveCallEndpoint(cfg), setupProblem: liveSetupProblem(cfg), ...liveSettingsFor(cfg) };
}

/** A caller without the admin scope learns which service calls use, not which Azure resource or custom endpoint. */
export function liveSettingsForClient({ azureEndpoint: _endpoint, azureDeployment: _deployment, customEndpoint: _custom, customModel: _model, qwenUrl: _qwen, doubaoAppId: _appId, ...settings }: LiveSettings): LiveSettings {
  return settings;
}

export function liveSettingsFor(cfg: AppConfig): LiveSettings {
  const minutes = cfg.live?.idleMinutes;
  const key = liveCallKey(cfg);
  const provider = cfg.live?.provider;
  return {
    configured: liveSetupProblem(cfg) === null,
    ...(cfg.live?.model && provider !== "azure" && provider !== "custom" ? { model: liveCallEndpoint(cfg)?.model } : {}),
    ...(key ? { keySource: key.source } : {}),
    ...(provider === "qwen" || provider === "doubao" || provider === "off" || provider === "azure" || provider === "gemini" || provider === "custom" ? { provider } : {}),
    ...(cfg.live?.azureEndpoint ? { azureEndpoint: cfg.live.azureEndpoint } : {}),
    ...(cfg.live?.azureDeployment ? { azureDeployment: cfg.live.azureDeployment } : {}),
    ...(cfg.live?.customEndpoint ? { customEndpoint: cfg.live.customEndpoint } : {}),
    ...(cfg.live?.customModel ? { customModel: cfg.live.customModel } : {}),
    ...(cfg.live?.qwenUrl ? { qwenUrl: cfg.live.qwenUrl } : {}),
    ...(cfg.live?.doubaoAppId ? { doubaoAppId: cfg.live.doubaoAppId } : {}),
    ...(cfg.live?.domesticVoice ? { domesticVoice: cfg.live.domesticVoice } : {}),
    voice: cfg.live?.voice ?? "",
    ...(cfg.live?.geminiVoice ? { geminiVoice: cfg.live.geminiVoice } : {}),
    readTypedReplies: cfg.live?.readTypedReplies ?? true,
    idleMinutes: Number.isInteger(minutes) && minutes! >= 1 && minutes! <= 60 ? minutes! : LIVE_IDLE_MINUTES_DEFAULT,
  };
}
