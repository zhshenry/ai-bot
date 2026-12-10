import { Reply, X } from "lucide-react";

import { cn } from "@/lib/cn";
import { peerLine } from "@/lib/peer-message";
import { replyAuthor, replySnippet } from "@/lib/replies";
import { t } from "@/lib/i18n";
import type { Message } from "@/state/store";

const QUOTE_CAPSULE = "inline-flex w-fit max-w-full min-w-0 items-center gap-1.5 rounded-full bg-ink/[0.06] py-1 text-[13px] leading-5 text-ink-secondary";

function QuoteBody({ who, excerpt }: { who: string; excerpt: string }) {
  return (
    <>
      <Reply size={14} aria-hidden="true" className="shrink-0 rtl:-scale-x-100" />
      <span className="sr-only">{who}: </span>
      <span dir="auto" className="min-w-0 truncate">{excerpt}</span>
    </>
  );
}

function QuoteDismiss({ onClear }: { onClear: () => void }) {
  return (
    <button
      type="button"
      onClick={onClear}
      aria-label={t("chat.reply.cancel")}
      title={t("chat.reply.cancel")}
      className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-ink-tertiary hover:bg-ink/10 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus"
    >
      <X size={14} aria-hidden="true" />
    </button>
  );
}

export function ReplyQuote({
  message,
  fallbackName,
  onJump,
  onClear,
}: {
  message: Message;
  fallbackName?: string;
  onJump?: () => void;
  onClear?: () => void;
}) {
  const who = t("chat.reply.replyingTo", { name: replyAuthor(message, fallbackName) });
  const excerpt = replySnippet(peerLine(message)?.body ?? message.text ?? "");
  const body = <QuoteBody who={who} excerpt={excerpt} />;
  if (onJump && !onClear) {
    return (
      <button
        type="button"
        data-reply-quote=""
        data-quote-capsule=""
        onClick={onJump}
        title={t("chat.reply.jump")}
        className={cn(QUOTE_CAPSULE, "px-2.5 text-start hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus")}
      >
        {body}
      </button>
    );
  }
  return (
    <div data-reply-quote="" data-quote-capsule="" className={cn(QUOTE_CAPSULE, onClear ? "ps-2.5 pe-1" : "px-2.5")}>
      {onJump ? (
        <button type="button" onClick={onJump} title={t("chat.reply.jump")} className="inline-flex min-w-0 items-center gap-1.5 text-start hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
          {body}
        </button>
      ) : body}
      {onClear && <QuoteDismiss onClear={onClear} />}
    </div>
  );
}

export function ComposerReplyStrip({
  message,
  fallbackName,
  onClear,
}: {
  message: Message;
  fallbackName?: string;
  onClear?: () => void;
}) {
  const who = t("chat.reply.replyingTo", { name: replyAuthor(message, fallbackName) });
  const excerpt = replySnippet(peerLine(message)?.body ?? message.text ?? "");
  return (
    <div
      role="group"
      aria-label={who}
      title={who}
      data-composer-reply=""
      data-quote-capsule=""
      className={cn(QUOTE_CAPSULE, "mb-2 ps-2.5", onClear ? "pe-1" : "pe-2.5")}
    >
      <QuoteBody who={who} excerpt={excerpt} />
      {onClear && <QuoteDismiss onClear={onClear} />}
    </div>
  );
}
