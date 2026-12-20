import { describe, expect, it, vi } from "vitest";

import { HoldClock, holdLimits } from "./hold.ts";

it("reminds without returning control and preserves disconnect cleanup", () => {
  vi.useFakeTimers();
  try {
    const warn = vi.fn(), end = vi.fn();
    const clock = new HoldClock(end, { graceMs: 120000, idleMs: 60000 }, warn);
    clock.used();
    clock.watched(true);
    vi.advanceTimersByTime(60000);
    expect(warn).toHaveBeenCalledOnce();
    expect(end).not.toHaveBeenCalled();
    expect(clock.reminding).toBe(true);
    clock.used();
    expect(clock.reminding).toBe(false);
    vi.advanceTimersByTime(15000);
    expect(end).not.toHaveBeenCalled();
    vi.advanceTimersByTime(45000);
    expect(warn).toHaveBeenCalledTimes(3);
    expect(clock.reminding).toBe(true);
    vi.advanceTimersByTime(300000);
    expect(end).not.toHaveBeenCalled();
    clock.watched(false);
    vi.advanceTimersByTime(120000);
    expect(end).toHaveBeenCalledOnce();
  } finally { vi.useRealTimers(); }
});

describe("browser control reminders and disconnect grace", () => {
  it("is five minutes without input by default, with two minutes' grace once their views went", () => {
    expect(holdLimits({})).toEqual({ graceMs: 120_000, idleMs: 300_000 });
  });

  it("takes an idle reminder interval from one minute to an hour from the environment", () => {
    expect(holdLimits({ AI_BOT_BROWSER_HOLD_IDLE_MS: "1800000" }).idleMs).toBe(1_800_000);
    expect(holdLimits({ AI_BOT_BROWSER_HOLD_IDLE_MS: "60000" }).idleMs).toBe(60_000);
  });

  it.each(["", "abc", "1000", "7200000", "-5"])("keeps five minutes for %j", (value) => {
    expect(holdLimits({ AI_BOT_BROWSER_HOLD_IDLE_MS: value }).idleMs).toBe(300_000);
  });
});
