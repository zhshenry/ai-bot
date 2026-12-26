import type { DesktopPeerId, DesktopPeerStatus } from "../../shared/desktop-peer.ts";

export class PeerBridgeError extends Error {
  readonly problem: NonNullable<DesktopPeerStatus["problem"]>;
  constructor(problem: NonNullable<DesktopPeerStatus["problem"]>) { super(`Native desktop connection: ${problem}`); this.problem = problem; }
}

export type PeerOperation = "cloud_create" | "cloud_send" | "cloud_stop" | "probe" | "focus" | "list" | "read" | "inspect" | "create" | "start" | "poll" | "answer" | "cancel" | "rename" | "trash-impact" | "delete" | "release" | "campaign" | "checkin-status" | "checkin-claim";
export interface PeerSource { id: DesktopPeerId; executable: string; version: string }
export interface PeerIdentity { account: string; version: string; cloudAvailable?: boolean; authority?: string }
export interface PeerSession {
  id: string; title: string; project: string; model?: string; status: string; turnId?: string; account: string;
  updatedAt?: string | number; cloud?: boolean; cloudState?: string; agentId?: string; cloudTarget?: string; cloudAction?: "cloud_send" | "cloud_stop";
}
export interface PeerBridge {
  readonly alive: boolean;
  readonly closed: boolean;
  request<T = any>(operation: PeerOperation, args: Record<string, unknown>, signal: AbortSignal, assertCurrent?: () => void): Promise<T>;
  disconnect(): void;
  reconnect(signal: AbortSignal): Promise<void>;
  dispose(): void;
}
