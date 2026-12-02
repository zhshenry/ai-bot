import { describe, expect, it } from "vitest";
import { parseStoredConfig } from "./config.ts";
import { liveConfigWithEnv } from "./live-config.ts";
import { liveCallKey, liveSetupProblem } from "./live-settings.ts";
import { providerConfigured, speak, voiceProvider } from "./tts/index.ts";

describe("removed speech providers", () => {
  for (const provider of ["fish", "elevenlabs"]) {
    it(`keeps other settings and requires a new choice after ${provider}`, () => {
      const cfg = parseStoredConfig({
        profile: { name: "Henry" }, openai: { key: "existing-model-key" },
        tts: { provider, key: "retired-key", fishKey: "retired-fish-key", voice: "retired-voice", everyReply: true },
        live: { provider, key: "retired-live-key", fishAgentId: "old-agent", elevenlabsAgentId: "old-agent" },
      });
      expect(cfg.profile?.name).toBe("Henry");
      expect(cfg.openai?.key).toBe("existing-model-key");
      expect(cfg.tts).toEqual({ provider: "none" });
      expect(voiceProvider(cfg)).toBe("none");
      expect(providerConfigured(cfg)).toBe(false);
      expect(() => speak(cfg, "hello")).toThrow();
      expect(cfg.live?.provider).toBe("off");
      expect(liveCallKey(cfg)).toBeNull();
      expect(liveSetupProblem(cfg)).not.toBeNull();
    });
  }
});

it("disables a retired image primary without switching to a paid fallback", () => {
  const cfg = parseStoredConfig({ imageGen: { primary: { provider: "higgsfield", model: "old" }, fallback: { provider: "openai", model: "gpt-image-2" } }, openai: { key: "keep-model-key" } });
  expect(cfg.imageGen?.primary).toEqual({ provider: "none", model: "" });
  expect(cfg.imageGen).not.toHaveProperty("fallback");
  expect(cfg.openai?.key).toBe("keep-model-key");
});

it("disables retired Live environment providers without falling back to a saved OpenAI key", () => {
  for (const provider of ["fish", "elevenlabs", "off"]) {
    const live = liveConfigWithEnv({ provider: "openai", key: "keep-openai-key" }, { AI_BOT_LIVE_PROVIDER: provider });
    expect(live.provider).toBe("off");
    expect(liveCallKey({ live, openai: { key: "existing-model-key" } } as Parameters<typeof liveCallKey>[0])).toBeNull();
  }
});
