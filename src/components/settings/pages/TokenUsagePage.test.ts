// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BotTokenUsage, ModelTokenUsage, TokenTotals, TokenUsage } from "../../../../shared/token-usage";
import { setLocale } from "@/lib/i18n";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/state/api", () => ({ api: request }));
vi.mock("@/state/store-select", () => ({ useStoreSelector: (select: (state: { bots: never[] }) => unknown) => select({ bots: [] }) }));
import { TokenUsagePage } from "./TokenUsagePage";

const totals = (input = 0, output = 0, cachedInput = 0): TokenTotals => ({ input, output, cachedInput, total: input + output, partialTurns: 0, unavailableTurns: 0 });
const sum = (rows: TokenTotals[]): TokenTotals => rows.reduce((result, row) => {
  for (const key of ["input", "output", "cachedInput", "total", "partialTurns", "unavailableTurns"] as const) result[key] += row[key];
  return result;
}, totals());
const model = (name: string, input: number, output: number, cached: number, connection = "demo"): ModelTokenUsage => ({
  ...totals(input, output, cached), key: JSON.stringify([connection, "pi-agent", name]), model: name, instanceId: connection, driverKind: "pi-agent",
});
const group = (botId: string, models: ModelTokenUsage[]): BotTokenUsage => ({ ...sum(models), botId, botName: botId, models });
const response = (): TokenUsage => {
  const today = [group("CODEX监管员", [model("deepseek-flash", 501385, 3807, 432128)])];
  const month = [
    group("CODEX监管员", [model("deepseek-flash", 3000000, 40000, 2600000), model("glm-4.6", 1218000, 22000, 1000000)]),
    group("文案助手", [model("deepseek-flash", 1782000, 18000, 1120000)]),
    group("研究助手", [model("glm-4.6", 241505, 3293, 178432)]),
  ];
  const allTime = [...month, group("历史 Bot", [model("retired-model", 54266, 227, 0)])];
  return { asOf: "2026-12-15T01:00:00Z", timeZone: "Asia/Shanghai", today: sum(today), month: sum(month), allTime: sum(allTime), byBot: { today, month, allTime } };
};
let host: HTMLDivElement, root: Root;
const mount = () => act(async () => root.render(createElement(TokenUsagePage)));
const mainTotal = () => host.querySelector('[data-token-summary] [data-token-total]')?.textContent;
const click = async (selector: string) => act(async () => host.querySelector<HTMLButtonElement>(selector)!.click());

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  request.mockReset();
  setLocale("en");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); setLocale("en"); });

describe("Token usage composition", () => {
  it.each(["en", "zh"])("shows real compact values, composition and scoped model shares in %s", async locale => {
    setLocale(locale);
    request.mockResolvedValue(response());
    await mount();
    expect(mainTotal()).toBe("4.28M");
    expect(host.querySelector('[data-token-range="month"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector('[data-token-bot-selection="CODEX监管员"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector('[data-token-workspace] [data-token-total]')?.textContent).toBe("6.32M");
    expect(host.querySelector('[data-token-workspace-share]')?.textContent).toContain("67.7%");
    expect(host.querySelector('[data-token-part="cachedInput"] button')?.textContent).toBe("3.6M");
    expect(host.querySelector('[data-token-part="uncachedInput"] button')?.textContent).toBe("618K");
    expect(host.querySelector('[data-token-part="output"] button')?.textContent).toBe("62K");
    const segments = [...host.querySelectorAll<HTMLElement>("[data-token-segment]")];
    expect(segments.reduce((value, segment) => value + parseFloat(segment.style.width), 0)).toBeCloseTo(100);
    expect(parseFloat(segments[2]!.style.width)).toBeCloseTo(62000 / 4280000 * 100);
    expect(host.querySelector('[data-token-model-share]')?.textContent).toBe("(71%)");
    expect(host.querySelector('[data-token-summary] button')?.getAttribute("aria-label")).toContain("4,280,000");
    expect(host.textContent).toContain("Asia/Shanghai");
    expect(host.textContent).not.toMatch(/[$¥￥]|USD|cost|billing|金额|费用|账单|tokenUsage\./i);
    expect(host.querySelector("button button")).toBeNull();
  });

  it("distinguishes loading from zero, prevents duplicate refresh, and cancels on exit", async () => {
    request.mockReturnValue(new Promise(() => {}));
    await mount();
    expect(mainTotal()).toBe("—");
    expect(host.querySelector("[role=status]")?.textContent).toContain("Loading");
    expect(host.querySelector<HTMLButtonElement>("[data-token-refresh]")?.disabled).toBe(true);
    expect(host.querySelector("[data-token-composition]")).toBeNull();
    const signal = request.mock.calls[0]![1].signal as AbortSignal;
    expect(request.mock.calls[0]![0]).toMatch(/^\/api\/usage\/tokens\?tz=/);
    await act(async () => root.render(null));
    expect(signal.aborted).toBe(true);
  });

  it("retries a failed read and updates data on explicit refresh", async () => {
    request.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(response());
    await mount();
    expect(host.querySelector("[role=alert]")?.textContent).toContain("Could not read");
    expect(mainTotal()).toBe("—");
    await click("[role=alert] button");
    expect(host.querySelector("[role=alert]")).toBeNull();
    expect(mainTotal()).toBe("4.28M");
    await click('[data-token-bot-selection="all"]');
    const updated = response(); updated.month = totals(2000, 500, 600); updated.byBot.month = [];
    request.mockResolvedValue(updated);
    await click("[data-token-refresh]");
    expect(mainTotal()).toBe("2.5K");
  });

  it("preserves the selected Bot across period changes and refresh, including a period with no usage", async () => {
    request.mockResolvedValue(response());
    await mount();
    await click('[data-token-bot-selection="文案助手"]');
    expect(mainTotal()).toBe("1.8M");
    await click('[data-token-range="today"]');
    expect(mainTotal()).toBe("0");
    expect(host.querySelector('[data-token-bot-selection="文案助手"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector("[role=status]")?.textContent).toContain("No Token consumption recorded for this period");
    expect(host.querySelector("[data-token-segment]")).toBeNull();
    expect(host.textContent).not.toMatch(/NaN|Infinity/);
    expect(request).toHaveBeenCalledTimes(1);
    await click('[data-token-range="month"]');
    const reordered = response(); reordered.byBot.allTime.reverse(); request.mockResolvedValue(reordered);
    await click("[data-token-refresh]");
    expect(mainTotal()).toBe("1.8M");
    expect(host.querySelector('[data-token-bot-selection="文案助手"]')?.getAttribute("aria-pressed")).toBe("true");
  });

  it("aggregates shared models for All Bots and retains historical Bots", async () => {
    request.mockResolvedValue(response());
    await mount();
    await click('[data-token-bot-selection="all"]');
    expect(mainTotal()).toBe("6.32M");
    expect(host.querySelectorAll("[data-token-model]")).toHaveLength(2);
    expect(host.querySelector("[data-token-model]")?.textContent).toContain("4.84M");
    await click('[data-token-range="today"]'); expect(mainTotal()).toBe("505.19K");
    await click('[data-token-range="allTime"]'); expect(mainTotal()).toBe("6.38M");
    expect(host.querySelector('[data-token-summary] button')?.getAttribute("aria-label")).toContain("6,379,291");
    await click('[data-token-bot-selection="历史 Bot"]');
    expect(mainTotal()).toBe("54.49K");
    expect(host.textContent).toContain("retired-model");
  });

  it("distinguishes an empty ledger from missing data and hides unconfirmed charts and percentages", async () => {
    const empty: TokenUsage = { ...response(), today: totals(), month: totals(), allTime: totals(), byBot: { today: [], month: [], allTime: [] } };
    request.mockResolvedValue(empty); await mount();
    expect(mainTotal()).toBe("0");
    expect(host.querySelector("[role=status]")?.textContent).toContain("No Token consumption recorded yet");
    expect(host.querySelectorAll("[data-token-segment]")).toHaveLength(0);
    const unknown = { ...model("", 0, 0, 0), unavailableTurns: 1 };
    const missing = group("unknown Bot", [unknown]);
    request.mockResolvedValue({ ...empty, month: missing, allTime: missing, byBot: { today: [], month: [missing], allTime: [missing] } });
    await click("[data-token-refresh]");
    expect(mainTotal()).toBe("—");
    expect(host.textContent).toContain("Actual consumption may be higher");
    expect(host.querySelector("[data-token-model]")?.textContent).toContain("Unidentified model");
    expect(host.querySelector("[data-token-model-total]")?.textContent).toBe("—");
    const partial = response(); partial.month.partialTurns = 1;
    request.mockResolvedValue(partial); await click("[data-token-refresh]");
    expect(mainTotal()).toBe("≥ 6.32M");
    expect(host.querySelector("[data-token-segment]")).toBeNull();
    expect(host.querySelector("[data-token-model-share]")).toBeNull();
    expect(host.querySelector("[data-token-model-fill]")).toBeNull();
    expect(host.querySelector("[data-token-part] button")).toBeNull();
  });

  it("separates model connections and withholds a Bot's workspace share when workspace usage is incomplete", async () => {
    const data = response();
    const secondConnection = model("deepseek-flash", 100, 20, 10, "another-connection");
    const first = group("CODEX监管员", [...data.byBot.month[0]!.models, secondConnection]);
    data.byBot.month[0] = first; data.byBot.allTime[0] = first;
    data.month = { ...sum(data.byBot.month), unavailableTurns: 1 };
    request.mockResolvedValue(data); await mount();
    expect(host.textContent).toContain("another-connection");
    expect(host.querySelectorAll("[data-token-model]")).toHaveLength(3);
    expect(host.querySelector("[data-token-workspace-share]")).toBeNull();
    expect(host.querySelectorAll("[data-token-segment]")).toHaveLength(3);
    expect(host.querySelectorAll("[data-token-model-share]")).toHaveLength(3);
    expect(host.querySelectorAll("[data-token-model-share]")[2]?.textContent).toBe("(< 0.1%)");
  });
});
