import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import type { TokenUsage } from "../../../../shared/token-usage";
import { intlLocale, t } from "@/lib/i18n";
import { useActiveLocale } from "@/lib/use-active-locale";
import { api } from "@/state/api";
import { SettingRow, SettingsGroup, SettingsRows } from "../../SettingsPrimitives";

export function TokenUsagePage() {
  useActiveLocale();
  const [usage, setUsage] = useState<TokenUsage | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setFailed(false);
    setUsage(null);
    void api<TokenUsage>(`/api/usage/tokens?tz=${encodeURIComponent(timeZone)}`, { signal: controller.signal, timeoutMs: 15_000 })
      .then(answer => { if (!controller.signal.aborted) setUsage(answer); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision, timeZone]);

  const number = new Intl.NumberFormat(intlLocale());
  const incomplete = usage && (usage.allTime.partialTurns > 0 || usage.allTime.unavailableTurns > 0);
  return (
    <SettingsGroup block="token-usage" label={t("tokenUsage.overview")}
      description={t("tokenUsage.scope")}
      actions={<button type="button" className="ui-button ui-button-sm rounded-full" disabled={loading}
        onClick={() => setRevision(value => value + 1)}>
        <RefreshCw size={14} aria-hidden="true" />
        {t("tokenUsage.refresh")}
      </button>}
      footnote={t("tokenUsage.counting", { timeZone: usage?.timeZone ?? timeZone })}>
      <SettingsRows>
        <div aria-busy={loading} className="contents">
          {(["today", "month", "allTime"] as const).map(period => {
            const totals = usage?.[period];
            const missing = totals && (totals.partialTurns > 0 || totals.unavailableTurns > 0);
            const count = !totals || (missing && totals.total === 0) ? "—" : missing
              ? t("tokenUsage.atLeast", { count: number.format(totals.total) }) : number.format(totals.total);
            return <div key={period} data-token-period={period}>
              <SettingRow title={t(`tokenUsage.${period}`)} subtitle={totals && !(missing && totals.total === 0)
                ? t("tokenUsage.breakdown", { input: number.format(totals.input), output: number.format(totals.output), cached: number.format(totals.cachedInput) })
                : t(missing ? "tokenUsage.notReported" : "tokenUsage.unit")}>
                <span data-token-total="" className="text-[20px] font-medium leading-7 tabular-nums text-ink">
                  {count}
                </span>
              </SettingRow>
            </div>;
          })}
        </div>
      </SettingsRows>
      <div className="min-h-10 px-4 text-[12px] leading-4 text-ink-secondary">
        {loading && <p role="status">{t("tokenUsage.loading")}</p>}
        {failed && <div role="alert" className="flex items-center justify-between gap-3">
          <p>{t("tokenUsage.failed")}</p>
          <button type="button" className="ui-button ui-button-sm shrink-0 rounded-full"
            onClick={() => setRevision(value => value + 1)}>{t("settings.state.tryAgain")}</button>
        </div>}
        {usage && <>
          {usage.allTime.total === 0 && !incomplete && <p role="status">{t("tokenUsage.empty")}</p>}
          {incomplete && <p role="status">{t("tokenUsage.incomplete")}</p>}
          <p>{t("tokenUsage.asOf", { time: new Intl.DateTimeFormat(intlLocale(), { dateStyle: "medium", timeStyle: "short", timeZone: usage.timeZone }).format(new Date(usage.asOf)) })}</p>
        </>}
      </div>
    </SettingsGroup>
  );
}
