import { useInboxPanel, useInboxView } from "@/state/inbox";
import type { Bot } from "@/state/store";
import { approvalRows } from "@/state/approval-reminders";
import { workAsks } from "@/lib/peer-work";
import { QuestionCard } from "./QuestionCard";
import { InboxAnswer } from "./inbox/InboxAnswer";
import { answerKindOf, asMessage, headlineOf } from "./inbox/inbox-answer";
import { t } from "@/lib/i18n";
import { optionsCardRow } from "./OptionsCardRow";
import { isToolApproval } from "@/lib/tool-approvals";

export function WorkWaitingPreview({ bot, fallback }: { bot: Bot; fallback: string }) {
  const view = useInboxView();
  if (approvalRows(view).some(row => row.origin?.botId === bot.id && !row.origin.groupId)) return t("approval.reminder.waiting");
  const asks = workAsks(bot, view);
  if (!asks.length) return fallback;
  if (asks.length > 1 || asks[0].secret || asks[0].card?.tool) return t("sidebar.attention.waiting", { count: asks.length });
  return t("sidebar.preview.waitingFor", { what: headlineOf(asks[0]) });
}

export function PeerWorkRequests({ bot }: { bot: Bot }) {
  const view = useInboxView();
  const panel = useInboxPanel();
  if (!view) return null;
  return workAsks(bot, view).map(row => {
    const kind = answerKindOf(row);
    const reading = panel.open && panel.reading === row.id;
    const message = asMessage(row);
    const threadId = row.origin!.threadId;
    return <div key={row.id} data-work-request={row.id} className="min-w-0 w-full max-w-[560px]" inert={reading}>
      {kind === "question"
        ? <QuestionCard threadId={threadId} asker={bot} message={message} />
        : isToolApproval(message) ? optionsCardRow({ message, transcript: [message], botId: bot.id, botName: bot.name, asker: bot, threadId })
        : <InboxAnswer kind={kind} view={view} row={row} asker={bot} />}
    </div>;
  });
}
