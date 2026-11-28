import { describe, expect, it } from "vitest";
import { en } from "@/locales";
import { fullContext, LEGACY_SETTINGS, SETTINGS_INDEX, SETTINGS_PAGES, isSettingsPage, pageById, resolveSettingsTarget, searchSettings, visiblePages } from "./settings-index";

const context = fullContext();
const search = (query: string) => searchSettings(query, context, entry => en[entry.labelKey], page => en[page.labelKey]);
describe("consolidated settings destinations", () => {
  it("offers seven canonical pages in the agreed order", () => {
    expect(visiblePages(context).map(page => page.id)).toEqual(["app", "appearance", "ai", "bots", "desktops", "data", "vault"]);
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
    expect(resolveSettingsTarget("backups", context)).toEqual({ page: "data", anchor: "backups" });
  });
  it("handles stale or unknown persisted requests safely", () => {
    expect(resolveSettingsTarget("removed-page" as never, context)).toEqual({ page: "app" });
  });
  it("does not expose admin controls to team members", () => {
    const member = fullContext({ team: true, admin: false });
    expect(visiblePages(member).map(page => page.id)).toEqual(["app", "appearance", "bots", "vault"]);
    expect(resolveSettingsTarget("ai", member)).toEqual({ page: "app", missing: "ai" });
  });
  it("contains no retired destinations in search", () => {
    const ids = SETTINGS_INDEX.map(entry => entry.id);
    expect(ids).not.toContain("add-device");
    expect(ids).not.toContain("other-computers");
    expect(ids).not.toContain("new-bots");
    expect(ids).not.toContain("move");
    for (const entry of SETTINGS_INDEX) expect(SETTINGS_PAGES).toContain(pageById(entry.page));
  });
  it.each([
    ["api key", "ai"], ["模型", "ai"], ["language", "app"], ["notifications", "app"],
    ["backup", "data"], ["restore", "data"], ["docker", "desktops"], ["socks5", "desktops"], ["rules", "bots"],
  ])("finds %s in %s", (query, page) => { expect(search(query).some(hit => hit.entry.page === page)).toBe(true); });
  it("keeps CLI connection management separate from model connections", () => {
    expect(search("native cli").find(hit => hit.entry.id === "native-cli")?.entry.jump).toBe("local-ai");
    expect(search("model providers").find(hit => hit.entry.id === "providers")?.entry.page).toBe("ai");
  });
  it("locates browser maintenance inside its actual disclosure", () => {
    expect(search("socks5").find(hit => hit.entry.id === "browser-proxy")?.entry.anchor).toBe("browser-advanced");
  });
});
