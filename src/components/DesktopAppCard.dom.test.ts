// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale, t } from "@/lib/i18n";
import { DESKTOP_APPS } from "../../shared/desktop-apps";
import type { DesktopPeerStatus } from "../../shared/desktop-peer";

const fixture = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/state/api", () => ({ api: fixture.api }));
import { DesktopAppCard } from "./DesktopAppCard";

let host: HTMLDivElement, root: Root;
const disconnected: DesktopPeerStatus = { supported: true, configured: false, connected: false, state: "disconnected" };
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); setLocale("en"); fixture.api.mockReset().mockResolvedValue(disconnected);
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });

it.each(DESKTOP_APPS.filter(app => app.id !== "workbuddy-desktop" && app.id !== "codeai-desktop"))("opens $name details from read-only connection state without connecting", async app => {
  const open = vi.fn();
  await act(async () => root.render(createElement(DesktopAppCard, { id: app.id, onOpen: open })));
  expect(host.textContent).toContain(app.name); expect(host.textContent).toContain(t("connectors.action.connect"));
  expect(fixture.api.mock.calls).toHaveLength(1); expect(fixture.api.mock.calls[0][0]).toBe(`/api/desktop-peers/${app.id}`); expect(fixture.api.mock.calls[0][1].method ?? "GET").toBe("GET");
  await act(async () => host.querySelector<HTMLButtonElement>("button")!.click()); expect(open).toHaveBeenCalledOnce();
});

it.each(["en", "zh"] as const)("shows capabilities and disconnected state separately in %s", async locale => {
  setLocale(locale);
  await act(async () => root.render(createElement(DesktopAppCard, { id: "trae-cn-desktop" })));
  expect(host.textContent).toContain("3.4.25");
  for (const key of ["desktopPeer.sessions", "desktopPeer.checkin"] as const) {
    const [name, ...actions] = t(key).split(" · ");
    expect(host.textContent).toContain(name); expect(host.textContent).toContain(actions.join(" · "));
  }
  expect([...host.querySelectorAll("[data-capability-name]")].map(node => node.textContent)).toEqual([
    t("desktopPeer.sessions").split(" · ")[0], t("desktopPeer.checkin").split(" · ")[0],
  ]);
  expect(host.querySelector("[data-connection-tone]")?.getAttribute("data-connection-tone")).toBe("neutral");
  expect(host.textContent).toContain(t("desktopPeer.state.disconnected")); expect(host.textContent).not.toContain(t("desktopApps.discoveryOnly"));
  expect(host.querySelector("[data-app-action]")).not.toBeNull();
  const init = fixture.api.mock.calls[0][1]; expect(init.method ?? "GET").toBe("GET");
});

it("uses one color for checking and connecting, and another when this host cannot connect", async () => {
  fixture.api.mockImplementation(() => new Promise(() => {}));
  await act(async () => root.render(createElement(DesktopAppCard, { id: "trae-cn-desktop" })));
  expect(host.textContent).toContain(t("desktopApps.checking"));
  expect(host.querySelector("[data-connection-tone]")?.getAttribute("data-connection-tone")).toBe("progress");
  fixture.api.mockResolvedValue({ ...disconnected, state: "connecting" });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "trae-cn-desktop", refreshKey: 1 })));
  expect(host.textContent).toContain(t("desktopPeer.state.connecting"));
  expect(host.querySelector("[data-connection-tone]")?.getAttribute("data-connection-tone")).toBe("progress");
  fixture.api.mockResolvedValue({ ...disconnected, supported: false });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "trae-cn-desktop", refreshKey: 2 })));
  expect(host.textContent).toContain(t("nativeOffice.windowsOnly"));
  expect(host.querySelector("[data-connection-tone]")?.getAttribute("data-connection-tone")).toBe("attention");
});

it("refreshes lost connection state without relaunching or mutating the native app", async () => {
  await act(async () => root.render(createElement(DesktopAppCard, { id: "trae-cn-desktop" })));
  fixture.api.mockResolvedValue({ ...disconnected, state: "unavailable", problem: "offline" });
  await act(async () => root.render(createElement(DesktopAppCard, { id: "trae-cn-desktop", refreshKey: 1 })));
  expect(fixture.api).toHaveBeenCalledTimes(2); expect(host.textContent).toContain(t("desktopPeer.problem.offline"));
  expect(host.querySelector("[data-connection-tone]")?.getAttribute("data-connection-tone")).toBe("attention");
  expect(fixture.api.mock.calls.every(([, init]) => (init.method ?? "GET") === "GET")).toBe(true);
});

it("reports connection-state read failure without claiming the app is missing", async () => {
  fixture.api.mockRejectedValue(new Error("denied"));
  await act(async () => root.render(createElement(DesktopAppCard, { id: "qoder-cn-desktop" })));
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(t("desktopPeer.error"));
  expect(host.querySelector("[data-connection-tone]")?.getAttribute("data-connection-tone")).toBe("danger");
  expect(host.textContent).not.toContain(t("desktopApps.missing"));
});

it("does not render an old result when another app's request completes first", async () => {
  let finish!: (value: DesktopPeerStatus) => void;
  fixture.api.mockImplementationOnce(() => new Promise<DesktopPeerStatus>(resolve => { finish = resolve; }));
  await act(async () => root.render(createElement(DesktopAppCard, { id: "trae-cn-desktop" })));
  const first = fixture.api.mock.calls[0][1].signal as AbortSignal;
  fixture.api.mockResolvedValue(disconnected);
  await act(async () => root.render(createElement(DesktopAppCard, { id: "qoder-cn-desktop" })));
  expect(first.aborted).toBe(true);
  await act(async () => finish({ ...disconnected, account: "old-trae", version: "3.4.25" }));
  expect(host.textContent).toContain("Qoder CN"); expect(host.textContent).toContain(t("desktopPeer.state.disconnected")); expect(host.textContent).not.toContain("old-trae");
  expect(host.textContent).not.toContain("3.4.25");
});

it("aborts a pending connection-state read when details close", async () => {
  fixture.api.mockImplementation(() => new Promise(() => {}));
  await act(async () => root.render(createElement(DesktopAppCard, { id: "trae-cn-desktop" })));
  const signal = fixture.api.mock.calls[0][1].signal as AbortSignal;
  await act(async () => root.render(null)); expect(signal.aborted).toBe(true);
});

it.each(["zh", "en"] as const)("connects OfficeAce separately without check-in or employee assistant access in %s", async locale => {
  setLocale(locale);
  await act(async () => root.render(createElement(DesktopAppCard, { id: "officeace-desktop" })));
  expect(host.textContent).toContain(t("officeAce.name"));
  expect(host.textContent).toContain(t("officeAce.tips"));
  expect(host.textContent).not.toContain("1.11.0");
  expect(host.querySelector("[data-peer-checkin-status]")).toBeNull();
  expect(host.querySelectorAll("button")).toHaveLength(1);
  fixture.api.mockResolvedValueOnce({ ...disconnected, connected: true, state: "ready", account: "owner", version: "1.12.2" });
  await act(async () => host.querySelector<HTMLButtonElement>("[data-app-action]")!.click());
  expect(fixture.api).toHaveBeenLastCalledWith("/api/desktop-peers/officeace-desktop", expect.objectContaining({ method: "POST" }));
  expect(host.textContent).toContain("1.12.2");
  expect(host.textContent).not.toContain("1.11.0");
  expect(host.textContent).toContain(t("connectors.disconnect"));
  const wake = host.querySelector<HTMLInputElement>("[data-office-wake]")!;
  expect(wake.checked).toBe(false);
  fixture.api.mockResolvedValueOnce({ ...disconnected, connected: true, configured: true, onDemand: true, state: "ready", account: "owner", version: "1.12.2" });
  await act(async () => wake.click());
  expect(fixture.api).toHaveBeenLastCalledWith("/api/desktop-peers/officeace-desktop", expect.objectContaining({ method: "PATCH", body: JSON.stringify({ onDemand: true }) }));
  expect(wake.checked).toBe(true);
  await act(async () => host.querySelector<HTMLButtonElement>("[data-app-action]")!.click());
  expect(fixture.api.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);
  await act(async () => document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')[1]!.click());
  expect(fixture.api).toHaveBeenLastCalledWith("/api/desktop-peers/officeace-desktop", expect.objectContaining({ method: "DELETE" }));
});
