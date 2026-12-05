// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { readComputerPanelView } from "@/lib/computer-panel-view";
import type { Bot } from "@/state/store";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn(), section: "library" }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => false }));
vi.mock("./bot-settings/useSlackManagement", () => ({ useSlackManagementUrl: () => null }));
vi.mock("./bot-settings/useBotSettingsDerived", () => ({ useBotSettingsDerived: () => ({ botRoutines: [], activeState: "idle", patch: vi.fn() }) }));
vi.mock("./bot-settings/SkillsSection", async original => ({ ...await original<typeof import("./bot-settings/SkillsSection")>(), useManagedSkills: () => ({ skills: [], loading: false }) }));
vi.mock("./bot-panel/use-memory-doc", () => ({ useMemoryDoc: () => ({ docs: [], thread: null, error: false }) }));
vi.mock("./bot-panel/use-bot-library", () => ({ useBotLibrary: () => null }));
vi.mock("./bot-panel/pages", () => ({ PageBody: ({ page }: { page: string }) => createElement("div", { "data-opened-panel-page": page }), pageSurfaceCls: "" }));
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
  const button = host.querySelector<HTMLButtonElement>(selector);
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

  it("opens resources from Activity and keeps Bot settings directly in Details", () => {
    fixture.section = "overview";
    show();
    expect(host.querySelector('[data-opened-panel-page="settings"]')).not.toBeNull();
    click('button[data-panel-tab="details"]');
    for (const page of ["memory", "skills", "execution"]) {
      click(`button[data-panel-page="${page}"]`);
      expect(host.querySelector("[data-opened-panel-page]")?.getAttribute("data-opened-panel-page")).toBe(page);
      click("button[data-panel-back]");
      expect(host.querySelector('[data-panel-tabpanel="details"]')).not.toBeNull();
    }
    click('button[data-panel-tab="settings"]');
    expect(host.querySelector('[data-opened-panel-page="settings"]')).not.toBeNull();
    expect(fixture.dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: "toggleSettings", section: "access" }));
    click('button[data-panel-tab="details"]');
    fixture.dispatch.mockClear();
    click('button[data-panel-page="folder"]');
    expect(fixture.dispatch.mock.calls.map(([action]) => action)).toEqual([
      { type: "select", id: bot.id },
      { type: "toggleSettings", open: false },
      { type: "toggleComputer", open: true },
    ]);
    expect(readComputerPanelView(bot.id)).toBe("files");
  });
});
