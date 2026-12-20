import { CircleAlert, Check, CornerUpLeft, ExternalLink, MessageSquare, Shield, X, type LucideIcon } from "lucide-react";
import type { InboxRow } from "../../../shared/inbox";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { InboxSender } from "../InboxLine";
import { threadUpdatedLabel } from "../SidebarThreadRow";
import { answerKindOf, choicesLine, headlineOf, snippetOf } from "./inbox-answer";
import { placeOf, quickActions, senderLabel, settledLabel, subjectOf, textOf, type QuickAction } from "./inbox-view";

const ACTION_LOOK: Record<QuickAction, { Icon: LucideIcon; label: LocaleKey }> = {
  allow: { Icon: Check, label: "approval.action.allowOnce" },
  deny: { Icon: X, label: "approval.action.deny" },
  reply: { Icon: CornerUpLeft, label: "chat.reply" },
  close: { Icon: Check, label: "common.done" },
  done: { Icon: Check, label: "common.done" },
  open: { Icon: ExternalLink, label: "inbox.action.openInChat" },
};

const ROW_ACTION = "flex size-7 shrink-0 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-ink/[0.07] hover:text-ink active:bg-ink/[0.11] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:size-9";

export function InboxRowItem({ row, now, onOpen, onAction, selected, failure, inCard = false }: {
  row: InboxRow;
  now: number;
  onOpen(row: InboxRow): void;
  onAction(row: InboxRow, action: QuickAction): void;
  /** On the inbox's card in the chat, which is wider than the panel and draws its own dividers. */
  inCard?: boolean;
  selected?: boolean;
  failure?: boolean;
}) {
  const subject = subjectOf(row);
  const actions = inCard || row.tab === "info" && row.unread ? quickActions(row) : [];
  const sender = senderLabel(row);
  const place = placeOf(row);
  const headline = inCard ? "" : headlineOf(row);
  const choices = inCard ? null : choicesLine(row);
  const snippet = inCard || choices ? null : snippetOf(row);
  const request = row.tab === "needs-you";
  const question = request && answerKindOf(row) === "question";
  const history = row.tab === "done" || (!request && !row.unread);
  const ActionIcon = failure ? CircleAlert : question ? MessageSquare : Shield;
  return (
    <div data-inbox-row={row.id} data-selected={selected || undefined} data-tab={row.tab} data-unread={row.unread ? "" : undefined}
      className={cn("group relative flex min-w-0 items-center gap-2 pr-1.5 focus-within:bg-raised/70 hover:bg-raised/70",
        inCard ? (row.unread ? "bg-raised/45" : "bg-transparent") : "rounded-lg")}>
      <button type="button" onClick={() => onOpen(row)} title={[sender, inCard ? subject : headline, place].filter(Boolean).join(" · ")}
        className={cn("flex min-w-0 flex-1 gap-2 text-left text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60", inCard ? "items-center py-1.5 pl-2.5" : "items-start gap-3 py-4",
          inCard && row.unread ? "font-semibold text-ink" : "font-normal text-ink-secondary")}>
        {inCard ? (
          <>
            {request && <span data-inbox-waits className="size-1.5 shrink-0 rounded-full bg-warning" role="img" aria-label={t("inbox.waitsOnYou")} />}
            <InboxSender from={row.from} size={20} />
            <span className="w-[7.5rem] shrink-0 truncate">{row.from.name}</span>
            <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
              <span className="max-w-[45%] shrink-0 truncate">{subject}</span>
              <span className="min-w-0 truncate font-normal text-ink-tertiary">{textOf(row)}</span>
            </span>
            <span className="shrink-0 text-[11px] font-normal tabular-nums text-ink-tertiary group-focus-within:invisible group-hover:invisible">{threadUpdatedLabel(row.at, now)}</span>
          </>
        ) : (
          <>
            <InboxSender from={row.from} size={history ? 24 : 36} />
            <span className="min-w-0 flex-1 text-ink">
              <span className="flex items-center gap-2">
                <span data-inbox-from className="min-w-0 truncate font-medium">{sender}</span>
                {place && <span data-inbox-place className="sr-only">{place}</span>}
                <span className="ms-auto shrink-0 text-[12px] font-normal tabular-nums text-ink-secondary">{threadUpdatedLabel(row.at, now)}</span>
                {!history && !request && <span data-inbox-unread-dot aria-hidden="true" className="size-1.5 rounded-full bg-accent" />}
              </span>
              <span data-inbox-subject className={cn("mt-1.5 line-clamp-2 break-words font-medium", history ? "text-[13px]" : "text-[15px] leading-[22px]")}>{headline}</span>
              {choices && <span data-inbox-choices className="sr-only">{choices}</span>}
              {history ? <span className="mt-1 block text-[12px] text-ink-secondary">{row.kind === "ask" ? settledLabel(row) : t("inbox.settled.read")}</span> :
                snippet && <span className="mt-1 line-clamp-2 break-words text-[13px] font-normal text-ink-secondary">{snippet}</span>}
              {request && <span data-inbox-waits className="mt-3 inline-flex min-h-8 items-center gap-2 rounded-full border border-hairline/70 bg-composer px-3 text-[13px] font-medium">
                <ActionIcon size={15} className="text-ink-secondary" aria-hidden="true" />{t(failure ? "tasks.review" : question ? "inbox.answer" : "inbox.review")}
              </span>}
              {row.kind === "result" && <span className="mt-2 block font-normal text-accent-text">{t("inbox.report")}</span>}
            </span>
          </>
        )}
      </button>
      <span className={cn("absolute right-1.5 hidden items-center gap-0.5 rounded-md bg-raised group-focus-within:flex group-hover:flex", inCard ? "top-1/2 -translate-y-1/2" : "top-1.5")}>
        {actions.map((action) => {
          const { Icon, label } = ACTION_LOOK[action];
          return (
            <button key={action} type="button" data-inbox-action={action} aria-label={t(label)} title={t(label)} onClick={() => onAction(row, action)} className={ROW_ACTION}>
              <Icon size={14} aria-hidden="true" />
            </button>
          );
        })}
      </span>
    </div>
  );
}
