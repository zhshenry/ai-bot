import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";
import { en } from "@/locales";
import { SETTINGS_PLACES, type SettingsPlace } from "../../../shared/settings-places";
import { SETTINGS_INDEX, SETTINGS_PAGES } from "./settings-index";
import { buildSettingsPlaces, settingsPlacesFile } from "./settings-places";

describe("the places bots cite", () => {
  it("are written out as Settings' own index reads in English (node --experimental-strip-types scripts/gen-settings-places.ts)", () => {
    expect(readFileSync(new URL("../../../shared/settings-places.ts", import.meta.url), "utf8")).toBe(settingsPlacesFile(en));
  });

  it("hold every page and every row search can open, each once", () => {
    const ids = buildSettingsPlaces(en).map((place) => place.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual([...SETTINGS_PAGES.map((page) => `page:${page.id}`), ...SETTINGS_INDEX.map((entry) => entry.id), "sidebar"]);
  });

  it("names the actual consolidated locations", () => {
    const place = (id: string) => (SETTINGS_PLACES as readonly SettingsPlace[]).find(one => one.id === id);
    expect(place("keys")?.path).toBe("Settings → AI → Model connections");
    expect(place("cloud-desktop")?.path).toBe("Settings → Runtime environments → Cloud desktops");
    expect(place("server-desktop")?.path).toBe("Settings → Runtime environments → Your Linux servers");
    expect(place("computer-connections")).toBeUndefined();
    expect(place("language")?.path).toBe("Settings → General → Language");
    expect(place("page:about")?.path).toBe("Settings → About");
    expect(place("page:usage")?.path).toBe("Settings → Token usage");
    expect(place("help")?.path).toBe("Settings → About → Help");
    expect(place("updates")?.path).toBe("Settings → About → Updates");
    expect(place("shortcuts")?.path).toBe("Settings → Keyboard shortcuts");
    expect(place("page:island")?.path).toBe("Settings → Desktop island");
    expect(place("desktop-island")?.path).toBe("Settings → Desktop island → Desktop island settings");
    expect(place("backup-export")?.path).toContain("Settings → Data and backups");
    expect(place("add-device")).toBeUndefined();
    expect(place("page:plan")).toBeUndefined();
    expect(place("apps")?.path).toMatch(/^the Apps panel/);
  });
});
