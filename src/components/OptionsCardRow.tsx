import type { ReactNode } from "react";
import type { Bot, Message } from "@/state/store";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { ApprovalCard } from "./ApprovalCard";
import { RoutineChangeCard } from "./RoutineChangeCard";
import { HelperIntro } from "./HelperIntro";
import { MessageBoundary } from "./MessageBoundary";
import { OptionCard, shouldHideOnboardingCard } from "./OptionCard";
import { QuestionCard } from "./QuestionCard";
import { isQuestionCard } from "@/lib/question-card";
import type { Asker } from "./AskCard";
import { AskingLine } from "./TeamOwner";
import { OperationReceiptCard } from "./OperationReceiptCard";
import { ToolApprovalCard } from "./ToolApprovalCard";
import { isToolApproval, toolApprovalPurpose } from "@/lib/tool-approvals";
import { pendingApprovals, PendingApprovalActions, type Pending } from "./PendingApproval";
import { communicationDraft } from "@/lib/communication-card-data";
import { WeLinkDraftCard } from "./WeLinkCommunication";

function InlineToolApproval({ pending, bot, threadId, purpose }: { pending: Pending; bot?: Asker; threadId: string; purpose?: string }) {
  const dispatch = useStoreDispatch();
  const owner = useStoreSelector((state) => state.bots.find((one) => one.id === pending.message.from?.botId) ?? state.bots.find((one) => one.threadId === threadId || one.tasks?.some((task) => task.threadId === threadId)));
  const groupId = useStoreSelector((state) => state.groups.find((one) => one.threadId === threadId)?.id);
  const cancel = () => {
    if (groupId) dispatch({ type: "interruptGroup", groupId, threadId });
    else if (owner) dispatch({ type: "interrupt", botId: owner.id, threadId });
  };
  const routine = pending.message.card;
  if (routine?.routineRequest) return <RoutineChangeCard card={routine} threadId={threadId}
    actions={<PendingApprovalActions key={pending.requestId} part="primary" pending={pending} threadId={threadId} bot={owner} onCancelTurn={cancel} />} />;
  const draft = communicationDraft(pending.message);
  if (draft) return <WeLinkDraftCard key={pending.requestId} message={pending.message} draft={draft} pending={pending} threadId={threadId} bot={owner} onCancelTurn={cancel} />;
  return <ToolApprovalCard messages={[pending.message]} bot={bot} purpose={purpose}
    actions={<PendingApprovalActions key={pending.requestId} part="primary" pending={pending} threadId={threadId} bot={owner} onCancelTurn={cancel} />}
    more={<PendingApprovalActions part="more" pending={pending} threadId={threadId} bot={owner} onCancelTurn={cancel} />} />;
}

/**
 * Called, not mounted: a quiz that dropped out must come back as null so the transcript draws no row and no day
 * separator.
 */
function typedPast(card: Message, transcript: Message[]): boolean {
  const index = transcript.findIndex((entry) => entry.id === card.id);
  return index >= 0 && transcript.slice(index + 1).some((later) => later.role === "user" && later.kind === "text");
}

export function optionsCardRow({ message: m, transcript, botId, botName, botColor, threadId, asker, receipts, approvals, bots }: {
  message: Message;
  transcript: Message[];
  botId: string;
  botName: string;
  botColor?: Bot["color"];
  threadId: string;
  /** The bot that asks: this conversation's, or for an inbox's copy the one that asked where it came from. */
  asker?: Asker;
  receipts?: Message[] | null;
  approvals?: Message[] | null;
  bots?: readonly Bot[];
}): ReactNode {
  if (receipts === null) return null;
  if (receipts) return <MessageBoundary fallbackText={m.card?.subtitle ?? ""}><OperationReceiptCard messages={receipts} bots={bots} name={botName} threadId={threadId} /></MessageBoundary>;
  if (approvals === null) return null;
  if (m.card?.routineRequest && !m.inbox) {
    const pending = pendingApprovals([m])[0];
    if (pending) return <MessageBoundary fallbackText={m.card.subtitle ?? m.card.title}><InlineToolApproval key={pending.requestId} pending={pending} bot={asker} threadId={threadId} /></MessageBoundary>;
  }
  if (isToolApproval(m)) {
    const pending = pendingApprovals([m])[0];
    const draft = communicationDraft(m);
    if (draft && (!pending || m.inbox)) return <MessageBoundary fallbackText={m.card?.title ?? ""}><WeLinkDraftCard message={m} draft={draft} threadId={threadId} /></MessageBoundary>;
    return <MessageBoundary fallbackText={m.card?.title ?? ""}>{pending && !m.inbox
      ? <InlineToolApproval key={pending.requestId} pending={pending} bot={asker} threadId={threadId} purpose={toolApprovalPurpose(m, transcript)} />
      : <ToolApprovalCard messages={approvals ?? [m]} bot={asker} name={botName} />}</MessageBoundary>;
  }
  if (m.helperFollowup) return null;
  const card = m.helperIntro ? (
    <HelperIntro botId={botId} message={m} answered={shouldHideOnboardingCard(m, transcript)} />
  ) : isQuestionCard(m.card) ? (
    <QuestionCard threadId={threadId} asker={asker ?? (botColor ? { name: botName, color: botColor } : undefined)} message={m} typedPast={typedPast(m, transcript)} />
  ) : m.card?.requestId && m.card.tool ? (
    <ApprovalCard bot={{ name: botName }} message={m} threadId={threadId} />
  ) : shouldHideOnboardingCard(m, transcript) ? null : (
    <OptionCard botId={botId} threadId={threadId} message={m} />
  );
  if (!card) return null;
  const waiting = Boolean(m.card?.requestId && (isQuestionCard(m.card) || m.card.tool) && !m.card.answered && !m.card.dismissed && !m.card.expired && !m.inbox);
  return (
    <MessageBoundary fallbackText={m.card?.subtitle || m.card?.title || ""}>
      {waiting && <AskingLine botId={botId} threadId={threadId} />}
      {card}
    </MessageBoundary>
  );
}
