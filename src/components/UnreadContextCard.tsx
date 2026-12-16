import { ArrowUpRight, Reply, X } from "lucide-react";
import { useId } from "react";
import { ELEVATED_FLOAT, ELEVATED_TINT } from "./elevated";
import type { Message } from "@/state/store";
import { activeLocale, t } from "@/lib/i18n";
import { localizedRelativeTime } from "@/lib/relative-time";
import { hasUnreadContextContent, unreadContextCitations, unreadContextContent, type UnreadContextAttachment } from "@/lib/unread-context";

function attachmentLabel(kind: UnreadContextAttachment): string {
  if (kind === "images") return t("chat.unreadContext.images");
  if (kind === "files") return t("chat.unreadContext.files");
  return `${t("chat.unreadContext.images")} / ${t("chat.unreadContext.files")}`;
}

/** The message that started the turn waiting above the unread divider, shown at the top of the conversation. */
export function UnreadContextCard({
  message,
  onJump,
  onClose,
}: {
  message: Message;
  onJump: () => void;
  onClose: () => void;
}) {
  const previewId = useId();
  const content = unreadContextContent(message);
  if (!hasUnreadContextContent(content)) return null;
  const { shown: citations, hidden: hiddenCitations } = unreadContextCitations(content.citations);
  const jumpLabel = t("chat.citation.goToSource");
  return (
    <div className="chat-column-dock w-full px-4 pb-3" data-unread-context-card data-testid="unread-context-card">
      <div className={`flex h-11 items-center rounded-[18px] px-1.5 text-[13px] text-ink-secondary ${ELEVATED_FLOAT}`}>
        <button
          type="button"
          aria-label={jumpLabel}
          aria-describedby={previewId}
          title={jumpLabel}
          onClick={onJump}
          className={`flex h-9 min-w-0 flex-1 items-center gap-3 rounded-[14px] px-2.5 focus-visible:outline-accent ${ELEVATED_TINT}`}
        >
          <Reply aria-hidden size={18} className="shrink-0 text-accent-text rtl:-scale-x-100" />
          <span className="shrink-0 border-e border-hairline pe-3 @max-[420px]/transcript:hidden">{t("chat.unreadContext.title")}</span>
          <span id={previewId} data-unread-context-body className="min-w-0 flex-1 truncate text-start text-[14px] text-ink">
            {content.text && <bdi>“{content.text}”</bdi>}
            {citations.map((citation) => (
              <span key={citation.id} data-unread-context-citation>
                {" "}{citation.comment && <bdi>{citation.comment} · </bdi>}<bdi>“{citation.quote}”</bdi>
              </span>
            ))}
            {hiddenCitations > 0 && <> {t("chat.unreadContext.moreCitations", { count: hiddenCitations })}</>}
            {content.attachment && attachmentLabel(content.attachment)}
          </span>
          <time className="shrink-0 pe-2 @max-[520px]/transcript:hidden">{localizedRelativeTime(message.at, activeLocale())}</time>
          <ArrowUpRight aria-hidden size={17} className="shrink-0 rtl:-scale-x-100" />
        </button>
        <button
          type="button"
          aria-label={t("common.close")}
          title={t("common.close")}
          onClick={onClose}
          className={`grid size-9 shrink-0 place-items-center rounded-full focus-visible:outline-accent ${ELEVATED_TINT}`}
        >
          <X aria-hidden size={17} />
        </button>
      </div>
    </div>
  );
}
