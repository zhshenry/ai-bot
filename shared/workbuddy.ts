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
export type WorkBuddyProblem = "auth" | "account" | "personal" | "network" | "protocol" | "blocked" | "storage" | "changed" | "busy";
/** Reward is the provider's observed value; null means unknown, never a fabricated zero. */
export interface WorkBuddyCheckin {
  account: string;
  period: string;
  status: "ready" | "claimed" | "unavailable" | "pending";
  reward: number | null;
  claimedThisRequest: boolean;
}
export const WORKBUDDY_MCP_TOOLS = [
  { name: "APP_CHECKIN_STATUS", description: "Query the connected WorkBuddy personal account and current daily check-in status. Read-only; returns the period to use for an explicitly requested claim.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: true } },
  { name: "APP_CHECKIN_CLAIM", description: "Claim today's WorkBuddy check-in only when the user requests it. First query status and copy its exact period into expectedPeriod. An uncertain submission is never repeated; do not automatically change its target period. This tool is restricted to direct user turns. For requested automatic check-in, use trigger app_action and its separate account-specific confirmation; ordinary scheduled AI chats cannot claim.", inputSchema: { type: "object", properties: { expectedPeriod: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } }, required: ["expectedPeriod"], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true } },
] as const;
export function isWorkBuddyServer(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const server = value as { command?: unknown; args?: unknown };
  return typeof server.command === "string" && Array.isArray(server.args) && typeof server.args[0] === "string"
    && /(?:^|[/\\])harness-mcp-proxy\.(?:ts|js)$/.test(server.args[0]) && server.args[1] === "workbuddy" && typeof server.args[2] === "string" && /^[0-9a-f-]{36}$/.test(server.args[2]);
}
