// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({
  ctx: { team: false, admin: true, client: false },
  config: { features: {} as { intelligentUi?: boolean }, browserEngine: undefined as undefined | {
    engine: "chrome" | "agent-browser"; enhancedWeb?: boolean; enhancedWebBlocked?: boolean;
  } },
  api: vi.fn(),
}));
vi.mock("../settings-shell", () => ({ useSettingsShell: () => ({ ctx: { ...fx.ctx, intelligentUi: fx.config.features.intelligentUi } }) }));
vi.mock("@/state/store", () => ({ api: fx.api }));
vi.mock("@/state/store-select", () => ({
  sameFields: Object.is,
  useStoreSelector: (select: (state: unknown) => unknown) => select(fx),
  useStoreDispatch: () => (action: { type: string; config: typeof fx.config }) => {
    if (action.type === "configStatus") fx.config = action.config;
  },
}));
vi.mock("../../AppSettingsRows", () => ({ ExperimentalFeaturesRow: () => null }));

const { BetaPage } = await import("./BetaPage");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
const mount = () => act(async () => root.render(createElement(BetaPage)));
const toggle = () => host.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Intelligent UI"]');
beforeEach(() => {
  setLocale("en");
  fx.ctx = { team: false, admin: true, client: false };
  fx.config = { features: { intelligentUi: false }, browserEngine: undefined };
  fx.api.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it("defaults enhanced apps on with Chrome, saves only the preference, and respects admin policy", async () => {
  const web = () => host.querySelector<HTMLButtonElement>('[role="switch"][aria-label="Enable enhanced web apps"]');
  fx.config.browserEngine = { engine: "agent-browser" };
  await mount();
  expect(web()?.disabled).toBe(true);
  expect(web()?.getAttribute("aria-checked")).toBe("false");
  fx.config.browserEngine = { engine: "chrome" };
  await mount();
  expect(web()?.getAttribute("aria-checked")).toBe("true");
  expect(toggle()?.getAttribute("aria-checked")).toBe("false");
  fx.api.mockResolvedValueOnce({ ...fx.config, browserEngine: { engine: "chrome", enhancedWeb: false } });
  await act(async () => web()!.click());
  expect(JSON.parse(fx.api.mock.calls[0][1].body)).toEqual({ browserEngine: { enhancedWeb: false } });
  await mount();
  expect(web()?.getAttribute("aria-checked")).toBe("false");
  fx.config.browserEngine = { engine: "chrome", enhancedWebBlocked: true };
  await mount();
  expect(web()?.disabled).toBe(true);
  expect(web()?.getAttribute("aria-checked")).toBe("false");
  fx.ctx.team = true;
  fx.ctx.admin = false;
  await mount();
  expect(web()).toBeNull();
});

it("starts off and waits for the saved workspace value before switching", async () => {
  await mount();
  const button = toggle()!;
  expect(button.getAttribute("aria-checked")).toBe("false");
  let confirm!: () => void;
  fx.api.mockReturnValueOnce(new Promise(resolve => {
    confirm = () => resolve({ features: { intelligentUi: true } });
  }));
  await act(async () => button.click());
  expect(button.disabled).toBe(true);
  expect(button.getAttribute("aria-checked")).toBe("false");
  expect(fx.api).toHaveBeenCalledWith("/api/config", {
    method: "PATCH", body: JSON.stringify({ features: { intelligentUi: true } }),
  });
  await act(async () => confirm());
  expect(button.getAttribute("aria-checked")).toBe("true");
  expect(button.disabled).toBe(false);
});

it("retains the saved choice on failure and clears the error on retry", async () => {
  fx.config.features.intelligentUi = true;
  await mount();
  const button = toggle()!;
  fx.api.mockRejectedValueOnce(new Error("offline"));
  await act(async () => button.click());
  expect(button.getAttribute("aria-checked")).toBe("true");
  expect(host.querySelector('[role="alert"]')?.textContent).toBe("offline");
  fx.api.mockResolvedValueOnce({ features: { intelligentUi: false } });
  await act(async () => button.click());
  expect(fx.api).toHaveBeenLastCalledWith("/api/config", {
    method: "PATCH", body: JSON.stringify({ features: { intelligentUi: false } }),
  });
  expect(button.getAttribute("aria-checked")).toBe("false");
  expect(host.querySelector('[role="alert"]')).toBeNull();
});

it("hides the switch when the server omits support", async () => {
  fx.config = { features: {}, browserEngine: undefined };
  await mount();
  expect(toggle()).toBeNull();
  expect(fx.api).not.toHaveBeenCalled();
});

it.each([{ team: true, admin: false }, { team: true }, { cloud: true }, { client: true }])("hides workspace controls for %o", async (ctx) => {
  Object.assign(fx.ctx, ctx);
  await mount();
  expect(toggle()).toBeNull();
  expect(fx.api).not.toHaveBeenCalled();
});
