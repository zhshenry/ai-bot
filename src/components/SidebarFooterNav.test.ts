import { Children, createElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { SidebarDensity } from "@/lib/sidebar-preferences";
const fixture = vi.hoisted(() => ({ dispatch: vi.fn(), state: {} as Record<string, unknown> }));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: fixture.state, dispatch: fixture.dispatch }) }));
vi.mock("@/lib/cloud-files", () => ({ useCloudFilesReady: () => false }));
vi.mock("./UpdateIndicator", () => ({ UpdateIndicator: () => null }));
import { SidebarAppsButton, SidebarFooterNav } from "./SidebarFooterNav";
type Props = { children?: ReactNode; [key: string]: unknown };
function nodes(value: ReactNode): ReactElement<Props>[] {
  return Children.toArray(value).flatMap(child => {
    if (!isValidElement(child)) return [];
    const item = child as ReactElement<Props>;
    return [item, ...nodes(item.props.children)];
  });
}
function render(density: SidebarDensity, rail = false) {
  let tree: ReactNode;
  function Capture() { tree = SidebarFooterNav({ density, rail }); return tree; }
  const html = renderToStaticMarkup(createElement(Capture));
  return { html, items: nodes(tree) };
}
beforeEach(() => {
  fixture.dispatch.mockReset();
  fixture.state = { activeView: "chat", routines: [], webhooks: [], bots: [], routineRuns: [], pluginsOpen: false };
  vi.stubGlobal("window", {});
});
afterEach(() => vi.unstubAllGlobals());
it("uses the compact header navigation in a comfortable sidebar", () => {
  expect(render("comfortable").html).toBe("");
});
it("keeps automations, apps and team map accessible in the icon sidebar", () => {
  const { html, items } = render("icons");
  const order = ["automations", "apps", "team-map"].map(id => html.indexOf('data-sidebar-nav="' + id + '"'));
  expect(order.every(index => index >= 0)).toBe(true);
  expect(order).toEqual([...order].sort((a,b) => a-b));
  (items.find(item => item.props.id === "automations")!.props.onClick as () => void)();
  expect(fixture.dispatch).toHaveBeenCalledWith({ type: "showRoutines", view: "list" });
});
it("shows only the apps shortcut on the window rail", () => {
  const { html } = render("icons", true);
  expect(html).toContain('data-sidebar-nav="apps"');
  expect(html).not.toContain('data-sidebar-nav="automations"');
  expect(html).not.toContain('data-sidebar-nav="team-map"');
});
it("opens the same apps surface from the profile-area button", () => {
  let button: ReactElement<Props>;
  function Capture() { button = SidebarAppsButton(); return button; }
  const html = renderToStaticMarkup(createElement(Capture));
  expect(html).toContain('data-sidebar-nav="apps"');
  (button!.props.onClick as () => void)();
  expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "togglePlugins", open: true });
});
