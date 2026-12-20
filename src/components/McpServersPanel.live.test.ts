// @vitest-environment happy-dom
import { createElement } from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const listing = [{ name: "notes", command: "npx", args: [], envKeys: [], enabled: true }];
const api = vi.hoisted(() => vi.fn());
vi.mock("@/state/store", () => ({
  api,
  useStore: () => ({ state: { config: null }, dispatch: vi.fn() }),
}));
import { publishLiveFrame } from "@/lib/live-events";
import { McpServersPanel } from "./McpServersPanel";

let root: Root;
let host: HTMLElement;
const button = (label: RegExp) => [...host.querySelectorAll("button")].find((candidate) => label.test(candidate.getAttribute("aria-label") ?? ""))!;
const flush = () => act(async () => { await Promise.resolve(); });

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  api.mockReset();
  api.mockImplementation(async () => ({ servers: listing }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root.render(createElement(McpServersPanel)); });
  await flush();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("expands failed connections and searches within the selected health filter", async () => {
  api.mockResolvedValueOnce({ servers: [
    ...listing, { ...listing[0], name: "off", enabled: false },
    { ...listing[0], name: "missing-key", keyOff: true, enabled: false },
    { name: "wiki", type: "http", url: "https://wiki.example/mcp", headerKeys: [], enabled: true, auth: "needs-sign-in" },
  ] });
  await act(async () => { root.render(createElement<{ embedded: boolean; refreshKey: number }>(McpServersPanel, { embedded: true, refreshKey: 1 })); });
  const rows = () => [...host.querySelectorAll<HTMLDetailsElement>("details[data-mcp-state]")];
  expect(rows().map(row => [row.dataset.mcpState, row.open])).toEqual([
    ["connected", false], ["disabled", false], ["attention", true], ["attention", true],
  ]);
  expect(rows()[0]!.querySelector("summary")!.textContent).not.toContain("tools");
  await act(async () => host.querySelector<HTMLButtonElement>("[data-mcp-filter=attention]")!.click());
  expect(rows()).toHaveLength(2);
  const input = host.querySelector("input")!;
  const search = async (value: string) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    await act(async () => { input.dispatchEvent(new Event("input", { bubbles: true })); });
  };
  await search("wiki.example");
  expect(rows()).toHaveLength(1);
  expect(rows()[0]!.textContent).toContain("wiki");
  await search("notes");
  expect(rows()).toHaveLength(0);
  expect(host.textContent).toContain("No matching servers");
  expect(api.mock.calls.map(([url]) => url)).toEqual(["/api/mcp/servers", "/api/mcp/servers"]);
});

it("lists the servers again, without disabling anything, when one is added, changed or removed elsewhere", async () => {
  expect(api).toHaveBeenCalledTimes(1);
  publishLiveFrame({ kind: "sections", sections: [] });
  expect(api).toHaveBeenCalledTimes(1);
  let answer!: (value: unknown) => void;
  api.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve; }));
  publishLiveFrame({ kind: "mcp.changed" });
  expect(api).toHaveBeenCalledTimes(2);
  expect(api).toHaveBeenLastCalledWith("/api/mcp/servers");
  await flush();
  expect(button(/edit.*notes/i).disabled).toBe(false);
  await act(async () => { answer({ servers: [{ ...listing[0], name: "docs" }] }); });
  expect(host.textContent).toContain("docs");
  expect(button(/edit.*docs/i).disabled).toBe(false);
});

it("asks before signing out of a custom server and preserves its configuration", async () => {
  api.mockResolvedValueOnce({ servers: [{ name: "wiki", type: "http", url: "https://wiki.example/mcp", headerKeys: [], enabled: true, auth: "signed-in" }] });
  await act(async () => publishLiveFrame({ kind: "mcp.changed" }));
  const signOut = [...host.querySelectorAll("button")].find(element => element.textContent?.trim() === "Sign out")!;
  await act(async () => signOut.click());
  expect(api).toHaveBeenCalledTimes(2);
  await act(async () => document.querySelector<HTMLButtonElement>('[role="alertdialog"] button:last-child')!.click());
  expect(api).toHaveBeenCalledTimes(3);
  expect(api).toHaveBeenLastCalledWith("/api/mcp/servers/wiki/sign-out", { method: "POST" });
});

it("dismisses a pending removal when a live refresh replaces the server", async () => {
  await act(async () => button(/remove.*notes/i).click());
  expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
  api.mockResolvedValueOnce({ servers: [{ ...listing[0], command: "changed" }] });
  await act(async () => publishLiveFrame({ kind: "mcp.changed" }));
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(api.mock.calls.map(([path]) => path)).toEqual(["/api/mcp/servers", "/api/mcp/servers"]);
});

it("leaves a panel's own step alone when a change arrives in the middle of it", async () => {
  let finish!: (value: unknown) => void;
  api.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  await act(async () => { button(/remove.*notes/i).click(); });
  expect(api).toHaveBeenCalledTimes(1);
  await act(async () => document.querySelector<HTMLButtonElement>('[role="alertdialog"] button:last-child')!.click());
  expect(api).toHaveBeenCalledTimes(2);
  expect(button(/edit.*notes/i).disabled).toBe(true);
  publishLiveFrame({ kind: "mcp.changed" });
  await flush();
  expect(api).toHaveBeenCalledTimes(2);
  expect(button(/edit.*notes/i).disabled).toBe(true);
  await act(async () => { finish({ servers: [] }); });
  expect(host.textContent).not.toContain("notes");
});
