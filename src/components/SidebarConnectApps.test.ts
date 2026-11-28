import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { initialState } from "@/state/store";
vi.mock("@/state/store", async original => ({ ...await original<typeof import("@/state/store")>(), useStore: () => ({ state: initialState, dispatch: vi.fn() }) }));
import { SidebarConnectApps } from "./SidebarConnectApps";
it("keeps the shared Apps entry and uses a neutral icon instead of retired Composio app logos", () => {
  const html = renderToStaticMarkup(createElement(SidebarConnectApps));
  expect(html).toContain('data-sidebar-nav="apps"'); expect(html).toContain('data-apps-label=""');
  expect(html).toContain("lucide-grid-2x2-plus"); expect(html).toContain("h-9");
  expect(html).not.toMatch(/gmail|slack|notion|data-app-face|google.com/);
});
it("keeps the round 36px entry, accessible name and opaque menu background", () => {
  const html = renderToStaticMarkup(createElement(SidebarConnectApps, { circle: true }));
  expect(html).toContain('aria-label="Connect apps"'); expect(html).toContain('title="Connect apps"');
  expect(html).toContain("size-9"); expect(html).toContain("rounded-full"); expect(html).toContain("bg-menu");
});
