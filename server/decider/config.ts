// The decision model's settings in config.json (server/decider): schema and type, kept out of server/config.ts.
import { z } from "zod";

/** What a saved `decider.openrouterModel` must look like; the model picker
 * offers only ids that match it. */
export const OPENROUTER_MODEL_ID = /^[A-Za-z0-9][\w.-]*\/[\w.:-]+$/;
export const OPENROUTER_MODEL_ID_MAX = 128;
/** A Cloudflare account ID: 32 hex characters. Not a secret, so it is shown back to Settings. */
export const WORKERS_AI_ACCOUNT_ID = /^[0-9a-f]{32}$/i;

const optionalText = z.string().optional();
export const CUSTOM_MODEL_ID_MAX = 128;

/** Jev classifies, scores and routes using `key`, `baseUrl` and `model` (default `jev-latest`).
 * `enabled` and `jobs` control its use. Credentials are write-only. The remaining provider fields
 * are retained for reading legacy config files; runtime decisions use only Jev. */
export const deciderConfigSchema = z.object({
  enabled: z.boolean().optional(), provider: z.enum(["jev", "off"]).optional(), key: optionalText,
  model: z.string().trim().max(128).regex(/^[\w.-]+$/).optional(),
  baseUrl: z.string().trim().max(2048).refine(value => !value || /^https?:\/\//i.test(value), "the decision model address must start with http:// or https://").optional(),
  jobs: z.object({ roomRouting: z.boolean().optional() }).strict().optional(),
}).strict();

export type DeciderConfig = z.infer<typeof deciderConfigSchema>;
