import { Inbox } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { closeInbox, openInbox, useInboxPanel, useInboxSupport, useInboxView } from "@/state/inbox";
import { useTeamPeople } from "@/state/team-people";
import { approvalRows } from "@/state/approval-reminders";
import { useRoutineUpgrade } from "./routines/RoutineUpgradeNotice";
import { inboxCount } from "./inbox/inbox-view";

export function SidebarInboxRow({ icons, large, onOpened }: {
  icons: boolean;
  /** Simple's row, sized as its bots' rows are. */
  large: boolean;
  onOpened?: () => void;
}) {
  const upgrade = useRoutineUpgrade();
  const support = useInboxSupport();
  const view = useInboxView();
  const team = useTeamPeople();
  const { open } = useInboxPanel();
  if (support === "no") return null;
  const count = inboxCount(view, team?.needsYou) + upgrade.count;
  const approvals = approvalRows(view).length;
  const shown = count > 9 ? "9+" : String(count);
  const news = !count && view?.rows.some(row => row.tab === "info" && row.unread);
  const label = count > 0 ? t("inbox.row.count", { count }) : news ? t("inbox.unreadNews") : t("inbox.panel.title");
  const title = approvals ? label + " · " + t("approval.reminder.count", { count: approvals }) : label;
  const toggle = () => {
    if (open) closeInbox();
    else { openInbox(); onOpened?.(); }
  };
  const dot = news && <span data-inbox-news-dot="" aria-hidden="true" className={cn("size-2 shrink-0 rounded-full bg-accent", icons && "absolute end-1 top-1")} />;
  if (icons) {
    return (
      <button type="button" data-sidebar-inbox={count} aria-label={label} title={title} aria-pressed={open} onClick={toggle}
        className={cn("relative mx-auto mb-1 flex size-[46px] shrink-0 items-center justify-center rounded-xl text-ink-secondary hover:bg-raised hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus", open && "bg-raised text-ink")}>
        <Inbox size={20} aria-hidden="true" />
        {count > 0 && <span aria-hidden="true" data-inbox-count className="absolute -right-0.5 -top-0.5 flex min-w-4 items-center justify-center rounded-full bg-ink px-0.5 text-[10px] font-semibold leading-4 text-app">{shown}</span>}
        {dot}
      </button>
    );
  }
  return (
    <div className="px-3 pb-1">
      <button type="button" data-sidebar-inbox={count} aria-label={label} title={title} aria-pressed={open} onClick={toggle}
        className={cn("flex w-full min-w-0 items-center gap-2.5 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-raised/60 focus-visible:ring-2 focus-visible:ring-accent/60", open && "bg-raised")}>
        <span className={cn("relative grid shrink-0 place-items-center rounded-full", open ? "bg-ink/[0.16] text-ink" : "bg-raised text-ink-secondary", large ? "size-9" : "size-8")}>
          <Inbox size={16} aria-hidden="true" />
        </span>
        <span className="shrink-0 text-[14px] font-medium leading-5 text-ink">{t("inbox.panel.title")}</span>
        <span className="min-w-0 flex-1" />
        {dot}
        {count > 0 && <span aria-hidden="true" data-inbox-count className="shrink-0 rounded-full bg-ink px-1.5 text-[11px] font-semibold tabular-nums text-app">{count}</span>}
      </button>
    </div>
  );
}
