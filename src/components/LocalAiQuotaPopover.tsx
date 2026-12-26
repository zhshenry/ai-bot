import { useEffect, useRef, useState } from "react";
import { Gauge, RefreshCw } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import {
  localAiAlertSeverity,
  tightestQuotaWindow,
  type LocalAiAppSummary,
  type LocalAiQuickGlanceItem,
} from "../../shared/local-ai-apps";
import { formatLocalAiCountdown } from "@/lib/local-ai-apps";
import { ConnectionPill, ROW_BUTTON, type ConnectionTone } from "./DesktopConnections";

function pillForSummary(summary: LocalAiAppSummary): { label: string; tone: ConnectionTone } {
  if (summary.kind === "subscription") {
    switch (summary.status) {
      case "normal": return { label: t("localAi.quota.status.normal"), tone: "ready" };
      case "warning": return { label: t("localAi.quota.status.warningShort"), tone: "attention" };
      case "exhausted": return { label: t("localAi.quota.status.exhausted"), tone: "danger" };
      case "api-key": return { label: t("localAi.quota.status.apiKey"), tone: "neutral" };
      case "expired": return { label: t("localAi.quota.status.expired"), tone: "danger" };
      case "cooldown": return { label: t("localAi.quota.status.cooldown"), tone: "attention" };
      default: return { label: t("localAi.quota.status.unavailable"), tone: "neutral" };
    }
  }
  if (summary.kind === "balance") {
    if (summary.status === "available") return { label: t("localAi.balance.available"), tone: "ready" };
    if (summary.status === "account-login") return { label: t("localAi.balance.accountLogin"), tone: "neutral" };
    if (summary.status === "expired") return { label: t("localAi.quota.status.expired"), tone: "danger" };
    return { label: t("localAi.quota.status.unavailable"), tone: "neutral" };
  }
  if (summary.kind === "checkin") {
    if (summary.status === "claimed") return { label: t("localAi.checkin.claimed"), tone: "ready" };
    if (summary.status === "attention") return { label: t("localAi.checkin.attention"), tone: "attention" };
    if (summary.status === "pending") return { label: t("localAi.checkin.pending"), tone: "neutral" };
    return { label: t("localAi.checkin.disconnected"), tone: "neutral" };
  }
  return {
    label: t(summary.status === "ready" ? "localAi.runtime.ready" : summary.status === "standby" ? "localAi.runtime.standby" : "localAi.checkin.attention"),
    tone: summary.status === "ready" ? "ready" : summary.status === "attention" ? "attention" : "neutral",
  };
}

function barFillClass(usedPercent: number): string {
  if (usedPercent >= 100) return "bg-danger";
  if (usedPercent >= 80) return "bg-warning";
  return "bg-success";
}

function QuickGlanceRowBody({ summary }: { summary: LocalAiAppSummary }) {
  if (summary.kind === "subscription") {
    if (summary.status === "api-key") {
      return <p className="text-[12px] leading-[18px] text-ink-secondary">{summary.note ?? t("localAi.quota.apiKeyNote")}</p>;
    }
    if (summary.status === "expired") {
      return <p className="text-[12px] leading-[18px] text-danger">{summary.note ?? t("localAi.quota.expiredNote")}</p>;
    }
    if (summary.status === "cooldown") {
      return <p className="text-[12px] leading-[18px] text-warning">{summary.note ?? t("localAi.quota.cooldownNote")}</p>;
    }
    const tightest = tightestQuotaWindow(summary);
    if (!tightest) {
      return <p className="text-[12px] leading-[18px] text-ink-secondary">{summary.note ?? t("localAi.quota.status.unavailable")}</p>;
    }
    const windowName = t(tightest.slot === "fiveHour" ? "localAi.quota.fiveHour" : "localAi.quota.weekly");
    const reset = formatLocalAiCountdown(tightest.resetsAt);
    const meta = [t("localAi.quota.windowBrief", { window: windowName, used: tightest.usedPercent }), reset].filter(Boolean).join(" · ");
    return (
      <div className="mt-1.5 space-y-1.5">
        <div className="text-[12px] leading-[16px] text-ink-secondary">{meta}</div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-control">
          <div
            data-quota-bar=""
            className={cn("h-full rounded-full transition-[width] duration-200", barFillClass(tightest.usedPercent))}
            style={{ width: `${Math.min(100, Math.max(2, tightest.usedPercent))}%` }}
          />
        </div>
      </div>
    );
  }

  if (summary.kind === "balance") {
    if (summary.status === "account-login") {
      return <p className="mt-1 text-[12px] leading-[18px] text-ink-secondary">{summary.note ?? t("localAi.balance.accountLoginNote")}</p>;
    }
    const first = summary.balances[0];
    if (!first) {
      return <p className="mt-1 text-[12px] leading-[18px] text-ink-secondary">{summary.note ?? t("localAi.balance.empty")}</p>;
    }
    const parts = [
      `${first.currency} ${first.total}`,
      first.granted ? `${t("localAi.balance.granted")} ${first.granted}` : undefined,
    ].filter(Boolean);
    return <p className="mt-1 text-[12px] leading-[18px] text-ink-secondary">{parts.join(" · ")}</p>;
  }

  if (summary.kind === "checkin") {
    const line = [summary.pointsLabel, summary.routineSummary, summary.accountName].filter(Boolean).join(" · ");
    return <p className="mt-1 text-[12px] leading-[18px] text-ink-secondary">{line || summary.note || ""}</p>;
  }

  return null;
}

export function LocalAiQuotaPopover({
  items,
  loading = false,
  onRefresh,
  onOpenApp,
}: {
  items: readonly LocalAiQuickGlanceItem[];
  loading?: boolean;
  onRefresh?(): Promise<void> | void;
  onOpenApp(item: LocalAiQuickGlanceItem): void;
}) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const highestSeverity = items.reduce<"none" | "warning" | "danger">((acc, item) => {
    const severity = localAiAlertSeverity(item.summary);
    if (severity === "danger" || acc === "danger") return "danger";
    if (severity === "warning" || acc === "warning") return "warning";
    return "none";
  }, "none");

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        data-apps-quota-trigger=""
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((current) => !current)}
        className={cn(
          "inline-flex h-8 items-center gap-1 rounded-full px-1.5 text-[12px] font-medium transition-colors sm:gap-1.5 sm:px-2.5 sm:text-[13px]",
          open ? "bg-raised text-ink" : "text-ink-secondary hover:bg-raised/60 hover:text-ink",
          highestSeverity === "warning" && "text-warning",
          highestSeverity === "danger" && "text-danger",
        )}
      >
        <Gauge size={15} aria-hidden="true" className="shrink-0" />
        <span>{t("localAi.quota.trigger")}</span>
        {highestSeverity !== "none" && (
          <span
            data-quota-trigger-dot={highestSeverity}
            aria-label={t(highestSeverity === "danger" ? "localAi.quota.alertDanger" : "localAi.quota.alertWarning")}
            className={cn("size-1.5 shrink-0 rounded-full", highestSeverity === "danger" ? "bg-danger" : "bg-warning")}
          />
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label={t("localAi.quota.title")}
          data-apps-quota-popover=""
          className="absolute end-0 top-full z-20 mt-1.5 w-[min(320px,calc(100vw-48px))] overflow-hidden rounded-2xl border border-hairline bg-menu text-ink shadow-xl"
        >
          <div className="flex items-center justify-between gap-2 border-b border-hairline px-3.5 py-2.5">
            <span className="min-w-0 truncate text-[13px] font-semibold text-ink">{t("localAi.quota.title")}</span>
            {onRefresh && (
              <button
                type="button"
                className={ROW_BUTTON}
                disabled={loading}
                aria-busy={loading || undefined}
                onClick={() => void onRefresh()}
              >
                <RefreshCw size={12} aria-hidden="true" className={cn(loading && "animate-spin")} />
                <span>{t("localAi.quota.refreshAll")}</span>
              </button>
            )}
          </div>

          {items.length === 0 ? (
            <div className="px-4 py-6 text-center text-[13px] text-ink-secondary" role="status">
              {t("localAi.quota.empty")}
            </div>
          ) : (
            <div className="max-h-[340px] divide-y divide-hairline overflow-y-auto">
              {items.map((item) => {
                const pill = pillForSummary(item.summary);
                const heading = item.summary.kind === "subscription" && item.summary.planLabel
                  ? `${item.name} · ${item.summary.planLabel}`
                  : item.name;
                return (
                  <button
                    key={item.catalogId}
                    type="button"
                    data-quota-item={item.catalogId}
                    onClick={() => {
                      setOpen(false);
                      onOpenApp(item);
                    }}
                    className="flex w-full flex-col px-3.5 py-3 text-start transition-colors hover:bg-raised/70 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-focus"
                  >
                    <div className="flex w-full min-w-0 items-center justify-between gap-2">
                      <span className="min-w-0 truncate text-[13px] font-semibold text-ink">{heading}</span>
                      <ConnectionPill label={pill.label} tone={pill.tone} />
                    </div>
                    <QuickGlanceRowBody summary={item.summary} />
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
