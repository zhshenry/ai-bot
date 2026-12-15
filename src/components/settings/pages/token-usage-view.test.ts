import { describe, expect, it } from "vitest";
import type { BotTokenUsage, ModelTokenUsage } from "../../../../shared/token-usage";
import { formatTokenShare, hasMissingTokens, mergeTokenModels, tokenUsageParts } from "./token-usage-view";

const model: ModelTokenUsage = { key: "a", instanceId: "one", driverKind: "pi-agent", model: "model", input: 1000, output: 20, cachedInput: 800, total: 1020, partialTurns: 0, unavailableTurns: 0 };
const group = (botId: string, models: ModelTokenUsage[]): BotTokenUsage => ({ ...model, botId, botName: botId, models });

describe("Token usage view calculations", () => {
  it.each(["en-US", "zh-CN"])("keeps a nonzero share visible without inflating its bar in %s", locale => {
    expect(formatTokenShare(0.000001, locale)).toBe("< 0.1%");
    expect(formatTokenShare(0, locale)).toBe("0%");
    expect(formatTokenShare(0.001, locale)).toBe("0.1%");
    expect(formatTokenShare(0.84112, locale)).toBe("84.1%");
  });

  it("splits input into cached and uncached parts without changing the total", () => {
    const parts = tokenUsageParts(model);
    expect(parts.map(part => part.value)).toEqual([800, 200, 20]);
    expect(parts.reduce((sum, part) => sum + part.value, 0)).toBe(model.total);
    expect(tokenUsageParts({ ...model, cachedInput: 0 })[1].value).toBe(1000);
  });

  it("combines the same recorded connection and model across Bots without mutating source rows", () => {
    const other = { ...model, input: 2000, output: 30, cachedInput: 1500, total: 2030, partialTurns: 1 };
    const result = mergeTokenModels([group("one", [model]), group("two", [other])]);
    expect(result).toEqual([{ ...model, input: 3000, output: 50, cachedInput: 2300, total: 3050, partialTurns: 1 }]);
    expect(model.total).toBe(1020);
    expect(other.total).toBe(2030);
    expect(hasMissingTokens(result[0]!)).toBe(true);
  });

  it("retains different connections, unidentified models and unavailable records in descending order", () => {
    const connection = { ...model, key: "b", instanceId: "two" };
    const unknown = { ...model, key: "unknown", model: "", input: 0, output: 0, cachedInput: 0, total: 0, unavailableTurns: 1 };
    const result = mergeTokenModels([group("one", [unknown, connection, model])]);
    expect(result.map(row => row.key)).toEqual(["a", "b", "unknown"]);
    expect(result[2]!.unavailableTurns).toBe(1);
    expect(mergeTokenModels([])).toEqual([]);
    expect(hasMissingTokens(model)).toBe(false);
  });
});
