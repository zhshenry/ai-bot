// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import type { Bot } from "@/state/store";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn(), section: "library" }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => false }));
vi.mock("./bot-settings/useSlackManagement", () => ({ useSlackManagementUrl: () => null }));
vi.mock("./bot-settings/useBotSettingsDerived", () => ({ useBotSettingsDerived: () => ({ botRoutines: [], activeState: "idle", patch: vi.fn() }) }));
vi.mock("./bot-settings/SkillsSection", async original => ({ ...await original<typeof import("./bot-settings/SkillsSection")>(), useManagedSkills: () => ({ skills: [], loading: false }) }));
vi.mock("./bot-panel/use-memory-doc", () => ({ useMemoryDoc: () => ({ docs: [], thread: null, error: false }) }));
vi.mock("./bot-panel/use-bot-library", () => ({ useBotLibrary: () => null }));
vi.mock("./bot-panel/pages", () => ({ PageBody: ({ page, onOpen }: { page: string; onOpen: (page: string) => void }) => createElement("div", { "data-opened-panel-page": page }, page === "settings" && createElement("button", { "data-panel-page": "execution", onClick: () => onOpen("execution") }, "Execution records")), MemoryPage: () => createElement("div", { "data-opened-panel-page": "memory" }), pageSurfaceCls: "" }));
vi.mock("@/state/store", async original => {
  const store = await original<typeof import("@/state/store")>();
  return { ...store, useStore: () => ({ state: { ...store.initialState, botSettingsSection: fixture.section, botSettingsExpandAccordion: true }, dispatch: fixture.dispatch, flushBotPatches: vi.fn() }) };
});

import { BotSettingsDialog } from "./BotSettingsDialog";
import { DesktopCapabilitiesProvider } from "./DesktopCapabilities";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const bot = { id: "bot-1", name: "Maily", title: "", description: "", threadId: "bot-1-main", modelSelection: { instanceId: "pi-agent", model: "fixture" }, messages: [], tasks: [] } as never as Bot;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  setLocale("en");
  fixture.dispatch.mockReset();
  fixture.section = "library";
  localStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });
const show = () => act(() => root.render(createElement(DesktopCapabilitiesProvider, null, createElement(BotSettingsDialog, { bot }))));
const click = (selector: string) => {
  const button = document.querySelector<HTMLButtonElement>(selector);
  expect(button, selector).not.toBeNull();
  act(() => button!.click());
};

describe("Bot panel library and resource navigation", () => {
  it("opens the Library deep link on outputs without duplicate resource links", () => {
    show();
    expect(host.querySelector('[data-panel-tabpanel="library"]')).not.toBeNull();
    expect(host.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe("Library");
    for (const page of ["memory", "skills", "folder", "execution"]) expect(host.querySelector(`button[data-panel-page="${page}"]`)).toBeNull();
  });

  it("routes the computer shortcuts to the corresponding view without changing the bot", () => {
    fixture.section = "access";
    show();
    for (const view of ["browser", "data", "files"]) {
      click(`[data-panel-tabpanel="computer"] [data-panel-row="${view}"]`);
      expect(localStorage.getItem("aibot-computer-panel-view:" + bot.id)).toBe(view);
      expect(fixture.dispatch).toHaveBeenLastCalledWith({ type: "toggleComputer", open: true });
    }
  });

  it("lands the old overview link on Activity and keeps resource dialogs over Settings", () => {
    fixture.section = "overview";
    show();
    expect(host.querySelector('[data-panel-tabpanel="activity"]')).not.toBeNull();
    click('button[data-panel-tab="settings"]');
    expect(host.querySelector('[data-panel-card="routines"]')).toBeNull();
    expect(host.querySelector('[data-opened-panel-page="settings"]')).not.toBeNull();
    for (const page of ["memory", "skills", "execution"]) {
      click(`button[data-panel-page="${page}"]`);
      expect(document.querySelector('[aria-modal="true"] [data-opened-panel-page]')?.getAttribute("data-opened-panel-page")).toBe(page);
      click('[aria-modal="true"] button[aria-label="Close"]');
      expect(host.querySelector('[data-panel-tabpanel="settings"]')).not.toBeNull();
    }
    click('button[data-panel-tab="settings"]');
    expect(host.querySelector('[data-opened-panel-page="settings"]')).not.toBeNull();
    expect(fixture.dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "toggleSettings", section: "access" }));
    fixture.dispatch.mockClear();
    click('button[data-panel-page="folder"]');
    expect(document.querySelector('[aria-modal="true"] [data-opened-panel-page="folder"]')).not.toBeNull();
    expect(host.querySelector('[data-panel-tabpanel="settings"]')).not.toBeNull();
    expect(fixture.dispatch).not.toHaveBeenCalled();
    click('[aria-modal="true"] button[aria-label="Close"]');
    expect(host.querySelector('[data-panel-tabpanel="settings"]')).not.toBeNull();
  });
});
