export const workbuddyControlActions = ["active_list", "status", "rename", "delete", "interrupt"] as const;
export type WorkBuddySessionControl = { application: "workbuddy-desktop"; action: "active_list" } | {
  application: "workbuddy-desktop";
  action: Exclude<typeof workbuddyControlActions[number], "active_list">;
  threadId: string;
  sessionKey?: string;
  runtimeKey?: string;
  title?: string;
};
export function workbuddyControlQuery(value: unknown): WorkBuddySessionControl | null {
  if (!value || typeof value !== "object") return null;
  const input = value as WorkBuddySessionControl;
  if (input.application !== "workbuddy-desktop") return null;
  if (input.action === "active_list") {
    return Object.keys(value).every(key => key === "application" || key === "action") ? input : null;
  }
  if (!workbuddyControlActions.includes(input.action) || typeof input.threadId !== "string" || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/.test(input.threadId)) return null;
  if (input.action !== "status" && !/^[a-f0-9]{64}$/.test(input.sessionKey ?? "")) return null;
  if (input.action === "interrupt" && !/^[a-f0-9]{64}$/.test(input.runtimeKey ?? "")) return null;
  if (input.action === "rename" && (typeof input.title !== "string" || !input.title.trim() || input.title.length > 200)) return null;
  return input;
}
