import { useEffect, useState } from "react";
import type { Bot, Message } from "@/state/store";
import { api } from "@/state/api";
import { t, tFromServer } from "@/lib/i18n";
import { communicationResults, type CommunicationContent } from "@/lib/communication-card-data";
import type { WelinkMailAvailability } from "../../shared/native-office";
import { toolApprovalState } from "@/lib/tool-approvals";
import { approvalDetailText } from "@/lib/approval-summary";
import { CommunicationCard } from "./CommunicationCard";
import { PendingApprovalActions, type Pending } from "./PendingApproval";
import { ToolActivity, useFullOutput } from "./ToolActivity";

function useMailAvailability(enabled: boolean) {
  const [availability, setAvailability] = useState<WelinkMailAvailability>({ mailbox: null, send: false });
  useEffect(() => {
    if (!enabled) return;
    const abort = new AbortController();
    api<WelinkMailAvailability>("/api/native-office/welink/mail-availability", { signal: abort.signal })
      .then(value => { if (!abort.signal.aborted) setAvailability(value); }).catch(() => {});
    return () => abort.abort();
  }, [enabled]);
  return availability;
}

export function WeLinkDraftCard({ message, draft, pending, threadId, bot, onCancelTurn }: {
  message: Message; draft: CommunicationContent; pending?: Pending; threadId: string; bot?: Bot; onCancelTurn?: () => void;
}) {
  const availability = useMailAvailability(Boolean(pending));
  const canSendMail = availability.send === true && Boolean(availability.mailbox);
  const state = toolApprovalState(message.card!);
  const note = pending ? draft.kind === "mail" && !canSendMail ? t("communication.sendUnavailable") : undefined
    : t(state === "allowed" ? "communication.approved" : state === "pending" ? "communication.pending" : state === "expired" ? "communication.expired" : "communication.cancelled");
  return <CommunicationCard data={draft} account={draft.kind === "mail" ? availability.mailbox ?? undefined : availability.account}
    note={note || pending?.held ? <>{note}{pending?.held && <p className="mt-1">{tFromServer(pending.heldCode, pending.held)}</p>}</> : undefined}
    actions={pending && <PendingApprovalActions pending={pending} threadId={threadId} bot={bot} onCancelTurn={onCancelTurn ?? (() => {})} part="primary"
      communication={{ label: t(draft.kind === "mail" ? "communication.sendMail" : "communication.send"), disabled: draft.kind === "mail" && !canSendMail }} />}
    details={<div className="mt-3 flex flex-wrap items-start justify-between gap-2 text-[12px] text-ink-secondary">
      {pending && onCancelTurn && <PendingApprovalActions pending={pending} threadId={threadId} bot={bot} onCancelTurn={onCancelTurn} part="more" />}
      <details className="min-w-0 flex-1"><summary className="ms-auto w-fit cursor-pointer rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">{t("communication.original")}</summary>
        <pre tabIndex={0} className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap [overflow-wrap:anywhere]">{approvalDetailText(message.card!)}</pre>
      </details>
    </div>} />;
}

export function WeLinkReceivedCards({ message, threadId }: { message: Message; threadId: string }) {
  const source = { threadId, messageId: message.id };
  const full = useFullOutput(message.tool?.clipped ? source : undefined, message.tool?.output);
  const cards = communicationResults(full.output && message.tool ? { ...message, tool: { ...message.tool, output: full.output, clipped: false } } : message);
  if (message.tool?.clipped && (full.state === "idle" || full.state === "loading")) return <p role="status" className="text-[13px] text-ink-secondary">{t("communication.loading")}</p>;
  if (!cards.length) return message.tool ? <ToolActivity tool={message.tool} source={source} /> : null;
  return <div className="flex w-full max-w-[560px] flex-col gap-3">{cards.map((data, index) => <CommunicationCard key={`${message.id}:${index}`} data={data} />)}</div>;
}
