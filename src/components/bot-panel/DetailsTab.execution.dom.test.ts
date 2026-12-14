// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { BotEditorStore, initialState, type Bot } from "@/state/store";
import { SettingsPage } from "./SettingsPage";

vi.mock("../bot-settings/SkillsSection", () => ({ useManagedSkills: () => ({ skills: [], loading: false }), skillSwitchOn: () => true }));
vi.mock("./use-memory-doc", () => ({ useMemoryDoc: () => ({ docs: [], thread: null, error: false }) }));
vi.mock("../ModelPicker", () => ({ ModelPicker: () => null, EffortRow: () => null }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));
vi.mock("../bot-settings/useSlackManagement", () => ({ useSlackManagementUrl: () => null }));

it("opens execution records inside the current bot panel instead of replacing it", () => {
  const bot: Bot = {
    id: "scout", threadId: "thread-scout", name: "Scout", title: "", description: "",
    notifications: true, color: "green", unread: false, messages: [],
    modelSelection: { instanceId: "fake", model: "m" },
  };
  const dispatch = vi.fn();
  const onOpen = vi.fn();
  const value = {
    state: { ...initialState, bots: [bot], selectedId: bot.id, settingsOpen: true },
    dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {},
  };
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    flushSync(() => root.render(createElement(BotEditorStore, {
      value,
      children: createElement(SettingsPage, { bot, derived: { botRoutines: [] } as never, onOpen }),
    })));
    const entry = host.querySelector<HTMLButtonElement>('[data-panel-page="execution"]');
    expect(entry).not.toBeNull();
    flushSync(() => entry!.click());
    expect(onOpen).toHaveBeenCalledWith("execution");
    expect(dispatch).not.toHaveBeenCalled();
  } finally {
    flushSync(() => root.unmount());
    host.remove();
  }
});
