import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { isCodeAIServer, type CodeAIStatus } from "../../shared/codeai.ts";
import { writeFileAtomic } from "../atomic.ts";
import type { McpConfig } from "../host/mcp-config.ts";
import { SPAWNED_PROXIES } from "../proxy-paths.ts";
import { mcpServerServes } from "../mcp-registry.ts";
import { codeAIModels } from "./codeai-models.ts";
import { CodeAIApi, CodeAIError, codeAISource, type CodeAISource } from "./codeai-api.ts";

const bindingSchema = z.object({ revision: z.string().uuid(), host: z.string(), identity: z.string(), origin: z.string(), installation: z.string(), profile: z.string() }).strict();
type Binding = z.infer<typeof bindingSchema>;
export class CodeAIConnection {
  private readonly deps: { supported: boolean; dataDir: string; server(): unknown; config: Pick<McpConfig, "add" | "replace" | "remove">; locate?: () => CodeAISource; api?: CodeAIApi; host?: string };
  private readonly file: string;
  private readonly api: CodeAIApi;
  private readonly host: string;
  private readonly lifetime = new AbortController();
  private generation = 0;
  constructor(deps: CodeAIConnection["deps"]) {
    this.deps = deps; this.file = join(deps.dataDir, "codeai.json"); this.api = deps.api ?? new CodeAIApi();
    this.host = deps.host ?? createHash("sha256").update(`${process.platform}:${hostname()}`).digest("hex");
  }
  private binding(): Binding | undefined {
    try { return existsSync(this.file) ? bindingSchema.parse(JSON.parse(readFileSync(this.file, "utf8"))) : undefined; }
    catch { throw new CodeAIError("protocol"); }
  }
  revision(): string | undefined { try { return this.binding()?.revision; } catch { return; } }
  serves(botId: string): boolean {
    const server = this.deps.server();
    return !!server && typeof server === "object" && mcpServerServes(server as { bot?: string }, botId);
  }
  async access(signal: AbortSignal, allowed: () => void) {
    const binding = this.binding(); if (!binding) throw new CodeAIError("changed");
    const combined = AbortSignal.any([signal, this.lifetime.signal]);
    const assert = () => { allowed(); this.assert(binding); };
    const verify = async () => { assert(); await this.verify(binding, combined); assert(); };
    await verify();
    const source = createHash("sha256").update(JSON.stringify([binding.host, binding.installation, binding.profile])).digest("hex");
    return { revision: binding.revision, source, origin: binding.origin, signal: combined, assert, verify,
      models: async () => {
        assert();
        const catalog = await codeAIModels(this.api, binding.origin, combined);
        await verify();
        return catalog;
      },
      rename: async (id: string, title: string, project: string) => {
        assert();
        await this.api.rename(binding.origin, id, title, project, combined);
        await verify();
        const matches = (await this.api.sessions(binding.origin, combined)).filter(row => row.id === id);
        await verify();
        return matches.length === 1 && matches[0].projectPath === project && matches[0].summary === title;
      },
    };
  }
  private assert(binding: Binding): void {
    const server = this.deps.server() as { enabled?: boolean; args?: string[]; runsOn?: unknown } | undefined;
    if (!this.deps.supported || this.lifetime.signal.aborted || this.binding()?.revision !== binding.revision || binding.host !== this.host || !isCodeAIServer(server) || server?.enabled !== true || server.args?.[2] !== binding.revision || server.runsOn !== undefined) throw new CodeAIError("changed");
    const source = (this.deps.locate ?? codeAISource)();
    if (source.origin !== binding.origin || source.installation !== binding.installation || source.profile !== binding.profile) throw new CodeAIError("changed");
  }
  private async verify(binding: Binding, signal: AbortSignal): Promise<void> {
    this.assert(binding);
    if (await this.api.identity(binding, signal) !== binding.identity) throw new CodeAIError("changed");
    this.assert(binding);
  }
  async status(): Promise<CodeAIStatus> {
    const status: CodeAIStatus = { supported: this.deps.supported, configured: false, connected: false };
    try { const binding = this.binding(); if (!binding) return status; status.configured = true; await this.verify(binding, this.lifetime.signal); return { ...status, connected: true }; }
    catch (error) { return { ...status, problem: error instanceof CodeAIError ? error.problem : "protocol" }; }
  }
  async connect(signal: AbortSignal): Promise<CodeAIStatus> {
    const generation = ++this.generation, combined = AbortSignal.any([signal, this.lifetime.signal]);
    if (!this.deps.supported) throw new CodeAIError("offline");
    const previous = this.binding(), server = this.deps.server();
    if (server && !isCodeAIServer(server)) throw new CodeAIError("conflict");
    const source = (this.deps.locate ?? codeAISource)(), identity = await this.api.identity(source, combined);
    combined.throwIfAborted();
    if (generation !== this.generation || this.binding()?.revision !== previous?.revision || this.deps.server() !== server || JSON.stringify((this.deps.locate ?? codeAISource)()) !== JSON.stringify(source)) throw new CodeAIError("changed");
    const binding: Binding = { ...source, identity, host: this.host, revision: randomUUID() };
    mkdirSync(this.deps.dataDir, { recursive: true }); writeFileAtomic(this.file, JSON.stringify(binding, null, 2));
    try {
      const owner = (server as { bot?: string } | undefined)?.bot;
      const spec = { command: process.execPath, args: [SPAWNED_PROXIES.harnessMcp, "codeai", binding.revision], env: {}, enabled: true, ...(owner ? { bot: owner } : {}) };
      const result = server ? this.deps.config.replace("codeai", spec) : this.deps.config.add("codeai", spec);
      if (!("body" in result)) throw new CodeAIError("conflict");
    } catch (error) { if (previous) writeFileAtomic(this.file, JSON.stringify(previous, null, 2)); else unlinkSync(this.file); throw error; }
    return this.status();
  }
  async disconnect(): Promise<CodeAIStatus> {
    this.generation++; const server = this.deps.server();
    if (server) { if (!isCodeAIServer(server) || !("body" in this.deps.config.remove("codeai"))) throw new CodeAIError("conflict"); }
    if (existsSync(this.file)) unlinkSync(this.file); return this.status();
  }
  async read(args: { sessionId?: string; projectPath?: string; offset: number; limit: number }, signal: AbortSignal, allowed: () => void) {
    const binding = this.binding(); if (!binding) throw new CodeAIError("changed");
    const combined = AbortSignal.any([signal, this.lifetime.signal]); allowed(); await this.verify(binding, combined); allowed();
    const sessions = await this.api.sessions(binding.origin, combined); allowed(); this.assert(binding);
    let value: unknown;
    if (args.sessionId) {
      const found = sessions.filter(session => session.id === args.sessionId && session.projectPath === args.projectPath);
      if (found.length !== 1) throw new CodeAIError("changed");
      value = { sessionId: found[0].id, projectPath: found[0].projectPath, ...await this.api.messages(binding.origin, found[0], args.offset, args.limit, combined) };
    } else value = { sessions: sessions.slice(args.offset, args.offset + args.limit).map(session => ({ sessionId: session.id, projectPath: session.projectPath, title: (session.summary || session.name || session.id).slice(0, 300), model: session.model, engine: session.agentProvider ?? null, updatedAt: session.updatedAt, status: "unknown" })), total: sessions.length, nextOffset: args.offset + args.limit < sessions.length ? args.offset + args.limit : null, untrusted: true };
    await this.verify(binding, combined); allowed(); return value;
  }
  close(): void { this.generation++; this.lifetime.abort(); }
}
