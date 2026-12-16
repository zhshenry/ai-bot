import { describe, expect, it } from "vitest";

import en from "@/locales/en.json";
import { BOT_SECTIONS } from "../bot-settings/sections";
import { isPanelPage, PAGE_IDS, PAGES, PANEL_TABS, sectionTarget, PANEL_PAGES, TAB_LABEL } from "./page-registry";

describe("the bot panel's page registry", () => {
  it("opens on Activity and keeps Settings last", () => {
    expect(PANEL_TABS).toEqual(["activity", "library", "computer", "settings"]);
  });

  it("lands every settings section on a tab, and on a Simple page that lives on that tab", () => {
    for (const { id } of BOT_SECTIONS) {
      const target = sectionTarget(id);
      expect(PANEL_TABS).toContain(target.tab);
      if (target.page) {
        expect(isPanelPage(target.page), id).toBe(true);
        expect(PAGES[target.page].home, id).toBe(target.tab);
      }
    }
  });

  it.each([
    ["overview", { tab: "activity" }], ["identity", { tab: "settings" }],
    ["soul", { tab: "settings", anchor: "instructions", editInstructions: true }],
    ["skills", { tab: "settings", page: "skills" }], ["memory", { tab: "settings", page: "memory" }], ["routines", { tab: "activity", anchor: "routines" }],
    ["access", { tab: "computer" }], ["model", { tab: "settings", page: "model" }], ["permissions", { tab: "settings", page: "approvals" }],
    ["voice", { tab: "settings", page: "more" }], ["visibility", { tab: "settings", page: "visibility" }], ["history", { tab: "settings", page: "more" }], ["usage", { tab: "settings" }], ["slack", { tab: "settings", page: "more" }],
  ] as const)("sends a %s link to %o", (section, target) => {
    expect(sectionTarget(section)).toEqual(target);
  });

  it("keeps editors on their owning tabs", () => {
    expect(PANEL_PAGES).toEqual(["settings", "model", "approvals", "reply", "more", "routines", "visibility", "memory", "skills", "folder", "execution", "browser", "where"]);
    const home = Object.fromEntries(PANEL_PAGES.map((page) => [page, PAGES[page].home]));
    expect(home).toEqual({
      settings: "settings", model: "settings", approvals: "settings", reply: "settings", more: "settings", routines: "activity", visibility: "settings",
      memory: "settings", skills: "settings", folder: "settings", execution: "settings",
      browser: "computer", where: "computer",
    });
    expect(isPanelPage("mcp")).toBe(false);
    expect(isPanelPage("apps")).toBe(false);
    expect(isPanelPage("folder")).toBe(true);
    expect(PAGES.folder.home).toBe("settings");
  });

  it("names every page, its intro and every tab in English copy", () => {
    const keys = en as Record<string, string>;
    for (const id of PAGE_IDS) {
      expect(keys[PAGES[id].title], id).toBeTruthy();
      if (PAGES[id].intro) expect(keys[PAGES[id].intro], id).toBeTruthy();
    }
    for (const tab of PANEL_TABS) expect(keys[TAB_LABEL[tab]]).toBeTruthy();
    expect(PANEL_TABS.map((tab) => keys[TAB_LABEL[tab]])).toEqual(["Activity", "Library", "Computer", "Settings"]);
    expect(keys[PAGES.settings.title]).toBe("Bot settings");
  });
});
