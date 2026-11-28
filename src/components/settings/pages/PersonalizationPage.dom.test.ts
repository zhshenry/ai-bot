// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({ team: false, client: false, api: vi.fn() }));
vi.mock("../settings-shell", () => ({ useSettingsShell: () => ({ ctx: { team: fx.team, client: fx.client } }) }));
vi.mock("@/state/store", async (original) => ({ ...(await original<object>()), api: fx.api }));
vi.mock("@/state/store-select", () => ({ useStoreSelector: (select: (s: unknown) => unknown) => select({ config: { team: fx.team ? { name: "Acme" } : undefined } }) }));
vi.mock("../../NotificationSettingsRows", () => ({ NotificationRows: () => null }));
vi.mock("../../AppSettingsRows", async (original) => ({ ...(await original<object>()), LanguageRow: () => null }));
const { PersonalizationPage } = await import("./AppPages");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
const settle = async () => { for (let i = 0; i < 3; i++) await act(async () => { await Promise.resolve(); }); };
const mount = async () => { await act(async () => root.render(createElement(PersonalizationPage))); await settle(); };
beforeEach(() => {
  setLocale("en"); fx.team = false; fx.client = false;
  fx.api.mockReset().mockResolvedValue({ on: true });
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it("offers no away email link, switch or request outside a team", async () => {
  await mount(); expect(host.querySelector('[role="switch"]')).toBeNull();
  expect(host.textContent).not.toContain("Email me when");
  expect(fx.api).not.toHaveBeenCalled();
});
it("lets an eligible team member change the preference here without visiting Bots", async () => {
  fx.team = true; await mount();
  expect(fx.api).toHaveBeenCalledWith("/api/me/away-emails", { timeoutMs: 10_000 });
  const toggle = host.querySelector<HTMLButtonElement>('[role="switch"]')!;
  expect(toggle.getAttribute("aria-checked")).toBe("true");
  fx.api.mockResolvedValueOnce({ on: false });
  await act(async () => toggle.click()); await settle();
  expect(fx.api).toHaveBeenLastCalledWith("/api/me/away-emails", { method: "PUT", body: JSON.stringify({ on: false }), timeoutMs: 10_000 });
  expect(toggle.getAttribute("aria-checked")).toBe("false");
  expect(host.querySelector('[data-settings-link]')).toBeNull();
});
it("restores the saved preference on a failed update", async () => {
  fx.team = true; await mount(); fx.api.mockRejectedValueOnce(new Error("offline"));
  await act(async () => host.querySelector<HTMLButtonElement>('[role="switch"]')!.click()); await settle();
  expect(host.querySelector('[role="switch"]')?.getAttribute("aria-checked")).toBe("true");
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
});
it("hides the control when team authorization fails or this is a paired client", async () => {
  fx.team = true; fx.api.mockRejectedValueOnce(new Error("forbidden")); await mount();
  expect(host.querySelector('[role="switch"]')).toBeNull();
  await act(async () => root.unmount()); root = createRoot(host);
  fx.client = true; fx.api.mockClear(); await mount();
  expect(fx.api).not.toHaveBeenCalled();
});
