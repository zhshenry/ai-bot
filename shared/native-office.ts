import type { CliInstallState } from "./welink-cli-install.mjs";

export const NATIVE_OFFICE_APPS = ["welink", "weclaw", "tmeet"] as const;
export type NativeOfficeApp = typeof NATIVE_OFFICE_APPS[number];
/** Current host-verified mail availability; login does not verify a mailbox or enable sending. */
export interface WelinkMailAvailability { account?: string; mailbox: string | null; send: boolean }
/** Platform login health is separate from the saved application binding; no credentials are returned. */
export interface NativeOfficeAuth {
  state: "checking" | "ready" | "renewing" | "needs-login" | "client-closed" | "account-changed" | "unavailable";
  checkedAt?: number;
  /** Most recent successful CLI account and login verification, not a remote-service health check. */
  lastReadyAt?: number;
  /** Last completed renewal attempt; unchanged means the CLI remained usable without verified extension. */
  lastRecovery?: { at: number; result: "renewed" | "unchanged" | "failed" };
  /** Current renewal cooldown; a newly expired token or a status probe may be checked sooner. */
  nextRetryAt?: number;
}
export interface NativeOfficeStatus {
  id: NativeOfficeApp;
  available: boolean;
  supported: boolean;
  executable: string;
  cliPath?: string;
  cliSelectedPath?: string;
  managed?: boolean;
  cliInstall?: CliInstallState;
  connected: boolean;
  configured?: boolean;
  auth?: NativeOfficeAuth;
  account?: string;
  login?: { id: string; state: "waiting" | "confirmed" | "failed"; qr?: string; url?: string };
  problem?: "missing" | "needs-login" | "account-changed" | "unavailable";
}
export function nativeOfficeApp(server: { command?: unknown; args?: unknown }): NativeOfficeApp | undefined {
  if (typeof server.command !== "string" || !Array.isArray(server.args) || typeof server.args[0] !== "string" || !/(?:^|[/\\])native-office-mcp\.(?:ts|js)$/.test(server.args[0])) return;
  const args = server.args;
  return NATIVE_OFFICE_APPS.find(id => args[1] === id);
}
export function officeTurnDescriptor<T extends { command?: unknown; args?: unknown; env?: Record<string, string> }>(server: T, interactive = false): T {
  const app = nativeOfficeApp(server);
  if (app !== "weclaw" && app !== "tmeet") return server;
  const flag = app === "weclaw" ? "AI_BOT_WECLAW_INTERACTIVE" : "AI_BOT_TMEET_INTERACTIVE";
  return { ...server, env: { ...server.env, [flag]: interactive === true ? "1" : "0" } };
}
export const isNativeOfficeWrite = (tool: string): boolean => ["TMEET_WRITE", "WELINK_WRITE", "WELINK_MAIL_SEND_MESSAGE", "WELINK_MAIL_SAVE_ATTACHMENT", "WECLAW_AGENT_TASK", "WECLAW_SESSION_CREATE", "WECLAW_SESSION_SEND", "WECLAW_SESSION_STOP"].includes(tool.split("__").at(-1) || "");
