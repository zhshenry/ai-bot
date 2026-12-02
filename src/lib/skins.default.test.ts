import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const values = new Map<string, string>();
const os = { dark: false, listeners: new Set<() => void>() };

// Each case loads fresh modules over the same storage, as a launch would (main.tsx's order); interface-mode keeps a
// per-session choice.
async function boot() {
  vi.resetModules();
  const skins = await import("./skins");
  
  skins.applySkinChoice(skins.readSkinChoice());
  return { skin: document.documentElement.dataset.skin, advanced: false, stored: values.get("aibot-skin") };
}

function setOsDark(dark: boolean) {
  os.dark = dark;
  for (const listener of os.listeners) listener();
}

beforeEach(() => {
  values.clear();
  os.dark = false;
  os.listeners.clear();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  });
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("document", { documentElement: { dataset: {} as Record<string, string> } });
  vi.stubGlobal("matchMedia", (query: string) => ({
    get matches() { return query === "(prefers-color-scheme: dark)" && os.dark; },
    addEventListener: (_type: string, listener: () => void) => { os.listeners.add(listener); },
    removeEventListener: (_type: string, listener: () => void) => { os.listeners.delete(listener); },
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

describe("default skin", () => {
  it("opens a fresh install in Daylight and Simple mode regardless of the computer's setting", async () => {
    expect(await boot()).toEqual({ skin: "daylight", advanced: false, stored: "daylight" });
    values.clear();
    os.dark = true;
    expect(await boot()).toEqual({ skin: "daylight", advanced: false, stored: "daylight" });
  });

  it("keeps the selected theme when the computer changes its appearance", async () => {
    await boot();
    setOsDark(true);
    expect(document.documentElement.dataset.skin).toBe("daylight");
    setOsDark(false);
    expect(document.documentElement.dataset.skin).toBe("daylight");
  });

  it.each([false, true])("pins an old system preference to its current skin once (dark: %s)", async (dark) => {
    values.set("aibot-skin", "system");
    os.dark = dark;
    const skin = dark ? "midnight" : "daylight";
    expect(await boot()).toMatchObject({ skin, stored: skin });
    setOsDark(!dark);
    expect(document.documentElement.dataset.skin).toBe(skin);
    expect(await boot()).toMatchObject({ skin, stored: skin });
  });

  it("stops following the computer once someone picks a skin", async () => {
    await boot();
    const skins = await import("./skins");
    skins.applySkin("meadow");
    setOsDark(true);
    expect(document.documentElement.dataset.skin).toBe("meadow");
    expect(values.get("aibot-skin")).toBe("meadow");
  });

  it("keeps an install that ran before in Midnight when nobody picked a skin", async () => {
    values.set("aibot-skin", "midnight");
    expect(await boot()).toMatchObject({ skin: "midnight", stored: "midnight" });
  });

  it("keeps Midnight for an earlier install whose saved skin is missing or no longer exists", async () => {
    values.set("aibot-installed", "2026-01-01T00:00:00.000Z");
    expect(await boot()).toEqual({ skin: "midnight", advanced: false, stored: "midnight" });
    values.set("aibot-skin", "retired-skin");
    expect(await boot()).toMatchObject({ skin: "midnight", stored: "midnight" });
  });

  it("always honours a skin someone chose", async () => {
    values.set("aibot-skin", "lagoon");
    expect(await boot()).toMatchObject({ skin: "lagoon" });
    values.clear();
    values.set("aibot-skin", "midnight");
    values.set("aibot-advanced-mode", "0");
    expect(await boot()).toMatchObject({ skin: "midnight", advanced: false });
  });

  it("shows Daylight as the selected theme on a fresh install", async () => {
    os.dark = true;
    await boot();
    const { SkinPicker } = await import("@/components/SkinPicker");
    const picker = renderToStaticMarkup(createElement(SkinPicker));
    const pressed = [...picker.matchAll(/aria-pressed="true"[\s\S]*?<div class="text-\[13px\] font-medium text-ink">([^<]+)</g)].map(([, name]) => name);
    expect(pressed).toEqual(["Daylight"]);
  });

  it("reports the chosen skin in Settings as a checked radio, not a pressed button", async () => {
    os.dark = true;
    await boot();
    const [{ SkinPicker }, { SettingsLook }] = await Promise.all([import("@/components/SkinPicker"), import("@/components/SettingsPrimitives")]);
    const picker = renderToStaticMarkup(createElement(SettingsLook.Provider, { value: true }, createElement(SkinPicker)));
    const radios = [...picker.matchAll(/<button[^>]*role="radio"[^>]*>/g)].map(([radio]) => radio);
    expect(radios.filter((radio) => radio.includes('aria-checked="true"'))).toHaveLength(1);
    expect(radios.filter((radio) => radio.includes("aria-pressed"))).toEqual([]);
  });
});
