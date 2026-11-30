import { describe, expect, it, vi } from "vitest";
import { DESKTOP_COMPANION_FIELD, MANAGED_COMPANION_HOST_SUFFIXES, desktopCompanionAccess, normalizeDesktopCompanionEndpoint, pairDesktopCompanion, withoutDesktopCompanionAccess } from "./desktop-companion-client.mjs";

describe("retired managed companion hosts", () => {
  const endpoints = ["https://c-0123456789abcdef0123456789abcdef.openmausbot.com", "https://c-0123456789abcdef0123456789abcdef.mausbot.si", "https://example.net", "http://127.0.0.1:8799"];
  it("rejects stored addresses and leaves unrelated encrypted credentials intact", () => {
    expect(MANAGED_COMPANION_HOST_SUFFIXES).toEqual([]);
    for (const endpoint of endpoints) {
      const credentials = { key: "preserved", [DESKTOP_COMPANION_FIELD]: { endpoint, token: `aibot_${"a".repeat(43)}`, deviceId: "123e4567-e89b-12d3-a456-426614174000", serverName: "Old host" } };
      expect(normalizeDesktopCompanionEndpoint(endpoint)).toBe("");
      expect(desktopCompanionAccess(credentials)).toBeNull();
      expect(withoutDesktopCompanionAccess(credentials)).toEqual({ key: "preserved" });
    }
  });
  it("never sends a pairing request to a retired or unconfigured host", async () => {
    const fetchImpl = vi.fn();
    for (const endpoint of endpoints) await expect(pairDesktopCompanion({ endpoint, code: "123456", deviceName: "Fixture", fetchImpl })).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
