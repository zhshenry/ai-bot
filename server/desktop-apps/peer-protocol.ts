import type { DesktopPeerId } from "../../shared/desktop-peer.ts";

export type PeerOperation = "probe" | "list" | "read" | "inspect" | "create" | "start" | "poll" | "answer" | "cancel" | "rename" | "delete" | "release" | "campaign" | "checkin-status" | "checkin-claim";
export interface PeerSource { id: DesktopPeerId; executable: string; version: string }
export interface PeerIdentity { account: string; version: string; authority?: string }
export interface PeerSession {
  id: string; title: string; project: string; model?: string; status: string; turnId?: string; account: string;
  updatedAt?: string | number;
}
export interface PeerBridge {
  readonly alive: boolean;
  readonly closed: boolean;
  request<T = any>(operation: PeerOperation, args: Record<string, unknown>, signal: AbortSignal, assertCurrent?: () => void): Promise<T>;
  disconnect(): void;
  reconnect(signal: AbortSignal): Promise<void>;
  dispose(): void;
}
