import { z } from "zod";
import { sameBoundAccount } from "./meeting-content.ts";
export { chooseGatewayListener, listGatewayListeners } from "./weclaw-gateway-process.ts";

export const WECLAW_REASONS = ["gateway-unverified", "account-mismatch", "source-changed", "status-unsupported", "message-not-observed", "offline-source-unverified", "unsupported-schema", "database-busy", "mapping-ambiguous", "mapping-missing", "target-mismatch", "group-routing-unsupported", "chat-identity-unverified", "trigger-unsupported"] as const;
export type WeclawReason = typeof WECLAW_REASONS[number];

export class WeclawFailure extends Error {
  readonly reason: WeclawReason | undefined;
  readonly availability: boolean;
  readonly preflight: boolean;
  readonly httpStatus: number | undefined;
  readonly stage: "gateway_check" | "mapping_check" | "dispatch" | "receipt" | undefined;
  constructor(message: string, options: { reason?: WeclawReason; availability?: boolean; preflight?: boolean; httpStatus?: number; stage?: WeclawFailure["stage"] } = {}) {
    super(message);
    this.name = "WeclawFailure";
    this.reason = options.reason;
    this.availability = options.availability === true;
    this.preflight = options.preflight === true;
    this.httpStatus = options.httpStatus;
    this.stage = options.stage;
  }
}

const loopback = /^http:\/\/(?:127\.0\.0\.1|\[::1\]):[1-9]\d{0,4}$/;
const healthSchema = z.object({ service: z.string(), userId: z.string(), env: z.string().optional() }).passthrough();

export async function readLoopbackJson(origin: string, path: string, signal: AbortSignal, init: { method?: "GET" | "POST" | "DELETE"; body?: unknown; timeoutMs?: number; preflight?: boolean } = {}): Promise<unknown> {
  return (await readLoopbackResponse(origin, path, signal, init)).body;
}

export async function readLoopbackResponse(origin: string, path: string, signal: AbortSignal, init: { method?: "GET" | "POST" | "DELETE"; body?: unknown; timeoutMs?: number; preflight?: boolean } = {}): Promise<{ status: number; body: unknown }> {
  if (!loopback.test(origin) || !path.startsWith("/")) throw new WeclawFailure("Invalid local session service.", { reason: "gateway-unverified", preflight: true });
  const timeout = AbortSignal.timeout(init.timeoutMs ?? 10_000);
  const combined = AbortSignal.any([signal, timeout]);
  let response: Response;
  try {
    response = await fetch(`${origin}${path}`, {
      method: init.method ?? "GET", redirect: "error", signal: combined,
      headers: { accept: "application/json", ...(init.body === undefined ? {} : { "content-type": "application/json" }) },
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new WeclawFailure("Employee Assistant could not be reached.", { availability: true, preflight: init.preflight === true });
  }
  if (response.status === 204) return { status: 204, body: null };
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    const unavailable = response.status >= 500 || response.status === 429;
    throw new WeclawFailure("Employee Assistant session request failed.", { availability: unavailable, preflight: init.preflight === true && unavailable, httpStatus: response.status });
  }
  const reader = response.body?.getReader();
  if (!reader) throw new WeclawFailure("Missing native response.");
  let bytes = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.byteLength;
      if (bytes > 4 * 1024 * 1024) throw new WeclawFailure("Native response too large; narrow the request.");
      chunks.push(part.value);
    }
  } finally { await reader.cancel().catch(() => {}); }
  try { return { status: response.status, body: JSON.parse(Buffer.concat(chunks).toString("utf8")) }; }
  catch { throw new WeclawFailure("Employee Assistant returned an unreadable response."); }
}

export interface GatewayDecision {
  state: "verified" | "unavailable" | "rejected";
  reason?: WeclawReason;
  origin?: string;
  identity?: string;
  env?: string;
}

export async function verifyGateway(input: {
  boundAccount: string;
  boundEnv?: string;
  prove: () => Promise<{ origin: string; identity: string } | { conflict: true } | undefined>;
  signal: AbortSignal;
  expectedService?: string;
  fetchImpl?: (origin: string, signal: AbortSignal) => Promise<unknown>;
}): Promise<GatewayDecision> {
  const found = await input.prove();
  if (!found) return { state: "unavailable", reason: "gateway-unverified" };
  if ("conflict" in found) return { state: "rejected", reason: "gateway-unverified" };
  if (!loopback.test(found.origin)) return { state: "rejected", reason: "gateway-unverified" };
  const body = input.fetchImpl ? await input.fetchImpl(found.origin, input.signal) : await readLoopbackJson(found.origin, "/v1/health", input.signal, { preflight: true });
  const parsed = healthSchema.safeParse(body);
  if (!parsed.success || parsed.data.service !== (input.expectedService ?? "agent-bridge")) return { state: "rejected", reason: "gateway-unverified" };
  const env = parsed.data.env?.trim().toLowerCase();
  const boundEnv = input.boundEnv?.trim().toLowerCase();
  if ((boundEnv && env && boundEnv !== env) || !sameBoundAccount(input.boundAccount, parsed.data.userId)) return { state: "rejected", reason: "account-mismatch" };
  if (boundEnv && !env) return { state: "unavailable", reason: "gateway-unverified" };
  return { state: "verified", origin: found.origin, identity: found.identity, ...(env ? { env } : {}) };
}
