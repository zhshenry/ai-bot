import type { Message } from "@/state/store";

export const profileReceipt = (id: string, changes = { name: "CODEX监管员" } as Record<string, string>, extra: Partial<Message> = {}): Message => ({
  id, role: "bot", kind: "options", at: 1000, card: { title: "Update profile", subtitle: "Original receipt details", options: [], tool: "update_profile", requestId: id, autoApplied: true, answered: "allow",
    profileRequest: { version: 1, requestId: id, botId: "actor", threadId: "main", targetBotId: "target", targetName: "咕咕", createdAt: 1, reason: "asked", expectedRevision: "v1", changes,
      before: { name: "咕咕", soul: "我是咕咕，负责查看 Codex 状态。" }, undo: { appliedRevision: "v2" } } }, ...extra,
});
