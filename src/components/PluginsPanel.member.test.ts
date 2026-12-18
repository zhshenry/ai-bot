// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { HostedCardsProps } from "./McpServersPanel";

const refused = Object.assign(new Error("forbidden: this session lacks the admin scope"), { status: 403 });
vi.mock("@/state/store", () => ({
  api: vi.fn(() => Promise.reject(refused)),
  useStore: () => ({ state: { pluginsSurface: "apps", bots: [], instances: [] }, dispatch: vi.fn() }),
}));
vi.mock("./McpServersPanel", () => ({ McpServersPanel: ({ hostedCards }: { hostedCards?: HostedCardsProps }) => hostedCards?.renderCatalog?.([], [], null) ?? null }));
vi.mock("@/state/api", async (original) => ({
  ...(await original<typeof import("@/state/api")>()),
  api: vi.fn(() => Promise.reject(refused)),
}));
vi.mock("./XCard", () => ({ X_CARD_SEARCH: "x", XCard: () => null }));

const { PluginsPanel } = await import("./PluginsPanel");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it("keeps email retryable without exposing forbidden-request internals or loading a retired catalog", async () => {
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(refused)));
  await act(async () => root.render(createElement(PluginsPanel)));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  const text = host.textContent ?? "";
  expect(text).toContain("Email");
  expect(text).not.toContain("Retry");
  await act(async () => host.querySelector<HTMLButtonElement>('[data-app-tile="email"]')!.click());
  expect(host.querySelector("[data-app-detail]")!.textContent).toContain("Retry");
  expect(host.querySelector('[data-native-card="email"]')).not.toBeNull();
  expect(host.querySelectorAll('[data-native-card]')).toHaveLength(1);
  expect(text).not.toContain("credential store");
  expect(text).not.toContain("Loading catalog");
  expect(text).not.toContain("lacks the admin scope");
});
