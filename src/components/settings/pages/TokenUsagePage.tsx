import { useContext, useEffect, useState } from "react";
import { Bot as BotIcon, LayoutGrid, RefreshCw } from "lucide-react";
import type { TokenUsage, TokenUsagePeriod } from "../../../../shared/token-usage";
import { intlLocale, t } from "@/lib/i18n";
import { useActiveLocale } from "@/lib/use-active-locale";
import { api } from "@/state/api";
import { useStoreSelector } from "@/state/store-select";
import { cn } from "@/lib/cn";
import { BotAvatar } from "../../Avatar";
import { Segmented } from "../../bot-panel/rows";
import { SettingsShellContext } from "../settings-shell";
import { TokenUsageBreakdown } from "./TokenUsageBreakdown";
import { TokenUsageNumber } from "./TokenUsageNumber";
import { formatTokenShare, hasMissingTokens, mergeTokenModels, tokenUsageParts } from "./token-usage-view";
import "./TokenUsagePage.css";

function RefreshUsage({ disabled, label, onClick }: { disabled: boolean; label: string; onClick: () => void }) {
  return <button type="button" data-token-refresh="" className="ui-button ui-button-sm shrink-0 rounded-full" disabled={disabled} onClick={onClick}>
    <RefreshCw size={14} aria-hidden="true" />{label}
  </button>;
}

export function TokenUsagePage() {
  useActiveLocale();
  const setHeaderAction = useContext(SettingsShellContext)?.setHeaderAction;
  const bots = useStoreSelector(state => state.bots);
  const [usage, setUsage] = useState<TokenUsage | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [period, setPeriod] = useState<TokenUsagePeriod>("month");
  const [botId, setBotId] = useState<string | null | undefined>();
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
        setBotId(current => current === undefined ? answer.byBot.month[0]?.botId ?? null : current);
      })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [revision, timeZone]);

  const recordedBots = usage?.byBot.allTime ?? [];
  const selected = recordedBots.find(bot => bot.botId === botId);
  const group = selected && usage?.byBot[period].find(bot => bot.botId === selected.botId);
  const workspace = usage?.[period];
  const totals = group ?? (selected && workspace ? { input: 0, output: 0, cachedInput: 0, total: 0, partialTurns: 0, unavailableTurns: 0 } : workspace);
  const models = group?.models ?? (selected ? [] : mergeTokenModels(usage?.byBot[period] ?? []));
  const bot = bots.find(candidate => candidate.id === selected?.botId);
  const name = selected ? bot?.name ?? selected.botName : t("tokenUsage.allBots");
  const missing = totals ? hasMissingTokens(totals) : false;
  const showComposition = totals && !missing && totals.total > 0;
  const showShare = selected && totals && workspace && !missing && !hasMissingTokens(workspace) && workspace.total > 0;
  const percent = (share: number) => formatTokenShare(share, intlLocale());
  const count = (value: number | undefined, label: string, className: string, lowerBound = false) => value === undefined || (lowerBound && value === 0)
    ? <span data-token-total="" className={className}>—</span>
    : <TokenUsageNumber total value={value} label={label} lowerBound={lowerBound} className={className} />;
  const refreshLabel = t("tokenUsage.refresh");
  const refresh = () => setRevision(value => value + 1);
  useEffect(() => {
    if (!setHeaderAction) return;
    setHeaderAction(<RefreshUsage disabled={loading} label={refreshLabel} onClick={refresh} />);
    return () => setHeaderAction(null);
  }, [loading, refreshLabel, setHeaderAction]);
  const avatar = (id: string, size: number) => {
    const current = bots.find(candidate => candidate.id === id);
    return current ? <BotAvatar bot={current} size={size} state="idle" animated={false} trackPointer={false} />
      : <BotIcon size={size} className="text-ink-secondary" />;
  };

  return <section data-settings-block="token-usage" aria-busy={loading} className="@container/usage flex min-w-0 flex-col gap-4">
    <div className="flex items-start gap-3">
      <div role="group" aria-label={t("tokenUsage.bot")} className="thin-scrollbar flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-1">
        <button type="button" data-token-bot-selection="all" aria-pressed={!selected} disabled={loading || failed} onClick={() => setBotId(null)}
          className={cn("flex min-h-10 shrink-0 items-center gap-2 rounded-xl px-3 text-[13px] text-ink focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-40", !selected ? "bg-ink/[0.06]" : "hover:bg-ink/[0.03]")}>
          <LayoutGrid size={19} aria-hidden="true" />{t("tokenUsage.allBots")}
        </button>
        {recordedBots.map(recorded => {
          const current = bots.find(candidate => candidate.id === recorded.botId);
          const label = current?.name ?? recorded.botName;
          return <button key={recorded.botId} type="button" data-token-bot-selection={recorded.botId} aria-pressed={selected?.botId === recorded.botId}
            disabled={loading || failed} onClick={() => setBotId(recorded.botId)} title={label}
            className={cn("flex min-h-10 min-w-0 max-w-full shrink-0 items-center gap-2 rounded-xl px-3 text-[13px] text-ink focus-visible:outline-2 focus-visible:outline-focus disabled:opacity-40", selected?.botId === recorded.botId ? "bg-ink/[0.06]" : "hover:bg-ink/[0.03]")}>
            <span aria-hidden="true" className="shrink-0">{avatar(recorded.botId, 28)}</span><span className="max-w-36 truncate">{label}</span>
          </button>;
        })}
      </div>
      {!setHeaderAction && <RefreshUsage disabled={loading} label={refreshLabel} onClick={refresh} />}
    </div>
    <div className="flex justify-end"><div className="w-[210px] max-w-full"><Segmented label={t("tokenUsage.period")} attr="data-token-range" value={period} onChange={setPeriod}
      options={(["today", "month", "allTime"] as const).map(value => ({ value, label: t(value === "month" ? "tokenUsage.periodMonth" : `tokenUsage.${value}`), disabled: loading || failed }))} /></div></div>

    <div data-token-summary="" className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4 pb-1">
      <div className="flex min-w-0 items-center gap-4">
        <span aria-hidden="true" className="shrink-0">{selected ? avatar(selected.botId, 56) : <LayoutGrid size={40} className="text-ink-secondary" />}</span>
        <div className="min-w-0">
          <h3 className="break-words text-[16px] font-medium leading-6 text-ink">{name}</h3>
          <div className="mt-1 flex flex-wrap items-baseline gap-x-2 tabular-nums">
            {count(totals?.total, name, "text-[34px] font-semibold leading-[42px] tracking-tight text-ink", missing)}<span className="text-[14px] text-ink-secondary">Tokens</span>
          </div>
          {showShare && <p data-token-workspace-share="" className="mt-1 text-[13px] text-ink-secondary">{t("tokenUsage.workspaceShare", { count: percent(totals.total / workspace.total) })}</p>}
        </div>
      </div>
      {selected && <div data-token-workspace="" className="min-w-0 border-l border-(--settings-edge) pl-5">
        <p className="text-[12px] text-ink-secondary">{t("tokenUsage.workspaceTotal", { period: t(`tokenUsage.${period}`) })}</p>
        <div className="mt-1 flex flex-wrap items-baseline gap-x-1.5 tabular-nums">
          {count(workspace?.total, t("tokenUsage.allBots"), "text-[22px] font-medium leading-7 text-ink", Boolean(workspace && hasMissingTokens(workspace)))}<span className="text-[12px] text-ink-secondary">Tokens</span>
        </div>
      </div>}
    </div>
    {loading && <p role="status" className="text-[13px] text-ink-secondary">{t("tokenUsage.loading")}</p>}
    {failed && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 text-[13px] text-ink-secondary">
      <p>{t("tokenUsage.failed")}</p><button type="button" className="ui-button ui-button-sm rounded-full" onClick={() => setRevision(value => value + 1)}>{t("settings.state.tryAgain")}</button>
    </div>}
    {usage && totals && <>
      {missing && <p role="status" className="text-[13px] leading-5 text-ink-secondary">{t("tokenUsage.incomplete")}</p>}
      {!missing && totals.total === 0 && <p role="status" className="text-[13px] text-ink-secondary">{t(usage.allTime.total === 0 ? "tokenUsage.empty" : "tokenUsage.emptyPeriod")}</p>}
      <section data-token-composition="" aria-label={t("tokenUsage.composition")} className="border-t border-(--settings-edge) pt-4">
        <div className="mb-3 flex items-baseline justify-between gap-3"><h3 className="text-[16px] font-medium leading-6 text-ink">{t("tokenUsage.composition")}</h3><span className="text-[12px] text-ink-secondary">Tokens</span></div>
        <div aria-hidden="true" className="flex h-6 overflow-hidden rounded-md bg-ink/[0.06]">
          {showComposition && tokenUsageParts(totals).map(part => <div key={part.key} data-token-segment={part.key} className={cn("h-full", part.color)} style={{ width: `${part.value / totals.total * 100}%` }} />)}
        </div>
        <dl className="mt-3 grid grid-cols-1 gap-3 @min-[400px]/usage:grid-cols-3">
          {tokenUsageParts(totals).map(part => <div key={part.key} data-token-part={part.key} className="flex min-w-0 items-baseline justify-between gap-x-2 @min-[400px]/usage:block">
            <dt className="flex items-center gap-2 text-[13px] text-ink-secondary"><span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-sm", part.color)} />{t(`tokenUsage.column.${part.key}`)}</dt>
            <dd className="flex flex-wrap items-baseline gap-x-1.5 tabular-nums @min-[400px]/usage:mt-1 @min-[400px]/usage:pl-[18px]">
              {missing ? <span className="text-[20px] text-ink-secondary">—</span> : <TokenUsageNumber value={part.value} label={t(`tokenUsage.column.${part.key}`)} className="text-[20px] font-medium leading-7 text-ink" />}
              {showComposition && <span className="text-[12px] text-ink-secondary">({percent(part.value / totals.total)})</span>}
            </dd>
          </div>)}
        </dl>
        <p className="mt-3 text-[12px] leading-4 text-ink-secondary">{t("tokenUsage.cacheCounting")}</p>
      </section>
      <section data-settings-block="token-usage-bots" aria-label={t("tokenUsage.modelUsage")} className="border-t border-(--settings-edge) pt-4">
        <h3 className="text-[16px] font-medium leading-6 text-ink">{t("tokenUsage.modelUsage")}</h3>
        <TokenUsageBreakdown models={models} totals={totals} />
      </section>
      <footer className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-(--settings-edge) pt-3 text-[11px] leading-4 text-ink-secondary">
        <p>{t("tokenUsage.asOf", { time: new Intl.DateTimeFormat(intlLocale(), { dateStyle: "medium", timeStyle: "short", timeZone: usage.timeZone }).format(new Date(usage.asOf)) })}</p>
        <p>{t("tokenUsage.units")}</p><p className="w-full">{t("tokenUsage.counting", { timeZone: usage.timeZone })}</p>
      </footer>
    </>}
  </section>;
}
