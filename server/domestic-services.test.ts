import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DATA_DIR, loadConfig, parseConfigPatch, saveConfig } from "./config.ts";
import { nestedKeyStatus } from "./key-hint.ts";
import { stripWorkspaceCredentialEnv } from "./credential-env.ts";
import { generateImage, imageGenerationReady } from "./image-generation.ts";
import { describeVoice, providerConfigured, speak } from "./tts/index.ts";
import { tencentSpeechHeaders } from "./tts/native-http.ts";
import { QWEN_LIVE } from "../shared/domestic-live.ts";
import { liveCallEndpoint, liveCallKey, liveSettingsFor } from "./live-settings.ts";
import type { AppConfig } from "./config.ts";

const WAV = Buffer.from("RIFF1234WAVEfmt ");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
const sfUrl = "https://sf-maas-uat-prod.oss-cn-shanghai.aliyuncs.com/outputs/test.png?Signature=private-signature";
const qwenUrl = "http://dashscope-result-bj.oss-cn-beijing.aliyuncs.com/audio.wav?Signature=private-signature";
const fetchMock = vi.fn<typeof fetch>();
const config = (provider: "qwen" | "doubao" | "tencent"): AppConfig => ({ tts: { provider, qwenKey: "qwen-private", doubaoKey: "doubao-private", tencentSecretId: "tencent-id", tencentSecretKey: "tencent-private", voice: provider === "tencent" ? "101001" : "native-voice" } });
beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); });
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("remaining native speech services", () => {
  it.each(["qwen", "doubao", "tencent"] as const)("uses dedicated %s credentials and hides them from status", async (provider) => {
    expect(providerConfigured(config(provider))).toBe(true);
    expect(providerConfigured({ openai: { key: "chat-key" }, tts: { provider, voice: "v", customKey: "other" } })).toBe(false);
    expect(JSON.stringify(describeVoice(config(provider)))).not.toContain("private");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("posts Qwen native input and downloads only its HTTPS OSS audio, without authorization", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ output: { audio: { url: qwenUrl } } })).mockResolvedValueOnce(new Response(WAV));
    const cfg = config("qwen"); cfg.tts!.qwenUrl = "https://workspace.cn-beijing.maas.aliyuncs.com/api/v1";
    expect(Buffer.from((await speak(cfg, "你好")).bytes)).toEqual(WAV);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://workspace.cn-beijing.maas.aliyuncs.com/api/v1/services/aigc/multimodal-generation/generation");
    expect(JSON.parse(String(init?.body))).toEqual({ model: "qwen3-tts-flash", input: { text: "你好", voice: "native-voice", language_type: "Auto" } });
    expect(init?.headers).toMatchObject({ authorization: "Bearer qwen-private" });
    expect(fetchMock.mock.calls[1]![0]).toBe(qwenUrl.replace("http:", "https:"));
    expect(fetchMock.mock.calls[1]![1]).toMatchObject({ redirect: "error", credentials: "omit" });
    expect(new Headers(fetchMock.mock.calls[1]![1]?.headers).has("authorization")).toBe(false);
  });
  it.each(["http://127.0.0.1/audio.wav", "https://example.test/a.wav", "https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com.evil.test/a", "https://user:pass@dashscope-result-bj.oss-cn-beijing.aliyuncs.com/a", "https://dashscope-result-bj.oss-cn-beijing.aliyuncs.com:4433/a"])("rejects unsafe Qwen audio download %s", async (url) => {
    fetchMock.mockResolvedValue(Response.json({ output: { audio: { url } } }));
    await expect(speak(config("qwen"), "hello")).rejects.toThrow("Qwen-TTS could not generate");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it("accepts Qwen inline WAV and rejects a successful HTTP business error without echoing vendor text", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ output: { audio: { data: WAV.toString("base64") } } }));
    expect(Buffer.from((await speak(config("qwen"), "hello")).bytes)).toEqual(WAV);
    fetchMock.mockResolvedValueOnce(Response.json({ code: "AccessDenied", message: "qwen-private" }));
    await expect(speak(config("qwen"), "hello")).rejects.toThrow("Qwen-TTS could not generate");
  });
  it("assembles fragmented Seed TTS JSONL and sends its voice in one encoded path segment", async () => {
    const jsonl = ['{"event":"ready"}', '{"event":"audio","audio":"SUQz"}', '{"event":"audio","audio":"YWJj"}', '{"event":"final","is_final":true,"reason":"TTS_STREAM_FINAL_REASON_CLOSED"}'].join("\n");
    fetchMock.mockResolvedValue(new Response(new ReadableStream({ start(controller) { const bytes = new TextEncoder().encode(jsonl); controller.enqueue(bytes.slice(0, 29)); controller.enqueue(bytes.slice(29)); controller.close(); } })));
    const audio = await speak(config("doubao"), "你好", "voice/id");
    expect(Buffer.from(audio.bytes).toString()).toBe("ID3abc"); expect(audio.mime).toBe("audio/mpeg");
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://voice.cn-beijing.volces.com/api/v3/text-to-speech/voice%2Fid/streaming");
    expect(init?.headers).toMatchObject({ "X-Api-Key": "doubao-private" });
    expect(JSON.parse(String(init?.body))).toMatchObject({ model_id: "doubao-seed-tts-3.0", output_format: { format: "mp3", sample_rate: 24000 } });
  });
  it.each([
    '{"event":"ready"}\n{"event":"audio","audio":"SUQz"}',
    '{"event":"ready"}\n{"event":"error","error":{"message":"doubao-private"}}',
    '{"event":"ready"}\n{"event":"audio","audio":"@@=="}\n{"event":"final","is_final":true,"reason":"TTS_STREAM_FINAL_REASON_CLOSED"}',
  ])("rejects incomplete or failed Seed TTS streams", async (jsonl) => {
    fetchMock.mockResolvedValue(new Response(jsonl));
    await expect(speak(config("doubao"), "hello")).rejects.toThrow("Doubao Seed TTS could not generate");
  });
  it("signs Tencent requests, splits Chinese at the vendor limit and wraps combined PCM only once", async () => {
    fetchMock.mockImplementation(async () => Response.json({ Response: { Audio: Buffer.from([0, 0, 1, 0]).toString("base64") } }));
    const audio = await speak(config("tencent"), "你".repeat(301));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(String(init?.body)).Text.length)).toEqual([150, 150, 1]);
    for (const [url, init] of fetchMock.mock.calls) {
      expect(url).toBe("https://tts.tencentcloudapi.com");
      expect(new Headers(init?.headers).get("authorization")).toMatch(/^TC3-HMAC-SHA256 Credential=tencent-id\/\d{4}-\d{2}-\d{2}\/tts\/tc3_request, SignedHeaders=content-type;host, Signature=[a-f0-9]{64}$/);
      expect(new Headers(init?.headers).get("authorization")).not.toContain("tencent-private");
      expect(JSON.parse(String(init?.body))).toMatchObject({ ModelType: 1, VoiceType: 101001, SampleRate: 16000, Codec: "pcm" });
    }
    const bytes = Buffer.from(audio.bytes); expect(bytes.toString("ascii", 0, 4)).toBe("RIFF"); expect(bytes.readUInt32LE(40)).toBe(12); expect(bytes.length).toBe(56);
  });
  it("binds the Tencent signature to payload, date and secret", () => {
    const timestamp = 1551113065;
    const headers = tencentSpeechHeaders("id", "key", "{}", timestamp);
    expect(headers["X-TC-Timestamp"]).toBe(String(timestamp));
    expect(headers.authorization).toContain("id/2019-02-25/tts/tc3_request");
    expect(headers.authorization).not.toBe(tencentSpeechHeaders("id", "key", '{"x":1}', timestamp).authorization);
    expect(headers.authorization).not.toBe(tencentSpeechHeaders("id", "other", "{}", timestamp).authorization);
  });
  it("refuses Tencent business errors and invalid voice IDs before further billing", async () => {
    fetchMock.mockResolvedValue(Response.json({ Response: { Error: { Message: "tencent-private" } } }));
    await expect(speak(config("tencent"), "hello")).rejects.toThrow("Tencent TTS could not generate");
    await expect(speak(config("tencent"), "hello", "not-a-number")).rejects.toThrow("Tencent TTS could not generate");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
  it.each(["qwen", "doubao", "tencent"] as const)("cancels %s before any request", async (provider) => {
    const controller = new AbortController(); controller.abort();
    await expect(speak(config(provider), "hello", undefined, undefined, controller.signal)).rejects.toThrow("cancelled");
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("SiliconFlow native images", () => {
  it.each([["1:1", "1328x1328"], ["16:9", "1664x928"], ["9:16", "928x1664"]] as const)("uses image_size for %s and persists downloaded image bytes", async (aspect, size) => {
    fetchMock.mockResolvedValueOnce(Response.json({ images: [{ url: sfUrl }] })).mockResolvedValueOnce(new Response(PNG));
    const cfg = { imageGen: { primary: { provider: "siliconflow" as const }, siliconflowKey: "sf-image-secret" } };
    const result = await generateImage(cfg, { prompt: "猫头鹰", aspect });
    expect(result.bytes).toEqual(PNG); expect(result.usedFallback).toBe(false);
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toEqual({ model: "Qwen/Qwen-Image", prompt: "猫头鹰", image_size: size });
    expect(new Headers(fetchMock.mock.calls[1]![1]?.headers).has("authorization")).toBe(false);
    expect(imageGenerationReady({ imageGen: { primary: { provider: "siliconflow" }, key: "wrong-key" } })).toBe(false);
  });
  it("uses Kolors-specific dimensions", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ images: [{ url: sfUrl }] })).mockResolvedValueOnce(new Response(PNG));
    await generateImage({ imageGen: { primary: { provider: "siliconflow", model: "Kwai-Kolors/Kolors" }, siliconflowKey: "key" } }, { prompt: "owl", aspect: "9:16" });
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body)).image_size).toBe("720x1280");
  });
  it.each(["https://127.0.0.1/image", "http://sf-maas-prod.oss-cn-shanghai.aliyuncs.com/x", "https://sf-maas-prod.oss-cn-shanghai.aliyuncs.com.attacker.test/x"])("does not download an unsafe response or charge a backup: %s", async (url) => {
    fetchMock.mockResolvedValue(Response.json({ images: [{ url }] }));
    await expect(generateImage({ imageGen: { primary: { provider: "siliconflow" }, siliconflowKey: "key", fallback: { provider: "openai" }, key: "other-key" } }, { prompt: "owl" })).rejects.toThrow("unsupported image address");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("native credential persistence", () => {
  it("encrypts all new service secrets and removes them from child environments", () => {
    const patch = parseConfigPatch({ tts: { qwenKey: "private-qwen-tts", doubaoKey: "private-doubao-tts", tencentSecretId: "private-tencent-id", tencentSecretKey: "private-tencent-key" }, imageGen: { siliconflowKey: "private-sf-image" }, live: { qwenKey: "private-qwen-live", doubaoKey: "private-doubao-live", doubaoAppId: "app123" } });
    saveConfig(patch);
    expect(readFileSync(join(DATA_DIR, "config.json"), "utf8")).not.toContain("private-");
    expect(loadConfig().tts).toMatchObject(patch.tts!);
    expect(nestedKeyStatus(loadConfig()).qwenLiveKey.configured).toBe(true);
    const env = { OMB_QWEN_TTS_KEY: "one", OMB_DOUBAO_TTS_KEY: "two", OMB_TENCENT_TTS_SECRET_ID: "three", OMB_TENCENT_TTS_SECRET_KEY: "four", OMB_SILICONFLOW_IMAGE_KEY: "five", OMB_QWEN_LIVE_KEY: "six", OMB_DOUBAO_LIVE_KEY: "seven", PUBLIC: "keep" };
    stripWorkspaceCredentialEnv(env); expect(env).toEqual({ PUBLIC: "keep" });
  });
  it("requires a new key after changing Qwen speech or realtime destinations or Doubao App ID", () => {
    saveConfig({ tts: { qwenKey: "tts-secret", qwenUrl: "https://dashscope.aliyuncs.com/api/v1" }, live: { qwenKey: "live-secret", qwenUrl: QWEN_LIVE.url, doubaoKey: "doubao-secret", doubaoAppId: "app1" } });
    vi.stubEnv("OMB_QWEN_TTS_KEY", "tts-secret"); vi.stubEnv("OMB_QWEN_LIVE_KEY", "live-secret"); vi.stubEnv("OMB_DOUBAO_LIVE_KEY", "doubao-secret");
    saveConfig({ tts: { qwenUrl: "https://ws.cn-beijing.maas.aliyuncs.com/api/v1" }, live: { qwenUrl: "wss://ws.cn-beijing.maas.aliyuncs.com/api-ws/v1/realtime", doubaoAppId: "app2" } });
    expect(loadConfig().tts?.qwenKey).toBe(""); expect(loadConfig().live?.qwenKey).toBe(""); expect(loadConfig().live?.doubaoKey).toBe("");
    expect(process.env.OMB_QWEN_TTS_KEY).toBeUndefined(); expect(process.env.OMB_QWEN_LIVE_KEY).toBeUndefined(); expect(process.env.OMB_DOUBAO_LIVE_KEY).toBeUndefined();
  });
  it("does not borrow speech or chat keys for domestic realtime and requires the 3.8 workspace endpoint", () => {
    const cfg = { openai: { key: "chat-key" }, tts: { qwenKey: "speech-key" }, live: { provider: "qwen" as const } };
    expect(liveCallKey(cfg)).toBeNull();
    expect(liveCallEndpoint({ live: { provider: "qwen", model: "qwen3.8-omni-flash-realtime" } })).toBeNull();
    expect(liveCallEndpoint({ live: { provider: "qwen", model: "qwen3.8-omni-flash-realtime", qwenUrl: "wss://myworkspace.cn-beijing.maas.aliyuncs.com/api-ws/v1/realtime" } })?.model).toBe("qwen3.8-omni-flash-realtime");
    expect(liveSettingsFor({ live: { provider: "doubao", doubaoAppId: "app", doubaoKey: "secret" } })).toMatchObject({ configured: true, provider: "doubao", keySource: "doubao" });
  });
});
