import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { CheckCircle2, ChevronDown, ChevronRight, FileText, Hourglass, ListChecks, Loader2, MessageCircle, RefreshCw, Search, SquareTerminal, Wrench, X, XCircle } from "lucide-react";
import { api, type AppState, type Bot } from "@/state/store";
import { sameFields, useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { openThread } from "@/state/thread-navigation";
import { activityApp, activityLabel, formatActivityTime, outcomeChip, type ActivityRow } from "@/lib/activity";
import { routineLineText } from "@/lib/activity-text";
import { useActivityFocus } from "@/lib/activity-focus";
import { cn } from "@/lib/cn";
import { executionSteps, executionTurns, type ExecutionStep } from "@/lib/execution-records";
import { activeLocale, documentLanguage, t } from "@/lib/i18n";
import { listenLiveFrames } from "@/lib/live-events";
import { fetchTrace, fetchTraces, formatCost, formatDuration, localPeriodRange, runTitle } from "@/lib/usage-trace";
import type { TraceDetail, TraceList, TraceRootSummary } from "../../../shared/usage-trace";
import { traceRootId } from "../../../shared/usage-trace";
import { BotRecordPanel } from "../bot-panel/BotRecordPanel";
import { roundButtonCls } from "../bot-panel/rows";
import { InspectorPanel } from "../InspectorPanel";
import { Select } from "../Select";
import { TraceWaterfall } from "../usage/TraceWaterfall";
import { useTrace } from "../usage/use-trace";

type Target = NonNullable<AppState["executionTarget"]>;
function range() {
  const { to } = localPeriodRange("today");
  const from = new Date(`${to}T12:00:00Z`);
  from.setUTCDate(from.getUTCDate() - 179);
  return { from: from.toISOString().slice(0, 10), to };
}
const stamp = (at: number) => new Date(at).toLocaleTimeString(documentLanguage(activeLocale()), { hour: "2-digit", minute: "2-digit" });
const numbers = (value: number) => value.toLocaleString(documentLanguage(activeLocale()));
const errorText = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);

function RunStatus({ root, detail }: { root: TraceRootSummary; detail?: TraceDetail | null }) {
  const turn = detail?.turns[0];
  const failed = turn?.status === "error";
  const interrupted = turn?.status === "interrupted" || turn?.status === "ended";
  const label = root.running ? t("trace.live") : failed ? t("execution.failed") : interrupted ? t("execution.interrupted")
    : root.errors ? t("trace.groupErrors", { count: root.errors }) : !root.timed ? t("trace.notTimed") : t("execution.completed");
  return <span className={cn("shrink-0 rounded-md px-1.5 py-0.5 text-[12px] leading-4", root.running ? "bg-accent/10 text-accent" : failed || root.errors ? "bg-danger/10 text-danger" : interrupted || !root.timed ? "bg-raised text-ink-secondary" : "bg-success/10 text-success")}>{label}</span>;
}

export function ExecutionPanel({ bot, target, embedded = false }: { bot?: Bot; target?: Target; embedded?: boolean }) {
  const dispatch = useStoreDispatch();
  const locale = activeLocale();
  const [page, setPage] = useState<TraceList | null>(null);
  const [focused, setFocused] = useState<TraceRootSummary | null>(null);
  const [activity, setActivity] = useState<ActivityRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [failedOnly, setFailedOnly] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const generation = useRef(0);
  const initialized = useRef(false);
  const relatedThreads = useRef(new Set<string>());
  const list = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const closeRequested = useRef(false);
  const focus = useActivityFocus(bot?.id ?? "");
  const close = useCallback(() => {
    closeRequested.current = true;
    dispatch({ type: "toggleActivity", open: false });
    dispatch({ type: "toggleInspector", open: false });
  }, [dispatch]);
  useEffect(() => {
    if (embedded) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButton.current?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      event.preventDefault(); close();
    };
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("keydown", key);
      queueMicrotask(() => {
        if (!closeRequested.current || document.querySelector("#execution-panel")) return;
        if (opener?.isConnected && opener !== document.body && opener !== document.documentElement) opener.focus();
        else document.querySelector<HTMLButtonElement>("[data-chathead-pill]")?.focus();
      });
    };
  }, [close, embedded]);
  const load = useCallback(async (offset = 0) => {
    const request = ++generation.current;
    setLoading(true);
    const result = await Promise.allSettled([
      bot ? fetchTraces(range(), offset, bot.id) : Promise.resolve(null),
      bot ? api(`/api/bots/${encodeURIComponent(bot.id)}/activity?limit=300`) as Promise<{ rows: ActivityRow[] }> : Promise.resolve({ rows: [] as ActivityRow[] }),
      target ? fetchTrace(target.id, target.at) : Promise.resolve(null),
    ]);
    if (request !== generation.current) return;
    const [traces, tools, selected] = result;
    setError(result.filter((item) => item.status === "rejected").map((item) => errorText(item.reason)).join(" · ") || null);
    if (traces.status === "fulfilled") {
      const next = traces.value;
      setPage((current) => offset && current && next ? { ...next, roots: [...current.roots, ...next.roots.filter((root) => !current.roots.some((old) => old.id === root.id))] } : next);
    }
    if (tools.status === "fulfilled") setActivity(tools.value.rows);
    if (selected.status === "fulfilled" && selected.value) {
      const selectedRoot = selected.value.root;
      setFocused((current) => !current || current.id === selectedRoot.id ? selectedRoot : current);
    }
    const selectedRoot = selected.status === "fulfilled" ? selected.value?.root : null;
    const canInitialize = target ? Boolean(selectedRoot) : traces.status === "fulfilled" && traces.value !== null;
    if (!initialized.current && canInitialize) {
      setOpen(selectedRoot?.id ?? (traces.status === "fulfilled" ? traces.value?.roots[0]?.id ?? null : null));
      initialized.current = true;
    }
    setLoading(false);
  }, [bot?.id, target?.id, target?.at]);
  useEffect(() => {
    initialized.current = false;
    relatedThreads.current.clear();
    setPage(null); setFocused(null); setActivity([]); setOpen(null); setQuery(""); setFailedOnly(false);
    void load();
    return () => { generation.current++; };
  }, [load]);
  useEffect(() => {
    if (!focus?.turnId) return;
    let current = true;
    setQuery(""); setFailedOnly(false);
    void fetchTrace(traceRootId(focus.threadId, focus.turnId)).then((detail) => {
      if (current) { setFocused(detail.root); setOpen(detail.root.id); }
    }).catch((cause) => { if (current) setError(errorText(cause)); });
    return () => { current = false; };
  }, [focus]);
  const threads = [bot?.threadId, ...(bot?.tasks ?? []).map((task) => task.threadId)].join("\n");
  useEffect(() => {
    const ids = new Set(threads.split("\n"));
    let pending: ReturnType<typeof setTimeout> | undefined;
    const stop = listenLiveFrames({
      onMissedFrames: () => void load(),
      onFrame: (frame) => {
        if (frame.kind !== "runtime" || (!ids.has(frame.event.threadId) && !relatedThreads.current.has(frame.event.threadId)) || pending) return;
        pending = setTimeout(() => { pending = undefined; void load(); }, 400);
      },
    });
    return () => { stop(); if (pending) clearTimeout(pending); };
  }, [threads, load]);
  const updateSnapshot = useCallback((detail: TraceDetail) => {
    for (const turn of executionTurns(detail.turns)) relatedThreads.current.add(turn.threadId);
    setPage((current) => current ? { ...current, roots: current.roots.map((root) => root.id === detail.root.id ? detail.root : root) } : current);
    setFocused((current) => current?.id === detail.root.id ? detail.root : current);
  }, []);
  const roots = useMemo(() => {
    const rows = page?.roots ?? [];
    return focused && !rows.some((root) => root.id === focused.id) ? [focused, ...rows].sort((a, b) => b.startedAt - a.startedAt) : rows;
  }, [page, focused]);
  const groups = useMemo(() => {
    const found = new Map<string, TraceRootSummary[]>();
    const needle = query.trim().toLocaleLowerCase();
    for (const root of roots) {
      if (failedOnly && !root.errors) continue;
      if (needle && !(root.title || t(`trace.source.${root.source}`, { bot: bot?.name ?? root.bots[0]?.name ?? "" })).toLocaleLowerCase().includes(needle)) continue;
      const date = new Date(root.startedAt), today = new Date();
      const sameDay = date.toDateString() === today.toDateString();
      const label = date.toLocaleDateString(documentLanguage(activeLocale()), { month: "long", day: "numeric", ...(date.getFullYear() !== today.getFullYear() ? { year: "numeric" } : {}) });
      const day = sameDay ? `${t("chat.day.today")} · ${label}` : label;
      found.set(day, [...(found.get(day) ?? []), root]);
    }
    return [...found];
  }, [roots, query, failedOnly, bot?.name, locale]);
  useEffect(() => { list.current?.querySelector('[data-execution-focused="true"]')?.scrollIntoView({ block: "nearest" }); }, [focused?.id, groups.length]);
  const reload = <button type="button" onClick={() => { if (!loading) void load(); }} aria-disabled={loading} aria-busy={loading} className={cn(roundButtonCls, loading ? "cursor-wait opacity-50" : "cursor-pointer")} aria-label={t("execution.reload")}><RefreshCw size={16} className={loading ? "animate-spin" : undefined} /></button>;
  const content = <>
    <div className={cn("shrink-0 pb-3", !embedded && "px-4")}>
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-[13px] leading-[18px] text-ink-secondary">{t("execution.subtitle")}</p>
        {embedded && reload}
      </div>
      <label className="flex h-9 items-center gap-2 rounded-[10px] border border-hairline/60 bg-inset px-3 text-ink-secondary focus-within:border-accent/50 focus-within:ring-2 focus-within:ring-accent/30"><Search size={15} aria-hidden /><input type="search" value={query} onChange={(event) => setQuery(event.target.value)} aria-label={t("execution.search")} placeholder={t("execution.search")} className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none" /></label>
      <div className="mt-3 flex gap-2" aria-label={t("execution.filter")}>
        {[false, true].map((failed) => <button key={String(failed)} type="button" aria-pressed={failedOnly === failed} onClick={() => setFailedOnly(failed)} className={cn("h-8 cursor-pointer rounded-[9px] border px-3 text-[13px]", failedOnly === failed ? "border-accent/15 bg-accent/10 text-accent" : "border-hairline/50 text-ink-secondary hover:bg-raised")}>{t(failed ? "execution.failed" : "execution.all")}</button>)}
      </div>
    </div>
    <div ref={list} className={cn("min-w-0", !embedded && "min-h-0 flex-1 overflow-y-auto px-4 pb-7 [scrollbar-gutter:stable]")} aria-busy={loading}>
      {error && <p role="alert" className="mb-3 rounded-[10px] bg-danger/10 p-3 text-[13px] text-danger">{t("execution.error", { error })}</p>}
      {loading && !roots.length && <p role="status" className="flex items-center gap-2 py-6 text-[13px] text-ink-secondary"><Loader2 size={15} className="animate-spin" />{t("activity.panel.loading")}</p>}
      {!loading && !groups.length && !error && <p role="status" className="py-6 text-[13px] leading-relaxed text-ink-secondary">{t(roots.length ? "execution.noMatches" : "execution.empty")}</p>}
      {groups.map(([day, runs]) => <section key={day}>
        <h4 className="bg-app pb-3 pt-3 text-[13px] font-medium text-ink-secondary">{day}</h4>
        <div className="flex flex-col gap-2">{runs.map((root) => <ExecutionCard key={root.id} root={root} bot={bot} activity={activity} open={open === root.id} focused={focused?.id === root.id} onSnapshot={updateSnapshot} onToggle={() => { initialized.current = true; if (open !== root.id) setFocused(root); setOpen(open === root.id ? null : root.id); }} />)}</div>
      </section>)}
      {page?.next !== undefined && <button type="button" aria-disabled={loading} onClick={() => { if (!loading) void load(page.next); }} className={cn("mt-4 h-8 rounded-lg px-3 text-[13px] text-accent hover:bg-raised", loading ? "cursor-wait opacity-50" : "cursor-pointer")}>{t("usage.page.more")}</button>}
      {activity.length > 0 && <details className="mt-5 border-t border-hairline/50 pt-3 text-[12px] text-ink-secondary"><summary className="cursor-pointer py-1">{t("execution.activityHistory")}</summary><p className="py-2 leading-relaxed">{t("execution.activityHistoryHint", { count: activity.length })}</p><ul className="divide-y divide-hairline/40">{activity.map((row, index) => <li key={`${row.threadId}:${row.at}:${index}`}><button type="button" title={row.tool} onClick={() => { if (bot && row.threadId !== bot.threadId && bot.tasks?.some((task) => task.threadId === row.threadId)) dispatch({ type: "switchTask", botId: bot.id, threadId: row.threadId }); }} className="flex w-full cursor-pointer gap-2 rounded-md py-2 text-left hover:bg-raised"><span className="shrink-0 tabular-nums">{formatActivityTime(row.at)}</span><span className="min-w-0 flex-1 break-words">{row.app && <><span className="font-medium">{activityApp(row)}</span><span> · </span></>}{activityLabel(row)}{row.summary && <span className="block break-all text-ink-tertiary">{routineLineText(row.summaryCode, row.summary, row.summaryParams)}</span>}</span><span className="shrink-0">{outcomeChip(row.outcome).text}</span></button></li>)}</ul></details>}
    </div>
  </>;
  if (embedded) return <section id="execution-panel" aria-label={t("execution.title")}>{content}</section>;
  return <BotRecordPanel bot={bot} name={target?.name ?? focused?.bots[0]?.name ?? t("execution.history")} kind="execution" title={t("execution.title")} label={t("execution.title")} icon={ListChecks}
    actions={<>
      {reload}
      <button ref={closeButton} type="button" onClick={close} className={cn(roundButtonCls, "cursor-pointer")} aria-label={t("execution.close")}><X size={16} /></button>
    </>}>
    {content}
  </BotRecordPanel>;
}

function ExecutionCard({ root, bot, activity, open, focused, onToggle, onSnapshot }: { root: TraceRootSummary; bot?: Bot; activity: ActivityRow[]; open: boolean; focused: boolean; onToggle(): void; onSnapshot(detail: TraceDetail): void }) {
  const bots = useStoreSelector(state => state.bots);
  const title = runTitle(root, bots);
  const [detail, setDetail] = useState<TraceDetail | null>(null);
  const loaded = useCallback((next: TraceDetail) => { setDetail(next); onSnapshot(next); }, [onSnapshot]);
  return <article className={cn("min-w-0 overflow-hidden rounded-[12px] border border-hairline/50 bg-app", focused && "ring-1 ring-inset ring-accent/30")} data-execution-focused={focused}>
    <button type="button" aria-expanded={open} onClick={onToggle} className="w-full cursor-pointer px-3 py-2 text-left hover:bg-raised/40">
      <span className="flex items-center gap-2"><span title={title} className="min-w-0 flex-1 truncate text-[14px] font-medium leading-5 text-ink">{title}</span><RunStatus root={root} detail={detail} /><time className="shrink-0 text-[12px] tabular-nums text-ink-secondary">{stamp(root.startedAt)}</time>{open ? <ChevronDown size={14} className="shrink-0 text-ink-secondary" /> : <ChevronRight size={14} className="shrink-0 text-ink-secondary" />}</span>
      <RunMeta root={root} />
    </button>
    {open && <ExecutionDetail root={root} bot={bot} activity={activity} onLoaded={loaded} />}
  </article>;
}

function RunMeta({ root }: { root: TraceRootSummary }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!root.running || !root.timed) return;
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [root.running, root.timed]);
  const partial = root.usageStatus !== "complete";
  const tokens = partial && !root.tokens ? "—" : `${numbers(root.tokens)}${partial ? "*" : ""}`;
  return <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] leading-[18px] tabular-nums text-ink-secondary" title={partial ? t("trace.partialHint") : undefined}>
    <span>{root.timed ? formatDuration(root.running ? Math.max(root.durationMs, now - root.startedAt) : root.durationMs) : "—"}</span><span aria-hidden>·</span><span>{t("execution.tokens", { count: tokens })}</span><span aria-hidden>·</span><span>{root.costUsd === null ? "—" : t("execution.estimate", { cost: formatCost(root.costUsd) })}</span>
  </span>;
}

function ExecutionDetail({ root, bot, activity, onLoaded }: { root: TraceRootSummary; bot?: Bot; activity: ActivityRow[]; onLoaded(detail: TraceDetail): void }) {
  const state = useStoreSelector(state => ({ bots: state.bots, groups: state.groups, selectedId: state.selectedId, config: state.config }), sameFields);
  const dispatch = useStoreDispatch();
  const locale = activeLocale();
  const { detail, error, now } = useTrace(root.id, root.startedAt, `${root.endedAt}:${root.errors}:${root.tokens}:${root.running}`);
  const [technical, setTechnical] = useState(false);
  useEffect(() => { if (detail) onLoaded(detail); }, [detail, onLoaded]);
  const steps = useMemo(() => detail ? executionSteps(detail, activity) : [], [detail, activity, locale]);
  const first = detail?.turns[0];
  const owner = first && [...state.bots, ...state.groups].find((entry) => entry.threadId === first.threadId || entry.tasks?.some((task) => task.threadId === first.threadId));
  const localRequest = bot?.threadId === first?.threadId ? bot?.messages.find((message) => message.turnId === first?.turnId && message.requestMessageId)?.requestMessageId : undefined;
  const messageId = detail?.requestMessageId ?? localRequest;
  const locate = () => {
    if (!first || !owner || !messageId) return;
    if (owner.id !== state.selectedId || owner.threadId !== first.threadId) openThread(dispatch, { botId: first.botId, threadId: first.threadId }, state, false);
    dispatch({ type: "focusMessage", threadId: first.threadId, messageId });
  };
  return <div className="px-3 pb-3">
    {error && <p role="alert" className="py-3 text-[13px] text-danger">{t("execution.error", { error })}</p>}
    {!detail && !error && <p role="status" className="flex items-center gap-2 py-4 text-[13px] text-ink-secondary"><Loader2 size={14} className="animate-spin" />{t("trace.loading")}</p>}
    {detail && <>
      <ol aria-label={t("execution.steps")} className="mb-3">{steps.map((step) => <Step key={step.id} step={step} />)}</ol>
      <details onToggle={(event) => setTechnical(event.currentTarget.open)} className="rounded-[10px] border border-hairline/50 bg-raised/20">
        <summary className="cursor-pointer px-3 py-2.5 text-[13px] text-ink"><span className="font-medium">{t("execution.technical")}</span><span className="mt-0.5 block pl-4 text-[12px] text-ink-secondary">{t("execution.technicalHint")}</span></summary>
        {technical && <Technical detail={detail} bot={bot} now={now} />}
      </details>
      <button type="button" onClick={locate} disabled={!owner || !messageId} title={!owner || !messageId ? t("execution.messageUnavailable") : undefined} className="mt-3 flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-1 text-[13px] text-accent hover:bg-raised disabled:cursor-default disabled:text-ink-tertiary"><MessageCircle size={15} />{t("execution.locate")}</button>
    </>}
  </div>;
}

function Step({ step }: { step: ExecutionStep }) {
  const chip = step.outcome === "interrupted" ? { text: t("execution.interrupted"), tone: "warn" } : step.outcome === "ran" ? { text: t("execution.completed"), tone: "ok" } : outcomeChip(step.outcome);
  const failed = step.outcome === "failed" || step.outcome === "denied";
  const running = step.outcome === "running";
  const Icon = step.icon === "terminal" ? SquareTerminal : step.icon === "files" ? FileText : Wrench;
  const Status = failed ? XCircle : running ? Loader2 : step.outcome === "waiting" ? Hourglass : CheckCircle2;
  return <li className="group relative flex gap-3 pb-3 last:pb-0">
    <span className="absolute bottom-0 left-[13px] top-7 w-px bg-hairline/60 group-last:hidden" aria-hidden />
    <span className="relative z-[1] mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-raised text-ink-secondary"><Icon size={14} /></span>
    <div className="min-w-0 flex-1 pt-1"><div className="flex flex-wrap items-start gap-x-2 gap-y-1"><span className="min-w-0 flex-1 break-words text-[13px] leading-[18px] text-ink">{step.label}</span><span className={cn("flex items-center gap-1 text-[12px]", failed ? "text-danger" : running || step.outcome === "waiting" ? "text-accent" : step.outcome === "interrupted" ? "text-ink-secondary" : "text-success")}><Status size={13} className={running ? "animate-spin" : undefined} />{step.approved && step.outcome !== "allowed" ? `${t("execution.approved")} · ` : ""}{chip.text}</span></div>
      {step.detail && !step.label.toLocaleLowerCase().includes(step.detail.trim().toLocaleLowerCase()) && <p className="mt-1 break-words font-mono text-[12px] leading-[18px] text-ink-secondary">{step.detail}</p>}
      {step.error && <p className="mt-2 break-words rounded-lg bg-danger/10 px-2.5 py-2 text-[12px] leading-[18px] text-danger">{step.error}</p>}
    </div>
  </li>;
}

function Technical({ detail, bot, now }: { detail: TraceDetail; bot?: Bot; now: number }) {
  const turns = useMemo(() => executionTurns(detail.turns), [detail]);
  const [selected, setSelected] = useState(turns[0]?.id);
  const participantId = useId();
  const turn = turns.find((entry) => entry.id === selected) ?? turns[0];
  return <div className="min-w-0 border-t border-hairline/40">
    {turns.length > 1 && <div className="mx-3 mt-3 flex items-center gap-2 text-[12px] text-ink-secondary">
      <label htmlFor={participantId}>{t("execution.participant")}</label>
      <Select id={participantId} size="sm" className="min-w-0 flex-1" value={turn?.id} onChange={(event) => setSelected(event.currentTarget.value)}>
        {turns.map((entry) => <option key={entry.id} value={entry.id}>{entry.botName} · {stamp(entry.startedAt)}</option>)}
      </Select>
    </div>}
    {turn && <InspectorPanel key={turn.threadId} embedded bot={bot} threadId={turn.threadId} scope={{ turnId: turn.turnId, from: turn.startedAt, to: turn.endedAt, timed: turn.timed }} />}
    <details className="mx-3 mb-3 border-t border-hairline/40 pt-2"><summary className="cursor-pointer py-1 text-[12px] text-ink-secondary">{t("execution.usageDetails")}</summary><div className="mt-2 overflow-x-auto"><div className="min-w-[640px]"><TraceWaterfall detail={detail} now={now} /></div></div></details>
  </div>;
}
