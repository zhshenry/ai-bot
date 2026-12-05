import { describe, expect, it } from "vitest";

import en from "@/locales/en.json";
import { BOT_SECTIONS } from "../bot-settings/sections";
import { isPanelPage, PAGE_IDS, PAGES, PANEL_TABS, sectionTarget, PANEL_PAGES, TAB_LABEL } from "./page-registry";

describe("the bot panel's page registry", () => {
  it("has four tabs: Details, Activity, Library and Computer", () => {
    expect(PANEL_TABS).toEqual(["settings", "details", "library", "computer"]);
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
    ["overview", { tab: "settings" }], ["identity", { tab: "settings" }],
    ["soul", { tab: "settings", anchor: "instructions", editInstructions: true }],
    ["skills", { tab: "details", page: "skills" }], ["memory", { tab: "details", page: "memory" }], ["routines", { tab: "details", page: "routines" }],
    ["access", { tab: "computer" }], ["model", { tab: "details", anchor: "model" }], ["permissions", { tab: "settings", anchor: "approval" }],
    ["voice", { tab: "settings", anchor: "more" }], ["visibility", { tab: "settings", page: "visibility" }], ["history", { tab: "settings", anchor: "more" }], ["usage", { tab: "details" }], ["slack", { tab: "settings", anchor: "more" }],
  ] as const)("sends a %s link to %o", (section, target) => {
    expect(sectionTarget(section)).toEqual(target);
  });

  it("keeps settings links on Details, records on Activity, and environments on Computer", () => {
    expect(PANEL_PAGES).toEqual(["settings", "routines", "visibility", "memory", "skills", "execution", "browser", "where"]);
    const home = Object.fromEntries(PANEL_PAGES.map((page) => [page, PAGES[page].home]));
    expect(home).toEqual({
      settings: "settings", routines: "details", visibility: "settings",
      memory: "details", skills: "details", execution: "details",
      browser: "computer", where: "computer",
    });
    expect(isPanelPage("mcp")).toBe(false);
    expect(isPanelPage("apps")).toBe(false);
    expect(isPanelPage("folder")).toBe(false);
    expect(PAGES.folder.home).toBe("computer");
  });

  it("names every page, its intro and every tab in English copy", () => {
    const keys = en as Record<string, string>;
    for (const id of PAGE_IDS) {
      expect(keys[PAGES[id].title], id).toBeTruthy();
      if (PAGES[id].intro) expect(keys[PAGES[id].intro], id).toBeTruthy();
    }
    for (const tab of PANEL_TABS) expect(keys[TAB_LABEL[tab]]).toBeTruthy();
    expect(PANEL_TABS.map((tab) => keys[TAB_LABEL[tab]])).toEqual(["Details", "Activity", "Library", "Computer"]);
    expect(keys[PAGES.settings.title]).toBe("Bot settings");
  });
});
