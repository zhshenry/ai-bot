// Exact app-owned browser state that belongs in an encrypted full backup.
// Never include cookies, authentication tokens, connection caches or unknown keys.
export const WORKSPACE_BACKUP_CLIENT_KEYS = [
  "aibot-drafts",
  "aibot-draft-attachments",
  "aibot-draft-send-ids",
  "aibot-draft-channel-modes",
  "aibot-skin",
  "aibot-show-threads",
  "aibot-show-run-card",
  "aibot-send-key",
  "aibot-color-user-bubbles",
  "aibot-chat-width",
  "aibot.sidebarDensity",
  "aibot.sidebarCollapsedSections.v1",
  "aibot.sidebarSectionOrder.v1",
] as const;

export type WorkspaceBackupClientState = Partial<Record<(typeof WORKSPACE_BACKUP_CLIENT_KEYS)[number], string>>;
