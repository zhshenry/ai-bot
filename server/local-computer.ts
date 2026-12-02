import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { SPAWNED_PROXIES } from "./proxy-paths.ts";
import { defaultDataDir } from "./data-dir.ts";

export type LocalComputerConnection = {
  command: string;
  args: string[];
  env: Record<string, string>;
  platform: "linux" | "win32";
  generation?: string;
  scope: "local-computer";
};

/** `journal`: the bridge records each computer call for saved steps. */
export function gatedLocalComputer(
  connection: LocalComputerConnection,
  control: { url: string; token: string },
  journal = false,
): LocalComputerConnection {
  return {
    ...connection,
    command: process.execPath,
    args: ["--experimental-strip-types", SPAWNED_PROXIES.localComputer],
    env: {
      ...connection.env,
      // Packaged, execPath is Electron: without this the MCP client relaunches AI Bot instead of the headless gate.
      ELECTRON_RUN_AS_NODE: "1",
      AI_BOT_CUA_COMMAND: connection.command,
      AI_BOT_CUA_ARGS: JSON.stringify(connection.args),
      AI_BOT_CUA_PLATFORM: connection.platform,
      AI_BOT_CONTROL_URL: control.url,
      AI_BOT_CONTROL_TOKEN: control.token,
      AI_BOT_COMPUTER_JOURNAL: journal ? "1" : "0",
    },
  };
}

/** This computer's bridge also answers file tools (host-file-tools.ts); the person's approval level gates each call. */
export function withHostFiles<T extends { env: Record<string, string>; scope?: "local-computer"; platform?: LocalComputerConnection["platform"] }>(connection: T): T {
  if (connection.scope !== "local-computer" || !connection.env.AI_BOT_CUA_COMMAND || !connection.platform) return connection;
  return { ...connection, env: { ...connection.env, AI_BOT_HOST_FILES: "1", AI_BOT_PROTECTED_DATA_DIR: connection.env.AI_BOT_PROTECTED_DATA_DIR || defaultDataDir() } };
}

type LegacyConnectionDescriptor = {
  mode?: string;
  socketPath?: unknown;
  mcpCommand?: unknown;
  mcpArgs?: unknown;
  mcpEnv?: unknown;
  status?: unknown;
};

function legacyPlatform(platform: NodeJS.Platform): "win32" | null {
  if (platform === "win32") return platform;
  return null;
}

function decodeLegacyDescriptor(
  value: LegacyConnectionDescriptor,
  platform: NodeJS.Platform,
): LocalComputerConnection | null {
  const supportedPlatform = legacyPlatform(platform);
  if (!supportedPlatform || !value ||
      !(value.mode === "embedded") ||
      (Object.hasOwn(value, "status") && value.status !== "ready") ||
      typeof value.socketPath !== "string" || !value.socketPath ||
      typeof value.mcpCommand !== "string" || !value.mcpCommand.trim()) {
    return null;
  }
  if (!Array.isArray(value.mcpArgs) || value.mcpArgs[0] !== "mcp") return null;
  if (!value.mcpEnv || typeof value.mcpEnv !== "object" || Array.isArray(value.mcpEnv)) return null;
  const args = value.mcpArgs;
  if (!args.every((arg) => typeof arg === "string")) return null;
  const env = value.mcpEnv;
  if (!Object.values(env).every((entry) => typeof entry === "string")) return null;
  return {
    command: value.mcpCommand,
    args,
    env: env as Record<string, string>,
    platform: supportedPlatform,
    scope: "local-computer",
  };
}

/** Legacy descriptors name any command, so the file must be a regular non-symlink owned by this user and closed to
 * group/other writes. libuv reports every writable Windows file as uid 0 mode 0o666, so only the symlink rule applies there. */
function validateLegacyDescriptorRuntime(
  descriptorFile: string,
  platform: NodeJS.Platform,
  { uid = process.getuid?.() ?? -1 }: { uid?: number } = {},
): boolean {
  try {
    const stat = lstatSync(descriptorFile);
    if (!stat.isFile() || stat.isSymbolicLink()) return false;
    if (platform !== "win32" && (stat.uid !== uid || (stat.mode & 0o022) !== 0)) return false;
    return true;
  } catch {
    return false;
  }
}

export function decodeCuaConnection(raw: unknown, { platform = process.platform }: { platform?: NodeJS.Platform } = {}): LocalComputerConnection | null {
  if (platform !== "win32" || !raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  return decodeLegacyDescriptor(raw as LegacyConnectionDescriptor, platform);
}


export function cuaUnavailableReason(raw: unknown, platform: NodeJS.Platform = process.platform): string | null {
  if (!legacyPlatform(platform) || !raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (Object.keys(record).length !== 2 || record.mode !== "unavailable") return null;
  const reason = record.reason;
  return typeof reason === "string" && reason.trim() && reason.length <= 2_000 ? reason.trim() : null;
}

/** The desktop app's own record of its driver, read only by the packaging smoke check. No server mounts this computer from
 * it: the app hands its own server the connection instead (desktop-computer.ts), so the file grants nothing. */
export function readCuaConnection({
  platform = process.platform,
  userData,
  validateLegacyRuntime = validateLegacyDescriptorRuntime,
}: {
  platform?: NodeJS.Platform;
  userData?: string;
  validateLegacyRuntime?: (file: string, platform: NodeJS.Platform) => boolean;
}): LocalComputerConnection | null {
  if (platform !== "win32" || !userData) return null;
  const file = join(userData, "cua-connection.json");
  try {
    const raw = JSON.parse(readFileSync(file, "utf8"));
    return validateLegacyRuntime(file, platform) ? decodeCuaConnection(raw, { platform }) : null;
  } catch {
    return null;
  }
}
