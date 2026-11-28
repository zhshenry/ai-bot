import type { AppConfig } from "./config.ts";
import type { InstanceConfigMap } from "./contracts.ts";
import { PI_AGENT_DRIVER } from "../shared/pi-agent.ts";

const legacyId = (id: string) => id === "openaiCompat" || id.startsWith("openai-compat-");
const address = (url: string) => url.trim().replace(/\/+$/, "");

/** Preserve legacy connection IDs and credential references when moving custom endpoints to Pi. */
export function migratePiModelConnections(map: InstanceConfigMap, cfg: AppConfig): InstanceConfigMap {
  for (const [id, entry] of Object.entries(map)) {
    if (!legacyId(id)) continue;
    const raw = entry.config && typeof entry.config === "object" && !Array.isArray(entry.config) ? entry.config as Record<string, unknown> : {};
    if (entry.driver === "openai-compat" || (entry.driver === PI_AGENT_DRIVER && (cfg.instances?.[id]?.driver === "openai-compat" || (!entry.config && id === "openaiCompat")))) {
      const models = [...new Set([raw.model, ...(Array.isArray(raw.managedModels) ? raw.managedModels : [])]
        .filter((model): model is string => typeof model === "string" && Boolean(model.trim())).map((model) => model.trim()))];
      map[id] = { ...entry, driver: PI_AGENT_DRIVER, config: { ...raw,
        url: address(typeof raw.url === "string" && raw.url.trim() ? raw.url : cfg.openaiCompat?.url || "https://openrouter.ai/api/v1"),
        protocol: "openai-completions", models: models.length ? models : cfg.openaiCompat?.model ? [cfg.openaiCompat.model] : [],
        apiKeyEnv: typeof raw.apiKeyEnv === "string" ? raw.apiKeyEnv : "OPENAI_COMPAT_API_KEY",
        ...(!models.length && !cfg.openaiCompat?.model ? { discoverModels: true } : {}),
      } };
    }
    const migrated = map[id], config = migrated.config as Record<string, unknown> | undefined;
    if (migrated.driver === PI_AGENT_DRIVER && config?.apiKeyEnv === "OPENAI_COMPAT_API_KEY" && !config.key
      && typeof config.url === "string" && address(config.url) === address(cfg.openaiCompat?.url || "https://openrouter.ai/api/v1")
      && cfg.openaiCompat?.key && !migrated.environment?.OPENAI_COMPAT_API_KEY) {
      map[id] = { ...migrated, environment: { ...migrated.environment, OPENAI_COMPAT_API_KEY: cfg.openaiCompat.key } };
    }
  }
  return map;
}
