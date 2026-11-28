import { createHash, createHmac, randomUUID } from "node:crypto";
import { z } from "zod";
import { DOUBAO_SPEECH, QWEN_SPEECH, TENCENT_SPEECH, qwenSpeechUrl } from "../../shared/speech-services.ts";
import { userErrorThrown } from "../user-errors.ts";
import type { Audio } from "./types.ts";

const MAX_BYTES = 32 * 1024 * 1024;
const failure = (provider: string) => userErrorThrown("serverError.voice.nativeFailure", { provider });
const qwenResponse = z.object({ code: z.string().optional(), output: z.object({ audio: z.object({ url: z.string().optional(), data: z.string().optional() }) }).optional() });
const seedEvent = z.object({ event: z.string(), audio: z.string().optional(), is_final: z.boolean().optional(), reason: z.string().optional() });
const tencentResponse = z.object({ Response: z.object({ Audio: z.string().optional(), Error: z.unknown().optional() }) });

async function readBytes(response: Response): Promise<Buffer> {
  const reader = response.body?.getReader();
  if (!reader) throw new Error("empty audio response");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BYTES) throw new Error("audio response too large");
      chunks.push(value);
    }
    return Buffer.concat(chunks, size);
  } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
}

function base64(value: string | undefined): Buffer {
  if (!value || !/^[A-Za-z0-9+/]+={0,2}$/.test(value) || value.length % 4) throw new Error("invalid audio data");
  return Buffer.from(value, "base64");
}

async function nativeRequest(provider: string, action: (signal: AbortSignal) => Promise<Audio>, cancel?: AbortSignal): Promise<Audio> {
  const deadline = AbortSignal.timeout(60_000);
  const signal = cancel ? AbortSignal.any([deadline, cancel]) : deadline;
  try {
    signal.throwIfAborted();
    const audio = await action(signal);
    signal.throwIfAborted();
    return audio;
  } catch {
    if (cancel?.aborted) throw userErrorThrown("serverError.voice.nativeCancelled");
    if (deadline.aborted) throw userErrorThrown("serverError.voice.nativeTimeout", { provider });
    throw failure(provider);
  }
}

async function checked(response: Response): Promise<Response> {
  if (response.ok) return response;
  await response.body?.cancel().catch(() => {});
  throw new Error("speech request refused");
}

export function synthesizeQwen(text: string, voice: string, key: string, model?: string, cancel?: AbortSignal, apiUrl?: string): Promise<Audio> {
  return nativeRequest("Qwen-TTS", async (signal) => {
    const response = await checked(await fetch(`${qwenSpeechUrl(apiUrl)}/services/aigc/multimodal-generation/generation`, {
      method: "POST", redirect: "error", signal,
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
      body: JSON.stringify({ model: model?.trim() || QWEN_SPEECH.model, input: { text, voice, language_type: "Auto" } }),
    }));
    const result = qwenResponse.parse(JSON.parse((await readBytes(response)).toString("utf8")));
    if (result.code || !result.output) throw new Error("speech generation refused");
    let bytes: Buffer;
    const audio = result.output.audio;
    if (audio.url) {
      const url = new URL(audio.url);
      // DashScope's documented HTTP OSS links also work over HTTPS; the API key must never follow them.
      if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.port || url.hash
        || !/^dashscope-result(?:-[a-z0-9]+)*\.oss-[a-z0-9-]+\.aliyuncs\.com$/i.test(url.hostname)) throw new Error("unsupported audio download");
      url.protocol = "https:";
      bytes = await readBytes(await checked(await fetch(url.href, { redirect: "error", credentials: "omit", signal })));
    } else bytes = base64(audio.data);
    if (bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WAVE") throw new Error("invalid WAV audio");
    return { bytes, mime: "audio/wav" };
  }, cancel);
}

export function synthesizeDoubao(text: string, voice: string, key: string, model?: string, cancel?: AbortSignal): Promise<Audio> {
  return nativeRequest("Doubao Seed TTS", async (signal) => {
    const response = await checked(await fetch(`${DOUBAO_SPEECH.url}/text-to-speech/${encodeURIComponent(voice)}/streaming`, {
      method: "POST", redirect: "error", signal,
      headers: { "X-Api-Key": key, "content-type": "application/json", "X-Request-Id": randomUUID() },
      body: JSON.stringify({ text, model_id: model?.trim() || DOUBAO_SPEECH.model, output_format: { format: "mp3", sample_rate: 24000 }, enable_subtitle: false }),
    }));
    const lines = (await readBytes(response)).toString("utf8").split(/\r?\n/).filter((line) => line.trim());
    const chunks: Buffer[] = [];
    let ready = false, final = false;
    for (const line of lines) {
      const event = seedEvent.parse(JSON.parse(line));
      if (final) throw new Error("unexpected trailing speech event");
      if (event.event === "ready") ready = true;
      else if (event.event === "audio" && ready) chunks.push(base64(event.audio));
      else if (event.event === "final") final = event.is_final === true && event.reason === "TTS_STREAM_FINAL_REASON_CLOSED";
      else throw new Error("speech stream failed");
    }
    if (!ready || !final || !chunks.length) throw new Error("incomplete speech stream");
    return { bytes: Buffer.concat(chunks), mime: "audio/mpeg" };
  }, cancel);
}

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const hmac = (key: string | Buffer, text: string) => createHmac("sha256", key).update(text).digest();

/** Tencent Cloud TC3 signature v3 for the TextToVoice JSON API, version 2019-08-23. */
export function tencentSpeechHeaders(secretId: string, secretKey: string, body: string, timestamp = Math.floor(Date.now() / 1000)): Record<string, string> {
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const scope = `${date}/tts/tc3_request`;
  const signed = "content-type;host";
  const request = `POST\n/\n\ncontent-type:application/json\nhost:tts.tencentcloudapi.com\n\n${signed}\n${hash(body)}`;
  const stringToSign = `TC3-HMAC-SHA256\n${timestamp}\n${scope}\n${hash(request)}`;
  const signature = createHmac("sha256", hmac(hmac(hmac(`TC3${secretKey}`, date), "tts"), "tc3_request")).update(stringToSign).digest("hex");
  return { authorization: `TC3-HMAC-SHA256 Credential=${secretId}/${scope}, SignedHeaders=${signed}, Signature=${signature}`,
    "content-type": "application/json", "X-TC-Action": "TextToVoice", "X-TC-Version": "2019-08-23", "X-TC-Timestamp": String(timestamp) };
}

function wav(pcm: Buffer): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF"); header.writeUInt32LE(pcm.length + 36, 4); header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16); header.writeUInt16LE(1, 20); header.writeUInt16LE(1, 22);
  header.writeUInt32LE(16000, 24); header.writeUInt32LE(32000, 28); header.writeUInt16LE(2, 32); header.writeUInt16LE(16, 34);
  header.write("data", 36); header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

export function synthesizeTencent(text: string, voice: string, secretId: string, secretKey: string, cancel?: AbortSignal): Promise<Audio> {
  return nativeRequest("Tencent TTS", async (signal) => {
    if (!/^\d{1,9}$/.test(voice)) throw new Error("invalid Tencent voice ID");
    const chars = Array.from(text), chunks: Buffer[] = [];
    // Tencent's basic API limits Chinese input to 150 characters per request.
    for (let offset = 0; offset < chars.length; offset += 150) {
      const body = JSON.stringify({ Text: chars.slice(offset, offset + 150).join(""), SessionId: randomUUID(), ModelType: 1, VoiceType: Number(voice), SampleRate: 16000, Codec: "pcm" });
      const response = await checked(await fetch(TENCENT_SPEECH.url, { method: "POST", redirect: "error", signal, body, headers: tencentSpeechHeaders(secretId, secretKey, body) }));
      const result = tencentResponse.parse(JSON.parse((await readBytes(response)).toString("utf8"))).Response;
      if (result.Error) throw new Error("speech generation refused");
      const pcm = base64(result.Audio);
      if (pcm.length % 2) throw new Error("invalid PCM audio");
      chunks.push(pcm);
      if (chunks.reduce((total, chunk) => total + chunk.length, 0) > MAX_BYTES) throw new Error("audio too large");
    }
    if (!chunks.length) throw new Error("empty speech");
    return { bytes: wav(Buffer.concat(chunks)), mime: "audio/wav" };
  }, cancel);
}
