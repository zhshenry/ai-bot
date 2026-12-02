import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { AppConfig } from "../config.ts";


// tsconfig.server.json targets ES2023: Promise.withResolvers is ES2024.


let server: Server;
const seen: Array<{ method: string; url: string; headers: Record<string, string>; body: string }> = [];
let refuse: { status: number; body: unknown } | null = null;
const WAV = Buffer.from("RIFF....WAVEfmt ");
let modelsFail = false;
let modelsDrop = false;
let audioVoicesFail = false;
let redirectSpeech = false;
let stubBase = "";

beforeAll(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      seen.push({
        method: req.method ?? "",
        url: req.url ?? "",
        headers: req.headers as Record<string, string>,
        body,
      });
      const send = (status: number, payload: unknown) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(JSON.stringify(payload));
      };
      if (refuse) return send(refuse.status, refuse.body);
      const path = (req.url ?? "").split("?")[0];
      if (path === "/v1/audio/speech") {
        if (redirectSpeech) { res.writeHead(302, { location: `${stubBase}/redirected` }); res.end(); return; }
        res.writeHead(200, { "content-type": "audio/wav" });
        return res.end(WAV);
      }
      if (path === "/v1/audio/voices") {
        if (audioVoicesFail) return send(404, { detail: "no audio voices route" });
        return send(200, {
          status: "ok",
          voices: [
            { filename: "Emily.wav", display_name: "Emily" },
            { filename: "Gianna.wav", display_name: "Gianna" },
          ],
        });
      }
      if (path === "/v1/models") {
        if (modelsDrop) {
          req.socket?.destroy();
          return;
        }
        if (modelsFail) return send(404, { detail: "no models route" });
        return send(200, { data: [{ id: "alex" }, { id: "turbo-en" }] });
      }
      send(404, { detail: "no such stub route" });
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  stubBase = `http://127.0.0.1:${port}`;
});

afterAll(() => new Promise<void>((r) => server.close(() => r())));

/** The module reads its base URL at import time, so tests import after the stub is listening. */
const voice = () => import("./index.ts");


const cfg = (tts: AppConfig["tts"]): AppConfig => ({ tts });

describe("configuration", () => {
  it("keeps speech disabled without a selected provider", async () => {
    const { voiceConfigured, voiceReady } = await voice();
    expect(voiceConfigured({})).toBe(false);
    expect(voiceConfigured(cfg({ provider: "none", voice: "v-1" }))).toBe(false);
    expect(voiceReady({}, "v-per-bot")).toBe(false);
  });

  

  

  it("lists no voices without a key, rather than calling out", async () => {
    seen.length = 0;
    const { listVoices } = await voice();
    expect(await listVoices({})).toEqual([]);
    expect(seen).toHaveLength(0);
  });
});





describe("Chatterbox (local server)", () => {
  const chatCfg = (extra: Partial<AppConfig["tts"]> = {}) => ({ provider: "chatterbox" as const, ...extra });

  it("is configured by a server address, never a key", async () => {
    const { providerConfigured, voiceConfigured, voiceReady, describeVoice } = await voice();
    expect(providerConfigured(cfg(chatCfg()))).toBe(false);
    expect(providerConfigured(cfg(chatCfg({ baseUrl: stubBase })))).toBe(true);
    expect(voiceConfigured(cfg(chatCfg({ baseUrl: stubBase })))).toBe(false);
    expect(voiceConfigured(cfg(chatCfg({ baseUrl: stubBase, voice: "alex" })))).toBe(true);
    expect(voiceReady(cfg(chatCfg({ baseUrl: stubBase })), "alex")).toBe(true);
    expect(voiceReady(cfg(chatCfg({ voice: "alex" })), "alex")).toBe(false);
    const described = describeVoice(cfg(chatCfg({ baseUrl: stubBase, model: "turbo-en", voice: "alex" })));
    expect(described).toEqual({
      configured: true,
      ready: true,
      voice: "alex",
      provider: "chatterbox",
      qwenUrl: "https://dashscope.aliyuncs.com/api/v1",
      baseUrl: stubBase,
      model: "turbo-en",
    });
  });

  it("speaks with the OpenAI audio-speech shape and no key header", async () => {
    refuse = null;
    seen.length = 0;
    const { speak } = await voice();
    const audio = await speak(cfg(chatCfg({ baseUrl: stubBase, voice: "alex" })), "hello there");
    expect(audio.mime).toBe("audio/wav");
    expect(Buffer.from(audio.bytes)).toEqual(WAV);

    const call = seen.at(-1)!;
    expect(call.method).toBe("POST");
    expect(call.url).toBe("/v1/audio/speech");
    expect(JSON.parse(call.body)).toEqual({
      model: "chatterbox-turbo",
      input: "hello there",
      voice: "alex",
      response_format: "wav",
    });
    expect(call.headers["xi-api-key"]).toBeUndefined();
    expect(call.url).not.toContain("key");
  });

  it("accepts a base that already ends in /v1, and honors the model setting", async () => {
    refuse = null;
    seen.length = 0;
    const { speak } = await voice();
    await speak(cfg(chatCfg({ baseUrl: `${stubBase}/v1`, model: "chatterbox-multilingual", voice: "alex" })), "hi", "will");

    const call = seen.at(-1)!;
    expect(call.url).toBe("/v1/audio/speech");
    expect(JSON.parse(call.body)).toMatchObject({ model: "chatterbox-multilingual", voice: "will" });
  });

  it("authenticates compatible speech APIs with a Bearer key and a selected model and voice", async () => {
    refuse = null; seen.length = 0;
    const { speak, listVoices } = await voice();
    const configured = cfg(chatCfg({ baseUrl: `${stubBase}/v1`, customKey: "compatible-secret", model: "provider/tts-model", voice: "provider/tts-model:alex" }));
    expect(await listVoices(configured)).toEqual([{ id: "provider/tts-model:alex", label: "provider/tts-model:alex" }]);
    expect(seen).toHaveLength(0);
    const audio = await speak(configured, "hello");
    expect(Buffer.from(audio.bytes)).toEqual(WAV);
    expect(seen[0]!.headers.authorization).toBe("Bearer compatible-secret");
    expect(seen[0]!.url).toBe("/v1/audio/speech");
    expect(JSON.parse(seen[0]!.body)).toMatchObject({ model: "provider/tts-model", voice: "provider/tts-model:alex", input: "hello" });
    expect(seen[0]!.body).not.toContain("compatible-secret");
  });

  it("does not echo authenticated provider error bodies into the UI", async () => {
    const { speak } = await voice();
    refuse = { status: 401, body: { error: "rejected compatible-secret" } };
    try {
      await expect(speak(cfg(chatCfg({ baseUrl: stubBase, customKey: "compatible-secret", voice: "alex" })), "hello")).rejects.toThrow("Speech request failed (401)");
    } finally { refuse = null; }
  });

  it("does not follow redirects carrying a compatible speech key", async () => {
    const { speak } = await voice();
    seen.length = 0; redirectSpeech = true;
    try {
      await expect(speak(cfg(chatCfg({ baseUrl: stubBase, customKey: "compatible-secret", voice: "alex" })), "hello")).rejects.toThrow();
      expect(seen).toHaveLength(1); expect(seen[0]!.url).toBe("/v1/audio/speech");
    } finally { redirectSpeech = false; }
  });

  it("surfaces the server's own refusal rather than a bare status", async () => {
    refuse = { status: 500, body: { error: "model chatterbox-turbo is not loaded" } };
    const { speak } = await voice();
    const message = await speak(cfg(chatCfg({ baseUrl: stubBase, voice: "alex" })), "hi").catch((e: Error) => e.message);
    refuse = null;
    expect(message).toContain("not loaded");
  });

  it("says when the server is unreachable, instead of hanging", async () => {
    // a port that was just closed: nothing listens, so connect fails fast
    const gone = createServer();
    await new Promise<void>((r) => gone.listen(0, "127.0.0.1", () => r()));
    const port = (gone.address() as { port: number }).port;
    await new Promise<void>((r) => gone.close(() => r()));

    const { speak } = await voice();
    const message = await speak(cfg(chatCfg({ baseUrl: `http://127.0.0.1:${port}`, voice: "alex" })), "hi").catch(
      (e: Error) => e.message,
    );
    expect(message).toMatch(/couldn't reach the Chatterbox server/i);
  });

  it("lists the server's audio/voices first, with models and Default as fallbacks", async () => {
    refuse = null;
    modelsFail = false;
    modelsDrop = false;
    audioVoicesFail = false;
    const { listVoices } = await voice();
    expect(await listVoices(cfg(chatCfg({ baseUrl: stubBase })))).toEqual([
      { id: "Emily.wav", label: "Emily" },
      { id: "Gianna.wav", label: "Gianna" },
    ]);
    audioVoicesFail = true;
    expect(await listVoices(cfg(chatCfg({ baseUrl: stubBase })))).toEqual([
      { id: "alex", label: "alex" },
      { id: "turbo-en", label: "turbo-en" },
    ]);
    modelsDrop = true;
    expect(await listVoices(cfg(chatCfg({ baseUrl: stubBase })))).toEqual([
      { id: "default", label: "Default", description: "the server's built-in Chatterbox voice" },
    ]);
    modelsDrop = false;
    modelsFail = true;
    expect(await listVoices(cfg(chatCfg({ baseUrl: stubBase })))).toEqual([
      { id: "default", label: "Default", description: "the server's built-in Chatterbox voice" },
    ]);
    modelsFail = false;
    audioVoicesFail = false;
  });

  it("lists no voices without a server address, rather than calling out", async () => {
    seen.length = 0;
    const { listVoices } = await voice();
    expect(await listVoices(cfg(chatCfg()))).toEqual([]);
    expect(seen).toHaveLength(0);
  });

  it("names the missing setup step in its own words", async () => {
    const { speak, NoVoiceConfigured } = await voice();
    expect(() => speak(cfg(chatCfg()), "hi")).toThrow(NoVoiceConfigured);
    expect(() => speak(cfg(chatCfg()), "hi")).toThrow(
      "Add the address of your Chatterbox server in Settings on the computer to turn on voice.",
    );
    expect(() => speak(cfg(chatCfg({ baseUrl: stubBase })), "hi")).toThrow("Pick a voice in the agent profile.");
  });
});
