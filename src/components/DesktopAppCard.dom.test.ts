// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale, t } from "@/lib/i18n";
import { DESKTOP_APPS, type DesktopAppDiscovery } from "../../shared/desktop-apps";

const fixture = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/state/api", () => ({ api: fixture.api }));
import { DesktopAppCard } from "./DesktopAppCard";

let host: HTMLDivElement, root: Root;
const discovery: DesktopAppDiscovery = { id: "trae-cn-desktop", supported: true, installations: [{ executable: "C:/owned/Trae CN.exe", version: "3.4.25", versionSource: "directory" }] };
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); setLocale("en"); fixture.api.mockReset().mockResolvedValue(discovery);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it.each(DESKTOP_APPS.filter(app => app.id !== "workbuddy-desktop" && app.id !== "codeai-desktop"))("opens $name details without probing or reporting a connection", async app => {
  const open = vi.fn();
  await act(async () => root.render(createElement(DesktopAppCard, { id: app.id, onOpen: open })));
  expect(host.textContent).toContain(app.name); expect(host.textContent).toContain(t("desktopApps.pending"));
  expect(host.textContent).not.toContain(t("apps.connected")); expect(fixture.api).not.toHaveBeenCalled();
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click()); expect(open).toHaveBeenCalledOnce();
});

it.each(["en", "zh"] as const)("keeps detected installation separate from chat/check-in access in %s", async locale => {
  setLocale(locale);
  await act(async () => root.render(createElement(DesktopAppCard, { id: "trae-cn-desktop" })));
  expect(host.textContent).toContain("3.4.25"); expect(host.textContent).toContain(t("desktopApps.sessions"));
  expect(host.textContent).toContain(t("desktopApps.checkin")); expect(host.textContent).toContain(t("desktopApps.discoveryOnly"));
  expect(host.textContent).toContain(t("desktopApps.desktopGate"));
  expect(host.querySelector("[data-app-connect]")).toBeNull();
  expect(host.querySelector("details")!.open).toBe(false);
  const init = fixture.api.mock.calls[0][1]; expect(init.method ?? "GET").toBe("GET");
});

it("rescans the installation after it is removed and never sends a mutation", async () => {
  await act(async () => root.render(createElement(DesktopAppCard, { id: "trae-cn-desktop" })));
  fixture.api.mockResolvedValue({ ...discovery, installations: [] });
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click());
  expect(fixture.api).toHaveBeenCalledTimes(2); expect(host.textContent).toContain(t("desktopApps.missing"));
  expect(host.textContent).not.toContain(discovery.installations[0].executable);
  expect(fixture.api.mock.calls.every(([, init]) => (init.method ?? "GET") === "GET")).toBe(true);
});

it("reports detection failure separately from a missing installation", async () => {
  fixture.api.mockRejectedValue(new Error("denied"));
  await act(async () => root.render(createElement(DesktopAppCard, { id: "qoder-cn-desktop" })));
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(t("desktopApps.error"));
  expect(host.textContent).not.toContain(t("desktopApps.missing"));
});

it("does not render an old result when another app's request completes first", async () => {
  let finish!: (value: DesktopAppDiscovery) => void;
  fixture.api.mockImplementationOnce(() => new Promise<DesktopAppDiscovery>(resolve => { finish = resolve; }));
  await act(async () => root.render(createElement(DesktopAppCard, { id: "trae-cn-desktop" })));
  const first = fixture.api.mock.calls[0][1].signal as AbortSignal;
  fixture.api.mockResolvedValue({ id: "qoder-cn-desktop", supported: true, installations: [] });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "qoder-cn-desktop" })));
  expect(first.aborted).toBe(true);
  await act(async () => finish(discovery));
  expect(host.textContent).toContain("Qoder CN"); expect(host.textContent).toContain(t("desktopApps.missing"));
  expect(host.textContent).not.toContain("3.4.25");
});

it("aborts a pending detection when details close", async () => {
  fixture.api.mockImplementation(() => new Promise(() => {}));
  await act(async () => root.render(createElement(DesktopAppCard, { id: "trae-cn-desktop" })));
  const signal = fixture.api.mock.calls[0][1].signal as AbortSignal;
  await act(async () => root.render(null)); expect(signal.aborted).toBe(true);
});
