import { Inbox, ListChecks } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { closeInbox, openInbox, useInboxPanel, useInboxSupport, useInboxView } from "@/state/inbox";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { useTeamPeople } from "@/state/team-people";
import { approvalRows } from "@/state/approval-reminders";
import { useRoutineUpgrade } from "./routines/RoutineUpgradeNotice";
import { usePendingFailures } from "./inbox/pending-failures";
import { inboxCount } from "./inbox/inbox-view";

export function SidebarInboxRow({ icons, large, onOpened }: {
  icons: boolean;
  /** Simple's row, sized as its bots' rows are. */
  large: boolean;
  onOpened?: () => void;
}) {
  const failures = usePendingFailures();
  const upgrade = useRoutineUpgrade();
  const support = useInboxSupport();
  const view = useInboxView();
  const team = useTeamPeople();
  const { open } = useInboxPanel();
  const active = useStoreSelector(state => state.activeView === "routines");
  const dispatch = useStoreDispatch();
  const count = inboxCount(view, team?.needsYou) + upgrade.count + failures.length;
  const approvals = approvalRows(view).length;
  const shown = count > 9 ? "9+" : String(count);
  const news = !count && view?.rows.some(row => row.tab === "info" && row.unread);
  const label = count > 0 ? t("inbox.row.count", { count }) : news ? t("inbox.unreadNews") : t("inbox.panel.title");
  const title = approvals ? label + " · " + t("approval.reminder.count", { count: approvals }) : label;
  const toggle = () => {
    if (open) closeInbox();
    else { openInbox(); onOpened?.(); }
  };
  const tasks = () => {
    closeInbox();
    dispatch(support === "no" ? { type: "showRoutines", view: "list" } : { type: "showRoutines", section: "inbox" });
    onOpened?.();
  };
  return (
    <div className={cn("relative mb-1 flex shrink-0 items-center rounded-lg hover:bg-raised/60", icons ? "mx-auto size-[46px]" : "mx-3", (active || open) && "bg-raised")}>
      <button type="button" data-task-center="" aria-pressed={Boolean(active)} aria-label={t("tasks.title")} title={t("tasks.title")} onClick={tasks}
        className={cn("flex min-w-0 flex-1 items-center gap-3 rounded-lg text-[14px] font-medium text-ink focus-visible:ring-2 focus-visible:ring-focus", icons ? "h-full justify-center" : "px-3", large ? "min-h-12" : "min-h-10")}>
        <ListChecks size={19} aria-hidden="true" />{!icons && t("tasks.title")}
      </button>
      {support !== "no" && <button type="button" data-sidebar-inbox={count} aria-label={label} title={count ? title : t("tasks.quick")} aria-pressed={open} onClick={active ? tasks : toggle}
        className={cn("grid shrink-0 place-items-center rounded-full text-ink-secondary hover:bg-ink/10 focus-visible:ring-2 focus-visible:ring-focus", icons ? "absolute -end-1 -top-1 size-5" : "me-1.5 size-8")}>
        {count > 0 ? <span aria-hidden="true" data-inbox-count className="min-w-5 rounded-full bg-accent px-1 text-[11px] font-semibold leading-5 tabular-nums text-accent-ink">{icons ? shown : count}</span>
          : news ? <span data-inbox-news-dot="" aria-hidden="true" className="size-2 rounded-full bg-accent" />
          : <><Inbox size={icons ? 12 : 15} aria-hidden="true" /><span className="sr-only">{t("inbox.panel.title")}</span></>}
      </button>}
    </div>
  );
}
