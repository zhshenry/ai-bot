import { useEffect, useId, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { TokenUsage, TokenUsagePeriod } from "../../../../shared/token-usage";
import { intlLocale, t } from "@/lib/i18n";
import { useActiveLocale } from "@/lib/use-active-locale";
import { api } from "@/state/api";
import { formatTokenCount } from "@/lib/token-count";
import { SettingRow, SettingsGroup, SettingsRows } from "../../SettingsPrimitives";
import { Segmented } from "../../bot-panel/rows";
import { TokenUsageBreakdown } from "./TokenUsageBreakdown";
import { TokenUsageNumber } from "./TokenUsageNumber";

export function TokenUsagePage() {
  useActiveLocale();
  const [usage, setUsage] = useState<TokenUsage | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [period, setPeriod] = useState<TokenUsagePeriod>("month");
  const [expanded, setExpanded] = useState<Set<string> | null>(null);
  const id = useId();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    setUsage(null);
    void api<TokenUsage>(`/api/usage/tokens?tz=${encodeURIComponent(timeZone)}`, { signal: controller.signal, timeoutMs: 15_000 })
      .then(answer => {
        if (controller.signal.aborted) return;
        setUsage(answer);
        setExpanded(current => current ?? (answer.byBot.month[0] ? new Set([answer.byBot.month[0].botId]) : null));
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision, timeZone]);

  const number = new Intl.NumberFormat(intlLocale());
  const compact = (value: number) => formatTokenCount(value, intlLocale());
  const incomplete = usage && (usage.allTime.partialTurns > 0 || usage.allTime.unavailableTurns > 0);
  const groups = usage?.byBot[period] ?? [];
  return (<>
    <SettingsGroup block="token-usage" label={t("tokenUsage.overview")}
      description={t("tokenUsage.scope")}
      actions={<button type="button" className="ui-button ui-button-sm rounded-full" disabled={loading}
        onClick={() => setRevision(value => value + 1)}>
        <RefreshCw size={14} aria-hidden="true" />
        {t("tokenUsage.refresh")}
      </button>}>
      <SettingsRows>
        <div aria-busy={loading} className="contents">
          {(["today", "month", "allTime"] as const).map(period => {
            const totals = usage?.[period];
            const missing = totals && (totals.partialTurns > 0 || totals.unavailableTurns > 0);
            return <div key={period} data-token-period={period}>
              <SettingRow className="py-1.5" title={t(`tokenUsage.${period}`)} subtitle={totals && !(missing && totals.total === 0)
                ? <span title={t("tokenUsage.breakdown", { input: number.format(totals.input), output: number.format(totals.output), cached: number.format(totals.cachedInput) })}>
                  {t("tokenUsage.breakdown", { input: compact(totals.input), output: compact(totals.output), cached: compact(totals.cachedInput) })}</span>
                : t(missing ? "tokenUsage.notReported" : "tokenUsage.unit")}>
                {!totals || (missing && totals.total === 0) ? <span data-token-total="" className="text-[20px] font-medium leading-7 text-ink">—</span>
                  : <TokenUsageNumber total value={totals.total} lowerBound={Boolean(missing)} label={t(`tokenUsage.${period}`)} className="text-[20px] font-medium leading-7 tabular-nums text-ink" />}
              </SettingRow>
            </div>;
          })}
        </div>
      </SettingsRows>
      <div className="flex min-h-5 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 text-[12px] leading-4 text-ink-secondary">
        {loading && <p role="status" className="w-full">{t("tokenUsage.loading")}</p>}
        {failed && <div role="alert" className="flex w-full items-center justify-between gap-3">
          <p>{t("tokenUsage.failed")}</p>
          <button type="button" className="ui-button ui-button-sm shrink-0 rounded-full"
            onClick={() => setRevision(value => value + 1)}>{t("settings.state.tryAgain")}</button>
        </div>}
        {usage && <><div className="flex min-w-0 flex-col gap-1">
          {usage.allTime.total === 0 && !incomplete && <p role="status">{t("tokenUsage.empty")}</p>}
          {incomplete && <p role="status">{t("tokenUsage.incomplete")}</p>}
          <p>{t("tokenUsage.asOf", { time: new Intl.DateTimeFormat(intlLocale(), { dateStyle: "medium", timeStyle: "short", timeZone: usage.timeZone }).format(new Date(usage.asOf)) })}</p>
          </div><p>{t("tokenUsage.units")}</p>
        </>}
      </div>
    </SettingsGroup>
    <SettingsGroup block="token-usage-bots" label={t("tokenUsage.bots")} actions={
      <div className="w-[192px]"><Segmented label={t("tokenUsage.period")} attr="data-token-range" value={period} onChange={setPeriod}
        options={(["today", "month", "allTime"] as const).map(value => ({ value, label: t(value === "month" ? "tokenUsage.periodMonth" : `tokenUsage.${value}`), disabled: loading || failed }))} /></div>
    } footnote={t("tokenUsage.counting", { timeZone: usage?.timeZone ?? timeZone })}>
      <SettingsRows>
        <TokenUsageBreakdown id={id} groups={groups} expanded={expanded} onToggle={(botId, open) => setExpanded(current => {
          const next = new Set(current ?? groups.slice(0, 1).map(group => group.botId));
          if (open) next.add(botId); else next.delete(botId);
          return next;
        })} />
        {usage && groups.length === 0 && <p role="status" className="px-4 py-3 text-[13px] text-ink-secondary">{t("tokenUsage.emptyPeriod")}</p>}
      </SettingsRows>
    </SettingsGroup>
  </>);
}
