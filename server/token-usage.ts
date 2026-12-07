import type { BotTokenUsage, ModelTokenUsage, TokenTotals, TokenUsage, TokenUsagePeriod } from "../shared/token-usage.ts";
import type { UsageRow } from "./usage-ledger.ts";

const count = (value: number | undefined): number => Number.isFinite(value) ? Math.max(0, Math.trunc(value!)) : 0;
const empty = (): TokenTotals => ({ input: 0, output: 0, cachedInput: 0, total: 0, partialTurns: 0, unavailableTurns: 0 });

type BotGroups = Map<string, { bot: BotTokenUsage; namedAt: number; models: Map<string, ModelTokenUsage> }>;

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

function addBot(groups: BotGroups, row: UsageRow, at: number): void {
  let group = groups.get(row.botId);
  if (!group) {
    group = { bot: { ...empty(), botId: row.botId, botName: row.botName || row.botId, models: [] }, namedAt: at, models: new Map() };
    groups.set(row.botId, group);
  }
  if (at >= group.namedAt && row.botName) {
    group.bot.botName = row.botName;
    group.namedAt = at;
  }
  const key = JSON.stringify([row.instanceId, row.driverKind, row.model]);
  let model = group.models.get(key);
  if (!model) {
    model = { ...empty(), key, model: row.model, instanceId: row.instanceId, driverKind: row.driverKind };
    group.models.set(key, model);
  }
  add(group.bot, row);
  add(model, row);
}

function sortedBots(groups: BotGroups): BotTokenUsage[] {
  return [...groups.values()].map(({ bot, models }) => ({
    ...bot,
    models: [...models.values()].sort((a, b) => b.total - a.total || a.key.localeCompare(b.key)),
  })).sort((a, b) => b.total - a.total || a.botId.localeCompare(b.botId));
}

export function summarizeTokenUsage(rows: readonly UsageRow[], timeZone: string, now = new Date()): TokenUsage {
  const format = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  const dayOf = (at: Date) => {
    const parts = Object.fromEntries(format.formatToParts(at).map(part => [part.type, part.value]));
    return `${parts.year}-${parts.month}-${parts.day}`;
  };
  const today = dayOf(now);
  const month = today.slice(0, 7);
  const result: TokenUsage = { asOf: now.toISOString(), timeZone, today: empty(), month: empty(), allTime: empty(), byBot: { today: [], month: [], allTime: [] } };
  const groups: Record<TokenUsagePeriod, BotGroups> = { today: new Map(), month: new Map(), allTime: new Map() };
  for (const row of rows) {
    const at = new Date(row.at);
    if (!Number.isFinite(at.getTime()) || at > now) continue;
    add(result.allTime, row);
    addBot(groups.allTime, row, at.getTime());
    const day = dayOf(at);
    if (day.slice(0, 7) === month) {
      add(result.month, row);
      addBot(groups.month, row, at.getTime());
    }
    if (day === today) {
      add(result.today, row);
      addBot(groups.today, row, at.getTime());
    }
  }
  for (const period of ["today", "month", "allTime"] as const) result.byBot[period] = sortedBots(groups[period]);
  return result;
}
