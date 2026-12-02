import { afterEach, expect, it, vi } from "vitest";
import { discoverPiModels, piModelKey } from "./pi-model-discovery.ts";

afterEach(() => { vi.unstubAllGlobals();vi.unstubAllEnvs(); });

it("reads LM Studio's downloaded chat models from its native catalog", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ models: [{ type: "llm", key: "local-chat" }, { type: "embedding", key: "local-embedding" }] })));
  expect(await discoverPiModels({ url: "http://127.0.0.1:1234/v1", protocol: "openai-completions", catalog: "lmstudio" })).toEqual(["local-chat"]);
  expect(fetch).toHaveBeenCalledWith("http://127.0.0.1:1234/api/v1/models", expect.objectContaining({ redirect: "error" }));
});

it("falls back to the compatible model list for an older LM Studio server", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url) => String(url).includes("/api/v1/") ? new Response(null, { status: 404 }) : Response.json({ data: [{ id: "old-local-chat" }] })));
  expect(await discoverPiModels({ url: "http://127.0.0.1:1234/v1", protocol: "openai-completions", catalog: "lmstudio" })).toEqual(["old-local-chat"]);
});

it("uses Ollama's pulled models and excludes embedding and context-clone entries", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url) => String(url).endsWith("/api/version") ? Response.json({ version: "fixture" }) : Response.json({ models: [{ name: "qwen3:4b", details: { family: "qwen3" } }, { name: "nomic-embed-text", details: { family: "bert" } }] })));
  expect(await discoverPiModels({ url: "http://127.0.0.1:11434/v1", protocol: "openai-completions", catalog: "ollama" })).toEqual(["qwen3:4b"]);
});

it.each([{ data: Array.from({ length: 201 }, (_, index) => ({ id: `chat-${index}` })) }, { data: [{ id: "chat" }], has_more: true }])("reports a partial or oversized list instead of silently truncating it", async (payload) => {
  vi.stubGlobal("fetch", vi.fn(async () => Response.json(payload)));
  await expect(discoverPiModels({ url: "http://fixture.test/v1", protocol: "openai-responses" })).rejects.toMatchObject({ errorKey: "serverError.model.discoveryTooMany" });
});

it("reports a sanitized read failure without returning a response or credential", async () => {
  vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("failed request with fixture-sensitive-key"); }));
  await expect(discoverPiModels({ url: "http://fixture.test/v1", protocol: "openai-completions" }, "fixture-sensitive-key")).rejects.toMatchObject({ errorKey: "serverError.model.discoveryFailed" });
  await expect(discoverPiModels({ url: "http://fixture.test/v1", protocol: "openai-completions" }, "fixture-sensitive-key")).rejects.not.toThrow("fixture-sensitive-key");
});

it("reads subsequent Anthropic pages instead of silently keeping only the first page", async () => {
  vi.stubGlobal("fetch", vi.fn(async (url) => String(url).includes("after_id=") ? Response.json({ data: [{ id: "claude-next" }], has_more: false }) : Response.json({ data: [{ id: "claude-first" }], has_more: true, last_id: "claude-first" })));
  expect(await discoverPiModels({ url: "http://fixture.test", protocol: "anthropic-messages" }, "fixture-key")).toEqual(["claude-first", "claude-next"]);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(String(vi.mocked(fetch).mock.calls[1][0])).toBe("http://fixture.test/v1/models?after_id=claude-first&limit=100");
});

it("resolves explicit credentials first and respects desktop store isolation", () => {
  vi.stubEnv("AI_BOT_DESKTOP_PARENT", "1");vi.stubEnv("OPENAI_COMPAT_API_KEY", "parent-fixture-key");
  expect(piModelKey({ apiKeyEnv: "OPENAI_COMPAT_API_KEY" }, {})).toBeUndefined();
  expect(piModelKey({ apiKeyEnv: "OPENAI_COMPAT_API_KEY" }, { OPENAI_COMPAT_API_KEY: "injected-fixture-key" })).toBe("injected-fixture-key");
  expect(piModelKey({ key: "explicit-fixture-key", apiKeyEnv: "OPENAI_COMPAT_API_KEY" }, { OPENAI_COMPAT_API_KEY: "injected-fixture-key" })).toBe("explicit-fixture-key");
  vi.stubEnv("AI_BOT_DESKTOP_PARENT", "0");
  expect(piModelKey({ apiKeyEnv: "OPENAI_COMPAT_API_KEY" }, {})).toBeUndefined();
});
