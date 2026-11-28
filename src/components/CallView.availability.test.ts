import { describe, expect, it } from "vitest";

import { callCapabilityHelp } from "@/lib/call-capability";

function capabilities(
  dictation: DesktopCapabilities["dictation"],
  platform: DesktopCapabilities["host"]["platform"] = "win32",
): DesktopCapabilities {
  return {
    host: {
      platform,
      label: "Windows",
      session: "unknown",
      packaged: true,
    },
    windowChrome: "win-caption",
    screenPreview: { available: true, interaction: "direct" },
    dictation,
    localComputer: {
      available: true,
      support: "supported",
      enabled: true,
      status: "ready",
    },
  };
}

describe("call capability guidance", () => {

  it.each(["win32", "linux"] as const)("says taking turns works with bots on this computer from a server's page on %s", (platform) => {
    const help = callCapabilityHelp(capabilities({
      available: false,
      engine: "none",
      onDevice: false,
      reasonCode: "remote-server",
    }, platform), false, null);
    expect(help).toEqual({
      label: "Calls where you take turns work with bots on this computer",
      reason: "They listen from this computer's own window, so only bots on this computer can use them.",
    });
  });

  it("tells a browser user only taking turns needs the desktop app", () => {
    const help = callCapabilityHelp(capabilities({
      available: false,
      engine: "none",
      onDevice: false,
      reasonCode: "desktop-app-required",
    }, "other"), false, null);
    expect(help).toEqual({
      label: "Calls where you take turns need the desktop app",
      reason: "They listen from this computer, so they need MausBot on a Mac, Windows or Linux computer.",
    });
  });

  it("says only taking turns needs the desktop app where the platform has none", () => {
    const help = callCapabilityHelp(capabilities({
      available: false,
      engine: "none",
      onDevice: false,
      reasonCode: "unsupported-platform",
    }, "win32"), false, null);
    expect(help?.label).toBe("Calls where you take turns need the desktop app");
    expect(help).not.toHaveProperty("action");
  });

  

  it("distinguishes a broken local speech service from an unsupported device", () => {
    expect(callCapabilityHelp(capabilities({
      available: true,
      engine: "windows-speech",
      onDevice: true,
    }), false, null)).toEqual({
      label: "Calls aren't available right now",
      reason: "The speech service is unavailable in this app build. Restart or update MausBot.",
    });
  });
});
