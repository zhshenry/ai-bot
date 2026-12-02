import fs from "node:fs";

export const WORKSPACE_CREDENTIALS =[
  { section: "openai", field: "key", name: "openaiApiKey", env: "AI_BOT_OPENAI_API_KEY" },
  { section: "anthropic", field: "key", name: "anthropicApiKey", env: "AI_BOT_ANTHROPIC_API_KEY" },
  { section: "openrouter", field: "key", name: "openrouterApiKey", env: "AI_BOT_OPENROUTER_API_KEY" },
  { section: "mistral", field: "key", name: "mistralApiKey", env: "MISTRAL_API_KEY" },
  { section: "cerebras", field: "key", name: "cerebrasApiKey", env: "CEREBRAS_API_KEY" },
  { section: "groq", field: "key", name: "groqApiKey", env: "AI_BOT_GROQ_API_KEY" },
  { section: "greenference", field: "key", name: "greenferenceApiKey", env: "AI_BOT_GREENFERENCE_API_KEY" },
  { section: "modelgo", field: "key", name: "modelgoApiKey", env: "AI_BOT_MODELGO_API_KEY" },
  { section: "meta", field: "key", name: "metaApiKey", env: "AI_BOT_META_API_KEY" },
  { section: "deepseek", field: "key", name: "deepseekApiKey", env: "AI_BOT_DEEPSEEK_API_KEY" },
  { section: "openaiCompat", field: "key", name: "openaiCompatApiKey", env: "OPENAI_COMPAT_API_KEY" },
  { section: "xai", field: "key", name: "xaiApiKey", env: "XAI_API_KEY" },
  { section: "box", field: "token", name: "boxToken", env: "BOX_TOKEN" },
  { section: "tts", field: "geminiKey", name: "geminiTtsKey", env: "AI_BOT_GEMINI_API_KEY" },
  { section: "tts", field: "customKey", name: "customTtsKey", env: "AI_BOT_CUSTOM_TTS_KEY" },
  { section: "tts", field: "siliconflowKey", name: "siliconflowTtsKey", env: "AI_BOT_SILICONFLOW_TTS_KEY" },
  { section: "imageGen", field: "siliconflowKey", name: "siliconflowImageApiKey", env: "AI_BOT_SILICONFLOW_IMAGE_KEY" },
  { section: "tts", field: "qwenKey", name: "qwenTtsKey", env: "AI_BOT_QWEN_TTS_KEY" },
  { section: "tts", field: "doubaoKey", name: "doubaoTtsKey", env: "AI_BOT_DOUBAO_TTS_KEY" },
  { section: "tts", field: "tencentSecretId", name: "tencentTtsSecretId", env: "AI_BOT_TENCENT_TTS_SECRET_ID" },
  { section: "tts", field: "tencentSecretKey", name: "tencentTtsSecretKey", env: "AI_BOT_TENCENT_TTS_SECRET_KEY" },
  { section: "live", field: "qwenKey", name: "qwenLiveKey", env: "AI_BOT_QWEN_LIVE_KEY" },
  { section: "live", field: "doubaoKey", name: "doubaoLiveKey", env: "AI_BOT_DOUBAO_LIVE_KEY" },
  { section: "tts", field: "minimaxKey", name: "minimaxTtsKey", env: "AI_BOT_MINIMAX_TTS_KEY" },
  { section: "decider", field: "key", name: "jevApiKey", env: "AI_BOT_JEV_API_KEY" },
  { section: "imageGen", field: "key", name: "openaiImageApiKey", env: "AI_BOT_OPENAI_IMAGE_KEY" },
  { section: "imageGen", field: "customApiKey", name: "customImageApiKey", env: "AI_BOT_CUSTOM_IMAGE_KEY" },
  { section: "imageGen", field: "geminiKey", name: "geminiImageApiKey", env: "AI_BOT_GEMINI_IMAGE_KEY" },
  { section: "imageGen", field: "seedreamKey", name: "seedreamImageApiKey", env: "AI_BOT_SEEDREAM_IMAGE_KEY" },
  { section: "imageGen", field: "bailianKey", name: "bailianImageApiKey", env: "AI_BOT_BAILIAN_IMAGE_KEY" },
  { section: "live", field: "key", name: "openaiLiveKey", env: "AI_BOT_OPENAI_LIVE_KEY" },
  { section: "opencodeGo", field: "apiKey", name: "opencodeGoApiKey", env: "OPENCODE_API_KEY" }];

/** Plaintext legacy keys move only after the encrypted write succeeds. References and empty tombstones stay in the workspace. */
export function migrateWorkspaceCredentials(config, credentials) {
  const nextConfig = structuredClone(config ?? {});
  const nextCredentials = { ...credentials };
  let configChanged = false;
  let credentialsChanged = false;
  for (const { section, field, name } of WORKSPACE_CREDENTIALS) {
    const home = nextConfig?.[section];
    if (!home || typeof home !== "object" || Array.isArray(home)) continue;
    if (!Object.hasOwn(home, field)) continue;
    const value = home[field];
    if (typeof value !== "string") continue;
    const secret = value.trim();
    if (!secret) {
      if (value !== "") { home[field] = ""; configChanged = true; }
      continue;
    }
    if (secret.startsWith("credential:")) continue;
    if (secret && nextCredentials[name] !== secret) {
      nextCredentials[name] = secret;
      credentialsChanged = true;
    }
    delete home[field];
    configChanged = true;
  }
  return { config: nextConfig, credentials: nextCredentials, configChanged, credentialsChanged };
}

/** Security: the encrypted write comes first, so a store that cannot save leaves every plaintext key in config.json and the app working. */
export async function migrateWorkspaceConfigFile({ configPath, credentials, save, log }) {
  let current = credentials;
  try {
    const migrated = migrateWorkspaceCredentials(JSON.parse(fs.readFileSync(configPath, "utf8")), current);
    if (migrated.credentialsChanged) await save(migrated.credentials);
    current = migrated.credentials;
    if (migrated.configChanged) {
      const temporary = `${configPath}.${process.pid}.tmp`;
      fs.writeFileSync(temporary, JSON.stringify(migrated.config, null, 2), { mode: 0o600 });
      fs.renameSync(temporary, configPath);
    }
  } catch (error) {
    if (error?.code !== "ENOENT") log(`credential migration failed: ${error?.message ?? error}`);
  }
  return current;
}

export function workspaceCredentialEnv(credentials) {
  const env = {};
  for (const { name, env: envName } of WORKSPACE_CREDENTIALS) {
    const value = credentials?.[name];
    if (typeof value === "string" && value) env[envName] = value;
  }
  return env;
}
