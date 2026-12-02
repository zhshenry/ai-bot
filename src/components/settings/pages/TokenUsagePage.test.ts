// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TokenTotals, TokenUsage } from "../../../../shared/token-usage";
import { setLocale } from "@/lib/i18n";
import { SettingsLook } from "../../SettingsPrimitives";

const request = vi.hoisted(() => vi.fn());
vi.mock("@/state/api", () => ({ api: request }));
import { TokenUsagePage } from "./TokenUsagePage";

const totals = (input = 1000, output = 500, cachedInput = 600): TokenTotals => ({ input, output, cachedInput, total: input + output, partialTurns: 0, unavailableTurns: 0 });
const response = (): TokenUsage => ({ asOf: "2026-12-01T01:00:00Z", timeZone: "Asia/Shanghai", today: totals(100, 50, 60), month: totals(400, 200, 300), allTime: totals() });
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
  it.each(["en", "zh"])("shows exact Token totals without money in %s", async locale => {
    setLocale(locale);
    request.mockResolvedValue(response());
    await mount();
    expect(total("today")).toBe("150");
    expect(total("month")).toBe("600");
    expect(total("allTime")).toBe("1,500");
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
    expect(total("allTime")).toBe("1,500");
    const updated = response(); updated.allTime = totals(2000, 500, 600);
    request.mockResolvedValue(updated);
    await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
    expect(total("allTime")).toBe("2,500");
  });

  it("distinguishes an empty ledger from unreported consumption", async () => {
    const empty = response(); empty.today = totals(0, 0, 0); empty.month = totals(0, 0, 0); empty.allTime = totals(0, 0, 0);
    request.mockResolvedValue(empty);
    await mount();
    expect(total("allTime")).toBe("0");
    expect(host.textContent).toContain("No Token consumption");
    request.mockResolvedValue({ ...empty, allTime: { ...empty.allTime, unavailableTurns: 1 } });
    await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
    expect(host.textContent).toContain("Actual consumption may be higher");
    expect(host.textContent).not.toContain("No Token consumption");
    expect(total("allTime")).toBe("—");
    request.mockResolvedValue({ ...response(), allTime: { ...totals(), partialTurns: 1 } });
    await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
    expect(total("allTime")).toBe("≥ 1,500");
  });
});
