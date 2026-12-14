import { isDesktopPeer, type DesktopPeerId } from "../../shared/desktop-peer.ts";
export const peerControlActions = ["status", "rename", "delete", "interrupt"] as const;
export interface PeerSessionControl { application: DesktopPeerId; action: typeof peerControlActions[number]; threadId: string; sessionKey?: string; runtimeKey?: string; title?: string }
export function peerControlQuery(value: unknown): PeerSessionControl | null {
  if (!value || typeof value !== "object") return null;
  const input = value as PeerSessionControl;
  if (!isDesktopPeer(input.application) || !peerControlActions.includes(input.action) || typeof input.threadId !== "string" || !input.threadId || input.threadId.length > 2048) return null;
  if (input.action !== "status" && !/^[a-f0-9]{64}$/.test(input.sessionKey ?? "")) return null;
  if (input.action === "interrupt" && !/^[a-f0-9]{64}$/.test(input.runtimeKey ?? "")) return null;
  if (input.action === "rename" && (typeof input.title !== "string" || !input.title.trim() || input.title.length > 200)) return null;
  return input;
}
