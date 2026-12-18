// @vitest-environment happy-dom
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Bot } from "@/state/store";
import { setLocale } from "@/lib/i18n";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn(), patch: vi.fn(), flush: vi.fn(), admin: true, driverKind: "pi-agent" }));
vi.mock("@/state/store-select", () => ({ useStoreDispatch: () => fixture.dispatch, useStoreActions: () => ({ flushBotPatches: fixture.flush }), useStoreSelector: (select: (state: unknown) => unknown) => select({ instances: [{ instanceId: "pi", driverKind: fixture.driverKind }] }) }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => fixture.admin }));
vi.mock("../DesktopCapabilities", () => ({ useDesktopCapabilities: () => ({ capabilities: { host: { packaged: true } } }) }));
vi.mock("../bot-settings/useSlackManagement", () => ({ useSlackManagementUrl: () => null }));
vi.mock("../bot-settings/VisibilitySection", () => ({ useChoosesVisibility: () => false, visibilityLabel: () => "" }));
vi.mock("../bot-settings/PackageProvenance", () => ({ PackageProvenance: () => null }));
vi.mock("./HeavyBotRow", () => ({ HeavyBotRow: () => null }));
vi.mock("./MoreBotSettings", () => ({ MoreBotSettings: () => null }));
vi.mock("./SoulChanges", () => ({ SoulChanges: () => null }));
vi.mock("../SoulField", () => ({ SoulField: () => null }));
vi.mock("../lazy-screens", () => ({ CommandAllowlistDialog: ({ botId, threadId }: { botId: string; threadId?: string }) => createElement("div", { "data-allowlist-bot": botId, "data-allowlist-thread": threadId ?? "" }) }));
vi.mock("../LocalComputerAutoWarning", () => ({ LocalComputerAutoWarning: ({ open, onConfirm }: { open: boolean; onConfirm: () => void }) => open ? createElement("button", { onClick: onConfirm }, "Confirm local Auto") : null }));

import { ApprovalSettings as SettingsPage } from "./OverviewEditors";

const bot = { id: "minutes", threadId: "main", name: "Minutes", title: "Meeting notes", description: "Public bio", soul: "Record decisions.", color: "blue", notifications: true, unread: false, messages: [], approvalMode: "ask", modelSelection: { instanceId: "pi", model: "fixture" } } as Bot;
let host: HTMLDivElement, root: Root;
const render = async (fields: Partial<Bot> = {}) => {
  const derived = { patch: fixture.patch } as unknown as ComponentProps<typeof SettingsPage>["derived"];
  await act(async () => root.render(createElement(SettingsPage, { bot: { ...bot, ...fields }, derived })));
};
const card = () => host.querySelector<HTMLElement>('[data-panel-approval]')!;
const trigger = () => card().querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')!;
const menu = () => document.body.querySelector<HTMLElement>('[role="menu"]')!;
const choose = async (label: string) => {
  await act(async () => trigger().click());
  const item = [...menu().querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')].find(button => button.textContent?.startsWith(label))!;
  await act(async () => item.click());
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ rules: [] })));
  fixture.admin = true;
  fixture.driverKind = "pi-agent";
  delete window.ogb;
  setLocale("en");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  delete window.ogb;
  vi.unstubAllGlobals();
});

it("offers one Bot approval selector without a conversation scope or implicit write", async () => {
  await render();
  expect(host.textContent).not.toContain("Applies to this Bot");
  expect(card().querySelectorAll('[aria-haspopup="menu"]')).toHaveLength(1);
  expect(trigger().getAttribute("aria-label")).toContain("Ask for approval");
  expect(card().textContent).not.toContain("Before Minutes acts");
  expect(card().textContent).toContain("Ask for approval");
  expect(card().textContent).not.toMatch(/conversation|all conversations/iu);
  expect(host.querySelector('[data-panel-row="thread-approval"]')).toBeNull();
  expect(host.querySelector('[data-panel-row="default-bot-hide"]')).toBeNull();
  expect(fixture.dispatch).not.toHaveBeenCalled();
  await act(async () => trigger().click());
  expect(menu().querySelectorAll('[role="menuitemradio"]')).toHaveLength(3);
  expect(menu().textContent).toContain("Command allowlist");
});

it.each([["ask", "Ask for approval", "full"], ["auto", "Approve for me", "ask"], ["full", "Automatic execution", "ask"]] as const)("saves %s for the Bot and its existing work", async (mode, label, previous) => {
  await render({ approvalMode: previous });
  await choose(label);
  expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "updateBot", botId: bot.id, patch: { approvalMode: mode, applyToAllThreads: true } });
});

it.each([["full", "ask", "Automatic execution"], ["ask", "full", "Ask for approval"]] as const)("reconciles a saved %s default with %s work only after an explicit choice", async (saved, active, label) => {
  await render({ approvalMode: saved, tasks: [{ threadId: "main", title: "Saved", createdAt: 1, approvalMode: active }] });
  expect(trigger().textContent).toContain(active === "ask" ? "Ask for approval" : "Automatic execution");
  expect(fixture.dispatch).not.toHaveBeenCalled();
  await choose(label);
  expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "updateBot", botId: bot.id, patch: { approvalMode: saved, applyToAllThreads: true } });
});

it("leaves an already unified choice alone", async () => {
  await render();
  await choose("Ask for approval");
  expect(fixture.dispatch).not.toHaveBeenCalled();
});

it("requires the local Auto confirmation and keeps the original Bot target", async () => {
  await render({ computer: "local" });
  await choose("Approve for me");
  expect(fixture.dispatch).not.toHaveBeenCalled();
  await render({ id: "other" });
  await act(async () => [...host.querySelectorAll<HTMLButtonElement>("button")].find(button => button.textContent === "Confirm local Auto")!.click());
  expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "updateBot", botId: bot.id, patch: { approvalMode: "auto", acknowledgeLocalAuto: true, applyToAllThreads: true } });
});

it("opens the command allowlist for the Bot without a conversation target", async () => {
  await render();
  await act(async () => trigger().click());
  await act(async () => menu().querySelector<HTMLButtonElement>('[role="menuitem"]')!.click());
  expect(host.querySelector('[data-allowlist-bot="minutes"]')?.getAttribute("data-allowlist-thread")).toBe("");
  expect(fixture.dispatch).not.toHaveBeenCalled();
});

const row = () => host.querySelector<HTMLButtonElement>('[data-panel-row="always-allow"]')!;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"][aria-label="Always allowed"]')!;
const click = async (selector: string) => act(async () => dialog().querySelector<HTMLButtonElement>(selector)!.click());
const key = "provider-tool:pi:github:search_repositories:0123456789abcdef";
const rule = { id: "a/b", command: "git status", providerInstanceId: "pi", cwd: "/project" };

it("counts both sources, shows the tool binding and revokes only the confirmed tool", async () => {
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ rules: [rule] }));
  await render({ alwaysAllow: [key, "legacy"] });
  expect(row().textContent).toContain("3 saved");
  await act(async () => row().click());
  expect(dialog().querySelector("img")?.getAttribute("src")).toBe("/app-logos/github.png");
  expect(dialog().textContent).not.toContain(key);
  await click("[aria-expanded]");
  expect(dialog().textContent).toContain("mcp__github__search_repositories");
  expect(dialog().textContent).toContain("pi");
  await click("[data-panel-action]");
  await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true })));
  expect(dialog().querySelector("[data-confirm-revoke]")).toBeNull();
  expect(fixture.patch).not.toHaveBeenCalled();
  await click("[data-panel-action]");
  await click("[data-confirm-revoke]");
  expect(fixture.patch).toHaveBeenCalledExactlyOnceWith({ alwaysAllow: ["legacy"] });
  expect(fixture.flush).toHaveBeenCalledWith("minutes");
  await render({ alwaysAllow: ["legacy"] });
  expect(row().textContent).toContain("2 saved");
});

it("refreshes command counts, preserves failed revocations and uses only the saved rule id", async () => {
  await render();
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({ rules: [rule] }));
  await act(async () => window.dispatchEvent(new Event("command-allowlist-changed")));
  expect(row().textContent).toContain("1 saved");
  await act(async () => row().click());
  await click('[aria-pressed="false"]');
  expect(dialog().textContent).toContain("git status");
  expect(dialog().textContent).toContain("/project");
  await click("[data-panel-action]");
  expect(fetch).toHaveBeenCalledTimes(2);
  vi.mocked(fetch).mockResolvedValueOnce(Response.json({}, { status: 500 }));
  await click("[data-confirm-revoke]");
  expect(dialog().querySelector('[role="alert"]')).not.toBeNull();
  expect(row().textContent).toContain("1 saved");
  await click("[data-confirm-revoke]");
  expect(fetch).toHaveBeenLastCalledWith("/api/bots/minutes/command-allowlist/a%2Fb", expect.objectContaining({ method: "DELETE" }));
  expect(row().textContent).toContain("0 saved");
  expect(dialog().textContent).not.toContain("git status");
  expect(fixture.patch).not.toHaveBeenCalled();
});

it.each(["remote", "member"])("does not fetch or present commands for a %s client", async client => {
  fixture.admin = client === "remote";
  if (fixture.admin) window.ogb = { remoteClient: { active: true } } as typeof window.ogb;
  await render({ alwaysAllow: [key] });
  await act(async () => row().click());
  expect(dialog().textContent).not.toContain("Commands");
  expect(fetch).not.toHaveBeenCalled();
});

it("discards late command results when the panel changes Bots", async () => {
  const first = Promise.withResolvers<Response>();
  vi.mocked(fetch).mockReturnValueOnce(first.promise);
  await render();
  await act(async () => row().click());
  await render({ id: "other" });
  await act(async () => first.resolve(Response.json({ rules: [rule] })));
  expect(dialog()).toBeNull();
  expect(row().textContent).toContain("0 saved");
});

it("retries unavailable counts instead of claiming no commands", async () => {
  vi.mocked(fetch).mockRejectedValueOnce(new Error("offline"));
  await render();
  expect(row().textContent).not.toContain("0 saved");
  await act(async () => row().click());
  await click('[role="alert"] button');
  expect(row().textContent).toContain("0 saved");
});

it("keeps a saved Custom mode locked without a trusted desktop", async () => {
  fixture.driverKind = "codex";
  await render({ approvalMode: "custom" });
  await act(async () => trigger().click());
  const modes = [...menu().querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')];
  expect(modes.length).toBeGreaterThan(0);
  expect(modes.every(button => button.disabled)).toBe(true);
  expect(fixture.dispatch).not.toHaveBeenCalled();
});

it("closes only the approval popup on Escape and restores its trigger focus", async () => {
  const parentEscape = vi.fn();
  window.addEventListener("keydown", parentEscape);
  try {
    await render();
    const button = trigger();
    button.focus();
    await act(async () => button.click());
    await act(async () => window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(button);
    expect(parentEscape).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener("keydown", parentEscape);
  }
});
