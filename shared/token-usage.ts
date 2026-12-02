/** Recorded Token totals. Input includes cache reads and writes; output includes reasoning. */
export interface TokenTotals {
  input: number;
  output: number;
  cachedInput: number;
  total: number;
  partialTurns: number;
  unavailableTurns: number;
}

/** Current-workspace totals through asOf, with calendar periods in the viewer's timeZone. */
export interface TokenUsage {
  asOf: string;
  timeZone: string;
  today: TokenTotals;
  month: TokenTotals;
  allTime: TokenTotals;
}
