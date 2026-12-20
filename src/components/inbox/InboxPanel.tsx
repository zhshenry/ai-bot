
import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { RoutineFailureActions } from "../routines/RoutineFailureActions";
import { useBotsApartFromTurns } from "@/state/apart-from-turns";
import { routineRunText } from "@/lib/routine-display";
import { usePendingFailures } from "./pending-failures";
import { ChevronDown, CircleCheck, Inbox, Maximize2, Minimize2, Search, X } from "lucide-react";
import type { InboxRow } from "../../../shared/inbox";
import { cn } from "@/lib/cn";

import { t } from "@/lib/i18n";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";
import { closeInbox, markAllInboxRead, readInboxLine, readInboxRow, useInboxMarkingAll, useInboxPanel, useInboxView, widenInbox } from "@/state/inbox";
import { pendingApproval } from "@/state/approval-reminders";
import { NeedsYouLine } from "../TeamOwner";
import { sameJson } from "@/state/same-json";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { useActiveLocale } from "@/lib/use-active-locale";
import { InboxArchive, inboxOpenThread } from "./InboxActive";
import { attentionUnpinAction } from "../SidebarBotActivity";
import { RoutineUpgradeNotice, useRoutineUpgrade } from "../routines/RoutineUpgradeNotice";
import { InboxReading } from "./InboxReading";
import { InboxRowItem } from "./InboxRow";
import { PinnedThreads, pinnedThreadRows } from "./PinnedThreads";
import { matchesSearch } from "./inbox-answer";
import { listedRows, inboxFixes, inboxCount } from "./inbox-view";
import { useTeamPeople } from "@/state/team-people";
import { useInboxActions, useInboxJump } from "./use-inbox-actions";
import { roundButtonCls } from "../bot-panel/rows";
import { InboxThreadReading } from "./InboxThreadReading";
import type { QuestionDraft } from "./InboxQuestionAnswer";

export interface InboxScope {
  query: string;
  matches: (botId?: string) => boolean;
  routineIds: Set<string>;
}

export const InboxPanel = memo(function InboxPanel({ center }: { center?: InboxScope }) {
  const view = useInboxView();
  const dispatch = useStoreDispatch();
  useActiveLocale();
  const quick = useInboxPanel();
  const [selected, select] = useState<string | null>(null);
  const panel = center ? { reading: selected, readingThread: undefined, wide: false } : quick;
  const read = center ? select : readInboxLine;
  const markingAll = useInboxMarkingAll();
  const [error, setError] = useState("");
  const [drafts] = useState(() => new Map<string, QuestionDraft>());
  const team = useTeamPeople();
  const phone = useMediaQuery(PHONE_LAYOUT);

  const { run } = useInboxActions(view), jump = useInboxJump();
  const [now, setNow] = useState(() => Date.now());
  const [search, setQuery] = useState("");
  const query = center?.query ?? search;
  const [showDone, setShowDone] = useState(false);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    if (panel.reading || panel.readingThread) read(null);
    else closeInbox();
  };
  const reading = panel.reading ? view?.rows.find((row) => row.id === panel.reading) : undefined;
  const open = (row: InboxRow) => {
    setError("");
    readInboxRow(row);
    read(row.id);
  };
  const markAll = async () => {
    setError("");
    if (!await markAllInboxRead(news.map(row => row.id))) setError(t("inbox.history.unavailable"));
  };
  const listed = listedRows(view);
  const matches = (row: InboxRow) => (!center || center.matches(row.from.botId ?? row.origin?.botId ?? row.via?.botId)) && matchesSearch(row, query);
  const rows = listed.filter(matches);
  const asks = rows.filter(row => row.tab === "needs-you");
  const approvals = asks.filter(pendingApproval);
  const others = asks.filter(row => !pendingApproval(row));
  const bots = useBotsApartFromTurns();
  const failures = usePendingFailures().filter(run => (!center || center.matches(run.botId)) &&
    (!query || [run.routineName, run.error, bots.find(bot => bot.id === run.botId)?.name].join(" ").toLowerCase().includes(query.toLowerCase())));
  const noticeFor = (row: InboxRow, threadId: string | undefined, botId: string) =>
    row.kind === "notice" && threadId && row.origin?.threadId === threadId && row.origin.botId === botId;
  const news = rows.filter(row => row.tab === "info" && !failures.some(run => noticeFor(row, run.threadId, run.botId)));
  const failure = failures.find(run => panel.reading === "failure:" + run.id);
  const done = (view?.rows ?? []).filter(row => (row.tab === "done" || (row.tab === "info" && !row.unread)) && matches(row)).sort((a, b) => b.at - a.at);
  const ordered = [...approvals, ...others, ...news];
  const at = ordered.findIndex(row => row.id === panel.reading);
  const step = (by: -1 | 1) => {
    const row = ordered[at + by];
    if (row) open(row);
  };
  const previous = useRef<InboxRow | undefined>(undefined);
  useEffect(() => {
    const prior = previous.current;
    previous.current = reading;
    if (!prior || prior.id !== panel.reading || !view) return;
    if (prior.tab === "needs-you" && reading?.tab !== "needs-you") {
      drafts.delete(prior.id);
      if (!reading || reading.card?.expired) setError(t("inbox.resolvedElsewhere"));
      read(null);
    } else if (prior.tab === "info" && reading?.tab === "done" && prior.kind !== "result") {
      read(null);
    }
  }, [reading, panel.reading, view, drafts, read]);
  const fixes = query.trim() ? [] : inboxFixes(team?.needsYou, view).filter(fix => !center ||
    ("botIds" in fix ? fix.botIds.some(center.matches) : center.matches(fix.botId)));
  const upgrade = useRoutineUpgrade();
  const outstanding = center ? upgrade.outstanding.filter(task => center.routineIds.has(task.id)) : upgrade.outstanding;
  const showUpgrade = center ? outstanding.length > 0 : upgrade.visible;
  const pending = asks.length + fixes.length + failures.length;
  const count = inboxCount(view, team?.needsYou) + upgrade.count + failures.length;
  const item = (row: InboxRow) => <InboxRowItem key={row.id} row={row} selected={!!center && reading?.id === row.id} now={now} onOpen={open} onAction={run} />;

  const pinnedRows = useStoreSelector((state) => pinnedThreadRows(state.bots, state.groups, state.pendingQueued), sameJson);
  const pinnedThreads = useMemo(() => new Set(pinnedRows.map((row) => row.task.threadId)), [pinnedRows]);
  const openThread = useStoreSelector((state) => inboxOpenThread(state), sameJson);
  const detail = failure ? <article className="space-y-4 overflow-y-auto p-5" data-task-failure={failure.id}>
    <header className="flex items-center justify-between"><strong>{failure.routineName}</strong>
      <button type="button" aria-label={t("inbox.action.back")} onClick={() => read(null)} className={roundButtonCls}><X size={16} /></button>
    </header>
    <p className="whitespace-pre-wrap break-words text-[13px] text-danger">{routineRunText(failure, "error")}</p>
    <RoutineFailureActions key={failure.id} runId={failure.id} botId={failure.botId} />
    <button type="button" className="text-[13px] text-ink-secondary hover:text-ink" onClick={() => {
      dispatch({ type: "markRoutineRunSeen", runId: failure.id });
      read(null);
    }}>{t("common.done")}</button>
  </article> : reading && view && <InboxReading key={reading.id} drafts={drafts} view={view} row={reading} now={now}
    onBack={() => read(null)} position={at >= 0 ? { index: at, count: rows.length } : null} onStep={step} />;
  const body = (
    <>
      {!center && <div className="flex h-[58px] border-b border-hairline/40 shrink-0 items-start gap-2.5 px-[13px] pt-[13px]">
        <div data-inbox-tab-chip className="flex h-[34px] min-w-0 flex-1 items-center gap-2 ps-1 text-[14px]">
          <Inbox size={16} aria-hidden="true" className="shrink-0 text-ink-secondary" />
          <span className="min-w-0 truncate font-medium text-ink">{t("inbox.panel.title")}</span>
          {count > 0 && <span data-inbox-tab-count className="shrink-0 tabular-nums text-ink-tertiary">{count}</span>}
        </div>
        {!phone && (
          <button type="button" onClick={() => widenInbox(!panel.wide)} aria-pressed={Boolean(panel.wide)} aria-label={t(panel.wide ? "inbox.action.narrow" : "inbox.action.widen")}
            title={t(panel.wide ? "inbox.action.narrow" : "inbox.action.widen")} className={roundButtonCls}>
            {panel.wide ? <Minimize2 size={15} aria-hidden="true" /> : <Maximize2 size={15} aria-hidden="true" />}
          </button>
        )}
        <button type="button" onClick={closeInbox} aria-label={t("inbox.action.closePanel")} title={t("inbox.action.closePanel")} className={roundButtonCls}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>}
      {error && <p role="alert" className="px-3.5 pb-2 text-[12px] text-danger">{error}</p>}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {panel.readingThread ? <InboxThreadReading key={panel.readingThread.threadId} target={panel.readingThread} /> : !center && detail ? detail : (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
              {!center && (listed.length + done.length > 5 || query) && <label className="mx-[13px] my-2.5 flex h-8 items-center gap-2 rounded-lg bg-ink/[0.045] px-2.5 ring-[0.5px] ring-ink/[0.12] focus-within:ring-ink/30">
                <Search size={14} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
                <input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setShowDone(Boolean(event.target.value.trim())); }} placeholder={t("inbox.search")} aria-label={t("inbox.search")}
                  className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-tertiary [&::-webkit-search-cancel-button]:hidden" />
              </label>}
              <div role="list" data-inbox-list aria-label={t("inbox.panel.title")} className="px-4 pb-2">
                {!query.trim() && showUpgrade && <RoutineUpgradeNotice {...upgrade} count={outstanding.length} outstanding={outstanding} />}
                {!rows.length && !pending && (query.trim() ? !done.length : !showUpgrade) && (
                  <div data-inbox-empty className="mx-auto flex max-w-[16rem] flex-col items-center px-4 py-10 text-center">
                    <CircleCheck size={28} aria-hidden="true" className="text-ink-secondary" />
                    <p className="mt-3 text-[15px] font-medium">{t(query.trim() ? "inbox.noMatch" : "inbox.empty")}</p>
                    {!query.trim() && <p className="mt-1 text-[13px] text-ink-secondary">{t("inbox.emptyHint")}</p>}
                  </div>
                )}
                {pending > 0 && <section data-inbox-requests>
                  <h3 className="pb-1 pt-4 text-[13px] font-medium text-ink-secondary">{t("inbox.waitsOnYou")}　{pending}</h3>
                  {approvals.length > 0 && <div data-inbox-approvals>{approvals.map(item)}</div>}
                  {others.map(item)}
                  {failures.map(failed => {
                    const id = "failure:" + failed.id;
                    const bot = bots.find(bot => bot.id === failed.botId);
                    const row: InboxRow = { id, tab: "needs-you", kind: "notice", unread: false,
                      from: { botId: failed.botId, name: bot?.name ?? t("routines.unavailableBot") },
                      at: failed.finishedAt ?? failed.createdAt, text: failed.routineName + "\n" + routineRunText(failed, "error") };
                    return <InboxRowItem key={id} row={row} now={now} failure selected={failure?.id === failed.id} onAction={run}
                      onOpen={() => {
                        const notice = rows.find(entry => noticeFor(entry, failed.threadId, failed.botId));
                        if (notice) readInboxRow(notice);
                        read(id);
                      }} />;
                  })}
                  {fixes.length > 0 && <div data-inbox-fixes>{fixes.map(fix => <NeedsYouLine key={fix.kind + fix.id} item={fix} onOpened={closeInbox} />)}</div>}
                </section>}
                {news.length > 0 && <section data-inbox-news className="mt-2 border-t border-hairline/50 pt-4 first:mt-0 first:border-none">
                  <div className="flex items-center justify-between pb-1 text-[13px]">
                    <h3 className="font-medium text-ink-secondary">{t("inbox.news")}　{news.length}</h3>
                    {!query.trim() && <button type="button" data-inbox-mark-all disabled={markingAll} onClick={() => void markAll()} className="text-accent-text hover:underline disabled:opacity-50">{t("inbox.markAllRead")}</button>}
                  </div>
                  {news.map(item)}
                </section>}
                {done.length > 0 && <section data-inbox-done className="mt-2 border-t border-hairline/50">
                  <button type="button" data-inbox-done-toggle aria-expanded={showDone} onClick={() => setShowDone(!showDone)}
                    className="flex w-full items-center gap-2 py-4 text-[14px] font-medium hover:text-accent-text">
                    <CircleCheck size={16} aria-hidden="true" className="text-ink-secondary" />{t("inbox.handled")}
                    <span className="tabular-nums text-ink-secondary">{done.length}</span>
                    <ChevronDown size={16} aria-hidden="true" className={cn("ms-auto text-ink-secondary", showDone && "rotate-180")} />
                  </button>
                  {(showDone || (center && !!query.trim())) && done.map(item)}
                </section>}
              </div>
              {!center && !query.trim() && <>
                <PinnedThreads rows={pinnedRows} now={now} current={openThread} onOpen={jump} onUnpin={(row) => dispatch(attentionUnpinAction(row))} />
                <InboxArchive view={view} current={openThread} exclude={pinnedThreads} now={now} />
              </>}
            </div>
          </>
        )}
      </div>
    </>
  );
  if (center) return (
    <div className="relative flex min-w-0 flex-1" data-task-inbox="" onKeyDown={event => {
      if (event.key === "Escape" && detail && !event.defaultPrevented) { event.preventDefault(); read(null); }
    }}>
      <div className="flex min-w-0 flex-1 flex-col">{view ? body : <p className="p-6 text-ink-secondary" role="status">{t("tasks.loading")}</p>}</div>
      {detail && <aside data-task-detail="" className="task-detail">{detail}</aside>}
    </div>
  );
  if (phone) {
    return createPortal(
      <div className="fixed inset-0 z-50 flex flex-col justify-end bg-black/40" onMouseDown={(event) => { if (event.target === event.currentTarget) closeInbox(); }}>
        <section role="dialog" aria-modal="true" aria-label={t("inbox.panel.title")} data-inbox-panel="sheet" onKeyDown={onKeyDown}
          className="animate-pop-in motion-reduce:animate-none flex max-h-[85dvh] min-h-[50dvh] flex-col overflow-hidden rounded-t-2xl border-t border-hairline/50 bg-panel pb-[env(safe-area-inset-bottom)]">
          {body}
        </section>
      </div>,
      document.body,
    );
  }
  return (
    <aside aria-label={t("inbox.panel.title")} data-inbox-panel="side" data-look="inbox" data-wide={panel.wide ? "" : undefined} onKeyDown={onKeyDown}
      className={cn("animate-panel-in motion-reduce:animate-none flex h-full max-w-full shrink-0 flex-col max-md:absolute max-md:inset-y-0 max-md:right-0 max-md:z-30",
        "border-l-[0.5px] border-ink/[0.06] bg-app",
        panel.wide ? "w-[min(560px,60vw)]" : "w-[320px] min-[1101px]:w-[344px]")}>
      {body}
    </aside>
  );
});
