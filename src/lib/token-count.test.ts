import { describe, expect, it } from "vitest";
import { formatTokenCount } from "./token-count";

describe("compact settings Token counts", () => {
  it.each([
    [0, "0"], [847, "847"], [999, "999"], [1000, "1K"], [3807, "3.81K"],
    [505192, "505.19K"], [999994, "999.99K"], [999995, "1M"], [999999, "1M"],
    [1000000, "1M"], [6324798, "6.32M"], [6379291, "6.38M"], [1000000000, "1,000M"],
  ])("formats %i as %s without a 1,000K boundary", (value, expected) => {
    expect(formatTokenCount(value, "en-US")).toBe(expected);
    expect(formatTokenCount(value, "zh-CN")).toBe(expected);
  });

  it("never rounds a lower bound above its known count", () => {
    expect(formatTokenCount(3807, "en-US", true)).toBe("3.8K");
    expect(formatTokenCount(999999, "en-US", true)).toBe("999.99K");
    expect(formatTokenCount(6329999, "en-US", true)).toBe("6.32M");
    expect(formatTokenCount(3, "en-US", true)).toBe("3");
    expect(formatTokenCount(12345, "de-DE")).toBe("12,35K");
  });
});
