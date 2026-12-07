/** Recorded Token totals. Input includes cache reads and writes; output includes reasoning. */
export interface TokenTotals {
  input: number;
  output: number;
  cachedInput: number;
  total: number;
  partialTurns: number;
  unavailableTurns: number;
}

export type TokenUsagePeriod = "today" | "month" | "allTime";

/** Usage attributed to the model and connection recorded by the ledger. */
export interface ModelTokenUsage extends TokenTotals {
  key: string;
  model: string;
  instanceId: string;
  driverKind: string;
}

/** A Bot's recorded usage, including models and connections no longer configured. */
export interface BotTokenUsage extends TokenTotals {
  botId: string;
  botName: string;
  models: ModelTokenUsage[];
}

/** Current-workspace totals through asOf, with calendar periods in the viewer's timeZone. */
export interface TokenUsage {
  asOf: string;
  timeZone: string;
  today: TokenTotals;
  month: TokenTotals;
  allTime: TokenTotals;
  byBot: Record<TokenUsagePeriod, BotTokenUsage[]>;
}
