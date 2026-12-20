import { ArrowRight, ChevronDown, CircleAlert, CircleCheck, Loader2, ShieldCheck, Zap } from "lucide-react";
import { useState, type ReactNode } from "react";

import { RoutineRecordAction } from "./RoutineRecordAction";
import { RoutineFailureActions } from "./routines/RoutineFailureActions";
import { isQuestionCard } from "@/lib/question-card";
import { isToolApproval, toolApprovalState } from "@/lib/tool-approvals";
import { isRoutineApproval, isRoutineReport } from "@/lib/routine-approvals";
import { communicationDraft } from "@/lib/communication-card-data";
import "./routine-interaction.css";
import { cn } from "@/lib/cn";
import { routineDateTime } from "@/lib/routine-display";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { useStoreSelector } from "@/state/store-select";
import { InboxThreadReading } from "./inbox/InboxThreadReading";
import type { RunOrigin } from "./RoutineTimeline";
import { liveCardKind } from "../../shared/live-approval";
import type { AutomationLine, RoutineRunCardData } from "../../shared/routine-run";
import { formatTime, useStore, type Bot, type Message } from "@/state/store";

const DETAIL_LIMIT = 280;
const CARD = "w-full min-w-0 max-w-[560px] rounded-[24px] border border-ink/10 bg-composer px-4 py-4 sm:px-5";
const RECEIPT = "w-full min-w-0 max-w-[560px] rounded-[18px] border border-ink/10 bg-composer px-3 py-2 sm:px-4";
const FOOTER = "mt-4 flex flex-wrap items-center gap-2 border-t border-ink/10 pt-3";
type Status = { label: LocaleKey; tone: string };

function RunHeader({ name, at, status, runId, compact, action }: { name: string; at: number; status?: Status; runId?: string; compact?: boolean; action?: ReactNode }) {
  const date = new Date(at);
  const clock = `${date.getHours()}:${String(date.getMinutes()).padStart(2, "0")}`;
  const repeated = compact && name.match(/\b\d{1,2}:\d{2}\b/g)?.some(value => value.replace(/^0(?=\d)/, "") === clock);
  return <header data-automation-caption={runId} className={cn("flex min-w-0 items-center gap-2", compact ? "min-h-7" : "flex-wrap")}>
    <span className="flex size-6 shrink-0 items-center justify-center rounded-lg bg-ink/[0.06] text-ink-secondary"><Zap aria-hidden="true" size={15} /></span>
    <span className="min-w-0 truncate text-[14px] font-semibold text-ink" title={name}>{name}</span>
    <time dateTime={date.toISOString()} title={routineDateTime(at)} className={cn("shrink-0 text-[13px] tabular-nums text-ink-secondary", compact && "@max-[480px]/transcript:sr-only", repeated && "hidden")}>{!repeated && <>· {formatTime(at)}</>}</time>
    {status && <span aria-live="polite" className={cn("ms-auto inline-flex shrink-0 items-center gap-1.5 text-[13px] font-medium", status.tone)}>
      {status.tone === "text-success" ? <CircleCheck aria-hidden="true" size={15} /> : status.label === "routines.status.running"
        ? <Loader2 aria-hidden="true" size={14} className="motion-safe:animate-spin" /> : <span className="size-1.5 rounded-full bg-current" />}
      {t(status.label)}
    </span>}
    {action && <span className={cn("flex shrink-0 items-center border-s border-ink/15 ps-2", !status && "ms-auto")}>{action}</span>}
  </header>;
}

function RecordButton({ name, toggle, expanded, compact }: { name: string; toggle: () => void; expanded: boolean; compact?: boolean }) {
  return <button data-run-record="" type="button" onClick={toggle} aria-expanded={expanded}
    aria-label={expanded ? t("chat.automation.hideRun") : t("chat.automation.openRunFor", { name })}
    className="inline-flex min-h-7 items-center gap-1 rounded text-[13px] text-ink-secondary hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
    <span className={compact ? "@max-[380px]/transcript:in-[header]:sr-only" : undefined}>{t(compact ? "chat.automation.record" : expanded ? "chat.automation.hideRun" : "chat.automation.openRun")}</span>
    <ChevronDown aria-hidden="true" size={14} className={expanded ? "rotate-180" : undefined} />
  </button>;
}

const COPY = {
  queued: { label: "routines.status.queued", tone: "text-ink-secondary" },
  running: { label: "routines.status.running", tone: "text-accent" },
  waiting: { label: "routines.status.waiting", tone: "text-warning" },
  completed: { label: "routines.status.completed", tone: "text-ink-secondary" },
  failed: { label: "routines.status.failed", tone: "text-danger" },
  cancelled: { label: "routines.status.cancelled", tone: "text-ink-secondary" },
  missed: { label: "routines.status.missed", tone: "text-danger" },
} satisfies Record<
  RoutineRunCardData["status"],
  { label: LocaleKey; tone: string }
>;

const GOAL_COPY = {
  completed: COPY.completed,
  "needs-input": { label: "routines.goal.needs-input", tone: "text-warning" },
  blocked: { label: "routines.goal.blocked", tone: "text-danger" },
  "limit-reached": { label: "routines.goal.limit-reached", tone: "text-warning" },
  paused: { label: "routines.goal.paused", tone: "text-warning" },
  stopped: { label: "routines.goal.stopped", tone: "text-ink-secondary" },
  failed: COPY.failed,
} satisfies Record<
  NonNullable<RoutineRunCardData["goalStatus"]>,
  { label: LocaleKey; tone: string }
>;

function compactDetail(value: string | undefined): string {
  const clean = value?.replace(/\s+/g, " ").trim() ?? "";
  return clean.length > DETAIL_LIMIT ? `${clean.slice(0, DETAIL_LIMIT - 1).trimEnd()}…` : clean;
}

export function hasRoutineExecutionTask(
  tasks: ReadonlyArray<{ threadId: string }> | undefined,
  executionThreadId: string | undefined,
): executionThreadId is string {
  return Boolean(
    executionThreadId && tasks?.some((task) => task.threadId === executionThreadId),
  );
}

export function RoutineRunCard({
  message,
  onOpen,
  children,
}: {
  message: Message;
  onOpen?: () => void;
  children?: ReactNode;
}) {
  const run = message.routineRun;
  if (!run) {
    const fallback = compactDetail(message.text);
    return fallback ? (
      <div className="w-fit max-w-[min(var(--chat-bubble-max),var(--chat-card-pct))] rounded-2xl bg-card px-4 py-2.5 text-[14px] leading-relaxed text-ink">
        {fallback}
      </div>
    ) : null;
  }

  const copy = run.goalStatus
    ? GOAL_COPY[run.goalStatus]
    : run.status === "queued" && run.deferredAt != null
      ? { label: "routines.status.deferred" as const, tone: "text-warning" }
      : COPY[run.status];
  const detail = compactDetail(
    run.status === "failed" || run.status === "missed"
      ? (run.error ?? run.summary)
      : (run.summary ?? run.error),
  );
  const inline = children !== undefined;
  const actionLabel = t(run.goalStatus === "needs-input" ? "routines.run.review" : "routines.run.open");

  return (
    <section
      aria-label={t("routines.run.cardLabel", { name: run.routineName, status: t(copy.label) })}
      className={inline ? RECEIPT : "w-full max-w-[680px] rounded-xl border border-hairline/45 bg-card px-4 py-3"}
    >
      {inline && <RunHeader compact name={run.routineName} at={run.scheduledFor ?? message.at} status={copy === COPY.completed ? { label: "routines.goal.completed", tone: "text-success" } : copy}
        action={onOpen && run.executionThreadId && <RecordButton compact name={run.routineName} toggle={onOpen} expanded={Boolean(children)} />} />}
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          {!inline && <><div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <h3 className="truncate text-[14px] font-semibold text-ink">{run.routineName}</h3>
            <span aria-live="polite" className={cn("inline-flex items-center gap-1 text-[12px] font-semibold", copy.tone)}>
              {run.status === "running" && !run.goalStatus && <Loader2 aria-hidden="true" className="size-3 animate-spin" />}
              {t(copy.label)}
            </span>
          </div>
          <time dateTime={new Date(run.scheduledFor ?? message.at).toISOString()} className="mt-0.5 block text-[12px] text-ink-secondary">
            {routineDateTime(run.scheduledFor ?? message.at)}
          </time></>}
          {detail && <p className="mt-1.5 text-[13px] leading-relaxed text-ink-secondary">{detail}</p>}
          {run.status === "completed" && run.summary && run.summary.length > DETAIL_LIMIT && <details className="mt-2 text-[12px] text-ink-secondary">
            <summary className="cursor-pointer font-medium text-ink-secondary hover:text-ink">{t("routines.results.showReport")}</summary>
            <p className="mt-2 whitespace-pre-wrap leading-relaxed">{run.summary}</p>
          </details>}
        </div>
        {!inline && onOpen && run.executionThreadId && (
          <button
            type="button"
            onClick={onOpen}
            aria-label={t("routines.run.actionFor", { action: actionLabel, name: run.routineName })}
            className={cn(
              "flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[12px] font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent",
              run.goalStatus === "needs-input"
                ? "bg-warning/15 text-warning hover:bg-warning/25"
                : "text-ink-secondary hover:bg-inset hover:text-ink",
            )}
          >
            {actionLabel}
            <ArrowRight aria-hidden="true" size={13} />
          </button>
        )}
      </div>
      {children}
    </section>
  );
}

function useRunDetails(threadId: string | undefined, runId: string | undefined, title: string, timeline?: RunOrigin) {
  const [expanded, setExpanded] = useState(false);
  const owner = useStoreSelector(state => threadId && state.bots.find(bot =>
    bot.tasks?.some(task => task.threadId === threadId && task.routineRunId === runId)));
  if (!threadId || !owner) return {};
  return {
    toggle: () => setExpanded(value => !value),
    details: expanded && <InboxThreadReading key={threadId} embedded timeline={timeline} target={{ kind: "bot", ownerId: owner.id, threadId, title, name: owner.name }} />,
  };
}

export function RoutineRunRow({ message }: { message: Message }) {
  const run = message.routineRun;
  const { toggle, details } = useRunDetails(run?.executionThreadId, run?.runId, run?.routineName ?? "", { scheduledFor: run?.scheduledFor });
  return <RoutineRunCard message={message} onOpen={toggle}>{details ?? null}</RoutineRunCard>;
}

export function RoutineProgress({ bot, messages }: { bot: Bot; messages: Message[] }) {
  const runs = useStoreSelector(state => state.routineRuns);
  return runs.map(run => {
    if (run.target !== "bot" || run.botId !== bot.id || run.resultMode === "silent" ||
      (run.resultsThreadId ?? run.sourceThreadId) !== bot.threadId || run.threadId === bot.threadId ||
      (run.status !== "running" && run.status !== "waiting" && run.status !== "queued")) return null;
    if (messages.some(m => m.routineRun?.runId === run.id || (m.automation?.runId === run.id &&
      (!m.automation.copyOf || isRoutineApproval(m) || (m.automation.needsYou && (!m.card || liveCardKind(m.card))))))) return null;
    return <div key={run.id} data-routine-progress={run.id} className="w-full">
      <RoutineRunRow message={{ id: run.id, kind: "routine.run", role: "bot", at: run.createdAt, routineRun: {
        runId: run.id, routineId: run.routineId, routineName: run.routineName, scheduledFor: run.scheduledFor,
        executionThreadId: run.threadId, status: run.status, summary: run.attention,
      } }} />
    </div>;
  });
}

function RunNotice({ message }: { message: Message }) {
  const line = message.automation!;
  const timeout = useStoreSelector(state => state.routineRuns.some(run => run.id === line.runId &&
    run.threadId === line.executionThreadId && run.approvalTimeout));
  return <div data-run-notice="" className={cn("mt-3 rounded-xl px-3.5 py-3 text-[14px] leading-[22px] whitespace-pre-wrap [overflow-wrap:anywhere]",
    line.partial ? "bg-warning/5" : line.failed ? "bg-danger/5" : "bg-inset text-ink-secondary")}>
    {line.failed && timeout && <div className="mb-1 flex items-center gap-1.5 font-semibold text-danger">
      <CircleAlert size={16} aria-hidden="true" />{t("chat.peerApproval.timeout")}
    </div>}
    {message.text}
  </div>;
}

function ApprovalHistory({ records, expanded, children, action }: { records: Message[]; expanded: boolean; children: ReactNode; action?: ReactNode }) {
  const [open, setOpen] = useState(expanded);
  const allowed = records.every(m => toolApprovalState(m.card!) === "allowed");
  return <>
    <div className={action ? "mt-3 flex flex-wrap items-center justify-between gap-1 border-t border-ink/10 pt-2" : "mt-3"}>
      <button type="button" data-run-approvals="" aria-expanded={open} onClick={() => setOpen(!open)}
        className="inline-flex min-h-7 items-center gap-1.5 rounded-lg px-1 text-[13px] text-ink-secondary hover:bg-inset hover:text-ink focus-visible:outline-2 focus-visible:outline-accent pointer-coarse:min-h-11">
        <ShieldCheck size={16} aria-hidden="true" className={allowed ? "text-success" : undefined} />
        {t(allowed ? "chat.automation.allowedActions" : "toolApproval.records", { count: records.length })}
        <ChevronDown size={14} aria-hidden="true" className={open ? "rotate-180" : undefined} />
      </button>
      {action}
    </div>
    {open && children}
  </>;
}

export function RoutineApprovalRun({ message, tools, botId, threadId, focusedId, renderTool, children }: {
  message: Message; tools: Message[]; botId: string; threadId: string; focusedId?: string | null;
  renderTool: (message: Message) => ReactNode; children: ReactNode;
}) {
  const line = message.automation!;
  const report = isRoutineReport(message);
  const run = useStoreSelector(state => state.routineRuns.find(r => r.id === line.runId && r.botId === botId &&
    r.threadId === line.executionThreadId && (r.resultsThreadId ?? r.sourceThreadId) === threadId));
  const { toggle, details } = useRunDetails(line.executionThreadId, line.runId, line.name, {
    trigger: line.trigger, scheduledFor: line.scheduledFor, reply: report ? message.text : undefined,
  });
  const past: Message[] = [], pending: Message[] = [];
  for (const tool of tools) (toolApprovalState(tool.card!) === "pending" ? pending : past).push(tool);
  const finished = report || (run && !["queued", "waiting", "running"].includes(run.status));
  const status = pending.length ? { label: "chat.automation.authorize" as const, tone: "text-warning" }
    : report ? automationStatus(message, line, Boolean(line.needsYou), true)
    : run ? COPY[run.status] : automationStatus(message, line, false, false);
  const item = (tool: Message) => <div key={tool.id} data-run-content="" data-mid={tool === message ? undefined : tool.id}>
    <RoutineRecordAction.Provider value={null}>{renderTool(tool)}</RoutineRecordAction.Provider>
  </div>;
  const focus = past.some(tool => tool.id === focusedId);
  const notice = report && (line.failed || line.recovered);
  const action = toggle && <RecordButton compact={report} name={line.name} toggle={toggle} expanded={Boolean(details)} />;
  return <div data-routine-report={report ? line.runId : undefined} className="flex min-w-0 flex-col gap-3">
    <section data-routine-interaction={line.runId} data-approval-run="" className={cn(CARD, report && "pb-3")}>
      <RunHeader compact={report} name={line.name} at={line.scheduledFor} status={status} runId={line.runId} />
      {notice && <RunNotice message={message} />}
      {report && line.failed && !line.partial && <RoutineFailureActions botId={botId} runId={line.runId} />}
      {past.length > 0 && <ApprovalHistory key={focus ? focusedId : finished ? "finished" : "active"} records={past}
        action={report && action} expanded={focus || !finished}>{past.map(item)}</ApprovalHistory>}
      {pending.map(item)}
      {action && (!report || !past.length) && <div className={FOOTER}>{action}</div>}
      {details}
    </section>
    {report && !notice && children}
  </div>;
}

export function AutomationCaption({ message, line, botId, children }: { message: Message; line: AutomationLine; botId: string; children: ReactNode }) {
  const { state } = useStore();
  const report = isRoutineReport(message);
  const { toggle, details } = useRunDetails(line.executionThreadId, line.runId, line.name, report
    ? { trigger: line.trigger, scheduledFor: line.scheduledFor, reply: message.text } : undefined);
  const asking = line.needsYou === true && (message.card ? liveCardKind(message.card) !== null : line.copyOf !== undefined ||
    !state.bots.find((bot) => bot.id === botId)?.messages.some((later) => later.role === "user" && later.at > message.at));
  const card = message.card;
  const question = isQuestionCard(card);
  const approval = isToolApproval(message);
  const active = card && !card.stopped && liveCardKind(card);
  const inline = active && !message.inbox && (question || (approval && !communicationDraft(message)));
  const action = toggle && <RecordButton compact={report} name={line.name} toggle={toggle} expanded={Boolean(details)} />;
  const status = automationStatus(message, line, asking, Boolean(report));
  const notice = line.failed || line.recovered;
  if (report) return <div data-routine-report={line.runId} className="flex min-w-0 flex-col gap-3">
    <section data-run-receipt="" className={RECEIPT}>
      <RunHeader compact name={line.name} at={line.scheduledFor} status={status} runId={line.runId} action={action} />
      {notice && <RunNotice message={message} />}
      {line.failed && !line.partial && <RoutineFailureActions key={line.runId} botId={botId} runId={line.runId} />}
      {details}
    </section>
    {!notice && children}
  </div>;
  const header = <RunHeader name={line.name} at={line.scheduledFor} status={status} runId={line.runId} />;
  const footer = action && <div className={FOOTER}>{action}</div>;
  if (!card) return <>
    <div data-automation-caption={line.runId} className="-mb-2 flex min-w-0 flex-wrap items-center gap-1.5 text-[13px] text-ink-secondary">
      <Zap aria-hidden="true" size={14} />
      <span className="min-w-0 truncate font-medium">{line.name}</span>
      <time dateTime={new Date(line.scheduledFor).toISOString()}>· {formatTime(line.scheduledFor)}</time>
      {status && <span className={status.tone}>{t(status.label)}</span>}
      {action}
    </div>
    {children}{details}
  </>;
  return <section data-routine-interaction={line.runId} className={CARD}>
    {header}
    <div className="mt-4 min-w-0" data-run-content="">
      <RoutineRecordAction.Provider value={inline ? action ?? null : undefined}>{children}</RoutineRecordAction.Provider>
    </div>
    {!inline && footer}
    {details}
  </section>;
}

function automationStatus(message: Message, line: AutomationLine, asking: boolean, report: boolean): Status | undefined {
  const card = message.card;
  if (line.partial) return { label: "chat.automation.partial", tone: "text-warning" };
  if (line.failed) return { label: "chat.automation.failed", tone: "text-danger" };
  if (card) {
    const quiet = (label: LocaleKey) => ({ label, tone: "text-ink-secondary" });
    if (card.stopped) return quiet("routines.goal.stopped");
    if (card.expired || card.answered === "unavailable") return quiet("chat.automation.expired");
    if (card.answered === "answer") return { label: "question.status.answered", tone: "text-success" };
    if (card.answered === "allow") return { label: "approval.status.allowed", tone: "text-success" };
    if (card.dismissed) return quiet("approval.status.cancelled");
    if (card.answered === "deny") return quiet(isQuestionCard(card) ? "chat.automation.skipped" : "approval.status.denied");
    if (isQuestionCard(card)) return { label: "chat.automation.answer", tone: "text-warning" };
    if (isToolApproval(message)) return { label: "chat.automation.authorize", tone: "text-warning" };
    if (liveCardKind(card)) return { label: "appTask.waiting", tone: "text-warning" };
    return;
  }
  if (asking) return { label: "chat.automation.needsYou", tone: "text-warning" };
  if (report && !line.needsYou) return { label: "routines.goal.completed", tone: "text-success" };
}
