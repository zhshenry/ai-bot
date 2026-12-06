import type { Message, OptionCardData } from "@/state/store";

export function toolApproval(id: string, card: Partial<OptionCardData> = {}, message: Partial<Message> = {}): Message {
  return { id, role: "bot", kind: "options", at: 1, turnId: "turn-1", requestMessageId: "user-1", ...message,
    card: { title: "Local computer approval", subtitle: '{"session":"codex-watch"}', options: ["Allow", "Deny"],
      requestId: id, tool: "list_windows", requestType: "permission", approvalScope: "local-computer", answered: "allow", ...card } };
}
