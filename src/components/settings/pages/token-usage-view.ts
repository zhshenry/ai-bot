import type { BotTokenUsage, ModelTokenUsage, TokenTotals } from "../../../../shared/token-usage";

export function tokenUsageParts(totals: TokenTotals) {
  return [
    { key: "cachedInput", value: totals.cachedInput, color: "bg-(--token-usage-cache)" },
    { key: "uncachedInput", value: totals.input - totals.cachedInput, color: "bg-(--token-usage-input)" },
    { key: "output", value: totals.output, color: "bg-(--token-usage-output)" },
  ] as const;
}

export function mergeTokenModels(groups: BotTokenUsage[]): ModelTokenUsage[] {
  const models = new Map<string, ModelTokenUsage>();
  for (const group of groups) {
    for (const model of group.models) {
      const current = models.get(model.key);
      if (!current) models.set(model.key, { ...model });
      else for (const key of ["input", "output", "cachedInput", "total", "partialTurns", "unavailableTurns"] as const) current[key] += model[key];
    }
  }
  return [...models.values()].sort((a, b) => b.total - a.total || a.key.localeCompare(b.key));
}

export function hasMissingTokens(totals: TokenTotals): boolean {
  return totals.partialTurns > 0 || totals.unavailableTurns > 0;
}

export function formatTokenShare(share: number, locale: string): string {
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  return share > 0 && share < 0.001 ? `< ${percent.format(0.001)}` : percent.format(share);
}
