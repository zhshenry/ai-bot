import { useState } from "react";
import { CalendarCheck, Check, Copy, Gauge, Info, RefreshCw, Wallet } from "lucide-react";
import { cn } from "@/lib/cn";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import {
  tightestQuotaWindow,
  usedPercentOf,
  type LocalAiAppSummary,
  type LocalAiQuotaWindow,
  type LocalAiSubscriptionSummary,
} from "../../shared/local-ai-apps";
import { formatLocalAiCountdown, formatLocalAiUpdatedAt } from "@/lib/local-ai-apps";
import {
  ConnectionBlock,
  ConnectionList,
  ConnectionRow,
  ConnectionValue,
  RowAction,
  type ConnectionTone,
} from "./DesktopConnections";

function meterFillClass(usedPercent: number): string {
  if (usedPercent >= 100) return "bg-danger";
  if (usedPercent >= 80) return "bg-warning";
  return "bg-success";
}

function QuotaMeterBar({ label, window }: { label: string; window: LocalAiQuotaWindow }) {
  const used = usedPercentOf(window);
  if (used === null) return null;
  const remaining = typeof window.remainingPercent === "number" && Number.isFinite(window.remainingPercent)
    ? Math.max(0, Math.min(100, Math.round(window.remainingPercent)))
    : 100 - used;
  const reset = formatLocalAiCountdown(window.resetsAt);
  const right = [t("localAi.quota.usedSummary", { used, remaining }), reset].filter(Boolean).join(" · ");
  return (
    <div className="space-y-1.5 px-4 py-1.5 ps-[var(--connection-inset,62px)]">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 text-[12px] leading-[18px]">
        <span className="font-medium text-ink">{label}</span>
        <span className="text-ink-secondary tabular-nums">{right}</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-control">
        <div
          data-quota-meter-fill=""
          className={cn("h-full rounded-full transition-[width] duration-200", meterFillClass(used))}
          style={{ width: `${Math.min(100, Math.max(2, used))}%` }}
        />
      </div>
    </div>
  );
}

function subscriptionBadge(summary: LocalAiSubscriptionSummary): { label: string; tone: ConnectionTone } {
  const tightest = tightestQuotaWindow(summary);
  switch (summary.status) {
    case "normal": return { label: t("localAi.quota.status.normal"), tone: "ready" };
    case "warning": return {
      label: tightest
        ? t("localAi.quota.status.warning", { percent: tightest.usedPercent })
        : t("localAi.quota.status.warningShort"),
      tone: "attention",
    };
    case "exhausted": return { label: t("localAi.quota.status.exhausted"), tone: "danger" };
    case "api-key": return { label: t("localAi.quota.status.apiKey"), tone: "neutral" };
    case "expired": return { label: t("localAi.quota.status.expired"), tone: "danger" };
    case "cooldown": return { label: t("localAi.quota.status.cooldown"), tone: "attention" };
    default: return { label: t("localAi.quota.status.unavailable"), tone: "neutral" };
  }
}

export function LocalAiSummaryBlock({
  summary,
  loading = false,
  onRefresh,
}: {
  summary: LocalAiAppSummary;
  loading?: boolean;
  onRefresh?(): Promise<void> | void;
}) {
  const [copied, setCopied] = useState(false);

  const copyLogin = async (command: string) => {
    await copyText(command);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const refreshAction = onRefresh ? (
    <RowAction disabled={loading} aria-busy={loading || undefined} onClick={() => void onRefresh()}>
      <RefreshCw size={12} aria-hidden="true" className={cn(loading && "animate-spin")} />
      <span>{t("localAi.quota.refresh")}</span>
    </RowAction>
  ) : undefined;

  if (summary.kind === "subscription") {
    const badge = subscriptionBadge(summary);
    const updated = formatLocalAiUpdatedAt(summary.updatedAt);
    const sub = [summary.channelLabel, updated].filter(Boolean).join(" · ") || undefined;
    const title = summary.planLabel ?? t("localAi.quota.trigger");
    const hasBars = (summary.status === "normal" || summary.status === "warning" || summary.status === "exhausted")
      && (usedPercentOf(summary.fiveHour) !== null || usedPercentOf(summary.weekly) !== null);
    const breakdown = summary.breakdown ?? [];

    return (
      <ConnectionList>
        <ConnectionBlock
          kind="local-ai-quota"
          title={title}
          icon={Gauge}
          sub={sub}
          label={badge.label}
          tone={badge.tone}
          actions={refreshAction}
        >
          {hasBars && (
            <div data-local-ai-quota-bars="" className="py-1">
              {summary.fiveHour && <QuotaMeterBar label={t("localAi.quota.fiveHour")} window={summary.fiveHour} />}
              {summary.weekly && <QuotaMeterBar label={t("localAi.quota.weekly")} window={summary.weekly} />}
            </div>
          )}

          {summary.status === "api-key" && (
            <p className="px-4 py-1.5 ps-[var(--connection-inset,62px)] text-[13px] leading-5 text-ink-secondary" role="status">
              {summary.note ?? t("localAi.quota.apiKeyNote")}
            </p>
          )}

          {summary.status === "expired" && (
            <div className="space-y-2 px-4 py-1.5 ps-[var(--connection-inset,62px)]" role="alert">
              <p className="text-[13px] leading-5 text-danger">{summary.note ?? t("localAi.quota.expiredNote")}</p>
              {summary.loginCommand && (
                <div className="flex flex-wrap items-center gap-2">
                  <code className="rounded-md bg-control px-2 py-0.5 font-mono text-[12px] text-ink">{summary.loginCommand}</code>
                  <RowAction onClick={() => void copyLogin(summary.loginCommand!)}>
                    {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                    <span>{t(copied ? "localAi.quota.copied" : "localAi.quota.copyLogin")}</span>
                  </RowAction>
                </div>
              )}
            </div>
          )}

          {summary.status === "cooldown" && (
            <p className="px-4 py-1.5 ps-[var(--connection-inset,62px)] text-[13px] leading-5 text-warning" role="status">
              {summary.note ?? t("localAi.quota.cooldownNote")}
            </p>
          )}

          {summary.status === "unavailable" && (
            <p className="px-4 py-1.5 ps-[var(--connection-inset,62px)] text-[13px] leading-5 text-ink-secondary" role="status">
              {summary.note ?? t("localAi.quota.status.unavailable")}
            </p>
          )}

          {breakdown.length > 0 && (
            <ConnectionRow
              title={t("localAi.quota.breakdown")}
              caption={t("localAi.quota.breakdownCount", { count: breakdown.length })}
              tone="neutral"
            >
              <div className="space-y-1.5">
                {breakdown.map((item) => {
                  const pct = typeof item.usedPercent === "number" ? `${Math.round(item.usedPercent)}%` : undefined;
                  const reset = formatLocalAiCountdown(item.resetsAt);
                  const value = [item.detail, pct, reset].filter(Boolean).join(" · ");
                  return (
                    <div key={item.label} className="flex flex-wrap items-baseline justify-between gap-2 text-[12px] leading-[18px]">
                      <span className="text-ink">{item.label}</span>
                      <span className="text-ink-secondary tabular-nums">{value}</span>
                    </div>
                  );
                })}
              </div>
            </ConnectionRow>
          )}
        </ConnectionBlock>
      </ConnectionList>
    );
  }

  if (summary.kind === "balance") {
    const updated = formatLocalAiUpdatedAt(summary.updatedAt);
    const tone: ConnectionTone = summary.status === "available" ? "ready"
      : summary.status === "expired" ? "danger" : "neutral";
    const label = t(
      summary.status === "available" ? "localAi.balance.available"
        : summary.status === "account-login" ? "localAi.balance.accountLogin"
        : summary.status === "expired" ? "localAi.quota.status.expired"
        : "localAi.quota.status.unavailable",
    );
    return (
      <ConnectionList>
        <ConnectionBlock
          kind="local-ai-balance"
          title={t("localAi.balance.title")}
          icon={Wallet}
          sub={updated ?? undefined}
          label={label}
          tone={tone}
          actions={refreshAction}
        >
          {summary.status === "account-login" ? (
            <p className="px-4 py-1.5 ps-[var(--connection-inset,62px)] text-[13px] leading-5 text-ink-secondary" role="status">
              {summary.note ?? t("localAi.balance.accountLoginNote")}
            </p>
          ) : summary.balances.length > 0 ? (
            summary.balances.map((entry) => {
              const subParts = [
                entry.toppedUp ? `${t("localAi.balance.toppedUp")} ${entry.toppedUp}` : undefined,
                entry.granted ? `${t("localAi.balance.granted")} ${entry.granted}` : undefined,
              ].filter(Boolean).join(" · ");
              return (
                <ConnectionValue key={entry.currency} label={entry.currency} sub={subParts || undefined} mono>
                  {entry.total}
                </ConnectionValue>
              );
            })
          ) : (
            <p className="px-4 py-1.5 ps-[var(--connection-inset,62px)] text-[13px] leading-5 text-ink-secondary" role="status">
              {summary.note ?? t("localAi.balance.empty")}
            </p>
          )}
        </ConnectionBlock>
      </ConnectionList>
    );
  }

  if (summary.kind === "checkin") {
    const updated = formatLocalAiUpdatedAt(summary.updatedAt);
    const tone: ConnectionTone = summary.status === "claimed" ? "ready"
      : summary.status === "attention" ? "attention" : "neutral";
    const label = t(`localAi.checkin.${summary.status}`);
    return (
      <ConnectionList>
        <ConnectionBlock
          kind="local-ai-checkin"
          title={t("localAi.checkin.title")}
          icon={CalendarCheck}
          sub={updated ?? undefined}
          label={label}
          tone={tone}
          actions={refreshAction}
        >
          {summary.accountName && <ConnectionValue label={t("localAi.checkin.account")}>{summary.accountName}</ConnectionValue>}
          {summary.pointsLabel && <ConnectionValue label={t("localAi.checkin.points")}>{summary.pointsLabel}</ConnectionValue>}
          {summary.routineSummary && <ConnectionValue label={t("localAi.checkin.routine")}>{summary.routineSummary}</ConnectionValue>}
          {summary.note && (
            <p className="px-4 py-1.5 ps-[var(--connection-inset,62px)] text-[13px] leading-5 text-ink-secondary">{summary.note}</p>
          )}
        </ConnectionBlock>
      </ConnectionList>
    );
  }

  const runtimeTone: ConnectionTone = summary.status === "ready" ? "ready"
    : summary.status === "attention" ? "attention" : "neutral";
  const runtimeLabel = t(
    summary.status === "ready" ? "localAi.runtime.ready"
      : summary.status === "standby" ? "localAi.runtime.standby"
      : summary.status === "attention" ? "localAi.checkin.attention"
      : "localAi.checkin.disconnected",
  );
  return (
    <ConnectionList>
      <ConnectionBlock
        kind="local-ai-runtime"
        title={t("localAi.runtime.title")}
        icon={Info}
        label={runtimeLabel}
        tone={runtimeTone}
        actions={refreshAction}
      >
        {summary.rows.map((row) => (
          <ConnectionValue key={row.label} label={row.label} mono={row.mono} tone={row.tone}>
            {row.value}
          </ConnectionValue>
        ))}
        <p className="px-4 py-1.5 ps-[var(--connection-inset,62px)] text-[12px] leading-[18px] text-ink-secondary">
          {summary.note ?? t("localAi.runtime.noQuotaNote")}
        </p>
      </ConnectionBlock>
    </ConnectionList>
  );
}
