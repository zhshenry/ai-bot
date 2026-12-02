export const NATIVE_OFFICE_APPS = ["welink", "weclaw"] as const;
export type NativeOfficeApp = typeof NATIVE_OFFICE_APPS[number];
export interface NativeOfficeStatus {
  id: NativeOfficeApp;
  available: boolean;
  supported: boolean;
  executable: string;
  connected: boolean;
  account?: string;
  login?: { id: string; state: "waiting" | "confirmed" | "failed"; qr?: string };
  problem?: "missing" | "needs-login" | "account-changed" | "unavailable";
}
export function nativeOfficeApp(server: { command?: unknown; args?: unknown }): NativeOfficeApp | undefined {
  if (typeof server.command !== "string" || !Array.isArray(server.args) || typeof server.args[0] !== "string" || !/(?:^|[/\\])native-office-mcp\.(?:ts|js)$/.test(server.args[0])) return;
  const args = server.args;
  return NATIVE_OFFICE_APPS.find(id => args[1] === id);
}
export const isNativeOfficeWrite = (tool: string): boolean => tool.split("__").at(-1) === "WELINK_WRITE";
