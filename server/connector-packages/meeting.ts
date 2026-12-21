import { activeConnector } from "./runtime.ts";

export function tmeetToolEnvironment(): Record<string, string> {
  const current = activeConnector("tmeet");
  // Override inherited variables even for legacy connections. Only a verified package supplies code.
  const code = current?.adapter ? Buffer.from(current.adapter).toString("base64") : "";
  const env = { AI_BOT_TMEET_ADAPTER: code.slice(0, 24000), AI_BOT_TMEET_ADAPTER_TAIL: code.slice(24000) };
  if (!current || !("meetingDataKeys" in current.config)) return env;
  return {
    ...env,
    AI_BOT_TMEET_DATA_KEYS: JSON.stringify(current.config.meetingDataKeys),
    AI_BOT_TMEET_READ_ONLY: current.tools.includes("write") ? "0" : "1",
  };
}
