import { beforeEach, describe, expect, it, vi } from "vitest";

const fixture = vi.hoisted(() => ({ api: vi.fn(), disk: vi.fn(), write: vi.fn() }));
vi.mock("@/state/store", () => ({ api: fixture.api }));
vi.mock("@/lib/connected-apps-cache", () => ({ readCachedInventory: fixture.disk, writeCachedInventory: fixture.write }));

const old = { email: { connected: true } };
const current = { email: { connected: false } };

beforeEach(() => {
  vi.resetModules();
  vi.resetAllMocks();
  fixture.disk.mockReturnValue({ at: 1, services: old });
});

describe("connected app refresh failures", () => {
  it("keeps the memory cache non-authoritative after a rejected forced refresh", async () => {
    const { rememberConnectorStatus, preloadConnectedApps, connectorStatusMemory } = await import("./connected-apps");
    rememberConnectorStatus(current, true);
    fixture.api.mockRejectedValue(new Error("offline"));
    expect(await preloadConnectedApps(true)).toEqual({ services: current, authoritative: false });
    expect(connectorStatusMemory()).toEqual({ services: current, authoritative: false });
    expect(await preloadConnectedApps()).toEqual({ services: current, authoritative: false });
  });

  it("keeps newer panel state when the mailbox status cannot be read", async () => {
    const { rememberConnectorStatus, preloadConnectedApps } = await import("./connected-apps");
    rememberConnectorStatus(current, true);
    fixture.api.mockRejectedValue(Object.assign(new Error("Mailbox credential store unavailable"), { status: 503 }));
    expect(await preloadConnectedApps(true)).toEqual({ services: current, authoritative: false });
    expect(fixture.write).not.toHaveBeenCalled();
  });

  it("does not expose cached mailbox state or retry after the server refuses admin scope", async () => {
    const { rememberConnectorStatus, preloadConnectedApps, connectorStatusMemory } = await import("./connected-apps");
    rememberConnectorStatus(old, true);
    fixture.api.mockRejectedValue(Object.assign(new Error("This session lacks the admin scope"), { status: 403 }));
    for (let turn = 0; turn < 2; turn++) expect(await preloadConnectedApps(true)).toEqual({ services: {}, authoritative: true, refused: true });
    expect(await preloadConnectedApps()).toEqual({ services: {}, authoritative: true, refused: true });
    expect(connectorStatusMemory()).toBeNull();
    expect(fixture.api).toHaveBeenCalledOnce();
    expect(fixture.write).not.toHaveBeenCalled();
  });

  it("uses saved inventory when the page has not read any live state", async () => {
    const { preloadConnectedApps } = await import("./connected-apps");
    fixture.api.mockRejectedValue(new Error("offline"));
    expect(await preloadConnectedApps()).toEqual({ services: old, authoritative: false });
  });

  it("restores an authoritative cache after a complete successful refresh", async () => {
    const { rememberConnectorStatus, preloadConnectedApps, connectorStatusMemory } = await import("./connected-apps");
    rememberConnectorStatus(current, true);
    fixture.api.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ state: "connected", accounts: [] });
    await preloadConnectedApps(true);
    expect(await preloadConnectedApps(true)).toEqual({ services: old, authoritative: true });
    expect(connectorStatusMemory()).toEqual({ services: old, authoritative: true });
    expect(fixture.write).toHaveBeenCalledExactlyOnceWith(old, expect.any(Number));
  });

  it("asks the server to read anew only for a forced refresh", async () => {
    const { preloadConnectedApps } = await import("./connected-apps");
    fixture.api.mockResolvedValue({ state: "signed-out", accounts: [] });
    await preloadConnectedApps();
    await preloadConnectedApps(true);
    await preloadConnectedApps(true, true);
    expect(fixture.api.mock.calls).toEqual([
      ["/api/email", undefined],
      ["/api/email", { headers: { "cache-control": "no-cache" } }],
      ["/api/email", { headers: { "cache-control": "no-cache" }, background: true }],
    ]);
  });
});
