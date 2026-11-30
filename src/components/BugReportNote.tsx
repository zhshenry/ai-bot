import { Bug } from "lucide-react";
import { t } from "@/lib/i18n";
import type { BugReportStatus } from "../../shared/feedback-history";


export function bugReportStatusText(report: BugReportStatus): string {
  if (report.status === "received") return t("feedback.history.received");
  if (!report.fixedIn) return t("feedback.history.fixedSoon");
  return t("feedback.history.fixed", { version: report.fixedIn });
}


export const bugReportFixedText = (report: BugReportStatus): string | null =>
  report.status === "fixed" && report.fixedIn ? t("feedback.history.tryAgain", { version: report.fixedIn }) : null;


export function BugReportNote({ report }: { report: BugReportStatus }) {
  const label = bugReportStatusText(report);
  return (
    <span data-bug-report={report.status} className="mt-1 flex min-w-0 items-center gap-1 text-[11px] text-ink-tertiary" title={label}>
      <Bug aria-hidden="true" size={11} className="shrink-0" />
      <bdi dir="auto" className="min-w-0 truncate">{label}</bdi>
    </span>
  );
}
