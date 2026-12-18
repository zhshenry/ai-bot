import { useState, type ReactNode } from "react";
import { Check, ExternalLink } from "lucide-react";
import type { InboxRow, InboxView } from "../../../shared/inbox";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStoreDispatch } from "@/state/store-select";
import type { Bot } from "@/state/store";
import { readInboxLine, replyToInboxRow } from "@/state/inbox";
import { ASK_QUIET_ANSWER, AskReply } from "../AskCard";
import { ELEVATED_CARD } from "../elevated";
import { pendingApprovals, PendingApprovalActions, PendingApprovalPanel } from "../PendingApproval";
import { ConnectorCard } from "../ConnectorCard";
import { QuestionCard } from "../QuestionCard";
import { SecretRequestCard } from "../SecretRequestCard";
import { SignInRequestCard } from "../SignInRequestCard";
import { asMessage, singleQuestion, type InboxAnswerKind } from "./inbox-answer";
import { InboxQuestionAnswer, type QuestionDraft } from "./InboxQuestionAnswer";
import { answerThread } from "./inbox-view";
import { useInboxActions } from "./use-inbox-actions";
import { isToolApproval } from "@/lib/tool-approvals";
import { RoutineChangeCard } from "../RoutineChangeCard";
import { communicationDraft } from "@/lib/communication-card-data";
import { WeLinkDraftCard } from "../WeLinkCommunication";

interface AnswerProps { view: InboxView; row: InboxRow; threadId: string | null; asker?: Bot; drafts?: Map<string, QuestionDraft> }

function QuestionAnswer({ view, row, threadId, asker, drafts }: AnswerProps) {
  const { answer } = useInboxActions(view);
  const question = singleQuestion(row);
  if (!threadId) return null;
  if (!question) return <QuestionCard threadId={threadId} asker={asker} message={asMessage(row)} />;
  return <InboxQuestionAnswer row={row} question={question} asker={asker}
    drafts={drafts} onAnswer={(response, failed) => answer(row, response, failed)} />;
}

function ApprovalAnswer({ row, threadId, asker, view }: AnswerProps) {
  const dispatch = useStoreDispatch();
  const approval = threadId ? pendingApprovals([asMessage(row)])[0] : undefined;
  if (!approval || !threadId) return null;
  const origin = row.origin;
  const cancel = () => {
    if (!origin || view.threadId) return;
    if (origin.groupId) dispatch({ type: "interruptGroup", groupId: origin.groupId, threadId });
    else dispatch({ type: "interrupt", botId: origin.botId, threadId });
  };
  const draft = !view.threadId && communicationDraft(approval.message);
  if (draft) return <WeLinkDraftCard message={approval.message} pending={approval} draft={draft} onCancelTurn={cancel} threadId={threadId} bot={asker} />;
  return (
    <div className={isToolApproval(approval.message) ? undefined : cn("rounded-[18px]", ELEVATED_CARD)}>
      <PendingApprovalPanel pending={approval} count={1} index={0} botName={asker?.name ?? row.from.name} asker={asker}
        more={origin && !view.threadId && isToolApproval(approval.message) && <PendingApprovalActions part="more" pending={approval} threadId={threadId} bot={asker} onCancelTurn={cancel} />}
        actions={<PendingApprovalActions part="primary" tag="inbox" pending={approval} threadId={threadId} bot={asker} onCancelTurn={cancel} />} />
    </div>
  );
}

function ReviewAnswer({ view, row, threadId, asker }: AnswerProps) {
  const { openInChat } = useInboxActions(view);
  const pending = pendingApprovals([asMessage(row)])[0];
  if (threadId && pending && !view.threadId && !row.origin?.groupId) {
    if (row.card?.routineRequest) return <RoutineChangeCard card={row.card} threadId={threadId}
      actions={<PendingApprovalActions part="primary" tag="inbox" pending={pending} threadId={threadId} bot={asker} onCancelTurn={() => {}} />} />;
    return <ApprovalAnswer view={view} row={row} threadId={threadId} asker={asker} />;
  }
  return (
    <div className="space-y-2">
      <p className="text-[13px] text-ink-secondary">{t("inbox.reviewInChat")}</p>
      <button type="button" onClick={() => openInChat(row)} className={ASK_QUIET_ANSWER}><ExternalLink size={15} aria-hidden="true" />{t("inbox.action.openInChat")}</button>
    </div>
  );
}

function PasswordAnswer({ row, threadId, asker }: AnswerProps) {
  const botId = row.from.botId;
  return botId && threadId ? <SecretRequestCard botId={botId} color={asker?.color} threadId={threadId} message={asMessage(row)} /> : null;
}

function ConnectAnswer({ row, threadId, asker }: AnswerProps) {
  const botId = row.from.botId;
  return botId && threadId ? <ConnectorCard botId={botId} color={asker?.color} threadId={threadId} message={asMessage(row)} /> : null;
}

function SignInAnswer({ row, threadId, asker }: AnswerProps) {
  const botId = row.from.botId;
  return botId && threadId ? <SignInRequestCard botId={botId} botName={asker?.name ?? row.from.name} color={asker?.color} threadId={threadId} message={asMessage(row)} /> : null;
}

function DoneButton({ view, row }: AnswerProps) {
  const { run } = useInboxActions(view);
  if (row.tab !== "info") return null;
  return <button type="button" data-inbox-action="done" onClick={() => { run(row, "done"); readInboxLine(null); }} className={ASK_QUIET_ANSWER}><Check size={15} aria-hidden="true" />{t("common.done")}</button>;
}

function ReplyAnswer(props: AnswerProps) {
  const { view, row, asker } = props;
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const send = async (text: string) => {
    if (sending) return;
    setSending(true);
    try {
      await replyToInboxRow(view, row, text);
      setReply("");
    } finally {
      setSending(false);
    }
  };
  return (
    <div className="space-y-2">
      <AskReply label={t("inbox.reply.placeholder")} placeholder={t("inbox.reply.placeholder")} color={asker?.color} value={reply} onChange={setReply}
        onSend={(text) => void send(text)} sending={sending} multiline />
      <DoneButton {...props} />
    </div>
  );
}

const ANSWERS: Record<InboxAnswerKind, (props: AnswerProps) => ReactNode> = {
  question: QuestionAnswer,
  approval: ApprovalAnswer,
  review: ReviewAnswer,
  password: PasswordAnswer,
  "sign-in": SignInAnswer,
  connect: ConnectAnswer,
  reply: ReplyAnswer,
  none: DoneButton,
};

export function InboxAnswer({ kind, view, row, asker, drafts }: Omit<AnswerProps, "threadId"> & { kind: InboxAnswerKind }) {
  const Answer = ANSWERS[kind];
  return <div data-inbox-answer-kind={kind}><Answer drafts={drafts} view={view} row={row} threadId={answerThread(view, row)} asker={asker} /></div>;
}
