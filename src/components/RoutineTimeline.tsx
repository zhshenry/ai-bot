import { ChevronRight, Clock3, FileText, TriangleAlert, Wrench } from "lucide-react";
import { useState, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import { isNoticeCode, routineLineText } from "@/lib/activity-text";
import { toolStepLabel } from "@/lib/tool-step-label";
import { formatTime, type Message } from "@/state/store";
import type { AutomationLine } from "../../shared/routine-run";
import { useFullOutput } from "./ToolActivity";

export type RunOrigin = { scheduledFor?: number; trigger?: AutomationLine["trigger"]; reply?: string };
type Step = Message & { tool: NonNullable<Message["tool"]> };

function groupSteps(messages: Message[]) {
  const groups: Step[][] = [];
  let previous: Step | undefined;
  for (const message of messages) {
    if (!message.tool || message.kind !== "activity" || isNoticeCode(message.tool.nameCode)) {
      previous = undefined;
      continue;
    }
    const step = { ...message, tool: message.tool };
    const tool = step.tool;
    if (previous && previous.turnId === step.turnId && previous.tool.name === tool.name &&
      tool.input != null && tool.input === previous.tool.input && tool.label === previous.tool.label && tool.whose?.person === previous.tool.whose?.person &&
      tool.whose?.app === previous.tool.whose?.app) {
      groups.at(-1)!.push(step);
    } else groups.push([step]);
    previous = step;
  }
  return groups;
}

function unavailable({ tool }: Step) {
  if (!/app_checkin_status$/i.test(tool.name) || !tool.output) return false;
  if (tool.output.trim() === "unavailable") return true;
  try { return JSON.parse(tool.output)?.status === "unavailable"; }
  catch { return false; }
}

function Attempt({ step, threadId }: { step: Step; threadId: string }) {
  const { tool } = step;
  const full = useFullOutput(tool.clipped ? { threadId, messageId: step.id } : undefined, tool.output);
  return <div data-run-attempt="" className="mt-2 rounded-xl bg-inset p-3 text-[12px] text-ink-secondary">
    <div className="flex flex-wrap justify-between gap-1 break-words"><bdi className="min-w-0">{tool.name}</bdi><span>{formatTime(step.at)}</span></div>
    {tool.input != null && <><div className="mt-2">{t("toolDetail.input")}</div><pre dir="ltr" className="whitespace-pre-wrap break-words text-ink">{tool.input}</pre></>}
    <div className="mt-2">{t("toolDetail.output")} · {t(tool.ok === false ? "toolDetail.failed" : tool.ok ? "toolDetail.completed" : "toolDetail.unverified")}</div>
    <pre dir="ltr" className="whitespace-pre-wrap break-words text-ink">{full.output ?? tool.output ?? tool.problem ?? t("toolDetail.noOutput")}</pre>
    {(full.state === "loading" || full.state === "failed") && <p role="status">{t(full.state === "loading" ? "toolDetail.loadingFull" : "toolDetail.partial")}</p>}
  </div>;
}

const ROW = "relative min-w-0 ps-8 pb-4 last:pb-0 before:absolute before:start-[8px] before:top-5 before:bottom-0 before:border-s before:border-ink/15 last:before:hidden";
const ICON = "absolute start-0 top-0.5 text-ink-secondary";

function TimelineStep({ steps, threadId }: { steps: Step[]; threadId: string }) {
  const [open, setOpen] = useState(false);
  const { tool } = steps[0]!;
  const check = /app_checkin_status$/i.test(tool.name);
  const warning = steps.some(step => step.tool.ok === false || step.tool.partial || unavailable(step));
  const summary = steps.every(unavailable) ? t("chat.automation.unavailable")
    : steps.length === 1 ? tool.problem || routineLineText(tool.summaryCode, tool.summary ?? "", tool.summaryParams) : "";
  const detail = [summary, steps.length > 1 && t("chat.automation.attempts", { count: steps.length })].filter(Boolean).join(" · ");
  const Icon = /^(write|write_file|create_file|edit_file)$/i.test(tool.name) ? FileText : Wrench;
  return <li className={ROW} data-run-step="">
    {warning ? <TriangleAlert data-run-warning="" className="absolute start-0 top-0.5 text-warning" size={17} aria-label={t("toolDetail.failed")} /> : <Icon className={ICON} size={17} aria-hidden />}
    <details onToggle={event => setOpen(event.currentTarget.open)} className="group/step">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md hover:text-accent-text">
        <span className="min-w-0 flex-1 break-words">
          {check ? t("chat.automation.checkStatus") : toolStepLabel(tool)}
          {detail && <span className="mt-0.5 block truncate text-[13px] text-ink-secondary" title={detail}>{detail}</span>}
        </span>
        <ChevronRight aria-hidden size={16} className="shrink-0 text-ink-secondary group-open/step:rotate-90" />
      </summary>
      {open && steps.map(step => <Attempt key={step.id} step={step} threadId={threadId} />)}
    </details>
  </li>;
}

export function RoutineTimeline({ origin, threadId, messages, refresh, onFull }: {
  origin: RunOrigin; threadId: string; messages: Message[]; refresh: ReactNode; onFull: () => void;
}) {
  const [all, setAll] = useState(false);
  const groups = groupSteps(messages);
  const start = origin.trigger === "schedule" ? t("chat.automation.scheduleStart") : origin.trigger === "manual" ? t("chat.automation.manualStart")
    : origin.trigger === "startup" ? t("chat.automation.startupStart") : t("chat.automation.planTime");
  const note = !groups.length && messages.findLast(message => message.kind === "text" && message.role === "bot" &&
    message.text?.trim() && message.text.trim() !== origin.reply?.trim());
  return <div data-run-timeline="" className="text-[14px] leading-5 text-ink">
    <ol className="py-4">
      {origin.scheduledFor != null && <li className={ROW}>
        <Clock3 className={ICON} size={17} aria-hidden />
        <div className="flex justify-between gap-2">{start}<span className="tabular-nums text-ink-secondary">{formatTime(origin.scheduledFor)}</span></div>
      </li>}
      {!all && groups.length > 5 && <li className={ROW}><button type="button" className="text-[13px] text-ink-secondary hover:text-ink" onClick={() => setAll(true)}>{t("chat.automation.moreSteps", { count: groups.length - 5 })}</button></li>}
      {(all ? groups : groups.slice(-5)).map(steps => <TimelineStep key={steps[0]!.id} steps={steps} threadId={threadId} />)}
      {note && <li className={ROW}><FileText className={ICON} size={17} aria-hidden /><span className="line-clamp-2 break-words">{note.text}</span></li>}
    </ol>
    <div className="flex items-center justify-between border-t border-ink/10 pt-2 text-[13px] text-ink-secondary">
      <button type="button" data-full-run="" onClick={onFull} className="inline-flex min-h-7 items-center gap-1 hover:text-ink">{t("chat.automation.fullRecord")}<ChevronRight size={15} aria-hidden /></button>
      {refresh}
    </div>
  </div>;
}
