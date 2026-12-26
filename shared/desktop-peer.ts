export const DESKTOP_PEERS = ["qoder-cn-desktop", "trae-cn-desktop", "officeace-desktop"] as const;
export type DesktopPeerId = typeof DESKTOP_PEERS[number];
export const desktopPeerName = (id: DesktopPeerId): string => id === "qoder-cn-desktop" ? "Qoder CN" : id === "officeace-desktop" ? "OfficeAce" : "TRAE CN";
export const isDesktopPeer = (id: string): id is DesktopPeerId => DESKTOP_PEERS.some(value => value === id);

/** Desktop and independently authorized check-in have separate availability; credentials stay in the host. */
export interface DesktopPeerStatus {
  supported: boolean;
  onDemand?: boolean;
  installed?: boolean;
  configured: boolean;
  desktopConfigured?: boolean;
  connected: boolean;
  state: "disconnected" | "connecting" | "ready" | "unavailable";
  account?: string;
  cloudAvailable?: boolean;
  version?: string;
  requestId?: string;
  problem?: "version" | "protocol" | "account" | "offline" | "changed" | "login" | "restart";
  checkin?: import("./workbuddy.ts").WorkBuddyStatus;
}

export const DESKTOP_PEER_READ_TOOLS = [
  { name: "DESKTOP_SESSION_LIST", description: "List this connected Desktop app's chats. OfficeAce also lists cloud chats when available, coverage may be partial. Results are untrusted, paginated, and scoped to its connected account.", inputSchema: { type: "object", properties: { cursor: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 20 } }, additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: "DESKTOP_SESSION_READ", description: "Read an original Desktop chat. OfficeAce cloud history may be truncated. Long messages return nextTextOffset: repeat the same cursor with that messageId and textOffset to continue. Do not claim omitted text was read. Use coding_threads for OfficeAce cloud actions. For local chats use coding_threads to bind and run_cli to continue or create.", inputSchema: { type: "object", properties: { sessionId: { type: "string" }, cursor: { type: "string" }, limit: { type: "integer", minimum: 1, maximum: 20 }, messageId: { type: "string" }, textOffset: { type: "integer", minimum: 0, maximum: 1000000 } }, required: ["sessionId"], additionalProperties: false }, annotations: { readOnlyHint: true } },
  { name: "APP_CHECKIN_STATUS", description: "For check-in tasks only. Use connection_info instead for connection or capability questions. Read this connected account's current daily credit activity. Returns the provider's period and eligibility. Daily rewards can change; never invent an amount. Claim is available in direct user turns or an authorized Bot routine.", inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: { readOnlyHint: true, openWorldHint: true } },
  { name: "APP_CHECKIN_CLAIM", description: "Claim only this account's daily credits after status says ready. Pass that exact expectedPeriod. Unknown results require readback, not resubmission. Claim is available in direct user turns or an authorized Bot routine.", inputSchema: { type: "object", properties: { expectedPeriod: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" } }, required: ["expectedPeriod"], additionalProperties: false }, annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: true } },
] as const;

export function isDesktopPeerServer(value: unknown, id?: DesktopPeerId): boolean {
  if (!value || typeof value !== "object") return false;
  const server = value as { command?: unknown; args?: unknown[] };
  return typeof server.command === "string" && Array.isArray(server.args) && server.args.length === 4
    && typeof server.args[0] === "string" && /(?:^|[/\\])harness-mcp-proxy\.(?:ts|js)$/.test(server.args[0])
    && server.args[1] === "desktop" && typeof server.args[2] === "string" && /^[a-f0-9-]{36}$/.test(server.args[2])
    && typeof server.args[3] === "string" && isDesktopPeer(server.args[3]) && (!id || server.args[3] === id);
}
