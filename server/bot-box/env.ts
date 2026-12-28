// The environment a boxed process gets: an allow-list, never the server's whole environment. The drivers already strip
// the workspace credentials and every AI_BOT_CLOUD_ setting before a spawn (server/config.ts stripWorkspaceCredentialEnv);
// this is the second gate, applied at the box boundary, so a name a driver forgot never reaches a bot's shell.

/** Names a bot's engine, its tools and the proxies AI Bot starts inside the box may read. */
export const BOX_ENV_NAMES: ReadonlySet<string> = new Set([
  "AI_BOT_COMPANY_API_KEY", "AI_BOT_CHATGPT_TOKEN", "AI_BOT_CODEX_API_KEY",
  "PATH", "HOME", "USER", "LOGNAME", "SHELL", "HOSTNAME", "PWD",
  "LANG", "LANGUAGE", "TZ", "TERM", "COLORTERM", "TMPDIR", "NO_COLOR", "FORCE_COLOR", "CI", "DEBUG",
  "NODE_ENV", "NODE_OPTIONS", "NODE_EXTRA_CA_CERTS", "NODE_USE_ENV_PROXY", "SSL_CERT_FILE", "SSL_CERT_DIR", "CURL_CA_BUNDLE",
  "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "no_proxy", "all_proxy",
  "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_RUNTIME_DIR", "DISPLAY", "WAYLAND_DISPLAY",
  "AGENT_BROWSER_EXECUTABLE_PATH", "BROWSER", "BASH_MAX_TIMEOUT_MS", "ELECTRON_RUN_AS_NODE", "PYTHONUNBUFFERED", "PYTHONDONTWRITEBYTECODE",
  "GIT_AUTHOR_NAME", "GIT_AUTHOR_EMAIL", "GIT_COMMITTER_NAME", "GIT_COMMITTER_EMAIL",
  // Antigravity's native CLI keeps each profile's Google sign-in in that profile's own file only while this is set
  // (server/drivers/antigravity-acp.ts sets a fixed value); without it, it waits on an OS keyring the box does not have.
  "SSH_CONNECTION",
]);

/** The one SSH_CONNECTION value a box may see (server/drivers/antigravity-acp.ts starts the native CLI with it). */
export const BOX_SSH_CONNECTION = "127.0.0.1 0 127.0.0.1 0";

/** AI Bot's own variables a boxed process reads: what the harness sets for a bot's engine, its hooks and the MCP
 * proxies it starts. Security: no other `AI_BOT_` name passes, whatever the operator set on the server (an SMTP URL, a
 * token); env.test.ts lists every `AI_BOT_` name the server knows, so a new one needs a decision. */
export const BOX_ENV_AI_BOT_NAMES: ReadonlySet<string> = new Set([
  "AI_BOT_HARNESS_URL", "AI_BOT_BOT_ID", "AI_BOT_THREAD_ID", "AI_BOT_COMMS_TOKEN", "AI_BOT_EXTERNAL_RUNTIME",
  "AI_BOT_CHIEF_OF_STAFF", "AI_BOT_MAUSBOT", "AI_BOT_SKILL_AUTHORING_ENABLED", "AI_BOT_SKILL_BURGER", "AI_BOT_MEMORY_ENABLED", "AI_BOT_ROUTINE_STATE", "AI_BOT_MANAGED_APPS", "AI_BOT_SHARED_COMPUTERS_ENABLED",
  "AI_BOT_VOICE_NOTES", "AI_BOT_X_RESEARCH", "AI_BOT_RESEARCH", "AI_BOT_TEAM_PEOPLE", "AI_BOT_COMPUTER_SELECTION", "AI_BOT_ROOM",
  "AI_BOT_IMAGE_GENERATION", "AI_BOT_MEETINGS", "AI_BOT_APP_HOSTING", "AI_BOT_TOOLS_OFF", "AI_BOT_LOCAL_VM", "AI_BOT_AGENTS_TOOL_BRIDGE", "AI_BOT_AGENTS_DEFER_TOOLS", "AI_BOT_TOOL_LIMIT", "AI_BOT_TOOL_SCHEMA_PROFILE",
  "AI_BOT_AGENTS_INTELLIGENT_UI",
  "AI_BOT_MCP_CONFIG", "AI_BOT_MCP_RESTART", "AI_BOT_MCP_RESULT_BUDGET",
  "AI_BOT_HOOK_URL", "AI_BOT_HOOK_TOKEN_FILE", "AI_BOT_HOOK_TIMEOUT_MS", "AI_BOT_PERMISSION_TOOL_SCOPE",
  "AI_BOT_CONNECTOR_UPSTREAM_URL", "AI_BOT_CONNECTOR_UPSTREAM_HEADERS", "AI_BOT_CONNECTOR_TOKEN", "AI_BOT_CONNECTOR_ALLOWED_TOOLS",
  "AI_BOT_CONNECTOR_SERVICE_SLUGS", "AI_BOT_CONNECTOR_APP_TOOLS", "AI_BOT_CONNECTOR_APP_TOOL_NAMES",
  "AI_BOT_GATE_NAME", "AI_BOT_GATE_UPSTREAM", "AI_BOT_GATE_BUDGET", "AI_BOT_GATE_SPILL_DIR", "AI_BOT_GATE_SPILL_HINT", "AI_BOT_GATE_TOOL_SCOPE",
  "AI_BOT_GATE_DIRECTORY", "AI_BOT_GATE_APPS", "AI_BOT_REMOTE_MCP_SERVER", "AI_BOT_REMOTE_MCP_DIRECTORY", "AI_BOT_REMOTE_MCP_APPS", "AI_BOT_REMOTE_MCP_RIDE_CONFIRMATION",
  "AI_BOT_CONTROL_URL", "AI_BOT_CONTROL_TOKEN", "AI_BOT_COMPUTER_JOURNAL", "AI_BOT_CUA_ARGS", "AI_BOT_CUA_COMMAND", "AI_BOT_CUA_PLATFORM", "AI_BOT_HOST_FILES",
  "AI_BOT_PHONE_TOKEN", "AI_BOT_ADB_PATH", "AI_BOT_RESOURCES_PATH", "AI_BOT_CODEX_AUTH_SOCKET", "AI_BOT_CODEX_AUTH_SECRET",
  "AI_BOT_COPILOT_MCP_CONFIG", "AI_BOT_BROWSER_PROFILE", "AI_BOT_BOX_PROBE", "AI_BOT_EXTRA_PATH", "AI_BOT_TEST_SEALED_PATH",
]);
/** Families of the same, one variable per server or kind: a harness MCP server's token, a gated or remote server's config,
 * and a saved Skill Burger's inputs, which its shell steps read as AI_BOT_ARG_<NAME> (set per step, never from the server's own environment). */
export const BOX_ENV_AI_BOT_PREFIXES: readonly string[] = ["AI_BOT_MCP_TOKEN_", "AI_BOT_GATE_CONFIG_", "AI_BOT_REMOTE_MCP_CONFIG_", "AI_BOT_ARG_"];

/** Prefixes of the engines' own settings and keys (T0b replaces the keys with per-turn broker tokens). */
export const BOX_ENV_PREFIXES: readonly string[] = [
  "LC_", "AI_BOT_CODEX_", "AI_BOT_QWEN_", "NPM_CONFIG_", "npm_config_",
  "ANTHROPIC_", "CLAUDE_", "CODEX_", "OPENAI_", "OPENCODE_", "OPENROUTER_", "GEMINI_", "GOOGLE_", "GROK_", "XAI_",
  "MISTRAL_", "CEREBRAS_", "GROQ_", "GREENFERENCE_", "MODELGO_", "META_", "MINIMAX_", "KIMI_", "MOONSHOT_", "CURSOR_", "FACTORY_", "CLINE_", "HERMES_",
  "MUSE_", "PI_", "DWEB_", "UNSLOTH_", "FAKE_CLAUDE_", "MCP_",
];

/** Never, whatever the allow-list says: the control plane's settings and secrets, and the server's own placement. The
 * CLI's session token and server address (server/headless/client.ts) too: nothing in a box reads them, and one an
 * operator set on the server would otherwise pass under the engines' AI_BOT_ prefix. */
export const BOX_ENV_NEVER: ReadonlySet<string> = new Set([
  "AI_BOT_LICENSE_KEY", "AI_BOT_INSTALLATION_CREDENTIAL", "AI_BOT_LOOPBACK_TRUST", "AI_BOT_CLOUD_SECRETS_FD",
  "AI_BOT_DATA_DIR", "AI_BOT_STATIC_DIR", "AI_BOT_DUCKDB_DIR", "AI_BOT_PORT", "AI_BOT_WEBHOOK_PORT",
  "AI_BOT_VAULT_KEY", "AI_BOT_INTERNAL_DATA_DIR_LEASE", "AI_BOT_TOKEN", "AI_BOT_URL", "AI_BOT_TOKEN", "AI_BOT_URL",
]);
export const BOX_ENV_NEVER_PREFIXES: readonly string[] = ["AI_BOT_CLOUD_"];

/** `allow` is what one spawn vouches for: the keys the person saved for its engine, under whatever name that engine reads
 * (NANO_GPT_API_KEY, OPENCODE_API_KEY). Security: it lifts the allow-list and `deny` for that process only, and never for
 * a name of AI Bot's own (`AI_BOT_`) or one on the never-list. */
export function boxEnvironmentAllows(name: string, deny: ReadonlySet<string> = new Set(), allow: ReadonlySet<string> = new Set()): boolean {
  if (BOX_ENV_NEVER.has(name) || BOX_ENV_NEVER_PREFIXES.some((prefix) => name.startsWith(prefix))) return false;
  if (allow.has(name) && !name.startsWith("AI_BOT_")) return true;
  if (deny.has(name)) return false;
  if (name.startsWith("AI_BOT_")) return BOX_ENV_NAMES.has(name) || BOX_ENV_AI_BOT_NAMES.has(name) || BOX_ENV_AI_BOT_PREFIXES.some((prefix) => name.startsWith(prefix));
  return BOX_ENV_NAMES.has(name) || BOX_ENV_PREFIXES.some((prefix) => name.startsWith(prefix));
}

/** The box's environment: the allowed names of `env` with a value, in a fresh object. `deny` adds names (the workspace
 * credentials) that are refused even when a prefix would allow them. */
export function boxEnvironment(
  env: Record<string, string | undefined>,
  deny: ReadonlySet<string> = new Set(),
  allow: ReadonlySet<string> = new Set(),
): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined || !boxEnvironmentAllows(name, deny, allow)) continue;
    // Security: only the fixed value an engine is started with passes, never the server's own SSH session (its addresses).
    if (name === "SSH_CONNECTION" && value !== BOX_SSH_CONNECTION) continue;
    kept[name] = value;
  }
  return kept;
}

/** The names of `env` that hold the value `instance` gave them: what the environment configured for one engine instance
 * (its saved keys) put in a spawn, for that spawn's `allowEnv`. */
export function instanceEnvNames(instance: Readonly<Record<string, string>>, env: Record<string, string | undefined>): string[] {
  return Object.keys(instance).filter((name) => env[name] !== undefined && env[name] === instance[name]);
}
