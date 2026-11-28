import { DEEPSEEK_RECORDING_MAX_MS } from "../../shared/deepseek-voice";
import { keyEntry, savedState } from "@/components/keys/key-catalog";
import type { ConfigStatus } from "@/state/store";
import { desktopCapabilitiesNow } from "./desktop";
import { recordedSpeech, type SpeechBridge } from "./recorded-speech";

export const CALL_ENDPOINT_MS = 1_700;
const deepseekSpeech: SpeechBridge = {
  ...recordedSpeech,
  speechStart: (options) => recordedSpeech.speechStart({ ...options, maxMs: DEEPSEEK_RECORDING_MAX_MS }),
};
const deepseekHears = (config: ConfigStatus | null | undefined) => config?.tts?.provider === "deepseek";
export const pageRecords = (capabilities: DesktopCapabilities, config: ConfigStatus | null | undefined) => capabilities.dictation.engine === "server-speech" || (capabilities.dictation.available && deepseekHears(config));
export function speechBridge(config: ConfigStatus | null | undefined): SpeechBridge | Window["ogb"] {
  return pageRecords(desktopCapabilitiesNow(), config) ? deepseekSpeech : globalThis.window?.ogb;
}
export const recordsClips = (bridge: SpeechBridge | Window["ogb"]) => bridge === recordedSpeech || bridge === deepseekSpeech;
export function stopListening(): void {
  void recordedSpeech.speechStop();
  void globalThis.window?.ogb?.speechStop?.();
}
export function serverListeningReady(config: ConfigStatus | null | undefined): boolean {
  return deepseekHears(config) && savedState(keyEntry("deepseek"), config).configured;
}
export function missingListenKey(capabilities: DesktopCapabilities, config: ConfigStatus | null | undefined): "deepseek" | null {
  return pageRecords(capabilities, config) && !serverListeningReady(config) ? "deepseek" : null;
}
export function listensHere(capabilities: DesktopCapabilities, config: ConfigStatus | null | undefined): boolean {
  return capabilities.dictation.available && missingListenKey(capabilities, config) === null;
}
