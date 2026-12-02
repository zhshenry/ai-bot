import { describe, expect, it } from "vitest";

import { defaultSentinelOut, isInside } from "./paths.ts";

describe("sentinel paths", () => {
  it("keeps Sentinel's files in the platform's state folder, outside the data dir", () => {
    expect(defaultSentinelOut("C:\\Users\\maus\\.ai-bot", "win32", "C:\\Users\\maus", {})).toBe("C:\\Users\\maus\\AppData\\Local\\ai-bot-sentinel");
    expect(defaultSentinelOut("/home/maus/.ai-bot", "linux", "/home/maus", {})).toBe("/home/maus/.local/state/ai-bot-sentinel");
    expect(defaultSentinelOut("/home/maus/.ai-bot", "linux", "/home/maus", { XDG_STATE_HOME: "/var/state/maus" })).toBe("/var/state/maus/ai-bot-sentinel");
    // a relative XDG_STATE_HOME is invalid by the spec and ignored
    expect(defaultSentinelOut("/home/maus/.ai-bot", "linux", "/home/maus", { XDG_STATE_HOME: "state" })).toBe("/home/maus/.local/state/ai-bot-sentinel");
    expect(defaultSentinelOut("C:\\Users\\maus\\.ai-bot", "win32", "C:\\Users\\maus", { LOCALAPPDATA: "D:\\Local" })).toBe("D:\\Local\\ai-bot-sentinel");
  });

  it("gives any other data dir its own subfolder, the same one every time", () => {
    const other = defaultSentinelOut("/srv/aibot-data", "linux", "/home/maus", {});
    expect(other).toMatch(/^\/home\/maus\/\.local\/state\/ai-bot-sentinel\/data-[0-9a-f]{12}$/);
    expect(defaultSentinelOut("/srv/aibot-data", "linux", "/home/maus", {})).toBe(other);
    expect(defaultSentinelOut("/srv/aibot-data-2", "linux", "/home/maus", {})).not.toBe(other);
  });

  it("knows when a folder is inside another", () => {
    expect(isInside("/d/aibot/sentinel", "/d/aibot", "linux")).toBe(true);
    expect(isInside("/d/aibot", "/d/aibot", "linux")).toBe(true);
    expect(isInside("/d/aibot-sentinel", "/d/aibot", "linux")).toBe(false);
    expect(isInside("/d", "/d/aibot", "linux")).toBe(false);
    expect(isInside("C:\\d\\aibot\\x", "C:\\d\\aibot", "win32")).toBe(true);
  });
});
