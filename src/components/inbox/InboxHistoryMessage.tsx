import type { Message } from "@/state/store";
import { t } from "@/lib/i18n";
import { toolLabel } from "@/lib/tool-label";
import { ChatMarkdown } from "../ChatMarkdown";
import { MessageAttachmentGallery } from "../AttachmentGallery";
import { ScreenFrame } from "../ScreenFrame";

export function InboxHistoryMessage({ message, threadId, name, routine = false }: { message: Message; threadId: string; name: string; routine?: boolean }) {
  const context = { threadId, messageId: message.id };
  if (routine && message.kind === "digest") return null;
  const raw = message.text ?? "";
  const text = routine && message.role === "user" ? raw.replace(/^\[(?:Scheduled routine|Routine) ".*" — do this now:\]\r?\nTrigger id: [\w-]+\r?\n/, "") : raw;
  return <section data-inbox-history-message={message.id} className="min-w-0 space-y-1.5 border-b border-hairline/40 pb-4 last:border-0">
    <div className="text-[12px] font-medium text-ink-secondary">{text !== raw ? t("computer.routines.title") : message.role === "user" ? t("inbox.you") : message.from?.name ?? name}</div>
    {text && <ChatMarkdown text={text} message={context} />}
    {message.card && <div className="space-y-1 rounded-lg border border-hairline px-3 py-2 text-[13px]">
      <p className="font-medium">{message.card.title}</p>
      {message.card.subtitle && message.card.subtitle !== text && <p className="whitespace-pre-wrap break-words text-ink-secondary">{message.card.subtitle}</p>}
    </div>}
    {message.tool && <details className="text-[12px] text-ink-secondary">
      <summary className="cursor-pointer break-words">{toolLabel(message.tool.name)}</summary>
      <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap break-words">{message.tool.output ?? message.tool.input}</pre>
    </details>}
    {message.kind === "screen" && <ScreenFrame threadId={threadId} message={message} />}
    <MessageAttachmentGallery text={text} attachments={message.attachments} message={context} />
  </section>;
}
