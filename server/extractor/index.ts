

import type { AppConfig } from "../config.ts";
import type { ExtractInput, ExtractOptions, ExtractResult, ExtractSeam, FieldSchema } from "./types.ts";

export type { ExtractInput, ExtractResult, ExtractSeam, FieldSchema } from "./types.ts";
export interface Extractor {
  extract(seam: ExtractSeam, fields: FieldSchema, input: ExtractInput, options?: ExtractOptions): Promise<ExtractResult>;
  testKey(options?: ExtractOptions): Promise<ExtractResult>;
}
export interface ExtractorDeps { config(): AppConfig; fetch?: typeof fetch; now?: () => number; timeZone?: () => string | undefined }
export function extractorReady(_cfg: AppConfig): boolean { return false; }
export function describeExtractor(_cfg: AppConfig): { ready: false } { return { ready: false }; }
export function createExtractor(_deps: ExtractorDeps): Extractor {
  return {
    extract: async () => ({ ok: false, reason: "disabled" }),
    testKey: async () => ({ ok: false, reason: "disabled" }),
  };
}
export function describeHelpers(cfg: AppConfig) {
  return { own: { jev: Boolean(cfg.decider?.key?.trim()), workersAi: false, openrouter: false }, extraction: { ready: false } };
}
