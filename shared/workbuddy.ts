export const WORKBUDDY_SERVER = "workbuddy";
export const WORKBUDDY_TOOLS = ["APP_CHECKIN_STATUS", "APP_CHECKIN_CLAIM"] as const;
export type WorkBuddyTool = typeof WORKBUDDY_TOOLS[number];
/** Browser-facing connection state; credentials and provider login state stay in the host. */
export interface WorkBuddyStatus {
  supported: boolean;
  configured: boolean;
  connected: boolean;
  account?: { id: string; name: string };
  auth: "ready" | "needs-login" | "account-changed" | "unavailable";
  checkin?: WorkBuddyCheckin;
  login?: { id: string; state: "waiting" | "failed"; url?: string };
  problem?: WorkBuddyProblem;
}
export type WorkBuddyProblem = "auth" | "account" | "personal" | "network" | "protocol" | "blocked" | "device" | "denied" | "storage" | "changed" | "busy";
/** Reward is the provider's observed value; null means unknown, never a fabricated zero. */
export interface WorkBuddyCheckin {
  account: string;
  period: string;
  status: "ready" | "claimed" | "unavailable" | "pending";
  reward: number | null;
  claimedThisRequest: boolean;
}
export const WORKBUDDY_MCP_TOOLS = [
  { name: "APP_CHECKIN_STATUS", description: "For check-in tasks only. Use connection_info instead for connection or capability questions. Query the connected WorkBuddy personal account and current daily check-in status. Read-only; returns the period to use for an explicitly requested claim.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: true } },
  { name: "APP_CHECKIN_CLAIM", description: "Claim WorkBuddy check-in in a direct user turn or a separately authorized routine. Query status first and pass its exact period as expectedPeriod only when ready. Check status after an uncertain result and do not resubmit.", inputSchema: { type: "object", properties: { expectedPeriod: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } }, required: ["expectedPeriod"], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true } },
] as const;
export function isWorkBuddyServer(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const server = value as { command?: unknown; args?: unknown };
  return typeof server.command === "string" && Array.isArray(server.args) && typeof server.args[0] === "string"
    && /(?:^|[/\\])harness-mcp-proxy\.(?:ts|js)$/.test(server.args[0]) && server.args[1] === "workbuddy" && typeof server.args[2] === "string" && /^[0-9a-f-]{36}$/.test(server.args[2]);
}
