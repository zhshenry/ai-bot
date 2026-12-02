import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({
  app: { name: "AI Bot" },
  Menu: { buildFromTemplate: (template) => template },
}));

import { readFileSync } from "node:fs";
import nativeText from "./native-text.cjs";
import { buildApplicationMenu } from "./menu.mjs";

describe("buildApplicationMenu", () => {
  const originalPlatform = process.platform;

  function withPlatform(platform, fn) {
    Object.defineProperty(process, "platform", { value: platform, configurable: true });
    try {
      return fn();
    } finally {
      Object.defineProperty(process, "platform", { value: originalPlatform, configurable: true });
    }
  }

  const environments = [{ id: "x", name: "X", origin: "http://localhost" }];
  const build = (platform, overrides = {}) =>
    withPlatform(platform, () =>
      buildApplicationMenu({
        environments,
        activeId: "x",
        onSwitch: vi.fn(),
        onAddFromClipboard: vi.fn(),
        onForget: vi.fn(),
        ...overrides,
      }),
    );

  it.each([ "linux", "win32"])("lists a saved local environment by its folder, so switching servers never fails on %s", platform => {
    const onSwitch = vi.fn();
    const local = { id: "e1", kind: "local", name: "Work", dataDir: "/Users/me/.aibot-work" };
    const tailnet = { id: "t1", name: "Mac mini", origin: "https://mac-mini.tail1f3f14.ts.net" };
    const template = build(platform, { environments: [local, tailnet], activeId: "t1", onSwitch });
    const items = template.find(entry => entry.label === "Server").submenu;
    expect(items.find(entry => entry.label === "Work — /Users/me/.aibot-work")).toMatchObject({ checked: false });
    expect(items.find(entry => entry.label === "Mac mini — mac-mini.tail1f3f14.ts.net")).toMatchObject({ checked: true });
    items.find(entry => entry.label.startsWith("Work")).click();
    expect(onSwitch).toHaveBeenCalledWith("e1");
  });

  it.each(["linux", "win32"])("does not add an app menu on %s", (platform) => {
    const template = build(platform);
    expect(template[0].role).toBe("fileMenu");
    for (const item of template) {
      expect(item.label).not.toBe("AI Bot");
    }
  });

  it.each([ "linux", "win32"])("offers native organisation sign-in while a hosted workspace is active on %s", platform => {
    const onOrganizationSignIn = vi.fn();
    const template = build(platform, { onOrganizationSignIn });
    const item = template.find(entry => entry.label === "Server").submenu.find(entry => entry.id === "organization-sign-in");
    expect(item.label).toBe("Sign in with your organization…");
    item.click();
    expect(onOrganizationSignIn).toHaveBeenCalledOnce();
  });

  it("mirrors Add a Cloud… under the saved servers only when main offers it, and names My Cloud's line", () => {
    const servers = [{ id: "cloud", name: "My Cloud", origin: "https://aibot-u-1.fly.dev" }];
    const without = build("win32", { environments: servers }).find(entry => entry.label === "Server").submenu;
    expect(without.some(entry => entry.id === "add-cloud")).toBe(false);
    expect(without.find(entry => entry.type === "radio" && entry.label.startsWith("My Cloud")).label).toBe("My Cloud — aibot-u-1.fly.dev");
    const onAddCloud = vi.fn();
    const submenu = build("win32", { environments: servers, onAddCloud, sublabels: { cloud: "Always on" } }).find(entry => entry.label === "Server").submenu;
    expect(submenu.map(entry => entry.id ?? entry.label ?? entry.type).slice(0, 4)).toEqual(["This computer", "My Cloud — Always on", "add-cloud", "separator"]);
    submenu.find(entry => entry.id === "add-cloud").click();
    expect(onAddCloud).toHaveBeenCalledOnce();
    expect(submenu.find(entry => entry.id === "add-cloud").label).toBe("Add a Cloud…");
  });

  it("once My Cloud is home, lists only the other saved servers with Back to My Cloud, and has no Server menu without any", () => {
    const home = { origin: "https://aibot-t-1.fly.dev", onBack: vi.fn() };
    const cloud = { id: "c", name: "My Cloud", origin: home.origin };
    const office = { id: "o", name: "Office", origin: "https://office.example.test" };
    const alone = build("win32", { environments: [cloud], activeId: "c", home });
    expect(alone.find((entry) => entry.label === "Server")).toBeUndefined();
    const onSwitch = vi.fn();
    const both = build("win32", { environments: [cloud, office], activeId: "o", home, onSwitch });
    const items = both.find((entry) => entry.label === "Server").submenu.filter((entry) => entry.label);
    expect(items.map((entry) => entry.label)).toEqual(["Back to My Cloud", "Office — office.example.test", "Add Server from Copied Pairing Link…", "Forget “Office”"]);
    items[0].click();
    expect(home.onBack).toHaveBeenCalledOnce();
    expect(items.some((entry) => /This computer|organization|Add a Cloud|Connect to another computer/.test(entry.label))).toBe(false);
    const onCloud = build("win32", { environments: [cloud, office], activeId: "c", home }).find((entry) => entry.label === "Server").submenu;
    expect(onCloud.find((entry) => entry.id === "back-to-my-cloud").enabled).toBe(false);
  });

  it("uses the retained Chinese catalog for the menu and This computer", () => {
    const { t } = nativeText.createNativeText({ saved: "zh" });
    const zh = JSON.parse(readFileSync(new URL("../src/locales/zh.json", import.meta.url), "utf8"));
    const template = build("win32", { t, activeId: "local", onAddCloud: vi.fn() });
    const server = template.find((entry) => entry.label === zh["native.menu.server"]);
    expect(server.submenu[0].label).toBe(zh["place.local"]);
    expect(server.submenu.find((entry) => entry.id === "add-cloud").label).toBe("添加 Cloud…");
    expect(template.some(entry => entry.role === "appMenu")).toBe(false);
    expect(template[0].submenu.at(-1)).toEqual({ role: "quit", label: "退出" });
    expect(template.map((entry) => entry.label)).toEqual(["文件", "编辑", "服务器", "显示", "窗口"]);
    for (const platform of ["win32", "linux"]) expect(build(platform, { t })[0].submenu[0].label).toBe("退出");
  });

  // Electron 43.7.9 lib/browser/api/menu-item-roles.ts: each role menu's default items, in order.
  const ELECTRON_DEFAULTS = {
    win32: {
      fileMenu: ["quit"],
      editMenu: ["undo", "redo", "-", "cut", "copy", "paste", "delete", "-", "selectAll"],
      viewMenu: ["reload", "forceReload", "toggleDevTools", "-", "resetZoom", "zoomIn", "zoomOut", "-", "togglefullscreen"],
      windowMenu: ["minimize", "zoom", "close"],
    },
  };
  ELECTRON_DEFAULTS.linux = ELECTRON_DEFAULTS.win32;
  const roles = (items) => items.filter((item) => item.visible !== false).map((item) => (item.type === "separator" ? "-" : item.submenu ? roles(item.submenu) : item.role));
  const labelled = (items) => items.flatMap((item) => (item.type === "separator" ? [] : [item, ...(item.submenu ? labelled(item.submenu) : [])]));

  it.each([ "win32", "linux"])("writes out Electron's own role menus on %s, each item with a label", (platform) => {
    const template = build(platform);
    for (const [role, expected] of Object.entries(ELECTRON_DEFAULTS[platform])) {
      const menu = template.find((entry) => entry.role === role);
      expect(roles(menu.submenu), role).toEqual(expected);
    }
    const items = labelled(template);
    expect(items.filter((item) => typeof item.label !== "string" || !item.label)).toEqual([]);
    expect(items.filter((item) => item.role).length).toBeGreaterThan(15);
  });

  it.each([["win32", true], ["linux", true],])("zooms in with Ctrl+= too on %s, without a second visible Zoom In", (platform, extra) => {
    const view = build(platform).find((entry) => entry.role === "viewMenu").submenu;
    const zoomIn = view.filter((entry) => entry.role === "zoomIn");
    expect(zoomIn.filter((entry) => entry.visible !== false)).toEqual([{ role: "zoomIn", label: "Zoom In" }]);
    expect(zoomIn.filter((entry) => entry.accelerator === "Control+=")).toEqual(extra ? [{ role: "zoomIn", label: "Zoom In", accelerator: "Control+=", visible: false }] : []);
  });

  it("keeps Electron's English labels for every role item in English", () => {
    const english = { close: "Close", undo: "Undo", redo: "Redo", cut: "Cut", copy: "Copy", paste: "Paste",
      delete: "Delete", selectAll: "Select All", reload: "Reload", forceReload: "Force Reload",
      toggleDevTools: "Toggle Developer Tools", resetZoom: "Actual Size", zoomIn: "Zoom In", zoomOut: "Zoom Out", togglefullscreen: "Toggle Full Screen",
      minimize: "Minimize", zoom: "Zoom", quit: "Quit" };
    for (const platform of ["win32", "linux"]) for (const item of labelled(build(platform)).filter((entry) => entry.role && !entry.role.endsWith("Menu"))) {
      expect(item.label, `${platform}:${item.role}`).toBe(item.role === "quit" && platform === "win32" ? "Exit" : english[item.role]);
    }
    expect(build("win32")[0].submenu[0].label).toBe("Exit");
    expect(build("linux")[0].submenu[0].label).toBe("Quit");
    expect(build("linux").find((entry) => entry.role === "windowMenu").submenu.at(-1).label).toBe("Close");
  });

  it.each(["win32", "linux"])("keeps the platform's exit label when login startup is available on %s", platform => {
    const onToggle = vi.fn();
    const file = build(platform, { openAtLogin: { checked: true, onToggle } }).find(entry => entry.role === "fileMenu");
    expect(file.submenu.at(-1)).toEqual({ role: "quit", label: platform === "win32" ? "Exit" : "Quit" });
    file.submenu[0].click();
    expect(onToggle).toHaveBeenCalledWith(false);
  });
});
