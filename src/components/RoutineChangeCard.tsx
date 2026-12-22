import type { ReactNode } from "react";
import { CalendarClock, Zap } from "lucide-react";
import { activeLocale, t } from "@/lib/i18n";
import { plainTimeZone } from "../../shared/plain-time-zone";
import { plainWhen } from "@/lib/automations";
import { cronPresetText } from "@/lib/cron-text";
import type { OptionCardData } from "@/state/store";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import type { RoutineRequestCardData, RoutineRequestScheduleChanges } from "../../shared/routine-request";
import { TriggerCard } from "./TriggerCard";
import { ELEVATED_CARD } from "./elevated";
import { cn } from "@/lib/cn";

const actionLabels = {
  create: "automations.change.created", update: "automations.change.change", delete: "common.delete",
  pause: "automations.pause", resume: "automations.resume", run_now: "automations.runNow",
} as const;

const apps = {
  "workbuddy-desktop": ["WorkBuddy", "workbuddy"],
  "trae-cn-desktop": ["TRAE CN", "trae-cn"],
  "qoder-cn-desktop": ["Qoder CN", "qoder-cn"],
};

function when(schedule?: RoutineRequestScheduleChanges, showZone = true) {
  if (!schedule) return "";
  const text = schedule.type === "cron" ? cronPresetText(schedule) ?? plainWhen(schedule) : plainWhen(schedule.type === "limit_reset" ? { ...schedule, at: null } : schedule.type === "interval" ? {
    ...schedule, anchorAt: schedule.anchorAt ?? 0, window: schedule.window ?? undefined,
    weekdays: schedule.weekdays ?? undefined, endsAt: schedule.endsAt ?? undefined,
  } : schedule);
  return [text, showZone && "timeZone" in schedule && schedule.timeZone && plainTimeZone(schedule.timeZone, activeLocale())].filter(Boolean).join(" · ");
}

function dailyPlan(request: RoutineRequestCardData) {
  const op = request.operation;
  const schedule = op.action === "create" ? op.routine.schedule : op.action === "update" ? op.changes.schedule : undefined;
  return schedule?.type === "daily" ? when(schedule) : "";
}

function ChangeRow({ request, detail, shared }: { request: RoutineRequestCardData; detail: string; shared: boolean }) {
  const op = request.operation;
  const current = useStoreSelector(state => op.action !== "create" ? state.routines.find(routine => routine.id === op.routineId) : undefined);
  const fields = op.action === "create" ? op.routine : op.action === "update" ? op.changes : undefined;
  const app = fields?.appAction;
  const brand = app && apps[app.connectionId];
  const name = fields?.name || current?.name;
  const schedule = fields?.schedule ?? current?.schedule;
  const changed = current && schedule && when(current.schedule) !== when(schedule);
  const sameZone = current && schedule && "timeZone" in current.schedule && "timeZone" in schedule && current.schedule.timeZone === schedule.timeZone;
  const original = changed ? when(current.schedule, !sameZone) : "";
  const proposed = when(schedule);
  const grant = app && detail.split("\n")[0];
  const timing = fields?.timing ?? current?.timing;
  return <div className="flex items-start gap-3 py-3">
    {brand ? <img className="mt-1 size-8 shrink-0 rounded-lg" alt="" src={`/app-logos/${brand[1]}.png`} /> : <CalendarClock className="mt-1 shrink-0 text-accent" size={22} />}
    <div className="min-w-0 flex-1 break-words">
      <div className="flex flex-wrap items-center gap-2"><strong>{name || brand?.[0] || (op.action !== "create" && op.routineId)}</strong>
        <span className={cn("rounded-md bg-inset px-1.5 text-xs", op.action === "delete" ? "text-danger" : "text-ink-secondary")}>{t(actionLabels[op.action])}</span>
      </div>
      {shared && original && <p className="mt-1 text-sm text-ink-secondary">{t("automations.change.from", { when: original })}</p>}
      {!shared && proposed && <div className="mt-1 text-sm">{original && original !== proposed && <span className="text-ink-secondary">{original} → </span>}{proposed}</div>}
      {timing?.type === "flexible" && <p className="mt-1 text-[13px] text-ink-secondary">{t("server.routines.card.flexible", { early: timing.earlyMinutes, late: timing.lateMinutes })}</p>}
      {grant && <p className="mt-1 text-[13px] text-ink-secondary">{grant}</p>}
      {request.storageNotice && <p className="mt-1 text-[13px] leading-5 text-ink-secondary">{request.storageNotice}</p>}
      {request.reviewDetails && <p className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap text-[13px] text-ink-secondary">{request.reviewDetails}</p>}
      {!request.reviewDetails && !app && fields?.instructions && <p className="mt-1 line-clamp-2 whitespace-pre-wrap text-[13px] text-ink-secondary">{fields.instructions}</p>}
    </div>
  </div>;
}

export function RoutineChangeCard({ card, threadId, actions }: { card: OptionCardData; threadId?: string; actions?: ReactNode }) {
  const dispatch = useStoreDispatch();
  const routine = card.routineRequest!;
  if (card.expired && card.heldCode === "automations.change.checkinNotSaved") {
    const op = routine.operation;
    const app = op.action === "create" ? op.routine.appAction : op.action === "update" ? op.changes.appAction : undefined;
    return <section data-routine-change={routine.requestId} className={cn("w-full max-w-[560px] space-y-3 rounded-[26px] p-4 text-sm text-ink", ELEVATED_CARD)}>
      <p role="alert" className="font-medium text-warning">{app && apps[app.connectionId]?.[0]} · {t("automations.change.checkinNotSaved")}</p>
      <p>{t(op.action === "update" ? "automations.change.checkinUnchanged" : "automations.change.checkinNotCreated")}</p>
      <details className="text-ink-secondary"><summary className="cursor-pointer">{t("approval.applied.details")}</summary>
        <p className="whitespace-pre-wrap break-words">{card.subtitle}</p>
      </details>
      <button type="button" className="ui-button ui-button-sm rounded-full" onClick={() => dispatch({ type: "togglePlugins", open: true, surface: "local-ai" })}>
        {t("automations.change.checkinOpen")}
      </button>
    </section>;
  }
  const items = routine.batch ?? [{ request: routine, detail: card.subtitle ?? "", summary: card.title }];
  const failed = items.filter(item => !item.request.resultId).length;
  const pending = !card.answered;
  const first = dailyPlan(items[0].request);
  const plan = pending && items.length > 1 && first && items.every(item => dailyPlan(item.request) === first) ? first : "";
  if (card.answered === "deny") return <details className="text-sm text-ink-secondary"><summary className="cursor-pointer">{t("automations.change.denied")}</summary><p className="whitespace-pre-wrap break-words">{card.subtitle}</p></details>;
  const title = pending ? t("automations.change.review")
    : failed ? t("automations.change.failed", { saved: items.length - failed, failed }) : t("automations.change.saved", { count: items.length });
  return <section tabIndex={-1} data-routine-change={routine.requestId} className={cn("w-full max-w-[560px] rounded-[26px] p-4 text-ink", ELEVATED_CARD)}>
    <h3 className="flex items-center gap-2 pb-3 text-base font-semibold"><Zap className="text-accent" size={19} />{title}</h3>
    {plan && <p className="pb-3 text-sm text-ink-secondary">{plan}</p>}
    <div className="divide-y divide-hairline/60 border-y border-hairline/60">
      {items.map(item => pending ? <ChangeRow key={item.request.requestId} request={item.request} detail={item.detail} shared={!!plan} />
        : item.request.resultId ? <TriggerCard key={item.request.requestId} grouped card={{ ...card, requestId: item.request.requestId, routineRequest: item.request,
          title: item.summary, subtitle: item.detail, undone: item.undone }} threadId={threadId} />
        : <div className="py-3 text-sm" key={item.request.requestId}>
          <p>{item.summary}</p><p role="alert" className="break-words text-warning">{item.error || t("automations.change.unknown")}</p>
          <button type="button" className="mt-2 text-accent-text" onClick={() => dispatch({ type: "showRoutines", view: "list" })}>{t(item.error ? "automations.change.fix" : "automations.change.verify")}</button>
        </div>)}
    </div>
    {card.held && <p role="alert" className="mt-2 break-words text-sm text-warning">{card.held}</p>}
    {pending && <p className="mt-3 text-[13px] text-ink-secondary">{t("automations.change.warn")}</p>}
    <div className="mt-3 flex flex-wrap items-start justify-between gap-2">
      <details className="min-w-0 flex-1 text-[13px] text-ink-secondary open:basis-full">
        <summary className="cursor-pointer py-2">{t("approval.applied.details")}</summary>
        <p className="whitespace-pre-wrap break-words">{card.subtitle}</p>
      </details>
      {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  </section>;
}

