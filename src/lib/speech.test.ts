import { afterEach, describe, expect, it, vi } from "vitest";
import { DEEPSEEK_RECORDING_MAX_MS } from "../../shared/deepseek-voice";
import type { ConfigStatus } from "@/state/store";
import { cacheDesktopCapabilities, initialDesktopCapabilities } from "./desktop";
import { createEndpointer } from "./recorded-speech";
import { CALL_ENDPOINT_MS, listensHere, missingListenKey, recordsClips, speechBridge } from "./speech";

const withDictation = (dictation: DesktopCapabilities["dictation"]): DesktopCapabilities =>
  ({ ...initialDesktopCapabilities(), dictation });

const APPLE = { available: true, engine: "windows-speech", onDevice: true } as const;
const WINDOWS = { available: true, engine: "windows-speech", onDevice: true } as const;

afterEach(() => {
  vi.unstubAllGlobals();
  cacheDesktopCapabilities(initialDesktopCapabilities());
});

describe("speechBridge", () => {
  

  it("is the desktop app's helper everywhere else", () => {
    const ogb = { speechStart: vi.fn() };
    vi.stubGlobal("window", { ogb });
    cacheDesktopCapabilities(withDictation(APPLE));
    expect(speechBridge(null)).toBe(ogb);
  });

  it("is nothing in a browser", () => {
    vi.stubGlobal("window", {});
    expect(speechBridge(null)).toBeUndefined();
  });
});

describe("Windows dictation", () => {
  it("listens on the computer through the desktop app's helper when no key is saved", () => {
    const ogb = { speechStart: vi.fn() };
    vi.stubGlobal("window", { ogb });
    cacheDesktopCapabilities(withDictation(WINDOWS));
    expect(missingListenKey(withDictation(WINDOWS), null)).toBeNull();
    expect(listensHere(withDictation(WINDOWS), null)).toBe(true);
    expect(speechBridge(null)).toBe(ogb);
    expect(recordsClips(speechBridge(null))).toBe(false);
  });

  

  it("still asks for the DeepSeek key while DeepSeek is the voice", () => {
    const deepseekVoice = { tts: { provider: "deepseek" } } as unknown as ConfigStatus;
    expect(missingListenKey(withDictation(WINDOWS), deepseekVoice)).toBe("deepseek");
    expect(listensHere(withDictation(WINDOWS), deepseekVoice)).toBe(false);
  });
});

describe("manual recording cap", () => {
  it("ends a DeepSeek clip under 120 seconds even with frame rounding, and leaves the default cap alone", () => {
    const FRAME = 64;
    const framesUntilDone = (maxMs?: number) => {
      const heard = createEndpointer(undefined, FRAME, maxMs);
      let frames = 1;
      while (heard(0.1) !== "done") frames += 1;
      return frames;
    };
    expect(framesUntilDone(DEEPSEEK_RECORDING_MAX_MS) * FRAME).toBeLessThan(120_000);
    expect(framesUntilDone(DEEPSEEK_RECORDING_MAX_MS) * FRAME).toBeGreaterThanOrEqual(DEEPSEEK_RECORDING_MAX_MS);
    expect(framesUntilDone() * FRAME).toBeGreaterThanOrEqual(5 * 60_000);
  });
});

describe("CALL_ENDPOINT_MS", () => {
  const FRAME = 64;
  const run = (endpoint: number, quietMs: number) => {
    const heard = createEndpointer(endpoint, FRAME);
    for (let i = 0; i < 10; i += 1) heard(0.1);
    let last = heard(0);
    for (let quiet = FRAME; quiet < quietMs; quiet += FRAME) last = heard(0);
    return last;
  };

  it("keeps listening through a short thinking pause in a call", () => {
    expect(CALL_ENDPOINT_MS).toBeGreaterThanOrEqual(1_500);
    expect(run(CALL_ENDPOINT_MS, 1_200)).toBe("speaking");
  });

  it("still ends the turn once the person has stopped speaking", () => {
    expect(CALL_ENDPOINT_MS).toBeLessThanOrEqual(2_500);
    expect(run(CALL_ENDPOINT_MS, CALL_ENDPOINT_MS + FRAME)).toBe("done");
  });
});

describe("DeepSeek listening", () => {
  const recorded = withDictation({ available: true, engine: "server-speech", onDevice: false });
  const saved = { tts: { provider: "deepseek" }, deepseek: { configured: true } } as ConfigStatus;
  it("requires a DeepSeek key only for recorded server speech", () => {
    expect(missingListenKey(recorded, null)).toBe("deepseek");
    expect(listensHere(recorded, null)).toBe(false);
    expect(listensHere(recorded, saved)).toBe(true);
    expect(missingListenKey(withDictation(WINDOWS), null)).toBeNull();
    expect(listensHere(withDictation({ available: false, engine: "none", onDevice: false }), saved)).toBe(false);
  });
});
