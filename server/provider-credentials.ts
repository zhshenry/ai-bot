import { QWEN_SPEECH, qwenSpeechUrl } from "../shared/speech-services.ts";
import { QWEN_LIVE, DOUBAO_LIVE } from "../shared/domestic-live.ts";
import { WORKSPACE_CREDENTIALS } from "../electron/workspace-credentials.mjs";
import type { CredentialScope } from "./credential-scope.ts";
import { liveKeyTarget } from "./live-config.ts";
import type { LiveConfig } from "./live-config.ts";
import { BAILIAN_IMAGE_URL, SEEDREAM_IMAGE_URL } from "../shared/image-generation.ts";

export const PROVIDER_CREDENTIALS = [...WORKSPACE_CREDENTIALS];

export function providerCredentialScope(section: string, field: string, config: Record<string, unknown>): CredentialScope {
  const url = section === "imageGen" && field === "seedreamKey" ? config.seedreamUrl || SEEDREAM_IMAGE_URL
    : section === "imageGen" && field === "bailianKey" ? config.bailianUrl || BAILIAN_IMAGE_URL
    : section === "tts" && field === "qwenKey" ? qwenSpeechUrl(typeof config.qwenUrl === "string" ? config.qwenUrl : QWEN_SPEECH.url)
    : section === "live" && field === "qwenKey" ? config.qwenUrl || QWEN_LIVE.url
    : section === "live" && field === "doubaoKey" ? `${DOUBAO_LIVE.url}:${config.doubaoAppId ?? ""}`
    : section === "live" ? liveKeyTarget(config as LiveConfig) : section === "tts" && field === "customKey" ? config.baseUrl : field.toLowerCase().startsWith("custom") ? config.customUrl : config.url;
  return { kind: "provider", owner: `${section}/${field}`, target: JSON.stringify([url ?? "", ""]), field };
}

export function instanceCredentialTarget(entry: Record<string, unknown>): string {
  const config = entry.config as Record<string, unknown> | undefined;
  const environment = entry.environment as Record<string, unknown> | undefined;
  const routing = Object.entries(environment ?? {}).filter(([name]) => /(?:BASE_URL|API_URL|ENDPOINT)$/u.test(name)).sort(([a], [b]) => a.localeCompare(b));
  return JSON.stringify([entry.driver, config?.url ?? "", config?.cli ?? "", routing]);
}

export const instanceSecretField = (name: string): boolean => /(?:KEY|TOKEN|SECRET|PASSWORD|AUTH|CREDENTIAL)/iu.test(name);
