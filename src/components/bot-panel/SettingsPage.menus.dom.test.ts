// @vitest-environment happy-dom
import { createElement, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { BotEditorStore, initialState, type Bot } from "@/state/store";
import { SettingsPage } from "./SettingsPage";

vi.mock("../ModelPicker", () => ({
  ModelPicker: ({ renderTrigger }: { renderTrigger?: (props: { modelText: string; open: boolean; "aria-haspopup": "dialog"; "aria-expanded": boolean }) => ReactNode }) =>
    renderTrigger?.({ modelText: "Fixture model", open: false, "aria-haspopup": "dialog", "aria-expanded": false }),
  EffortRow: () => null,
}));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));
vi.mock("../bot-settings/useSlackManagement", () => ({ useSlackManagementUrl: () => null }));

it("opens model, permissions and reply style on their rows", () => {
  const bot: Bot = {
    id: "scout", threadId: "thread-scout", name: "Scout", title: "", description: "",
    notifications: true, color: "green", unread: false, messages: [],
    approvalMode: "ask", replyStyle: "default", alwaysAllow: ["npm test"],
    modelSelection: { instanceId: "fake", model: "m" },
  };
  const dispatch = vi.fn();
  const onOpen = vi.fn();
  const patch = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  document.documentElement.dataset.reducedMotion = "true";
  const root = createRoot(host);
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ rules: [] })));
  try {
    flushSync(() => root.render(createElement(BotEditorStore, {
      value: {
        state: { ...initialState, bots: [bot], selectedId: bot.id, settingsOpen: true },
        dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {},
      },
      children: createElement(SettingsPage, { bot, derived: { botRoutines: [], patch } as never, onOpen }),
    })));

    const model = host.querySelector<HTMLButtonElement>('[data-panel-row="model"]')!;
    const approval = host.querySelector<HTMLButtonElement>('[data-panel-row="approval"]')!;
    const reply = host.querySelector<HTMLButtonElement>('[data-panel-row="reply-style"]')!;
    expect(model.textContent).toContain("Fixture model");
    expect(model.getAttribute("aria-haspopup")).toBe("dialog");
    expect(approval.textContent).toContain("Permissions");
    expect(approval.textContent).toContain("Ask for approval");
    expect(reply.textContent).toContain("Default");
    expect(host.querySelector('[data-panel-page="model"], [data-panel-page="approvals"], [data-panel-page="reply"]')).toBeNull();
    const saved = host.querySelector<HTMLButtonElement>('[data-panel-row="always-allow"]')!;
    expect(saved.textContent).toContain("Always allowed");
    expect(saved.textContent).not.toContain("npm test");

    flushSync(() => approval.click());
    expect(onOpen).not.toHaveBeenCalled();
    const permissions = [...document.body.querySelectorAll('[role="menu"]')].find((node) => node.textContent?.includes("How to approve actions"))!;
    flushSync(() => [...permissions.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]')].find((item) => item.textContent?.includes("Full access"))!.click());
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({ type: "updateBot", botId: "scout", patch: expect.objectContaining({ approvalMode: "full" }) }));
    expect(approval.getAttribute("aria-expanded")).toBe("false");

    flushSync(() => reply.click());
    expect(onOpen).not.toHaveBeenCalled();
    const menu = document.body.querySelector<HTMLElement>('[role="menu"][aria-label="Reply style"]')!;
    expect(menu.querySelector('[data-reply-style="conversational"]')).not.toBeNull();
    flushSync(() => menu.querySelector<HTMLButtonElement>('[data-reply-style="conversational"]')!.click());
    expect(patch).toHaveBeenCalledWith({ replyStyle: "conversational" });
    expect(reply.getAttribute("aria-expanded")).toBe("false");

    flushSync(() => saved.click());
    const dialog = document.querySelector('[role="dialog"][aria-label="Always allowed"]')!;
    expect(dialog.textContent).toContain("npm test");
    flushSync(() => dialog.querySelector<HTMLButtonElement>('[data-panel-action="always-allow:npm test"]')!.click());
    expect(patch).not.toHaveBeenCalledWith({ alwaysAllow: [] });
    flushSync(() => dialog.querySelector<HTMLButtonElement>('[data-confirm-revoke]')!.click());
    expect(patch).toHaveBeenCalledWith({ alwaysAllow: [] });
  } finally {
    flushSync(() => root.unmount());
    vi.unstubAllGlobals();
    host.remove();
    delete document.documentElement.dataset.reducedMotion;
  }
});
