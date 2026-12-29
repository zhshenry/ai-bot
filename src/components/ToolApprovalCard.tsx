import { useContext, useId, useRef, useState, type ReactNode } from "react";
import { RoutineRecordAction } from "./RoutineRecordAction";
import { Check, ChevronDown, CircleAlert, Clock3, Globe, Link2, Monitor, Shield, Wrench, X } from "lucide-react";
import type { Message } from "@/state/store";
import type { LocaleKey } from "@/locales";
import { t } from "@/lib/i18n";
import { ToolIcon } from "./ToolIcon";
import { toolLabel } from "@/lib/tool-label";
import { approvalDisplay, approvalTool } from "@/lib/tool-approval-display";
import { fileApprovalTargets, toolApprovalState } from "@/lib/tool-approvals";
import { isRoutineApproval } from "@/lib/routine-approvals";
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
type Display = ReturnType<typeof approvalDisplay>;

const badge = "inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 text-[12px] leading-5";

function SourceBadge({ source, small = false }: { source: Display["source"]; small?: boolean }) {
  const linked = source === "connector" || source === "mcp";
  const Icon = linked ? Link2 : source === "browser" ? Globe : source === "device" ? Monitor : Wrench;
  const labels = { connector: t("toolApproval.origin.connector"), mcp: "MCP", device: t("toolApproval.origin.device"),
    browser: t("toolApproval.origin.browser"), internal: t("toolApproval.origin.internal"), other: t("toolApproval.origin.other") };
  return <span data-tool-source={source} className={cn(badge, "bg-control text-ink-secondary",
    linked && "bg-[var(--identity-purple)]/10 text-[color-mix(in_srgb,var(--identity-purple)_72%,var(--color-ink))]", source === "device" && "bg-accent/10 text-accent-text",
    source === "browser" && "bg-success/10 text-success")}>
    {!small && <Icon size={13} aria-hidden="true" />}{labels[source]}
  </span>;
}

function ToolOrigin({ message }: { message: Message }) {
  const origin = useInboxOrigin(message);
  return origin && <button type="button" onClick={origin.open} aria-label={origin.hint} title={origin.hint}
    className="min-w-0 truncate rounded px-1 text-[13px] text-ink-secondary hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus">
    · {origin.label}
  </button>;
}

function visibleDetail(card: NonNullable<Message["card"]>) {
  const detail = card.commandAllowlist?.command ?? approvalDetailText(card);
  return !card.commandAllowlist && approvalTool(card)?.startsWith("mcp__") && /^\s*\{\s*\}\s*$/.test(detail) ? "" : detail;
}

function OriginalRecord({ message }: { message: Message }) {
  const card = message.card!, detail = visibleDetail(card);
  return <>
    <p className="text-[12px] leading-5 text-ink-secondary">{t("toolApproval.original")}</p>
    <pre tabIndex={0} aria-label={t("toolApproval.original")} className="mt-1.5 max-h-60 overflow-auto whitespace-pre-wrap rounded-xl bg-ink/[0.035] p-3 font-mono text-[12px] leading-[18px] text-ink-secondary [overflow-wrap:anywhere]">
      {[t("toolApproval.tool", { tool: approvalTool(card) ?? "" }), detail].filter(Boolean).join("\n")}
    </pre>
  </>;
}

function ToolRecord({ message }: { message: Message }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId(), card = message.card!, state = toolApprovalState(card);
  const label = approvalDisplay(card, approvalDetailText(card)).title;
  return <div data-tool-approval-record={card.requestId} className="min-w-0 border-t border-ink/10 py-1" onKeyDown={(event) => {
    if (event.key === "Escape" && open) { event.stopPropagation(); setOpen(false); trigger.current?.focus(); }
  }}>
    <button ref={trigger} type="button" aria-expanded={open} aria-controls={id} aria-label={`${label} · ${t(STATUS[state])} · ${t("toolApproval.original")}`}
      className={cn(DISCLOSURE, "min-h-10 py-2 text-[14px]")} onClick={() => setOpen(!open)}>
      <span className="min-w-0 flex-1 break-words text-ink">{label}</span>
      <span className={cn("shrink-0 text-[13px]", state === "allowed" ? "text-success" : "text-ink-secondary")}>{t(STATUS[state])}</span>
      <ChevronDown size={14} className={cn("shrink-0", open && "rotate-180")} aria-hidden="true" />
    </button>
    {open && <div id={id} className="pb-2"><OriginalRecord message={message} /></div>}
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
  const [expanded, setExpanded] = useState<{ id: string; pending: boolean } | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const detailsId = useId();
  const main = messages.find((message) => message.card?.yourComputer) ?? messages[0];
  const record = useContext(RoutineRecordAction);
  if (!main?.card) return null;
  const card = main.card, computer = Boolean(card.yourComputer), state = toolApprovalState(card), pending = state === "pending";
  const open = expanded?.id === main.id && expanded.pending === pending;
  const setOpen = (value: boolean) => setExpanded(value ? { id: main.id, pending } : null);
  const requester = bot?.name ?? name ?? t("approval.someone");
  const single = messages.length === 1;
  const display = approvalDisplay(card, card.commandAllowlist?.command ?? approvalDetailText(card));
  const title = !single && !computer ? t("toolApproval.origin.device") : computer ? t(COMPUTER_TITLE[state]) : `${t(STATUS[state])} · ${card.checkinStatusApp || card.tool === "run_cli" ? display.title : toolLabel(approvalTool(card))}`;
  const tools = computer ? messages.filter((one) => !one.card?.yourComputer) : messages;
  const denied = tools.filter((one) => toolApprovalState(one.card!) === "denied").length;
  const incomplete = tools.filter((one) => ["expired", "cancelled"].includes(toolApprovalState(one.card!))).length;
  const guest = useCloudGuest();
  const detail = visibleDetail(card);
  const fileTargets = tools.flatMap(message => fileApprovalTargets(approvalTool(message.card!), approvalDetailText(message.card!)));
  const namedPlace = card.yourComputer?.app || card.yourComputer?.site || card.yourComputer?.files;
  const via = card.answeredBy?.via;
  const Icon = !single && !computer ? Monitor : state === "allowed" ? Check : state === "expired" ? Clock3 : state === "denied" || state === "cancelled" ? X : Shield;
  const compact = !pending && single;
  const inRun = record === null && single && isRoutineApproval(main);
  const toggle = { ref: trigger, type: "button" as const, "aria-expanded": open, "aria-controls": detailsId, onClick: () => setOpen(!open) };
  const chevron = <ChevronDown size={14} aria-hidden="true" className={cn("shrink-0", open && "rotate-180")} />;
  const identity = <div className="flex min-w-0 items-center gap-1.5 text-[13px] text-ink-secondary">
    {bot && <BotAvatar bot={bot} size={24} animated={false} motion="none" label="" />}
    <span className="min-w-0 truncate" title={requester}>{requester}</span>
    {main.inbox && <ToolOrigin message={main} />}
  </div>;
  const status = <span className={cn("flex shrink-0 items-center gap-1", state === "allowed" && "text-success")}>
    <Icon size={16} aria-hidden="true" />{state === "expired" ? t("toolApproval.origin.expired") : t(STATUS[state])}
  </span>;
  const target = (display.target || card.boundProject || (pending && purpose)) && <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-3 gap-y-1.5 text-[14px] leading-[21px] [overflow-wrap:anywhere]">
    {display.target && <><dt className="text-[13px] text-ink-secondary">{display.target[0]}</dt><dd className="font-medium">{display.target[1]}</dd></>}
    {card.boundProject && <><dt className="text-[13px] text-ink-secondary">{t("appTask.project")}</dt><dd className="font-medium">{card.boundProject}</dd></>}
    {pending && purpose && <><dt className="text-[13px] text-ink-secondary">{t("toolApproval.purpose")}</dt><dd className="max-h-32 overflow-auto whitespace-pre-wrap">{purpose}</dd></>}
  </dl>;
  const scope = computer && <div className="mt-3 text-[14px] leading-5">
    <p className="text-[13px] text-ink-secondary">{t("toolApproval.scope")}</p>
    <p className="break-words">{t("toolApproval.computer.scope")}</p>
    {namedPlace && <p className="mt-1 break-words text-ink-secondary">{yourComputerAsk(card, requester)?.line}</p>}
  </div>;
  const disclosure = tools.length > 0 && <button {...toggle} className={cn(DISCLOSURE, pending && "w-auto shrink-0 gap-1")}>
    <span className="min-w-0 break-words">{!single ? t("toolApproval.records", { count: tools.length }) : t("approval.applied.details")}
      {!single && denied > 0 && ` · ${t("toolApproval.deniedCount", { count: denied })}`}{!single && incomplete > 0 && ` · ${t("toolApproval.closedCount", { count: incomplete })}`}</span>
    {chevron}
  </button>;
  return <div role="group" aria-label={title} data-tool-approval={state} data-request-id={card.requestId}
    className={cn("w-full min-w-0 max-w-[560px] text-start text-ink", compact ? "rounded-[23px]" : "rounded-[26px] p-4", ELEVATED_CARD)}
    onKeyDown={(event) => { if (event.key === "Escape" && open) { event.stopPropagation(); setOpen(false); trigger.current?.focus(); } }}>
    {compact ? <>
      <button {...toggle} className={cn(DISCLOSURE, "text-[13px] hover:bg-ink/[0.03]", inRun ? "rounded-lg px-1 py-2" : "rounded-[23px] px-4 py-3")} aria-live="polite">
        <ToolIcon display={display} small />
        <span className={cn("min-w-0 flex-1 leading-5 text-ink [overflow-wrap:anywhere]", !inRun && "text-[14px] font-semibold")}>{display.title}</span>
        <SourceBadge source={display.source} small />
        {status}{chevron}
      </button>
      {main.inbox && <div className="px-4 pb-2">{identity}</div>}
    </> : <>
      {(!inRun || computer) && <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-[16px] font-semibold leading-6" aria-live="polite">
          <Icon size={18} aria-hidden="true" className={state === "allowed" && computer ? "text-success" : "text-ink-secondary"} />
          {computer ? t(COMPUTER_TITLE[state]) : pending ? t(STATUS[state]) : t("toolApproval.origin.device")}
        </div>
        {identity}
      </div>}
      {pending && inRun && !computer ? <div className="flex min-w-0 items-center gap-2">
        <ToolIcon display={display} small />
        <span className="min-w-0 font-semibold leading-5 [overflow-wrap:anywhere]">{display.title}</span>
        <SourceBadge source={display.source} small />
        <button {...toggle} aria-label={t("approval.applied.details")} className="ms-auto grid size-8 shrink-0 place-items-center rounded-lg text-ink-secondary hover:bg-inset pointer-coarse:size-11">{chevron}</button>
      </div> : pending && <div className="mt-4 flex min-w-0 items-center gap-3">
        <ToolIcon display={display} />
        <div className="min-w-0">
          <p className="text-[17px] font-semibold leading-6 [overflow-wrap:anywhere]">{display.title}</p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <SourceBadge source={display.source} />
            {display.scope && <span className={cn(badge, display.missing ? "bg-warning/10 text-warning" : "bg-control text-ink-secondary")}>{display.scope}</span>}
          </div>
        </div>
      </div>}
      {pending && inRun && !computer && display.scope && <p className={cn("mt-1 text-[13px]", display.missing ? "text-warning" : "text-ink-secondary")}>{display.scope}</p>}
      {pending && target}
      {scope}
      {pending && !computer && detail && !display.summarized && fileTargets.length === 0 && <pre tabIndex={0} aria-label={t("approval.aria.reviewDetails")} className="mt-3 max-h-48 overflow-auto whitespace-pre-wrap rounded-xl bg-ink/[0.035] p-2.5 text-[13px] leading-5 [overflow-wrap:anywhere]">{detail}</pre>}
      {pending && fileTargets.length > 0 && <div className="mt-3 text-[13px] leading-5">
        <p className="text-ink-secondary">{t("toolApproval.files", { count: fileTargets.length })}</p>
        <ul className="mt-1 max-h-56 overflow-auto break-words [overflow-wrap:anywhere]">{fileTargets.map(path => <li key={path}>{path}</li>)}</ul>
      </div>}
      {pending && display.notice && <p className="mt-3 flex items-start gap-1.5 text-[13px] leading-5 text-warning [overflow-wrap:anywhere]"><CircleAlert size={15} className="mt-0.5 shrink-0" aria-hidden="true" />{display.notice}</p>}
      {pending && guest && <p data-cloud-guest-note className="mt-2 break-words text-[13px] text-ink-secondary">{t("chat.cloudGuest.ownerApproves")}</p>}
      {pending && (actions || more || record || disclosure) && <div data-tool-approval-actions className="mt-3 flex flex-wrap items-center gap-2 border-t border-ink/10 pt-3">
        {record}{(!inRun || computer) && disclosure}
        {more && <div className={cn("me-auto", disclosure && !inRun && "border-s border-ink/10 ps-1 [&_button]:px-2 [&_button]:text-[13px]")}>{more}</div>}
        {actions && <div className="ms-auto flex min-w-0 flex-wrap items-center justify-end gap-2">{actions}</div>}
      </div>}
      {!pending && <div className="mt-3 border-t border-ink/10 pt-2">{disclosure}</div>}
    </>}
    {via && <p className={cn("text-[12px] text-ink-secondary", compact ? "px-4 pb-2" : "mt-2")}>{t(via === "call" ? "approval.status.byVoice" : "approval.status.byReaction")}</p>}
    {open && <div id={detailsId} role="region" aria-label={t("approval.aria.details")} tabIndex={-1}
      className={cn("min-w-0 border-t border-ink/10 pt-3", compact ? "mx-4 pb-4" : "mt-3")}>
      {compact && !main.inbox && identity}
      {compact && target}
      {compact && scope}
      {single ? <div data-tool-approval-record={card.requestId} className={compact ? "mt-2" : undefined}>
        {compact && display.notice && <p className="mb-2 whitespace-pre-wrap text-[13px] leading-5 text-ink-secondary [overflow-wrap:anywhere]">{t("toolApproval.reason")} · {display.notice}</p>}
        {!computer && <OriginalRecord message={main} />}
        {display.missing && card.held !== display.notice && <p className="mt-2 text-[13px] text-ink-secondary">{t("toolApproval.origin.review")} · {card.held}</p>}
      </div> : tools.map((one) => <ToolRecord key={one.card!.requestId} message={one} />)}
    </div>}
  </div>;
}
