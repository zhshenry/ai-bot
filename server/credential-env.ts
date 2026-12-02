// Credential env names and the strippers that keep them out of child processes. Lives apart from
// config.ts so the lists can grow (one name per engine) without that file growing with them.

/** Workspace credential env names; spawned engine CLIs must never inherit them. */
export const WORKSPACE_CREDENTIAL_ENV = [
  "AI_BOT_VAULT_KEY",
  "ONOBOT_VAULT_KEY",
  "XAI_API_KEY",
  "MISTRAL_API_KEY",
  "CEREBRAS_API_KEY",
  "AI_BOT_GROQ_API_KEY",
  "AI_BOT_GREENFERENCE_API_KEY",
  "AI_BOT_MODELGO_API_KEY",
  "AI_BOT_META_API_KEY",
  "AI_BOT_DEEPSEEK_API_KEY",
  "AI_BOT_ANTHROPIC_API_KEY",
  "AI_BOT_ANTHROPIC_API_URL",
  "AI_BOT_HOSTED_MODEL_TOKEN",
  "AI_BOT_HOSTED_MODELS",
  "OPENAI_COMPAT_API_KEY",
  "OPENAI_COMPAT_URL",
  "AI_BOT_OPENAI_API_KEY",
  "AI_BOT_OPENROUTER_API_KEY",
  "BOX_TOKEN",
  "OPENCODE_API_KEY",
  "AI_BOT_TTS_KEY",
  "AI_BOT_FISH_AUDIO_API_KEY",
  "AI_BOT_GEMINI_API_KEY",
  "AI_BOT_CUSTOM_TTS_KEY",
  "AI_BOT_SILICONFLOW_TTS_KEY",
  "AI_BOT_MINIMAX_TTS_KEY",
  "AI_BOT_SILICONFLOW_IMAGE_KEY",
  "AI_BOT_QWEN_TTS_KEY",
  "AI_BOT_DOUBAO_TTS_KEY",
  "AI_BOT_TENCENT_TTS_SECRET_ID",
  "AI_BOT_TENCENT_TTS_SECRET_KEY",
  "AI_BOT_QWEN_LIVE_KEY",
  "AI_BOT_DOUBAO_LIVE_KEY",

  "AI_BOT_JEV_API_KEY",
  "AI_BOT_OPENROUTER_DECIDER_KEY",
  "AI_BOT_WORKERS_AI_TOKEN",
  "AI_BOT_CUSTOM_DECIDER_KEY",
  "AI_BOT_OPENAI_IMAGE_KEY",
  "AI_BOT_CUSTOM_IMAGE_KEY",
  "AI_BOT_GEMINI_IMAGE_KEY",
  "AI_BOT_SEEDREAM_IMAGE_KEY",
  "AI_BOT_BAILIAN_IMAGE_KEY",
  "AI_BOT_OPENAI_LIVE_KEY", "AI_BOT_TREG_KEY", "AI_BOT_POSTIZ_API_KEY",
  "COMPOSIO_API_KEY",
  "AI_BOT_COMPOSIO_BROKER_TOKEN",
  "AI_BOT_CLOUD_BOAT_TOKEN",
  "AI_BOT_CLOUD_VOICE_TOKEN",
  "AI_BOT_CLOUD_DECIDER_TOKEN",
  "AI_BOT_CLOUD_AI_TOKEN", "AI_BOT_CLOUD_X_TOKEN", "AI_BOT_CLOUD_HOSTING_TOKEN", "AI_BOT_CLOUD_CONNECTED_APPS_GRANT",
  // Not credentials, but they point a shell-capable agent at app-owned state.
  "AI_BOT_BROWSER_CONNECTION", "AI_BOT_USER_DATA", "AI_BOT_BOAT_API",
] as const;

/** Operator secrets only this process reads, plus every `AI_BOT_CLOUD_` var (the underscore leaves out AI_BOT_CLOUDFLARED_PATH). */
export const CONTROL_PLANE_ENV = ["AI_BOT_LICENSE_KEY", "AI_BOT_INSTALLATION_CREDENTIAL"] as const;
export const CONTROL_PLANE_ENV_PREFIX = "AI_BOT_CLOUD_";

/** Names compare case-insensitively because Windows environments do. */
export function stripControlPlaneEnv(env: Record<string, string | undefined>): void {
  for (const key of Object.keys(env)) {
    const name = key.toUpperCase();
    if (name.startsWith(CONTROL_PLANE_ENV_PREFIX) || (CONTROL_PLANE_ENV as readonly string[]).includes(name)) delete env[key];
  }
}

export function stripWorkspaceCredentialEnv(env: Record<string, string | undefined>): void {
  for (const key of Object.keys(env)) if ((WORKSPACE_CREDENTIAL_ENV as readonly string[]).includes(key.toUpperCase())) delete env[key];
  stripControlPlaneEnv(env);
}

const DESKTOP_STORE_KEY_ENV: ReadonlySet<string> = new Set(["MISTRAL_API_KEY", "CEREBRAS_API_KEY", "OPENAI_COMPAT_API_KEY", "AI_BOT_OPENAI_API_KEY", "AI_BOT_OPENROUTER_API_KEY"]);

/** A key an operator set on the server. Security: under the desktop app these variables hold workspace keys from its
 * encrypted store, which reach only the instances the workspace routes, never one with a URL of its own. */
export function operatorEnvKey(name: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  return env.AI_BOT_DESKTOP_PARENT === "1" && DESKTOP_STORE_KEY_ENV.has(name) ? undefined : env[name];
}

/** Env a provider CLI may read as its billing identity; a foreign key must never move a subscription CLI onto API billing. */
export const PROVIDER_CREDENTIAL_ENV = [
  "CLINE_API_KEY",
  "ANTHROPIC_API_KEY",
  "FACTORY_API_KEY",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "KIMI_API_KEY",
  "MOONSHOT_API_KEY",
  "MINIMAX_API_KEY",
  "OPENAI_API_KEY",
  "OPENCODE_API_KEY",
  "XAI_API_KEY",
  "MISTRAL_API_KEY",
  "CEREBRAS_API_KEY",
  "GROQ_API_KEY",
  "GREENFERENCE_API_KEY",
  "MODELGO_API_KEY",
  "META_API_KEY",
  "DEEPSEEK_API_KEY",
  "CURSOR_API_KEY",
  "CURSOR_AUTH_TOKEN",
] as const;

/** Screen/file helpers do not authenticate model calls and must not inherit model billing identities. */
export function stripComputerCredentialEnv(env: Record<string, string | undefined>): void {
  stripWorkspaceCredentialEnv(env);
  for (const name of Object.keys(env)) if ((PROVIDER_CREDENTIAL_ENV as readonly string[]).includes(name.toUpperCase())) delete env[name];
}

/** Provider keys OpenCode reads from its environment (with ANTHROPIC_API_KEY set it lists Anthropic's models). */
export const OPENCODE_PROVIDER_ENV = [
  "CLINE_API_KEY",
  "ANTHROPIC_API_KEY",
  "OPENAI_API_KEY",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "KIMI_API_KEY",
  "MOONSHOT_API_KEY",
  "MINIMAX_API_KEY",
  "GROQ_API_KEY",
  "DEEPSEEK_API_KEY",
] as const;
