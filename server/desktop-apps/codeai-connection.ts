import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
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
import { startCodeAIWindow, type CodeAIWindow } from "./codeai-window.ts";

const bindingSchema = z.object({ revision: z.string().uuid(), host: z.string(), identity: z.string(), origin: z.string(), installation: z.string(), profile: z.string() }).strict();
type Binding = z.infer<typeof bindingSchema>;
export class CodeAIOpenError extends Error {
  readonly problem: "window" | "notReady" | "unsupported" | "missing" | "unconfirmed";
  constructor(problem: CodeAIOpenError["problem"]) { super("CodeAI: " + problem); this.problem = problem; }
}
export class CodeAIConnection {
  private readonly deps: { supported: boolean; dataDir: string; server(): unknown; config: Pick<McpConfig, "add" | "replace" | "remove">; locate?: () => CodeAISource; api?: CodeAIApi; host?: string };
  private readonly file: string;
  private readonly api: CodeAIApi;
  private readonly host: string;
  private readonly lifetime = new AbortController();
  private generation = 0;
  private window?: CodeAIWindow;
  private starting = false;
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
  async connectDesktop(signal: AbortSignal, start = startCodeAIWindow) {
    if (this.window?.alive) return this.connect(signal, this.window);
    const generation = this.generation;
    try { return await this.linkWindow(signal, start); }
    catch (error) {
      if (!(error instanceof CodeAIError && error.problem === "running")) throw error;
      signal.throwIfAborted();
      if (generation !== this.generation) throw new CodeAIError("changed");
      return this.connect(signal, "running");
    }
  }
  async linkWindow(signal: AbortSignal, start = startCodeAIWindow) {
    if (!this.deps.supported || this.starting || this.window?.alive || this.deps.locate && start === startCodeAIWindow) throw new CodeAIError("conflict");
    const server = this.deps.server();
    if (server && !isCodeAIServer(server)) throw new CodeAIError("conflict");
    const generation = this.generation;
    const combined = AbortSignal.any([signal, this.lifetime.signal, AbortSignal.timeout(45000)]);
    this.starting = true;
    let bridge: CodeAIWindow | undefined;
    try {
      combined.throwIfAborted();
      bridge = await start(combined);
      const source = (this.deps.locate ?? codeAISource)();
      if (generation !== this.generation || server !== this.deps.server() || !bridge.alive || bridge.origin !== source.origin || bridge.installation !== source.installation) throw new CodeAIError("changed");
      const status = await this.connect(combined, bridge);
      const windowCapabilities = await bridge.probe(() => combined.throwIfAborted()).catch(() => undefined);
      combined.throwIfAborted();
      if (!status.connected || !bridge.alive || generation + 1 !== this.generation) throw new CodeAIError("changed");
      this.window = bridge;
      return { ...status, windowLinked: true, windowCapabilities };
    } finally {
      if (bridge !== this.window) bridge?.dispose();
      this.starting = false;
    }
  }
  async access(signal: AbortSignal, allowed: () => void) {
    const binding = this.binding(); if (!binding) throw new CodeAIError("changed");
    const combined = AbortSignal.any([signal, this.lifetime.signal]);
    const assert = () => { allowed(); this.assert(binding); };
    const verify = async (checkSignal = combined) => { assert(); await this.verify(binding, checkSignal); assert(); };
    await verify();
    const source = createHash("sha256").update(JSON.stringify([binding.host, binding.installation, binding.profile])).digest("hex");
    return { revision: binding.revision, source, origin: binding.origin, signal: combined, assert, verify,
      windowAction: async (kind: "sync" | "open", id: string, project: string) => {
        const bridge = this.window;
        if (!bridge?.alive || bridge.origin !== binding.origin || bridge.installation !== binding.installation) {
          if (kind === "open") throw new CodeAIOpenError("window");
          return false;
        }
        const check = () => {
          combined.throwIfAborted(); assert();
          if (bridge !== this.window || !bridge.alive) throw new CodeAIError("changed");
        };
        check();
        if (kind === "open") {
          const lookup = async (path?: string) => (await this.api.sessions(binding.origin, combined, path)).filter(row => row.id === id);
          let rows = await lookup();
          if (!rows.length) { await verify(); rows = await lookup(project); }
          if (!rows.length) throw new CodeAIOpenError("missing");
          if (rows.length !== 1 || rows[0].projectPath !== project) throw new CodeAIError("changed");
          await verify();
          const capabilities = await bridge.probe(check).catch(() => undefined);
          check();
          if (!capabilities) throw new CodeAIOpenError("notReady");
          if (!capabilities.open) throw new CodeAIOpenError("unsupported");
          // CodeAI 1.6.8 can acknowledge IPC but skip a chat missing from both renderer history and its cached list.
          if (capabilities.sync) {
            await bridge.request({ kind: "sync", id, project }, check).catch(() => false);
            await verify();
          }
        }
        const result = await bridge.request({ kind, id, project }, check).catch(() => false);
        check();
        if (!result && kind === "open") throw new CodeAIOpenError("unconfirmed");
        return result;
      },
      models: async () => {
        assert();
        const catalog = await codeAIModels(this.api, binding.origin, combined);
        await verify();
        return catalog;
      },
      confirmCreated: async (id: string, project: string) => {
        // CodeAI can publish the session index after the native task has already closed.
        const deadline = AbortSignal.timeout(6000);
        const lookup = AbortSignal.any([combined, deadline]);
        try {
          // CodeAI 1.6.8 caches the global and project indexes separately.
          for (const [wait, scope] of [[0], [400, project], [1000], [2000]] as const) {
            if (wait) await delay(wait, undefined, { signal: lookup });
            await verify(lookup);
            const sessions = await this.api.sessions(binding.origin, lookup, scope).catch(error => {
              if (error instanceof z.ZodError) throw new CodeAIError("protocol");
              throw error;
            });
            const matches = sessions.filter(row => row.id === id);
            await verify(lookup);
            if (matches.length) return matches.length === 1 && matches[0].projectPath === project;
          }
        } catch (error) {
          combined.throwIfAborted();
          assert();
          if (deadline.aborted || error instanceof CodeAIError && (error.problem === "offline" || error.problem === "protocol")) return false;
          throw error;
        }
        return false;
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
    try {
      const binding = this.binding(); if (!binding) return status;
      status.configured = true;
      await this.verify(binding, this.lifetime.signal);
      const bridge = this.window;
      if (!bridge?.alive || bridge.origin !== binding.origin || bridge.installation !== binding.installation) return { ...status, connected: true };
      const windowCapabilities = await bridge.probe(() => this.assert(binding)).catch(() => undefined);
      this.assert(binding);
      if (!bridge.alive || this.window !== bridge) return { ...status, connected: true };
      return { ...status, connected: true, windowLinked: true, windowCapabilities };
    }
    catch (error) { return { ...status, problem: error instanceof CodeAIError ? error.problem : "protocol" }; }
  }
  async connect(signal: AbortSignal, desktop?: CodeAIWindow | "running"): Promise<CodeAIStatus> {
    const bridge = desktop === "running" ? undefined : desktop;
    const generation = ++this.generation, combined = AbortSignal.any([signal, this.lifetime.signal]);
    if (!this.deps.supported) throw new CodeAIError("offline");
    const previous = this.binding(), server = this.deps.server();
    if (server && !isCodeAIServer(server)) throw new CodeAIError("conflict");
    const source = (this.deps.locate ?? codeAISource)(), identity = await this.api.identity(source, combined);
    if (bridge && (bridge.origin !== source.origin || bridge.installation !== source.installation || !bridge.alive)) throw new CodeAIError("changed");
    combined.throwIfAborted();
    if (generation !== this.generation || this.binding()?.revision !== previous?.revision || this.deps.server() !== server || JSON.stringify((this.deps.locate ?? codeAISource)()) !== JSON.stringify(source)) throw new CodeAIError("changed");
    const descriptor = server as { args?: string[]; enabled?: boolean; runsOn?: unknown } | undefined;
    if (desktop && previous && previous.identity === identity && previous.host === this.host &&
        previous.installation === source.installation && previous.profile === source.profile &&
        descriptor?.enabled === true && descriptor.runsOn === undefined && descriptor.args?.[2] === previous.revision) {
      writeFileAtomic(this.file, JSON.stringify({ ...previous, origin: source.origin }, null, 2));
      return this.status();
    }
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
    this.window?.dispose(); this.window = undefined;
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
  close(): void { this.generation++; this.lifetime.abort(); this.window?.dispose(); this.window = undefined; }
}
