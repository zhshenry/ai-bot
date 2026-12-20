import { use } from "react";
import { ChevronRight, CircleCheck, CircleX, Clock, MessagesSquare, Shield } from "lucide-react";
import { openThread, useStore, type Message } from "@/state/store";
import { useShowThreads } from "@/lib/thread-preferences";
import { openBot } from "@/state/thread-navigation";
import { peerWork } from "../../shared/peer-work";
import { t } from "@/lib/i18n";
import { activityText } from "@/lib/activity-text";
import { approvalAction, peerApproval } from "@/lib/peer-approval";
import { cn } from "@/lib/cn";
import { BotAvatar } from "./Avatar";
import { OpenExchangeContext } from "./HandoffExchange";
import { HandoffReply } from "./HandoffReply";
import { HandoffStatusChip } from "./HandoffStatusChip";

const approvalStates = {
  pending: [Shield, "approval.pending", "text-accent"],
  timeout: [Clock, "chat.peerApproval.timeout", "text-warning"],
  approved: [CircleCheck, "execution.approved", "text-success"],
  denied: [CircleX, "approval.status.denied", "text-ink-secondary"],
  closed: [CircleX, "update.work.finished", "text-ink-secondary"],
} as const;

export function ThreadChip({ message, threadId }: { message: Message; threadId?: string }) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const openExchange = use(OpenExchangeContext);
  const ref = message.threadRef;
  const tool = message.tool;
  if (!ref || !tool) return null;
  const bot = state.bots.find((candidate) => candidate.id === ref.botId);
  const direct = message.sentDirectly;
  const label = !direct ? activityText(tool, tool.name)
    : direct.room ? t("chat.sentDirectlyNotInRoom", { name: direct.name, room: direct.room }) : t("chat.sentDirectly", { name: direct.name });
  // A teammate's work for the bot that sent it is read in place of this chat; any other thread still opens in its own chat.
  const asker = message.from;
  // The helper's main chat is its talk with the person, not with the asker: that still opens there.
  const handoff = message.handoff, ended = handoff?.state === "done" || handoff?.state === "failed";
  const workThread = bot && ref.threadId !== bot.threadId && (bot.tasks ?? []).some((task) => task.threadId === ref.threadId);
  const approval = peerApproval(tool);
  const waiting = bot && (approval || /^chat\.notice\.waiting(Password|SignIn|Connect|Review|Answer)Elsewhere$/.test(tool.nameCode ?? ""))
    && bot.tasks?.some(task => task.threadId === ref.threadId && peerWork(bot.id, task));
  const open = () => waiting ? openBot(dispatch, bot, showThreads) : openThread(dispatch, ref, state, showThreads);
  if (approval) {
    const [Icon, status, color] = approvalStates[approval.status];
    const avatar = bot ?? message.from;
    const name = avatar?.name ?? tool.nameParams?.name ?? ref.title;
    const action = approvalAction(approval.tool);
    return (
      <button type="button" data-thread-chip={ref.threadId} data-peer-approval={approval.status} onClick={open}
        title={`${name} · ${action} · ${t(status)}`}
        className="@container flex w-full max-w-[560px] items-center gap-[11px] rounded-[13px] px-1.5 py-2 text-start hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent">
        {avatar ? <BotAvatar bot={avatar} state="happy" size={32} animated={false} /> : <MessagesSquare size={32} aria-hidden="true" />}
        <span className="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-0.5">
          <span dir="auto" className="truncate text-[14px] leading-5 font-semibold text-ink">{name}</span>
          <span className="col-span-2 row-start-2 text-[13px] leading-[18px] break-words text-ink-secondary @[320px]:col-span-1">{action}</span>
          <span className={cn("col-start-2 row-start-1 flex items-center gap-1.5 text-[13px] font-medium @[320px]:row-span-2", color)}>
            <Icon size={16} aria-hidden="true" />{t(status)}<ChevronRight size={16} aria-hidden="true" className="text-ink-secondary" />
          </span>
        </span>
      </button>
    );
  }
  const exchange = openExchange && !waiting && !direct && asker && bot && asker.botId !== bot.id && workThread
    ? { asker, helper: { botId: bot.id, name: bot.name, color: bot.color }, threadId: ref.threadId, ...(handoff ? { id: handoff.id, sentAt: message.at, ...(ended ? { endedAt: handoff.at } : {}) } : {}) }
    : null;
  const exchangeLabel = bot ? t("chat.handoffExchange.open", { name: bot.name }) : "";
  return (
    <HandoffReply message={message} threadId={threadId}>
      <span className="flex min-w-0 max-w-full flex-wrap items-center gap-x-2 gap-y-1">
      {exchange ? (
        <button
          type="button"
          data-thread-chip={ref.threadId}
          data-exchange-chip
          onClick={() => openExchange?.(exchange)}
          aria-label={exchangeLabel}
          title={exchangeLabel}
          className={cn("ui-pill", tool.ok === false && "text-danger")}
        >
          {bot && <BotAvatar bot={bot} state="happy" size={16} animated={false} />}
          <span dir="auto" className="max-w-[240px] truncate">{exchange.helper.name}</span>
        </button>
      ) : (
        <button
          type="button"
          data-thread-chip={ref.threadId}
          onClick={open}
          title={t("chat.openThread", { title: ref.title })}
          className={cn("ui-pill", tool.ok === false && "text-danger")}
        >
          {bot ? <BotAvatar bot={bot} state="happy" size={16} animated={false} /> : <MessagesSquare size={13} aria-hidden="true" />}
          <span className="max-w-[480px] truncate">{label}</span>
          <ChevronRight size={13} />
        </button>
      )}
      {message.handoff && <HandoffStatusChip line={message.handoff} />}
      </span>
    </HandoffReply>
  );
}
