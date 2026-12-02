// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";

const fx = vi.hoisted(() => ({ fail: false, configured: true, busy: false, requests: [] as Array<{ url: string; method?: string }>, setup: vi.fn() }));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: { config: {} } }) }));
vi.mock("./Layer", () => ({ Layer: ({ children }: { children: unknown }) => children }));
vi.mock("@/lib/relay-server", () => ({ serverFetch: async (url: string, init?: RequestInit) => {
  fx.requests.push({ url, method: init?.method });
  if (fx.fail) throw new Error("Fixture inventory unavailable");
  const body = url === "/api/local-computer" ? { runtime: fx.configured ? "Docker" : null, daemonUp: true, image: true, managed: true, container: "missing", ready: true, mode: "per-bot", max_instances: 2, idle_timeout_ms: 600000, commands: {}, image_ref: "fixture-desktop-image", workspace_path: "fixture-workspace" }
    : url === "/api/local-computer/instances" ? { available: true, maxInstances: 2, instances: fx.configured ? [{ botId: "local-bot", name: "Local Research", destination: "vm", container: "running", ready: true, managed: true, inUse: fx.busy }] : [] }
    : url === "/api/computers/boxes" ? { configured: fx.configured, available: true, instances: fx.configured ? [{ boxId: "cloud-id", name: "fixture-cloud-desktop", ownerBotId: "cloud-bot", ownerName: "Cloud Research", state: "ready", inUse: fx.busy, orphaned: false }] : [] }
    : { configured: false, available: true, instances: [], vpsAliases: [] };
  return new Response(JSON.stringify(body));
} }));

const { LocalComputerSection } = await import("./LocalComputerSection");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
const fold = (id: string) => host.querySelector<HTMLButtonElement>(`[data-settings-disclosure="${id}"] > button`)!;
const mount = async () => { await act(async () => root.render(createElement(LocalComputerSection, { maintenance: true, onSetupPrivate: fx.setup }))); };
const click = async (button: HTMLElement) => { await act(async () => { button.focus(); button.click(); }); };
beforeEach(() => {
  setLocale("en"); fx.fail = false; fx.configured = true; fx.busy = false; fx.requests = []; fx.setup.mockReset();
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); setLocale("en"); });

it("keeps maintenance collapsed with an inventory count and only observes the environments", async () => {
  await mount();
  expect(fold("desktop-details").getAttribute("aria-expanded")).toBe("false");
  expect(fold("desktop-details").textContent).toContain("2 desktops");
  expect(host.textContent).not.toContain("fixture-desktop-image");
  expect(fx.requests.every(request => request.method === undefined)).toBe(true);
});

it("shows one compact list and opens lifecycle controls only for the selected desktop", async () => {
  await mount(); await click(fold("desktop-details"));
  const rows = host.querySelectorAll<HTMLElement>("[data-maintenance-desktop]");
  expect(rows.length).toBe(2);
  expect(rows[0]!.textContent).toContain("Local Research");
  expect(rows[1]!.textContent).toContain("Cloud Research");
  expect(host.textContent).not.toContain("fixture-cloud-desktop");
  expect(host.querySelector('[data-maintenance-desktop] button[title*="Delete"]')).toBeNull();
  await click(rows[1]!.querySelector("button")!);
  const dialog = host.querySelector('[role="dialog"]')!;
  expect(dialog.textContent).toContain("Cloud Research");
  expect(dialog.textContent).not.toContain("Local Research");
  const confirm = vi.fn(() => false);
  vi.stubGlobal("confirm", confirm);
  await click([...dialog.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent?.includes("Delete"))!);
  expect(confirm).toHaveBeenCalledOnce();
  expect(fx.requests.every(request => request.method === undefined)).toBe(true);
});

it("keeps running-desktop protection in the selected management view", async () => {
  fx.busy = true; await mount(); await click(fold("desktop-details"));
  await click(host.querySelector('[data-maintenance-desktop="cloud:cloud-id"] button')!);
  const lifecycle = [...host.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].filter(button => /Sleep|Delete/.test(button.textContent ?? ""));
  expect(lifecycle.length).toBe(2);
  expect(lifecycle.every(button => button.disabled)).toBe(true);
});

it("keeps runtime paths and images behind technical details", async () => {
  await mount(); await click(fold("desktop-details"));
  expect(host.textContent).not.toContain("fixture-desktop-image");
  await click(fold("desktop-technical"));
  expect(host.textContent).toContain("fixture-desktop-image");
  expect(host.textContent).toContain("fixture-workspace");
});

it("shows a single empty state and the private-desktop setup entry", async () => {
  fx.configured = false; await mount(); await click(fold("desktop-details"));
  expect(host.querySelectorAll("[data-maintenance-desktop]").length).toBe(0);
  expect(host.textContent).toContain("No desktops yet");
  expect(fold("desktop-technical")).toBeNull();
  const setup = [...host.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent?.includes("Set up a private desktop"))!;
  await click(setup); expect(fx.setup).toHaveBeenCalledOnce();
});

it("does not report an empty inventory when fetching failed and can retry", async () => {
  fx.fail = true; await mount();
  expect(fold("desktop-details").textContent).toContain("Status unavailable");
  await click(fold("desktop-details"));
  expect(host.textContent).toContain("Fixture inventory unavailable");
  expect(host.textContent).not.toContain("No desktops yet");
  fx.fail = false;
  await click([...host.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent?.includes("Refresh"))!);
  expect(fold("desktop-details").textContent).toContain("2 desktops");
});
