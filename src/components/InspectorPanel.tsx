import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Bug, ChevronDown, ChevronRight, RefreshCw, X } from "lucide-react";
import { useStore, visibleMessages, type Bot } from "@/state/store";
import { cn } from "@/lib/cn";
import { BotRecordPanel } from "./bot-panel/BotRecordPanel";
import { Card, roundButtonCls } from "./bot-panel/rows";
import { formatTime, toRows, type InspectorPage, type InspectorRow } from "@/lib/inspector";
import { listenLiveFrames } from "@/lib/live-events";
import type { RuntimeEvent } from "../../shared/runtime-events";
import { RunLog } from "./RunLog";
import { timelineEvents } from "@/lib/taskTimeline";
import { activeLocale, t } from "@/lib/i18n";
import { capital } from "@/lib/automations";
import type { LocaleKey } from "@/locales";
import { appendInspectorRuntime, mergeInspectorSnapshot, INSPECTOR_WINDOW_LIMIT } from "@/lib/inspector-window";
import { serverFetch } from "@/lib/relay-server";
import { executionEntries, type ExecutionScope } from "@/lib/execution-records";

const tabLabel = (key: LocaleKey) => (activeLocale() === "en" ? t(key) : capital(t(key)));

type Lens = "run" | "events" | "raw";

/**
 * Disk persistence can lag behind live delivery, even for equal-time events.
 * Native expansion resets on a loaded snapshot: its positional keys are not identities.
 */
export function InspectorPanel({ bot, threadId: requestedThreadId, scope, embedded = false }: { bot?: Bot; threadId?: string; scope?: ExecutionScope; embedded?: boolean }) {
  const { dispatch } = useStore();
  const threadId = requestedThreadId ?? bot?.threadId ?? "";
  const [lens, setLens] = useState<Lens>(embedded ? "events" : "run");
  const [wholeThread, setWholeThread] = useState(false);
  const activity = useMemo(() => bot ? timelineEvents(visibleMessages(bot), bot) : [], [bot]);
  const [page, setPage] = useState<InspectorPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const listRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const loadAbort = useRef<AbortController | null>(null);
  const managedRefresh = useRef<() => void>(() => {});

  const load = useCallback(async () => {
    loadAbort.current?.abort();
    const controller = new AbortController();
    loadAbort.current = controller;
    try {
      const res = await serverFetch(`/api/threads/${threadId}/events?limit=${INSPECTOR_WINDOW_LIMIT}`, { signal: controller.signal });
      if (!res.ok) throw new Error(`${res.status}`);
      // SAFETY: the same-version harness's typed inspector endpoint; malformed transport data is handled by catch.
      const next = (await res.json()) as InspectorPage;
      if (controller.signal.aborted) return;
      setPage((previous) => mergeInspectorSnapshot(previous, next));
      setExpanded((previous) => new Set([...previous].filter((key) => key.startsWith("runtime:"))));
      setError(null);
    } catch (e) {
      if (controller.signal.aborted) return;
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (loadAbort.current === controller) loadAbort.current = null;
    }
  }, [threadId]);

  useEffect(() => {
    setPage(null);
    setExpanded(new Set());
    stickToBottom.current = true;
    return () => loadAbort.current?.abort();
  }, [load]);

  useEffect(() => {
    let alive = true;
    let settle: ReturnType<typeof setTimeout> | null = null;
    let refreshGeneration = 0;
    let refreshing = false;
    const pendingRuntime: RuntimeEvent[] = [];
    let batch: RuntimeEvent[] = [];
    let batchTimer: ReturnType<typeof setTimeout> | null = null;

    const flushBatch = () => {
      if (batchTimer) clearTimeout(batchTimer);
      batchTimer = null;
      const events = batch;
      batch = [];
      if (events.length) setPage((prev) => appendInspectorRuntime(prev, events));
    };
    const appendRuntime = (runtime: RuntimeEvent) => {
      batch.push(runtime);
      if (batch.length >= INSPECTOR_WINDOW_LIMIT) flushBatch();
      else batchTimer ??= setTimeout(flushBatch, 16);
    };

    const flushPendingRuntime = () => {
      for (const runtime of pendingRuntime.splice(0)) appendRuntime(runtime);
    };

    const refresh = async () => {
      flushBatch();
      const generation = ++refreshGeneration;
      refreshing = true;
      await load();
      // A later refresh aborts the earlier fetch, and only its completion owns the buffered live tail.
      if (!alive || generation !== refreshGeneration) return;
      refreshing = false;
      flushPendingRuntime();
    };
    const requestRefresh = () => void refresh();
    managedRefresh.current = requestRefresh;

    const stopLive = listenLiveFrames({
      onMissedFrames: requestRefresh,
      onFrame: (frame) => {
        if (frame.kind !== "runtime") return;
        const runtime = frame.event;
        if (runtime.threadId !== threadId) return;
        if (refreshing) pendingRuntime.push(runtime);
        else appendRuntime(runtime);
        if (runtime.type === "turn.completed" || runtime.type === "runtime.error") {
          if (settle) clearTimeout(settle);
          settle = setTimeout(requestRefresh, 400);
        }
      },
    });
    requestRefresh();
    return () => {
      alive = false;
      if (managedRefresh.current === requestRefresh) managedRefresh.current = () => {};
      stopLive();
      if (settle) clearTimeout(settle);
      if (batchTimer) clearTimeout(batchTimer);
      batch = [];
    };
  }, [threadId, load]);

  const entries = useMemo(
    () => (page ? (scope && !wholeThread ? executionEntries(page.entries, scope) : page.entries).filter((e) => (lens === "raw" ? e.kind === "native" : e.kind === "runtime")) : []),
    [page, lens, scope, wholeThread],
  );
  const rows = useMemo(() => toRows(entries), [entries]);

  useEffect(() => {
    const retained = new Set(["runtime", "native"].flatMap((kind) =>
      toRows(page?.entries.filter((entry) => entry.kind === kind) ?? []).map((row) => `${row.kind}:${row.key}`)));
    setExpanded((previous) => {
      const next = new Set([...previous].filter((key) => retained.has(key)));
      return next.size === previous.size ? previous : next;
    });
  }, [page]);

  useEffect(() => {
    const el = listRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [page, rows.length, lens]);
  const onScroll = () => {
    const el = listRef.current;
    if (!el) return;
    stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
  };

  const toggle = (key: string) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const shown = entries.length;
  const total = lens === "raw" ? (page?.total.native ?? 0) : (page?.total.runtime ?? 0);

  const content = <>
      {embedded && <div className="flex flex-wrap items-center justify-between gap-2 px-4 pb-3 text-[12px] text-ink-secondary">
        <label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={wholeThread} onChange={(event) => setWholeThread(event.target.checked)} />{t("execution.wholeThread")}</label>
        <button type="button" onClick={() => managedRefresh.current()} className="flex size-8 cursor-pointer items-center justify-center rounded-lg hover:bg-raised" aria-label={t("inspector.reload")}><RefreshCw size={14} /></button>
        <p className="w-full">{t("execution.recentTechnical", { count: INSPECTOR_WINDOW_LIMIT })}</p>
      </div>}
      <div className="shrink-0 px-4 pb-3">
        <div role="tablist" aria-label={t(embedded ? "execution.views" : "inspector.views")} className="mx-auto flex w-fit max-w-full gap-0.5 rounded-full bg-ink/[0.05] p-[3px]" onKeyDown={(event) => {
          const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
          const current = tabs.indexOf(document.activeElement as HTMLButtonElement);
          const next = event.key === "ArrowRight" ? (current + 1) % tabs.length
            : event.key === "ArrowLeft" ? (current + tabs.length - 1) % tabs.length
              : event.key === "Home" ? 0 : event.key === "End" ? tabs.length - 1 : -1;
          if (next < 0) return;
          event.preventDefault();
          tabs[next].focus();
          tabs[next].click();
        }}>
          {(["run", "events", "raw"] as const).filter((l) => !embedded || l !== "run").map((l) => (
            <button
              key={l}
              type="button"
              role="tab"
              id={`inspector-tab-${l}`}
              aria-selected={lens === l}
              aria-controls={`inspector-panel-${l}`}
              tabIndex={lens === l ? 0 : -1}
              onClick={() => setLens(l)}
              className={cn(
                "h-[26px] min-w-0 truncate rounded-full px-3 text-[13px] leading-[18px] transition-colors",
                activeLocale() === "en" && "capitalize",
                lens === l ? "bg-ink/[0.1] font-medium text-ink" : "text-ink-secondary hover:text-ink",
              )}
            >
              {tabLabel(l === "run" ? "inspector.run.title" : l === "events" ? "inspector.tab.events" : "inspector.tab.raw")}
            </button>
          ))}
        </div>
        {lens !== "run" && !embedded && <p className="mx-3.5 mt-3 text-[12px] text-ink-secondary">
          {page ? (shown < total ? t("inspector.entries.lastOf", { shown, total }) : t("inspector.entries.count", { count: shown })) : t("inspector.entries.loading")}
        </p>}
      </div>

      <div role="tabpanel" id={`inspector-panel-${lens}`} aria-labelledby={`inspector-tab-${lens}`} tabIndex={0} className="flex min-h-0 flex-1 flex-col outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60">
      {lens === "run" ? <RunLog key={threadId} events={activity} /> : <div ref={listRef} onScroll={onScroll} className="min-h-0 flex-1 overflow-y-auto px-4 pb-7 font-mono text-[12px] [scrollbar-gutter:stable]">
        {error && <Card><p role="alert" className="px-3.5 py-4 text-danger">{t("inspector.loadFailed", { error })}</p></Card>}
        {!page && !error && <Card><p role="status" className="px-3.5 py-5 text-ink-secondary">{t("inspector.entries.loading")}</p></Card>}
        {page && rows.length === 0 && !error && (
          <Card><p role="status" className="px-3.5 py-5 leading-relaxed text-ink-secondary">
            {t(lens === "raw" ? "inspector.emptyRaw" : "inspector.emptyEvents")}
          </p></Card>
        )}
        {rows.length > 0 && <Card>{rows.map((row) => (
          <Row key={row.key} row={row} open={expanded.has(`${row.kind}:${row.key}`)} onToggle={() => toggle(`${row.kind}:${row.key}`)} />
        ))}</Card>}
      </div>}
      </div>
    </>;
  if (embedded) return <div className="flex max-h-[460px] min-h-0 flex-col pt-3" data-execution-technical>{content}</div>;
  return <BotRecordPanel bot={bot} kind="inspector" title={t("inspector.title")} label={t("inspector.title")} icon={Bug}
    actions={<>
      {lens !== "run" && <button type="button" onClick={() => managedRefresh.current()} className={roundButtonCls} title={t("inspector.reload")} aria-label={t("inspector.reload")}><RefreshCw size={16} /></button>}
      <button type="button" onClick={() => dispatch({ type: "toggleInspector", open: false })} aria-label={t("inspector.close")} title={t("inspector.close")} className={roundButtonCls}><X size={16} /></button>
    </>}>{content}</BotRecordPanel>;
}

function Row({ row, open, onToggle }: { row: InspectorRow; open: boolean; onToggle: () => void }) {
  return (
    <div
      className={cn(
        "min-w-0",
        row.tone === "boundary" && "bg-ink/[0.03]",
        row.tone === "error" && "bg-danger/10",
      )}
    >
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex min-h-[46px] w-full items-center gap-2 px-3.5 py-3 text-left hover:bg-ink/[0.04]">
        <span className="mt-[1px] shrink-0 text-ink-secondary">{open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}</span>
        <span className="shrink-0 tabular-nums text-ink-secondary">{formatTime(row.at)}</span>
        <span
          className={cn(
            "shrink-0 rounded-full px-1.5 py-0.5 text-[11px]",
            row.kind === "native" ? "bg-accent/15 text-accent" : row.tone === "error" ? "bg-danger/20 text-danger" : "bg-inset text-ink-secondary",
          )}
        >
          {row.tag}
          {row.count > 1 ? ` ×${row.count}` : ""}
        </span>
        <span className={cn("min-w-0 flex-1 truncate", row.tone === "error" ? "text-danger" : "text-ink")}>{row.summary}</span>
      </button>
      {open && (
        <pre className="max-h-[50vh] overflow-auto whitespace-pre-wrap break-all border-t border-ink/[0.05] bg-ink/[0.03] px-3.5 py-3 text-[11px] leading-relaxed text-ink">
          {JSON.stringify(row.data, null, 2)}
        </pre>
      )}
    </div>
  );
}
