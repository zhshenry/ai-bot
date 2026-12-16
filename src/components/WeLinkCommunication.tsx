import { useEffect, useState } from "react";
import type { Bot, Message } from "@/state/store";
import { api } from "@/state/api";
import { t, tFromServer } from "@/lib/i18n";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/cn";
import { communicationBatches, type CommunicationContent } from "@/lib/communication-card-data";
import type { WelinkMailAvailability } from "../../shared/native-office";
import { toolApprovalState } from "@/lib/tool-approvals";
import { approvalDetailText } from "@/lib/approval-summary";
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
  const note = pending ? draft.kind === "mail" && !canSendMail ? t("communication.sendUnavailable") : undefined
    : t(state === "allowed" ? "communication.approved" : state === "pending" ? "communication.pending" : state === "expired" ? "communication.expired" : "communication.cancelled");
  const held = pending?.held && tFromServer(pending.heldCode, pending.held);
  const standard = pending?.heldCode === "approval.held.transaction";
  return <CommunicationCard data={draft} account={draft.kind === "mail" ? availability.mailbox ?? undefined : availability.account}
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
  const [expanded, setExpanded] = useState(true);
  const [more, setMore] = useState(false);
  const { groups, messages, contacts, checked, reasons, mail } = batch;
  const multi = groups.length > 1;
  const summarized = multi || checked.size > 1 || checked.size > 0 && contacts.size > 0;
  const history = messages.map(message => message.tool && <ToolActivity key={message.id} tool={message.tool} source={{ threadId, messageId: message.id }} />);
  if (!groups.length && !summarized && !reasons.length) return <>{history}</>;
  return <div className="flex min-w-0 flex-col gap-3">
    {(!groups.length || summarized || messages.length > 1) && <details className="text-[13px] text-ink-secondary">
      <summary className="w-fit cursor-pointer rounded-md focus-visible:ring-2 focus-visible:ring-focus">{t("communication.steps", { count: messages.length })}</summary>
      {history}
    </details>}
    {summarized && <button type="button" disabled={!groups.length} aria-expanded={expanded} aria-label={t(expanded ? "communication.groupCollapse" : "communication.groupExpand")}
      onClick={() => setExpanded(!expanded)} className="flex flex-wrap items-center gap-x-2 rounded-md px-1 text-start text-[13px] text-ink-secondary focus-visible:ring-2 focus-visible:ring-focus">
      <span className="font-semibold text-ink">{t(mail ? "communication.emails" : "communication.im")}</span>
      {contacts.size > 0 && <span>{t("communication.contacts", { count: contacts.size })}</span>}
      {checked.size > 0 && <span>{t("communication.checked", { count: checked.size })}</span>}
      <span>{t(checked.size ? "communication.withMessages" : "communication.threads", { count: groups.length })}</span>
      {groups.length > 0 && <ChevronDown size={16} className={cn("ms-auto", expanded && "rotate-180")} />}
    </button>}
    {reasons.length > 0 && <p className="px-1 text-[12px] text-ink-secondary">{[...new Set(reasons.map(coverageReason))].join(" · ")}</p>}
    {expanded && groups.slice(0, more ? undefined : 2).map((items, index) => {
      const first = items[0]!;
      const key = JSON.stringify([first.conversation, first.messageId ?? index, first.sourceId]);
      return multi || items.length > 1 ? <WeLinkThreadCard key={key} items={items} threadId={threadId} compact={multi} />
        : <CommunicationCard key={key} data={first} threadId={threadId} />;
    })}
    {expanded && groups.length > 2 && <button type="button" className="mx-auto flex items-center gap-1 rounded-lg px-2 py-1 text-[13px] text-ink-secondary hover:bg-ink/5"
      aria-expanded={more} onClick={() => setMore(!more)}>
      {t(more ? "communication.showLess" : groups.length === 3 ? "communication.remainingOne" : "communication.remaining", { count: groups.length - 2 })}
      <ChevronDown size={15} className={more ? "rotate-180" : undefined} />
    </button>}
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
    {batches.map(batch => <QueryGroup key={threadId + batch.key} batch={batch} threadId={threadId} />)}
  </div>;
}
