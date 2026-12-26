import { isDesktopPeer, type DesktopPeerId } from "../../shared/desktop-peer.ts";
export const peerControlActions = ["active_list", "status", "rename", "delete", "interrupt"] as const;
export const officeControlActions = [...peerControlActions, "cloud_create", "cloud_send", "cloud_stop"] as const;
type CloudControl = { application: "officeace-desktop" } & (
  { action: "cloud_create"; title: string } |
  { action: "cloud_send" | "cloud_stop"; threadId: string; sessionKey: string; runtimeKey: string; message?: string }
);
export type PeerSessionControl = CloudControl | LocalControl | { application: DesktopPeerId; action: "active_list" };
interface LocalControl { application: DesktopPeerId; action: Exclude<typeof peerControlActions[number], "active_list">; threadId: string; sessionKey?: string; runtimeKey?: string; title?: string }
export function peerControlQuery(value: unknown): PeerSessionControl | null {
  if (!value || typeof value !== "object") return null;
  const args = value as Record<string, unknown>;
  if (args.application === "officeace-desktop") {
    if (args.action === "cloud_create") {
      if (args.threadId !== undefined || args.message !== undefined || args.runtimeKey !== undefined || args.sessionKey !== undefined ||
        typeof args.title !== "string" || !args.title.trim() || args.title.length > 200 || /[\r\n\t]/.test(args.title)) return null;
      return { application: args.application, action: args.action, title: args.title.trim() };
    }
    if (args.action === "cloud_send" || args.action === "cloud_stop") {
      if (typeof args.threadId !== "string" || !/^cloud-[\w-]{1,100}$/.test(args.threadId) || args.title !== undefined
        || typeof args.sessionKey !== "string" || !/^[a-f0-9]{64}$/.test(args.sessionKey)
        || typeof args.runtimeKey !== "string" || !/^[a-f0-9]{64}$/.test(args.runtimeKey)) return null;
      if (args.action === "cloud_send" ? typeof args.message !== "string" || !args.message.trim() || args.message.length > 4000 : args.message !== undefined) return null;
      return { application: args.application, action: args.action, threadId: args.threadId, sessionKey: args.sessionKey,
        runtimeKey: args.runtimeKey, ...(typeof args.message === "string" ? { message: args.message } : {}) };
    }
  }
  if (typeof args.application === "string" && isDesktopPeer(args.application) && args.action === "active_list") {
    return Object.keys(value).every(key => key === "application" || key === "action") ? { application: args.application, action: args.action } : null;
  }
  const input = value as LocalControl;
  if (!isDesktopPeer(input.application) || !peerControlActions.includes(input.action) || typeof input.threadId !== "string" || !input.threadId || input.threadId.length > 2048) return null;
  if (input.action !== "status" && !/^[a-f0-9]{64}$/.test(input.sessionKey ?? "")) return null;
  if (input.action === "interrupt" && !/^[a-f0-9]{64}$/.test(input.runtimeKey ?? "")) return null;
  if (input.action === "rename" && (typeof input.title !== "string" || !input.title.trim() || input.title.length > 200)) return null;
  return input;
}
