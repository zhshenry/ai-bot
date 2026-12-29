import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { z } from "zod";
import type { CodeAIStatus } from "../../shared/codeai.ts";
import { mappedSessionTitle } from "../native-session-mapping.ts";
import { discoverDesktopApp } from "./discovery.ts";

export class CodeAIError extends Error {
  readonly problem: NonNullable<CodeAIStatus["problem"]>;
  constructor(problem: NonNullable<CodeAIStatus["problem"]>) { super(`CodeAI: ${problem}`); this.problem = problem; }
}
export class CodeAIResponseError extends CodeAIError {
  readonly fields: string[];
  constructor(error: z.ZodError) {
    super("protocol");
    this.fields = [...new Set(error.issues.map(issue => issue.path.join(".")))].slice(0, 8);
    this.message = `CodeAI history response format is incompatible at ${this.fields.join(", ")}. This page was not read. Reconnecting cannot fix this format; do not infer its contents from titles.`;
  }
}
export interface CodeAISource { origin: string; installation: string; profile: string }
export function codeAIProfile() {
  const installation = discoverDesktopApp("codeai-desktop").installations[0]?.executable;
  if (!installation) throw new CodeAIError("offline");
  return { installation, profile: join(process.env.USERPROFILE || homedir(), ".codeai") };
}
export function codeAISource(): CodeAISource {
  const { installation, profile } = codeAIProfile(), file = join(profile, "runtime-port.json");
  try {
    if (statSync(file).size > 4096) throw new Error();
    const { port } = z.object({ port: z.number().int().min(1).max(65535) }).parse(JSON.parse(readFileSync(file, "utf8")));
    return { origin: `http://127.0.0.1:${port}`, installation, profile };
  } catch (error) { throw new CodeAIError((error as NodeJS.ErrnoException).code === "ENOENT" ? "offline" : "protocol"); }
}
const runtimeSchema = z.object({ runtime: z.literal("electron"), hostname: z.string().min(1), agentEngines: z.array(z.string()).refine(value => value.some(name => ["codeai", "claude", "pi"].includes(name))), agentSdkVersion: z.string().regex(/^[a-z\d._+-]{1,80}$/i) });
const sessionSchema = z.object({ id: z.string().min(1).max(256), name: z.string().nullish(), summary: z.string().nullish(), projectPath: z.string().nullish(), model: z.string().nullish(), agentProvider: z.string().optional(), updatedAt: z.string().nullish(), isInternal: z.boolean().optional(), isSubAgent: z.boolean().optional() });
const timestampSchema = z.union([z.number().min(-8_640_000_000_000_000).max(8_640_000_000_000_000), z.iso.datetime({ offset: true })])
  .nullish().transform(value => value == null ? undefined : new Date(value).toISOString());
export type CodeAISession = z.infer<typeof sessionSchema>;
export class CodeAIApi {
  get(origin: string, path: string, signal: AbortSignal): Promise<unknown> {
    return this.request(origin, path, signal);
  }
  private async request(origin: string, path: string, signal: AbortSignal, rename?: { name: string; projectPath: string }): Promise<unknown> {
    if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin) || new URL(origin).port === "0" || !path.startsWith("/api/")) throw new CodeAIError("protocol");
    const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 8000);
    try {
      const response = await fetch(`${origin}${path}`, { redirect: "error", signal: AbortSignal.any([signal, controller.signal]), ...(rename && { method: "PATCH", body: JSON.stringify(rename) }), headers: { accept: "application/json", ...(rename && { "content-type": "application/json" }) } });
      if (response.status === 401 || response.status === 403) throw new CodeAIError("auth");
      if (!response.ok || !response.body) throw new CodeAIError("protocol");
      const reader = response.body.getReader(); let size = 0; const chunks: Uint8Array[] = [];
      try {
        for (;;) { const part = await reader.read(); if (part.done) break; size += part.value.length; if (size > 4 * 1024 * 1024) throw new CodeAIError("protocol"); chunks.push(part.value); }
        return JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } finally { await reader.cancel().catch(() => {}); }
    } catch (error) { signal.throwIfAborted(); if (error instanceof CodeAIError) throw error; throw new CodeAIError(error instanceof SyntaxError ? "protocol" : "offline"); }
    finally { clearTimeout(timeout); }
  }
  async rename(origin: string, id: string, name: string, projectPath: string, signal: AbortSignal) {
    if (!/^[a-z0-9][a-z0-9._-]{0,255}$/i.test(id)) throw new CodeAIError("protocol");
    const result = await this.request(origin, `/api/sessions/${id}`, signal, { name, projectPath });
    if (!z.object({ success: z.literal(true) }).safeParse(result).success) throw new CodeAIError("protocol");
  }
  async identity(source: CodeAISource, signal: AbortSignal): Promise<string> {
    return (await this.fingerprint(source, signal)).identity;
  }
  async fingerprint(source: CodeAISource, signal: AbortSignal) {
    const auth = z.object({ authMode: z.enum(["none", "access-key", "oauth"]) }).parse(await this.get(source.origin, "/api/auth/status", signal));
    if (auth.authMode === "oauth") throw new CodeAIError("auth");
    const runtime = runtimeSchema.parse(await this.get(source.origin, "/api/system/runtime", signal));
    const digest = (...version: string[]) => createHash("sha256").update(JSON.stringify([source.installation, source.profile, runtime.hostname, ...version, auth.authMode])).digest("hex");
    const identity = digest();
    // Older bindings included the SDK in the identity but did not store its version separately.
    const versions = [runtime.agentSdkVersion, "1.6.8", "1.6.9"];
    return { identity, agentSdkVersion: runtime.agentSdkVersion,
      matches: (saved: string, previousSdk?: string) => saved === identity ||
        (previousSdk ? digest(previousSdk) === saved : versions.some(version => digest(version) === saved)) };
  }
  async sessions(origin: string, signal: AbortSignal, project?: string, titleFields?: readonly string[]): Promise<CodeAISession[]> {
    const path = project ? "/api/sessions?project=" + encodeURIComponent(project) : "/api/sessions";
    const schema = titleFields ? z.preprocess(row => {
      const name = mappedSessionTitle(row, titleFields);
      return name ? { ...row as object, name } : row;
    }, sessionSchema) : sessionSchema;
    return z.object({ success: z.literal(true), sessions: z.array(schema).max(100000) }).parse(await this.get(origin, path, signal)).sessions
      .filter(session => !session.isInternal && !session.isSubAgent && session.projectPath && /^[a-z]:[\\/]/i.test(session.projectPath))
      .sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") || a.id.localeCompare(b.id) || a.projectPath!.localeCompare(b.projectPath!));
  }
  async messages(origin: string, session: CodeAISession, offset: number, limit: number, signal: AbortSignal) {
    const query = new URLSearchParams({ project: session.projectPath!, offset: String(offset), limit: String(limit) });
    const parsed = z.object({ success: z.literal(true), messages: z.array(z.object({ role: z.string(), content: z.string().optional(), timestamp: timestampSchema })).max(50), total: z.number().int().nonnegative() })
      .safeParse(await this.get(origin, `/api/sessions/${encodeURIComponent(session.id)}/messages?${query}`, signal));
    if (!parsed.success) throw new CodeAIResponseError(parsed.error);
    const result = parsed.data;
    if (offset < result.total && result.messages.length === 0) throw new CodeAIError("protocol");
    return { messages: result.messages.map(message => ({ role: message.role, text: (message.content ?? "").slice(0, 32000), truncated: (message.content?.length ?? 0) > 32000, timestamp: message.timestamp })), total: result.total,
      nextOffset: offset + result.messages.length < result.total ? offset + result.messages.length : null, order: "latest-page-chronological", untrusted: true };
  }
}
