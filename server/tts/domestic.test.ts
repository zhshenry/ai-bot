import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppConfig } from "../config.ts";
import { parseConfigPatch } from "../config.ts";
import { stripWorkspaceCredentialEnv } from "../credential-env.ts";
import { nestedKeyStatus } from "../key-hint.ts";
import { MINIMAX_SPEECH, SILICONFLOW_SPEECH } from "../../shared/speech-services.ts";
import { describeVoice, listVoices, providerConfigured, speak, voiceReady } from "./index.ts";

const WAV = Buffer.from("RIFF....WAVEfmt ");
const fetchMock = vi.fn<typeof fetch>();
const config = (provider: "minimax" | "siliconflow", extra: AppConfig["tts"] = {}): AppConfig => ({
  tts: { provider, voice: provider === "minimax" ? MINIMAX_SPEECH.voice : SILICONFLOW_SPEECH.voice, ...extra },
});
const minimax = (extra: AppConfig["tts"] = {}) => config("minimax", { minimaxKey: "minimax-secret", ...extra });
const siliconflow = (extra: AppConfig["tts"] = {}) => config("siliconflow", { siliconflowKey: "siliconflow-secret", ...extra });
const success = () => Response.json({ base_resp: { status_code: 0 }, data: { audio: WAV.toString("hex"), status: 2 } });

beforeEach(() => { vi.stubGlobal("fetch", fetchMock); fetchMock.mockReset(); });
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe("domestic speech configuration", () => {
  it.each(["siliconflow", "minimax"] as const)("requires a dedicated %s key and a voice", async (provider) => {
    const cfg = config(provider, { customKey: "generic-key", geminiKey: "gemini-key" });
    expect(providerConfigured(cfg)).toBe(false);
    expect(() => speak(cfg, "hello")).toThrow("Configure a speech provider");
    const ready = provider === "minimax" ? minimax() : siliconflow();
    expect(providerConfigured(ready)).toBe(true);
    expect(voiceReady(ready)).toBe(true);
    expect(voiceReady({ tts: { ...ready.tts, voice: "" } })).toBe(false);
    expect(voiceReady({ tts: { ...ready.tts, voice: "" } }, "bot-voice")).toBe(true);
    expect(describeVoice(ready).model).toBe(provider === "minimax" ? MINIMAX_SPEECH.model : SILICONFLOW_SPEECH.model);
    expect(describeVoice(ready)).not.toHaveProperty("minimaxKey");
    expect(describeVoice(ready)).not.toHaveProperty("siliconflowKey");
    expect(await listVoices(ready)).toContainEqual(expect.objectContaining({ id: ready.tts!.voice }));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("accepts native credentials in config patches, exposes only key status, and removes them from child environments", () => {
    const patch = parseConfigPatch({ tts: { provider: "minimax", minimaxKey: "minimax-secret", siliconflowKey: "siliconflow-secret", model: "speech-2.8-turbo", voice: "female-shaonv" } });
    expect(patch.tts?.minimaxKey).toBe("minimax-secret");
    const status = nestedKeyStatus({ tts: patch.tts });
    expect(status.minimaxTtsKey).toEqual({ configured: true, last4: "cret" });
    expect(status.siliconflowTtsKey).toEqual({ configured: true, last4: "cret" });
    const env = { AI_BOT_MINIMAX_TTS_KEY: "one", AI_BOT_SILICONFLOW_TTS_KEY: "two", PUBLIC: "keep" };
    stripWorkspaceCredentialEnv(env);
    expect(env).toEqual({ PUBLIC: "keep" });
  });
});

describe("SiliconFlow speech", () => {
  it("sends the fixed native endpoint, Bearer key, model and model-prefixed system voice", async () => {
    fetchMock.mockResolvedValue(new Response(WAV, { headers: { "content-type": "audio/wav" } }));
    const audio = await speak(siliconflow({ model: "provider/new-model" }), "你好", "bella");
    expect(Buffer.from(audio.bytes)).toEqual(WAV);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.siliconflow.cn/v1/audio/speech");
    expect(init?.headers).toMatchObject({ authorization: "Bearer siliconflow-secret" });
    expect(JSON.parse(init!.body as string)).toEqual({ model: "provider/new-model", input: "你好", voice: "provider/new-model:bella", response_format: "wav" });
    expect(init?.redirect).toBe("error");
    expect(init!.body).not.toContain("siliconflow-secret");
  });

  it.each(["speech:custom-voice:uri", "FunAudioLLM/CosyVoice2-0.5B:claire"])("preserves custom or fully qualified voice %s", async (voice) => {
    fetchMock.mockResolvedValue(new Response(WAV));
    await speak(siliconflow({ voice }), "hello");
    expect(JSON.parse(fetchMock.mock.calls[0]![1]!.body as string).voice).toBe(voice);
  });

  it("does not expose the provider's credential-bearing refusal text", async () => {
    fetchMock.mockResolvedValue(Response.json({ error: "rejected siliconflow-secret" }, { status: 401 }));
    await expect(speak(siliconflow(), "hello")).rejects.toThrow("Speech request failed (401)");
  });
});

describe("MiniMax native speech", () => {
  it("decodes hex audio and uses native voice settings instead of the compatible speech shape", async () => {
    fetchMock.mockResolvedValue(success());
    const audio = await speak(minimax({ model: "speech-2.8-turbo" }), "你好", "female-shaonv");
    expect(audio.mime).toBe("audio/wav");
    expect(Buffer.from(audio.bytes)).toEqual(WAV);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.minimax.cn/v1/t2a_v2");
    expect(init?.headers).toMatchObject({ authorization: "Bearer minimax-secret" });
    expect(init?.redirect).toBe("error");
    expect(JSON.parse(init!.body as string)).toEqual({ model: "speech-2.8-turbo", text: "你好", stream: false,
      voice_setting: { voice_id: "female-shaonv", speed: 1, vol: 1, pitch: 0 }, audio_setting: { sample_rate: 32000, format: "wav", channel: 1 } });
    expect(init!.body).not.toContain("minimax-secret");
  });

  it("checks the business status even when the server replies HTTP 200", async () => {
    fetchMock.mockResolvedValue(Response.json({ base_resp: { status_code: 1004, status_msg: "rejected minimax-secret" } }));
    await expect(speak(minimax(), "hello")).rejects.toMatchObject({ message: expect.stringContaining("1004"), errorKey: "serverError.voice.minimaxRejected" });
  });

  it("sanitizes HTTP errors and uses a retryable localized error", async () => {
    fetchMock.mockResolvedValue(Response.json({ error: "minimax-secret" }, { status: 403 }));
    await expect(speak(minimax(), "hello")).rejects.toMatchObject({ message: expect.not.stringContaining("minimax-secret"), errorKey: "serverError.voice.minimaxHttp", errorParams: { status: 403 } });
  });

  it.each(["", "0", "zz", undefined])("rejects missing or invalid hex audio %s", async (audio) => {
    fetchMock.mockResolvedValue(Response.json({ base_resp: { status_code: 0 }, data: { audio, status: 2 } }));
    await expect(speak(minimax(), "hello")).rejects.toThrow("incomplete audio");
  });

  it("rejects an unfinished response and malformed JSON", async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ base_resp: { status_code: 0 }, data: { audio: WAV.toString("hex"), status: 1 } }));
    await expect(speak(minimax(), "hello")).rejects.toThrow("incomplete audio");
    fetchMock.mockResolvedValueOnce(new Response("not-json minimax-secret"));
    await expect(speak(minimax(), "hello")).rejects.toThrow("unexpected speech response");
  });

  it("aborts the native request when playback is stopped", async () => {
    const controller = new AbortController();
    fetchMock.mockImplementation((_url, init) => new Promise((_resolve, reject) => init!.signal!.addEventListener("abort", () => reject(init!.signal!.reason), { once: true })));
    const pending = speak(minimax(), "hello", undefined, undefined, controller.signal);
    const rejected = expect(pending).rejects.toMatchObject({ errorKey: "serverError.voice.minimaxCancelled" });
    controller.abort();
    await rejected;
  });

  it("reports timeouts without surfacing transport error details", async () => {
    fetchMock.mockRejectedValue(new DOMException("minimax-secret", "TimeoutError"));
    await expect(speak(minimax(), "hello")).rejects.toMatchObject({ message: expect.not.stringContaining("minimax-secret"), errorKey: "serverError.voice.minimaxTimeout" });
  });

  it("bounds response bytes and cancels an oversized body", async () => {
    const cancel = vi.fn();
    fetchMock.mockResolvedValue(new Response(new ReadableStream({ pull(controller) { controller.enqueue(new Uint8Array(33 * 1024 * 1024)); }, cancel })));
    await expect(speak(minimax(), "hello")).rejects.toMatchObject({ errorKey: "serverError.voice.minimaxLimit" });
    expect(cancel).toHaveBeenCalled();
  });
});
