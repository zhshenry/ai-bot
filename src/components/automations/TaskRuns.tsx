import { useEffect, useState, type ReactNode } from "react";
import { ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { durationLabel } from "@/lib/schedule-label";
import { routineDateTime, routineRunLabel, routineRunText, routineRunTime, routineRunTone } from "@/lib/routine-display";
import { isRoutineProblemRun, type RoutineRun, type RoutineRunStatusFilter } from "@/lib/routines";
import { useInboxView } from "@/state/inbox";
import { api, openBotThread } from "@/state/store";
import type { BotApartFromTurns } from "@/state/apart-from-turns";
import { useStoreRef } from "@/state/store-ref";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { useShowThreads } from "@/lib/thread-preferences";
import { BotAvatar } from "../Avatar";
import { Select } from "../Select";
import { InboxReading } from "../inbox/InboxReading";
import type { QuestionDraft } from "../inbox/InboxQuestionAnswer";
import { RoutineFailureActions } from "../routines/RoutineFailureActions";

const statuses = ["all", "problems", "running", "waiting", "queued", "completed", "failed", "cancelled", "missed"] as const;

function elapsed(run: RoutineRun) {
  if (run.startedAt == null || run.finishedAt == null || run.finishedAt < run.startedAt) return "—";
  const seconds = Math.round((run.finishedAt - run.startedAt) / 1000);
  return seconds < 60 ? seconds + "s" : durationLabel(Math.round(seconds / 60));
}

export function RunContent({ run, onClose, waitingActions }: { run: RoutineRun; onClose: () => void; waitingActions?: ReactNode }) {
  const view = useInboxView();
  const [drafts] = useState(() => new Map<string, QuestionDraft>());
  const asks = view?.rows.filter(row => run.status === "waiting" && row.tab === "needs-you" && row.origin?.botId === run.botId &&
    !!run.threadId && row.origin.threadId === run.threadId) ?? [];
  return <>
    <div className="flex flex-wrap items-center gap-2 text-[13px]">
      <span className={routineRunTone(run)}>{routineRunLabel(run)}</span>
      <span className="text-ink-secondary">{routineDateTime(run.startedAt ?? run.scheduledFor)}</span>
    </div>
    {run.status === "waiting" && !asks.length && waitingActions}
    {view && asks.map(row => <InboxReading key={row.id} view={view} row={row} drafts={drafts} now={Date.now()} onBack={onClose} position={null} onStep={() => {}} />)}
    {(["attention", "error", "output"] as const).map(field => run[field] && <p key={field} className={cn("whitespace-pre-wrap break-words text-[13px] leading-relaxed", field === "error" && "text-danger", field === "attention" && "text-warning")}>{routineRunText(run, field)}</p>)}
    {isRoutineProblemRun(run) && <RoutineFailureActions key={run.id} runId={run.id} botId={run.botId} />}
  </>;
}

export function TaskRuns({ runs, bots, routineId, initialStatus, clearRoutine }: {
  runs: RoutineRun[]; bots: readonly BotApartFromTurns[]; routineId?: string; initialStatus?: RoutineRunStatusFilter; clearRoutine(): void;
}) {
  const dispatch = useStoreDispatch();
  const store = useStoreRef();
  const showThreads = useShowThreads();
  const since = useStoreSelector(s => s.routineRunsSince);
  const [status, setStatus] = useState<RoutineRunStatusFilter>(initialStatus ?? "all");
  const [limit, setLimit] = useState(60);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [id, select] = useState<string>();
  const listed = runs.filter(run => (!routineId || run.routineId === routineId) &&
    (status === "all" || (status === "problems" ? isRoutineProblemRun(run) : run.status === status)))
    .sort((a, b) => (b.startedAt ?? routineRunTime(b)) - (a.startedAt ?? routineRunTime(a)));
  const current = listed.find(run => run.id === id);
  const owner = bots.find(bot => bot.id === current?.botId);
  const close = () => select(undefined);
  useEffect(() => {
    if (!current) return;
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) select(undefined); };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [current]);
  async function older() {
    if (!since || loading) return;
    const from = Math.max(0, since - 30 * 86400000);
    setLoading(true);
    setError(false);
    try {
      const data = await api(`/api/routines?from=${from}&to=${since}`);
      dispatch({ type: "routineRunsLoaded", runs: data.runs, from, to: since });
    } catch { setError(true); }
    finally { setLoading(false); }
  }
  return <>
    <div className="min-w-0 flex-1 overflow-auto px-4 pb-6 sm:px-6" data-task-runs="">
      <div className="task-grid task-header">
        <span>{t("tasks.name")}</span><span>{t("tasks.bot")}</span><span>{t("tasks.start")}</span><span>{t("tasks.elapsed")}</span>
        <Select aria-label={t("routines.filterStatus")} size="sm" value={status} onChange={event => { setStatus(event.target.value as RoutineRunStatusFilter); close(); }}>
          {statuses.map(value => <option key={value} value={value}>{t(value === "all" ? "routines.allStatuses" : `routines.status.${value}`)}</option>)}
        </Select>
      </div>
      {routineId && <button className="my-3 text-[13px] text-accent-text" type="button" onClick={clearRoutine}>{t("routines.filteredRoutine")} {t("routines.showAll")}</button>}
      {listed.slice(0, limit).map(run => {
        const bot = bots.find(item => item.id === run.botId);
        return <button key={run.id} type="button" data-task-run={run.id} aria-pressed={run === current} onClick={() => select(run.id)}
          className="task-grid w-full text-left text-[13px] hover:bg-raised/60 aria-pressed:bg-accent/10">
          <strong className="truncate text-[14px] font-medium">{run.routineName}</strong>
          <span className="flex min-w-0 items-center gap-2">{bot && <BotAvatar bot={bot} animated={false} size={22} />}<span className="truncate">{bot?.name ?? t("routines.unavailableBot")}</span></span>
          <span className="text-ink-secondary">{routineDateTime(run.startedAt ?? run.scheduledFor)}</span>
          <span className="text-ink-secondary">{elapsed(run)}</span>
          <span className={cn("flex items-center justify-between gap-1", routineRunTone(run))}>{routineRunLabel(run)}<ChevronRight size={15} className="shrink-0 text-ink-tertiary" /></span>
        </button>;
      })}
      {!listed.length && <p className="py-12 text-center text-[13px] text-ink-secondary">{t(runs.length ? "inbox.noMatch" : "routines.noRuns")}</p>}
      {error && <p role="alert" className="text-danger">{t("routines.loadError")}</p>}
      {(listed.length > limit || !!since) && <button type="button" className="my-4 text-[13px] text-accent-text" disabled={loading} onClick={() => listed.length > limit ? setLimit(limit + 60) : void older()}>{t(loading ? "routines.loading" : listed.length > limit ? "routines.loadMore" : "tasks.more")}</button>}
    </div>
    {current && <aside className="task-detail gap-4 overflow-y-auto p-5" aria-label={t("tasks.runDetails")}>
      <div className="flex items-center justify-between"><h2 className="font-semibold">{t("tasks.runDetails")}</h2><button type="button" onClick={close} aria-label={t("routines.drawer.close")} className="rounded-full p-2 hover:bg-raised"><X size={17} /></button></div>
      <h3 className="break-words text-[15px] font-medium">{current.routineName}</h3>
      <div className="space-y-4"><RunContent key={current.id} run={current} onClose={close} /></div>
      {current.target === "bot" && current.threadId && owner && <button type="button" className="rounded-lg bg-card p-3 text-[13px] hover:bg-raised" onClick={() => {
        const bot = store.state().bots.find(bot => bot.id === owner.id);
        if (bot && current.threadId) openBotThread(dispatch, bot, current.threadId, showThreads);
      }}>{t("inbox.action.openInChat")}</button>}
    </aside>}
  </>;
}
