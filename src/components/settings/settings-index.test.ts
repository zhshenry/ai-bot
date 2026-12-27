import { describe, expect, it } from "vitest";
import { en } from "@/locales";
import { fullContext, LEGACY_SETTINGS, SETTINGS_INDEX, SETTINGS_PAGES, isSettingsPage, pageById, resolveSettingsTarget, searchSettings, visiblePages } from "./settings-index";

const context = fullContext();
const search = (query: string) => searchSettings(query, context, entry => en[entry.labelKey], page => en[page.labelKey]);
describe("consolidated settings destinations", () => {
  it("offers twelve canonical pages in the agreed order", () => {
    expect(visiblePages(context).map(page => page.id)).toEqual(["app", "appearance", "island", "shortcuts", "ai", "usage", "bots", "desktops", "data", "vault", "beta", "about"]);
    expect(isSettingsPage("plan")).toBe(false);
    expect(isSettingsPage("devices")).toBe(false);
  });
  it("routes every legacy section to an actual page without reviving billing or pairing", () => {
    for (const section of Object.keys(LEGACY_SETTINGS) as Array<keyof typeof LEGACY_SETTINGS>) {
      const target = resolveSettingsTarget(section, context);
      expect(isSettingsPage(target.page), section).toBe(true);
    }
    expect(resolveSettingsTarget("plan", context)).toEqual({ page: "app" });
    expect(resolveSettingsTarget("devices", context)).toEqual({ page: "desktops", anchor: "runtime-status" });
    expect(resolveSettingsTarget("account", context)).toEqual({ page: "app", anchor: "you" });
    expect(resolveSettingsTarget("updates", context)).toEqual({ page: "about", anchor: "updates" });
    expect(resolveSettingsTarget("islandSettings", context)).toEqual({ page: "island", anchor: "island" });
    expect(resolveSettingsTarget("backups", context)).toEqual({ page: "data", anchor: "backups" });
    expect(resolveSettingsTarget("experimental", context)).toEqual({ page: "beta", anchor: "early" });
  });
  it("handles stale or unknown persisted requests safely", () => {
    expect(resolveSettingsTarget("removed-page" as never, context)).toEqual({ page: "app" });
  });
  it("does not expose admin controls to team members", () => {
    const member = fullContext({ team: true, admin: false });
    expect(visiblePages(member).map(page => page.id)).toEqual(["app", "appearance", "island", "shortcuts", "bots", "vault", "beta", "about"]);
    for (const overrides of [{ team: true }, { client: true }, { admin: false }]) expect(searchSettings("feishu", fullContext(overrides), entry => en[entry.labelKey], page => en[page.labelKey]).some(hit => hit.entry.jump === "messaging")).toBe(false);
    expect(resolveSettingsTarget("ai", member)).toEqual({ page: "app", missing: "ai" });
    expect(resolveSettingsTarget("usage", member)).toEqual({ page: "app", missing: "usage" });
    expect(visiblePages(fullContext({ client: true })).some(page => page.id === "usage")).toBe(false);
    expect(visiblePages(fullContext({ team: false, admin: false })).some(page => page.id === "usage")).toBe(false);
    expect(searchSettings("chrome driver", member, entry => en[entry.labelKey], page => en[page.labelKey]).some(hit => hit.entry.id === "browser-engine")).toBe(false);
    expect(searchSettings("智能 UI", member, entry => en[entry.labelKey], page => en[page.labelKey]).some(hit => hit.entry.id === "intelligent-ui")).toBe(false);
    expect(resolveSettingsTarget("beta", fullContext({ client: true }))).toEqual({ page: "app", missing: "beta" });
  });
  it("offers the island only in the desktop app outside remote-client mode", () => {
    for (const overrides of [{ desktop: false }, { client: true }]) {
      const ctx = fullContext(overrides);
      expect(visiblePages(ctx).some(page => page.id === "island")).toBe(false);
      expect(resolveSettingsTarget("islandSettings", ctx)).toEqual({ page: "app", missing: "island" });
    }
  });
  it("only finds Intelligent UI in a supported personal workspace", () => {
    for (const overrides of [{ intelligentUi: undefined }, { cloud: true }, { team: true }, { client: true }]) {
      const hits = searchSettings("intelligent ui", fullContext(overrides), entry => en[entry.labelKey], page => en[page.labelKey]);
      expect(hits.some(hit => hit.entry.id === "intelligent-ui")).toBe(false);
    }
  });
  it("offers the island only in the desktop app outside remote-client mode", () => {
    for (const overrides of [{ desktop: false }, { client: true }]) {
      const ctx = fullContext(overrides);
      expect(visiblePages(ctx).some(page => page.id === "island")).toBe(false);
      expect(resolveSettingsTarget("islandSettings", ctx)).toEqual({ page: "app", missing: "island" });
    }
  });
  it("contains no retired destinations in search", () => {
    const ids = SETTINGS_INDEX.map(entry => entry.id);
    expect(ids).not.toContain("add-device");
    expect(ids).not.toContain("other-computers");
    expect(ids).not.toContain("new-bots");
    expect(ids).not.toContain("room-feed");
    expect(ids).not.toContain("move");
    for (const entry of SETTINGS_INDEX) expect(SETTINGS_PAGES).toContain(pageById(entry.page));
  });
  it.each([
    ["api key", "ai"], ["模型", "ai"], ["language", "app"], ["notifications", "app"],
    ["backup", "data"], ["restore", "data"], ["docker", "desktops"], ["socks5", "desktops"], ["rules", "bots"],
    ["feedback", "about"], ["diagnostics", "about"], ["version", "about"], ["关于", "about"], ["更新", "about"],
    ["automatic updates", "about"], ["自动更新", "about"],
    ["hotkeys", "shortcuts"], ["快捷键", "shortcuts"],
    ["desktop island", "island"], ["灵动岛", "island"], ["置物架", "island"],
    ["tokens", "usage"], ["总量", "usage"], ["累计", "usage"],
    ["beta", "beta"], ["抢先", "beta"], ["write skills", "beta"], ["自动学习技能", "beta"],
    ["智能 UI", "beta"], ["交互卡片", "beta"], ["interactive replies", "beta"],
  ])("finds %s in %s", (query, page) => { expect(search(query).some(hit => hit.entry.page === page)).toBe(true); });
  it.each(["微信", "QQ", "飞书", "feishu", "消息渠道"])("redirects %s to messaging apps", query => {
    expect(search(query).some(hit => hit.entry.jump === "messaging")).toBe(true);
  });
  it("keeps CLI connection management separate from model connections", () => {
    expect(search("native cli").find(hit => hit.entry.id === "native-cli")?.entry.jump).toBe("local-ai");
    expect(search("model providers").find(hit => hit.entry.id === "providers")?.entry.page).toBe("ai");
  });
  it("locates the directly visible browser controls", () => {
    expect(search("socks5").find(hit => hit.entry.id === "browser-proxy")?.entry.anchor).toBe("browser-proxy");
    expect(search("chrome driver").find(hit => hit.entry.id === "browser-engine")?.entry).toMatchObject({ page: "beta", anchor: "new-browser" });
  });
  it("locates logs in About's troubleshooting disclosure", () => {
    expect(search("日志")[0]?.entry).toMatchObject({ id: "troubleshooting", page: "about", anchor: "troubleshooting" });
    expect(search("log folder")[0]?.entry.id).toBe("troubleshooting");
  });
  it.each([["boat", "cloud-desktop"], ["ssh", "server-desktop"]])("locates %s in its desktop connection fold", (query, anchor) => {
    expect(search(query).find(hit => hit.entry.id === anchor)?.entry.anchor).toBe(anchor);
    expect(SETTINGS_INDEX.some(entry => entry.id === "computer-connections")).toBe(false);
  });
  it.each([
    [{}, "ai", "voice-calls"],
    [{ team: true, admin: false }, "app", "call"],
    [{ client: true }, "app", "call"],
  ] as const)("keeps one device call preference accessible for %j", (overrides, page, anchor) => {
    const ctx = fullContext(overrides);
    const hits = searchSettings("default call mode", ctx, entry => en[entry.labelKey], one => en[one.labelKey]);
    expect(hits.map(hit => ({ page: hit.entry.page, anchor: hit.entry.anchor }))).toEqual([{ page, anchor }]);
  });
  it("does not advertise the retired frame switch or common webpages", () => {
    expect(search("window frame")).toEqual([]);
    expect(search("title bar")).toEqual([]);
    expect(search("pinned panels")).toEqual([]);
    expect(search("web panels")).toEqual([]);
    expect(search("固定的面板")).toEqual([]);
    expect(search("room feed")).toEqual([]);
    expect(search("群组动态")).toEqual([]);
  });
});
