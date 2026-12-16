import { useEffect, useState } from "react";
import type { Bot, Message } from "@/state/store";
import { api } from "@/state/api";
import { t, tFromServer } from "@/lib/i18n";
import { WeLinkMailCard } from "./WeLinkMailCard";
import { communicationBatches, type CommunicationContent } from "@/lib/communication-card-data";
import type { WelinkMailAvailability } from "../../shared/native-office";
import { toolApprovalState } from "@/lib/tool-approvals";
import { approvalDetailText } from "@/lib/approval-summary";
import { useSendReceipt, WeLinkSendStatus } from "./WeLinkSendStatus";
import { QueryHistory, WeLinkQueryCard } from "./WeLinkQueryCard";
import { WeLinkThreadCard } from "./WeLinkThreadCard";
import { CommunicationCard } from "./CommunicationCard";
import { PendingApprovalActions, type Pending } from "./PendingApproval";
import { ToolActivity } from "./ToolActivity";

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
  const tracked = !pending && !message.inbox && draft.kind === "message" && state === "allowed" && message.card?.requestId?.startsWith("wim-");
  const result = useSendReceipt(tracked ? `/api/threads/${encodeURIComponent(threadId)}/messages/${encodeURIComponent(message.id)}/welink-send` : undefined);
  const note = tracked ? <WeLinkSendStatus {...result} /> : pending ? draft.kind === "mail" && !canSendMail ? t("communication.sendUnavailable") : undefined
    : t(state === "allowed" ? "communication.approved" : state === "pending" ? "communication.pending" : state === "expired" ? "communication.expired" : "communication.cancelled");
  const held = pending?.held && tFromServer(pending.heldCode, pending.held);
  const standard = pending?.heldCode === "approval.held.transaction";
  return <CommunicationCard data={draft} submitted={tracked} account={draft.kind === "mail" ? availability.mailbox ?? undefined : tracked ? result.receipt?.account : availability.account}
    note={note || (held && !standard) ? <>{note}{held && !standard && <p>{held}</p>}</> : undefined}
    actions={pending && <PendingApprovalActions pending={pending} threadId={threadId} bot={bot} onCancelTurn={onCancelTurn ?? (() => {})} part="primary"
      communication={{ endTurn: Boolean(onCancelTurn), label: t(draft.kind === "mail" ? "communication.sendMail" : "communication.send"), disabled: draft.kind === "mail" && !canSendMail }} />}
    details={<>
      <p>{t("communication.original")}</p>
      <pre tabIndex={0} className="my-2 max-h-48 overflow-auto whitespace-pre-wrap rounded-xl border border-ink/10 p-3 text-[12px] [overflow-wrap:anywhere]">{approvalDetailText(message.card!)}</pre>
      {standard && held}
    </>} />;
}

type Batch = ReturnType<typeof communicationBatches>[number];

function coverageReason(reason: string) {
  switch (reason) {
    case "recent-list-only": return t("communication.recentOnly");
    case "unread-pages":
    case "more-messages": return t("communication.morePages");
    case "cursor-stalled":
    case "repeated-page": return t("communication.stalled");
    case "page-limit":
    case "reading-budget": return t("communication.readLimit");
    case "list-end-observed": return t("communication.mailSnapshot");
    default: return t("communication.incomplete");
  }
}

function QueryGroup({ batch, threadId }: { batch: Batch; threadId: string }) {
  const { groups, messages, contacts, checked, reasons, mail } = batch;
  const multi = groups.length > 1;
  const summarized = multi || checked.size > 1 || checked.size > 0 && contacts.size > 0;
  const history = messages.map(message => message.tool && <ToolActivity key={message.id} tool={message.tool} source={{ threadId, messageId: message.id }} />);
  const steps = <QueryHistory count={messages.length}>{history}</QueryHistory>;
  if (mail) return <WeLinkMailCard batch={batch} threadId={threadId} history={steps} reason={coverageReason} />;
  if (summarized) return <WeLinkQueryCard batch={batch} threadId={threadId} history={steps} reason={coverageReason} />;
  if (!groups.length && !reasons.length) return <>{history}</>;
  const items = groups[0];
  const first = items?.[0];
  const key = JSON.stringify([first?.conversation, first?.messageId, first?.sourceId]);
  return <div className="flex min-w-0 flex-col gap-3">
    {!items && <details className="text-[13px] text-ink-secondary">
      <summary className="w-fit cursor-pointer rounded-md focus-visible:ring-2 focus-visible:ring-focus">{t("communication.steps", { count: messages.length })}</summary>
      {history}
    </details>}
    {reasons.length > 0 && <p className="px-1 text-[12px] text-ink-secondary">{[...new Set(reasons.map(coverageReason))].join(" · ")}</p>}
    {items && (items.length > 1 ? <WeLinkThreadCard key={key} compact={false} items={items} threadId={threadId} actions={steps} />
      : <CommunicationCard key={key} data={items[0]!} threadId={threadId} />)}
  </div>;
}

export function WeLinkReceivedCards({ message, queries, threadId }: { message: Message; queries?: Message[]; threadId: string }) {
  const rows = queries ?? [message];
  const clipped = rows.filter(row => row.tool?.clipped).map(row => row.id);
  const key = JSON.stringify([threadId, clipped]);
  const [loaded, setLoaded] = useState<{ key: string; outputs: Map<string, string> }>();
  useEffect(() => {
    const [thread, ids] = JSON.parse(key) as [string, string[]];
    if (!ids.length) return;
    const abort = new AbortController();
    const outputs = new Map<string, string>();
    void Promise.all(ids.map(async id => {
      const url = `/api/threads/${encodeURIComponent(thread)}/messages/${encodeURIComponent(id)}/tool`;
      const result = await api<{ output: string }>(url, { signal: abort.signal }).catch(() => null);
      if (result?.output) outputs.set(id, result.output);
    })).then(() => { if (!abort.signal.aborted) setLoaded({ key, outputs }); });
    return () => abort.abort();
  }, [key]);
  if (clipped.length && loaded?.key !== key) return <p role="status" className="text-[13px] text-ink-secondary">{t("communication.loading")}</p>;
  const batches = communicationBatches(rows.map(row => {
    const output = loaded?.key === key && loaded.outputs.get(row.id);
    return row.tool?.clipped && output ? { ...row, tool: { ...row.tool, output, clipped: false } } : row;
  }));
  return <div className="flex w-full min-w-0 max-w-[560px] flex-col gap-3">
    {rows.slice(1).map(row => <span key={row.id} data-mid={row.id} className="contents" />)}
    {batches.map(batch => <QueryGroup key={JSON.stringify([threadId, batch.key, batch.messages[0]?.id])} batch={batch} threadId={threadId} />)}
  </div>;
}
