import { api, type ConfigStatus } from "@/state/store";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { t } from "@/lib/i18n";
import { ConnectionCard, type ConnectionDraft, type ServiceProvider } from "./ConnectionCard";
import { SettingsGroup } from "../SettingsPrimitives";
import { DOUBAO_LIVE, QWEN_LIVE } from "../../../shared/domestic-live";

const PROVIDERS: readonly ServiceProvider[] = [
  { provider: "openai", name: "OpenAI", url: "https://api.openai.com/v1", model: "gpt-live-1", fixedUrl: true },
  { provider: "azure", name: "Azure OpenAI", url: "", model: "gpt-live-1" },
  { provider: "gemini", name: "Gemini", url: "https://generativelanguage.googleapis.com/v1beta", model: "gemini-3.8-live", fixedUrl: true },
  { provider: "custom", name: "OpenAI Realtime compatible", url: "", model: "" },
];

export function RealtimeServiceSettings({ showHeading = true, showDescription = true }: { showHeading?: boolean; showDescription?: boolean }) {
  const config = useStoreSelector((state) => state.config), dispatch = useStoreDispatch();
  const live = config?.live;
  const provider = live?.provider === "off" ? "openai" : live?.provider ?? "openai";
  const providers: ServiceProvider[] = [...PROVIDERS.map((entry) => entry.provider === "custom" ? { ...entry, name: t("aiServices.compatibleRealtime") } : entry.provider === "gemini" ? { ...entry, keyNote: t("aiServices.sharedGemini") } : entry.provider === "azure" ? { ...entry, modelLabel: t("call.live.azureDeployment") } : entry),
    { provider: "qwen", name: t("aiServices.qwenLive"), ...QWEN_LIVE, url: live?.qwenUrl || QWEN_LIVE.url, savedKey: config?.savedKeys?.qwenLiveKey?.configured,
      models: QWEN_LIVE.models.map((id) => ({ id, name: id })), voices: QWEN_LIVE.voices.map((id) => ({ id, name: id })), keyNote: t("aiServices.qwenLiveAddress") },
    { provider: "doubao", name: t("aiServices.doubaoLive"), ...DOUBAO_LIVE, fixedUrl: true, account: live?.doubaoAppId || "", accountLabel: "App ID", keyLabel: "Access Token",
      savedKey: config?.savedKeys?.doubaoLiveKey?.configured, models: DOUBAO_LIVE.models.map((id) => ({ id, name: id })), voices: DOUBAO_LIVE.voices.map((id) => ({ id, name: id })), keyNote: t("aiServices.doubaoLiveKey") },
  ];
  const preset = providers.find((entry) => entry.provider === provider)!;
  const domestic = provider === "qwen" || provider === "doubao";
  const hasKey = provider === "qwen" ? config?.savedKeys?.qwenLiveKey?.configured === true : provider === "doubao" ? config?.savedKeys?.doubaoLiveKey?.configured === true
    : provider === "gemini" ? config?.savedKeys?.geminiTtsKey?.configured === true : live?.keySource === "live" || live?.keySource === "openai";
  const save = async (draft: ConnectionDraft) => {
    const next = await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ live: { provider: draft.provider,
      ...(draft.provider === "openai" || draft.provider === "gemini" || draft.provider === "qwen" || draft.provider === "doubao" ? { model: draft.model } : {}),
      ...(draft.provider === "qwen" ? { qwenUrl: draft.url, domesticVoice: draft.voice, ...(draft.key ? { qwenKey: draft.key } : {}) } : {}),
      ...(draft.provider === "doubao" ? { doubaoAppId: draft.account, domesticVoice: draft.voice, ...(draft.key ? { doubaoKey: draft.key } : {}) } : {}),
      ...(draft.provider === "azure" ? { azureEndpoint: draft.url, azureDeployment: draft.model } : {}),
      ...(draft.provider === "custom" ? { customEndpoint: draft.url, customModel: draft.model } : {}),
      ...(draft.key && !["gemini", "qwen", "doubao"].includes(draft.provider) ? { key: draft.key } : {}) }, ...(draft.key && draft.provider === "gemini" ? { tts: { geminiKey: draft.key } } : {}) }) });
    dispatch({ type: "configStatus", config: next });
  };
  return <SettingsGroup label={showHeading ? t("aiServices.realtime") : undefined} description={showDescription ? t("aiServices.realtimeLine") : undefined} block="realtime-service">
    <ConnectionCard id="realtime" title={t("aiServices.connection")} providers={providers} configured={live?.configured === true} hasKey={hasKey} focusKeys={["liveKey", "liveCalls", "qwenLive", "doubaoLive"]} focusProviders={{ qwenLive: "qwen", doubaoLive: "doubao" }}
      keyNote={provider === "gemini" ? t("aiServices.sharedGemini") : live?.keySource === "openai" ? t("aiServices.sharedOpenaiCalls") : undefined}
      connection={{ provider, url: provider === "azure" ? live?.azureEndpoint ?? "" : provider === "custom" ? live?.customEndpoint ?? "" : preset.url,
        model: provider === "azure" ? live?.azureDeployment || preset.model : provider === "custom" ? live?.customModel || "" : live?.model || preset.model,
        ...(domestic ? { voice: live?.domesticVoice || preset.voice } : {}), ...(provider === "doubao" ? { account: live?.doubaoAppId || "" } : {}) }} onSave={save}
      onRemove={hasKey ? async () => {
        const body = provider === "qwen" ? { live: { qwenKey: "" } } : provider === "doubao" ? { live: { doubaoKey: "" } } : provider === "gemini" ? { tts: { geminiKey: "" } } : live?.keySource === "openai" ? { openai: { key: "" } } : { live: { key: "" } };
        const next = await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify(body) }); dispatch({ type: "configStatus", config: next });
      } : undefined} />
  </SettingsGroup>;
}
