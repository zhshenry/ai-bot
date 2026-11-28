import type { PiModelCatalog, PiProtocol } from "../shared/pi-agent.ts";
import { operatorEnvKey } from "./credential-env.ts";
import { lmStudioV1Catalog } from "./drivers/local-inject.ts";
import { probeOllama } from "./drivers/ollama.ts";
import { userErrorThrown } from "./user-errors.ts";
import { credentialId, modelCredentialTarget } from "./credential-scope.ts";
import { workspaceCredentials } from "./credential-store.ts";

export function piModelKey(config: { key?: string; apiKeyEnv?: string; url?: string }, environment: Record<string, string>, instanceId?: string): string | undefined {
  // The workspace key is injected only while its saved address matches this connection.
  const value = config.key || (config.apiKeyEnv ? environment[config.apiKeyEnv] || (config.apiKeyEnv !== "OPENAI_COMPAT_API_KEY" ? operatorEnvKey(config.apiKeyEnv) : undefined) : undefined);
  if (!value || !credentialId(value)) return value;
  if (!instanceId || !config.url) throw new Error("The saved model credential needs its connection and API address.");
  return workspaceCredentials().read(value, { kind: "model", owner: instanceId, target: modelCredentialTarget(config.url), field: config.key ? "key" : `env:${config.apiKeyEnv}` });
}

/** Reads advertised IDs only; it does not validate chat or tool support. */
export async function discoverPiModels(config: { url: string; protocol: PiProtocol; catalog?: PiModelCatalog }, key?: string): Promise<string[]> {
  const invalid = () => userErrorThrown("serverError.model.discoveryFailed");
  const checked = (values: unknown[]): string[] => {
    const ids = [...new Set(values.filter((id): id is string => typeof id === "string" && Boolean(id.trim())).map((id) => id.trim()))];
    if (ids.length > 200 || ids.some((id) => id.length > 256)) throw userErrorThrown("serverError.model.discoveryTooMany");
    if (!ids.length) throw userErrorThrown("serverError.model.discoveryEmpty");
    return ids;
  };
  const read = async (url: string) => {
    const headers: Record<string, string> = config.protocol === "anthropic-messages"
      ? { "anthropic-version": "2023-06-01", ...(key ? { "x-api-key": key } : {}) }
      : key ? { authorization: `Bearer ${key}` } : {};
    try {
      const res = await fetch(url, { headers, redirect: "error", signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw invalid();
      return await res.json();
    } catch { throw invalid(); }
  };
  if (config.catalog === "ollama") {
    const status = await probeOllama(config.url, { key, timeoutMs: 8000 });
    if (status.state !== "ready" && status.state !== "no-models") throw invalid();
    return checked(status.models.map((model) => model.name));
  }
  if (config.catalog === "lmstudio") {
    const native = await read(`${new URL(config.url).origin}/api/v1/models`).then(lmStudioV1Catalog).catch(() => null);
    if (native) return checked(native.ids);
  }
  const base = config.url.replace(/\/+$/, "");
  const endpoint = `${base}${config.protocol === "anthropic-messages" && !base.endsWith("/v1") ? "/v1" : ""}/models`;
  const rows: unknown[] = [], cursors = new Set<string>();
  let next = endpoint;
  while (next) {
    const payload: unknown = await read(next);
    const object = payload && typeof payload === "object" ? payload as Record<string, unknown> : null;
    const page = Array.isArray(payload) ? payload : object?.data;
    if (!Array.isArray(page)) throw invalid();
    rows.push(...page);
    if (rows.length > 200) throw userErrorThrown("serverError.model.discoveryTooMany");
    next = "";
    if (object?.has_more === true) {
      const cursor = object.last_id;
      if (config.protocol !== "anthropic-messages" || typeof cursor !== "string" || !cursor || cursors.has(cursor) || !page.length) throw userErrorThrown("serverError.model.discoveryTooMany");
      cursors.add(cursor);
      const url = new URL(endpoint);url.searchParams.set("after_id", cursor);url.searchParams.set("limit", "100");next = url.href;
    }
  }
  let ids = rows.map((row: unknown) => row && typeof row === "object" && "id" in row ? row.id : undefined);
  if (new URL(base).hostname === "generativelanguage.googleapis.com") ids = ids.filter((id): id is string => typeof id === "string")
    .map((id) => id.replace(/^models\//, "")).filter((id) => id.startsWith("gemini-") && !/embedding|tts|image|live|native-audio/.test(id));
  else ids = ids.filter((id) => typeof id !== "string" || !/embed|whisper|tts|moderation|dall-e|rerank/i.test(id));
  return checked(ids);
}
