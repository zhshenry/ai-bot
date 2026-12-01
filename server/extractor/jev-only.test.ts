import { describe, expect, it, vi } from "vitest";
import { createExtractor, describeExtractor, extractorReady } from "./index.ts";

describe("Jev-only helper extraction", () => {
  it("does not use legacy helper keys for unsupported field extraction", async () => {
    vi.stubEnv("AI_BOT_CLOUD_DECIDER_URL", "https://included.example"); vi.stubEnv("AI_BOT_CLOUD_DECIDER_TOKEN", "included-secret");
    try {
      const config = { decider: { key: "jev-secret", enabled: true, workersAiToken: "cf-secret", workersAiAccountId: "a".repeat(32), openrouterKey: "router-secret" }, openrouter: { key: "chat-secret" } };
      const fetchImpl = vi.fn<typeof fetch>();
      const extractor = createExtractor({ config: () => config, fetch: fetchImpl });
      expect(extractorReady(config)).toBe(false); expect(describeExtractor(config)).toEqual({ ready: false });
      expect(await extractor.extract("botExtract", { value: { type: "string" } }, { text: "text" })).toMatchObject({ ok: false, reason: "disabled" });
      expect(await extractor.testKey()).toMatchObject({ ok: false, reason: "disabled" });
      expect(fetchImpl).not.toHaveBeenCalled();
    } finally { vi.unstubAllEnvs(); }
  });
});
