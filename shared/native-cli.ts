export const CLI_DEFAULT_MODEL = "cli-default";
export const GROK_BUILD_CLI_VERSION = /^(?!\d{4}\.\d{1,2}\.\d{1,2}(?:-[\w-]+)?\s*$)(?:grok(?:[ -]build)?\s+)?v?(?:[2-9]|[1-9]\d+)\.\d+\.\d+(?:-[\da-z.-]+)?(?:\+[\da-z.-]+)?\s*$/i;

export function codexInstallationSource(executable: string): "cli" | "desktop" {
  const file = executable.replaceAll("\\", "/");
  return /(?:^|\/)OpenAI\.Codex_[^/]+\/app\/resources\/codex\.exe$/i.test(file)
    || /(?:^|\/)OpenAI\/Codex\/bin\/(?:[^/]+\/)?codex\.exe$/i.test(file) ? "desktop" : "cli";
}

export const DESKTOP_NATIVE_KINDS: readonly string[] = ["codex", "claudeAgent", "cursorAgent", "deepseekAgent"];

export function nativeCliInstallationSource(kind: string, executable: string): "cli" | "desktop" {
  const file = executable.replaceAll("\\", "/");
  if (kind === "codex") return codexInstallationSource(executable);
  const desktop = kind === "claudeAgent" ? /(?:^|\/)Claude\/claude-code\/\d+\.\d+\.\d+[^/]*\/claude\.exe$/i.test(file)
    : kind === "cursorAgent" ? /(?:^|\/)anysphere\.cursor-agent-worker\/agent-cli\/\.local\/share\/(?:cursor-agent|grok-build)\/versions\/[^/]+\/(?:index\.js|grok\.exe)$/i.test(file)
    : kind === "deepseekAgent" && /\/resources\/runtime\/cli\/bin\/dsh\.cmd$/i.test(file);
  return desktop ? "desktop" : "cli";
}

export function cursorDesktopNode(executable: string): string | undefined {
  return /index\.js$/i.test(executable) && nativeCliInstallationSource("cursorAgent", executable) === "desktop" ? executable.replace(/index\.js$/i, "node.exe") : undefined;
}

export const NATIVE_CLIS = [
  { instanceId: "claude", driverKind: "claudeAgent", name: "Claude", command: "claude", setupArgs: [] },
  { instanceId: "codex", driverKind: "codex", name: "Codex", command: "codex", setupArgs: [] },
  { instanceId: "grok", driverKind: "grokAgent", name: "Grok Build", command: "grok", setupArgs: [] },
  { instanceId: "cursor", driverKind: "cursorAgent", name: "Grok Build (formerly Cursor)", command: "cursor-agent", setupArgs: ["login"] },
  { instanceId: "pi", driverKind: "piAgent", name: "pi", command: "pi", setupArgs: [] },
  { instanceId: "deepseek", driverKind: "deepseekAgent", name: "DSH", command: "dsh", setupArgs: [] },
  { instanceId: "hermes", driverKind: "hermesAgent", name: "Hermes", command: "hermes", setupArgs: ["setup"] },
  { instanceId: "trae-cn", driverKind: "traeAgent", name: "TRAE", command: "traecli", setupArgs: [] },
  { instanceId: "qoder-cn", driverKind: "qoderCnAgent", name: "Qoder CN", command: "qodercn", setupArgs: [] },
  { instanceId: "workbuddy-code", driverKind: "workbuddyCodeAgent", name: "WorkBuddy Code", command: "codebuddy", setupArgs: [] },
] as const;

export type NativeCliKind = (typeof NATIVE_CLIS)[number]["driverKind"];
export const nativeCli = (kind: string) => NATIVE_CLIS.find((cli) => cli.driverKind === kind);

export interface NativeAppDefinition {
  instanceId: string;
  driverKind: NativeCliKind;
  name: string;
  command: string;
  setupArgs: readonly string[];
  source: "cli" | "desktop";
}

export const NATIVE_APPS: readonly NativeAppDefinition[] = [
  ...NATIVE_CLIS.map((cli) => ({ ...cli, source: "cli" as const,
    name: cli.instanceId === "claude" ? "Claude Code CLI" : `${cli.name} CLI`,
  })),
  ...NATIVE_CLIS.filter((cli) => DESKTOP_NATIVE_KINDS.includes(cli.driverKind)).map((cli) => ({ ...cli,
    instanceId: `${cli.instanceId}-desktop`, source: "desktop" as const,
    name: cli.instanceId === "claude" ? "Claude Code Desktop" : `${cli.name} Desktop`,
  })),
];

export const nativeApp = (instanceId: string, kind?: string) => NATIVE_APPS.find((app) => app.instanceId === instanceId && (!kind || app.driverKind === kind));

export function isNativeConnection(kind: string, config: unknown): boolean {
  if (!nativeCli(kind)) return false;
  const raw = config as Record<string, unknown> | undefined;
  return !raw?.managed && !raw?.endpoint && !raw?.endpointModels && !raw?.requireApiKey && !raw?.authMode && !raw?.configDir;
}

/** Read-only facts about a CLI's local configuration; never file contents or credentials. */
export interface NativeCliConfigInfo {
  directory: string;
  directoryExists: boolean;
  state: "detected" | "missing" | "unknown";
  defaultModel?: string;
  resolvedDefaultModel?: string;
  taskModel?: string;
  taskModelNeedsReview?: boolean;
  models?: Array<{ id: string; label: string }>;
  /** Opaque configuration revision; a discovered model list belongs to this connection. */
  modelScope?: string;
  provider?: string;
}
