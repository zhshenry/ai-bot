import { Bot as BotIcon, ChevronDown, ChevronRight } from "lucide-react";
import type { BotTokenUsage } from "../../../../shared/token-usage";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStoreSelector } from "@/state/store-select";
import { BotAvatar } from "../../Avatar";
import { TokenUsageNumber } from "./TokenUsageNumber";

const COLUMNS = ["input", "output", "cachedInput", "total"] as const;
const CELL = {
  input: "col-start-1 row-start-2",
  output: "col-start-3 row-start-2",
  cachedInput: "col-start-5 row-start-2",
  total: "col-start-5 row-start-1 font-medium text-ink",
};
const GRID = "grid grid-cols-6 items-start gap-x-2 gap-y-2 @min-[560px]/rows:grid-cols-[minmax(0,1.8fr)_repeat(4,minmax(0,1fr))]";

export function TokenUsageBreakdown({ groups, expanded, onToggle, id }: {
  groups: BotTokenUsage[];
  expanded: Set<string> | null;
  onToggle: (botId: string, open: boolean) => void;
  id: string;
}) {
  const bots = useStoreSelector(state => state.bots);
  return groups.map((group, index) => {
    const bot = bots.find(candidate => candidate.id === group.botId);
    const name = bot?.name ?? group.botName;
    const open = expanded?.has(group.botId) ?? index === 0;
    const incomplete = group.partialTurns > 0 || group.unavailableTurns > 0;
    const panelId = `${id}-${index}`;
    return <div key={group.botId} data-token-bot={group.botId} className="border-t-[0.5px] border-(--settings-edge) first:border-t-0">
      <div className="flex min-h-12 items-center gap-3 px-4 py-1.5">
        <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => onToggle(group.botId, !open)}
          className="flex min-w-0 flex-1 items-center gap-3 text-left">
          {open ? <ChevronDown size={15} className="shrink-0 text-ink-secondary" aria-hidden="true" /> : <ChevronRight size={15} className="shrink-0 text-ink-secondary" aria-hidden="true" />}
          <span aria-hidden="true" className="shrink-0">{bot ? <BotAvatar bot={bot} size={30} state="idle" animated={false} trackPointer={false} />
            : <span className="flex size-[30px] items-center justify-center rounded-full bg-ink/[0.05] text-ink-secondary"><BotIcon size={19} /></span>}</span>
          <span className="flex min-w-0 flex-col">
            <span className="break-words text-[14px] font-medium leading-5 text-ink">{name}</span>
            <span className="text-[12px] leading-4 text-ink-secondary">{t(group.models.length === 1 ? "tokenUsage.oneModel" : "tokenUsage.models", { count: String(group.models.length) })}</span>
          </span>
        </button>
        {incomplete && group.total === 0 ? <span className="text-ink-secondary">—</span>
          : <TokenUsageNumber value={group.total} lowerBound={incomplete} label={name} className="shrink-0 text-[17px] font-medium tabular-nums text-ink" />}
      </div>
      {open && <div id={panelId} role="table" aria-label={t("tokenUsage.modelsOf", { name })} className="px-4 pb-2 @min-[560px]/rows:pl-11">
        <div role="row" className={cn(GRID, "sr-only bg-ink/[0.025] text-[12px] text-ink-secondary @min-[560px]/rows:not-sr-only @min-[560px]/rows:py-1")}>
          <span role="columnheader">{t("tokenUsage.column.model")}</span>
          {COLUMNS.map(column => <span key={column} role="columnheader" className="text-right">{t(`tokenUsage.column.${column}`)}</span>)}
        </div>
        {group.models.map(model => {
          const missing = model.partialTurns > 0 || model.unavailableTurns > 0;
          const sameName = group.models.filter(candidate => candidate.model === model.model).length > 1;
          return <div role="row" key={model.key} data-token-model={model.key} className={cn(GRID, "border-t-[0.5px] border-(--settings-edge) py-3 text-[13px] text-ink-secondary @min-[560px]/rows:py-1.5")}>
            <div role="cell" className="col-span-4 min-w-0 break-words text-ink @min-[560px]/rows:col-span-1">
              {model.model || t("tokenUsage.unknownModel")}
              {sameName && <span className="block break-words text-[11px] text-ink-secondary">{model.instanceId} · {model.driverKind}</span>}
            </div>
            {COLUMNS.map(column => <div key={column} role="cell" className={cn(CELL[column], "col-span-2 min-w-0 text-right tabular-nums @min-[560px]/rows:col-auto @min-[560px]/rows:row-auto @min-[560px]/rows:col-span-1")}>
              {column !== "total" && <span className="mb-0.5 block text-[11px] text-ink-secondary @min-[560px]/rows:hidden">{t(`tokenUsage.column.${column}`)}</span>}
              {missing && model.total === 0 ? "—" : <TokenUsageNumber value={model[column]} lowerBound={column === "total" && missing} label={t(`tokenUsage.column.${column}`)} />}
            </div>)}
          </div>;
        })}
      </div>}
    </div>;
  });
}
