import { describe, expect, it } from "vitest";
import { parseStoredConfig } from "../config.ts";
import { deciderConfigSchema } from "./config.ts";

describe("Jev auxiliary configuration", () => {
  it("validates the supported connection and group routing controls", () => {
    expect(deciderConfigSchema.parse({ provider: "jev", enabled: true, key: "unit-key", model: "jev-latest", jobs: { roomRouting: true } }).provider).toBe("jev");
    expect(deciderConfigSchema.safeParse({ provider: "off" }).success).toBe(true);
  });
  it.each(["openrouter", "custom", "workersai", "gemini"])("refuses %s as a new decision provider", provider => {
    expect(deciderConfigSchema.safeParse({ provider }).success).toBe(false);
  });
  it.each(["openrouterKey", "customKey", "workersAiToken", "workersAiAccountId"])("refuses the retired %s field", field => {
    expect(deciderConfigSchema.safeParse({ [field]: "unit-retired-value" }).success).toBe(false);
  });
  it("can read an older workspace without using its retired providers or dropping unrelated data", () => {
    const cfg = parseStoredConfig({ profile: { name: "Henry" }, decider: { enabled: true, provider: "openrouter", openrouterKey: "old-key" }, cacheKeepWarm: { enabled: true } });
    expect(cfg.profile?.name).toBe("Henry");
    expect(cfg.decider).toEqual({ enabled: false, provider: "off" });
    expect(cfg).not.toHaveProperty("cacheKeepWarm");
  });
});
