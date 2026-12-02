import { describe, expect, it } from "vitest";
import { withoutRemovedServices } from "./removed-services.ts";
import { parseConfigPatch, parseStoredConfig } from "./config.ts";

describe("retired configuration migration", () => {
  it("removes retired controls without mutating the input or unrelated settings", () => {
    const old = { newBots: { effort: "high" }, cacheKeepWarm: { enabled: true }, features: { phonePush: true, usbPhoneTakeover: true, skillBurger: true }, profile: { name: "Existing owner" }, openai: { key: "keep-model-key" } };
    const original = structuredClone(old);
    const migrated = withoutRemovedServices(old);
    expect(migrated).toEqual({ features: {}, profile: old.profile, openai: old.openai });
    expect(old).toEqual(original);
    const parsed = parseStoredConfig(old);
    expect(parsed).not.toHaveProperty("newBots");
    expect(parsed).not.toHaveProperty("cacheKeepWarm");
    expect(parsed.features).not.toHaveProperty("phonePush");
    expect(parsed.features).not.toHaveProperty("usbPhoneTakeover");
    expect(parsed.features).not.toHaveProperty("skillBurger");
    expect(parseConfigPatch({ features: { usbPhoneTakeover: true } })).toEqual({ features: {} });
    expect(parseConfigPatch({ features: { skillBurger: true } })).toEqual({ features: {} });
    for (const field of ["newBots", "cacheKeepWarm"]) expect(parseConfigPatch({ [field]: { enabled: true } })).toEqual({});
  });
  it("never reuses a retired vendor's key or URL for Jev", () => {
    const migrated = withoutRemovedServices({ decider: { enabled: true, provider: "openrouter", key: "old-vendor-key", model: "old-model", baseUrl: "https://old-vendor.invalid", jobs: { roomRouting: true, extract: true } } });
    expect(migrated).toEqual({ decider: { enabled: false, provider: "off", jobs: { roomRouting: true } } });
    const current = { decider: { enabled: true, provider: "jev", key: "current-jev-key", jobs: { roomRouting: true } } };
    expect(withoutRemovedServices(current)).toEqual(current);
    const empty = { decider: {} };
    expect(withoutRemovedServices(empty)).toEqual(empty);
    const once = parseStoredConfig(empty);
    expect(parseStoredConfig(JSON.parse(JSON.stringify(once)))).toEqual(once);
  });
});
