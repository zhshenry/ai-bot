import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { BOX_ENV_NAMES, BOX_ENV_NEVER, BOX_ENV_AI_BOT_NAMES, BOX_ENV_AI_BOT_PREFIXES, boxEnvironment, boxEnvironmentAllows, instanceEnvNames } from "./env.ts";

/** Every other `AI_BOT_` name the server's code knows: decided to stay on the server, never in a bot's environment. A name
 * ending in `_` is a family (`AI_BOT_CLOUD_*`). */
const SERVER_ONLY_OMB: ReadonlySet<string> = new Set([
  "AI_BOT_PROTECTED_DATA_DIR", "AI_BOT_REMOTE",
  "AI_BOT_ACP_LIMIT_QUIET_MS", "AI_BOT_ACP_NO_SIGNS_STOP_MS", "AI_BOT_ACP_PLAN_LINES", "AI_BOT_ACP_QUIET_NOTICE_MS",
  "AI_BOT_ACP_QUIET_TICK_MS", "AI_BOT_TASK_WORKSPACE_RETENTION", "AI_BOT_CONVERSATION_FOLDER_CLEANUP", "AI_BOT_ORPHAN_SWEEP", "AI_BOT_ORPHAN_SWEEP_MAX_SHARE", "AI_BOT_IDLE_RECLAIM", "AI_BOT_ACP_SESSION_IDLE_", "AI_BOT_ACP_SHARED_RECYCLE_MS", "AI_BOT_ADMIN_", "AI_BOT_ADMIN_MEMBERSHIP",
  "AI_BOT_ADMIN_URL", "AI_BOT_ADMIN_WORKSPACE", "AI_BOT_AGENT_BROWSER_PATH", "AI_BOT_AI_CHECKS", "AI_BOT_ANTHROPIC_API_KEY", "AI_BOT_ANTIGRAVITY_NATIVE_CLI",
  "AI_BOT_ANTHROPIC_API_URL", "AI_BOT_APP_VERSION", "AI_BOT_ATTACHMENTS_MAX_BYTES", "AI_BOT_AZURE_OPENAI_LIVE_DEPLOYMENT",
  "AI_BOT_AZURE_OPENAI_LIVE_ENDPOINT", "AI_BOT_BACKGROUND_TEXT_MAX", "AI_BOT_BENCH", "AI_BOT_BOAT_API", "AI_BOT_BOTS_FULL_SAVE", "AI_BOT_BOTS_SAVE_CHECK", "AI_BOT_BOT_BOX", "AI_BOT_BOT_MEMORY_MAX_MB", "AI_BOT_BOX_CANARY", "AI_BOT_BRAND_FILE",
  "AI_BOT_BROWSER_CGROUP", "AI_BOT_BROWSER_CONNECTION", "AI_BOT_BROWSER_HOLD_IDLE_MS", "AI_BOT_BROWSER_IDLE_HANDOVER_MS", "AI_BOT_BROWSER_LANG", "AI_BOT_BROWSER_LEGACY_SHELL",
  "AI_BOT_BROWSER_MAX_RUNNING", "AI_BOT_BROWSER_MEMORY_MAX", "AI_BOT_BROWSER_SANDBOX", "AI_BOT_BROWSER_SCREEN", "AI_BOT_BROWSER_TIMEZONE", "AI_BOT_BROWSER_TIMING",
  "AI_BOT_BUG_REPORT_URL", "AI_BOT_CACHE_CAP_APP", "AI_BOT_CACHE_CAP_TOOLS", "AI_BOT_CACHE_ROOT", "AI_BOT_CACHE_SWEEP", "AI_BOT_CADDY_PATH", "AI_BOT_CHECKPOINT_GIT_MAX", "AI_BOT_CHROME_PATH", "AI_BOT_CLAUDE_AUTOCOMPACT",
  "AI_BOT_CLAUDE_INHERIT_USER_CONFIG", "AI_BOT_CLAUDE_SESSION_IDLE_", "AI_BOT_CLI_OWNER_STDIN", "AI_BOT_CLI_PREFIX", "AI_BOT_CLINE_PROVIDER",
  "AI_BOT_CLOUDFLARED_PATH", "AI_BOT_CLOUD_", "AI_BOT_CLOUD_ADMIN_URL", "AI_BOT_CLOUD_AI_TOKEN", "AI_BOT_CLOUD_AI_URL",
  "AI_BOT_CLOUD_BOAT_TOKEN", "AI_BOT_CLOUD_BOAT_URL", "AI_BOT_CLOUD_BOOTSTRAP_SECRET", "AI_BOT_CLOUD_CAPS_DROPPED",
  "AI_BOT_CLOUD_CLIENT_IP_HEADER", "AI_BOT_CLOUD_COMPUTER_AUTO_REPLACE", "AI_BOT_CLOUD_COMPUTER_DEAD_CONFIRM_MS", "AI_BOT_CLOUD_COMPUTER_IDLE_MS", "AI_BOT_CLOUD_COMPUTER_START_BUDGET_MS",
  "AI_BOT_CLOUD_CONNECTED_APPS_GRANT", "AI_BOT_CLOUD_DECIDER_TOKEN", "AI_BOT_CLOUD_DECIDER_URL", "AI_BOT_CLOUD_EDGE_ACME_EMAIL",
  "AI_BOT_CLOUD_EDGE_ACME_FALLBACK_ONLY", "AI_BOT_CLOUD_EDGE_BIN", "AI_BOT_CLOUD_EDGE_CERT_ISSUERS",
  "AI_BOT_CLOUD_EDGE_CLIENT_IP_HEADER", "AI_BOT_CLOUD_EDGE_CONFIG", "AI_BOT_CLOUD_EDGE_HOLD", "AI_BOT_CLOUD_EDGE_STORAGE",
  "AI_BOT_CLOUD_EDGE_TLS", "AI_BOT_CLOUD_EDGE_TRUSTED_PROXIES", "AI_BOT_CLOUD_EXPORT_ONLY", "AI_BOT_CLOUD_HARDEN", "AI_BOT_CLOUD_HOSTING_TOKEN", "AI_BOT_CLOUD_HOSTING_URL",
  "AI_BOT_CLOUD_HOME", "AI_BOT_CLOUD_IMAGE", "AI_BOT_CLOUD_LEGACY_ORIGINS", "AI_BOT_CLOUD_MACHINE_ID", "AI_BOT_CLOUD_MOVES",
  "AI_BOT_CLOUD_PUBLIC_HOST", "AI_BOT_CLOUD_ROLE", "AI_BOT_CLOUD_SECRETS_FD", "AI_BOT_CLOUD_STAGING",
  "AI_BOT_CLOUD_STOPPED_HOLD_DAYS", "AI_BOT_CLOUD_TEAM_ID", "AI_BOT_CLOUD_TEAM_LANGUAGE", "AI_BOT_CLOUD_TEAM_NAME",
  "AI_BOT_CLOUD_TRUSTED_PROXIES", "AI_BOT_CLOUD_TUNNEL_BIN", "AI_BOT_CLOUD_TUNNEL_TOKEN", "AI_BOT_CLOUD_VOICE_TOKEN",
  "AI_BOT_CLOUD_VOICE_URL", "AI_BOT_CLOUD_X_TOKEN", "AI_BOT_CLOUD_X_URL", "AI_BOT_CODEX_LAUNCH_SLOTS", "AI_BOT_CODEX_SESSION_IDLE_", "AI_BOT_CODEX_SESSION_KEEP", "AI_BOT_COMPANION_DIR",
  "AI_BOT_COMPANION_HOSTED_URL", "AI_BOT_COMPANION_INTERNAL_ORIGIN", "AI_BOT_COMPANION_PORT", "AI_BOT_COMPANION_ROUTES",
  "AI_BOT_COMPANION_TAILNET_NAME", "AI_BOT_COMPOSIO_API", "AI_BOT_COMPOSIO_BROKER", "AI_BOT_COMPOSIO_BROKER_TOKEN",
  "AI_BOT_COMPOSIO_BROKER_URL", "AI_BOT_COMPOSIO_TOOLKITS_API", "AI_BOT_COMPUTER_CALL_ACT_WITHIN_MS",
  "AI_BOT_COMPUTER_CALL_WAIT_MS", "AI_BOT_COMPUTER_WAIT_MAX_MS", "AI_BOT_CONTROL_PLANE_URL", "AI_BOT_CONTROL_PORT",
  "AI_BOT_CREDENTIAL_STORE", "AI_BOT_CUSTOM_DECIDER_KEY", "AI_BOT_CUSTOM_IMAGE_KEY", "AI_BOT_CUSTOM_LIVE_ENDPOINT", "AI_BOT_CUSTOM_LIVE_MODEL", "AI_BOT_CUSTOM_TTS_KEY", "AI_BOT_SILICONFLOW_TTS_KEY", "AI_BOT_MINIMAX_TTS_KEY", "AI_BOT_SILICONFLOW_IMAGE_KEY", "AI_BOT_QWEN_TTS_KEY", "AI_BOT_DOUBAO_TTS_KEY", "AI_BOT_TENCENT_TTS_SECRET_ID", "AI_BOT_TENCENT_TTS_SECRET_KEY", "AI_BOT_QWEN_LIVE_KEY", "AI_BOT_DOUBAO_LIVE_KEY", "AI_BOT_DATA_DIR", "AI_BOT_DECISION_RETENTION_DAYS",
  "AI_BOT_DEEPSEEK_API_KEY", "AI_BOT_DEEPSEEK_SPEECH_API", "AI_BOT_DESKTOP_LAUNCH_ID", "AI_BOT_DESKTOP_PARENT", "AI_BOT_DEVS_STATUS_MS",
  "AI_BOT_DEV_TRUST_LOCAL_BROWSER", "AI_BOT_DISABLE_ANNOUNCEMENTS", "AI_BOT_DISABLE_MODEL_CATALOG_FETCH", "AI_BOT_DISABLE_MODEL_MANIFEST_FETCH", "AI_BOT_DUCKDB_DIR", "AI_BOT_DUCKDB_MAX_TEMP_SIZE",
  "AI_BOT_DUCKDB_MEMORY_LIMIT", "AI_BOT_ELEVENLABS_API", "AI_BOT_ENGINE_SESSION_SWEEP", "AI_BOT_ENGINE_TAG", "AI_BOT_ENTERPRISE_DIR", "AI_BOT_ENVIRONMENT_LABEL", "AI_BOT_EOF",
  "AI_BOT_FIRST_REPLY_NOTICE_MS", "AI_BOT_FISH_AUDIO_API", "AI_BOT_FISH_AUDIO_API_KEY", "AI_BOT_FISH_LIVE_AGENT_ID", "AI_BOT_FISH_LIVE_URL", "AI_BOT_FLEET_SOCKET", "AI_BOT_GATE_",
  "AI_BOT_GEMINI_API_KEY", "AI_BOT_GEMINI_IMAGE_KEY", "AI_BOT_SEEDREAM_IMAGE_KEY", "AI_BOT_BAILIAN_IMAGE_KEY", "AI_BOT_GEMINI_LIVE_MODEL", "AI_BOT_GEMINI_LIVE_URL", "AI_BOT_GEMINI_TTS_API", "AI_BOT_GOAL_WAIT_MAX_MS",
  "AI_BOT_GREENFERENCE_API_KEY", "AI_BOT_GROQ_API_KEY", "AI_BOT_HANDOFF_MAX_FAILURES", "AI_BOT_HANDOFF_MAX_TURNS", "AI_BOT_HELPER_INSTANCE", "AI_BOT_HELPER_MODEL", "AI_BOT_HOOKS", "AI_BOT_HOOK_",
  "AI_BOT_HOSTED_", "AI_BOT_HOSTED_MODELS", "AI_BOT_HOSTED_MODEL_TOKEN", "AI_BOT_HOSTED_MODEL_URL", "AI_BOT_IDLE_ENGINES_MAX", "AI_BOT_IMAGE_ENGINES", "AI_BOT_INSTALLATION_CREDENTIAL",
  "AI_BOT_JEV_API_KEY", "AI_BOT_LAN", "AI_BOT_LICENSE_KEY", "AI_BOT_LINUX_GPU", "AI_BOT_LIVE_PROVIDER", "AI_BOT_LOCAL_VM_UPDATE_WAIT_MS",
  "AI_BOT_LOOPBACK_TRUST", "AI_BOT_LOOP_GUARD", "AI_BOT_LOOP_GUARD_STOP_AT", "AI_BOT_LOOP_GUARD_UNATTENDED_STOP_AT", "AI_BOT_META_API_KEY", "AI_BOT_MODELGO_API_KEY", "AI_BOT_NETLIFY_API_URL", "AI_BOT_OPENAI_API_KEY",
  "AI_BOT_OPENAI_IMAGE_KEY", "AI_BOT_OPENAI_LIVE_KEY", "AI_BOT_OPENAI_LIVE_URL", "AI_BOT_OPENROUTER_API_KEY",
  "AI_BOT_OPENROUTER_DECIDER_KEY", "AI_BOT_OWN_MCP_HTTP", "AI_BOT_PERSON_FIRST_MS", "AI_BOT_PHONE_PUSH", "AI_BOT_PHONE_RELAY", "AI_BOT_PHONE_RELAY_URL", "AI_BOT_PHONE_SECRET_PUBLIC_KEY", "AI_BOT_PODMAN_SERVICE", "AI_BOT_PORT", "AI_BOT_SERVES_TUNNEL", "AI_BOT_POSTIZ_API_KEY",
  "AI_BOT_POSTIZ_CLOUD_URL", "AI_BOT_PROCESS_ID", "AI_BOT_PUBLIC_IPV4", "AI_BOT_PUBLIC_URL", "AI_BOT_PUSH_CREDENTIAL", "AI_BOT_QUOTA_SWITCH",
  "AI_BOT_REPLAY_TOOL_HISTORY", "AI_BOT_ROOM_SESSIONS", "AI_BOT_SAFETY_FLOOR", "AI_BOT_SERVER_COMPILE_CACHE", "AI_BOT_SERVER_NAME",
  "AI_BOT_SERVER_UPDATE_DIR",
  "AI_BOT_SESSION_IDLE_MIN_MS", "AI_BOT_SESSION_IDLE_MS", "AI_BOT_SESSION_MAX_DAYS", "AI_BOT_SESSION_TTL_DAYS",
  "AI_BOT_SHARED_WORKSPACE_FULL_ACCESS", "AI_BOT_SIGNIN_EMAILS", "AI_BOT_SIGNIN_MEMBER_EMAILS", "AI_BOT_SIGNIN_SMTP_FROM",
  "AI_BOT_SIGNIN_SMTP_URL", "AI_BOT_SKILLS_DIR", "AI_BOT_SMOKE_BUNDLED_CUA", "AI_BOT_SMOKE_CUA", "AI_BOT_SMOKE_KEEP_OPEN",
  "AI_BOT_SMOKE_TEST", "AI_BOT_SSE_HEARTBEAT_MS", "AI_BOT_STATIC_DIR", "AI_BOT_SYNC_ROOT", "AI_BOT_TAILNET_ADDRESSES", "AI_BOT_TAILNET_NAME", "AI_BOT_TAILNET_SERVED", "AI_BOT_TEAM_AWAY_WINDOW_MS", "AI_BOT_TOOL_RESULTS_SWEEP",
  "AI_BOT_TEAM_PRESENCE_GRACE_MS", "AI_BOT_TEST_COOKIE_KEY", "AI_BOT_TEST_INTERNAL_CAPABILITY_KEY", "AI_BOT_TEST_ORG_LIBRARY_KEY",
  "AI_BOT_TEST_PLAN_USAGE_FILE", "AI_BOT_TEST_TAILNET_STAND_IN", "AI_BOT_THREAD_CACHE_MB", "AI_BOT_THREAD_LOG_CAP", "AI_BOT_THREAD_LOG_CUT", "AI_BOT_THREAD_LOG_SWEEP", "AI_BOT_TOOL_STALL_MS", "AI_BOT_TREG_KEY", "AI_BOT_TREG_URL", "AI_BOT_TTS_DEFAULT_VOICE",
  "AI_BOT_TTS_KEY", "AI_BOT_TUNNEL_ORIGIN_PORT", "AI_BOT_TUNNEL_SOCKET", "AI_BOT_TURNS_MAX_RUNNING", "AI_BOT_TURN_STALL_MS", "AI_BOT_UNATTENDED_TURN_MAX_DENIALS", "AI_BOT_UNATTENDED_TURN_MAX_MS", "AI_BOT_UNATTENDED_TURN_MAX_REQUESTS", "AI_BOT_UNDER_IMAGE_INIT", "AI_BOT_UPDATE_CHANNEL", "AI_BOT_UPDATE_INSTALL",
  "AI_BOT_USAGE_CAP_DAILY_TOKENS", "AI_BOT_USAGE_CAP_DAILY_USD", "AI_BOT_USAGE_CAP_MONTHLY_TOKENS", "AI_BOT_USAGE_CAP_MONTHLY_USD",
  "AI_BOT_USAGE_CAP_STOPS", "AI_BOT_USER_DATA", "AI_BOT_WARM_SUMMARY", "AI_BOT_WARM_SUMMARY_TIME_SCALE", "AI_BOT_WEBHOOK_PORT", "AI_BOT_WEBHOOK_PUBLIC_URL", "AI_BOT_WEBHOOK_SOCKET",
  "AI_BOT_WORKERS_AI_TOKEN", "AI_BOT_XAI_TTS_API",
  "AI_BOT_BURST_PART_MAX_RESTARTS", "AI_BOT_CHIEF_INCIDENT_TURNS_PER_HOUR", "AI_BOT_ROUTINE_FAILURES_BEFORE_SPACING", "AI_BOT_ROUTINE_FAILURE_SPACING_MAX_MS",
  "AI_BOT_ROUTINE_FAILURE_SPACING_MS", "AI_BOT_ROUTINE_GOAL_RUN_LIMIT_HOURS", "AI_BOT_ROUTINE_RESTART_STAGGER_MS", "AI_BOT_ROUTINE_RUN_LIMIT_HOURS",
  "AI_BOT_STARTUP_ROUTINE_GAP_MS",
]);

const ROOT = new URL("../../", import.meta.url);

/** The `AI_BOT_` names in the code the server runs, and in what starts it (the desktop app). */
function knownOmbNames(): string[] {
  const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "server", "shared", "electron"], { cwd: ROOT, encoding: "utf8" })
    .split("\n").filter((file) => /\.(?:ts|mts|mjs|cjs|js)$/.test(file) && !/\.test\.|\/testing\/|node-test/.test(file));
  const names = new Set<string>();
  for (const file of files.filter(file => existsSync(new URL(file, ROOT)))) for (const match of readFileSync(new URL(file, ROOT), "utf8").matchAll(/\bOMB_[A-Z0-9_]+\b/g)) names.add(match[0]);
  return [...names].sort();
}

describe("the box's environment allow-list", () => {
  it("keeps what an engine needs and drops the server's own settings and the control plane", () => {
    const kept = boxEnvironment({
      PATH: "/usr/bin", HOME: "/data", LANG: "C.UTF-8", TZ: "Europe/Berlin", LC_ALL: "C", TERM: "xterm",
      ANTHROPIC_API_KEY: "sk-ant-1", ANTHROPIC_BASE_URL: "http://127.0.0.1:18080/b/t/anthropic", CLAUDE_CONFIG_DIR: "/data/.claude",
      OPENAI_API_KEY: "sk-1", CODEX_HOME: "/data/.codex", AI_BOT_HOOK_URL: "http://127.0.0.1:8799/api/internal/hook", AI_BOT_COMMS_TOKEN: "cap",
      HTTPS_PROXY: "http://127.0.0.1:3128", NO_PROXY: "127.0.0.1", NPM_CONFIG_LOGLEVEL: "error", ELECTRON_RUN_AS_NODE: "1",
      AI_BOT_CLOUD_BOOTSTRAP_SECRET: "s", AI_BOT_CLOUD_MACHINE_ID: "m", AI_BOT_CLOUD_ADMIN_URL: "https://a", AI_BOT_LICENSE_KEY: "k",
      AI_BOT_DATA_DIR: "/data/.aibot", AI_BOT_PORT: "8799", AI_BOT_LOOPBACK_TRUST: "owner", AWS_SECRET_ACCESS_KEY: "aws", SSH_AUTH_SOCK: "/x",
      SOME_RANDOM_NAME: "x", EMPTY: undefined,
    });
    expect(Object.keys(kept).sort()).toEqual([
      "ANTHROPIC_API_KEY", "ANTHROPIC_BASE_URL", "CLAUDE_CONFIG_DIR", "CODEX_HOME", "ELECTRON_RUN_AS_NODE", "HOME", "HTTPS_PROXY", "LANG", "LC_ALL",
      "NO_PROXY", "NPM_CONFIG_LOGLEVEL", "AI_BOT_COMMS_TOKEN", "AI_BOT_HOOK_URL", "OPENAI_API_KEY", "PATH", "TERM", "TZ",
    ].sort());
  });

  // The CLI's session token and server address (server/headless/client.ts, scripts/mcp-server.ts): an operator may put
  // them in the server's environment, and nothing that runs in a box reads them. The engines' own AI_BOT_ keys
  // (AI_BOT_CODEX_API_KEY, AI_BOT_CHATGPT_TOKEN) still pass, and a spawn's allowEnv never lifts these two.
  it("keeps the CLI's session token and server address on the server, and the engines' AI_BOT_ keys in the box", () => {
    const kept = boxEnvironment(
      { AI_BOT_TOKEN: "aibot_sess_x", AI_BOT_URL: "http://127.0.0.1:8799", AI_BOT_CODEX_API_KEY: "k", AI_BOT_CHATGPT_TOKEN: "t" },
      new Set(), new Set(["AI_BOT_TOKEN", "AI_BOT_URL"]),
    );
    expect(Object.keys(kept).sort()).toEqual(["AI_BOT_CHATGPT_TOKEN", "AI_BOT_CODEX_API_KEY"]);
  });

  it("keeps what Antigravity's runtime is started with: its harness, its file storage switch and the browser hook", () => {
    for (const name of ["ANTIGRAVITY_HARNESS_PATH", "AGY_ACP_FORCE_FILE_STORAGE", "BROWSER", "GEMINI_HOME"]) expect(boxEnvironmentAllows(name), name).toBe(true);
  });

  it("keeps what Antigravity's native CLI is started with: no self-update, and the SSH_CONNECTION that keeps its sign-in in the profile", () => {
    for (const name of ["AGY_CLI_DISABLE_AUTO_UPDATE", "SSH_CONNECTION"]) expect(boxEnvironmentAllows(name), name).toBe(true);
    expect(boxEnvironment({ SSH_CONNECTION: "127.0.0.1 0 127.0.0.1 0", AGY_CLI_DISABLE_AUTO_UPDATE: "1" })).toEqual({ SSH_CONNECTION: "127.0.0.1 0 127.0.0.1 0", AGY_CLI_DISABLE_AUTO_UPDATE: "1" });
    // A server started over SSH: its own session's addresses never reach a box.
    expect(boxEnvironment({ SSH_CONNECTION: "203.0.113.7 51234 10.0.0.5 22", PATH: "/usr/bin" })).toEqual({ PATH: "/usr/bin" });
  });

  it("vouches only for the names the engine instance's own environment set, with its own value", () => {
    expect(instanceEnvNames({ NANO_GPT_API_KEY: "n", OPENCODE_API_KEY: "o", GONE: "g" }, { NANO_GPT_API_KEY: "n", OPENCODE_API_KEY: "server's", PATH: "/usr/bin" }))
      .toEqual(["NANO_GPT_API_KEY"]);
  });

  it("passes only the AI_BOT_ names a boxed process reads; an operator's own settings stay on the server", () => {
    const kept = boxEnvironment({
      AI_BOT_SIGNIN_SMTP_URL: "smtp://user:pass@mail.example.com", AI_BOT_SIGNIN_EMAILS: "a@example.com", AI_BOT_PHONE_SECRET_PUBLIC_KEY: "k",
      AI_BOT_TEST_INTERNAL_CAPABILITY_KEY: "k", AI_BOT_PUBLIC_URL: "https://x", AI_BOT_SOMETHING_NEW: "x", AI_BOT_EXTRA_PATH: "/opt/tools/bin",
      AI_BOT_MCP_TOKEN_BROWSER: "t", AI_BOT_GATE_CONFIG_ab12: "{}", AI_BOT_REMOTE_MCP_CONFIG_cd34: "{}", AI_BOT_HARNESS_URL: "http://127.0.0.1:8799",
    });
    expect(Object.keys(kept).sort()).toEqual(["AI_BOT_EXTRA_PATH", "AI_BOT_GATE_CONFIG_ab12", "AI_BOT_HARNESS_URL", "AI_BOT_MCP_TOKEN_BROWSER", "AI_BOT_REMOTE_MCP_CONFIG_cd34"]);
  });

  it("every AI_BOT_ name the server knows has a decision: passed to a bot's box or kept on the server", () => {
    const passed = (name: string) => BOX_ENV_AI_BOT_NAMES.has(name) || BOX_ENV_AI_BOT_PREFIXES.includes(name);
    const undecided = knownOmbNames().filter((name) => !passed(name) && !SERVER_ONLY_OMB.has(name));
    expect(undecided, "add each to BOX_ENV_AI_BOT_NAMES in env.ts if a bot's engine, hook or MCP proxy reads it, else to SERVER_ONLY_OMB here").toEqual([]);
    expect([...BOX_ENV_AI_BOT_NAMES].filter((name) => SERVER_ONLY_OMB.has(name))).toEqual([]);
    for (const name of SERVER_ONLY_OMB) if (!name.endsWith("_")) expect(boxEnvironmentAllows(name), name).toBe(false);
  });

  it("returns a fresh object, never the caller's", () => {
    const source = { PATH: "/usr/bin" };
    const kept = boxEnvironment(source);
    kept.PATH = "/changed";
    expect(source.PATH).toBe("/usr/bin");
  });


  it("keeps the keys one spawn vouches for, under any name, past the allow-list and the deny, never past the never-list or AI_BOT_", () => {
    const deny = new Set(["OPENCODE_API_KEY", "AI_BOT_COMPOSIO_BROKER_TOKEN"]);
    const allow = new Set(["NANO_GPT_API_KEY", "OPENCODE_API_KEY", "AI_BOT_LICENSE_KEY", "AI_BOT_CLOUD_AI_TOKEN", "AI_BOT_COMPOSIO_BROKER_TOKEN"]);
    const env = { NANO_GPT_API_KEY: "n", OPENCODE_API_KEY: "o", AI_BOT_LICENSE_KEY: "l", AI_BOT_CLOUD_AI_TOKEN: "c", AI_BOT_COMPOSIO_BROKER_TOKEN: "b", DEEPSEEK_API_KEY: "d" };
    expect(boxEnvironment(env, deny, allow)).toEqual({ NANO_GPT_API_KEY: "n", OPENCODE_API_KEY: "o" });
    expect(boxEnvironment(env, deny)).toEqual({});
  });


  it("a denied name loses even against an allowing list or prefix, and the never-list beats everything", () => {
    expect(boxEnvironmentAllows("AI_BOT_COMMS_TOKEN")).toBe(true);
    expect(boxEnvironmentAllows("AI_BOT_COMMS_TOKEN", new Set(["AI_BOT_COMMS_TOKEN"]))).toBe(false);
    expect(boxEnvironmentAllows("ANTHROPIC_API_KEY", new Set(["ANTHROPIC_API_KEY"]))).toBe(false);
    expect(boxEnvironmentAllows("AI_BOT_COMPOSIO_BROKER_TOKEN")).toBe(false);
    for (const name of BOX_ENV_NEVER) expect(boxEnvironmentAllows(name), name).toBe(false);
    expect(boxEnvironmentAllows("AI_BOT_CLOUD_ANYTHING")).toBe(false);
    expect(boxEnvironmentAllows("AI_BOT_CLOUDFLARED_PATH")).toBe(false);
    expect(BOX_ENV_NAMES.has("PATH")).toBe(true);
  });
});

it("never admits current or legacy CLI credentials into a bot box", () => {
  const env = { AI_BOT_VAULT_KEY: "vault-private", AI_BOT_INTERNAL_DATA_DIR_LEASE: "owner-private", AI_BOT_TOKEN: "current", AI_BOT_URL: "https://current.example", };
  expect(boxEnvironment(env)).toEqual({});
  expect(boxEnvironment(env, new Set(), new Set(Object.keys(env)))).toEqual({});
});
