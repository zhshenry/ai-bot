export const DESKTOP_APPS = [
  { id: "codeai-desktop", name: "CodeAI", directory: "CodeAI", keywords: "codeai desktop sessions history 桌面 会话 历史" },
  { id: "officeace-desktop", name: "OfficeAce", directory: "OfficeAce", keywords: "果办 officeace desktop conversations history 桌面 会话 历史" },
  { id: "workbuddy-desktop", name: "WorkBuddy", directory: "WorkBuddy", keywords: "workbuddy codebuddy desktop checkin daily reward 桌面 签到" },
  { id: "trae-cn-desktop", name: "TRAE CN", directory: "Trae CN", keywords: "trae traecn desktop checkin daily reward 中国版 桌面 签到" },
  { id: "qoder-cn-desktop", name: "Qoder CN", directory: "Qoder CN", keywords: "qoder desktop checkin daily reward 中国版 桌面 签到" },
] as const;
export type DesktopAppId = typeof DESKTOP_APPS[number]["id"];
/** Discovery is installation evidence only. It cannot authorize a tool or mark an app connected. */
export interface DesktopAppDiscovery {
  id: DesktopAppId;
  supported: boolean;
  installations: { executable: string; version?: string; versionSource?: "directory" | "product" }[];
}
