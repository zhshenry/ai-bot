import type { AppConfig } from "./config.ts";
import { usableLiveKey } from "./live-config.ts";

/** Security: a hint is the last four characters of a key long enough that four reveal nothing useful, and only admins
 * receive one; withoutKeyHints() takes every hint off what a client session is sent. */
const HINT_MIN_LENGTH = 12;

export function keyHint(secret: string | undefined | null): { last4?: string } {
  const value = secret?.trim() ?? "";
  return value.length >= HINT_MIN_LENGTH ? { last4: value.slice(-4) } : {};
}

export function keyStatus(secret: string | undefined | null): { configured: boolean; last4?: string } {
  return { configured: Boolean(secret?.trim()), ...keyHint(secret) };
}

export function nestedKeyStatus(cfg: AppConfig) {
  return {
    geminiTtsKey: keyStatus(cfg.tts?.geminiKey),
    customTtsKey: keyStatus(cfg.tts?.customKey),
    siliconflowTtsKey: keyStatus(cfg.tts?.siliconflowKey),
    siliconflowImageApiKey: keyStatus(cfg.imageGen?.siliconflowKey),
    qwenTtsKey: keyStatus(cfg.tts?.qwenKey),
    doubaoTtsKey: keyStatus(cfg.tts?.doubaoKey),
    tencentTtsSecretId: keyStatus(cfg.tts?.tencentSecretId),
    tencentTtsSecretKey: keyStatus(cfg.tts?.tencentSecretKey),
    qwenLiveKey: keyStatus(cfg.live?.qwenKey),
    doubaoLiveKey: keyStatus(cfg.live?.doubaoKey),
    minimaxTtsKey: keyStatus(cfg.tts?.minimaxKey),
    jevApiKey: keyStatus(cfg.decider?.key),
    openaiImageApiKey: keyStatus(cfg.imageGen?.key),
    customImageApiKey: keyStatus(cfg.imageGen?.customApiKey),
    geminiImageApiKey: keyStatus(cfg.imageGen?.geminiKey),
    seedreamImageApiKey: keyStatus(cfg.imageGen?.seedreamKey),
    bailianImageApiKey: keyStatus(cfg.imageGen?.bailianKey),
    openaiLiveKey: keyStatus(usableLiveKey(cfg.live)),
  };
}

export function withoutKeyHints<T>(status: T): T {
  if (Array.isArray(status)) return status.map(withoutKeyHints) as T;
  if (!status || typeof status !== "object") return status;
  return Object.fromEntries(Object.entries(status).flatMap(([name, value]) => name === "last4" ? [] : [[name, withoutKeyHints(value)]])) as T;
}
