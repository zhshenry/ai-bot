import { useContext, useId, useRef, useState, type ReactNode } from "react";
import { RoutineRecordAction } from "./RoutineRecordAction";
import { Check, ChevronDown, Clock3, Shield, X } from "lucide-react";
import type { Message } from "@/state/store";
import type { LocaleKey } from "@/locales";
import { t, tFromServer } from "@/lib/i18n";
import { toolLabel } from "@/lib/tool-label";
import { fileApprovalTargets, toolApprovalState } from "@/lib/tool-approvals";
import { approvalDetailText } from "@/lib/approval-summary";
import { yourComputerAsk } from "@/lib/your-computer";
import { cn } from "@/lib/cn";
import { useCloudGuest } from "@/lib/cloud-guest";
import { BotAvatar } from "./Avatar";
import type { Asker } from "./AskCard";
import { ELEVATED_CARD } from "./elevated";
import { useInboxOrigin } from "./InboxLine";

const STATUS: Record<ReturnType<typeof toolApprovalState>, LocaleKey> = {
  pending: "approval.status.needed", allowed: "approval.status.allowed", denied: "approval.status.denied", expired: "approval.status.expired", cancelled: "approval.status.cancelled",
};
const COMPUTER_TITLE: Record<ReturnType<typeof toolApprovalState>, LocaleKey> = {
  pending: "toolApproval.computer.pending", allowed: "toolApproval.computer.allowed", denied: "toolApproval.computer.denied", expired: "toolApproval.computer.expired", cancelled: "toolApproval.computer.cancelled",
};
const DISCLOSURE = "flex min-h-8 w-full min-w-0 items-center gap-2 rounded-lg text-start text-[13px] text-ink-secondary hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:min-h-11";
const actionTool = (message: Message) => message.card?.tool === "tool" && message.card.title.startsWith("mcp__") ? message.card.title : message.card?.tool;

function ToolOrigin({ message }: { message: Message }) {
  const origin = useInboxOrigin(message);
  return origin && <button type="button" onClick={origin.open} aria-label={origin.hint} title={origin.hint}
    className="min-w-0 truncate rounded px-1 text-[13px] text-ink-secondary hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
    · {origin.label}
  </button>;
}

function ToolRecord({ message }: { message: Message }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId(), card = message.card!, state = toolApprovalState(card);
  const label = toolLabel(actionTool(message));
  return <div data-tool-approval-record={card.requestId} className="min-w-0 border-t border-ink/10 py-1" onKeyDown={(event) => {
    if (event.key === "Escape" && open) { event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
  }}>
    <button ref={trigger} type="button" aria-expanded={open} aria-controls={id} aria-label={`${label} · ${t(STATUS[state])} · ${t("toolApproval.original")}`}
      className={cn(DISCLOSURE, "min-h-10 py-2 text-[14px]")} onClick={() => setOpen(!open)}>
      <span className="min-w-0 flex-1 break-words text-ink">{label}</span>
      <span className={cn("shrink-0 text-[13px]", state === "allowed" ? "text-success" : "text-ink-secondary")}>{t(STATUS[state])}</span>
      <ChevronDown size={14} className={cn("shrink-0", open && "rotate-180")} aria-hidden="true" />
    </button>
    {open && <div id={id} className="pb-2">
      <p className="text-[12px] leading-5 text-ink-secondary">{t("toolApproval.original")}</p>
      <pre tabIndex={0} aria-label={t("toolApproval.original")} className="max-h-60 overflow-auto whitespace-pre-wrap font-mono text-[12px] leading-[18px] text-ink-secondary [overflow-wrap:anywhere]">
        {`${t("toolApproval.tool", { tool: actionTool(message) ?? "" })}\n${card.commandAllowlist?.command ?? approvalDetailText(card)}`}
      </pre>
    </div>}
  </div>;
}

export function ToolApprovalCard({ messages, bot, name, purpose, actions, more }: {
  messages: readonly Message[];
  bot?: Asker;
  name?: string;
  purpose?: string;
  actions?: ReactNode;
  more?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const detailsId = useId();
  const main = messages.find((message) => message.card?.yourComputer) ?? messages[0];
  const record = useContext(RoutineRecordAction);
  if (!main?.card) return null;
  const card = main.card, computer = Boolean(card.yourComputer), state = toolApprovalState(card), pending = state === "pending";
  const requester = bot?.name ?? name ?? t("approval.someone");
  const title = computer ? t(COMPUTER_TITLE[state]) : `${t(STATUS[state])} · ${toolLabel(actionTool(main))}`;
  const tools = computer ? messages.filter((one) => !one.card?.yourComputer) : messages;
  const denied = tools.filter((one) => toolApprovalState(one.card!) === "denied").length;
  const incomplete = tools.filter((one) => ["expired", "cancelled"].includes(toolApprovalState(one.card!))).length;
  const guest = useCloudGuest();
  const detail = card.commandAllowlist?.command ?? approvalDetailText(card);
  const fileTargets = tools.flatMap(message => fileApprovalTargets(actionTool(message), approvalDetailText(message.card!)));
  const namedPlace = card.yourComputer?.app || card.yourComputer?.site || card.yourComputer?.files;
  const held = tFromServer(card.heldCode, card.held);
  const via = card.answeredBy?.via;
  const Icon = state === "allowed" ? Check : state === "expired" ? Clock3 : state === "denied" || state === "cancelled" ? X : Shield;
  const details = tools.length > 0;
  return <div role="group" aria-label={title} data-tool-approval={state} data-request-id={card.requestId}
    className={cn("w-full max-w-[560px] rounded-[26px] p-4 text-start text-ink", ELEVATED_CARD)}
    onKeyDown={(event) => { if (event.key === "Escape" && open) { event.stopPropagation(); setOpen(false); trigger.current?.focus(); } }}>
    <div className="flex items-start gap-2 text-[16px] font-semibold leading-6" aria-live="polite">
      <Icon size={18} aria-hidden="true" className={cn("mt-0.5 shrink-0", state === "allowed" ? "text-success" : "text-ink-secondary")} />
      <span className="min-w-0 break-words">{title}</span>
    </div>
    <div className="mt-3 flex min-w-0 items-center gap-3">
      {bot && <BotAvatar bot={bot} size={32} animated={false} motion="none" label="" />}
      <div className="min-w-0">
        <p className="truncate text-[15px] font-semibold leading-5" title={requester}>{requester}</p>
        {main.inbox && <ToolOrigin message={main} />}
        {computer && <p className="text-[13px] leading-5 text-ink-secondary">{t("toolApproval.once")}</p>}
      </div>
    </div>
    {pending && purpose && <div className="mt-3 text-[14px] leading-5">
      <p className="text-[13px] text-ink-secondary">{t("toolApproval.purpose")}</p><p className="max-h-32 overflow-auto whitespace-pre-wrap break-words">{purpose}</p>
    </div>}
    {computer && <div className="mt-3 text-[14px] leading-5">
      {pending && <p className="text-[13px] text-ink-secondary">{t("toolApproval.scope")}</p>}
      <p className="break-words">{t("toolApproval.computer.scope")}</p>
      {namedPlace && <p className="mt-1 break-words text-ink-secondary">{yourComputerAsk(card, requester)?.line}</p>}
    </div>}
    {pending && !computer && detail && fileTargets.length === 0 && <pre tabIndex={0} aria-label={t("approval.aria.reviewDetails")} className="mt-3 max-h-48 overflow-auto whitespace-pre-wrap text-[13px] leading-5 [overflow-wrap:anywhere]">{detail}</pre>}
    {pending && held && <p className="mt-2 break-words text-[13px] text-warning">{held}</p>}
    {pending && guest && <p data-cloud-guest-note className="mt-2 text-[13px] text-ink-secondary">{t("chat.cloudGuest.ownerApproves")}</p>}
    {via && <p className="mt-2 text-[12px] text-ink-secondary">{t(via === "call" ? "approval.status.byVoice" : "approval.status.byReaction")}</p>}
    {pending && fileTargets.length > 0 && <div className="mt-3 text-[13px] leading-5">
      <p className="text-ink-secondary">{t("toolApproval.files", { count: fileTargets.length })}</p>
      <ul className="mt-1 max-h-56 overflow-auto break-words [overflow-wrap:anywhere]">{fileTargets.map(path => <li key={path}>{path}</li>)}</ul>
    </div>}
    {pending && (actions || more || record) && <div data-tool-approval-actions className="mt-3 flex flex-wrap items-center gap-2 border-t border-ink/10 pt-3">
      {record}
      {more && <div className="me-auto">{more}</div>}
      {actions && <div className="ms-auto flex flex-wrap items-center justify-end gap-2">{actions}</div>}
    </div>}
    {details && <div className="mt-3 border-t border-ink/10 pt-2">
      <button ref={trigger} type="button" aria-expanded={open} aria-controls={detailsId} className={DISCLOSURE} onClick={() => setOpen(!open)}>
        <span className="min-w-0 break-words">{computer && tools.length ? t("toolApproval.records", { count: tools.length }) : t("approval.applied.details")}
          {denied > 0 && ` · ${t("toolApproval.deniedCount", { count: denied })}`}{incomplete > 0 && ` · ${t("toolApproval.closedCount", { count: incomplete })}`}</span>
        <ChevronDown size={14} aria-hidden="true" className={cn("shrink-0", open && "rotate-180")} />
      </button>
      {open && <div id={detailsId} role="region" aria-label={t("approval.aria.details")} tabIndex={-1} className="mt-2 min-w-0">
        {tools.map((one) => <ToolRecord key={one.card!.requestId} message={one} />)}
      </div>}
    </div>}
  </div>;
}
