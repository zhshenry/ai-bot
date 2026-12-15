import type { ModelTokenUsage, TokenTotals } from "../../../../shared/token-usage";
import { intlLocale, t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { TokenUsageNumber } from "./TokenUsageNumber";
import { formatTokenShare, hasMissingTokens, tokenUsageParts } from "./token-usage-view";

export function TokenUsageBreakdown({ models, totals }: { models: ModelTokenUsage[]; totals: TokenTotals }) {
  const complete = !hasMissingTokens(totals);
  return <div className="divide-y divide-(--settings-edge)">
    {models.map(model => {
      const missing = hasMissingTokens(model);
      const showShare = complete && !missing && totals.total > 0;
      const share = showShare ? model.total / totals.total : 0;
      const sameName = models.filter(candidate => candidate.model === model.model).length > 1;
      const name = model.model || t("tokenUsage.unknownModel");
      return <div key={model.key} data-token-model={model.key} className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 py-3 @min-[520px]/usage:grid-cols-[minmax(0,1.7fr)_minmax(80px,1fr)_auto]">
        <div className="min-w-0">
          <h4 className="break-words text-[14px] font-medium leading-5 text-ink">{name}</h4>
          {sameName && <p className="break-words text-[11px] leading-4 text-ink-secondary">{model.instanceId} · {model.driverKind}</p>}
          <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[12px] leading-4 text-ink-secondary">
            {missing ? <span>{t("tokenUsage.notReported")}</span> : tokenUsageParts(model).map(part => <span key={part.key}>
              {t(`tokenUsage.column.${part.key}`)} <TokenUsageNumber value={part.value} label={t(`tokenUsage.column.${part.key}`)} />
            </span>)}
          </div>
        </div>
        <div aria-hidden="true" data-token-model-track="" className="col-span-2 row-start-2 h-2 overflow-hidden rounded-full bg-ink/[0.06] @min-[520px]/usage:col-span-1 @min-[520px]/usage:col-start-2 @min-[520px]/usage:row-start-1">
          {showShare && <div data-token-model-fill="" className="h-full rounded-full bg-(--token-usage-input)" style={{ width: `${share * 100}%` }} />}
        </div>
        <div className={cn("col-start-2 row-start-1 flex flex-wrap items-baseline justify-end gap-x-1 text-right tabular-nums @min-[520px]/usage:col-start-3", !showShare && "text-ink-secondary")}>
          {missing && model.total === 0 ? <span data-token-model-total="">—</span>
            : <TokenUsageNumber value={model.total} lowerBound={missing} label={name} className="text-[17px] font-medium text-ink" />}
          {showShare && <span data-token-model-share="" className="text-[12px] text-ink-secondary">({formatTokenShare(share, intlLocale())})</span>}
        </div>
      </div>;
    })}
  </div>;
}
