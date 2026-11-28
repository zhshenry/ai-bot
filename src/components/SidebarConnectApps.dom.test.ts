// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { initialState } from "@/state/store";
const fixture = vi.hoisted(() => ({ dispatch: vi.fn() }));
vi.mock("@/state/store", async original => ({ ...await original<typeof import("@/state/store")>(), useStore: () => ({ state: initialState, dispatch: fixture.dispatch }) }));
import { SidebarConnectApps } from "./SidebarConnectApps";
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
it("opens the application panel from both sidebar layouts", async () => {
  const host = document.body.appendChild(document.createElement("div")), root = createRoot(host);
  try {
    for (const circle of [false, true]) {
      await act(async () => root.render(createElement(SidebarConnectApps, { circle })));
      await act(async () => host.querySelector("button")!.click());
      expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "togglePlugins", open: true });
      expect(host.querySelector("[data-app-face]")).toBeNull();
    }
  } finally { await act(async () => root.unmount()); host.remove(); }
});
