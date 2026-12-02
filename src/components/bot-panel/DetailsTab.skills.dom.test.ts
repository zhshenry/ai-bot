// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { BotEditorStore, initialState, type Bot } from "@/state/store";
import { DetailsTab } from "./DetailsTab";

vi.mock("../bot-settings/SkillsSection", () => ({
  useManagedSkills: () => ({ loading: false, skills: [
    { name: "old-flow", source: "skill-burger:scout", enabled: true },
    { name: "tidy-notes", source: "conversation", enabled: true },
    { name: "disabled-notes", source: "conversation", enabled: false },
  ] }),
  skillSwitchOn: (skill: { enabled: boolean }) => skill.enabled,
}));
vi.mock("./use-memory-doc", () => ({ useMemoryDoc: () => ({ docs: [], thread: null, error: false }) }));
vi.mock("../ModelPicker", () => ({ ModelPicker: () => null, EffortRow: () => null }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));

it("counts active ordinary skills without retired workflows in Bot details", () => {
  const bot = {
    id: "scout", threadId: "thread-scout", name: "Scout", title: "", description: "",
    notifications: true, color: "green", unread: false, messages: [],
    modelSelection: { instanceId: "fake", model: "m" },
  } as Bot;
  const value = {
    state: { ...initialState, bots: [bot], selectedId: bot.id },
    dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {},
  };
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    flushSync(() => root.render(createElement(BotEditorStore, {
      value,
      children: createElement(DetailsTab, { bot, derived: { botRoutines: [] } as never, onOpen: vi.fn(), onOpenFiles: vi.fn() }),
    })));
    const entry = host.querySelector('[data-panel-page="skills"]');
    expect(entry).not.toBeNull();
    expect(entry!.textContent).toMatch(/Skills1$/);
  } finally {
    flushSync(() => root.unmount());
    host.remove();
  }
});
