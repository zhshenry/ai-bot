import { describe, expect, it } from "vitest";
import { resolveBotComputerLayout } from "./bot-computer-layout";

const both = { width: 1600, botOpen: true, computerOpen: true, activePanel: "computer" as const, preferredWidth: 400, sidebarIcons: false };

describe("Bot and computer columns", () => {
  it("uses a small amount of chat flexibility before folding navigation", () => {
    expect(resolveBotComputerLayout({ ...both, width: 1500 })).toMatchObject({ sidebarCollapsed: false, botVisible: true, computerVisible: true });
    expect(resolveBotComputerLayout({ ...both, width: 1480 })).toMatchObject({ sidebarCollapsed: false, bothFit: true });
    expect(resolveBotComputerLayout({ ...both, width: 1479 })).toMatchObject({ sidebarCollapsed: true, bothFit: true });
  });

  it("keeps a folded navigation stable until the restore margin is available", () => {
    expect(resolveBotComputerLayout({ ...both, width: 1520, sidebarWasCollapsed: true }).sidebarCollapsed).toBe(true);
    expect(resolveBotComputerLayout({ ...both, width: 1543, sidebarWasCollapsed: true }).sidebarCollapsed).toBe(true);
    expect(resolveBotComputerLayout({ ...both, width: 1544, sidebarWasCollapsed: true }).sidebarCollapsed).toBe(false);
  });

  it("honors manual expansion by selecting a single right pane", () => {
    expect(resolveBotComputerLayout({ ...both, width: 1400, sidebarExpanded: true })).toMatchObject({ sidebarCollapsed: false, bothFit: false, botVisible: false, computerVisible: true });
    expect(resolveBotComputerLayout({ ...both, width: 1400, sidebarExpanded: true, activePanel: "bot" })).toMatchObject({ sidebarCollapsed: false, botVisible: true, computerVisible: false });
  });

  it("keeps all three columns and the expanded navigation when they fit", () => {
    expect(resolveBotComputerLayout(both)).toMatchObject({ sidebarCollapsed: false, botVisible: true, computerVisible: true, computerWidth: 400, bothFit: true, fullScreen: false });
  });

  it("folds navigation before hiding Bot details", () => {
    expect(resolveBotComputerLayout({ ...both, width: 1400 })).toMatchObject({ sidebarCollapsed: true, botVisible: true, computerVisible: true, bothFit: true });
  });

  it("hides details only after the navigation has folded", () => {
    expect(resolveBotComputerLayout({ ...both, width: 1200 })).toMatchObject({ sidebarCollapsed: true, botVisible: false, computerVisible: true, bothFit: false });
  });

  it("switches to the requested pane when both do not fit", () => {
    expect(resolveBotComputerLayout({ ...both, width: 1200, activePanel: "bot" })).toMatchObject({ botVisible: true, computerVisible: false });
  });

  it("keeps either pane available independently", () => {
    expect(resolveBotComputerLayout({ ...both, botOpen: false, activePanel: "bot" })).toMatchObject({ botVisible: false, computerVisible: true });
    expect(resolveBotComputerLayout({ ...both, computerOpen: false })).toMatchObject({ botVisible: true, computerVisible: false });
  });

  it("gives a large computer priority over details without losing its chosen width", () => {
    expect(resolveBotComputerLayout({ ...both, preferredWidth: 960 })).toMatchObject({ sidebarCollapsed: true, botVisible: false, computerWidth: 960 });
    expect(resolveBotComputerLayout({ ...both, width: 2200, preferredWidth: 960 })).toMatchObject({ botVisible: true, computerWidth: 960 });
  });

  it("constrains a narrow desktop computer while leaving chat usable", () => {
    expect(resolveBotComputerLayout({ ...both, width: 900 })).toMatchObject({ computerWidth: 360, fullScreen: false });
  });

  it("uses the full right workspace when chat and a pane cannot fit", () => {
    expect(resolveBotComputerLayout({ ...both, width: 800 })).toMatchObject({ computerWidth: 708, fullScreen: true });
  });

  it("uses a single full-width pane on phones", () => {
    expect(resolveBotComputerLayout({ ...both, width: 600 })).toMatchObject({ computerWidth: 600, botVisible: false, computerVisible: true, fullScreen: true });
    expect(resolveBotComputerLayout({ ...both, width: 600, activePanel: "bot" })).toMatchObject({ botVisible: true, computerVisible: false, fullScreen: true });
  });

  it("honors an already collapsed or absent navigation", () => {
    expect(resolveBotComputerLayout({ ...both, sidebarIcons: true }).maxComputerWidth).toBe(960);
    expect(resolveBotComputerLayout({ ...both, sidebarShown: false }).maxComputerWidth).toBe(960);
  });
});
