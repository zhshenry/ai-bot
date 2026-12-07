// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BotTokenUsage, TokenTotals, TokenUsage } from "../../../../shared/token-usage";
import { setLocale } from "@/lib/i18n";
import { SettingsLook } from "../../SettingsPrimitives";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/state/api", () => ({ api: request }));
vi.mock("@/state/store-select", () => ({ useStoreSelector: (select: (state: { bots: never[] }) => unknown) => select({ bots: [] }) }));
import { TokenUsagePage } from "./TokenUsagePage";

const totals = (input = 1000, output = 500, cachedInput = 600): TokenTotals => ({ input, output, cachedInput, total: input + output, partialTurns: 0, unavailableTurns: 0 });
const response = (): TokenUsage => ({ asOf: "2026-12-01T01:00:00Z", timeZone: "Asia/Shanghai", today: totals(100, 50, 60), month: totals(400, 200, 300), allTime: totals(), byBot: { today: [], month: [], allTime: [] } });
const group = (botId: string, extra: Partial<BotTokenUsage> = {}): BotTokenUsage => ({ ...totals(), botId, botName: botId, models: [
  { ...totals(), key: `${botId}-model`, model: "first-model", instanceId: "connection", driverKind: "pi-agent" },
], ...extra });
let host: HTMLDivElement, root: Root;
const mount = () => act(async () => root.render(createElement(SettingsLook.Provider, { value: true }, createElement(TokenUsagePage))));
const total = (period: string) => host.querySelector(`[data-token-period="${period}"] [data-token-total]`)?.textContent;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  request.mockReset();
  setLocale("en");
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); setLocale("en"); });

describe("Token usage Settings page", () => {
  it.each(["en", "zh"])("shows compact counts and accessible exact totals without money in %s", async locale => {
    setLocale(locale);
    request.mockResolvedValue(response());
    await mount();
    expect(total("today")).toBe("150");
    expect(total("month")).toBe("600");
    expect(total("allTime")).toBe("1.5K");
    expect(host.querySelector('[data-token-period="allTime"] [data-token-total]')?.getAttribute("aria-label")).toContain("1,500");
    expect(host.textContent).toContain("600");
    expect(host.textContent).toContain("Asia/Shanghai");
    expect(host.textContent).not.toMatch(/[$¥￥]|USD|cost|billing|金额|费用|账单/i);
    expect(host.querySelector("[data-settings-rows]")).not.toBeNull();
    expect(host.textContent).not.toContain("tokenUsage.");
  });

  it("keeps loading distinct from zero, prevents duplicate refresh, and cancels on exit", async () => {
    request.mockReturnValue(new Promise(() => {}));
    await mount();
    expect([...host.querySelectorAll("[data-token-total]")].map(node => node.textContent)).toEqual(["—", "—", "—"]);
    expect(host.querySelector("[role=status]")?.textContent).toContain("Loading");
    expect(host.querySelector("button")?.disabled).toBe(true);
    const signal = request.mock.calls[0]![1].signal as AbortSignal;
    expect(request.mock.calls[0]![0]).toMatch(/^\/api\/usage\/tokens\?tz=/);
    await act(async () => root.render(null));
    expect(signal.aborted).toBe(true);
  });

  it("offers retry after an error and refreshes the recorded totals", async () => {
    request.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(response());
    await mount();
    expect(host.querySelector("[role=alert]")?.textContent).toContain("Could not read");
    expect(total("allTime")).toBe("—");
    await act(async () => host.querySelector<HTMLButtonElement>("[role=alert] button")!.click());
    expect(host.querySelector("[role=alert]")).toBeNull();
    expect(total("allTime")).toBe("1.5K");
    const updated = response(); updated.allTime = totals(2000, 500, 600);
    request.mockResolvedValue(updated);
    await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
    expect(total("allTime")).toBe("2.5K");
  });

  it("distinguishes an empty ledger from unreported consumption", async () => {
    const empty = response(); empty.today = totals(0, 0, 0); empty.month = totals(0, 0, 0); empty.allTime = totals(0, 0, 0);
    request.mockResolvedValue(empty);
    await mount();
    expect(total("allTime")).toBe("0");
    expect(host.textContent).toContain("No Token consumption");
    expect(host.querySelector('[data-settings-block="token-usage-bots"] [data-settings-rows] [role="status"]')?.textContent).toContain("No Token consumption recorded for this period");
    request.mockResolvedValue({ ...empty, allTime: { ...empty.allTime, unavailableTurns: 1 } });
    await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
    expect(host.textContent).toContain("Actual consumption may be higher");
    expect(host.querySelector('[data-settings-block="token-usage"]')?.textContent).not.toContain("No Token consumption");
    expect(total("allTime")).toBe("—");
    request.mockResolvedValue({ ...response(), allTime: { ...totals(), partialTurns: 1 } });
    await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
    expect(total("allTime")).toBe("≥ 1.5K");
  });

  it("defaults to this month and the first Bot, switches periods without requests, and preserves expanded Bots on refresh", async () => {
    const data = response();
    data.byBot = { today: [group("today")], month: [group("first"), group("second")], allTime: [group("retired")] };
    request.mockResolvedValue(data);
    await mount();
    const header = (botId: string) => host.querySelector<HTMLButtonElement>(`[data-token-bot="${botId}"] button[aria-expanded]`)!;
    expect(host.querySelector('[data-token-range="month"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(header("first").getAttribute("aria-expanded")).toBe("true");
    expect(header("second").getAttribute("aria-expanded")).toBe("false");
    expect(host.querySelectorAll('[role="table"]')).toHaveLength(1);
    await act(async () => header("second").click());
    await act(async () => header("first").click());
    await act(async () => host.querySelector<HTMLButtonElement>('[data-token-range="today"]')!.click());
    expect(host.querySelector('[data-token-bot="today"]')).not.toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
    await act(async () => host.querySelector<HTMLButtonElement>('[data-token-range="month"]')!.click());
    expect(header("first").getAttribute("aria-expanded")).toBe("false");
    expect(header("second").getAttribute("aria-expanded")).toBe("true");
    request.mockResolvedValue({ ...data, byBot: { ...data.byBot, month: [...data.byBot.month].reverse() } });
    await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
    expect(header("second").getAttribute("aria-expanded")).toBe("true");
    expect(header("first").getAttribute("aria-expanded")).toBe("false");
  });

  it("distinguishes same-named model connections and preserves unknown or missing usage", async () => {
    const data = response();
    data.byBot.month = [group("history", { models: [
      { ...totals(), key: "a", model: "same-model", instanceId: "connection-a", driverKind: "pi-agent" },
      { ...totals(), key: "b", model: "same-model", instanceId: "connection-b", driverKind: "pi-agent" },
      { ...totals(0, 0, 0), key: "unknown", model: "", instanceId: "removed", driverKind: "old", unavailableTurns: 1 },
    ] })];
    request.mockResolvedValue(data);
    await mount();
    expect(host.textContent).toContain("connection-a");
    expect(host.textContent).toContain("connection-b");
    expect(host.querySelector('[data-token-model="unknown"]')?.textContent).toContain("Unidentified model");
    expect(host.querySelector('[data-token-model="unknown"] [data-token-count]')).toBeNull();
    expect(host.querySelectorAll('[data-token-model="unknown"] [role="cell"]')).toHaveLength(5);
    await act(async () => host.querySelector<HTMLButtonElement>('[data-token-range="allTime"]')!.click());
    expect(host.textContent).toContain("No Token consumption recorded for this period");
  });
});
