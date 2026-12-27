import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, ApiError } from "@/state/api";
import type { InstanceInfo } from "@/state/store";
import type { ConnectorPackageStatus } from "../../shared/connector-packages";
import {
  clearPendingPluginsIntent,
  firstChangeLine,
  getConnectorUpdatesSnapshot,
  getPendingPluginsIntent,
  refreshConnectorUpdates,
  resetConnectorUpdatesForTest,
  setPendingPluginsIntent,
  summarizeConnectorUpdates,
  syncConnectorUpdatesFromPanel,
} from "./connector-updates";

vi.mock("@/state/api", async original => ({
  ...await original<typeof import("@/state/api")>(),
  api: vi.fn(),
}));
vi.mock("@/lib/connected-apps", () => ({
  preloadConnectedApps: vi.fn(async () => ({ services: { email: { connected: false } }, authoritative: true })),
}));

const installedUpdate = (version: string, available: string, extra: Partial<ConnectorPackageStatus> = {}): ConnectorPackageStatus => ({
  configured: true,
  installed: { version, enabled: true, revoked: false },
  available: { version: available, changes: "- Improve startup speed\n- Fix edge case", bytes: 4096 },
  ...extra,
});

const legacyOffer = (available: string, extra: Partial<ConnectorPackageStatus> = {}): ConnectorPackageStatus => ({
  configured: true,
  available: { version: available, changes: "• Migrate to managed package", bytes: 2048 },
  ...extra,
});

const codexInstance = (instanceId: string, connected = true): InstanceInfo => ({
  instanceId,
  driverKind: "codex-cli",
  cliConnected: connected,
  snapshot: { version: "1.0.0" },
} as unknown as InstanceInfo);

beforeEach(() => {
  vi.clearAllMocks();
  resetConnectorUpdatesForTest();
});

afterEach(() => {
  resetConnectorUpdatesForTest();
});

describe("summarizeConnectorUpdates", () => {
  it("deduplicates multi-source products to match PluginsPanel product counts", () => {
    const result = summarizeConnectorUpdates({
      packages: { public: true, enterprise: true },
      connections: new Set(["workbuddy-desktop"]),
      instances: [codexInstance("codex", true), codexInstance("codex-desktop", true)],
      versions: {
        codex: installedUpdate("1.0.0", "1.1.0"),
        "codex-desktop": installedUpdate("1.0.0", "1.1.0", { inUse: true }),
        "workbuddy-desktop": installedUpdate("1.0.0", "1.2.0"),
        "workbuddy-code": installedUpdate("1.0.0", "1.2.0"),
        github: installedUpdate("1.0.0", "1.0.1"),
      },
    });
    expect(result.count).toBe(4);
    expect(result.offline).toBe(false);
    expect(result.items.map(item => [item.product, item.sourceCount, item.inUse])).toEqual([
      ["github", 1, false],
      ["workbuddy-desktop", 1, false],
      ["cli-codex", 2, true],
      ["cli-workbuddy-code", 1, false],
    ]);
    expect(result.items[0]!.changes).toBe("Improve startup speed");
  });

  it("never counts uninstalled and disconnected apps, disabled/revoked/removed packages, or equal versions", () => {
    const result = summarizeConnectorUpdates({
      packages: { public: true, enterprise: false },
      connections: new Set(["gmail"]),
      instances: [],
      versions: {
        github: legacyOffer("1.1.0"),
        gmail: legacyOffer("1.1.0"),
        mcd: { configured: true, installed: { version: "1.0.0", enabled: false, revoked: false }, available: { version: "1.1.0", changes: "", bytes: 100 } },
        luckin: { configured: true, installed: { version: "1.0.0", enabled: true, revoked: true }, available: { version: "1.1.0", changes: "", bytes: 100 } },
        amap: { configured: true, installed: { version: "1.0.0", enabled: true, revoked: false }, available: { version: "1.1.0", changes: "", bytes: 100 }, removed: true },
        didi: installedUpdate("1.1.0", "1.1.0"),
      },
    });
    expect(result.count).toBe(1);
    expect(result.items.map(item => item.id)).toEqual(["gmail"]);
    expect(result.items[0]!.current).toBeUndefined();
    expect(result.items[0]!.version).toBe("1.1.0");
  });

  it("includes managed dynamic apps and flags reauthorization when bound or connected", () => {
    const result = summarizeConnectorUpdates({
      packages: { public: false, enterprise: false },
      connections: new Set(),
      instances: [],
      versions: {},
      dynamicApps: [
        {
          id: "enterprise:orders",
          name: "Orders",
          sources: [
            { key: "enterprise:orders:mcp", update: true, version: "1.0.0", available: "1.2.0", connected: true, enabled: true },
            { key: "enterprise:orders:web", update: true, version: "1.0.0", available: "1.2.0", connected: false, enabled: true },
          ],
        },
        {
          id: "enterprise:disabled",
          name: "Disabled",
          sources: [
            { key: "enterprise:disabled:mcp", update: true, version: "1.0.0", available: "1.2.0", connected: true, enabled: false },
          ],
        },
      ],
    });
    expect(result.count).toBe(1);
    expect(result.items[0]).toMatchObject({
      product: "enterprise:orders",
      name: "Orders",
      sourceCount: 2,
      reauthorize: true,
      detailTarget: { kind: "dynamic", id: "enterprise:orders" },
    });
  });

  it("does not count uninstalled or unavailable managed sources with stale update flags", () => {
    const result = summarizeConnectorUpdates({
      versions: {}, packages: { public: true, enterprise: false }, connections: new Set(), instances: [],
      dynamicApps: [{ id: "public:travel", name: "Travel", sources: [
        { key: "public:travel-mcp", update: true, connected: false, available: "1.1.0" },
        { key: "public:travel-skill", update: true, connected: false, version: "1.0.0" },
      ] }],
    });
    expect(result.count).toBe(0);
    expect(result.items).toEqual([]);
  });

  it("counts independent app skills as components and trusts the verified grant diff for bound accounts", () => {
    const source = { update: true, version: "1.0.0", available: "1.1.0", connected: true, enabled: true, reauthorize: false };
    const result = summarizeConnectorUpdates({
      versions: {}, packages: { public: true, enterprise: false }, connections: new Set(), instances: [],
      dynamicApps: [{ id: "public:travel", name: "Travel", sources: [
        { ...source, key: "public:travel-mcp", addedCapabilities: ["Read invoices"] },
        { ...source, key: "public:travel-skill", connected: false },
      ] }],
    });
    expect(result.count).toBe(1);
    expect(result.items[0]).toMatchObject({ sourceCount: 2, reauthorize: false, addedCapabilities: ["Read invoices"] });
  });

  it("reports offline cleanly with zero false updates, while keeping verified public updates if only enterprise is offline", () => {
    const allOffline = summarizeConnectorUpdates({
      packages: { public: true, enterprise: true },
      connections: new Set(),
      instances: [],
      versions: {
        codex: { configured: true, installed: { version: "1.0.0", enabled: true, revoked: false }, offline: true },
        codehub: { configured: true, offline: true },
      },
    });
    expect(allOffline).toEqual({ count: 0, items: [], offline: true });

    const partialOffline = summarizeConnectorUpdates({
      packages: { public: true, enterprise: true },
      connections: new Set(),
      instances: [],
      versions: {
        codex: installedUpdate("1.0.0", "1.1.0"),
        codehub: { configured: true, offline: true },
      },
    });
    expect(partialOffline.count).toBe(1);
    expect(partialOffline.offline).toBe(false);
  });

  it("extracts a clean single-line summary from multiline changelog text", () => {
    expect(firstChangeLine("\n  - First fix\n  - Second fix")).toBe("First fix");
    expect(firstChangeLine("• Bullet note")).toBe("Bullet note");
    expect(firstChangeLine("   \n  ")).toBeUndefined();
  });
});

describe("refreshConnectorUpdates and panel sync", () => {
  it("separates enterprise connectivity from public outages and verification failures across panel refreshes", () => {
    const panel = {
      ready: true, packages: { public: true, enterprise: true }, connections: new Set(["codehub"]), instances: [],
    };
    const codex = installedUpdate("1.0.0", "1.0.0");
    const codehub = installedUpdate("1.0.0", "1.0.0", { offline: true, problem: "dns" });
    syncConnectorUpdatesFromPanel({ ...panel, versions: { codex, codehub } });
    expect(getConnectorUpdatesSnapshot()).toMatchObject({ count: 0, offline: true, offlineSource: "enterprise" });
    for (const problem of ["signature", "integrity", "certificate", "catalogExpired", "catalogRollback"] as const) {
      syncConnectorUpdatesFromPanel({ ...panel, versions: { codex, codehub: { ...codehub, problem } } });
      expect(getConnectorUpdatesSnapshot().offlineSource).toBeUndefined();
      expect(getConnectorUpdatesSnapshot().offline).toBe(true);
    }
    syncConnectorUpdatesFromPanel({ ...panel, versions: { codex: { ...codex, offline: true }, codehub } });
    expect(getConnectorUpdatesSnapshot().offlineSource).toBeUndefined();
    expect(getConnectorUpdatesSnapshot().offline).toBe(true);
    syncConnectorUpdatesFromPanel({ ...panel, versions: { codex: installedUpdate("1.0.0", "1.1.0"), codehub } });
    expect(getConnectorUpdatesSnapshot()).toMatchObject({ count: 1, offline: false });
    expect(getConnectorUpdatesSnapshot().offlineSource).toBeUndefined();
  });

  it("keeps checking both sources and distinguishes enterprise timeouts from public failures", async () => {
    const calls: string[] = [];
    let unavailable = "enterprise";
    vi.mocked(api).mockImplementation(async url => {
      if (url === "/api/mcp/servers") return { connectorPackages: true, enterpriseConnectorPackages: true };
      if (url === "/api/managed-apps") return { apps: [] };
      const source = new URL(url, "https://test.invalid").searchParams.get("source")!;
      calls.push(source);
      if (source === unavailable) throw new Error("timeout");
      return { packages: { [source === "public" ? "codex" : "welink"]: { configured: true, offline: false } } };
    });
    expect(await refreshConnectorUpdates()).toMatchObject({ offline: true, offlineSource: "enterprise" });
    unavailable = "public";
    const next = await refreshConnectorUpdates({ force: true });
    expect(next.offline).toBe(true);
    expect(next.offlineSource).toBe("public");
    expect(calls).toEqual(["public", "enterprise", "public", "enterprise"]);
  });

  it("performs read-only metadata checks only and passes refresh=1 only on manual force", async () => {
    const calls: Array<{ url: string; method: string }> = [];
    vi.mocked(api).mockImplementation(async (url, init) => {
      calls.push({ url, method: init?.method ?? "GET" });
      if (url === "/api/mcp/servers") {
        return { servers: [], connectorPackages: true, enterpriseConnectorPackages: false };
      }
      if (url.startsWith("/api/connector-packages?includeAvailable=1&source=public")) {
        return { packages: { github: installedUpdate("1.0.0", "1.1.0") } };
      }
      if (url === "/api/managed-apps") return { apps: [] };
      return {};
    });

    const first = await refreshConnectorUpdates({ instances: [], messaging: false });
    expect(first.count).toBe(1);
    expect(first.supported).toBe(true);
    expect(calls.map(c => `${c.method} ${c.url}`)).toEqual([
      "GET /api/mcp/servers",
      "GET /api/connector-packages?includeAvailable=1&source=public",
      "GET /api/managed-apps",
    ]);

    calls.length = 0;
    await refreshConnectorUpdates({ instances: [], messaging: false });
    expect(calls).toEqual([]);

    await refreshConnectorUpdates({ force: true, instances: [], messaging: false });
    expect(calls.map(c => `${c.method} ${c.url}`)).toEqual([
      "GET /api/mcp/servers",
      "GET /api/connector-packages?includeAvailable=1&source=public&refresh=1",
      "POST /api/managed-apps",
    ]);
  });

  it("treats 403 owner-only refusal as unsupported rather than offline", async () => {
    vi.mocked(api).mockRejectedValue(new ApiError("Forbidden", 403));
    const snap = await refreshConnectorUpdates({ force: true, instances: [], messaging: false });
    expect(snap.supported).toBe(false);
    expect(snap.offline).toBe(false);
    expect(snap.count).toBe(0);
  });

  it("syncs panel updates immediately on ready and clears after single-item deduction", () => {
    syncConnectorUpdatesFromPanel({
      ready: false,
      packages: { public: true, enterprise: false },
      connections: new Set(),
      instances: [],
      versions: { github: installedUpdate("1.0.0", "1.1.0") },
    });
    expect(getConnectorUpdatesSnapshot().count).toBe(0);

    syncConnectorUpdatesFromPanel({
      ready: true,
      packages: { public: true, enterprise: false },
      connections: new Set(),
      instances: [],
      versions: { github: installedUpdate("1.0.0", "1.1.0") },
    });
    expect(getConnectorUpdatesSnapshot().count).toBe(1);

    syncConnectorUpdatesFromPanel({
      ready: true,
      packages: { public: true, enterprise: false },
      connections: new Set(),
      instances: [],
      versions: { github: installedUpdate("1.1.0", "1.1.0") },
    });
    expect(getConnectorUpdatesSnapshot().count).toBe(0);
  });

  it("tracks and clears pending plugins routing intent cleanly", () => {
    const intent = setPendingPluginsIntent({ filter: "updates", openBatchUpgrade: true });
    expect(getPendingPluginsIntent()).toEqual(intent);
    clearPendingPluginsIntent();
    expect(getPendingPluginsIntent()).toBeNull();
  });
});
