import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { BUILT_IN_DRIVERS } from "./drivers/builtIn.ts";
import { createNativeCliInstance } from "./native-cli-provider.ts";
import { CLI_DEFAULT_MODEL } from "../shared/native-cli.ts";
import { recordEvents } from "./testing/events.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const testing = join(dirname(fileURLToPath(import.meta.url)), "testing");

describe("native CLI protocol turns", () => {
  it.each([
    ["claudeAgent", "fake-claude-cli.ts", ".claude/settings.json", '{"model":"claude-sonnet-5","env":{"ANTHROPIC_BASE_URL":"http://fixture-company","ANTHROPIC_AUTH_TOKEN":"fixture-secret"}}', "claude-opus-5"],
    ["codex", "fake-codex-app-server.ts", ".codex/config.toml", 'model="fixture-default"\nmodel_provider="work"\n[model_providers.work]\nbase_url="http://fixture-company"', "work::fixture-other"],
    ["grokAgent", "fake-acp-cli.ts", ".grok/config.toml", '[models]\ndefault="grok-a"', "grok-b"],
    ["cursorAgent", "fake-acp-cli.ts", ".grok/config.toml", '[models]\ndefault="grok-a"', "grok-b"],
    ["cursorAgent", "fake-acp-cli.ts", ".cursor/cli-config.json", '{"model":{"modelId":"cursor-a"}}', "cursor-b"],
    ["cursorAgent", "fake-acp-cli.ts", ".cursor/cli-config.json", '{"theme":"dark"}', "cursor-b"],
    ["piAgent", "fake-pi-cli.ts", ".pi/agent/settings.json", '{"defaultProvider":"openai","defaultModel":"gpt-4o"}', "ollama-cloud/glm-5.2"],
    ["deepseekAgent", "fake-acp-cli.ts", ".dsh/config.yaml", "model: deepseek-chat\n", "deepseek-reasoner"],
    ["hermesAgent", "fake-acp-cli.ts", ".hermes/config.yaml", "model:\n  provider: openrouter\n  default: fixture-a\n", "openrouter:fixture-b"],
  ] as const)("%s applies Bot model overrides and returns to the CLI default", async (kind, executable, configFile, contents, override) => {
    const home = mkdtempSync(join(tmpdir(), "ai-bot-native-protocol-"));
    const file = (name: string, text: string) => { const path = join(home, name);mkdirSync(dirname(path), { recursive: true });writeFileSync(path, text);return path; };
    const path = file(configFile, contents);
    file(".grok/auth.json", '{"access_token":"fixture-secret"}');
    const driver = BUILT_IN_DRIVERS.find((item) => item.driverKind === kind)!;
    const grok = configFile.startsWith(".grok/"), unified = kind === "cursorAgent" && grok;
    const models = grok ? "grok-a,grok-b" : kind === "cursorAgent" ? "cursor-a,cursor-b" : kind === "deepseekAgent" ? "deepseek-chat,deepseek-reasoner" : "openrouter:fixture-a,openrouter:fixture-b";
    const dump = join(home, "dump.json");
    const environment = { HOME: home, USERPROFILE: home, CLAUDE_CONFIG_DIR: join(home, ".claude"), CODEX_HOME: join(home, ".codex"), GROK_HOME: join(home, ".grok"), CURSOR_CONFIG_DIR: join(home, ".cursor"), PI_CODING_AGENT_DIR: join(home, ".pi/agent"), DSH_HOME: join(home, ".dsh"), HERMES_HOME: join(home, ".hermes"),
      ANTHROPIC_API_KEY: "fixture-secret", OPENAI_API_KEY: "fixture-secret", OPENROUTER_API_KEY: "fixture-secret", XAI_API_KEY: "fixture-secret", DEEPSEEK_API_KEY: "fixture-secret", CURSOR_API_KEY: "fixture-secret",
      FAKE_CLAUDE_AUTH: "in", FAKE_CLAUDE_MODE: "happy", FAKE_CLAUDE_DUMP: dump,
      FAKE_CODEX_DUMP: dump, FAKE_CODEX_DUMP_TURNS_ONLY: "1", FAKE_CODEX_MODE: "resume",
      FAKE_PI_DUMP: dump, FAKE_PI_MODE: "happy", FAKE_ACP_MODE: "happy", FAKE_ACP_DUMP: dump,
      FAKE_ACP_MODELS: models, FAKE_ACP_SESSION_MODELS: models, FAKE_ACP_TEXT_REPLY: "native fixture reply",
      FAKE_ACP_VERSION: unified ? "2.0.1" : kind === "cursorAgent" ? "2026.11.20-abcd" : "fixture 1.2.3",
    };
    const input = { instanceId: `native-${kind}`, displayName: undefined, enabled: true, nativeConfig: true as const, environment, config: driver.decodeConfig({ ...driver.defaultConfig(), cli: join(testing, executable) }) };
    const instance = await createNativeCliInstance(input, driver, (kind) => BUILT_IN_DRIVERS.find((item) => item.driverKind === kind)), recorder = recordEvents(instance.adapter);
    try {
      let resumeCursor: string | undefined;
      for (const model of [CLI_DEFAULT_MODEL, override, CLI_DEFAULT_MODEL]) {
        const { turnId } = await instance.adapter.sendTurn({ threadId: "fixture-thread", text: "native fixture", model, resumeCursor, cwd: home, system: "Fixture Bot instructions" });
        const completed = await recorder.until((event) => event.turnId === turnId && event.type === "turn.completed", 15_000);
        expect(completed, JSON.stringify(recorder.events.filter((event) => event.turnId === turnId))).toMatchObject({ ok: true });
        const session = recorder.events.find((event) => event.type === "session.started" && event.turnId === turnId);
        if (session?.type === "session.started" && typeof session.sessionId === "string") resumeCursor = session.sessionId;
      }
      const expected = instance.nativeConfig!().defaultModel ?? models.split(",")[0];
      const starts = recorder.events.filter((event) => event.type === "session.started");
      if (kind !== "codex") expect(starts.at(-1), JSON.stringify(starts)).toMatchObject({ model: expected });
      expect(readFileSync(path, "utf8")).toBe(contents);
      const recorded = readFileSync(dump, "utf8");
      if (kind === "hermesAgent") expect(JSON.parse(recorded).env.OPENAI_API_KEY).toBe("fixture-secret");
      if (grok) expect(JSON.parse(recorded).env.XAI_API_KEY).toBe("fixture-secret");
      if (unified) {
        expect(instance.driverKind).toBe("cursorAgent");expect(instance.adapter.provider).toBe("grokAgent");
        expect(JSON.parse(recorded).argv).toEqual(expect.arrayContaining(["agent", "stdio"]));
        expect(JSON.parse(recorded).argv).not.toContain("acp");
        expect(starts).toHaveLength(3);
        expect(new Set(starts.map((event) => event.type === "session.started" && event.sessionId)).size).toBe(1);
      }
      if (kind === "codex") {
        const state = JSON.parse(recorded);
        expect(state.env.OPENAI_API_KEY).toBe("fixture-secret");
        expect(state.calls.filter((call: { method: string }) => /^thread\/(?:start|resume)$/.test(call.method)).at(-1)?.params).toMatchObject({ model: "fixture-default", modelProvider: "work" });
        expect(state.argv.join(" ")).toContain('model_provider="work"');
      }
      if (kind === "piAgent") expect(recorded).toContain("OPENAI_API_KEY");
    } finally { recorder.stop();await instance.dispose();await removeTempDir(home); }
  });
});
