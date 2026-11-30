// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { requestKeyFocus } from "../keys/key-focus";

const fx = vi.hoisted(() => ({
  anchor: null as string | null,
  cloudHome: false,
  paid: false,
  openCloud: vi.fn(),
}));
vi.mock("./settings-shell", () => ({ useSettingsShell: () => ({ anchor: fx.anchor, place: { name: "This computer" } }) }));
vi.mock("./account-summary", () => ({ useAccountSummary: () => ({ paid: fx.paid }) }));
vi.mock("./settings-context", () => ({ useOtherPlaces: () => fx.paid ? [{ kind: "cloud", name: "My Cloud", open: fx.openCloud }] : [] }));
vi.mock("@/state/store-select", () => ({ useStoreSelector: (select: (state: unknown) => unknown) => select({ config: { cloudHome: fx.cloudHome } }) }));
vi.mock("@/lib/relay-server", () => ({ serverFetch: async () => new Response(JSON.stringify({ configured: false, available: false })) }));
vi.mock("../LocalComputerSection", () => ({ LocalComputerSection: () => null }));
vi.mock("../keys/KeyRow", () => ({
  KEY_ROW: "", KEY_CONTENT: "",
  KeyRow: ({ id }: { id: string }) => createElement("div", { "data-key-row": id }, createElement("input", { "data-key-input": "", "aria-label": id })),
}));
vi.mock("../keys/VpsServersPanel", () => ({ VpsConnection: () => createElement("input", { "data-key-input": "", "aria-label": "SSH alias" }) }));

const { DesktopKinds } = await import("./DesktopKinds");
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLDivElement, root: Root;
const button = (id: "box" | "vps") => host.querySelector<HTMLButtonElement>(`[data-settings-disclosure=desktop-${id}] > button`)!;
const row = (id: "box" | "vps") => host.querySelector<HTMLElement>(`[data-key-row=${id}]`);
const mount = async () => { await act(async () => root.render(createElement(DesktopKinds))); };

beforeEach(() => {
  setLocale("en"); fx.anchor = null; fx.cloudHome = false; fx.paid = false; fx.openCloud.mockReset();
  requestKeyFocus(); host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });

it("keeps each connection under its own desktop row with independent collapsed controls", async () => {
  await mount();
  expect([...host.querySelectorAll("[data-desktop-kind]")].map(node => node.getAttribute("data-desktop-kind"))).toEqual(["cloud", "private", "servers"]);
  expect(row("box")).toBeNull(); expect(row("vps")).toBeNull();
  await act(async () => button("box").click());
  expect(row("box")?.closest("[data-desktop-kind]")?.getAttribute("data-desktop-kind")).toBe("cloud");
  expect(row("vps")).toBeNull();
  await act(async () => button("vps").click());
  expect(row("vps")?.closest("[data-desktop-kind]")?.getAttribute("data-desktop-kind")).toBe("servers");
  expect(button("box").getAttribute("aria-expanded")).toBe("true");
  await act(async () => button("box").click());
  expect(row("box")).toBeNull(); expect(row("vps")).not.toBeNull();
});

it.each(["box", "vps"] as const)("opens and focuses %s for repeated key links after a manual collapse", async (id) => {
  await mount();
  await act(async () => requestKeyFocus(id));
  await vi.waitFor(() => expect(document.activeElement).toBe(row(id)?.querySelector("input")));
  expect(button(id).getAttribute("aria-expanded")).toBe("true");
  await act(async () => button(id).click());
  expect(row(id)).toBeNull();
  await act(async () => requestKeyFocus(id));
  await vi.waitFor(() => expect(document.activeElement).toBe(row(id)?.querySelector("input")));
});

it.each([
  ["cloud-desktop", true, false],
  ["server-desktop", false, true],
  ["computer-connections", true, true],
] as const)("reveals the connection requested by the %s anchor", async (anchor, cloud, server) => {
  fx.anchor = anchor; await mount();
  expect(button("box").getAttribute("aria-expanded")).toBe(String(cloud));
  expect(button("vps").getAttribute("aria-expanded")).toBe(String(server));
});

it("retains the My Cloud navigation inside the expanded cloud row", async () => {
  fx.paid = true; await mount();
  await act(async () => button("box").click());
  const link = host.querySelector<HTMLButtonElement>("[data-desktop-elsewhere]")!;
  expect(link.textContent).toBe("My Cloud");
  await act(async () => link.click());
  expect(fx.openCloud).toHaveBeenCalledOnce();
  expect(row("box")).not.toBeNull();
});

it("keeps the private desktop hidden on a Cloud home", async () => {
  fx.cloudHome = true; await mount();
  expect(host.querySelector('[data-desktop-kind="private"]')).toBeNull();
  expect(button("box")).not.toBeNull(); expect(button("vps")).not.toBeNull();
});
