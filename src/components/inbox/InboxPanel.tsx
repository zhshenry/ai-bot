
import { memo, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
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

export const InboxPanel = memo(function InboxPanel() {
  const view = useInboxView();
  const dispatch = useStoreDispatch();
  useActiveLocale();
  const panel = useInboxPanel();
  const markingAll = useInboxMarkingAll();
  const [error, setError] = useState("");
  const [drafts] = useState(() => new Map<string, QuestionDraft>());
  const team = useTeamPeople();
  const phone = useMediaQuery(PHONE_LAYOUT);

  const { run } = useInboxActions(view), jump = useInboxJump();
  const [now, setNow] = useState(() => Date.now());
  const [query, setQuery] = useState("");
  const [showDone, setShowDone] = useState(false);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    if (panel.reading || panel.readingThread) readInboxLine(null);
    else closeInbox();
  };
  const reading = panel.reading ? view?.rows.find((row) => row.id === panel.reading) : undefined;
  const open = (row: InboxRow) => {
    setError("");
    readInboxRow(row);
    readInboxLine(row.id);
  };
  const markAll = async () => {
    setError("");
    if (!await markAllInboxRead()) setError(t("inbox.history.unavailable"));
  };
  const listed = listedRows(view);
  const rows = listed.filter(row => matchesSearch(row, query));
  const asks = rows.filter(row => row.tab === "needs-you");
  const approvals = asks.filter(pendingApproval);
  const others = asks.filter(row => !pendingApproval(row));
  const news = rows.filter(row => row.tab === "info");
  const done = (view?.rows ?? []).filter(row => (row.tab === "done" || (row.tab === "info" && !row.unread)) && matchesSearch(row, query)).sort((a, b) => b.at - a.at);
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
      readInboxLine(null);
    } else if (prior.tab === "info" && reading?.tab === "done" && prior.kind !== "result") {
      readInboxLine(null);
    }
  }, [reading, panel.reading, view, drafts]);
  const fixes = query.trim() ? [] : inboxFixes(team?.needsYou, view);
  const upgrade = useRoutineUpgrade();
  const count = inboxCount(view, team?.needsYou) + upgrade.count;
  const item = (row: InboxRow) => <InboxRowItem key={row.id} row={row} now={now} onOpen={open} onAction={run} />;

  const pinnedRows = useStoreSelector((state) => pinnedThreadRows(state.bots, state.groups, state.pendingQueued), sameJson);
  const pinnedThreads = useMemo(() => new Set(pinnedRows.map((row) => row.task.threadId)), [pinnedRows]);
  const openThread = useStoreSelector((state) => inboxOpenThread(state), sameJson);
  const body = (
    <>
      <div className="flex h-[58px] border-b border-hairline/40 shrink-0 items-start gap-2.5 px-[13px] pt-[13px]">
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
      </div>
      {error && <p role="alert" className="px-3.5 pb-2 text-[12px] text-danger">{error}</p>}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {panel.readingThread ? <InboxThreadReading key={panel.readingThread.threadId} target={panel.readingThread} /> : reading && view ? (
          <InboxReading key={reading.id} drafts={drafts} view={view} row={reading} now={now} position={at >= 0 ? { index: at, count: rows.length } : null} onStep={step} />
        ) : (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]">
              {(listed.length + done.length > 5 || query) && <label className="mx-[13px] my-2.5 flex h-8 items-center gap-2 rounded-lg bg-ink/[0.045] px-2.5 ring-[0.5px] ring-ink/[0.12] focus-within:ring-ink/30">
                <Search size={14} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
                <input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setShowDone(Boolean(event.target.value.trim())); }} placeholder={t("inbox.search")} aria-label={t("inbox.search")}
                  className="min-w-0 flex-1 bg-transparent text-[13px] text-ink outline-none placeholder:text-ink-tertiary [&::-webkit-search-cancel-button]:hidden" />
              </label>}
              <div role="list" data-inbox-list aria-label={t("inbox.panel.title")} className="px-4 pb-2">
                {!query.trim() && upgrade.visible && <RoutineUpgradeNotice {...upgrade} />}
                {!rows.length && !fixes.length && (query.trim() ? !done.length : !upgrade.visible) && (
                  <div data-inbox-empty className="mx-auto flex max-w-[16rem] flex-col items-center px-4 py-10 text-center">
                    <CircleCheck size={28} aria-hidden="true" className="text-ink-secondary" />
                    <p className="mt-3 text-[15px] font-medium">{t(query.trim() ? "inbox.noMatch" : "inbox.empty")}</p>
                    {!query.trim() && <p className="mt-1 text-[13px] text-ink-secondary">{t("inbox.emptyHint")}</p>}
                  </div>
                )}
                {(asks.length > 0 || fixes.length > 0) && <section data-inbox-requests>
                  <h3 className="pb-1 pt-4 text-[13px] font-medium text-ink-secondary">{t("inbox.waitsOnYou")}　{asks.length + fixes.length}</h3>
                  {approvals.length > 0 && <div data-inbox-approvals>{approvals.map(item)}</div>}
                  {others.map(item)}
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
                  {showDone && done.map(item)}
                </section>}
              </div>
              {!query.trim() && <>
                <PinnedThreads rows={pinnedRows} now={now} current={openThread} onOpen={jump} onUnpin={(row) => dispatch(attentionUnpinAction(row))} />
                <InboxArchive view={view} current={openThread} exclude={pinnedThreads} now={now} />
              </>}
            </div>
          </>
        )}
      </div>
    </>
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
