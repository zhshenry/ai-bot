import { useEffect, useState } from "react";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { api, type ConfigStatus } from "@/state/store";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { BAILIAN_IMAGE_URL, SEEDREAM_IMAGE_URL, IMAGE_COMPLEXITIES, IMAGE_DEFAULT_MODELS, IMAGE_MAX_PER_TURN_DEFAULT, IMAGE_MODEL_CHOICES, supportsImageComplexity, type ImageProvider, type ImageProviderTest } from "../../shared/image-generation";
import { ConnectionCard, type ConnectionDraft, type ServiceProvider } from "./ai-services/ConnectionCard";
import { Select } from "./Select";
import { SettingRow, SettingsGroup, SettingsRows } from "./SettingsPrimitives";

const PROVIDERS: readonly ServiceProvider[] = [
  { provider: "none", name: "—", url: "", model: "", off: true },
  { provider: "openai", name: "OpenAI", url: "https://api.openai.com/v1", model: IMAGE_DEFAULT_MODELS.openai, fixedUrl: true },
  { provider: "xai", name: "Grok (xAI)", url: "https://api.x.ai/v1", model: IMAGE_DEFAULT_MODELS.xai, fixedUrl: true },
  { provider: "gemini", name: "Gemini", url: "https://generativelanguage.googleapis.com/v1beta/openai", model: IMAGE_DEFAULT_MODELS.gemini, fixedUrl: true },
  { provider: "openrouter", name: "OpenRouter", url: "https://openrouter.ai/api/v1", model: IMAGE_DEFAULT_MODELS.openrouter, fixedUrl: true },
  { provider: "siliconflow", name: "SiliconFlow", url: "https://api.siliconflow.cn/v1", model: IMAGE_DEFAULT_MODELS.siliconflow, fixedUrl: true },
  { provider: "seedream", name: "Seedream", url: SEEDREAM_IMAGE_URL, model: IMAGE_DEFAULT_MODELS.seedream },
  { provider: "bailian", name: "Bailian / Qwen-Image", url: BAILIAN_IMAGE_URL, model: IMAGE_DEFAULT_MODELS.bailian },
  { provider: "custom", name: "OpenAI Images compatible", url: "", model: "", optionalKey: true },
];
const FOCUS_PROVIDERS = { imageOpenai: "openai", imageGemini: "gemini", imageCustom: "custom", imageSeedream: "seedream", imageBailian: "bailian", imageSiliconflow: "siliconflow" } as const;
const FOCUS_KEYS = ["imageOpenai", "imageGemini", "imageCustom", "imageSeedream", "imageBailian", "imageSiliconflow"] as const;

export function ImageGenerationSettings() {
  const config = useStoreSelector((state) => state.config), dispatch = useStoreDispatch();
  const [catalog, setCatalog] = useState<{ source: "openrouter" | "builtin"; models: { id: string; name: string }[] } | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const status = config?.imageGen;
  const primary = status?.primary ?? { provider: status?.provider ?? "openai", model: status?.model ?? IMAGE_DEFAULT_MODELS.openai, configured: status?.configured === true };
  const fallback = status?.fallback;
  const usesOpenRouter = primary.provider === "openrouter" || fallback?.provider === "openrouter";
  useEffect(() => {
    if (!usesOpenRouter) return;
    let active = true;
    api<NonNullable<typeof catalog>>("/api/images/openrouter-models").then((next) => { if (active) setCatalog(next); }, () => { if (active) setCatalog({ source: "builtin", models: [] }); });
    return () => { active = false; };
  }, [usesOpenRouter]);
  const providers = PROVIDERS.map((entry) => ({ ...entry,
    name: entry.provider === "siliconflow" ? t("aiServices.siliconflow") : entry.provider === "seedream" ? t("imageGen.seedream") : entry.provider === "bailian" ? t("imageGen.bailian") : entry.provider === "custom" ? t("aiServices.compatibleImages") : entry.name,
    url: entry.provider === "seedream" ? status?.seedreamUrl || SEEDREAM_IMAGE_URL : entry.provider === "bailian" ? status?.bailianUrl || BAILIAN_IMAGE_URL : entry.url,
    savedKey: entry.provider === "siliconflow" ? status?.siliconflowConfigured : entry.provider === "seedream" ? status?.seedreamConfigured : entry.provider === "bailian" ? status?.bailianConfigured : undefined,
    keyNote: entry.provider === "bailian" ? t("imageGen.bailianKeyNote") : entry.provider === "seedream" ? t("imageGen.nativeKeyNote") : entry.provider === "xai" ? t("aiServices.sharedXai") : entry.provider === "openrouter" ? t("aiServices.sharedOpenrouter") : undefined,
    models: entry.provider === "openrouter" && catalog?.source === "openrouter" ? catalog.models : IMAGE_MODEL_CHOICES[entry.provider as ImageProvider],
    modelHint: entry.provider === "siliconflow" ? t("imageGen.siliconflowModelHint") : entry.provider === "seedream" ? t("imageGen.seedreamModelHint") : entry.provider === "bailian" ? t("imageGen.bailianModelHint") : entry.provider === "openrouter" && catalog?.source === "builtin" ? t("decider.model.builtinNote") : undefined,
  }));
  const save = async (patch: object) => { const next = await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify(patch) }); dispatch({ type: "configStatus", config: next }); };
  const saveOption = async (patch: object) => {
    setBusy(true); setError("");
    try { await save({ imageGen: patch }); } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  };
  const keyFor = (provider: ImageProvider) => provider === "siliconflow" ? status?.siliconflowConfigured === true : provider === "openai" ? status?.openaiConfigured === true : provider === "gemini" ? status?.geminiConfigured === true
    : provider === "xai" ? status?.xaiConfigured === true : provider === "openrouter" ? status?.openrouterConfigured === true : provider === "seedream" ? status?.seedreamConfigured === true : provider === "bailian" ? status?.bailianConfigured === true : provider === "custom" && status?.customKeyConfigured === true;
  const saveSlot = async (slot: "primary" | "fallback", draft: ConnectionDraft) => {
    if (slot === "fallback" && draft.provider === "none") return save({ imageGen: { fallback: null } });
    const provider = draft.provider as ImageProvider;
    const imageGen = { [slot]: { provider, model: draft.model }, ...(slot === "primary" && fallback?.provider === provider ? { fallback: null } : {}), ...(provider === "custom" ? { customUrl: draft.url, customModel: draft.model } : {}),
      ...(draft.key && provider === "siliconflow" ? { siliconflowKey: draft.key } : {}), ...(draft.key && provider === "openai" ? { key: draft.key } : {}), ...(draft.key && provider === "gemini" ? { geminiKey: draft.key } : {}),
      ...(provider === "seedream" ? { seedreamUrl: draft.url, ...(draft.key ? { seedreamKey: draft.key } : {}) } : {}),
      ...(provider === "bailian" ? { bailianUrl: draft.url, ...(draft.key ? { bailianKey: draft.key } : {}) } : {}),
      ...(provider === "custom" && (draft.key || draft.url !== status?.customUrl) ? { customApiKey: draft.key } : {}) };
    await save({ imageGen, ...(draft.key && provider === "xai" ? { xai: { key: draft.key } } : {}), ...(draft.key && provider === "openrouter" ? { openrouter: { key: draft.key } } : {}) });
  };
  const card = (slot: "primary" | "fallback") => {
    const saved = slot === "primary" ? primary : fallback ?? { provider: "none" as const, model: "", configured: false };
    const preset = providers.find((entry) => entry.provider === saved.provider)!;
    const focusKeys = FOCUS_KEYS.filter((key) => slot === "primary" ? FOCUS_PROVIDERS[key] !== fallback?.provider : FOCUS_PROVIDERS[key] === fallback?.provider);
    return <ConnectionCard id={`images-${slot}`} title={t(slot === "primary" ? "imageGen.primary.label" : "imageGen.fallback.label")}
      connection={{ provider: saved.provider, url: saved.provider === "custom" ? status?.customUrl ?? "" : preset.url, model: saved.model }}
      providers={slot === "fallback" ? providers.filter((entry) => entry.provider !== primary.provider || entry.provider === "none") : providers}
      hasKey={keyFor(saved.provider)} configured={saved.configured} onSave={(draft) => saveSlot(slot, draft)}
      onRemove={saved.provider === "none" ? undefined : () => save(saved.provider === "xai" || saved.provider === "openrouter" ? { [saved.provider]: { key: "" } } : { imageGen: { [saved.provider === "siliconflow" ? "siliconflowKey" : saved.provider === "openai" ? "key" : saved.provider === "gemini" ? "geminiKey" : saved.provider === "seedream" ? "seedreamKey" : saved.provider === "bailian" ? "bailianKey" : "customApiKey"]: "" } })}
      onTest={saved.provider === "none" ? undefined : async () => {
        const result = await api<ImageProviderTest>("/api/images/test", { method: "POST", body: JSON.stringify({ provider: saved.provider }) });
        if (!result.ok) throw new Error(result.reason === "model_missing" ? t("imageGen.test.modelMissing", { model: result.model }) : t(result.reason === "no_key" ? "imageGen.key.missing" : result.reason === "no_url" ? "imageGen.test.noUrl" : `imageGen.test.${result.reason}`));
        if (result.freeTier) throw new Error(t("imageGen.test.noCredit"));
        if (result.check === "configuration") return t("imageGen.test.configurationOnly");
        return t(saved.provider === "openrouter" ? "imageGen.test.okOpenrouter" : "imageGen.test.ok");
      }} focusKeys={focusKeys} focusProviders={FOCUS_PROVIDERS} />;
  };
  return <SettingsGroup label={t("settings.ai.images")} description={t("imageGen.introShort")} block="images">
    <div className="flex min-w-0 flex-col gap-3">{card("primary")}{card("fallback")}
      <SettingsRows><SettingRow title={t("imageGen.maxPerTurn.label")} subtitle={t("imageGen.maxPerTurn.help")}>
        <Select aria-label={t("imageGen.maxPerTurn.label")} disabled={busy} value={String(status?.maxPerTurn ?? IMAGE_MAX_PER_TURN_DEFAULT)} onChange={(event) => void saveOption({ maxPerTurn: Number(event.target.value) })}>
          {Array.from({ length: 10 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count}</option>)}
        </Select>
      </SettingRow>
      {[primary, fallback].some((slot) => slot && supportsImageComplexity(slot)) && <SettingRow title={t("imageGen.complexity.label")} subtitle={t("imageGen.complexity.help")}>
        <Select aria-label={t("imageGen.complexity.label")} disabled={busy} value={status?.complexity ?? "high"} onChange={(event) => void saveOption({ complexity: event.target.value })}>
          {IMAGE_COMPLEXITIES.map((level) => <option key={level} value={level}>{t(`imageGen.complexity.${level}` as LocaleKey)}</option>)}
        </Select>
      </SettingRow>}
      {error && <p role="alert" className="px-4 pb-3 text-[13px] text-danger">{error}</p>}
      </SettingsRows>
    </div>
  </SettingsGroup>;
}
