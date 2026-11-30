import { useEffect, useRef, useState } from "react";
import { api, type ConfigStatus } from "@/state/store";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { t } from "@/lib/i18n";
import { ConnectionCard, type ConnectionDraft, type ServiceProvider } from "./ConnectionCard";
import { SettingRow, SettingsGroup, SettingsRows } from "../SettingsPrimitives";
import { VoiceEveryReplySetting } from "../VoiceEveryReplySetting";
import { DOUBAO_SPEECH, QWEN_SPEECH, TENCENT_SPEECH, MINIMAX_SPEECH, SILICONFLOW_SPEECH } from "../../../shared/speech-services";
import { speaker } from "@/lib/tts";
import { useSpeech } from "@/lib/tts/useSpeech";

const credentials = [
  { provider: "qwen", field: "qwenKey", slot: "qwenTtsKey" },
  { provider: "doubao", field: "doubaoKey", slot: "doubaoTtsKey" },
  { provider: "tencent", field: "tencentSecretKey", slot: "tencentTtsSecretKey" },
  { provider: "gemini", field: "geminiKey", slot: "geminiTtsKey" },
  { provider: "chatterbox", field: "customKey", slot: "customTtsKey" },
  { provider: "siliconflow", field: "siliconflowKey", slot: "siliconflowTtsKey" },
  { provider: "minimax", field: "minimaxKey", slot: "minimaxTtsKey" },
] as const;

export function SpeechServiceSettings({ showHeading = true, showDescription = true }: { showHeading?: boolean; showDescription?: boolean }) {
  const config = useStoreSelector((state) => state.config), dispatch = useStoreDispatch();
  const speech = config?.tts;
  const fixedModel = t("aiServices.providerDefault");
  const providers: ServiceProvider[] = [
    { provider: "none", name: "—", url: "", model: "", off: true },
    { provider: "openai", name: "OpenAI", url: "wss://api.openai.com/v1/realtime", model: "gpt-realtime-2.1-mini", voice: "marin", fixedUrl: true, fixedModel: true, keyNote: t("aiServices.sharedOpenaiSpeech") },
    { provider: "xai", name: "Grok (xAI)", url: "https://api.x.ai/v1", model: fixedModel, voice: "ara", fixedUrl: true, fixedModel: true, keyNote: t("aiServices.sharedXai") },
    { provider: "gemini", name: "Gemini", url: "https://generativelanguage.googleapis.com/v1beta", model: "gemini-3.8-flash-lite-tts", voice: "Kore", fixedUrl: true, keyNote: t("aiServices.sharedGemini") },
    { provider: "deepseek", name: "DeepSeek", url: "https://api.deepseek.com/v1", model: fixedModel, voice: "stella", fixedUrl: true, fixedModel: true },
    { provider: "siliconflow", name: t("aiServices.siliconflow"), ...SILICONFLOW_SPEECH, fixedUrl: true, savedKey: config?.savedKeys?.siliconflowTtsKey?.configured,
      models: SILICONFLOW_SPEECH.models.map((id) => ({ id, name: id })), voices: SILICONFLOW_SPEECH.voices.map((id) => ({ id, name: id })), modelHint: t("aiServices.speechModelHint") },
    { provider: "minimax", name: "MiniMax", ...MINIMAX_SPEECH, fixedUrl: true, savedKey: config?.savedKeys?.minimaxTtsKey?.configured,
      models: MINIMAX_SPEECH.models.map((id) => ({ id, name: id })), voices: MINIMAX_SPEECH.voices.map(({ id, labelKey }) => ({ id, name: t(labelKey) })), modelHint: t("aiServices.speechModelHint") },
    { provider: "qwen", name: t("aiServices.qwenSpeech"), ...QWEN_SPEECH, url: speech?.qwenUrl || QWEN_SPEECH.url, savedKey: config?.savedKeys?.qwenTtsKey?.configured,
      models: QWEN_SPEECH.models.map((id) => ({ id, name: id })), voices: QWEN_SPEECH.voices.map((id) => ({ id, name: id })), keyNote: t("aiServices.qwenRegion"), modelHint: t("aiServices.speechModelHint") },
    { provider: "doubao", name: t("aiServices.doubaoSpeech"), ...DOUBAO_SPEECH, fixedUrl: true, savedKey: config?.savedKeys?.doubaoTtsKey?.configured,
      models: DOUBAO_SPEECH.models.map((id) => ({ id, name: id })), voices: DOUBAO_SPEECH.voices.map((id) => ({ id, name: id })), keyNote: t("aiServices.doubaoSpeechKey"), modelHint: t("aiServices.speechModelHint") },
    { provider: "tencent", name: t("aiServices.tencentSpeech"), ...TENCENT_SPEECH, fixedUrl: true, fixedModel: true, hideModel: true, account: "", accountLabel: "SecretId", secretAccount: true, keyLabel: "SecretKey",
      savedAccount: config?.savedKeys?.tencentTtsSecretId?.configured, savedKey: config?.savedKeys?.tencentTtsSecretKey?.configured,
      models: TENCENT_SPEECH.models.map((id) => ({ id, name: id })), voices: TENCENT_SPEECH.voices.map((id) => ({ id, name: id })), keyNote: t("aiServices.tencentCredentials") },
    { provider: "chatterbox", name: t("aiServices.compatibleSpeech"), url: "", model: "chatterbox-turbo", voice: "default", optionalKey: true },
  ];
  const provider = speech?.provider === "system" ? "none" : speech?.provider ?? "none";
  const preset = providers.find((entry) => entry.provider === provider)!;
  const credential = credentials.find((entry) => entry.provider === provider);
  const hasKey = provider === "openai" ? config?.openai?.configured === true : provider === "xai" ? config?.xai?.configured === true
    : provider === "deepseek" ? config?.deepseek?.configured === true : credential ? config?.savedKeys?.[credential.slot]?.configured === true : false;
  const save = async (draft: ConnectionDraft) => {
    const key = draft.key ? { key: draft.key } : undefined;
    const scopedCredential = credentials.find((entry) => entry.provider === draft.provider);
    const body = { tts: { provider: draft.provider, voice: draft.voice,
      ...(scopedCredential ? { model: draft.model, ...(draft.key ? { [scopedCredential.field]: draft.key } : {}) } : {}),
      ...(draft.provider === "qwen" ? { qwenUrl: draft.url } : {}),
      ...(draft.provider === "tencent" && draft.account ? { tencentSecretId: draft.account } : {}),
      ...(draft.provider === "chatterbox" ? { baseUrl: draft.url, ...(draft.url !== speech?.baseUrl ? { customKey: draft.key } : {}) } : {}) },
      ...(draft.provider === "openai" && key ? { openai: key } : {}), ...(draft.provider === "xai" && key ? { xai: key } : {}), ...(draft.provider === "deepseek" && key ? { deepseek: key } : {}) };
    const next = await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify(body) });
    dispatch({ type: "configStatus", config: next });
  };
  return <SettingsGroup label={showHeading ? t("aiServices.speech") : undefined} description={showDescription ? t("aiServices.speechLine") : undefined} block="speech-service">
    <SettingsRows><ConnectionCard id="speech" title={t("aiServices.connection")} providers={providers} configured={speech?.configured === true} hasKey={hasKey} focusKeys={["openai", "geminiTts", "customTts", "siliconflowTts", "minimaxTts", "qwenTts", "doubaoTts", "tencentTts", "xai", "deepseek"]}
      focusProviders={{ openai: "openai", geminiTts: "gemini", customTts: "chatterbox", siliconflowTts: "siliconflow", minimaxTts: "minimax", qwenTts: "qwen", doubaoTts: "doubao", tencentTts: "tencent", xai: "xai", deepseek: "deepseek" }}
      connection={{ provider, url: provider === "chatterbox" ? speech?.baseUrl ?? "" : preset.url, model: credential ? speech?.model || preset.model : preset.model, voice: speech?.voice || preset.voice, ...(preset.account !== undefined ? { account: preset.account } : {}) }} onSave={save}
      onRemove={hasKey ? async () => {
        const next = await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify(provider === "tencent" ? { tts: { tencentSecretId: "", tencentSecretKey: "" } } : credential ? { tts: { [credential.field]: "" } } : { [provider]: { key: "" } }) });
        dispatch({ type: "configStatus", config: next });
      } : undefined} />
      <SpeechPreview speech={speech} /><VoiceEveryReplySetting alignWithIcons={false} />
    </SettingsRows>
  </SettingsGroup>;
}

const PREVIEW_ID = "settings-speech-preview";

function SpeechPreview({ speech }: { speech: ConfigStatus["tts"] }) {
  const playback = useSpeech();
  const [error, setError] = useState("");
  const generation = useRef(0);
  const active = playback.botId === PREVIEW_ID && playback.status !== "idle";
  useEffect(() => {
    setError("");
    return () => {
      generation.current += 1;
      if (speaker.state.botId === PREVIEW_ID) speaker.stop();
    };
  }, [speech?.provider, speech?.model, speech?.voice, speech?.ready, speech?.qwenUrl]);
  const preview = async () => {
    const current = ++generation.current;
    setError("");
    if (active) { speaker.stop(); return; }
    await speaker.speak(t("voice.sample"), { botId: PREVIEW_ID });
    if (generation.current === current) setError(speaker.state.error ?? "");
  };
  return <SettingRow title={t("aiServices.previewSpeech")} subtitle={error ? <span role="alert" className="text-danger">{error}</span> : t("aiServices.previewSpeechHint")}>
    <button type="button" data-speech-preview className="ui-button ui-button-sm" disabled={!active && !speech?.ready} onClick={() => void preview()}>
      {t(active ? "aiServices.stopPreview" : "voice.try")}
    </button>
  </SettingRow>;
}
