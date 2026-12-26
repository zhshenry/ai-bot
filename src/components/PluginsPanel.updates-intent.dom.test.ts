// @vitest-environment happy-dom
import { act, createElement, useEffect } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HOSTED_MCP_APPS } from "@/lib/hosted-mcp-apps";
import type { InstanceInfo } from "@/state/store";
import type { HostedCardsProps } from "./McpServersPanel";

const fixture = vi.hoisted(() => ({
  state: { pluginsSurface: "apps", bots: [], instances: [] as InstanceInfo[], config: null },
  packages: {} as Record<string, unknown>,
  dynamic: undefined as Promise<unknown[]> | undefined,
  connected: {} as Record<string, boolean>,
  dispatch: vi.fn(),
  refreshInstances: vi.fn(),
}));

vi.mock("@/state/store", () => ({
  api: vi.fn(),
  useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }),
}));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));
vi.mock("@/state/api", () => ({
  api: vi.fn(async (path: string, init?: RequestInit) => {
    if (path === "/api/managed-apps") {
      const { action } = JSON.parse(String(init?.body ?? "{}"));
      if (action === "prepare") return { token: "plan-skill", version: "1.1.0", bytes: 25, reauthorize: false };
      return { apps: await fixture.dynamic ?? [], bots: [] };
    }
    if (path.startsWith("/api/connector-packages?includeAvailable=1&source=")) return { packages: fixture.packages };
    if (path.startsWith("/api/connector-packages/")) {
      const id = path.split("/")[3];
      if (init?.body) {
        const { action } = JSON.parse(String(init.body));
        if (action === "prepare") {
          return { token: `plan-${id}`, source: "Fixture", version: "1.1.0", permissions: [], addedPermissions: [], dependencies: [], changes: "Fix", bytes: 100 };
        }
        if (action === "install") {
          return { configured: true, installed: { version: "1.1.0", enabled: true, revoked: false } };
        }
      }
      return fixture.packages[id] ?? { configured: true };
    }
    return { supported: true, configured: false, connected: false };
  }),
}));
vi.mock("./SavedKeysReset", () => ({ SavedKeysReset: () => null }));
vi.mock("./ProviderIcons", () => ({ InstanceProviderMark: () => null }));
vi.mock("./AppGrantPrompt", () => ({ useAppGrants: () => ({ changing: null }), AppGrantPrompt: () => null }));
vi.mock("./McpServersPanel", () => ({
  McpServersPanel: ({ hostedCards }: { hostedCards?: HostedCardsProps }) => {
    useEffect(() => {
      hostedCards?.onConnections(fixture.connected);
      hostedCards?.onServers?.([]);
    }, [hostedCards?.onConnections, hostedCards?.onServers]);
    useEffect(() => {
      hostedCards?.onPackages?.({ public: true, enterprise: false, discovery: false });
    }, [hostedCards?.onPackages]);
    const cards = HOSTED_MCP_APPS.filter(app => hostedCards?.shown(app.id)).map(app => ({
      app,
      element: createElement("button", { key: app.id, "data-hosted-app": app.id }, app.label),
    }));
    return hostedCards?.renderCatalog
      ? hostedCards.renderCatalog(cards, [], null)
      : createElement("div", null, cards.map(card => card.element));
  },
}));
vi.mock("./NativeOfficeCard", () => ({
  NATIVE_OFFICE_APPS: ["welink", "weclaw", "tmeet"],
  NativeOfficeCard: () => null,
}));
vi.mock("./EmailCard", () => ({ EmailCard: () => null }));
vi.mock("./CodeHub", () => ({ CodeHubCard: () => null }));

import { PluginsPanel } from "./PluginsPanel";
import { t } from "@/lib/i18n";
import { StoreSourceContext } from "@/state/store-context";
import { getConnectorUpdatesSnapshot, resetConnectorUpdatesForTest, setPendingPluginsIntent } from "@/lib/connector-updates";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;
const source = {
  getState: () => fixture.state,
  subscribe: () => () => {},
  dispatch: fixture.dispatch,
  refreshInstances: fixture.refreshInstances,
} as never;

async function draw() {
  await act(async () => {
    root.render(createElement(StoreSourceContext, { value: source }, createElement(PluginsPanel)));
  });
}

beforeEach(() => {
  resetConnectorUpdatesForTest();
  fixture.state = { pluginsSurface: "apps", bots: [], instances: [], config: null };
  fixture.dynamic = undefined;
  fixture.connected = Object.fromEntries(HOSTED_MCP_APPS.map(app => [app.id, false]));
  fixture.packages = {
    github: {
      configured: true,
      installed: { version: "1.0.0", enabled: true, revoked: false },
      available: { version: "1.1.0", changes: "New GitHub checks", bytes: 2048 },
    },
    gmail: {
      configured: true,
      installed: { version: "1.0.0", enabled: true, revoked: false },
      available: { version: "1.1.0", changes: "Faster inbox sync", bytes: 1024 },
    },
  };
  fixture.dispatch.mockClear();
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
  resetConnectorUpdatesForTest();
});

describe("PluginsPanel REL027 sidebar intent and shared update sync", () => {
  it("waits for local managed targets and labels standalone skills correctly in the batch", async () => {
    let resolve!: (apps: unknown[]) => void;
    fixture.dynamic = new Promise(done => { resolve = done; });
    setPendingPluginsIntent({ filter: "updates", openBatchUpgrade: true });
    await draw();
    await act(async () => resolve([{
      id: "public:travel", name: "Travel", description: "Travel", category: "other", connected: false,
      sources: [
        { key: "public:guide", type: "skill", version: "1.0.0", digest: "file", available: "1.1.0", enabled: true, update: true },
        { key: "public:uninstalled", type: "web", available: "1.1.0", update: true },
      ],
    }]));
    expect(document.querySelectorAll("[data-upgrade-id]")).toHaveLength(3);
    expect(document.querySelector('[data-upgrade-id="public:guide"]')?.textContent).toContain(t("managed.skill"));
    expect(getConnectorUpdatesSnapshot().items.find(i => i.product === "public:travel")?.sourceCount).toBe(1);
    await act(async () => document.querySelector<HTMLButtonElement>("[data-upgrade-dialog] header button")?.click());
  });

  it("opens directly on updates filter and syncs exact product count to shared connector updates store", async () => {
    setPendingPluginsIntent({ filter: "updates" });
    await draw();
    expect(host.querySelector('[data-apps-filter="updates"]')?.getAttribute("aria-pressed")).toBe("true");
    expect(getConnectorUpdatesSnapshot().count).toBe(2);
    expect(getConnectorUpdatesSnapshot().items.map(item => item.id)).toEqual(["gmail", "github"]);
  });

  it("opens directly on a specific connector detail page from sidebar popover intent", async () => {
    setPendingPluginsIntent({ filter: "updates", detailTarget: { kind: "hosted", id: "github" } });
    await draw();
    expect(host.querySelector('[data-app-detail="hosted"]')).not.toBeNull();
    expect(host.querySelector("#plugins-title")?.textContent).toBe("GitHub");
  });

  it("immediately triggers BatchUpgrade confirmation dialog when opened with openBatchUpgrade intent", async () => {
    setPendingPluginsIntent({ filter: "updates", openBatchUpgrade: true });
    await draw();
    expect(document.querySelector("[data-upgrade-dialog]")).not.toBeNull();
    expect(document.querySelectorAll("[data-upgrade-id]").length).toBe(2);
    const closeBtn = document.querySelector<HTMLButtonElement>("[data-upgrade-dialog] header button");
    if (closeBtn) await act(async () => { closeBtn.click(); });
  });
});
