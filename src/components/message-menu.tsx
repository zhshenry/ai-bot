import { BookmarkPlus, Code, Copy, Eye, RefreshCw, Reply } from "lucide-react";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import { useContext } from "react";
import { ACTION_ICON, type MessageMenuItem } from "@/components/MessageActions";
import { openConversationDialog, TEAM_MEMORY_ITEM, TeamMemorySavesContext } from "@/components/conversation-share/conversation-share";

export function replyAndCopy(onReply: () => void, text: string): MessageMenuItem[] {
  return [
    { key: "reply", icon: <Reply {...ACTION_ICON} />, label: t("chat.reply"), onSelect: onReply },
    ...(text.trim() ? [{ key: "copy", icon: <Copy {...ACTION_ICON} />, label: t("chat.copyMessage"), onSelect: () => { void copyText(text); } }] : []),
  ];
}

/** "Save to team memory" on a message of a team bot's conversation; nothing in a group chat or off a team. */
function useTeamMemoryItem(text: string, messageId: string, botId?: string, threadId?: string): MessageMenuItem[] {
  const offered = useContext(TeamMemorySavesContext);
  if (!offered || !botId || !threadId || !text.trim() || messageId.startsWith("optimistic-")) return [];
  return [{ key: TEAM_MEMORY_ITEM, icon: <BookmarkPlus {...ACTION_ICON} />, label: t("teamMemorySave.menu"),
    onSelect: () => openConversationDialog({ kind: "memory", botId, threadId, messageId, text }) }];
}

export function useBotMessageMenu({
  text,
  botId,
  threadId,
  messageId,
  viewRaw,
  onToggleRaw,
  onRegenerate,
}: {
  text: string;
  botId?: string;
  /** The bot's conversation the message is in; a group chat names none. */
  threadId?: string;
  messageId: string;
  viewRaw: boolean;
  onToggleRaw: () => void;
  onRegenerate?: () => void;
}): MessageMenuItem[] {
  const teamMemory = useTeamMemoryItem(text, messageId, botId, threadId);
  const items: MessageMenuItem[] = [];
  if (text) {
    items.push({
      key: "raw",
      icon: viewRaw ? <Eye {...ACTION_ICON} /> : <Code {...ACTION_ICON} />,
      label: t(viewRaw ? "chat.showRenderedMarkdown" : "chat.showRawMarkdown"),
      onSelect: onToggleRaw,
    });
  }
  if (onRegenerate) items.push({ key: "regenerate", icon: <RefreshCw {...ACTION_ICON} />, label: t("chat.regenerate"), onSelect: onRegenerate });
  items.push(...teamMemory);
  return items;
}
