import { expect, it, vi } from "vitest";
import { speechSource } from "./speech.ts";

it("keeps locally requested meeting transcription on the computer", () => {
  const request = vi.fn<typeof fetch>();
  expect(speechSource({ openai: { key: "model-key" } }, { local: true }, request)).toEqual({ kind: "whisper" });
  expect(request).not.toHaveBeenCalled();
});

it("does not use a removed speech credential when selecting a meeting source", () => {
  const request = vi.fn<typeof fetch>();
  const legacy = { tts: { key: "retired-speech-key" }, openai: { key: "model-key" } };
  expect(speechSource(legacy, {}, request)).toMatchObject({ kind: "chunks", provider: "openai" });
  expect(request).not.toHaveBeenCalled();
});

it("keeps the configured Groq transcription path", () => {
  expect(speechSource({ groq: { key: "groq-key" }, openai: { key: "model-key" } })).toMatchObject({ kind: "chunks", provider: "groq" });
});
