import { z } from "zod";
import { MINIMAX_SPEECH, SILICONFLOW_SPEECH } from "../../shared/speech-services.ts";
import { synthesizeChatterbox } from "./chatterbox.ts";
import { userErrorFields, userErrorThrown } from "../user-errors.ts";
import type { Audio } from "./types.ts";

export function synthesizeSiliconFlow(text: string, voice: string, key: string, model?: string, signal?: AbortSignal): Promise<Audio> {
  const selectedModel = model?.trim() || SILICONFLOW_SPEECH.model;
  // SiliconFlow system voices carry the model prefix; custom voice URIs already contain a colon.
  const voiceId = voice.includes(":") ? voice : `${selectedModel}:${voice}`;
  return synthesizeChatterbox(text, voiceId, SILICONFLOW_SPEECH.url, selectedModel, signal, key);
}

const miniMaxResponse = z.object({
  base_resp: z.object({ status_code: z.number() }),
  data: z.object({ audio: z.string().optional(), status: z.number().optional() }).nullish(),
});
const MAX_RESPONSE_BYTES = 32 * 1024 * 1024;

async function readResponse(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_RESPONSE_BYTES) {
      await reader.cancel();
      throw userErrorThrown("serverError.voice.minimaxLimit");
    }
    chunks.push(value);
  }
  try { return JSON.parse(Buffer.concat(chunks, size).toString("utf8")); }
  catch { return null; }
}

export async function synthesizeMiniMax(text: string, voice: string, key: string, model?: string, signal?: AbortSignal): Promise<Audio> {
  let raw: unknown;
  try {
    const response = await fetch(`${MINIMAX_SPEECH.url}/t2a_v2`, {
      method: "POST", redirect: "error",
      headers: { authorization: `Bearer ${key}`, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ model: model?.trim() || MINIMAX_SPEECH.model, text, stream: false,
        voice_setting: { voice_id: voice, speed: 1, vol: 1, pitch: 0 },
        audio_setting: { sample_rate: 32000, format: "wav", channel: 1 },
      }),
      signal: AbortSignal.any([AbortSignal.timeout(60_000), ...(signal ? [signal] : [])]),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw userErrorThrown("serverError.voice.minimaxHttp", { status: response.status });
    }
    raw = await readResponse(response);
  } catch (cause) {
    if (signal?.aborted) throw userErrorThrown("serverError.voice.minimaxCancelled");
    if (cause instanceof Error && cause.name === "TimeoutError") throw userErrorThrown("serverError.voice.minimaxTimeout");
    if (userErrorFields(cause).errorKey) throw cause;
    throw userErrorThrown("serverError.voice.minimaxConnection");
  }
  const parsed = miniMaxResponse.safeParse(raw);
  if (!parsed.success) throw userErrorThrown("serverError.voice.minimaxInvalid");
  if (parsed.data.base_resp.status_code !== 0) throw userErrorThrown("serverError.voice.minimaxRejected", { status: parsed.data.base_resp.status_code });
  const audio = parsed.data.data?.audio;
  if (!audio || audio.length % 2 || !/^[\da-f]+$/i.test(audio) || parsed.data.data?.status !== 2) throw userErrorThrown("serverError.voice.minimaxIncomplete");
  return { bytes: Buffer.from(audio, "hex"), mime: "audio/wav" };
}
