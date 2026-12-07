export const NATIVE_OFFICE_APPS = ["welink", "weclaw"] as const;
export type NativeOfficeApp = typeof NATIVE_OFFICE_APPS[number];
/** Platform login health is separate from the saved application binding; no credentials are returned. */
export interface NativeOfficeAuth {
  state: "checking" | "ready" | "renewing" | "needs-login" | "client-closed" | "account-changed" | "unavailable";
  checkedAt?: number;
}
export interface NativeOfficeStatus {
  id: NativeOfficeApp;
  available: boolean;
  supported: boolean;
  executable: string;
  connected: boolean;
  configured?: boolean;
  auth?: NativeOfficeAuth;
  account?: string;
  login?: { id: string; state: "waiting" | "confirmed" | "failed"; qr?: string };
  problem?: "missing" | "needs-login" | "account-changed" | "unavailable";
}
export function nativeOfficeApp(server: { command?: unknown; args?: unknown }): NativeOfficeApp | undefined {
  if (typeof server.command !== "string" || !Array.isArray(server.args) || typeof server.args[0] !== "string" || !/(?:^|[/\\])native-office-mcp\.(?:ts|js)$/.test(server.args[0])) return;
  const args = server.args;
  return NATIVE_OFFICE_APPS.find(id => args[1] === id);
}
export const isNativeOfficeWrite = (tool: string): boolean => ["WELINK_WRITE", "WECLAW_AGENT_TASK"].includes(tool.split("__").at(-1) || "");
