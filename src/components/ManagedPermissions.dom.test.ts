// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import { ManagedPermissions } from "./ManagedPermissions";
import type { DynamicApp } from "./DynamicApps";
import type { Account, Source } from "@/lib/managed-permissions";

vi.mock("@/state/api", async original => ({ ...await original<typeof import("@/state/api")>(), api: vi.fn() }));
const alice: Account = { instanceId: "alice", accountIdentity: "Alice", accountLabel: "Alice", status: "valid",
  shared: false, denied: [], unavailableBots: [], readOnly: false };
const bob: Account = { ...alice, instanceId: "bob", accountIdentity: "Bob", accountLabel: "Bob", readOnly: true };
const way = (type: string): Source => ({
  key: "enterprise:flights-" + type, type, version: "1.1.0", enabled: true, allowed: true, connected: true, update: false,
  digest: type + "-digest", defaultInstanceId: "bob", instances: [alice, bob],
  capabilities: [
    { id: "search", name: "Search", description: "Search records", operation: "read", confirmation: "inherit" },
    { id: "book", name: "Book", description: "Book a ticket", operation: "outbound", confirmation: "always" },
  ],
  botGrants: [{ botId: "dev", instanceId: "alice", grantInstance: type + "-grant", suspended: false,
    capabilities: { search: type === "mcp", book: false }, pendingCapabilities: ["book"] }],
});
const app: DynamicApp = { id: "enterprise:flights", name: "Flights", description: "", category: "other", connected: true, update: false,
  sources: [way("mcp"), way("web")], bots: [{ id: "dev", name: "Dev" }] };
let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
const draw = async (sources = app.sources) => act(async () => root.render(createElement(ManagedPermissions, { app: { ...app, sources }, refresh: vi.fn() })));
const click = (el: Element | null) => act(async () => (el as HTMLElement).click());
const match = (key: Parameters<typeof t>[0]) => Array.from(document.querySelectorAll("button")).find(b => b.textContent?.includes(t(key)))!;
const dialog = () => document.querySelector("#confirm-dialog-body");
beforeEach(async () => {
  vi.mocked(api).mockReset().mockResolvedValue({});
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await draw();
  await click(host.querySelector("button[aria-expanded]"));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

it("pins precisely one selected way and account from the merged, per-way and pending entry points", async () => {
  const checks = host.querySelectorAll<HTMLInputElement>("fieldset input");
  expect(checks[0]!.indeterminate).toBe(true);
  await click(checks[1]!);
  expect(dialog()?.querySelectorAll("input")).toHaveLength(2);
  expect(dialog()?.querySelectorAll("input:checked")).toHaveLength(0);
  expect(match("managed.confirm").disabled).toBe(true);
  await click(match("managed.later"));
  await click(host.querySelectorAll("details input")[1]!);
  expect(dialog()?.querySelectorAll("input")).toHaveLength(1);
  await click(match("managed.later"));
  expect(api).not.toHaveBeenCalled();
  await click(match("managed.review"));
  await click(dialog()!.querySelectorAll("input")[1]!);
  await click(match("managed.confirm"));
  expect(api).toHaveBeenCalledOnce();
  expect(JSON.parse(String(vi.mocked(api).mock.calls[0]![1]?.body))).toMatchObject({
    appId: app.id, bot: "dev", instanceId: "alice", key: "enterprise:flights-web", digest: "web-digest",
    expectedGrant: "web-grant", confirmedCapabilityIds: ["book"], capabilities: { book: true },
  });
});

it("cancels a full preset without saving and offers recovery only for usable alternatives", async () => {
  const select = host.querySelector("select")!;
  await act(async () => { select.value = "full"; select.dispatchEvent(new Event("change", { bubbles: true })); });
  expect(dialog()).toBeTruthy();
  await click(match("managed.later"));
  expect(api).not.toHaveBeenCalled();
  expect(select.value).toBe("custom");
  const expired = { ...alice, status: "expired" as const };
  const src = way("mcp");
  await draw([{ ...src, instances: [expired], defaultInstanceId: "alice" }]);
  expect(match("managed.login")).toBeTruthy();
  expect(match("managed.useDefault")).toBeUndefined();
  await draw([{ ...src, instances: [expired, { ...bob, status: "expired" }] }]);
  expect(match("managed.reconnect")).toBeTruthy();
  await draw([{ ...src, instances: [expired, bob] }]);
  await click(match("managed.useDefault"));
  expect(dialog()?.textContent).toContain("Alice → Bob");
  await click(document.querySelector("button:last-child.bg-accent"));
  expect(JSON.parse(String(vi.mocked(api).mock.calls[0]![1]?.body))).toMatchObject({action: "bind-account", instanceId: "bob", key: src.key});
});
