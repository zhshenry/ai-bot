import { synthesizeQwen, synthesizeDoubao, synthesizeTencent } from "./native-http.ts";
import { DOUBAO_SPEECH, QWEN_SPEECH, TENCENT_SPEECH, qwenSpeechUrl } from "../../shared/speech-services.ts";
import type { AppConfig } from "../config.ts";
import type { Voice } from "./types.ts";
import * as chatterbox from "./chatterbox.ts";
import * as openai from "./openai.ts";
import * as grok from "./grok.ts";
import * as gemini from "./gemini.ts";
import * as deepseek from "./deepseek.ts";
import { synthesizeMiniMax, synthesizeSiliconFlow } from "./domestic.ts";
import { MINIMAX_SPEECH, SILICONFLOW_SPEECH } from "../../shared/speech-services.ts";

export type VoiceProvider = "none" | "chatterbox" | "xai" | "gemini" | "openai" | "deepseek" | "siliconflow" | "minimax" | "qwen" | "doubao" | "tencent";

export class NoVoiceConfigured extends Error {
  readonly reason: "key" | "voice";
  constructor(reason: "key" | "voice", hint?: string) {
    super(hint ?? (reason === "key" ? "Configure a speech provider in Settings to turn on voice." : "Pick a voice in the agent profile."));
    this.reason = reason;
  }
}

const deepseekVoice = (cfg: AppConfig, voiceId?: string) => deepseek.isDeepSeekVoice(voiceId) ? voiceId : cfg.tts?.voice ?? "";

export function voiceProvider(cfg: AppConfig): VoiceProvider {
  const provider = cfg.tts?.provider;
  return provider === "qwen" || provider === "doubao" || provider === "tencent" || provider === "deepseek" || provider === "gemini" || provider === "openai" || provider === "xai" || provider === "chatterbox" || provider === "siliconflow" || provider === "minimax" ? provider : "none";
}

export function providerConfigured(cfg: AppConfig): boolean {
  switch (voiceProvider(cfg)) {
    case "qwen": return Boolean(cfg.tts?.qwenKey);
    case "doubao": return Boolean(cfg.tts?.doubaoKey);
    case "tencent": return Boolean(cfg.tts?.tencentSecretId && cfg.tts?.tencentSecretKey);
    case "gemini": return Boolean(cfg.tts?.geminiKey);
    case "siliconflow": return Boolean(cfg.tts?.siliconflowKey);
    case "minimax": return Boolean(cfg.tts?.minimaxKey);
    case "openai": return Boolean(cfg.openai?.key);
    case "deepseek": return Boolean(cfg.deepseek?.key);
    case "xai": return Boolean(cfg.xai?.key);
    case "chatterbox": return Boolean(cfg.tts?.baseUrl?.trim());
    default: return false;
  }
}

export function voiceReady(cfg: AppConfig, voiceId?: string): boolean {
  if (!providerConfigured(cfg)) return false;
  const voice = voiceId || cfg.tts?.voice;
  if (voiceProvider(cfg) === "gemini") return gemini.isSupportedVoice(voice);
  if (voiceProvider(cfg) === "deepseek") return deepseek.isDeepSeekVoice(deepseekVoice(cfg, voiceId));
  return Boolean(voice);
}

export const voiceConfigured = (cfg: AppConfig): boolean => voiceReady(cfg);

export function describeVoice(cfg: AppConfig) {
  const provider = voiceProvider(cfg);
  return {
    configured: providerConfigured(cfg), ready: voiceConfigured(cfg), voice: cfg.tts?.voice ?? "", provider,
    qwenUrl: qwenSpeechUrl(cfg.tts?.qwenUrl),
    baseUrl: provider === "chatterbox" ? cfg.tts?.baseUrl ?? "" : "",
    model: provider === "qwen" ? cfg.tts?.model || QWEN_SPEECH.model : provider === "doubao" ? cfg.tts?.model || DOUBAO_SPEECH.model : provider === "tencent" ? TENCENT_SPEECH.model : provider === "siliconflow" ? cfg.tts?.model || SILICONFLOW_SPEECH.model : provider === "minimax" ? cfg.tts?.model || MINIMAX_SPEECH.model : provider === "gemini" ? cfg.tts?.model || gemini.DEFAULT_GEMINI_MODEL : provider === "chatterbox" ? cfg.tts?.model ?? "" : "",
    ...(cfg.tts?.everyReply ? { everyReply: true as const } : {}),
  };
}

export const verifyKey = (_provider: "gemini", key: string) => gemini.verifyKey(key);

export async function listVoices(cfg: AppConfig, _run?: undefined, _search?: unknown): Promise<Voice[]> {
  if (!providerConfigured(cfg)) return [];
  switch (voiceProvider(cfg)) {
    case "qwen": return QWEN_SPEECH.voices.map((id) => ({ id, label: id }));
    case "doubao": return DOUBAO_SPEECH.voices.map((id) => ({ id, label: id }));
    case "tencent": return TENCENT_SPEECH.voices.map((id) => ({ id, label: id }));
    case "gemini": return gemini.listVoices();
    case "siliconflow": return SILICONFLOW_SPEECH.voices.map((id) => ({ id, label: id }));
    case "minimax": return MINIMAX_SPEECH.voices.map(({ id, label }) => ({ id, label }));
    case "openai": return openai.listVoices();
    case "deepseek": return deepseek.listVoices();
    case "xai": return grok.listVoices(cfg.xai!.key!);
    case "chatterbox": return cfg.tts?.customKey ? (cfg.tts.voice ? [{ id: cfg.tts.voice, label: cfg.tts.voice }] : chatterbox.FALLBACK_VOICES) : chatterbox.listChatterboxVoices(cfg.tts!.baseUrl!.trim());
    default: return [];
  }
}

export function speak(cfg: AppConfig, text: string, voiceId?: string, _run?: undefined, signal?: AbortSignal) {
  const provider = voiceProvider(cfg);
  if (provider === "qwen" || provider === "doubao" || provider === "tencent") {
    if (!providerConfigured(cfg)) throw new NoVoiceConfigured("key");
    const voice = voiceId || cfg.tts?.voice;
    if (!voice) throw new NoVoiceConfigured("voice");
    if (provider === "tencent") return synthesizeTencent(text, voice, cfg.tts!.tencentSecretId!, cfg.tts!.tencentSecretKey!, signal);
    if (provider === "qwen") return synthesizeQwen(text, voice, cfg.tts!.qwenKey!, cfg.tts?.model, signal, cfg.tts?.qwenUrl);
    return synthesizeDoubao(text, voice, cfg.tts!.doubaoKey!, cfg.tts?.model, signal);
  }
  if (provider === "siliconflow" || provider === "minimax") {
    const key = provider === "siliconflow" ? cfg.tts?.siliconflowKey : cfg.tts?.minimaxKey;
    if (!key) throw new NoVoiceConfigured("key");
    const voice = voiceId || cfg.tts?.voice;
    if (!voice) throw new NoVoiceConfigured("voice");
    return (provider === "siliconflow" ? synthesizeSiliconFlow : synthesizeMiniMax)(text, voice, key, cfg.tts?.model, signal);
  }
  if (provider === "gemini") {
    const key = cfg.tts?.geminiKey;
    if (!key) throw new NoVoiceConfigured("key", "Add a Gemini API key in Settings to use Gemini voice.");
    const voice = voiceId || cfg.tts?.voice;
    if (!voice) throw new NoVoiceConfigured("voice");
    return gemini.synthesize(text, voice, key, cfg.tts?.model, signal);
  }
  if (provider === "openai") return openai.synthesize(text, voiceId || cfg.tts?.voice || "", cfg.openai?.key || "", signal);
  if (provider === "deepseek") return deepseek.synthesize(text, deepseekVoice(cfg, voiceId), cfg.deepseek?.key || "", signal);
  if (provider === "xai") {
    const key = cfg.xai?.key;
    if (!key) throw new NoVoiceConfigured("key", "Add an xAI key in Settings to use Grok voice.");
    const voice = voiceId || cfg.tts?.voice;
    if (!voice) throw new NoVoiceConfigured("voice");
    return grok.synthesize(text, voice, key, signal);
  }
  if (provider === "chatterbox") {
    const baseUrl = cfg.tts?.baseUrl?.trim();
    if (!baseUrl) {
      throw new NoVoiceConfigured(
        "key",
        "Add the address of your Chatterbox server in Settings on the computer to turn on voice.",
      );
    }
    const voice = voiceId || cfg.tts?.voice;
    if (!voice) throw new NoVoiceConfigured("voice");
    return chatterbox.synthesizeChatterbox(text, voice, baseUrl, cfg.tts?.model, signal, cfg.tts?.customKey);
  }
  throw new NoVoiceConfigured("key");
}

export type { Voice } from "./types.ts";
