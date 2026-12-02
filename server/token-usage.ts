import type { TokenTotals, TokenUsage } from "../shared/token-usage.ts";
import type { UsageRow } from "./usage-ledger.ts";

const count = (value: number | undefined): number => Number.isFinite(value) ? Math.max(0, Math.trunc(value!)) : 0;
const empty = (): TokenTotals => ({ input: 0, output: 0, cachedInput: 0, total: 0, partialTurns: 0, unavailableTurns: 0 });

function add(totals: TokenTotals, row: UsageRow): void {
  if (row.usageStatus === "unavailable") {
    totals.unavailableTurns++;
    return;
  }
  const input = count(row.input);
  const output = count(row.output);
  totals.input += input;
  totals.output += output;
  totals.cachedInput += Math.min(input, count(row.cachedInput));
  totals.total += input + output;
  if (row.usageStatus === "partial") totals.partialTurns++;
}

export function summarizeTokenUsage(rows: readonly UsageRow[], timeZone: string, now = new Date()): TokenUsage {
  const format = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const dayOf = (at: Date) => {
    const parts = Object.fromEntries(format.formatToParts(at).map(part => [part.type, part.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  };
  const today = dayOf(now);
  const month = today.slice(0, 7);
  const result: TokenUsage = { asOf: now.toISOString(), timeZone, today: empty(), month: empty(), allTime: empty() };
  for (const row of rows) {
    const at = new Date(row.at);
    if (!Number.isFinite(at.getTime()) || at > now) continue;
    add(result.allTime, row);
    const day = dayOf(at);
    if (day.slice(0, 7) === month) add(result.month, row);
    if (day === today) add(result.today, row);
  }
  return result;
}
