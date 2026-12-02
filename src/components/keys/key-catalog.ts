import { AudioLines, Fingerprint, Image, Monitor, Phone, Server, Zap, type LucideIcon } from "lucide-react";
import type { AppSettingsSection, ConfigStatus } from "@/state/store";
import type { SavedKey } from "@/state/config-status";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import type { ProviderIconPreset } from "../../../shared/provider-icon";
import { MODELGO_URL } from "../../../shared/modelgo";

export type KeySectionId = "ai" | "servers" | "voice" | "computers" | "apps" | "helpers";

export const KEY_SECTIONS: ReadonlyArray<{ id: KeySectionId; titleKey: LocaleKey; purposeKey: LocaleKey }> = [
  { id: "ai", titleKey: "keys.section.ai", purposeKey: "keys.section.ai.purpose" },
  { id: "servers", titleKey: "keys.section.servers", purposeKey: "keys.section.servers.purpose" },
  { id: "voice", titleKey: "keys.section.voice", purposeKey: "keys.section.voice.purpose" },
  { id: "computers", titleKey: "keys.section.computers", purposeKey: "keys.section.computers.purpose" },
  { id: "helpers", titleKey: "keys.section.helpers", purposeKey: "keys.section.helpers.purpose" },
];

export type TestableProvider = "anthropic" | "openai" | "openrouter" | "openaiCompat" | "xai" | "mistral" | "cerebras" | "groq" | "greenference" | "modelgo" | "meta";

export type DesktopSlot = Parameters<NonNullable<NonNullable<Window["ogb"]>["setCredential"]>>[0];
export type DesktopSlotOptions = NonNullable<Parameters<NonNullable<NonNullable<Window["ogb"]>["setCredential"]>>[2]>;

export interface SavedState { configured: boolean; last4?: string; included?: boolean }

export interface KeyTarget {
  patch: (value: string, firstKey: boolean) => Record<string, unknown>;
  slot?: DesktopSlot;
  storeOptions?: (value: string, firstKey: boolean) => DesktopSlotOptions | undefined;
  saved: (config: ConfigStatus) => SavedState;
  placeholder: string;
  placeholderKey?: LocaleKey;
  href?: string;
  test?: TestableProvider;
  /** The address the check sends the key to, when it is set beside the key: a new address checks the saved key again. */
  testAt?: (config: ConfigStatus) => string | undefined;
  verifiedOnSave?: boolean;
  shape?: RegExp;
  warningKey?: LocaleKey;
  noteKey?: LocaleKey;
  /** A sponsor's row: the Settings page's own uses of it, for its product event. */
}

export type KeyId =
  "openai" | "anthropic" | "xai" | "openrouter" | "mistral" | "cerebras" | "groq" | "greenference" | "modelgo" | "meta" | "deepseek" | "opencodeGo" | "opencodeProviders" | "ollama" | "lmStudio" | "openaiCompat" | "liveCalls" | "liveKey" | "geminiTts" | "customTts" | "siliconflowTts" | "minimaxTts" | "box" | "vps" | "onePassword" | "jev" | "openrouterHelper" | "workersAi" | "customDecider" | "imageOpenai" | "imageGemini" | "imageCustom" | "imageSeedream" | "imageBailian" | "imageSiliconflow" | "qwenTts" | "doubaoTts" | "tencentTts" | "qwenLive" | "doubaoLive";

export type KeyMark = { driverKind: string; preset?: ProviderIconPreset } | { icon: LucideIcon };

export interface KeyEntry {
  id: KeyId;
  section: KeySectionId;
  labelKey: LocaleKey;
  purposeKey: LocaleKey;
  name: string;
  env: readonly string[];
  words: readonly string[];
  mark: KeyMark;
  kind: "key" | "uses" | "panel" | "elsewhere";
  target?: KeyTarget;
  uses?: KeyId;
  opens?: AppSettingsSection;
  whereKey?: LocaleKey;
  status?: (config: ConfigStatus) => SavedState;
}

function flag(saved: SavedKey | undefined): SavedState {
  return { configured: saved?.configured === true, ...(saved?.configured && saved.last4 ? { last4: saved.last4 } : {}) };
}

type TopLevelKey = "openai" | "openrouter" | "xai" | "mistral" | "cerebras" | "groq" | "greenference" | "modelgo" | "meta" | "deepseek";

function providerKey(name: TopLevelKey, rest: Omit<KeyTarget, "patch" | "saved">): KeyTarget {
  return { patch: (value) => ({ [name]: { key: value } }), saved: (config) => flag(config[name]), ...rest };
}

const OPENAI_SHAPE = /^sk-(proj|svcacct|admin)-/;
const provider = (driverKind: string, preset?: ProviderIconPreset): KeyMark => ({ driverKind, ...(preset ? { preset } : {}) });

export const KEY_CATALOG: readonly KeyEntry[] = [{ id: "openai", section: "ai", labelKey: "keys.openai.label", purposeKey: "keys.purpose.openaiModelsVoice", name: "OpenAI", env: ["AI_BOT_OPENAI_API_KEY"],
    words: ["openai", "chatgpt", "gpt", "live calls"], mark: provider("openai-compat", "openai"), kind: "key",
    target: providerKey("openai", { slot: "openaiApiKey", placeholder: "sk-…", href: "https://platform.openai.com/api-keys", test: "openai", shape: OPENAI_SHAPE, noteKey: "keys.openai.note" }) }, { id: "anthropic", section: "ai", labelKey: "keys.anthropic.label", purposeKey: "keys.purpose.anthropic", name: "Anthropic", env: ["AI_BOT_ANTHROPIC_API_KEY"],
    words: ["anthropic", "claude"], mark: provider("claudeAgent", "anthropic"), kind: "key",
    target: { patch: (value, firstKey) => ({ anthropic: { key: value, ...(firstKey && value ? { everyClaudeBot: false } : {}) } }), saved: (config) => flag(config.anthropic),
      slot: "anthropicApiKey", storeOptions: (value, firstKey) => firstKey && value ? { everyClaudeBot: false } : undefined,
      placeholder: "sk-ant-…", href: "https://console.anthropic.com/settings/keys", test: "anthropic", shape: /^sk-ant-/ } }, { id: "xai", section: "ai", labelKey: "keys.xai.label", purposeKey: "keys.purpose.xai", name: "xAI", env: ["XAI_API_KEY"],
    words: ["xai", "grok", "pictures", "images"], mark: provider("grok", "xai"), kind: "key",
    target: providerKey("xai", { slot: "xaiApiKey", placeholder: "xai-…", href: "https://console.x.ai", test: "xai", shape: /^xai-/ }) }, { id: "openrouter", section: "ai", labelKey: "keys.openrouter.label", purposeKey: "keys.purpose.openrouter", name: "OpenRouter", env: ["AI_BOT_OPENROUTER_API_KEY"],
    words: ["openrouter", "router", "models"], mark: provider("openai-compat", "openrouter"), kind: "key",
    target: providerKey("openrouter", { slot: "openrouterApiKey", placeholder: "sk-or-v1-…", href: "https://openrouter.ai/keys", test: "openrouter", shape: /^sk-or-/ }) }, { id: "mistral", section: "ai", labelKey: "keys.mistral.label", purposeKey: "keys.purpose.mistral", name: "Mistral", env: ["MISTRAL_API_KEY"],
    words: ["mistral"], mark: provider("mistral", "mistral"), kind: "key",
    target: providerKey("mistral", { slot: "mistralApiKey", placeholder: "…", placeholderKey: "keys.mistral.placeholder", href: "https://console.mistral.ai/api-keys", test: "mistral", }) }, { id: "cerebras", section: "ai", labelKey: "keys.cerebras.label", purposeKey: "keys.purpose.cerebras", name: "Cerebras", env: ["CEREBRAS_API_KEY"],
    words: ["cerebras", "fast"], mark: provider("cerebras"), kind: "key",
    target: providerKey("cerebras", { slot: "cerebrasApiKey", placeholder: "csk-…", href: "https://cloud.cerebras.ai/", test: "cerebras", shape: /^csk-/ }) }, { id: "groq", section: "ai", labelKey: "keys.groq.label", purposeKey: "keys.purpose.groq", name: "Groq", env: ["AI_BOT_GROQ_API_KEY"],
    words: ["groq", "fast"], mark: provider("groq"), kind: "key",
    target: providerKey("groq", { slot: "groqApiKey", placeholder: "gsk_…", href: "https://console.groq.com/keys", test: "groq", shape: /^gsk_/ }) }, { id: "greenference", section: "ai", labelKey: "keys.greenference.label", purposeKey: "keys.purpose.greenference", name: "Greenference", env: ["AI_BOT_GREENFERENCE_API_KEY"],
    words: ["greenference", "green", "open models"], mark: provider("greenference"), kind: "key",
    target: providerKey("greenference", { slot: "greenferenceApiKey", placeholder: "…", placeholderKey: "keys.greenference.placeholder", href: "https://greenference.com/dashboard/tokens", test: "greenference", }) }, { id: "modelgo", section: "ai", labelKey: "keys.modelgo.label", purposeKey: "keys.purpose.modelgo", name: "ModelGo", env: ["AI_BOT_MODELGO_API_KEY"],
    words: ["modelgo", "model go"], mark: provider("modelgo"), kind: "key",
    target: providerKey("modelgo", { slot: "modelgoApiKey", placeholder: "…", placeholderKey: "keys.modelgo.placeholder", href: MODELGO_URL, test: "modelgo", noteKey: "keys.modelgo.note" }) }, { id: "meta", section: "ai", labelKey: "keys.meta.label", purposeKey: "keys.purpose.meta", name: "Meta", env: ["AI_BOT_META_API_KEY"],
    words: ["meta", "muse", "llama"], mark: provider("meta", "meta"), kind: "key",
    target: providerKey("meta", { slot: "metaApiKey", placeholder: "LLM|…", href: "https://dev.meta.ai/docs/authentication", test: "meta", shape: /^LLM\|/ }) }, { id: "deepseek", section: "ai", labelKey: "keys.deepseek.label", purposeKey: "keys.purpose.deepseek", name: "DeepSeek", env: ["AI_BOT_DEEPSEEK_API_KEY"],
    words: ["deepseek", "dsh", "harness", "voice", "speech", "dictation"], mark: provider("deepseekAgent", "deepseek"), kind: "key",
    target: providerKey("deepseek", { slot: "deepseekApiKey", placeholder: "sk-…", href: "https://platform.deepseek.com/api_keys", }) }, { id: "opencodeGo", section: "ai", labelKey: "keys.opencode.label", purposeKey: "keys.purpose.opencodeGo", name: "OpenCode", env: ["OPENCODE_API_KEY"],
    words: ["opencode", "zen", "go"], mark: provider("opencodeGo"), kind: "key",
    target: { patch: (value) => ({ opencodeGo: { apiKey: value } }), slot: "opencodeGoApiKey", saved: (config) => flag(config.opencodeGo),
      placeholder: "…", placeholderKey: "keys.opencode.placeholder", href: "https://opencode.ai/docs/providers/", } }, { id: "opencodeProviders", section: "ai", labelKey: "keys.opencode.otherProviders.title", purposeKey: "keys.purpose.opencodeProviders", name: "OpenCode", env: [],
    words: ["opencode", "venice", "providers", "provider keys"], mark: provider("opencodeGo"), kind: "panel",
    status: (config) => ({ configured: (config.opencodeGo?.providerKeys?.length ?? 0) > 0 }) }, { id: "ollama", section: "servers", labelKey: "ollama.title", purposeKey: "keys.purpose.ollama", name: "Ollama", env: [],
    words: ["ollama", "local", "llama", "ollama pull"], mark: provider("openai-compat", "ollama"), kind: "panel" }, { id: "lmStudio", section: "servers", labelKey: "lmStudio.title", purposeKey: "keys.purpose.lmStudio", name: "LM Studio", env: [],
    words: ["lm studio", "lmstudio", "llm studio", "local", "bionic"], mark: { icon: Server }, kind: "panel" }, { id: "openaiCompat", section: "servers", labelKey: "keys.openaiCompat.label", purposeKey: "keys.purpose.openaiCompat", name: "OpenAI-compatible", env: ["OPENAI_COMPAT_API_KEY", "OPENAI_COMPAT_URL"],
    words: ["openai-compatible", "openai compatible", "together", "venice", "gemini", "google ai studio", "base url", "server", "endpoint"], mark: { icon: Server }, kind: "key",
    target: { patch: (value) => ({ openaiCompat: { key: value } }), slot: "openaiCompatApiKey", saved: (config) => flag(config.openaiCompat), placeholder: "…", placeholderKey: "keys.openaiCompat.placeholder",
      href: "https://platform.openai.com/docs/api-reference", test: "openaiCompat", testAt: (config) => config.openaiCompat?.url, } }, { id: "liveCalls", section: "voice", labelKey: "call.live.key", purposeKey: "keys.purpose.liveCalls", name: "OpenAI", env: [],
    words: ["openai", "live calls", "calls", "voice", "talk", "gpt-live", "read aloud", "speech", "tts"], mark: { icon: Phone }, kind: "uses", uses: "openai" }, { id: "liveKey", section: "voice", labelKey: "keys.label.liveKey", purposeKey: "keys.purpose.liveKey", name: "OpenAI", env: ["AI_BOT_OPENAI_LIVE_KEY"],
    words: ["openai", "live calls", "calls", "voice", "gpt-live", "azure", "foundry"], mark: { icon: Phone }, kind: "key",
    target: { patch: (value) => ({ live: { key: value } }), slot: "openaiLiveKey",
      saved: (config) => flag(config.savedKeys?.openaiLiveKey ?? { configured: config.live?.keySource === "live" }),
      placeholder: "sk-…", href: "https://platform.openai.com/api-keys", shape: OPENAI_SHAPE } }, { id: "geminiTts", section: "voice", labelKey: "keys.label.geminiTts", purposeKey: "keys.purpose.geminiTts", name: "Gemini", env: ["AI_BOT_GEMINI_API_KEY"],
    words: ["google", "gemini", "speech", "voice", "tts"], mark: { icon: AudioLines }, kind: "key",
    target: { patch: (value) => ({ tts: { geminiKey: value } }), slot: "geminiTtsKey",
      saved: (config) => flag(config.savedKeys?.geminiTtsKey), placeholderKey: "voice.gemini.keyPlaceholder", placeholder: "...",
      href: "https://aistudio.google.com/api-keys", } }, { id: "box", section: "computers", labelKey: "keys.boat.label", purposeKey: "keys.purpose.box", name: "boat.dev", env: ["BOX_TOKEN"],
    words: ["boat", "box", "cloud desktop", "cloud computer", "computer", "sandbox"], mark: { icon: Monitor }, kind: "key",
    target: { patch: (value) => ({ box: { token: value } }), slot: "boxToken", verifiedOnSave: true,
      saved: (config) => ({ ...flag(config.box?.included ? undefined : config.box), ...(config.box?.included ? { included: true } : {}) }),
      placeholder: "boat_…", href: "https://docs.boat.dev/api-keys", shape: /^(boat|box)_/, warningKey: "keys.boat.warning" } }, { id: "vps", section: "computers", labelKey: "keys.vps.ownServer", purposeKey: "keys.purpose.vps", name: "VPS", env: [],
    words: ["vps", "ssh", "server", "self-hosted", "computer", "docker"], mark: { icon: Server }, kind: "panel",
    status: (config) => ({ configured: config.vps?.configured === true }) },  { id: "jev", section: "helpers", labelKey: "decider.key.label", purposeKey: "keys.purpose.jev", name: "Jev", env: ["AI_BOT_JEV_API_KEY"],
    words: ["jev", "typesafe", "decisions", "helper", "rooms"], mark: { icon: Zap }, kind: "key",
    target: { patch: (value) => ({ decider: { key: value } }), slot: "jevApiKey", verifiedOnSave: true,
      saved: (config) => ({ ...flag(config.savedKeys?.jevApiKey ?? { configured: config.helpers?.own.jev === true }), ...(config.decider?.included ? { included: true } : {}) }),
      placeholder: "…", placeholderKey: "decider.key.placeholder", href: "https://typesafe.ai", } },    { id: "imageOpenai", section: "helpers", labelKey: "keys.label.imageOpenai", purposeKey: "keys.purpose.imageOpenai", name: "OpenAI", env: ["AI_BOT_OPENAI_IMAGE_KEY"],
    words: ["openai", "image", "images", "pictures", "avatar", "gpt image"], mark: { icon: Image }, kind: "key",
    target: { patch: (value) => ({ imageGen: { key: value } }), slot: "openaiImageApiKey",
      saved: (config) => flag(config.savedKeys?.openaiImageApiKey ?? { configured: config.imageGen?.openaiConfigured === true }),
      placeholder: "sk-…", href: "https://platform.openai.com/api-keys", shape: OPENAI_SHAPE } }, { id: "imageGemini", section: "helpers", labelKey: "keys.label.imageGemini", purposeKey: "keys.purpose.imageGemini", name: "Gemini", env: ["AI_BOT_GEMINI_IMAGE_KEY"],
    words: ["gemini", "google", "nano banana", "image", "images", "pictures"], mark: { icon: Image }, kind: "elsewhere",
    opens: "imageGeneration", whereKey: "keys.where.imageGeneration",
    status: (config) => flag(config.savedKeys?.geminiImageApiKey ?? { configured: config.imageGen?.geminiConfigured === true }) }, { id: "imageCustom", section: "helpers", labelKey: "keys.label.imageCustom", purposeKey: "keys.purpose.imageCustom", name: "Custom", env: ["AI_BOT_CUSTOM_IMAGE_KEY"],
    words: ["image", "images", "pictures", "avatar", "custom"], mark: { icon: Fingerprint }, kind: "elsewhere",
    opens: "imageGeneration", whereKey: "keys.where.imageGeneration",
    status: (config) => flag(config.savedKeys?.customImageApiKey ?? { configured: config.imageGen?.customKeyConfigured === true }) }, {
    id: "customTts", section: "voice", labelKey: "aiServices.compatibleSpeech", purposeKey: "aiServices.customSpeechPurpose", name: "Compatible speech", env: ["AI_BOT_CUSTOM_TTS_KEY"],
    words: ["tts", "chatterbox", "compatible speech", "兼容语音"], mark: { icon: AudioLines }, kind: "elsewhere",
    opens: "speechServices", whereKey: "aiServices.speech", status: (config) => flag(config.savedKeys?.customTtsKey),
  }, {
    id: "siliconflowTts", section: "voice", labelKey: "aiServices.siliconflow", purposeKey: "aiServices.siliconflowPurpose", name: "SiliconFlow", env: ["AI_BOT_SILICONFLOW_TTS_KEY"],
    words: ["tts", "siliconflow", "cosyvoice", "硅基流动", "语音"], mark: { icon: AudioLines }, kind: "elsewhere",
    opens: "speechServices", whereKey: "aiServices.speech", status: (config) => flag(config.savedKeys?.siliconflowTtsKey),
  }, {
    id: "minimaxTts", section: "voice", labelKey: "aiServices.minimax", purposeKey: "aiServices.minimaxPurpose", name: "MiniMax", env: ["AI_BOT_MINIMAX_TTS_KEY"],
    words: ["tts", "minimax", "speech", "海螺", "语音"], mark: { icon: AudioLines }, kind: "elsewhere",
    opens: "speechServices", whereKey: "aiServices.speech", status: (config) => flag(config.savedKeys?.minimaxTtsKey),
  }, {
    id: "imageSeedream", section: "helpers", labelKey: "imageGen.seedream", purposeKey: "imageGen.seedreamPurpose", name: "Seedream", env: ["AI_BOT_SEEDREAM_IMAGE_KEY"],
    words: ["seedream", "doubao", "volcengine", "豆包", "火山", "图片", "image"], mark: { icon: Image }, kind: "elsewhere",
    opens: "imageGeneration", whereKey: "keys.where.imageGeneration", status: (config) => flag(config.savedKeys?.seedreamImageApiKey),
  }, {
    id: "imageBailian", section: "helpers", labelKey: "imageGen.bailian", purposeKey: "imageGen.bailianPurpose", name: "Bailian", env: ["AI_BOT_BAILIAN_IMAGE_KEY"],
    words: ["bailian", "qwen-image", "dashscope", "aliyun", "百炼", "千问", "图片", "image"], mark: { icon: Image }, kind: "elsewhere",
    opens: "imageGeneration", whereKey: "keys.where.imageGeneration", status: (config) => flag(config.savedKeys?.bailianImageApiKey),
  }, {
    id: "imageSiliconflow", section: "helpers", labelKey: "aiServices.siliconflow", purposeKey: "aiServices.nativeImagePurpose", name: "SiliconFlow", env: ["AI_BOT_SILICONFLOW_IMAGE_KEY"],
    words: ["siliconflow", "硅基流动", "图片", "image"], mark: { icon: Image }, kind: "elsewhere",
    opens: "imageGeneration", whereKey: "keys.where.imageGeneration", status: (config) => flag(config.savedKeys?.siliconflowImageApiKey),
  }, {
    id: "qwenTts", section: "voice", labelKey: "aiServices.qwenSpeech", purposeKey: "aiServices.nativeSpeechPurpose", name: "Qwen-TTS", env: ["AI_BOT_QWEN_TTS_KEY"],
    words: ["qwen", "tts", "百炼", "千问", "语音"], mark: { icon: AudioLines }, kind: "elsewhere",
    opens: "speechServices", whereKey: "aiServices.speech", status: (config) => flag(config.savedKeys?.qwenTtsKey),
  }, {
    id: "doubaoTts", section: "voice", labelKey: "aiServices.doubaoSpeech", purposeKey: "aiServices.nativeSpeechPurpose", name: "Doubao Seed TTS", env: ["AI_BOT_DOUBAO_TTS_KEY"],
    words: ["doubao", "seed", "tts", "豆包", "火山", "语音"], mark: { icon: AudioLines }, kind: "elsewhere",
    opens: "speechServices", whereKey: "aiServices.speech", status: (config) => flag(config.savedKeys?.doubaoTtsKey),
  }, {
    id: "tencentTts", section: "voice", labelKey: "aiServices.tencentSpeech", purposeKey: "aiServices.nativeSpeechPurpose", name: "Tencent TTS", env: ["AI_BOT_TENCENT_TTS_SECRET_ID", "AI_BOT_TENCENT_TTS_SECRET_KEY"],
    words: ["tencent", "腾讯", "语音", "secretid", "secretkey"], mark: { icon: AudioLines }, kind: "elsewhere",
    opens: "speechServices", whereKey: "aiServices.speech", status: (config) => flag(config.savedKeys?.tencentTtsSecretKey),
  }, {
    id: "qwenLive", section: "voice", labelKey: "aiServices.qwenLive", purposeKey: "aiServices.nativeLivePurpose", name: "Qwen-Omni Realtime", env: ["AI_BOT_QWEN_LIVE_KEY"],
    words: ["qwen", "omni", "realtime", "千问", "百炼", "通话"], mark: { icon: Phone }, kind: "elsewhere",
    opens: "realtimeServices", whereKey: "aiServices.realtime", status: (config) => flag(config.savedKeys?.qwenLiveKey),
  }, {
    id: "doubaoLive", section: "voice", labelKey: "aiServices.doubaoLive", purposeKey: "aiServices.nativeLivePurpose", name: "Doubao Realtime", env: ["AI_BOT_DOUBAO_LIVE_KEY"],
    words: ["doubao", "realtime", "豆包", "火山", "通话"], mark: { icon: Phone }, kind: "elsewhere",
    opens: "realtimeServices", whereKey: "aiServices.realtime", status: (config) => flag(config.savedKeys?.doubaoLiveKey),
  }];

export function keyEntry(id: KeyId): KeyEntry {
  const entry = KEY_CATALOG.find((candidate) => candidate.id === id);
  if (!entry) throw new Error(`no key ${id}`);
  return entry;
}

/** With Azure OpenAI, a custom endpoint, Fish Audio, Gemini or ElevenLabs chosen for Live calls, the row for their key is about that service:
 * required, and no OpenAI key. With Fish Audio, Gemini or ElevenLabs it is that service's key itself, which its voices use too. */
export function shownKeyEntry(id: KeyId, config: ConfigStatus | null | undefined): KeyEntry {
  const entry = keyEntry(id);
  const provider = config?.live?.provider;
  if (id === "liveKey" && (provider === "qwen" || provider === "doubao")) return { ...keyEntry(provider === "qwen" ? "qwenLive" : "doubaoLive"), id };
  if (id !== "liveKey" || (provider !== "azure" && provider !== "custom" && provider !== "gemini") || !entry.target) return entry;
  const { shape: _openAiShape, ...target } = entry.target;
  
  if (provider === "gemini") {
    return { ...entry, name: "Gemini", labelKey: "keys.label.geminiTts", purposeKey: "keys.purpose.liveKeyGemini", target: keyEntry("geminiTts").target };
  }
  
  if (provider === "custom") {
    const { href: _openAiPage, ...own } = target;
    return { ...entry, name: "Custom endpoint", labelKey: "call.live.customKeyField", purposeKey: "keys.purpose.liveKeyCustom", target: { ...own, placeholder: "…" } };
  }
  return { ...entry, name: "Azure OpenAI", labelKey: "call.live.azureKeyField", purposeKey: "keys.purpose.liveKeyAzure", target: { ...target, placeholder: "…", href: "https://portal.azure.com" } };
}

export function keySection(entry: KeyEntry) {
  return KEY_SECTIONS.find((section) => section.id === entry.section)!;
}

export function savedState(entry: KeyEntry, config: ConfigStatus | null | undefined): SavedState {
  if (!config) return { configured: false };
  if (entry.uses) return savedState(keyEntry(entry.uses), config);
  return entry.target?.saved(config) ?? entry.status?.(config) ?? { configured: false };
}

/** With Azure, a custom endpoint, Fish Audio, Gemini or ElevenLabs chosen, Live calls do not use the OpenAI key the Live calls row points at, so that row is
 * hidden. */
export function keyHidden(id: KeyId, config: ConfigStatus | null | undefined): boolean {
  if (id === "onePassword" || id === "workersAi" || id === "openrouterHelper" || id === "customDecider") return true;
  if (id === "openaiCompat") return true;
  const provider = config?.live?.provider;
  return id === "liveCalls" && (provider === "azure" || provider === "custom" || provider === "gemini" || provider === "qwen" || provider === "doubao");
}

/** With `config`, the row is matched as shown: the Live key row by the provider Live calls use. */
export function keyMatches(entry: KeyEntry, query: string, config?: ConfigStatus | null): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const shown = config ? shownKeyEntry(entry.id, config) : entry;
  return [t(shown.labelKey), t(shown.purposeKey), t(keySection(shown).titleKey), shown.name, ...shown.words].some((part) => part.toLowerCase().includes(q));
}

export function looksLikeOtherKey(entry: KeyEntry, value: string): KeyEntry | null {
  const key = value.trim();
  const own = entry.uses ? keyEntry(entry.uses) : entry;
  if (!key || own.target?.shape?.test(key)) return null;
  return KEY_CATALOG.find((other) => other.name !== own.name && other.target?.shape?.test(key)) ?? null;
}

const INSTANCE_KEYS: Readonly<Record<string, KeyId>> = {
  openai: "openai", claudeApi: "anthropic", xaiApi: "xai", grok: "xai", openrouter: "openrouter", mistral: "mistral", cerebras: "cerebras",
  groq: "groq", greenference: "greenference", modelgo: "modelgo", meta: "meta", deepseek: "deepseek", opencodeGo: "opencodeGo", openaiCompat: "openaiCompat",
};

export function keyForInstance(instanceId: string | undefined): KeyId | undefined {
  return instanceId ? INSTANCE_KEYS[instanceId] : undefined;
}
